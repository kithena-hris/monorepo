import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { FormAnswers, FormDefinition } from '@kithena/contracts';
import { err, ok, type Result } from '@kithena/domain-kit';
import { plainText, subjectView } from '@kithena/form-kit';

import { label } from '../domain/cycle.js';
import { isSubmitted, standing, type Review } from '../domain/review.js';
import { audit, hrOnly, names, notFound, type Ctx } from './context.js';
import { formOf } from './forms.js';
import { people, type Person } from './members.js';
import { load } from './reviews.js';
import { settingsOf } from './settings.js';
import { csvOf, xlsxOf, XLSX_TYPE, type Cell, type Sheet } from './sheet.js';
import { storedZip } from './zip.js';

/**
 * PDFs (PRD §20, PRF-048): one review, or a cycle's reviews in one file, each
 * with the subject's view applied when the reader is the subject, so a
 * private question never reaches paper. Noto Sans is embedded for People's
 * reason: "Łukasz" must print as Łukasz.
 *
 * A bulk export is the reader's choice: one PDF with a page per review, or a
 * zip with each review as its own PDF and an index of them all.
 *
 * ponytail: built in the request; a background job when a cycle outgrows one.
 */

const FONT_DIR = ['../../assets/fonts/', '../../../assets/fonts/']
  .map((p) => fileURLToPath(new URL(p, import.meta.url)))
  .find((dir) => existsSync(join(dir, 'OFL.txt')));
const font = (name: string) => (FONT_DIR === undefined ? 'Helvetica' : join(FONT_DIR, name));
const BODY = font('NotoSans_400Regular.ttf');
const BOLD = font('NotoSans_700Bold.ttf');

interface Page {
  readonly title: string;
  /** For the zip's index: whose, which review, by whom, when, the score. */
  readonly index: readonly string[];
  readonly lines: readonly string[];
  readonly definition: FormDefinition;
  readonly answers: FormAnswers;
  readonly score: string | null;
  /** For a table (CSV, XLSX): the same review as a row. */
  readonly row: {
    readonly subjectId: string;
    readonly kind: string;
    readonly by: string;
    readonly submitted: string;
    /** The score as a number on the scale, 3.8, and the scale's word for it. */
    readonly score: number | null;
    readonly word: string | null;
    readonly calibrated: boolean;
  };
}

/** One answer in words, as a reader of the PDF or an export sees it. */
export const answerText = (def: FormDefinition, id: string, answers: FormAnswers): string => {
  const q = def.sections.flatMap((s) => s.questions).find((x) => x.id === id);
  const v = answers[id]?.value;
  if (q === undefined || v === undefined || v === null) return '—';
  if (q.type === 'scale') return q.options.find((o) => o.value === v)?.label ?? String(v);
  if (q.type === 'binary') return v === true ? q.yes : q.no;
  if (q.type === 'choice')
    return (Array.isArray(v) ? v : [String(v)])
      .map((x) => q.options.find((o) => o.id === x)?.label ?? x)
      .join(', ');
  if (typeof v === 'string') return plainText(v);
  return String(v);
};

function draw(pages: readonly Page[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margin: 48,
      info: { Title: pages[0]?.title ?? 'Review', Producer: 'Kithena' },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => {
      resolve(Buffer.concat(chunks));
    });
    doc.on('error', reject);
    pages.forEach((p, i) => {
      if (i > 0) doc.addPage();
      doc.font(BOLD).fontSize(18).fillColor('#111827').text(p.title);
      doc.moveDown(0.3);
      doc.font(BODY).fontSize(10).fillColor('#6b7280');
      for (const l of p.lines) doc.text(l);
      doc.moveDown(0.8);
      for (const s of p.definition.sections) {
        doc.font(BOLD).fontSize(12).fillColor('#111827').text(s.title);
        doc.moveDown(0.3);
        for (const q of s.questions) {
          doc.font(BOLD).fontSize(10).fillColor('#111827').text(q.prompt);
          const shown =
            q.type === 'performance_score'
              ? (p.score ?? '—')
              : answerText(p.definition, q.id, p.answers);
          doc.font(BODY).fontSize(10).fillColor('#374151').text(shown);
          const comment = p.answers[q.id]?.comment;
          if (comment) doc.fillColor('#6b7280').text(`Comment: ${plainText(comment)}`);
          doc.moveDown(0.5);
        }
        doc.moveDown(0.4);
      }
    });
    doc.end();
  });
}

async function pageOf(ctx: Ctx, r: Review, asSubject: boolean): Promise<Page | null> {
  const form = await formOf(ctx, r);
  if (form === null) return null;
  const name = await names(ctx);
  const c = r.cycleId === null ? null : await ctx.tx.cycles.get(r.cycleId);
  const view = asSubject
    ? subjectView(form, standing(r))
    : { definition: form, answers: standing(r) };
  const s = r.calibrated?.hundredths ?? r.submitted.at(-1)?.scoreHundredths ?? null;
  const scale = (await settingsOf(ctx)).general.scale;
  const word =
    s === null
      ? null
      : scale.reduce(
          (best, o) => (Math.abs(o.value - s / 100) <= Math.abs(best.value - s / 100) ? o : best),
          scale[0] ?? { value: 0, label: '' },
        ).label;
  const kind = label(r.kind);
  const by = asSubject && r.confidential ? 'A colleague' : name(r.authorId);
  const submitted = r.submitted.at(-1)?.at.slice(0, 10) ?? '';
  return {
    title: `${kind.charAt(0).toUpperCase()}${kind.slice(1)}: ${name(r.subjectId)}`,
    index: [
      name(r.subjectId),
      `${kind.charAt(0).toUpperCase()}${kind.slice(1)}`,
      by,
      submitted,
      s === null ? '' : (s / 100).toFixed(1),
    ],
    lines: [
      c?.name ?? '',
      asSubject && r.confidential ? 'Written by a colleague' : `By ${name(r.authorId)}`,
      `Submitted ${r.submitted.at(-1)?.at.slice(0, 10) ?? '—'}`,
    ].filter((x) => x !== ''),
    definition: view.definition,
    answers: view.answers,
    score: s === null ? null : `${(s / 100).toFixed(1)} · ${word ?? ''}`,
    row: {
      subjectId: r.subjectId,
      kind: r.kind,
      by,
      submitted,
      score: s === null ? null : s / 100,
      word,
      calibrated: r.calibrated !== undefined && r.calibrated !== null,
    },
  };
}

/** One review's PDF, for whoever may read it, as they may read it. */
export async function reviewPdf(
  ctx: Ctx,
  id: string,
): Promise<Result<{ filename: string; base64: string }>> {
  const loaded = await load(ctx, id);
  if (!loaded.ok) return loaded;
  const page = await pageOf(ctx, loaded.value.review, loaded.value.access === 'subject');
  if (page === null) return err(notFound('form'));
  await audit(ctx, {
    kind: 'review',
    action: 'Downloaded a review as PDF',
    target: page.title,
    targetId: id,
  });
  return ok({
    filename: `${page.title.replaceAll(/[^\w -]+/gu, '')}.pdf`,
    base64: (await draw([page])).toString('base64'),
  });
}

/** A file name without what a file system would refuse. */
const safe = (name: string): string =>
  name.replaceAll(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'Review';

/** The zip: each review its own PDF, named for whose it is, and `index.csv` listing them. */
async function zipOf(pages: readonly Page[]): Promise<Buffer> {
  const used = new Set<string>();
  const files: { name: string; bytes: Uint8Array }[] = [];
  for (const p of pages) {
    const base = safe(`${p.index[0] ?? ''} - ${p.index[1] ?? ''}`);
    let name = `${base}.pdf`;
    for (let n = 2; used.has(name); n += 1) name = `${base} (${String(n)}).pdf`;
    used.add(name);
    files.push({ name, bytes: await draw([p]) });
  }
  const rows = [
    ['File', 'Subject', 'Review', 'Written by', 'Submitted', 'Score'],
    ...pages.map((p, i) => [files[i]?.name ?? '', ...p.index]),
  ];
  return Buffer.from(
    storedZip([{ name: 'index.csv', bytes: new TextEncoder().encode(csvOf(rows)) }, ...files]),
  );
}

/* -------------------------------------------------------------- tables -- */

const cap = (kind: string): string => {
  const word = label(kind);
  return `${word.charAt(0).toUpperCase()}${word.slice(1)}`;
};

/** What every row says before its answers: who, where they sit, which review, by whom, the score. */
const LEAD = [
  'Person',
  'Job title',
  'Department',
  'Manager',
  'Review',
  'Written by',
  'Submitted',
  'Performance score',
  'Rating',
  'Calibrated',
];

function lead(
  p: Page,
  who: ReadonlyMap<string, Person>,
  name: (id: string | null) => string,
): Cell[] {
  const person = who.get(p.row.subjectId);
  return [
    name(p.row.subjectId),
    person?.title ?? '',
    person?.department ?? '',
    person?.managerId == null ? '' : name(person.managerId),
    cap(p.row.kind),
    p.row.by,
    p.row.submitted,
    p.row.score,
    p.row.word ?? '',
    p.row.calibrated ? 'Yes' : '',
  ];
}

/** Each question a page answers, as a column: its prompt, and a second for its comment where one was left. */
function answersOf(p: Page): Map<string, Cell> {
  const out = new Map<string, Cell>();
  for (const q of p.definition.sections.flatMap((s) => s.questions)) {
    if (q.type === 'performance_score') continue;
    const v = p.answers[q.id]?.value;
    out.set(
      q.prompt,
      typeof v === 'number' && q.type === 'number' ? v : answerText(p.definition, q.id, p.answers),
    );
    const comment = p.answers[q.id]?.comment;
    if (comment) out.set(`${q.prompt} (comment)`, plainText(comment));
  }
  return out;
}

/** Rows of reviews under one header: the lead, then every question any of them answers, in the order met. */
function tableOf(
  pages: readonly Page[],
  who: ReadonlyMap<string, Person>,
  name: (id: string | null) => string,
): Cell[][] {
  const answered = pages.map(answersOf);
  const prompts = [...new Set(answered.flatMap((a) => [...a.keys()]))];
  return [
    [...LEAD, ...prompts],
    ...pages.map((p, i) => [
      ...lead(p, who, name),
      ...prompts.map((q) => answered[i]?.get(q) ?? null),
    ]),
  ];
}

/**
 * A cycle's reviews as a workbook (PRF-200): a Summary of one row a person
 * with the score that stands, then a sheet for each kind of review, whose
 * questions are its columns. One kind's questions never widen another's sheet.
 */
function sheetsOf(
  pages: readonly Page[],
  who: ReadonlyMap<string, Person>,
  name: (id: string | null) => string,
): Sheet[] {
  const kinds = [...new Set(pages.map((p) => p.row.kind))];
  const subjects = [...new Set(pages.map((p) => p.row.subjectId))];
  const summary: Cell[][] = [
    [
      'Person',
      'Job title',
      'Department',
      'Manager',
      ...kinds.map(cap),
      'Performance score',
      'Rating',
    ],
    ...subjects.map((id) => {
      const mine = pages.filter((p) => p.row.subjectId === id);
      const person = who.get(id);
      // The manager's score is the one that stands; without one, whichever review carries a score.
      const scored =
        mine.find((p) => p.row.kind === 'manager' && p.row.score !== null) ??
        mine.find((p) => p.row.score !== null);
      return [
        name(id),
        person?.title ?? '',
        person?.department ?? '',
        person?.managerId == null ? '' : name(person.managerId),
        ...kinds.map((k) => mine.filter((p) => p.row.kind === k).length || null),
        scored?.row.score ?? null,
        scored?.row.word ?? '',
      ];
    }),
  ];
  return [
    { name: 'Summary', rows: summary },
    ...kinds.map((k) => ({
      name: `${cap(k)} reviews`,
      rows: tableOf(
        pages.filter((p) => p.row.kind === k),
        who,
        name,
      ),
    })),
  ];
}

export type ExportFormat = 'pdf' | 'zip' | 'csv' | 'xlsx';

const MEDIA: Readonly<Record<ExportFormat, string>> = {
  pdf: 'application/pdf',
  zip: 'application/zip',
  csv: 'text/csv; charset=utf-8',
  xlsx: XLSX_TYPE,
};

/**
 * PF5h: a cycle's reviews, as each subject would see them or in full for HR
 * (logged as a sensitive read): one PDF, a zip of a PDF each, or a table as
 * CSV or XLSX. `personIds` keeps it to the people picked in the overview.
 */
export async function cyclePdf(
  ctx: Ctx,
  cycleId: string,
  input: {
    full: boolean;
    kinds: string[];
    format?: ExportFormat | undefined;
    personIds?: readonly string[] | undefined;
  },
): Promise<Result<{ filename: string; base64: string; count: number; mediaType: string }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const c = await ctx.tx.cycles.get(cycleId);
  if (c === null) return err(notFound('cycle'));
  const only =
    input.personIds === undefined || input.personIds.length === 0 ? null : new Set(input.personIds);
  const pages: Page[] = [];
  for (const r of await ctx.tx.reviews.find({ cycleId })) {
    if (
      !isSubmitted(r) ||
      r.detached !== null ||
      (only !== null && !only.has(r.subjectId)) ||
      (input.kinds.length > 0 && !input.kinds.includes(r.kind))
    )
      continue;
    const p = await pageOf(ctx, r, !input.full);
    if (p !== null) pages.push(p);
  }
  const format = input.format ?? 'pdf';
  await audit(ctx, {
    kind: 'cycle',
    action: input.full
      ? 'Exported full reviews (sensitive read)'
      : 'Exported reviews as subjects see them',
    fields: [format],
    target: `${c.name} · ${String(pages.length)}`,
    targetId: cycleId,
  });
  if (pages.length === 0)
    return err({ code: 'EMPTY', message: 'No submitted reviews to export yet' });
  let bytes: Buffer;
  if (format === 'csv' || format === 'xlsx') {
    const who = new Map((await people(ctx)).map((p) => [p.personId, p]));
    const name = await names(ctx);
    // By person, then by kind, so one person's reviews sit together in a table.
    const sorted = pages.toSorted(
      (a, b) =>
        name(a.row.subjectId).localeCompare(name(b.row.subjectId)) ||
        a.row.kind.localeCompare(b.row.kind),
    );
    bytes =
      format === 'csv'
        ? Buffer.from(csvOf(tableOf(sorted, who, name)), 'utf8')
        : Buffer.from(xlsxOf(sheetsOf(sorted, who, name)));
  } else bytes = format === 'zip' ? await zipOf(pages) : await draw(pages);
  return ok({
    filename: `${safe(c.name)}.${format}`,
    base64: bytes.toString('base64'),
    count: pages.length,
    mediaType: MEDIA[format],
  });
}

/**
 * One person's cycle as one PDF (PRD §20, PRF-201): every submitted review
 * about them, as they may read it, the manager's first. What is filed to the
 * person in Documents, so it is the subject's view whoever asks for it.
 */
export async function subjectPdf(
  ctx: Ctx,
  cycleId: string,
  subjectId: string,
): Promise<Result<{ filename: string; base64: string; count: number }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const c = await ctx.tx.cycles.get(cycleId);
  if (c === null) return err(notFound('cycle'));
  const order = ['manager', 'self', 'peer', 'upward', 'skip'];
  const pages: Page[] = [];
  for (const r of (await ctx.tx.reviews.find({ cycleId }))
    .filter((x) => x.subjectId === subjectId && isSubmitted(x) && x.detached === null)
    .toSorted((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind))) {
    const p = await pageOf(ctx, r, true);
    if (p !== null) pages.push(p);
  }
  if (pages.length === 0)
    return err({ code: 'EMPTY', message: 'No submitted reviews about them yet' });
  const name = await names(ctx);
  await audit(ctx, {
    kind: 'cycle',
    action: 'Drew a person’s reviews as one PDF',
    target: `${c.name} · ${name(subjectId)}`,
    targetId: cycleId,
  });
  return ok({
    filename: `${safe(`${name(subjectId)} - ${c.name}`)}.pdf`,
    base64: (await draw(pages)).toString('base64'),
    count: pages.length,
  });
}

/** Who has something to file: everybody in the cycle with a submitted review about them. */
export async function filable(
  ctx: Ctx,
  cycleId: string,
): Promise<Result<{ rows: { personId: string; name: string }[] }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const name = await names(ctx);
  const subjects = new Set(
    (await ctx.tx.reviews.find({ cycleId }))
      .filter((r) => isSubmitted(r) && r.detached === null)
      .map((r) => r.subjectId),
  );
  return ok({
    rows: [...subjects]
      .map((personId) => ({ personId, name: name(personId) }))
      .toSorted((a, b) => a.name.localeCompare(b.name)),
  });
}
