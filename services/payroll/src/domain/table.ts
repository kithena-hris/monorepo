import type { Day } from './calendar.js';
import { ATTENTION, change, checksOf, type Change, type Check } from './checks.js';
import { categoryOf, type ItemCategory, type PayItem } from './items.js';
import { lossOfPay, type PayType, type ProrationRule, type Statement } from './pay.js';

/**
 * A month as the table a screen and a file both read (PRD §7, §8): one row an
 * employee, narrowed, grouped with subtotals, sorted and totalled here so the
 * screen and the export can never disagree about which rows there are.
 */

/** Who a row is about, as Payroll knows them. */
export interface Person {
  readonly personId: string;
  readonly name: string;
  /** The provider's personnel number. */
  readonly number: string | null;
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly costCentre: string | null;
  readonly managerId: string | null;
  readonly manager: string | null;
  readonly start: Day | null;
  readonly end: Day | null;
  readonly hasBank: boolean;
}

/**
 * What Time Off counted for somebody's month, beside what they are paid (PRD
 * §3): decimals as it sends them. Null on a row: it has not closed the month.
 */
export interface TimeFacts {
  /** Null: nobody said. */
  readonly workedHours: string | null;
  readonly overtimeHours: string;
  readonly unpaidDays: string;
  /** Working days away in the absences that began in the month, paid or not. */
  readonly leaveDays: string;
  /** What is left of their leave at the month's end, and what waits for a decision; null where Time Off did not say. */
  readonly leaveLeftDays: string | null;
  readonly leavePendingDays: string | null;
}

export interface Row extends Person {
  readonly payType: PayType;
  readonly currency: string;
  readonly monthlyMinor: number | null;
  /** Each category's part of the total: a deduction counts against it. */
  readonly byCategory: Readonly<Partial<Record<ItemCategory, number>>>;
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
  /** What the month pays less than a full one for days not worked; 0 for hourly pay. */
  readonly lossMinor: number;
  readonly change: Change | null;
  readonly checks: readonly Check[];
  readonly time: TimeFacts | null;
}

export function rowOf(
  person: Person,
  statement: Statement,
  previous: Statement | null,
  items: readonly PayItem[],
  thresholdPct: number,
  rule: ProrationRule,
  time: TimeFacts | null = null,
): Row {
  const byCategory: Partial<Record<ItemCategory, number>> = {};
  for (const l of statement.lines) {
    const category = categoryOf(items, l.itemKey);
    byCategory[category] =
      (byCategory[category] ?? 0) + (l.kind === 'deduction' ? -l.amountMinor : l.amountMinor);
  }
  return {
    ...person,
    payType: statement.payType,
    currency: statement.currency,
    monthlyMinor: statement.monthlyMinor,
    byCategory,
    grossMinor: statement.grossMinor,
    deductionsMinor: statement.deductionsMinor,
    totalMinor: statement.totalMinor,
    lossMinor: lossOfPay(statement, rule)?.totalMinor ?? 0,
    change: change(statement, previous, items),
    checks: checksOf({ statement, previous, person, thresholdPct }),
    time,
  };
}

/** `retro`: the rows a change made after a month was approved pays or takes back (PRD §5.7). */
export const VIEWS = ['all', 'attention', 'changed', 'retro', 'joiners', 'leavers'] as const;
export type View = (typeof VIEWS)[number];

export function inView(row: Row, view: View): boolean {
  switch (view) {
    case 'all':
      return true;
    case 'attention':
      return row.checks.some((c) => ATTENTION.includes(c));
    case 'changed':
      return row.change !== null && row.change.deltaMinor !== 0;
    case 'retro':
      return row.checks.includes('retro');
    case 'joiners':
      return row.checks.includes('joined');
    case 'leavers':
      return row.checks.includes('left');
  }
}

export const FIELDS = [
  'department',
  'location',
  'entity',
  'costCentre',
  'manager',
  'payType',
  'currency',
  'check',
] as const;
export type Field = (typeof FIELDS)[number];

/** What a row can be grouped by: everything a filter reads but its checks. */
export const GROUPS = FIELDS.filter((f): f is Exclude<Field, 'check'> => f !== 'check');
export type Group = (typeof GROUPS)[number];

export interface Cond {
  readonly field: Field;
  readonly op: 'any' | 'none';
  readonly values: readonly string[];
}

/** A row's value for a field: `''` is "none", and a manager is their id. */
const valuesOf = (row: Row, field: Field): readonly string[] =>
  field === 'check'
    ? row.checks
    : [field === 'manager' ? (row.managerId ?? '') : (row[field] ?? '')];

const labelOf = (row: Row, field: Group): string | null =>
  field === 'manager' ? row.manager : (row[field] ?? null);

export function matches(row: Row, conds: readonly Cond[], match: 'all' | 'any', q = ''): boolean {
  const asked = q.trim().toLowerCase();
  if (
    asked !== '' &&
    !row.name.toLowerCase().includes(asked) &&
    !(row.number ?? '').toLowerCase().includes(asked)
  )
    return false;
  if (conds.length === 0) return true;
  const test = (c: Cond): boolean => {
    const has = valuesOf(row, c.field).some((v) => c.values.includes(v));
    return c.op === 'any' ? has : !has;
  };
  return match === 'all' ? conds.every(test) : conds.some(test);
}

export interface Totals {
  readonly currency: string;
  readonly employees: number;
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
  readonly lossMinor: number;
  /** Against last month, over the rows that have one. */
  readonly deltaMinor: number;
  readonly byCategory: Readonly<Partial<Record<ItemCategory, number>>>;
}

/** One total a currency: amounts in different currencies are never added. */
export function totalsOf(rows: readonly Row[]): Totals[] {
  const out = new Map<string, Totals>();
  for (const r of rows) {
    const t = out.get(r.currency) ?? {
      currency: r.currency,
      employees: 0,
      grossMinor: 0,
      deductionsMinor: 0,
      totalMinor: 0,
      lossMinor: 0,
      deltaMinor: 0,
      byCategory: {},
    };
    const byCategory = { ...t.byCategory };
    for (const [category, amount] of Object.entries(r.byCategory) as [ItemCategory, number][])
      byCategory[category] = (byCategory[category] ?? 0) + amount;
    out.set(r.currency, {
      currency: r.currency,
      employees: t.employees + 1,
      grossMinor: t.grossMinor + r.grossMinor,
      deductionsMinor: t.deductionsMinor + r.deductionsMinor,
      totalMinor: t.totalMinor + r.totalMinor,
      lossMinor: t.lossMinor + r.lossMinor,
      deltaMinor: t.deltaMinor + (r.change?.deltaMinor ?? 0),
      byCategory,
    });
  }
  return [...out.values()].sort(
    (a, b) => b.employees - a.employees || a.currency.localeCompare(b.currency),
  );
}

export interface Grouped {
  /** `''` for the rows with no value. */
  readonly key: string;
  readonly label: string | null;
  readonly rows: readonly Row[];
  readonly totals: readonly Totals[];
}

const named = <T extends { readonly key: string; readonly label: string | null }>(a: T, b: T) =>
  Number(a.key === '') - Number(b.key === '') ||
  (a.label ?? '').localeCompare(b.label ?? '') ||
  a.key.localeCompare(b.key);

/** The rows in groups, by name, the nameless group last; one group of everything when not grouped. */
export function groupRows(rows: readonly Row[], by: Group | null): Grouped[] {
  if (by === null) return [{ key: '', label: null, rows, totals: totalsOf(rows) }];
  const groups = new Map<string, { label: string | null; rows: Row[] }>();
  for (const r of rows) {
    const key = valuesOf(r, by)[0] ?? '';
    const g = groups.get(key) ?? { label: labelOf(r, by), rows: [] };
    g.rows.push(r);
    groups.set(key, g);
  }
  return [...groups.entries()]
    .map(([key, g]) => ({ key, label: g.label, rows: g.rows, totals: totalsOf(g.rows) }))
    .sort(named);
}

/** How many rows one read answers with: the rest arrive as the reader scrolls. */
export const PAGE = 100;

/**
 * The rows from `after`, group by group in their order: every group with how
 * many rows it holds and what they come to, and only the window's rows. `next`
 * is where the window after this one starts, null at the end.
 */
export function pageOf<G extends { readonly rows: readonly unknown[] }>(
  groups: readonly G[],
  after: number,
  limit = PAGE,
): { groups: (G & { readonly count: number })[]; next: string | null } {
  let skip = Math.max(0, after);
  let room = limit;
  const out = groups.map((g) => {
    const rows = g.rows.slice(skip, skip + room);
    skip = Math.max(0, skip - g.rows.length);
    room -= rows.length;
    return { ...g, rows, count: g.rows.length };
  });
  const all = groups.reduce((n, g) => n + g.rows.length, 0);
  const end = Math.max(0, after) + limit;
  return { groups: out, next: end < all ? String(end) : null };
}

export const SORTS = ['name', 'department', 'base', 'gross', 'total', 'delta'] as const;
export type Sort = (typeof SORTS)[number];

export function sortRows(rows: readonly Row[], by: Sort, dir: 'asc' | 'desc'): Row[] {
  const sign = dir === 'asc' ? 1 : -1;
  const number = (r: Row): number | null =>
    by === 'base'
      ? (r.byCategory.salary ?? 0)
      : by === 'gross'
        ? r.grossMinor
        : by === 'total'
          ? r.totalMinor
          : (r.change?.deltaMinor ?? null);
  return [...rows].sort((a, b) => {
    if (by === 'name' || by === 'department') {
      const x = by === 'name' ? a.name : (a.department ?? '');
      const y = by === 'name' ? b.name : (b.department ?? '');
      return sign * x.localeCompare(y) || a.name.localeCompare(b.name);
    }
    const x = number(a);
    const y = number(b);
    // A row with nothing to compare goes last, whichever way.
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    return sign * (x - y) || a.name.localeCompare(b.name);
  });
}

export interface Option {
  readonly value: string;
  readonly label: string | null;
  readonly count: number;
}

/** What each filter can be narrowed to, over the rows given, with how many each holds. */
export function optionsOf(rows: readonly Row[]): Record<Field, Option[]> {
  const out = {} as Record<Field, Option[]>;
  for (const field of FIELDS) {
    const found = new Map<string, Option>();
    for (const r of rows)
      for (const value of valuesOf(r, field)) {
        const held = found.get(value);
        found.set(value, {
          value,
          label:
            field === 'check'
              ? value
              : field === 'manager'
                ? r.manager
                : value === ''
                  ? null
                  : value,
          count: (held?.count ?? 0) + 1,
        });
      }
    out[field] = [...found.values()].sort((a, b) =>
      named({ key: a.value, label: a.label }, { key: b.value, label: b.label }),
    );
  }
  return out;
}
