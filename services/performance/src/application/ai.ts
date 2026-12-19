import { createHash } from 'node:crypto';
import * as z from 'zod';
import { FormDefinition, type CalendarDate } from '@kithena/contracts';
import { err, failure, ok, type DomainFailure, type Result } from '@kithena/domain-kit';
import { plainText, validateDefinition } from '@kithena/form-kit';
import { logger } from '@kithena/telemetry';

import { counts, position, sentences, type Labelled } from '../domain/sentiment.js';
import { addDays } from '../domain/cycle.js';
import { mended, protectLinks, restored } from '../domain/rephrase.js';
import { current } from '../domain/template.js';
import { isSubmitted, standing } from '../domain/review.js';
import { audit, forbidden, hrOnly, names, notFound, type Ctx } from './context.js';
import { metric, COHORT } from './analytics.js';
import { formOf } from './forms.js';
import { people, subtitle } from './members.js';
import type { EvidenceItem } from './ports.js';
import { load } from './reviews.js';
import { involved } from './cycles.js';
import { aiOn, settingsOf, type AiFeature } from './settings.js';

/**
 * Performance's AI (PRD §22, PRF-131 to PRF-146), through one door: the
 * feature must be switched on and a model configured; confidential writers
 * are renamed and private questions left out before the model reads
 * anything written about the subject; the answer is checked against the
 * feature's schema; and every output is logged with the model, the prompt's
 * version and a hash of what it read. A number is only ever a suggestion
 * with a reason, marked until a person confirms it; the score is computed.
 */

const sha = (value: unknown): string =>
  createHash('sha256').update(JSON.stringify(value)).digest('hex');

export const aiOff = (): DomainFailure =>
  failure('AI_OFF', 'This AI feature is off, or no model is configured');

async function ask<T>(
  ctx: Ctx,
  feature: AiFeature,
  spec: { version: string; instruction: string; answer: z.ZodType<T> },
  context: Record<string, unknown>,
  log: { forPerson?: string | null; on: string },
): Promise<Result<{ answer: T; logId: string }>> {
  const model = ctx.deps.model;
  if (model === undefined || !(await aiOn(ctx, feature))) return err(aiOff());
  const raw = await model.complete(ctx.caller.tenantId, { instruction: spec.instruction, context });
  let parsed: unknown = null;
  try {
    parsed = raw === null ? null : JSON.parse(raw);
  } catch {
    parsed = null;
  }
  const answer = spec.answer.safeParse(parsed);
  if (!answer.success) {
    // Where the answer did not fit, never what it said: paths and codes only.
    logger.warn(
      {
        feature,
        prompt: spec.version,
        empty: raw === null,
        json: parsed !== null,
        issues: answer.error.issues.slice(0, 8).map((i) => `${i.path.join('.')}:${i.code}`),
      },
      'model answer did not fit',
    );
    return err(failure('AI_UNAVAILABLE', 'The assistant could not answer just now'));
  }
  const id = ctx.deps.newId();
  await ctx.tx.aiLog.save({
    id,
    feature,
    forPerson: log.forPerson ?? ctx.viewer.personId,
    on: log.on,
    model: model.name,
    promptVersion: `${feature}-${spec.version}`,
    inputHash: sha(context),
    output: answer.data,
    outcome: 'Shown',
    at: ctx.at,
  });
  await audit(ctx, {
    kind: 'ai_output',
    action: `Used AI: ${feature}`,
    target: log.on,
    targetId: id,
  });
  return ok({ answer: answer.data, logId: id });
}

/* ------------------------------------------------------------- builder -- */

export async function writeTemplate(
  ctx: Ctx,
  description: string,
): Promise<Result<{ definition: FormDefinition; logId: string }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const got = await ask(
    ctx,
    'builder',
    {
      version: '1',
      instruction:
        'You design review forms. Return JSON {"title","sections":[{"id","title","questions":[{"id","type","prompt","help"?,"required"?,"options"?}]}]}. ' +
        'Types: text, scale (options [{label,value}] 1..5 rising), binary, choice (options [{id,label}]), number, performance_score (alone in a last section). ' +
        'ids are lower-case words. Follow the description; keep it short.',
      answer: FormDefinition,
    },
    { description },
    { on: 'A new template' },
  );
  if (!got.ok) return got;
  const valid = validateDefinition(got.value.answer);
  // Invalid output is refused, never patched (§11.9).
  if (!valid.ok)
    return err(failure('AI_INVALID', `The draft was not a valid form: ${valid.error.message}`));
  return ok({ definition: got.value.answer, logId: got.value.logId });
}

const Issue = z.object({
  questionId: z.string(),
  level: z.enum(['warning', 'info', 'danger']),
  title: z.string().max(200),
  detail: z.string().max(400),
  rewrite: z.string().max(500).nullable().optional(),
});

export async function checkTemplate(ctx: Ctx, templateId: string): Promise<Result<unknown>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const t = await ctx.tx.templates.get(templateId);
  const v = t === null ? undefined : current(t);
  if (v === undefined) return err(notFound('template'));
  const got = await ask(
    ctx,
    'builder',
    {
      version: '1',
      instruction:
        'Check a review form for double-barrelled questions, leading wording, scales without anchors, and too many required text questions. ' +
        'Return JSON {"issues":[{"questionId","level":"warning"|"info"|"danger","title","detail","rewrite"}]}; rewrite is a better prompt or null.',
      answer: z.object({ issues: z.array(Issue).max(20) }),
    },
    { form: v.definition },
    { on: t?.name ?? 'A template' },
  );
  if (!got.ok) return got;
  const ids = new Set(v.definition.sections.flatMap((s) => s.questions.map((q) => q.id)));
  return ok({
    issues: got.value.answer.issues.filter((i) => ids.has(i.questionId)),
    logId: got.value.logId,
  });
}

export async function translateTemplate(
  ctx: Ctx,
  templateId: string,
  language: string,
): Promise<Result<unknown>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const t = await ctx.tx.templates.get(templateId);
  const v = t === null ? undefined : current(t);
  if (v === undefined) return err(notFound('template'));
  const got = await ask(
    ctx,
    'builder',
    {
      version: '1',
      instruction: `Translate every title, prompt, help text and option label of this form into ${language}. Keep every id, type and value. Return the form as JSON.`,
      answer: FormDefinition,
    },
    { form: v.definition },
    { on: `${t?.name ?? ''} → ${language}` },
  );
  if (!got.ok) return got;
  // The translation is a draft a person reads before publishing; ids never move.
  const before = v.definition.sections.flatMap((s) => s.questions.map((q) => q.id)).join();
  const after = got.value.answer.sections.flatMap((s) => s.questions.map((q) => q.id)).join();
  if (before !== after)
    return err(failure('AI_INVALID', 'The translation changed the questions; nothing was kept'));
  return ok({ definition: got.value.answer, logId: got.value.logId });
}

/* ------------------------------------------------------------- writing -- */

/** What the model may read for a review's writer (§22.4): masked, cited by id. */
async function evidence(ctx: Ctx, reviewId: string, withTools = false) {
  const loaded = await load(ctx, reviewId);
  if (!loaded.ok) return loaded;
  const r = loaded.value.review;
  if (r.authorId !== ctx.viewer.personId)
    return err(forbidden('Only the writer asks for help with a review'));
  const name = await names(ctx);
  const sources: { id: string; label: string; text: string }[] = [];
  const peers = new Map<string, string>();
  // Every submitted review about the person, this cycle's and earlier ones':
  // the year before is evidence too, read under the same rule.
  for (const x of await ctx.tx.reviews.find({ subjectId: r.subjectId })) {
    if (x.id === r.id || !isSubmitted(x) || x.detached !== null) continue;
    if (r.kind !== 'manager' && !(x.kind === 'self' && r.authorId === r.subjectId)) continue;
    const form = await formOf(ctx, x);
    if (form === null) continue;
    const who =
      x.confidential || x.kind === 'peer' || x.kind === 'upward'
        ? (peers.get(x.authorId) ??
          `${x.kind === 'upward' ? 'Report' : 'Peer'} ${String(peers.size + 1)}`)
        : name(x.authorId);
    peers.set(x.authorId, who);
    const a = standing(x);
    const text = form.sections
      .flatMap((s) => s.questions)
      .map((q) => {
        const v = a[q.id]?.value;
        if (v === undefined || v === null) return null;
        const shown =
          q.type === 'scale'
            ? (q.options.find((o) => o.value === v)?.label ?? String(v))
            : typeof v === 'string'
              ? plainText(v)
              : Array.isArray(v)
                ? v.join(', ')
                : String(v);
        return `${q.prompt}: ${shown}`;
      })
      .filter((l): l is string => l !== null)
      .join('\n');
    sources.push({
      id: `r${String(sources.length + 1)}`,
      label: `${who}, ${x.cycleId === r.cycleId ? '' : 'earlier '}${x.kind} review`,
      text,
    });
  }
  for (const f of (await ctx.tx.feedback.find({ subjectId: r.subjectId }))
    .filter((f) => !f.undone && f.audience !== 'recipient')
    .slice(0, 20))
    sources.push({
      id: `f${String(sources.length + 1)}`,
      label: `Feedback ${f.at.slice(0, 10)}`,
      text: plainText(f.body),
    });
  for (const g of await ctx.tx.goals.find({ ownerId: r.subjectId }))
    sources.push({
      id: `g${String(sources.length + 1)}`,
      label: `Goal: ${g.title}`,
      text: `${g.title}; check-ins: ${g.checkIns.map((c) => `${c.confidence}${c.note === null ? '' : ` (${c.note})`}`).join('; ')}`,
    });
  const person = (await people(ctx)).find((p) => p.personId === r.subjectId);
  const tools = withTools
    ? await toolEvidence(ctx, r, person?.email ?? null, name(r.subjectId))
    : [];
  const toolOf: Record<string, string> = {};
  for (const t of tools) {
    toolOf[`t${String(sources.length + 1)}`] = t.source;
    sources.push({
      id: `t${String(sources.length + 1)}`,
      label: `${TOOL_NAME[t.source] ?? t.source} ${t.kind}, ${t.date}: ${t.link}`,
      text: t.text,
    });
  }
  return ok({
    toolOf,
    review: r,
    sources,
    subject: r.subjectId === ctx.viewer.personId ? 'you' : 'the person',
    role: subtitle(person) || null,
  });
}

const TOOL_NAME: Readonly<Record<string, string>> = { slack: 'Slack', github: 'GitHub' };

/**
 * §22.3: what the writer's own linked tools hold about the subject in the
 * review period, read as the writer, only from tools they turned on. Each
 * read is recorded on their grant; what was read is not kept.
 */
async function toolEvidence(
  ctx: Ctx,
  r: { readonly subjectId: string; readonly cycleId: string | null; readonly due: CalendarDate },
  subjectEmail: string | null,
  subjectName: string,
): Promise<(EvidenceItem & { readonly source: string })[]> {
  const writer = ctx.viewer.personId;
  const tools = ctx.deps.tools;
  if (writer === null || tools === undefined) return [];
  const grant = await ctx.tx.grants.get(writer);
  if (grant === null) return [];
  const on = Object.entries(grant.sources).filter(
    ([s, g]) => g.on && g.account != null && tools[s] !== undefined,
  );
  if (on.length === 0) return [];
  const cycle = r.cycleId === null ? null : await ctx.tx.cycles.get(r.cycleId);
  const period = cycle?.period ?? {
    from: addDays(r.due, -365),
    to: r.due,
  };
  const theirs = writer === r.subjectId ? grant : await ctx.tx.grants.get(r.subjectId);
  const found = await Promise.all(
    on.map(async ([source, g]) => {
      const got = await tools[source]?.search({
        tenantId: ctx.caller.tenantId,
        personId: writer,
        secret: g.secret ?? null,
        subject: { email: subjectEmail, account: theirs?.sources[source]?.account ?? null },
        from: period.from,
        to: period.to,
      });
      return { source, got };
    }),
  );
  const renewed = Object.fromEntries(
    found.flatMap(({ source, got }) =>
      got?.ok === true && got.value.secret !== undefined ? [[source, got.value.secret]] : [],
    ),
  );
  await ctx.tx.grants.save({
    ...grant,
    sources: Object.fromEntries(
      Object.entries(grant.sources).map(([s, g]) => [
        s,
        s in renewed ? { ...g, secret: renewed[s] ?? null } : g,
      ]),
    ),
    reads: [
      ...grant.reads,
      ...found.map(({ source }) => ({
        source,
        at: ctx.at,
        purpose: `Evidence for a review about ${subjectName}`,
      })),
    ].slice(-50),
  });
  return found.flatMap(({ source, got }) =>
    got?.ok === true ? got.value.items.slice(0, 40).map((i) => ({ ...i, source })) : [],
  );
}

const Cited = z.object({ text: z.string().max(600), cites: z.array(z.string()).max(8) });

/** §13.2: a summary where every sentence cites its sources; a sentence citing nothing real is dropped. */
export async function summarise(ctx: Ctx, reviewId: string): Promise<Result<unknown>> {
  const ev = await evidence(ctx, reviewId, true);
  if (!ev.ok) return ev;
  const got = await ask(
    ctx,
    'summaries',
    {
      version: '1',
      instruction:
        'Summarise what others said about the person, in 2–5 sentences. Cite the ids of the sources each sentence rests on. Return JSON {"sentences":[{"text","cites":[ids]}]}.',
      answer: z.object({ sentences: z.array(Cited).max(8) }),
    },
    { sources: ev.value.sources },
    { forPerson: ev.value.review.subjectId, on: 'Review summary' },
  );
  if (!got.ok) return got;
  const known = new Map(ev.value.sources.map((s) => [s.id, s.label]));
  const kept = got.value.answer.sentences.filter(
    (s) => s.cites.length > 0 && s.cites.every((c) => known.has(c)),
  );
  return ok({
    sentences: kept,
    dropped: got.value.answer.sentences.length - kept.length,
    sources: ev.value.sources.map((s) => ({ id: s.id, label: s.label })),
    logId: got.value.logId,
  });
}

const Labels = z.object({
  labels: z
    .array(
      z.object({
        sentence: z.string(),
        label: z.union([z.literal(-2), z.literal(-1), z.literal(0), z.literal(1), z.literal(2)]),
      }),
    )
    .max(200),
});

/** §13.6: the model labels sentences; the domain computes where the slider sits. */
export async function sentiment(ctx: Ctx, text: string, on: string): Promise<Result<unknown>> {
  const list = sentences(plainText(text)).slice(0, 120);
  if (list.length === 0) return ok({ position: null, counts: counts([]), labels: [] });
  const got = await ask(
    ctx,
    'sentiment',
    {
      version: '1',
      instruction:
        'Label each sentence from -2 (very negative) to 2 (very positive), about the work, not the person. Return JSON {"labels":[{"sentence","label"}]} with the sentences exactly as given.',
      answer: Labels,
    },
    { sentences: list },
    { on },
  );
  if (!got.ok) return got;
  const labels = got.value.answer.labels.filter((l) => list.includes(l.sentence)) as Labelled[];
  return ok({ position: position(labels), counts: counts(labels), labels, logId: got.value.logId });
}

const Prefill = z.object({
  text: z
    .array(
      z.object({
        questionId: z.string(),
        text: z.string().max(4000),
        cites: z.array(z.string()).max(8),
      }),
    )
    .max(40),
  values: z
    .array(
      z.object({
        questionId: z.string(),
        value: z.union([z.number(), z.boolean(), z.array(z.string())]),
        reason: z.string().max(300),
      }),
    )
    .max(60),
});

/**
 * §13.4: the whole review drafted from the evidence. Text answers that are
 * empty are filled and marked; numbers are suggestions with a reason, kept
 * beside the answers until the writer confirms or changes each.
 */
export async function prefill(ctx: Ctx, reviewId: string): Promise<Result<unknown>> {
  const ev = await evidence(ctx, reviewId, true);
  if (!ev.ok) return ev;
  const r = ev.value.review;
  const form = await formOf(ctx, r);
  if (form === null) return err(notFound('form'));
  const questions = form.sections
    .flatMap((s) => s.questions)
    .filter((q) => q.type !== 'performance_score');
  const got = await ask(
    ctx,
    'prefill',
    {
      version: '3',
      instruction:
        'Draft an answer to every question of this review form. Ground each in the sources and cite their ids. ' +
        'Where the sources say nothing about a question, or there are none, write what is typical of good work in this role by common industry standards, phrased as a draft for the writer to make specific, and cite nothing. ' +
        'Never invent facts: no project names, numbers, percentages or amounts the sources do not give; put a short placeholder in square brackets instead, such as [project] or [result]. ' +
        'For text questions write 2–4 sentences. For scale, goals, choice, binary and number questions suggest a value with a one-line reason. ' +
        'Return JSON {"text":[{"questionId","text","cites"}],"values":[{"questionId","value","reason"}]}.',
      answer: Prefill,
    },
    {
      form: {
        sections: form.sections.map((s) => ({
          title: s.title,
          questions: s.questions.filter((q) => q.type !== 'performance_score'),
        })),
      },
      sources: ev.value.sources,
      about: ev.value.subject,
      role: ev.value.role,
    },
    { forPerson: r.subjectId, on: 'Prefill' },
  );
  if (!got.ok) return got;
  const byId = new Map(questions.map((q) => [q.id, q]));
  const known = new Set(ev.value.sources.map((s) => s.id));
  const answers = { ...r.answers };
  const drafted = new Set(r.drafted);
  const helped = new Set(r.toolHelp ?? []);
  for (const t of got.value.answer.text) {
    const q = byId.get(t.questionId);
    const written = answers[q?.id ?? '']?.value;
    // Empty as the editor leaves it (`<p></p>`) is empty. An answer citing
    // nothing is the role's generic draft, kept and marked like any other;
    // one citing only sources the model made up is dropped.
    if (
      q?.type !== 'text' ||
      (typeof written === 'string' && plainText(written).trim() !== '') ||
      t.text.trim() === '' ||
      (t.cites.length > 0 && !t.cites.some((c) => known.has(c)))
    )
      continue;
    answers[q.id] = { value: `<p>${t.text.replaceAll('<', '&lt;')}</p>`, comment: null };
    drafted.add(q.id);
    for (const c of t.cites) {
      const tool = ev.value.toolOf[c];
      if (tool !== undefined) helped.add(tool);
    }
  }
  const suggestions = { ...r.suggestions };
  for (const v of got.value.answer.values) {
    const q = byId.get(v.questionId);
    if (q === undefined || answers[q.id] !== undefined) continue;
    const fits =
      (q.type === 'scale' &&
        typeof v.value === 'number' &&
        q.options.some((o) => o.value === v.value)) ||
      (q.type === 'goals' && typeof v.value === 'number') ||
      (q.type === 'binary' && typeof v.value === 'boolean') ||
      (q.type === 'number' && typeof v.value === 'number') ||
      (q.type === 'choice' &&
        Array.isArray(v.value) &&
        v.value.every((id) => q.options.some((o) => o.id === id)));
    if (fits) suggestions[q.id] = { value: v.value, reason: v.reason, confirmed: false };
  }
  await ctx.tx.reviews.save({
    ...r,
    answers,
    drafted: [...drafted],
    ...(helped.size === 0 ? {} : { toolHelp: [...helped] }),
    suggestions,
    revision: r.revision + 1,
    savedAt: ctx.at,
    status: r.status === 'not_started' ? 'in_progress' : r.status,
  });
  return ok({
    drafted: [...drafted],
    suggestions: Object.keys(suggestions).length,
    logId: got.value.logId,
  });
}

const LEVELS: Readonly<Record<string, string>> = {
  danger: 'danger',
  high: 'danger',
  critical: 'danger',
  severe: 'danger',
  error: 'danger',
  warning: 'warning',
  warn: 'warning',
  medium: 'warning',
  moderate: 'warning',
  info: 'info',
  low: 'info',
  minor: 'info',
  suggestion: 'info',
};

const Flag = z.object({
  sentence: z.string().max(600),
  // Named in the prompt; a near-miss ("high", "Medium") is read as the nearest
  // level rather than failing the whole reading.
  level: z.preprocess(
    (v) => (typeof v === 'string' ? (LEVELS[v.trim().toLowerCase()] ?? v) : v),
    z.enum(['danger', 'warning', 'info']),
  ),
  title: z.string().max(200),
  // Asked for, never required: a model that leaves one out, or still says
  // "suggestion", loses that line rather than the whole reading.
  advice: z
    .string()
    .max(600)
    .nullish()
    .transform((v) => v ?? null),
  rewrite: z
    .string()
    .max(800)
    .nullish()
    .transform((v) => v ?? null),
});

/** How a flag's two lines are asked for: advice to the writer, and the sentence itself mended. */
const FLAG_FIELDS =
  ' Each flag is {"sentence","level","title","advice","rewrite"}: "sentence" is copied exactly from the draft; "level" is "danger", "warning" or "info"; "advice" is one short instruction to the writer; ' +
  '"rewrite" is that same sentence rewritten so the flag no longer applies, in the writer\'s voice and language, ready to stand in its place in the draft: never an instruction, never advice. ' +
  'Keep every fact, name and number in it. Never invent an example, outcome, number or name: where the fix needs a fact only the writer knows, put a short placeholder in square brackets, like [one example of the mentoring and what it changed]. ' +
  '"rewrite" is null only when no rewrite of this sentence alone can fix it.';

/** §13.7: how it will read to its receiver, and the checks a writer can use or ignore. */
export async function howItReads(ctx: Ctx, reviewId: string): Promise<Result<unknown>> {
  const ev = await evidence(ctx, reviewId);
  if (!ev.ok) return ev;
  const text = Object.values(ev.value.review.answers)
    .map((a) => (typeof a.value === 'string' ? plainText(a.value) : ''))
    .filter((t) => t !== '')
    .join('\n');
  // Nothing written yet is nothing to read back, and no model is asked.
  if (text.trim() === '') return ok({ reads: null, flags: [], sentiment: null });
  const got = await ask(
    ctx,
    'writingChecks',
    {
      version: '2',
      instruction:
        'Read this draft review as its receiver would. Return JSON {"reads":"a short paragraph","flags":[…]}. ' +
        'Flag wording about personality rather than behaviour, gendered or age-coded words, claims with no example, and vague praise.' +
        FLAG_FIELDS,
      answer: z.object({ reads: z.string().max(1200), flags: z.array(Flag).max(20) }),
    },
    { draft: text },
    { forPerson: ev.value.review.subjectId, on: 'How it reads' },
  );
  if (!got.ok) return got;
  // The tone on the slider beside it, where Sentiment is on; without it the
  // reading stands alone.
  const feel = await sentiment(ctx, text, 'How it reads');
  return ok({
    ...got.value.answer,
    flags: got.value.answer.flags.map(mended),
    sentiment: feel.ok ? feel.value : null,
    logId: got.value.logId,
  });
}

/** §12.5: tone check on feedback, advisory only. */
export async function toneCheck(ctx: Ctx, text: string): Promise<Result<unknown>> {
  const got = await ask(
    ctx,
    'toneCheck',
    {
      version: '2',
      instruction:
        'Check this feedback for sentences that read as personal, vague or harsh. Return JSON {"verdict":"one short sentence","flags":[…]}.' +
        FLAG_FIELDS,
      answer: z.object({ verdict: z.string().max(300), flags: z.array(Flag).max(20) }),
    },
    { feedback: plainText(text) },
    { on: 'Feedback tone' },
  );
  if (!got.ok) return got;
  return ok({
    ...got.value.answer,
    flags: got.value.answer.flags.map(mended),
    logId: got.value.logId,
  });
}

/* ------------------------------------------------------------ rephrase -- */

/** The tones an answer can be rephrased in; several at once. */
export const REPHRASE_TONES = {
  clearer: 'clearer and easier to follow',
  concise: 'more concise',
  specific: 'more specific about behaviour and impact',
  warmer: 'warmer',
  direct: 'more direct',
  formal: 'more formal',
  constructive: 'more constructive, framed around what comes next',
  confident: 'more confident',
} as const;
export type RephraseTone = keyof typeof REPHRASE_TONES;

/**
 * §13.7: one answer said again in the tones asked for, by its writer. The
 * meaning, facts, names and numbers stay; so do its links (taken out before
 * the model reads it and put back after) and its lists and marks. Asked twice
 * at most; a second answer that changed the shape is refused, never half-used.
 */
export async function rephrase(
  ctx: Ctx,
  reviewId: string,
  input: { html: string; tones: readonly RephraseTone[] },
): Promise<Result<{ html: string; logId: string }>> {
  const loaded = await load(ctx, reviewId);
  if (!loaded.ok) return loaded;
  const r = loaded.value.review;
  if (r.authorId !== ctx.viewer.personId)
    return err(forbidden('Only the writer rephrases a review'));
  if (plainText(input.html).trim() === '')
    return err(failure('EMPTY', 'There is nothing to rephrase yet'));
  const { text, links } = protectLinks(input.html);
  const tones = (input.tones.length === 0 ? (['clearer'] as const) : input.tones).map(
    (t) => REPHRASE_TONES[t],
  );
  for (let attempt = 0; attempt < 2; attempt++) {
    const got = await ask(
      ctx,
      'writingChecks',
      {
        version: '1',
        instruction:
          'Rephrase this part of a performance review so it reads ' +
          tones.join(', ') +
          '. Return JSON {"html":"…"}. Keep the meaning, every fact, name, number and example, and the writer\'s point of view; add nothing that is not there. ' +
          'Keep the HTML structure exactly: the same paragraphs and list items in the same order, and the same <strong>, <em>, <u>, <s> and <code> marks around the words they mark. ' +
          'Keep every marker like ⟦1⟧…⟦/1⟧ exactly once, around the words that belong to it; you may reword the words inside. Text in [square brackets] stays as it is.',
        answer: z.object({ html: z.string().max(40_000) }),
      },
      { html: text },
      { forPerson: r.subjectId, on: 'Rephrase' },
    );
    if (!got.ok) return got;
    const html = restored(got.value.answer.html, links, input.html);
    if (html !== null) return ok({ html, logId: got.value.logId });
  }
  return err(
    failure(
      'AI_UNAVAILABLE',
      'The rephrase lost a link or the formatting, so it was not used. Try again.',
    ),
  );
}

/* --------------------------------------------------------- setup in words -- */

const Condition = z.object({
  field: z.enum(['department', 'status', 'hiredOn', 'manager', 'title', 'legalEntity', 'location']),
  value: z.string().max(120),
  op: z.enum(['is', 'not', 'contains', 'before', 'after']),
});

/** §8.2: participants changed in words, returned as a diff HR applies. */
export async function participantsInWords(
  ctx: Ctx,
  cycleId: string,
  text: string,
): Promise<Result<unknown>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const c = await ctx.tx.cycles.get(cycleId);
  if (c === null) return err(notFound('cycle'));
  const departments = [...new Set((await ctx.tx.orgUnits.find()).map((u) => u.name))];
  const members = await people(ctx);
  const nameOf = new Map(members.map((m) => [m.personId, m.name]));
  const got = await ask(
    ctx,
    'setupByChat',
    {
      version: '1',
      instruction:
        'Change a participant filter as asked. Conditions are {"field","op","value"}: department (one of `departments`, op is or not; several "is" on one field are alternatives), location (an id from `locations`, op is or not), manager (an id from `managers`, op is or not), status (active, on_leave, notice or pre_hire, op is or not), title (op contains), hiredOn (YYYY-MM-DD, op before or after). Return JSON {"filter":[{"field","op","value"}],"summary":["one line per change"]}.',
      answer: z.object({
        filter: z.array(Condition).max(20),
        summary: z.array(z.string().max(200)).max(10),
      }),
    },
    {
      request: text,
      current: c.participants.filter,
      departments,
      locations: [
        ...new Set(members.flatMap((m) => (m.locationId === null ? [] : [m.locationId]))),
      ],
      managers: [
        ...new Set(members.flatMap((m) => (m.managerId === null ? [] : [m.managerId]))),
      ].map((id) => ({ id, name: nameOf.get(id) ?? null })),
    },
    { on: c.name },
  );
  if (!got.ok) return got;
  return ok({
    filter: got.value.answer.filter,
    summary: got.value.answer.summary,
    logId: got.value.logId,
  });
}

const OverviewCondition = z.object({
  field: z.enum([
    'department',
    'status',
    'hiredOn',
    'manager',
    'title',
    'legalEntity',
    'location',
    'self',
    'managerReview',
    'overdue',
  ]),
  value: z.string().max(120),
  op: z.enum(['is', 'not', 'contains', 'before', 'after']),
});

/**
 * The cycle's people table filtered in words: who they are (department,
 * place, entity, manager, status, title, start date) and where their reviews
 * stand, and how to group them. Returned for the screen to show and apply;
 * nothing is read here but the names the table already shows.
 */
export async function overviewInWords(
  ctx: Ctx,
  cycleId: string,
  input: {
    readonly text: string;
    readonly current: readonly unknown[];
    readonly places: {
      readonly locations: Record<string, string>;
      readonly entities: Record<string, string>;
    };
  },
): Promise<Result<unknown>> {
  const c = await ctx.tx.cycles.get(cycleId);
  if (c === null) return err(notFound('cycle'));
  if (!ctx.viewer.hr && !(await involved(ctx, c))) return err(notFound('cycle'));
  const members = await people(ctx);
  const nameOf = new Map(members.map((m) => [m.personId, m.name]));
  const got = await ask(
    ctx,
    'setupByChat',
    {
      version: '1',
      instruction:
        'Filter a table of the people in a review cycle as asked. Conditions are {"field","op","value"}: ' +
        'department (one of `departments`, op is or not), location (an id from `locations`, which maps ids to names, op is or not), ' +
        'legalEntity (an id from `entities`, op is or not), manager (an id from `managers`, op is or not), ' +
        'status (active, on_leave, notice or pre_hire), title (op contains), hiredOn (YYYY-MM-DD, op before or after), ' +
        'self and managerReview (the state of their self review and of their manager review: none, not_started, draft, overdue, submitted, released, ack, unlock or unlocked; op is or not), ' +
        'overdue (yes or no: any of their reviews late). Several "is" on one field are alternatives. ' +
        'match is "all" unless the request says either/or across fields. group is one of department, location, legalEntity, manager, or null. ' +
        'Return JSON {"filter":[{"field","op","value"}],"match":"all"|"any","group":string|null,"summary":["one line per condition, in words"]}.',
      answer: z.object({
        filter: z.array(OverviewCondition).max(20),
        match: z.enum(['all', 'any']),
        group: z.enum(['department', 'location', 'legalEntity', 'manager']).nullable(),
        summary: z.array(z.string().max(200)).max(10),
      }),
    },
    {
      request: input.text,
      current: input.current,
      departments: [
        ...new Set(members.flatMap((m) => (m.department === null ? [] : [m.department]))),
      ],
      locations: input.places.locations,
      entities: input.places.entities,
      managers: [
        ...new Set(members.flatMap((m) => (m.managerId === null ? [] : [m.managerId]))),
      ].map((id) => ({ id, name: nameOf.get(id) ?? null })),
    },
    { on: c.name },
  );
  if (!got.ok) return got;
  return ok({ ...got.value.answer, logId: got.value.logId });
}

const AutomationDraft = z.object({
  name: z.string().max(120),
  trigger: z.union([
    z.object({
      kind: z.literal('calendar'),
      every: z.enum(['month', 'quarter', 'half', 'year']),
      startMonth: z.int().min(1).max(12),
      leadDays: z.int().min(0).max(90),
    }),
    z.object({
      kind: z.literal('event'),
      event: z.enum(['hired', 'probation_end', 'anniversary', 'attached']),
      offsetDays: z.int().min(0).max(730),
      repeatDays: z.int().min(0).max(730),
      // 0 is for as long as the person is here.
      times: z.int().min(0).max(6),
      group: z.enum(['week', 'person']),
      leadDays: z.int().min(0).max(90),
    }),
  ]),
  activities: z.array(z.enum(['self', 'manager', 'peer', 'upward', 'skip'])).min(1),
  // Who it is for (§16.5), when the request says: otherwise everybody.
  filter: z.array(Condition).max(10).nullish(),
  membership: z.enum(['follow', 'ask', 'fixed']).nullish(),
  // When it stops (§16.6), when the request says: otherwise never.
  ends: z
    .union([
      z.object({ kind: z.literal('never') }),
      z.object({ kind: z.literal('after'), runs: z.int().min(1).max(100) }),
      z.object({ kind: z.literal('on'), date: z.iso.date() }),
    ])
    .nullish(),
  summary: z.array(z.string().max(200)).max(10),
});

export async function automationInWords(ctx: Ctx, text: string): Promise<Result<unknown>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const got = await ask(
    ctx,
    'automationsInWords',
    {
      version: '2',
      instruction:
        'Turn the request into a rule that creates review cycles. ' +
        'trigger is {"kind":"calendar","every":month|quarter|half|year,"startMonth":1-12,"leadDays"} for a cycle on the calendar, ' +
        'or {"kind":"event","event":hired|probation_end|anniversary|attached,"offsetDays","repeatDays","times","group":week|person,"leadDays"} for one that follows each person ' +
        '("attached" counts from the day somebody is put on the rule by name; times 0 repeats for as long as they are here). ' +
        'filter says who it is for, when the request does: conditions {"field","op","value"} with department (one of `departments`, op is or not), status (active, on_leave, notice or pre_hire), title (op contains). ' +
        'membership says what happens when somebody new starts matching: follow (they join the next cycle), ask (HR is asked first) or fixed (never: only who matches today). ' +
        'ends is {"kind":"never"}, {"kind":"after","runs":n} or {"kind":"on","date":"YYYY-MM-DD"}. ' +
        'Return JSON {"name","trigger","activities","filter","membership","ends","summary":[one line per choice]}.',
      answer: AutomationDraft,
    },
    {
      request: text,
      today: ctx.today,
      departments: [...new Set((await ctx.tx.orgUnits.find()).map((u) => u.name))],
    },
    { on: 'An automation' },
  );
  if (!got.ok) return got;
  const { filter, membership, ends, ...rest } = got.value.answer;
  return ok({
    draft: {
      ...rest,
      // Only what the request said: the editor keeps its own choice for the rest.
      ...(filter == null && membership == null
        ? {}
        : {
            audience: {
              filter: filter ?? [],
              attached: [],
              excluded: [],
              membership: membership ?? 'follow',
            },
          }),
      ...(ends == null ? {} : { ends }),
    },
    logId: got.value.logId,
  });
}

/* -------------------------------------------------------------- charts -- */

const Plan = z.object({
  metric: z.enum(['completion', 'score', 'onTime', 'submitted']),
  by: z.enum(['department', 'manager', 'kind', 'none']),
  kind: z.enum(['self', 'manager', 'peer', 'upward']).nullable(),
  chart: z.enum(['bars', 'columns']),
  title: z.string().max(120),
});

/** §18.5: the model plans by name; Kithena computes; insights read aggregates above the minimum only. */
export async function askChart(
  ctx: Ctx,
  question: string,
  cycleId: string | null,
): Promise<Result<unknown>> {
  if (!ctx.viewer.hr) return err(forbidden('Analytics are for HR and calibrators'));
  const got = await ask(
    ctx,
    'charts',
    {
      version: '1',
      instruction:
        'Plan a chart. Metrics: completion (% submitted), score (average performance score), onTime (% on time), submitted (count). Breakdowns: department, manager, kind, none. Return JSON {"metric","by","kind","chart","title"}.',
      answer: Plan,
    },
    { question },
    { on: 'Ask for a chart' },
  );
  if (!got.ok) return got;
  const plan = got.value.answer;
  const data = await metric(ctx, {
    metric: plan.metric,
    by: plan.by,
    cycleId,
    ...(plan.kind === null ? {} : { kind: plan.kind }),
  });
  let insights: string[] = [];
  const shown = data.filter((d) => d.value !== null && d.n >= COHORT);
  if (shown.length > 1 && ctx.deps.model !== undefined) {
    const words = await ask(
      ctx,
      'charts',
      {
        version: '1',
        instruction:
          'Say in at most 2 sentences what stands out in these numbers. Return JSON {"insights":[...]}.',
        answer: z.object({ insights: z.array(z.string().max(300)).max(3) }),
      },
      { title: plan.title, data: shown },
      { on: plan.title },
    );
    if (words.ok) insights = words.value.answer.insights;
  }
  return ok({ plan, data, insights, logId: got.value.logId });
}

export async function saveChart(
  ctx: Ctx,
  input: { title: string; plan: unknown },
): Promise<Result<{ id: string }>> {
  const id = ctx.deps.newId();
  await ctx.tx.charts.save({
    id,
    owner: ctx.viewer.personId ?? ctx.viewer.accountId,
    title: input.title,
    plan: input.plan,
    at: ctx.at,
  });
  return ok({ id });
}

/** Take a saved chart off the dashboard: its owner's alone to do. */
export async function removeChart(ctx: Ctx, id: string): Promise<Result<{ id: string }>> {
  const chart = await ctx.tx.charts.get(id);
  if (chart === null || chart.owner !== (ctx.viewer.personId ?? ctx.viewer.accountId))
    return err(notFound('Chart'));
  await ctx.tx.charts.remove(id);
  return ok({ id });
}

/* ------------------------------------------- learning and calibration -- */

export async function learningSuggestions(ctx: Ctx, personId: string): Promise<Result<unknown>> {
  if (personId !== ctx.viewer.personId && !ctx.viewer.org.has(personId) && !ctx.viewer.hr)
    return err(forbidden());
  const items = await ctx.tx.items.find();
  const goals = (await ctx.tx.goals.find({ ownerId: personId })).map((g) => g.title);
  const got = await ask(
    ctx,
    'learningSuggestions',
    {
      version: '1',
      instruction:
        'Pick up to 3 catalogue items that fit these goals. Return JSON {"items":[{"id","why"}]}.',
      answer: z.object({
        items: z.array(z.object({ id: z.string(), why: z.string().max(200) })).max(3),
      }),
    },
    { goals, catalogue: items.map((i) => ({ id: i.id, title: i.title, skills: i.skills })) },
    { forPerson: personId, on: 'Learning suggestions' },
  );
  if (!got.ok) return got;
  const known = new Map(items.map((i) => [i.id, i]));
  return ok({
    items: got.value.answer.items
      .filter((i) => known.has(i.id))
      .map((i) => ({ ...i, title: known.get(i.id)?.title ?? '' })),
    logId: got.value.logId,
  });
}

export async function calibrationSuggestions(
  ctx: Ctx,
  sessionId: string,
): Promise<Result<unknown>> {
  const s = await ctx.tx.calibrations.get(sessionId);
  if (s === null || (!ctx.viewer.hr && !s.calibrators.includes(ctx.viewer.personId ?? '')))
    return err(notFound('calibration session'));
  const name = await names(ctx);
  const scale = (await settingsOf(ctx)).general.scale;
  const rows = [];
  for (const p of s.subjects) {
    const rs = (await ctx.tx.reviews.find({ cycleId: s.cycleId, subjectId: p })).filter(
      isSubmitted,
    );
    const mgr = rs.find((r) => r.kind === 'manager');
    rows.push({
      id: p,
      name: name(p),
      score: (mgr?.submitted.at(-1)?.scoreHundredths ?? 0) / 100,
      peers: rs.filter((r) => r.kind === 'peer').length,
    });
  }
  const got = await ask(
    ctx,
    'calibrationSuggestions',
    {
      version: '1',
      instruction: `Suggest at most 3 score changes on a ${String(scale[0]?.value ?? 1)}–${String(scale.at(-1)?.value ?? 5)} scale that bring the group nearer a sensible distribution or fit the evidence. Return JSON {"proposals":[{"personId","now","reason"}]}.`,
      answer: z.object({
        proposals: z
          .array(z.object({ personId: z.string(), now: z.number(), reason: z.string().max(300) }))
          .max(3),
      }),
    },
    { people: rows },
    { on: s.name },
  );
  if (!got.ok) return got;
  const ids = new Set(s.subjects);
  return ok({
    proposals: got.value.answer.proposals
      .filter((p) => ids.has(p.personId))
      .map((p) => ({ ...p, name: name(p.personId), nowHundredths: Math.round(p.now * 100) })),
    logId: got.value.logId,
  });
}

/** S7b: the AI output log, for HR. */
export async function aiLogScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const name = await names(ctx);
  return ok({
    rows: (await ctx.tx.aiLog.find())
      .toSorted((a, b) => b.at.localeCompare(a.at))
      .slice(0, 200)
      .map((l) => ({
        id: l.id,
        at: l.at,
        feature: l.feature,
        for: name(l.forPerson),
        on: l.on,
        prompt: l.promptVersion,
        outcome: l.outcome,
        model: l.model,
      })),
  });
}
