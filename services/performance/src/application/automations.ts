import type { ActivityKind, CalendarDate } from '@kithena/contracts';
import { err, ok, type Result } from '@kithena/domain-kit';

import {
  admit,
  audienceOf,
  blueprintOf,
  calendarStarts,
  createOn,
  decline,
  freeze,
  fromBlueprint,
  groups,
  isoWeek,
  leftOut,
  repeatTrigger,
  stillRuns,
  type Audience,
  type Automation,
  type Ends,
  type Trigger,
} from '../domain/automation.js';
import {
  addDays,
  draftCycle,
  KINDS,
  type Condition,
  type Cycle,
  type PersonChoice,
} from '../domain/cycle.js';
import { audit, event, hrOnly, names, notFound, publish, type Ctx } from './context.js';
import { fieldsOf, filterable, scheduleOrLaunch } from './cycles.js';
import { people, subtitle, type Person } from './members.js';
import { settingsOf } from './settings.js';
import { ensureSeeded } from './templates.js';

/**
 * Automations (PRD §16, PRF-108 to PRF-110): rules that make scheduled
 * cycles, on a calendar with a lead time or from an event, previewed before
 * they run, with a warning where two would put the same people in
 * overlapping reviews. The sweep runs them once a day.
 *
 * A rule says who it covers (§16.5): a filter, people attached by hand, and
 * whether somebody who starts matching later joins by themselves, waits for
 * HR's yes, or stays out. It can repeat a whole cycle (§16.7) and stop after
 * a number of runs or on a date (§16.6).
 */

const SINCE = {
  hired: 'the start',
  probation_end: 'probation ends',
  anniversary: 'each anniversary',
  attached: 'they are added',
} as const;

/** A number of days as people say it: "3 months", "2 weeks", "10 days". */
const span = (days: number): string =>
  days > 0 && days % 30 === 0
    ? `${String(days / 30)} month${days === 30 ? '' : 's'}`
    : days > 0 && days % 7 === 0
      ? `${String(days / 7)} week${days === 7 ? '' : 's'}`
      : `${String(days)} day${days === 1 ? '' : 's'}`;

const label = (t: Trigger): string => {
  if (t.kind === 'calendar')
    return `Every ${t.every === 'half' ? 'half-year' : t.every}, ${String(t.leadDays)} days ahead`;
  const first =
    t.offsetDays === 0 ? `When ${SINCE[t.event]}` : `${span(t.offsetDays)} after ${SINCE[t.event]}`;
  const again =
    t.times === 0
      ? t.repeatDays > 0
        ? `, then every ${span(t.repeatDays)}`
        : ''
      : t.times > 1
        ? `, ${t.times === 2 ? 'twice' : `${String(t.times)} times`}`
        : '';
  return `${first}${again}${t.group === 'week' ? ', grouped by week' : ''}`;
};

/** Everybody: who a rule saved before audiences covered, and covers still. */
const EVERYBODY: Audience = {
  filter: [{ field: 'status', value: 'active' }],
  attached: [],
  excluded: [],
  membership: 'follow',
  roster: [],
  declined: [],
};
const audienceFor = (a: Automation): Audience => a.audience ?? EVERYBODY;

/** Who a rule covers today and who waits for HR's yes, less the people it skips. */
function cover(
  ctx: Ctx,
  a: Automation,
  all: readonly Person[],
): { readonly in: string[]; readonly waiting: string[] } {
  const who = audienceOf(audienceFor(a), all.map(filterable));
  if (a.skip.length === 0) return who;
  const out = new Set(all.filter((p) => leftOut(a.skip, p, ctx.today)).map((p) => p.personId));
  return {
    in: who.in.filter((id) => !out.has(id)),
    waiting: who.waiting.filter((id) => !out.has(id)),
  };
}

/** Everybody, each marked when a running cycle already reviews them: what "already in a cycle" leaves out. */
async function everybody(ctx: Ctx): Promise<Person[]> {
  const busy = new Set(
    (await ctx.tx.cycles.find())
      .filter((c) => c.state === 'in_progress')
      .flatMap((c) => c.snapshot?.subjects ?? []),
  );
  return (await people(ctx)).map((p) => ({ ...p, inCycle: busy.has(p.personId) }));
}

async function ensureSeededAutomations(ctx: Ctx): Promise<void> {
  if ((await ctx.tx.settings.get('automationsSeeded')) !== null) return;
  await ctx.tx.settings.set('automationsSeeded', { at: ctx.at });
  await ensureSeeded(ctx);
  const templates = (await settingsOf(ctx)).reviews.templates as Partial<
    Record<ActivityKind, string>
  >;
  const probation = (await ctx.tx.templates.find()).find((t) => t.name === 'Probation review')?.id;
  // The owner's example (§16.3), paused until HR turns it on: 3 months after the start, twice.
  await ctx.tx.automations.save({
    id: ctx.deps.newId(),
    name: 'Probation reviews',
    trigger: {
      kind: 'event',
      event: 'hired',
      offsetDays: 90,
      repeatDays: 90,
      times: 2,
      group: 'week',
      leadDays: 14,
    },
    activities: ['self', 'manager'],
    templates: probation === undefined ? templates : { self: probation, manager: probation },
    dueDays: { self: 7, manager: 14 },
    skip: ['on_leave'],
    paused: true,
    created: [],
    by: 'Kithena',
    at: ctx.at,
  });
}

interface Occurrence {
  readonly automationId: string;
  readonly name: string;
  readonly key: string;
  readonly start: CalendarDate;
  readonly createOn: CalendarDate;
  readonly people: readonly string[] | null;
}

function occurrences(
  ctx: Ctx,
  a: Automation,
  until: CalendarDate,
  all: readonly Person[],
): Occurrence[] {
  const t = a.trigger;
  const who = cover(ctx, a, all);
  let found: Occurrence[];
  if (t.kind === 'calendar')
    found = calendarStarts(t, ctx.today, 4)
      .filter((d) => d <= until)
      .map((start) => ({
        automationId: a.id,
        name: `${a.name} · ${start.slice(0, 7)}`,
        key: start,
        start,
        createOn: createOn(start, t.leadDays),
        // A rule saved before audiences keeps the cycle's own default: everybody, kept in step.
        people: a.audience === undefined ? null : who.in,
      }));
  else {
    const byId = new Map(all.map((p) => [p.personId, p]));
    const attached = new Map(audienceFor(a).attached.map((p) => [p.personId, p.at.slice(0, 10)]));
    const on = who.in
      .map((personId) => {
        const p = byId.get(personId);
        const date =
          t.event === 'probation_end'
            ? p?.probationEnd
            : t.event === 'attached'
              ? (attached.get(personId) ?? a.at.slice(0, 10))
              : p?.hiredOn;
        return { personId, on: (date ?? null) as CalendarDate | null };
      })
      .filter((p): p is { personId: string; on: CalendarDate } => p.on !== null);
    found = groups(t, on, until)
      .filter((g) => g.start >= addDays(ctx.today, -7) && g.start <= until)
      .map((g) => ({
        automationId: a.id,
        name:
          t.group === 'week'
            ? `${a.name}, week ${String(isoWeek(g.start))}`
            : `${a.name} · ${g.start}`,
        key: g.key,
        start: g.start,
        createOn: createOn(g.start, t.leadDays),
        people: g.people,
      }));
  }
  // The rule's end (§16.6): what it has made counts, and so does each run before this one.
  const out: Occurrence[] = [];
  let runs = a.created.length;
  for (const o of found) {
    if (a.created.some((x) => x.key === o.key)) {
      out.push(o);
      continue;
    }
    if (!stillRuns(a.ends, runs, o.start)) break;
    runs += 1;
    out.push(o);
  }
  return out;
}

/** What a rule's audience is, in words a list can show. */
function audienceLine(a: Automation, covered: number): string {
  const au = audienceFor(a);
  const who = `${String(covered)} ${covered === 1 ? 'person' : 'people'}`;
  return au.membership === 'follow'
    ? `${who} now, and anybody who matches later`
    : au.membership === 'ask'
      ? `${who}; new matches wait for your yes`
      : `${who}, and nobody new`;
}

/** The rules with people who started matching and wait for HR's yes: what the overview offers. */
export async function waitingRules(
  ctx: Ctx,
  all: readonly Person[],
): Promise<{ id: string; name: string; waiting: number }[]> {
  return (await ctx.tx.automations.find())
    .filter((a) => !a.paused)
    .map((a) => ({ id: a.id, name: a.name, waiting: cover(ctx, a, all).waiting.length }))
    .filter((a) => a.waiting > 0);
}

export async function automationsScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  await ensureSeededAutomations(ctx);
  const until = addDays(ctx.today, 183);
  const list = await ctx.tx.automations.find();
  const name = await names(ctx);
  const all = await everybody(ctx);
  const rows = [];
  const windows: {
    id: string;
    start: CalendarDate;
    end: CalendarDate;
    people: Set<string> | null;
  }[] = [];
  for (const a of list) {
    const next = occurrences(ctx, a, until, all);
    const who = cover(ctx, a, all);
    rows.push({
      id: a.id,
      name: a.name,
      trigger: a.trigger,
      label: label(a.trigger),
      paused: a.paused,
      activities: [...a.activities],
      next: next.slice(0, 6).map((o) => ({ ...o, people: o.people?.map(name) ?? null })),
      created: a.created.length,
      membership: audienceFor(a).membership,
      covered: who.in.length,
      waiting: who.waiting.length,
      audience: audienceLine(a, who.in.length),
      ends: a.ends ?? { kind: 'never' },
      whole: a.blueprint !== undefined,
    });
    for (const o of next)
      windows.push({
        id: a.id,
        start: o.start,
        end: addDays(o.start, 28),
        people: o.people === null ? null : new Set(o.people),
      });
  }
  const cycles = (await ctx.tx.cycles.find()).filter((c) =>
    ['scheduled', 'in_progress', 'launching'].includes(c.state),
  );
  const overlaps = [];
  for (const w of windows)
    for (const c of cycles) {
      const end =
        Object.values(c.snapshot?.due ?? {})
          .toSorted()
          .at(-1) ?? addDays(c.start.date, 28);
      if (w.start > end || w.end < c.start.date) continue;
      const people =
        w.people === null
          ? (c.snapshot?.subjects.length ?? 0)
          : (c.snapshot?.subjects ?? []).filter((s) => w.people?.has(s)).length;
      if (people > 0)
        overlaps.push({
          automationId: w.id,
          automation: list.find((a) => a.id === w.id)?.name ?? '',
          cycle: c.name,
          people,
          from: w.start,
        });
    }
  return ok({
    rows,
    overlaps: overlaps.slice(0, 10),
    from: ctx.today,
    until,
    fields: fieldsOf(all),
    templates: (await ctx.tx.templates.find())
      .filter((t) => !t.archived)
      .map((t) => ({ id: t.id, name: t.name, purpose: t.purpose })),
  });
}

export async function automationScreen(ctx: Ctx, id: string): Promise<Result<unknown>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const a = await ctx.tx.automations.get(id);
  if (a === null) return err(notFound('automation'));
  const name = await names(ctx);
  const cycles = await ctx.tx.cycles.find();
  const all = await everybody(ctx);
  const byId = new Map(all.map((p) => [p.personId, p]));
  const next = occurrences(ctx, a, addDays(ctx.today, 183), all);
  const who = cover(ctx, a, all);
  const au = audienceFor(a);
  const attached = new Set(au.attached.map((p) => p.personId));
  const person = (personId: string) => ({
    personId,
    name: name(personId),
    subtitle: subtitle(byId.get(personId)),
  });
  return ok({
    automation: {
      ...a,
      audience: au,
      ends: a.ends ?? { kind: 'never' },
      label: label(a.trigger),
      whole: a.blueprint !== undefined,
    },
    audience: audienceLine(a, who.in.length),
    // Who it covers today: attached by hand first, then by the filter, each by name.
    people: who.in
      .map((personId) => ({ ...person(personId), attached: attached.has(personId) }))
      .toSorted((x, y) => Number(y.attached) - Number(x.attached) || x.name.localeCompare(y.name)),
    waiting: who.waiting.map(person),
    excluded: au.excluded.map((p) => ({ ...person(p.personId), reason: p.reason })),
    fields: fieldsOf(all),
    templates: (await ctx.tx.templates.find())
      .filter((t) => !t.archived)
      .map((t) => ({ id: t.id, name: t.name, purpose: t.purpose })),
    rows: [
      ...a.created.map((x) => {
        const c = cycles.find((y) => y.id === x.cycleId);
        return {
          key: x.key,
          start: c?.start.date ?? x.key,
          cycle: c?.name ?? 'Deleted',
          cycleId: x.cycleId,
          state: c?.state ?? null,
          people: (
            c?.snapshot?.subjects ??
            c?.participants.include.map((p) => p.personId) ??
            []
          ).map(name),
        };
      }),
      ...next
        .filter((o) => !a.created.some((x) => x.key === o.key))
        .map((o) => ({
          key: o.key,
          start: o.start,
          cycle: null,
          cycleId: null,
          state: null,
          createOn: o.createOn,
          people: o.people?.map(name) ?? [],
        })),
    ],
  });
}

/** What HR sends to save a rule: people by id; who added them and when is the server's to say. */
export interface AutomationInput extends Omit<
  Automation,
  'id' | 'created' | 'by' | 'at' | 'audience' | 'blueprint'
> {
  readonly audience?:
    | {
        readonly filter: readonly Condition[];
        readonly match?: 'all' | 'any' | undefined;
        readonly attached: readonly string[];
        readonly excluded: readonly string[];
        readonly membership: Audience['membership'];
      }
    | undefined;
}

/** Each person as a choice: the one already there, or a new one made now by the caller. */
const choices = (
  ctx: Ctx,
  ids: readonly string[],
  old: readonly PersonChoice[],
  reason: string | null = null,
): PersonChoice[] =>
  [...new Set(ids)].map(
    (personId) =>
      old.find((p) => p.personId === personId) ?? {
        personId,
        reason,
        by: ctx.viewer.name,
        at: ctx.at,
      },
  );

/**
 * The audience a save makes. A rule that stops following, or whose filter
 * changed while it was not, takes its roster from who matches now.
 */
function audienceFrom(
  ctx: Ctx,
  input: NonNullable<AutomationInput['audience']>,
  old: Audience | undefined,
  all: readonly Person[],
): Audience {
  const next: Audience = {
    filter: input.filter,
    match: input.match,
    attached: choices(ctx, input.attached, old?.attached ?? []),
    excluded: choices(ctx, input.excluded, old?.excluded ?? []),
    membership: input.membership,
    roster: old?.roster ?? [],
    declined: old?.declined ?? [],
  };
  if (next.membership === 'follow') return { ...next, roster: [], declined: [] };
  const same =
    old !== undefined &&
    old.membership !== 'follow' &&
    JSON.stringify([old.filter, old.match ?? 'all']) ===
      JSON.stringify([next.filter, next.match ?? 'all']);
  return same ? next : freeze(next, all.map(filterable));
}

export async function saveAutomation(
  ctx: Ctx,
  id: string | null,
  input: AutomationInput,
): Promise<Result<{ id: string }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const old = id === null ? null : await ctx.tx.automations.get(id);
  if (id !== null && old === null) return err(notFound('automation'));
  const a: Automation = {
    ...input,
    // An edit that says nothing about who keeps who it had.
    audience:
      input.audience === undefined
        ? old?.audience
        : audienceFrom(ctx, input.audience, old?.audience, await people(ctx)),
    blueprint: old?.blueprint,
    id: id ?? ctx.deps.newId(),
    created: old?.created ?? [],
    by: old?.by ?? ctx.viewer.name,
    at: old?.at ?? ctx.at,
  };
  await ctx.tx.automations.save(a);
  await audit(ctx, {
    kind: 'automation',
    action: id === null ? 'Created an automation' : 'Edited an automation',
    target: a.name,
    targetId: a.id,
    fields: Object.keys(input),
  });
  return ok({ id: a.id });
}

export async function pauseAutomation(
  ctx: Ctx,
  id: string,
  paused: boolean,
): Promise<Result<{ ok: true }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const a = await ctx.tx.automations.get(id);
  if (a === null) return err(notFound('automation'));
  await ctx.tx.automations.save({ ...a, paused });
  await audit(ctx, {
    kind: 'automation',
    action: paused ? 'Paused an automation' : 'Turned on an automation',
    target: a.name,
    targetId: id,
  });
  return ok({ ok: true });
}

export async function deleteAutomation(ctx: Ctx, id: string): Promise<Result<{ ok: true }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const a = await ctx.tx.automations.get(id);
  if (a === null) return err(notFound('automation'));
  await ctx.tx.automations.remove(id);
  await audit(ctx, {
    kind: 'automation',
    action: 'Deleted an automation',
    target: a.name,
    targetId: id,
  });
  return ok({ ok: true });
}

/**
 * Repeat a cycle (§16.7, PRF-198): a rule that makes it again, with all its
 * settings, for the people it was for. Whether new people join is asked
 * here, once: follow the filter, ask first, or keep to the people it has.
 */
export async function repeatCycle(
  ctx: Ctx,
  cycleId: string,
  input: {
    readonly name: string;
    readonly trigger: Trigger;
    readonly membership: Audience['membership'];
    readonly ends?: Ends | undefined;
    readonly paused: boolean;
  },
): Promise<Result<{ id: string }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const c = await ctx.tx.cycles.get(cycleId);
  if (c === null) return err(notFound('cycle'));
  const blueprint = blueprintOf(c);
  const on = KINDS.filter((k) => c.activities[k].on);
  const following: Audience = {
    filter: c.participants.filter,
    match: c.participants.match,
    attached: c.participants.include,
    excluded: c.participants.exclude,
    membership: input.membership,
    roster: [],
    declined: [],
  };
  const audience: Audience =
    input.membership === 'follow'
      ? following
      : c.snapshot === null
        ? freeze(following, (await people(ctx)).map(filterable))
        : // A launched cycle's own people are "the people it has": nobody the filter has gained since.
          { ...following, roster: [...c.snapshot.subjects] };
  const a: Automation = {
    id: ctx.deps.newId(),
    name: input.name,
    trigger: input.trigger,
    audience,
    ends: input.ends,
    blueprint,
    activities: on,
    templates: Object.fromEntries(
      on.flatMap((k) =>
        c.activities[k].templateId === null ? [] : [[k, c.activities[k].templateId]],
      ),
    ),
    dueDays: Object.fromEntries(
      on.map((k) => {
        const due = blueprint.activities[k].due;
        return [k, due.kind === 'relative' ? due.days : 14];
      }),
    ),
    skip: [],
    paused: input.paused,
    created: [],
    by: ctx.viewer.name,
    at: ctx.at,
  };
  await ctx.tx.automations.save(a);
  await audit(ctx, {
    kind: 'automation',
    action: 'Set a cycle to repeat',
    target: a.name,
    targetId: a.id,
    fields: [c.name],
  });
  return ok({ id: a.id });
}

/**
 * The setup's one button (§8.1), and what a cycle set to repeat adds to it
 * (§16.7): once it is scheduled or launched, the rule that makes it again,
 * from the setup as it stands on that day. Made once: unscheduling and
 * scheduling again finds the rule already there.
 */
export async function startCycle(
  ctx: Ctx,
  id: string,
): Promise<Awaited<ReturnType<typeof scheduleOrLaunch>>> {
  const started = await scheduleOrLaunch(ctx, id);
  if (!started.ok) return started;
  const c = await ctx.tx.cycles.get(id);
  const repeat = c?.repeat;
  if (c === null || repeat == null || repeat.automationId !== undefined) return started;
  const rule = await repeatCycle(ctx, id, {
    name: repeat.name,
    trigger: repeatTrigger(c.start.date, repeat),
    membership: repeat.membership,
    ends: repeat.ends,
    paused: false,
  });
  if (!rule.ok) return rule;
  await ctx.tx.cycles.save({ ...c, repeat: { ...repeat, automationId: rule.value.id } });
  return started;
}

/** Attach people to a rule by hand (§16.5): they are in whatever its filter says. */
export async function attachPeople(
  ctx: Ctx,
  id: string,
  personIds: readonly string[],
  reason: string | null,
): Promise<Result<{ ok: true }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const a = await ctx.tx.automations.get(id);
  if (a === null) return err(notFound('automation'));
  const au = audienceFor(a);
  await ctx.tx.automations.save({
    ...a,
    audience: {
      ...au,
      attached: choices(
        ctx,
        [...au.attached.map((p) => p.personId), ...personIds],
        au.attached,
        reason,
      ),
      excluded: au.excluded.filter((p) => !personIds.includes(p.personId)),
    },
  });
  await audit(ctx, {
    kind: 'automation',
    action: 'Attached people to an automation',
    target: a.name,
    targetId: id,
    fields: [String(personIds.length)],
  });
  return ok({ ok: true });
}

/** Take somebody out of a rule: no longer attached, and left out if its filter matches them. */
export async function detachPerson(
  ctx: Ctx,
  id: string,
  personId: string,
  reason: string | null,
): Promise<Result<{ ok: true }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const a = await ctx.tx.automations.get(id);
  if (a === null) return err(notFound('automation'));
  const au = audienceFor(a);
  const without = { ...au, attached: au.attached.filter((p) => p.personId !== personId) };
  const still = audienceOf(without, (await people(ctx)).map(filterable)).in.includes(personId);
  await ctx.tx.automations.save({
    ...a,
    audience: still
      ? {
          ...without,
          excluded: choices(
            ctx,
            [...au.excluded.map((p) => p.personId), personId],
            au.excluded,
            reason,
          ),
        }
      : without,
  });
  await audit(ctx, {
    kind: 'automation',
    action: 'Removed somebody from an automation',
    target: a.name,
    targetId: id,
  });
  return ok({ ok: true });
}

/** HR's answer about people who started matching a rule that asks first (§16.5). */
export async function decideMatches(
  ctx: Ctx,
  id: string,
  personIds: readonly string[],
  include: boolean,
): Promise<Result<{ ok: true }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const a = await ctx.tx.automations.get(id);
  if (a === null) return err(notFound('automation'));
  const au = audienceFor(a);
  // Only somebody who is waiting can be answered about.
  const waiting = new Set(cover(ctx, a, await everybody(ctx)).waiting);
  const asked = personIds.filter((p) => waiting.has(p));
  await ctx.tx.automations.save({
    ...a,
    audience: include ? admit(au, asked) : decline(au, asked),
  });
  await audit(ctx, {
    kind: 'automation',
    action: include
      ? 'Added new matches to an automation'
      : 'Left new matches out of an automation',
    target: a.name,
    targetId: id,
    fields: [String(asked.length)],
  });
  return ok({ ok: true });
}

/** Today's work for every running automation: each occurrence due is a scheduled cycle (§16.1). */
export async function runAutomations(ctx: Ctx): Promise<void> {
  const last = (await ctx.tx.settings.get('automationsRun')) as { day?: string } | null;
  if (last?.day === ctx.today) return;
  await ctx.tx.settings.set('automationsRun', { day: ctx.today });
  const all = await everybody(ctx);
  for (const a of await ctx.tx.automations.find()) {
    if (a.paused) continue;
    for (const o of occurrences(ctx, a, addDays(ctx.today, 366), all)) {
      if (o.createOn > ctx.today || a.created.some((x) => x.key === o.key)) continue;
      const cycle = await cycleFrom(ctx, a, o, all);
      const fresh = await ctx.tx.automations.get(a.id);
      if (fresh !== null)
        await ctx.tx.automations.save({
          ...fresh,
          created: [...fresh.created, { key: o.key, cycleId: cycle.id }],
        });
    }
  }
}

async function cycleFrom(
  ctx: Ctx,
  a: Automation,
  o: Occurrence,
  all: readonly Person[],
): Promise<Cycle> {
  const settings = await settingsOf(ctx);
  const made = draftCycle({
    id: ctx.deps.newId(),
    name: o.name,
    owner: 'Kithena',
    ownerName: 'Automation',
    start: o.start < ctx.today ? ctx.today : o.start,
    zone: settings.general.zone,
    at: ctx.at,
    templates: a.templates,
  });
  // A rule that repeats a whole cycle makes it again as it was; any other, from its own few settings.
  const base = a.blueprint === undefined ? made : fromBlueprint(made, a.blueprint);
  const au = audienceFor(a);
  const activities = Object.fromEntries(
    KINDS.map((k) => [
      k,
      {
        ...base.activities[k],
        on: a.activities.includes(k),
        templateId: a.templates[k] ?? null,
        due: { kind: 'relative' as const, days: a.dueDays[k] ?? 14, from: 'start' as const },
      },
    ]),
  ) as Cycle['activities'];
  const c: Cycle = {
    ...base,
    automationId: a.id,
    state: 'scheduled',
    ...(a.blueprint === undefined ? { activities, peer: { ...base.peer, all: true } } : {}),
    participants:
      o.people === null
        ? base.participants
        : a.trigger.kind === 'calendar' && au.membership === 'follow'
          ? // Follows the filter until it launches, so a hire in the lead time is in (§16.1).
            {
              filter: au.filter,
              match: au.match,
              include: au.attached,
              // Whoever the rule skips (on probation, say) is left out by name.
              exclude: [
                ...au.excluded,
                ...choices(
                  ctx,
                  audienceOf(au, all.map(filterable)).in.filter((id) => !o.people?.includes(id)),
                  [],
                  'Skipped by the rule',
                ),
              ],
              keepInStep: true,
            }
          : {
              filter: [],
              include: o.people.map((personId) => ({
                personId,
                reason: 'From the automation',
                by: 'Kithena',
                at: ctx.at,
              })),
              exclude: [],
              keepInStep: false,
            },
  };
  await ctx.tx.cycles.save(c);
  await publish(
    ctx,
    event(
      ctx,
      'performance.cycle.state_changed',
      { type: 'cycle', id: c.id },
      { cycleId: c.id, from: null, to: 'scheduled', reviews: 0 },
    ),
  );
  await audit(ctx, {
    kind: 'cycle',
    action: 'An automation scheduled a cycle',
    target: c.name,
    targetId: c.id,
  });
  ctx.touched.add(c.id);
  return c;
}
