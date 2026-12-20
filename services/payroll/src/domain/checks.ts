import { monthOf, type Day } from './calendar.js';
import { categoryOf, type ItemCategory, type PayItem } from './items.js';
import type { Statement } from './pay.js';

/**
 * What a row of a month says about itself (PRD §5): what is missing, what
 * happened, and whether the total moved against last month.
 */

export const CHECKS = [
  'no_salary',
  'no_hours',
  'negative',
  'no_bank',
  'no_number',
  'moved',
  'joined',
  'left',
  'salary_changed',
  'unpaid_leave',
  'retro',
] as const;
export type Check = (typeof CHECKS)[number];

/** A month with one of these on a row is not sent for approval. */
export const BLOCKING: readonly Check[] = ['no_salary', 'no_hours', 'negative'];
/** What "Needs attention" lists. */
export const ATTENTION: readonly Check[] = [...BLOCKING, 'no_bank', 'no_number', 'moved'];

export interface Change {
  readonly deltaMinor: number;
  /** One decimal place; null when last month was nothing. */
  readonly pct: string | null;
  /** The categories that moved, the largest first. */
  readonly reasons: readonly { readonly category: ItemCategory; readonly deltaMinor: number }[];
}

const byCategory = (statement: Statement, items: readonly PayItem[]): Map<ItemCategory, number> => {
  const out = new Map<ItemCategory, number>();
  for (const l of statement.lines) {
    const category = categoryOf(items, l.itemKey);
    out.set(
      category,
      (out.get(category) ?? 0) + (l.kind === 'deduction' ? -l.amountMinor : l.amountMinor),
    );
  }
  return out;
};

/** This month against last, in the same currency; null when there is nothing to compare. */
export function change(
  statement: Statement,
  previous: Statement | null,
  items: readonly PayItem[],
): Change | null {
  if (previous === null || previous.currency !== statement.currency) return null;
  const now = byCategory(statement, items);
  const then = byCategory(previous, items);
  const reasons = [...new Set([...now.keys(), ...then.keys()])]
    .map((category) => ({
      category,
      deltaMinor: (now.get(category) ?? 0) - (then.get(category) ?? 0),
    }))
    .filter((r) => r.deltaMinor !== 0)
    .sort(
      (a, b) =>
        Math.abs(b.deltaMinor) - Math.abs(a.deltaMinor) || a.category.localeCompare(b.category),
    );
  const deltaMinor = statement.totalMinor - previous.totalMinor;
  return {
    deltaMinor,
    pct:
      previous.totalMinor === 0
        ? null
        : ((deltaMinor / Math.abs(previous.totalMinor)) * 100).toFixed(1),
    reasons,
  };
}

export function checksOf(input: {
  readonly statement: Statement;
  readonly previous: Statement | null;
  readonly person: {
    readonly start: Day | null;
    readonly end: Day | null;
    readonly hasBank: boolean;
    readonly number: string | null;
  };
  readonly thresholdPct: number;
}): Check[] {
  const { statement: s, previous, person } = input;
  const has = (itemKey: string) => s.lines.some((l) => l.itemKey === itemKey);
  const rates = new Set(s.lines.filter((l) => l.itemKey === 'base_salary').map((l) => l.rateMinor));
  const moved =
    previous !== null &&
    previous.currency === s.currency &&
    previous.totalMinor !== 0 &&
    (Math.abs(s.totalMinor - previous.totalMinor) / Math.abs(previous.totalMinor)) * 100 >
      input.thresholdPct;
  const found: Record<Check, boolean> = {
    no_salary: s.payType === 'none',
    no_hours: s.payType === 'hourly' && !has('hourly_wages'),
    negative: s.totalMinor < 0,
    no_bank: !person.hasBank,
    no_number: person.number === null || person.number === '',
    moved,
    joined: person.start !== null && monthOf(person.start) === s.month,
    left: person.end !== null && monthOf(person.end) === s.month,
    salary_changed:
      rates.size > 1 ||
      (previous !== null &&
        previous.monthlyMinor !== null &&
        s.monthlyMinor !== null &&
        previous.monthlyMinor !== s.monthlyMinor),
    unpaid_leave: has('unpaid_leave'),
    retro: has('retro_pay'),
  };
  return CHECKS.filter((c) => found[c]);
}
