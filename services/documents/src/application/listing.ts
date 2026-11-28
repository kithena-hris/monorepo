import * as z from 'zod';

/**
 * How the library's list is narrowed, ordered and grouped (B1): conditions
 * from the Filters dialog, one order, and at most one grouping. Pure, over
 * what a row says about itself, so the same list comes back for every page
 * of it. The address holds all three, so nothing here trusts what it is given.
 */

export const FIELDS = ['type', 'about', 'title', 'access', 'updated', 'expires'] as const;
export const SORTS = ['updated:desc', 'updated:asc', 'name:asc', 'name:desc'] as const;
export const GROUPS = ['type', 'person', 'access', 'month'] as const;

export type Sort = (typeof SORTS)[number];
export type Group = (typeof GROUPS)[number];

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

const NONE: Filter = { match: 'all', conditions: [] };

/** The address's `filter`, read leniently: anything that is not a filter is no filter. */
export function parseFilter(text: string | undefined): Filter {
  if (text === undefined || text === '') return NONE;
  try {
    const read = Filter.safeParse(JSON.parse(text));
    return read.success ? read.data : NONE;
  } catch {
    return NONE;
  }
}

export const sortOf = (text: string | undefined): Sort =>
  (SORTS as readonly string[]).includes(text ?? '') ? (text as Sort) : 'updated:desc';

export const groupOf = (text: string | null | undefined): Group | null =>
  (GROUPS as readonly string[]).includes(text ?? '') ? (text as Group) : null;

/** What a document says about itself, for narrowing and ordering. */
export interface Listed {
  readonly id: string;
  readonly title: string;
  readonly typeKey: string | null;
  readonly typeName: string | null;
  readonly subjectName: string | null;
  readonly level: 'private' | 'shared';
  readonly confidential: boolean;
  /** An instant, ISO: its first ten characters are the day, its first seven the month. */
  readonly updatedAt: string;
  readonly expiresOn: string | null;
}

/** Confidential first said, as the row's badge says it. */
export const accessOf = (d: Pick<Listed, 'level' | 'confidential'>): string =>
  d.confidential ? 'confidential' : d.level;

const lower = (s: string) => s.trim().toLowerCase();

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

function holds(d: Listed, c: Condition): boolean {
  switch (c.key) {
    case 'type':
      return choiceHolds(d.typeKey, c);
    case 'access':
      return choiceHolds(accessOf(d), c);
    case 'about':
      return textHolds(d.subjectName, c);
    case 'title':
      return textHolds(d.title, c);
    case 'updated':
      return dateHolds(d.updatedAt.slice(0, 10), c);
    case 'expires':
      return dateHolds(d.expiresOn, c);
  }
}

/** A name against a name, the same way wherever the service runs; nothing named goes last. */
const byName = (a: string | null, b: string | null): number =>
  a === null
    ? b === null
      ? 0
      : 1
    : b === null
      ? -1
      : a.localeCompare(b, 'en', { sensitivity: 'base' });

const ACCESS_ORDER = ['shared', 'private', 'confidential'];

/**
 * The list as asked for: what the conditions keep, in its groups, each in the
 * order chosen. Two documents never compare equal, so a page boundary falls
 * in the same place every time the list is worked out.
 */
export function arrange<T extends Listed>(
  docs: readonly T[],
  ask: { readonly filter: Filter; readonly sort: Sort; readonly group: Group | null },
): T[] {
  const { conditions, match } = ask.filter;
  const kept =
    conditions.length === 0
      ? docs
      : docs.filter((d) =>
          match === 'any'
            ? conditions.some((c) => holds(d, c))
            : conditions.every((c) => holds(d, c)),
        );
  const [by, direction] = ask.sort.split(':');
  const turn = direction === 'asc' ? 1 : -1;
  const inOrder = (a: T, b: T): number =>
    (by === 'name'
      ? byName(a.title, b.title)
      : a.updatedAt < b.updatedAt
        ? -1
        : a.updatedAt > b.updatedAt
          ? 1
          : 0) * turn;
  const inGroups = (a: T, b: T): number => {
    switch (ask.group) {
      case 'type':
        return byName(a.typeName, b.typeName);
      case 'person':
        return byName(a.subjectName, b.subjectName);
      case 'access':
        return ACCESS_ORDER.indexOf(accessOf(a)) - ACCESS_ORDER.indexOf(accessOf(b));
      case 'month': {
        const [x, y] = [a.updatedAt.slice(0, 7), b.updatedAt.slice(0, 7)];
        // Newest month first, unless the order asked for is oldest first.
        return x === y ? 0 : (x < y ? 1 : -1) * (ask.sort === 'updated:asc' ? -1 : 1);
      }
      case null:
        return 0;
    }
  };
  return kept.toSorted(
    (a, b) => inGroups(a, b) || inOrder(a, b) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
}
