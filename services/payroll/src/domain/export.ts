import type { Words } from '@kithena/domain-kit';

import type { Month } from './calendar.js';
import { itemOf, type PayItem } from './items.js';
import type { Statement } from './pay.js';
import type { PeriodState } from './period.js';
import type { Person } from './table.js';

/**
 * A month as the tables a file holds (PRD §8): a row an employee, a row a pay
 * line, a row a payment, and what the file is. Pure: the same rows whether a
 * CSV or a workbook carries them. A provider's own file is another reading of
 * `linesTable`'s rows (PRD §9).
 */

/** Money is a decimal text, never a float: a writer decides how a file shows it. */
export type Cell = string | number | null | { readonly money: string };

export interface Table {
  readonly name: string;
  /** The first row is the header. */
  readonly rows: readonly (readonly Cell[])[];
}

export interface BankAccount {
  readonly iban: string;
  readonly bic: string | null;
  readonly holder: string | null;
}

const places = new Map<string, number>();
/** How many decimal places a currency keeps: 2 for most, 0 for yen, 3 for dinars. */
function exponent(currency: string): number {
  let n = places.get(currency);
  if (n === undefined) {
    try {
      n =
        new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
          .maximumFractionDigits ?? 2;
    } catch {
      n = 2;
    }
    places.set(currency, n);
  }
  return n;
}

/** Minor units as a decimal text in the currency's own places: `123456` is `1234.56`. */
export function major(minor: number, currency: string): string {
  const n = exponent(currency);
  const digits = String(Math.abs(Math.trunc(minor))).padStart(n + 1, '0');
  const whole = n === 0 ? digits : `${digits.slice(0, -n)}.${digits.slice(-n)}`;
  return minor < 0 ? `-${whole}` : whole;
}

const money = (minor: number, currency: string): Cell => ({ money: major(minor, currency) });

export interface ExportInput {
  readonly people: readonly Person[];
  readonly statements: readonly Statement[];
  readonly items: readonly PayItem[];
  readonly bank: (personId: string) => BankAccount | null;
  readonly month: Month;
  readonly t: Words;
}

/** Each statement with who it is for, by name; a statement nobody is known for is left out. */
function pairs(input: ExportInput): { readonly person: Person; readonly statement: Statement }[] {
  const people = new Map(input.people.map((p) => [p.personId, p]));
  return input.statements
    .flatMap((statement) => {
      const person = people.get(statement.personId);
      return person === undefined ? [] : [{ person, statement }];
    })
    .sort((a, b) => a.person.name.localeCompare(b.person.name));
}

const itemName = (input: ExportInput, key: string): string => {
  const item = itemOf(input.items, key);
  return item === undefined
    ? key
    : item.system === true
      ? input.t(`items.${key}`, item.name)
      : item.name;
};

/** A row an employee, a column each pay item in use, and a totals row a currency. */
export function summaryTable(input: ExportInput): Table {
  const { t } = input;
  const rows = pairs(input);
  const used = new Set(rows.flatMap((r) => r.statement.lines.map((l) => l.itemKey)));
  const columns = [
    ...input.items.filter((i) => used.has(i.key)).map((i) => i.key),
    ...[...used].filter((key) => itemOf(input.items, key) === undefined).sort(),
  ];
  const of = (s: Statement, key: string): number =>
    s.lines.filter((l) => l.itemKey === key).reduce((sum, l) => sum + l.amountMinor, 0);
  const header: Cell[] = [
    t('export.number', 'Personnel number'),
    t('export.employee', 'Employee'),
    t('export.department', 'Department'),
    t('export.location', 'Location'),
    t('export.entity', 'Legal entity'),
    t('export.cost_centre', 'Cost centre'),
    t('export.currency', 'Currency'),
    ...columns.map((key) => itemName(input, key)),
    t('export.gross', 'Gross'),
    t('export.deductions', 'Deductions'),
    t('export.total', 'Total'),
  ];
  const body = rows.map(({ person: p, statement: s }): Cell[] => [
    p.number,
    p.name,
    p.department,
    p.location,
    p.entity,
    p.costCentre,
    s.currency,
    ...columns.map((key) =>
      s.lines.some((l) => l.itemKey === key) ? money(of(s, key), s.currency) : null,
    ),
    money(s.grossMinor, s.currency),
    money(s.deductionsMinor, s.currency),
    money(s.totalMinor, s.currency),
  ]);
  const currencies = [...new Set(rows.map((r) => r.statement.currency))].sort();
  const totals = currencies.map((currency): Cell[] => {
    const own = rows.filter((r) => r.statement.currency === currency).map((r) => r.statement);
    const add = (pick: (s: Statement) => number) =>
      money(
        own.reduce((sum, s) => sum + pick(s), 0),
        currency,
      );
    return [
      null,
      t('export.total_in', 'Total ({{currency}})', { currency }),
      null,
      null,
      null,
      null,
      currency,
      ...columns.map((key) => add((s) => of(s, key))),
      add((s) => s.grossMinor),
      add((s) => s.deductionsMinor),
      add((s) => s.totalMinor),
    ];
  });
  return { name: t('export.summary', 'Summary'), rows: [header, ...body, ...totals] };
}

/** A row a pay line: what a provider's import reads. */
export function linesTable(input: ExportInput): Table {
  const { t } = input;
  const header: Cell[] = [
    t('export.number', 'Personnel number'),
    t('export.employee', 'Employee'),
    t('export.item_code', 'Item code'),
    t('export.item', 'Item'),
    t('export.quantity', 'Quantity'),
    t('export.unit', 'Unit'),
    t('export.rate', 'Rate'),
    t('export.amount', 'Amount'),
    t('export.currency', 'Currency'),
    t('export.for_month', 'For month'),
    t('export.note', 'Note'),
  ];
  const body = pairs(input).flatMap(({ person: p, statement: s }) =>
    s.lines.map((l): Cell[] => [
      p.number,
      p.name,
      itemOf(input.items, l.itemKey)?.code ?? null,
      itemName(input, l.itemKey),
      l.quantity,
      l.unit === 'days'
        ? t('export.days', 'days')
        : l.unit === 'hours'
          ? t('export.hours', 'hours')
          : null,
      l.rateMinor === null ? null : money(l.rateMinor, s.currency),
      money(l.kind === 'deduction' ? -l.amountMinor : l.amountMinor, s.currency),
      s.currency,
      l.forMonth ?? s.month,
      l.note,
    ]),
  );
  return { name: t('export.lines', 'Lines'), rows: [header, ...body] };
}

/** A row a person owed something: what a payment file is keyed from. */
export function paymentsTable(input: ExportInput): Table {
  const { t } = input;
  const header: Cell[] = [
    t('export.number', 'Personnel number'),
    t('export.account_holder', 'Account holder'),
    t('export.iban', 'IBAN'),
    t('export.bic', 'BIC'),
    t('export.amount', 'Amount'),
    t('export.currency', 'Currency'),
    t('export.reference', 'Reference'),
  ];
  const body = pairs(input)
    .filter((r) => r.statement.totalMinor > 0)
    .map(({ person: p, statement: s }): Cell[] => {
      const account = input.bank(p.personId);
      return [
        p.number,
        account?.holder ?? p.name,
        account?.iban ?? null,
        account?.bic ?? null,
        money(s.totalMinor, s.currency),
        s.currency,
        t('export.salary_reference', 'Salary {{month}}', { month: input.month }),
      ];
    });
  return { name: t('export.payments', 'Payments'), rows: [header, ...body] };
}

/** What the file is: the month, its state when it was written, and who approved it. */
export function aboutTable(
  input: ExportInput & {
    readonly state: PeriodState;
    readonly approvedBy: string | null;
    readonly approvedAt: string | null;
    readonly checksum: string | null;
    readonly exportedAt: string;
    readonly filtered: boolean;
  },
): Table {
  const { t } = input;
  const final = input.state === 'approved' || input.state === 'paid';
  return {
    name: t('export.about', 'About'),
    rows: [
      [t('export.month', 'Month'), input.month],
      [
        t('export.state', 'State'),
        final
          ? input.state === 'paid'
            ? t('export.paid', 'Paid')
            : t('export.approved', 'Approved')
          : t('export.preliminary', 'Preliminary: not approved'),
      ],
      [
        t('export.rows', 'Rows'),
        input.filtered
          ? t('export.rows_shown', 'Only the rows shown')
          : t('export.rows_all', 'Everybody'),
      ],
      [t('export.employees', 'Employees'), input.statements.length],
      [t('export.approved_by', 'Approved by'), input.approvedBy],
      [t('export.approved_at', 'Approved at'), input.approvedAt],
      [t('export.checksum', 'Checksum'), input.checksum],
      [t('export.exported_at', 'Exported at'), input.exportedAt],
      [
        t('export.basis', 'Basis'),
        t(
          'export.gross_only',
          'Amounts are before tax and social insurance. Net pay is computed by your payroll provider.',
        ),
      ],
    ],
  };
}
