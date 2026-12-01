import * as z from 'zod';

import { dayIn, moduleName } from './plain';
import type { Shown, View } from './model';

/**
 * The Inbox as a work queue: what the view and the conditions keep, in the
 * order chosen, under headings of the grouping chosen. Like work sits
 * together, so a pile is seen as a pile and can be done as one.
 *
 * Pure, over what a row says about itself: the page, its address and the
 * tests all call it. The address holds the conditions, the order and the
 * grouping, so nothing here trusts what it is given.
 */

export const FIELDS = [
  'module',
  'type',
  'from',
  'title',
  'due',
  'received',
  'read',
  'outcome',
] as const;
export const SORTS = ['smart', 'newest', 'oldest', 'due', 'name'] as const;
export const GROUPS = ['type', 'needs', 'due', 'module', 'person', 'received', 'none'] as const;

export type Sort = (typeof SORTS)[number];
export type Grouping = (typeof GROUPS)[number];

const Condition = z.object({
  key: z.enum(FIELDS),
  op: z.enum([
    'in',
    'not_in',
    'contains',
    'is',
    'between',
    'before',
    'after',
    'empty',
    'not_empty',
  ]),
  values: z.array(z.string().max(200)).max(50),
});
export type Condition = z.infer<typeof Condition>;

const Filter = z.object({
  match: z.enum(['all', 'any']).default('all'),
  conditions: z.array(Condition).max(20),
});
export type Filter = z.infer<typeof Filter>;

export const NO_FILTER: Filter = { match: 'all', conditions: [] };

/** The address's `filter`, read leniently: anything that is not a filter is no filter. */
export function parseFilter(text: string | null | undefined): Filter {
  if (text == null || text === '') return NO_FILTER;
  try {
    const read = Filter.safeParse(JSON.parse(text));
    return read.success ? read.data : NO_FILTER;
  } catch {
    return NO_FILTER;
  }
}

export const sortOf = (text: string | null | undefined): Sort =>
  SORTS.find((s) => s === text) ?? 'smart';

/** Work to do sits by what it is; a list by date is read as one, newest first. */
export const groupingOf = (text: string | null | undefined, view: View): Grouping =>
  GROUPS.find((g) => g === text) ?? (view === 'todo' || view === 'requests' ? 'type' : 'received');

/** The area of its module the work is in, where it has one of its own. */
export const areaOf = (i: Pick<Shown, 'area' | 'module'>): string | null =>
  i.area === null || i.area === moduleName(i.module) ? null : i.area;

/** Where the work lives, as its row says it: the module, and its area where it has one. */
export const typeOf = (i: Pick<Shown, 'area' | 'module'>): string => {
  const area = areaOf(i);
  return area === null ? moduleName(i.module) : `${moduleName(i.module)} › ${area}`;
};

const lower = (s: string): string => s.trim().toLowerCase();

function dateHolds(day: string | null, c: Condition): boolean {
  if (c.op === 'empty') return day === null;
  if (c.op === 'not_empty') return day !== null;
  if (day === null) return false;
  const [a = '', b = ''] = c.values;
  if (c.op === 'before') return a !== '' && day < a;
  if (c.op === 'after') return a !== '' && day > a;
  if (c.op === 'between') return (a === '' || day >= a) && (b === '' || day <= b);
  return false;
}

function textHolds(text: string | null, c: Condition): boolean {
  if (c.op === 'empty') return text === null || text === '';
  if (c.op === 'not_empty') return text !== null && text !== '';
  const wanted = lower(c.values[0] ?? '');
  if (text === null || wanted === '') return false;
  if (c.op === 'contains') return lower(text).includes(wanted);
  if (c.op === 'is') return lower(text) === wanted;
  return false;
}

function choiceHolds(value: string | null, c: Condition): boolean {
  if (c.op === 'empty') return value === null;
  if (c.op === 'not_empty') return value !== null;
  if (c.op === 'in') return value !== null && c.values.includes(value);
  if (c.op === 'not_in') return value === null || !c.values.includes(value);
  return false;
}

function holds(i: Shown, c: Condition, zone: string): boolean {
  switch (c.key) {
    case 'module':
      return choiceHolds(i.module, c);
    case 'type':
      return choiceHolds(typeOf(i), c);
    case 'read':
      return choiceHolds(i.unread ? 'unread' : 'read', c);
    case 'outcome':
      return choiceHolds(i.outcome?.label ?? null, c);
    case 'from':
      return textHolds(i.from?.name ?? null, c);
    case 'title':
      return textHolds(i.title, c);
    case 'due':
      return dateHolds(i.due, c);
    case 'received':
      return dateHolds(dayIn(i.at, zone), c);
  }
}

/** Which items a view shows, before any condition: the same lanes the counts are of. */
export function inView(i: Shown, view: View): boolean {
  switch (view) {
    case 'all':
      return i.lane !== 'task' || i.snoozedUntil === null;
    case 'done':
      return i.lane === 'done';
    case 'snoozed':
      return i.lane === 'task' && i.snoozedUntil !== null;
    case 'updates':
      return i.lane === 'update';
    case 'todo':
    case 'requests':
      return (i.lane === 'task' && i.snoozedUntil === null) || i.lane === 'request';
  }
}

const newest = (a: Shown, b: Shown): number => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0);
const byDue = (a: Shown, b: Shown): number =>
  (a.due ?? '9999') < (b.due ?? '9999') ? -1 : (a.due ?? '9999') > (b.due ?? '9999') ? 1 : 0;

const ORDER: Readonly<Record<Sort, (a: Shown, b: Shown) => number>> = {
  // What is theirs to act on first, the most pressing at the top, then the newest.
  smart: (a, b) => Number(a.dim) - Number(b.dim) || byDue(a, b) || newest(a, b),
  newest,
  oldest: (a, b) => -newest(a, b),
  due: (a, b) => byDue(a, b) || newest(a, b),
  name: (a, b) => a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }) || newest(a, b),
};

const DAY_MS = 86_400_000;
const addDays = (day: string, n: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

export interface Arranged {
  /**
   * What the group is, for a key and for the page to word: a type or a
   * person's name as it stands, a module's key, or one of the fixed headings
   * (`overdue`, `this_week`, `later`, `no_due`; `todo`, `waiting`, `fyi`;
   * `today`, `yesterday`, `earlier`). Null when nothing is grouped.
   */
  readonly key: string | null;
  /**
   * The module the group sits under, when the grouping is by area: a module's
   * areas follow each other, so the page names the module once, over them.
   * Null for any other grouping.
   */
  readonly section: string | null;
  readonly items: readonly Shown[];
}

/** Headings with an order of their own; any other grouping follows its first item. */
const FIXED: Partial<Readonly<Record<Grouping, readonly string[]>>> = {
  due: ['overdue', 'this_week', 'later', 'no_due'],
  needs: ['todo', 'waiting', 'fyi', 'done'],
  received: ['today', 'yesterday', 'earlier'],
};

function headingOf(i: Shown, grouping: Grouping, today: string, zone: string): string {
  switch (grouping) {
    case 'type':
      return typeOf(i);
    case 'module':
      return i.module;
    case 'person':
      return i.from?.name ?? '';
    case 'needs':
      return i.lane === 'task'
        ? 'todo'
        : i.lane === 'request'
          ? 'waiting'
          : i.lane === 'done'
            ? 'done'
            : 'fyi';
    case 'due':
      return i.due === null
        ? 'no_due'
        : i.due < today
          ? 'overdue'
          : i.due <= addDays(today, 7)
            ? 'this_week'
            : 'later';
    case 'received': {
      const day = dayIn(i.at, zone);
      return day === today ? 'today' : day === addDays(today, -1) ? 'yesterday' : 'earlier';
    }
    case 'none':
      return '';
  }
}

/**
 * The list as asked for: what the view, the conditions and the words kept, in
 * order, under its headings. A grouping with headings of its own keeps their
 * order (overdue before this week); any other follows the order of the items,
 * so the group holding the most pressing item comes first, and by area a
 * module's groups stay together under it. Nobody, or nothing, to group by
 * goes last.
 */
export function arrange(
  items: readonly Shown[],
  ask: {
    readonly view: View;
    readonly filter: Filter;
    readonly q: string;
    readonly sort: Sort;
    readonly grouping: Grouping;
  },
  now: string,
  zone: string,
): Arranged[] {
  const { conditions, match } = ask.filter;
  const words = lower(ask.q);
  const kept = items
    .filter((i) => inView(i, ask.view))
    .filter(
      (i) =>
        conditions.length === 0 ||
        (match === 'any'
          ? conditions.some((c) => holds(i, c, zone))
          : conditions.every((c) => holds(i, c, zone))),
    )
    .filter(
      (i) =>
        words === '' ||
        [i.title, i.summary, i.from?.name, i.area].some((t) =>
          (t ?? '').toLowerCase().includes(words),
        ),
    )
    .toSorted((a, b) => ORDER[ask.sort](a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  if (ask.grouping === 'none') {
    return kept.length === 0 ? [] : [{ key: null, section: null, items: kept }];
  }
  const today = dayIn(now, zone);
  const groups = new Map<string, Shown[]>();
  for (const i of kept) {
    const key = headingOf(i, ask.grouping, today, zone);
    groups.set(key, [...(groups.get(key) ?? []), i]);
  }
  const fixed = FIXED[ask.grouping];
  const keys =
    fixed === undefined
      ? [...groups.keys()].filter((k) => k !== '').concat(groups.has('') ? [''] : [])
      : fixed.filter((k) => groups.has(k));
  const arranged = keys.map((key) => {
    const among = groups.get(key) ?? [];
    return {
      key,
      section: ask.grouping === 'type' ? (among[0]?.module ?? null) : null,
      items: among,
    };
  });
  if (ask.grouping !== 'type') return arranged;
  // A module's areas together, the module holding the most pressing item first.
  const modules = [...new Set(arranged.map((g) => g.section))];
  return modules.flatMap((module) => arranged.filter((g) => g.section === module));
}

/** The hires waiting for their invitation among some items: who a pile of them is. */
export const hiresOf = (items: readonly Shown[]): string[] =>
  items
    .filter((i) => i.kind === 'people.setup' && i.lane === 'task')
    .map((i) => i.id.replace(/^people:setup:/u, ''));
