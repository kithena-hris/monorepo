import { Decimal } from 'decimal.js';

import { addDays, type Day } from './calendar.js';
import {
  annualMinor,
  bandFor,
  inForce,
  pctBetween,
  payOn,
  position,
  ratingOn,
  scoreText,
  targetCashMinor,
  tierOf,
  type Band,
  type BasePay,
  type Basis,
  type Cuts,
  type Rating,
  type Reason,
  type Recurring,
  type Tier,
  type Zone,
} from './pay.js';

/**
 * Everybody's pay as the table a screen and a file both read (PRD §7, §8):
 * one row a person, narrowed, grouped, sorted and totalled here so the screen
 * and the export can never disagree about which rows there are.
 */

/** Who a row is about, as Compensation knows them. */
export interface Person {
  readonly personId: string;
  readonly name: string;
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly managerId: string | null;
  readonly manager: string | null;
  readonly start: Day | null;
  readonly end: Day | null;
  readonly grade: string | null;
  readonly excluded: boolean;
}

/** What a row is worked out from. */
export interface Facts {
  readonly pay: readonly BasePay[];
  readonly recurring: readonly Recurring[];
  readonly ratings: readonly Rating[];
  readonly bands: readonly Band[];
  readonly cuts: Cuts;
}

export const CHECKS = [
  'no_pay',
  'no_hours',
  'no_grade',
  'no_band',
  'below_band',
  'above_band',
] as const;
export type Check = (typeof CHECKS)[number];

export interface Row extends Person {
  /** Null with no pay on the day. */
  readonly currency: string | null;
  readonly basis: Basis | null;
  readonly amountMinor: number | null;
  /** A year of it. */
  readonly yearMinor: number | null;
  /** The day the pay in force began. */
  readonly since: Day | null;
  readonly band: {
    readonly minMinor: number;
    readonly midMinor: number;
    readonly maxMinor: number;
  } | null;
  readonly compa: string | null;
  readonly rangePct: string | null;
  readonly zone: Zone | null;
  readonly rating: { readonly score: string; readonly tier: Tier; readonly periodTo: Day } | null;
  /** A year's base and the components running. */
  readonly targetMinor: number | null;
  /** The last time the pay moved, against what it was. */
  readonly lastChange: {
    readonly on: Day;
    readonly pct: string | null;
    readonly reason: Reason;
  } | null;
  /** A change already recorded for a later day. */
  readonly upcoming: {
    readonly on: Day;
    readonly amountMinor: number;
    readonly pct: string | null;
  } | null;
  readonly checks: readonly Check[];
}

export function rowOf(person: Person, facts: Facts, today: Day): Row {
  const standing = inForce(facts.pay);
  const now = payOn(facts.pay, today);
  const yearMinor = now === null ? null : annualMinor(now);
  const band =
    now === null
      ? null
      : bandFor(
          facts.bands,
          { grade: person.grade, currency: now.currency, location: person.location },
          today,
        );
  const at = yearMinor === null || band === null ? null : position(yearMinor, band);
  const rating = ratingOn(facts.ratings, today);
  const before =
    now === null ? null : (standing.findLast((r) => r.effectiveFrom < now.effectiveFrom) ?? null);
  const next = standing.find((r) => r.effectiveFrom > today) ?? null;
  const year = (p: BasePay | null): number | null => (p === null ? null : annualMinor(p));
  const pct = (from: BasePay | null, to: BasePay | null): string | null => {
    const a = year(from);
    const b = year(to);
    return a === null || b === null || from?.currency !== to?.currency ? null : pctBetween(a, b);
  };
  const checks: Check[] = [];
  if (now === null) checks.push('no_pay');
  else {
    if (yearMinor === null) checks.push('no_hours');
    if (person.grade === null) checks.push('no_grade');
    else if (band === null) checks.push('no_band');
    if (at?.zone === 'below') checks.push('below_band');
    if (at?.zone === 'above') checks.push('above_band');
  }
  return {
    ...person,
    currency: now?.currency ?? null,
    basis: now?.basis ?? null,
    amountMinor: now?.amountMinor ?? null,
    yearMinor,
    since: now?.effectiveFrom ?? null,
    band:
      band === null
        ? null
        : { minMinor: band.minMinor, midMinor: band.midMinor, maxMinor: band.maxMinor },
    compa: at?.compa ?? null,
    rangePct: at?.pct ?? null,
    zone: at?.zone ?? null,
    rating:
      rating === null
        ? null
        : { score: scoreText(rating), tier: tierOf(rating, facts.cuts), periodTo: rating.periodTo },
    targetMinor: targetCashMinor(yearMinor, facts.recurring, today),
    lastChange:
      now === null || before === null
        ? null
        : { on: now.effectiveFrom, pct: pct(before, now), reason: now.reason },
    upcoming:
      next === null
        ? null
        : { on: next.effectiveFrom, amountMinor: next.amountMinor, pct: pct(now, next) },
    checks,
  };
}

/** `changed`: pay that moved in the last twelve months. */
export const VIEWS = ['all', 'no_pay', 'out_of_band', 'changed', 'upcoming'] as const;
export type View = (typeof VIEWS)[number];

export function inView(row: Row, view: View, today: Day = '9999-12-31'): boolean {
  switch (view) {
    case 'all':
      return true;
    case 'no_pay':
      return row.checks.includes('no_pay');
    case 'out_of_band':
      return row.checks.includes('below_band') || row.checks.includes('above_band');
    case 'changed':
      return row.since !== null && row.since > addDays(today, -365) && row.since <= today;
    case 'upcoming':
      return row.upcoming !== null;
  }
}

export const FIELDS = [
  'department',
  'location',
  'entity',
  'manager',
  'grade',
  'currency',
  'zone',
  'tier',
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
function valuesOf(row: Row, field: Field): readonly string[] {
  switch (field) {
    case 'check':
      return row.checks;
    case 'manager':
      return [row.managerId ?? ''];
    case 'tier':
      return [row.rating?.tier ?? ''];
    default:
      return [row[field] ?? ''];
  }
}

const labelOf = (row: Row, field: Group): string | null =>
  field === 'manager' ? row.manager : (valuesOf(row, field)[0] ?? '') || null;

export function matches(row: Row, conds: readonly Cond[], match: 'all' | 'any', q = ''): boolean {
  const asked = q.trim().toLowerCase();
  if (asked !== '' && !row.name.toLowerCase().includes(asked)) return false;
  if (conds.length === 0) return true;
  const test = (c: Cond): boolean => {
    const has = valuesOf(row, c.field).some((v) => c.values.includes(v));
    return c.op === 'any' ? has : !has;
  };
  return match === 'all' ? conds.every(test) : conds.some(test);
}

export interface Totals {
  readonly currency: string;
  readonly people: number;
  readonly yearMinor: number;
  readonly targetMinor: number;
  /** The mean compa-ratio of the rows that have one. */
  readonly compa: string | null;
}

/** One total a currency: amounts in different currencies are never added. */
export function totalsOf(rows: readonly Row[]): Totals[] {
  const out = new Map<string, { people: number; year: number; target: number; compas: string[] }>();
  for (const r of rows) {
    if (r.currency === null) continue;
    const t = out.get(r.currency) ?? { people: 0, year: 0, target: 0, compas: [] };
    t.people += 1;
    t.year += r.yearMinor ?? 0;
    t.target += r.targetMinor ?? 0;
    if (r.compa !== null) t.compas.push(r.compa);
    out.set(r.currency, t);
  }
  return [...out.entries()]
    .map(([currency, t]) => ({
      currency,
      people: t.people,
      yearMinor: t.year,
      targetMinor: t.target,
      compa:
        t.compas.length === 0
          ? null
          : t.compas
              .reduce((sum, c) => sum.plus(c), new Decimal(0))
              .div(t.compas.length)
              .toFixed(2),
    }))
    .sort((a, b) => b.people - a.people || a.currency.localeCompare(b.currency));
}

export interface Grouped<R extends Row = Row> {
  /** `''` for the rows with no value. */
  readonly key: string;
  readonly label: string | null;
  readonly rows: readonly R[];
  readonly totals: readonly Totals[];
}

const named = <T extends { readonly key: string; readonly label: string | null }>(a: T, b: T) =>
  Number(a.key === '') - Number(b.key === '') ||
  (a.label ?? '').localeCompare(b.label ?? '') ||
  a.key.localeCompare(b.key);

/** The rows in groups, by name, the nameless group last; one group of everything when not grouped. */
export function groupRows<R extends Row>(rows: readonly R[], by: Group | null): Grouped<R>[] {
  if (by === null) return [{ key: '', label: null, rows, totals: totalsOf(rows) }];
  const groups = new Map<string, { label: string | null; rows: R[] }>();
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
 * many rows it holds, and only the window's rows. `next` is where the window
 * after this one starts, null at the end.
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

export const SORTS = [
  'name',
  'department',
  'base',
  'compa',
  'rating',
  'target',
  'changed',
] as const;
export type Sort = (typeof SORTS)[number];

export function sortRows<R extends Row>(rows: readonly R[], by: Sort, dir: 'asc' | 'desc'): R[] {
  const sign = dir === 'asc' ? 1 : -1;
  const value = (r: Row): number | string | null => {
    switch (by) {
      case 'base':
        return r.yearMinor;
      case 'compa':
        return r.compa === null ? null : Number(r.compa);
      case 'rating':
        return r.rating === null ? null : Number(r.rating.score);
      case 'target':
        return r.targetMinor;
      case 'changed':
        return r.since;
      default:
        return null;
    }
  };
  return [...rows].sort((a, b) => {
    if (by === 'name' || by === 'department') {
      const x = by === 'name' ? a.name : (a.department ?? '');
      const y = by === 'name' ? b.name : (b.department ?? '');
      return sign * x.localeCompare(y) || a.name.localeCompare(b.name);
    }
    const x = value(a);
    const y = value(b);
    // A row with nothing to compare goes last, whichever way.
    if (x === null || y === null) return Number(x === null) - Number(y === null);
    const order =
      typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y));
    return sign * order || a.name.localeCompare(b.name);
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
          label: field === 'manager' ? r.manager : value === '' ? null : value,
          count: (held?.count ?? 0) + 1,
        });
      }
    out[field] = [...found.values()].sort((a, b) =>
      named({ key: a.value, label: a.label }, { key: b.value, label: b.label }),
    );
  }
  return out;
}
