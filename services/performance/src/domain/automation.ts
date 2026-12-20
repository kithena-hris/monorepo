import type { ActivityKind, CalendarDate } from '@kithena/contracts';

import {
  KINDS,
  addDays,
  matches,
  resolve,
  type Condition,
  type Cycle,
  type Deadline,
  type Ends,
  type Filterable,
  type PersonChoice,
  type Repeat,
} from './cycle.js';

/**
 * Automations (PRD §16, PRF-108, PRF-109): cycles made on a calendar, with a
 * lead time, or from an event such as a hire, "3 months after the start,
 * repeated every 3 months, twice", grouped into one cycle per week.
 *
 * A rule also says who it covers (§16.5, PRF-196): a filter, people attached
 * by hand, and what happens to somebody who starts matching later; and when
 * it stops (§16.6, PRF-197).
 */

export type Trigger =
  | {
      readonly kind: 'calendar';
      readonly every: 'month' | 'quarter' | 'half' | 'year';
      /** The month the first occurrence starts in, 1–12. */
      readonly startMonth: number;
      readonly leadDays: number;
      /**
       * The first start, on a day of its own: every occurrence falls on that
       * day of its month. Absent, the first of `startMonth`, as every rule
       * saved before there was one.
       */
      readonly anchor?: CalendarDate | undefined;
    }
  | {
      readonly kind: 'event';
      /** `attached`: the day the person was attached to the rule (§16.5). */
      readonly event: 'hired' | 'probation_end' | 'anniversary' | 'attached';
      readonly offsetDays: number;
      readonly repeatDays: number;
      /** How many reviews each person gets; 0 repeats for as long as they are here. */
      readonly times: number;
      readonly group: 'week' | 'person';
      readonly leadDays: number;
    };

/**
 * Who a rule covers (§16.5). `follow` takes whoever matches at each run, so
 * a new hire is in the next one; `ask` holds a new match until HR says yes;
 * `fixed` keeps the rule to the people it matched when it was set.
 */
export interface Audience {
  readonly filter: readonly Condition[];
  readonly match?: 'all' | 'any' | undefined;
  /** People attached by hand, whatever the filter says. */
  readonly attached: readonly PersonChoice[];
  readonly excluded: readonly PersonChoice[];
  readonly membership: 'follow' | 'ask' | 'fixed';
  /** The people `ask` and `fixed` run on: matched when it was set, and let in since. */
  readonly roster: readonly string[];
  /** New matches HR said no to: never asked about again. */
  readonly declined: readonly string[];
}

export type { Ends };

export interface Automation {
  readonly id: string;
  readonly name: string;
  readonly trigger: Trigger;
  /** Absent on a rule saved before there was one: everybody, as it ran then. */
  readonly audience?: Audience | undefined;
  readonly ends?: Ends | undefined;
  /** A whole cycle's settings to repeat (§16.7); absent, the activities, forms and days below. */
  readonly blueprint?: Blueprint | undefined;
  readonly activities: readonly ActivityKind[];
  readonly templates: Readonly<Partial<Record<ActivityKind, string>>>;
  /** Days after the start each activity is due. */
  readonly dueDays: Readonly<Partial<Record<ActivityKind, number>>>;
  readonly skip: readonly ('on_leave' | 'in_review' | 'probation')[];
  readonly paused: boolean;
  readonly created: readonly { readonly key: string; readonly cycleId: string }[];
  readonly by: string;
  readonly at: string;
}

const month = (date: CalendarDate): number => Number(date.slice(5, 7));
const firstOf = (year: number, m: number): CalendarDate =>
  `${String(year)}-${String(m).padStart(2, '0')}-01` as CalendarDate;

/** A day `months` after `date`, on the same day of the month where the month has it. */
function addMonths(date: CalendarDate, months: number): CalendarDate {
  const total = Number(date.slice(0, 4)) * 12 + (month(date) - 1) + months;
  const year = Math.floor(total / 12);
  const m = (total % 12) + 1;
  const last = new Date(Date.UTC(year, m, 0)).getUTCDate();
  const d = Math.min(Number(date.slice(8, 10)), last);
  return `${String(year)}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}` as CalendarDate;
}

const STEP = { month: 1, quarter: 3, half: 6, year: 12 } as const;

/**
 * The calendar a cycle set to repeat asks for (§16.7): the next one a step
 * after its own start, on the same day of the month, so the rule never makes
 * again the cycle it came from.
 */
export function repeatTrigger(
  start: CalendarDate,
  repeat: Pick<Repeat, 'every' | 'leadDays'>,
): Extract<Trigger, { kind: 'calendar' }> {
  const anchor = addMonths(start, STEP[repeat.every]);
  return {
    kind: 'calendar',
    every: repeat.every,
    startMonth: month(anchor),
    leadDays: repeat.leadDays,
    anchor,
  };
}

/** The next calendar starts on or after `from` (§16.1), `count` of them. */
export function calendarStarts(
  t: Extract<Trigger, { kind: 'calendar' }>,
  from: CalendarDate,
  count: number,
): CalendarDate[] {
  const step = STEP[t.every];
  const out: CalendarDate[] = [];
  if (t.anchor !== undefined) {
    // From the first start on, never before it; ten years is as far as anybody plans.
    for (let k = 0; out.length < count && k <= 120 / step; k += 1) {
      const d = addMonths(t.anchor, k * step);
      if (d >= from) out.push(d);
    }
    return out;
  }
  let year = Number(from.slice(0, 4)) - 1;
  let m = t.startMonth;
  while (out.length < count) {
    const d = firstOf(year, m);
    if (d >= from) out.push(d);
    m += step;
    while (m > 12) {
      m -= 12;
      year += 1;
    }
    if (year > Number(from.slice(0, 4)) + 10) break;
  }
  return out;
}

/** The Monday of the week a date falls in: probation reviews share a cycle per week (§16.3). */
export function weekOf(date: CalendarDate): CalendarDate {
  const d = new Date(`${date}T00:00:00Z`);
  const back = (d.getUTCDay() + 6) % 7;
  return addDays(date, -back);
}

/** ISO week number, for "Probation reviews, week 42". */
export function isoWeek(date: CalendarDate): number {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 3 - ((d.getUTCDay() + 6) % 7));
  const jan4 = new Date(Date.UTC(d.getUTCFullYear(), 0, 4));
  return (
    1 +
    Math.round(((d.getTime() - jan4.getTime()) / 86_400_000 - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7)
  );
}

/**
 * Each review date one event makes: offset, then every `repeatDays`, `times`
 * in all. With no number of times it repeats up to `until`, which a rule
 * with no end needs: the dates are asked for a window at a time.
 */
export function eventDates(
  t: Extract<Trigger, { kind: 'event' }>,
  on: CalendarDate,
  until?: CalendarDate,
): CalendarDate[] {
  if (t.times > 0)
    return Array.from({ length: t.times }, (_, i) => addDays(on, t.offsetDays + i * t.repeatDays));
  const first = addDays(on, t.offsetDays);
  // Nothing to repeat on, or nowhere to stop: the one date.
  if (t.repeatDays <= 0 || until === undefined) return [first];
  const out: CalendarDate[] = [];
  for (let d = first; d <= until; d = addDays(d, t.repeatDays)) out.push(d);
  return out;
}

/** People whose review dates fall in the same week share one cycle (or one each). */
export function groups(
  t: Extract<Trigger, { kind: 'event' }>,
  people: readonly { readonly personId: string; readonly on: CalendarDate }[],
  until?: CalendarDate,
): { readonly key: string; readonly start: CalendarDate; readonly people: readonly string[] }[] {
  const out = new Map<string, { start: CalendarDate; people: string[] }>();
  for (const p of people)
    for (const d of eventDates(t, p.on, until)) {
      const start = t.group === 'week' ? weekOf(d) : d;
      const key = t.group === 'week' ? start : `${d}:${p.personId}`;
      const g = out.get(key) ?? { start, people: [] };
      g.people.push(p.personId);
      out.set(key, g);
    }
  return [...out]
    .map(([key, g]) => ({ key, ...g }))
    .toSorted((a, b) => a.start.localeCompare(b.start));
}

/* ----------------------------------------------------------- audience -- */

/** Everybody the filter matches who still works here; no filter matches nobody. */
function matched(a: Audience, members: readonly Filterable[]): string[] {
  if (a.filter.length === 0) return [];
  return members
    .filter((m) => m.status !== 'terminated' && matches(m, a.filter, a.match ?? 'all'))
    .map((m) => m.personId);
}

/**
 * Who a rule covers today (§16.5), and who waits for HR's yes. The filter or
 * the roster, then the people attached, less the excluded; nobody who left.
 */
export function audienceOf(
  a: Audience,
  members: readonly Filterable[],
): { readonly in: string[]; readonly waiting: string[] } {
  const here = new Set(members.filter((m) => m.status !== 'terminated').map((m) => m.personId));
  const now = matched(a, members);
  const base = a.membership === 'follow' ? now : a.roster;
  const out = new Set(base);
  for (const p of a.attached) out.add(p.personId);
  for (const p of a.excluded) out.delete(p.personId);
  const settled = new Set([...a.roster, ...a.declined, ...a.excluded.map((p) => p.personId)]);
  return {
    // In the members' own order, so a list reads the same on every run.
    in: members.map((m) => m.personId).filter((id) => out.has(id) && here.has(id)),
    waiting: a.membership === 'ask' ? now.filter((id) => !settled.has(id) && !out.has(id)) : [],
  };
}

/** Whether the rule leaves this person out today (§16.1): away, already being reviewed, or still on probation. */
export function leftOut(
  skip: Automation['skip'],
  p: {
    readonly status: string;
    readonly probationEnd: CalendarDate | string | null;
    readonly inCycle?: boolean | undefined;
  },
  today: CalendarDate,
): boolean {
  return (
    (skip.includes('on_leave') && p.status === 'on_leave') ||
    (skip.includes('in_review') && p.inCycle === true) ||
    (skip.includes('probation') && p.probationEnd !== null && p.probationEnd > today)
  );
}

/** The roster as the filter matches it now: taken when a rule stops following. */
export function freeze(a: Audience, members: readonly Filterable[]): Audience {
  return { ...a, roster: matched(a, members), declined: [] };
}

/** HR let new matches in. */
export function admit(a: Audience, personIds: readonly string[]): Audience {
  return {
    ...a,
    roster: [...new Set([...a.roster, ...personIds])],
    declined: a.declined.filter((id) => !personIds.includes(id)),
  };
}

/** HR said no to new matches: they are not asked about again. */
export function decline(a: Audience, personIds: readonly string[]): Audience {
  return { ...a, declined: [...new Set([...a.declined, ...personIds])] };
}

/** Whether a rule that has made `runs` cycles still makes the one starting on `start` (§16.6). */
export function stillRuns(ends: Ends | undefined, runs: number, start: CalendarDate): boolean {
  if (ends === undefined || ends.kind === 'never') return true;
  return ends.kind === 'after' ? runs < ends.runs : start <= ends.date;
}

/* ---------------------------------------------------------- blueprint -- */

/**
 * Everything about a cycle that repeats (§16.7, PRF-198): its activities and
 * forms, peers, who sees what, reminders. Every date is a number of days
 * from the start, because the start is the one thing that changes.
 */
export interface Blueprint extends Pick<
  Cycle,
  'description' | 'goals' | 'activities' | 'peer' | 'nominations' | 'reminders'
> {
  readonly visibility: Omit<Cycle['visibility'], 'release'> & {
    readonly release: {
      readonly mode: Cycle['visibility']['release']['mode'];
      readonly days: number | null;
    };
  };
  /**
   * How long the review period is, ending the day before the start: whole
   * months where the cycle's own was ("the six months before"), days otherwise.
   */
  readonly period: { readonly months: number } | { readonly days: number };
}

const daysBetween = (from: CalendarDate, to: CalendarDate): number =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

function periodOf(p: Cycle['period']): Blueprint['period'] {
  const after = addDays(p.to, 1);
  for (let months = 1; months <= 36; months += 1)
    if (addMonths(after, -months) === p.from) return { months };
  return { days: Math.max(1, daysBetween(p.from, p.to) + 1) };
}

/** A cycle's settings as a rule keeps them: each exact date as days from the start. */
export function blueprintOf(c: Cycle): Blueprint {
  const relative = (d: Deadline): Deadline =>
    d.kind === 'relative'
      ? d
      : { kind: 'relative', days: Math.max(0, daysBetween(c.start.date, d.date)), from: 'start' };
  return {
    description: c.description,
    goals: c.goals,
    activities: Object.fromEntries(
      KINDS.map((k) => [k, { ...c.activities[k], due: relative(c.activities[k].due) }]),
    ) as Cycle['activities'],
    peer: c.peer,
    nominations: relative(c.nominations),
    reminders: c.reminders,
    visibility: {
      ...c.visibility,
      release: {
        mode: c.visibility.release.mode,
        days:
          c.visibility.release.date === null
            ? null
            : Math.max(0, daysBetween(c.start.date, c.visibility.release.date)),
      },
    },
    period: periodOf(c.period),
  };
}

/** A fresh cycle with a blueprint's settings, its dates counted from the cycle's own start. */
export function fromBlueprint(base: Cycle, b: Blueprint): Cycle {
  const to = addDays(base.start.date, -1);
  return {
    ...base,
    description: b.description,
    goals: b.goals,
    activities: b.activities,
    peer: b.peer,
    nominations: b.nominations,
    reminders: b.reminders,
    period: {
      from:
        'months' in b.period
          ? addMonths(base.start.date, -b.period.months)
          : addDays(to, 1 - b.period.days),
      to,
    },
    visibility: {
      ...b.visibility,
      release: {
        mode: b.visibility.release.mode,
        date:
          b.visibility.release.days === null
            ? null
            : addDays(base.start.date, b.visibility.release.days),
      },
    },
  };
}

/** The last day anything in a cycle made from a blueprint is due, for overlap warnings. */
export const lastDue = (c: Pick<Cycle, 'start' | 'nominations' | 'activities'>): CalendarDate =>
  KINDS.filter((k) => c.activities[k].on)
    .map((k) => resolve(c, c.activities[k].due))
    .toSorted()
    .at(-1) ?? c.start.date;

/** When an automation's cycle is created: `leadDays` before it starts. */
export const createOn = (start: CalendarDate, leadDays: number): CalendarDate =>
  addDays(start, -leadDays);

export { month };
