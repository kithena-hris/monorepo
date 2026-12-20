import type { ItemKind } from './pay.js';

/**
 * The pay item catalogue (PRD §4): what a line on a month can be. Five are
 * built in because the computation writes them; the rest are the company's.
 * `code` is the payroll provider's number for the item (a DATEV Lohnart), the
 * one thing a company may set on a built-in item.
 */

export const ITEM_CATEGORIES = [
  'salary',
  'bonus',
  'commission',
  'overtime',
  'allowance',
  'reimbursement',
  'unpaid_leave',
  'retro',
  'other',
] as const;
export type ItemCategory = (typeof ITEM_CATEGORIES)[number];

export interface PayItem {
  readonly key: string;
  readonly name: string;
  readonly kind: ItemKind;
  readonly category: ItemCategory;
  readonly code: string | null;
  readonly active: boolean;
  /** Built in: written by the computation, never picked for an adjustment. */
  readonly system?: boolean;
}

const builtIn = (key: string, name: string, category: ItemCategory): PayItem => ({
  key,
  name,
  kind: 'earning',
  category,
  code: null,
  active: true,
  system: true,
});

export const SYSTEM_ITEMS: readonly PayItem[] = [
  builtIn('base_salary', 'Base salary', 'salary'),
  builtIn('hourly_wages', 'Hourly wages', 'salary'),
  builtIn('overtime', 'Overtime', 'overtime'),
  builtIn('unpaid_leave', 'Unpaid leave', 'unpaid_leave'),
  builtIn('retro_pay', 'Retroactive pay', 'retro'),
];

/** What a company starts with, so the first adjustment has something to pick. */
export const STARTER_ITEMS: readonly PayItem[] = [
  { key: 'bonus', name: 'Bonus', kind: 'earning', category: 'bonus', code: null, active: true },
  {
    key: 'commission',
    name: 'Commission',
    kind: 'earning',
    category: 'commission',
    code: null,
    active: true,
  },
  {
    key: 'allowance',
    name: 'Allowance',
    kind: 'earning',
    category: 'allowance',
    code: null,
    active: true,
  },
  {
    key: 'reimbursement',
    name: 'Expense reimbursement',
    kind: 'earning',
    category: 'reimbursement',
    code: null,
    active: true,
  },
  {
    key: 'deduction',
    name: 'Deduction',
    kind: 'deduction',
    category: 'other',
    code: null,
    active: true,
  },
];

/** The built-in items, with the company's code on each, then the company's own. */
export function catalogue(kept: readonly PayItem[]): PayItem[] {
  const own = new Map(kept.map((i) => [i.key, i]));
  return [
    ...SYSTEM_ITEMS.map((s) => ({ ...s, code: own.get(s.key)?.code ?? null })),
    ...kept
      .filter((i) => !SYSTEM_ITEMS.some((s) => s.key === i.key))
      .map((i) => ({ ...i, system: false })),
  ];
}

export const itemOf = (items: readonly PayItem[], key: string): PayItem | undefined =>
  items.find((i) => i.key === key);

/** An item since removed still has lines on frozen months: they read as "other". */
export const categoryOf = (items: readonly PayItem[], key: string): ItemCategory =>
  itemOf(items, key)?.category ?? 'other';

export const kindOf = (items: readonly PayItem[], key: string): ItemKind =>
  itemOf(items, key)?.kind ?? 'earning';

/** A deduction is a positive amount taken off; an earning is anything but nothing. */
export const validAmount = (kind: ItemKind, amountMinor: number): boolean =>
  Number.isSafeInteger(amountMinor) && (kind === 'deduction' ? amountMinor > 0 : amountMinor !== 0);

export const ITEM_KEY = /^[a-z][a-z0-9_]{0,39}$/u;
