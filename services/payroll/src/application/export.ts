import { err, ok, type Result } from '@kithena/domain-kit';

import type { Month } from '../domain/calendar.js';
import {
  aboutTable,
  linesTable,
  major,
  paymentsTable,
  summaryTable,
  type Cell,
  type ExportInput,
  type Table,
} from '../domain/export.js';
import { inForce } from '../domain/pay.js';
import { activity, invalid, staff, type Ctx } from './context.js';
import { narrowed, type TableQuery } from './runs.js';
import { csvOf, XLSX_TYPE, xlsxOf, type CsvStyle } from './sheet.js';
import { isFinal, monthView, personOf } from './world.js';
import { t } from './reader-words.js';

/**
 * A month, or the employees, as a file (PRD §8, §9; PAY-026). Every format
 * reads the same tables; a provider's own file is one more entry in
 * `FORMATS`, reading `tables.lines` with its item codes and personnel numbers.
 */

/** What a write answers with when its answer is a file: the browser saves it. */
export interface FileAnswer {
  readonly filename: string;
  readonly base64: string;
  readonly mediaType: string;
}

export const LAYOUTS = ['summary', 'lines', 'payments'] as const;
export type Layout = (typeof LAYOUTS)[number];

interface Tables {
  readonly summary: Table;
  readonly lines: Table;
  readonly payments: Table;
  readonly about: Table;
}

interface FormatInput {
  readonly tables: Tables;
  readonly layout: Layout;
  readonly csv: CsvStyle;
  /** The file's name without its extension. */
  readonly stem: string;
}

const file = (filename: string, bytes: Uint8Array | string, mediaType: string): FileAnswer => ({
  filename,
  base64: Buffer.from(bytes).toString('base64'),
  mediaType,
});

/** The formats a month can be written in. DATEV's is the next entry (PRD §9). */
export const FORMATS = {
  xlsx: ({ tables, stem }: FormatInput) =>
    file(
      `${stem}.xlsx`,
      xlsxOf([tables.summary, tables.lines, tables.payments, tables.about]),
      XLSX_TYPE,
    ),
  csv: ({ tables, layout, csv, stem }: FormatInput) =>
    file(`${stem}-${layout}.csv`, csvOf(tables[layout].rows, csv), 'text/csv; charset=utf-8'),
} as const;
export type Format = keyof typeof FORMATS;

export interface ExportRequest extends TableQuery {
  readonly format: Format;
  readonly layout: Layout;
  /** Null: as the company's settings say. */
  readonly csv: CsvStyle | null;
  /** Everybody, whatever the screen was narrowed to. */
  readonly everybody: boolean;
}

/** P7: a month as a workbook or a CSV. */
export async function exportRun(
  ctx: Ctx,
  month: Month,
  request: ExportRequest,
): Promise<Result<FileAnswer>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  const view = await monthView(ctx, month);
  const shown = request.everybody ? view.rows : narrowed(view.rows, request);
  if (shown.length === 0) return err(invalid('There is nobody to export'));
  const picked = new Set(shown.map((r) => r.personId));
  const banks = new Map(view.world.employees.map((e) => [e.personId, e.bank]));
  const times = new Map(shown.map((r) => [r.personId, r.time]));
  const accounts = new Map(
    view.world.employees.flatMap((e) =>
      e.accountId === null ? [] : [[e.accountId, e.name] as const],
    ),
  );
  const input: ExportInput = {
    people: shown,
    statements: view.current.map((f) => f.statement).filter((s) => picked.has(s.personId)),
    items: view.world.items,
    bank: (personId) => banks.get(personId) ?? null,
    time: (personId) => times.get(personId) ?? null,
    month,
    t,
  };
  const { period } = view;
  const tables: Tables = {
    summary: summaryTable(input),
    lines: linesTable(input),
    payments: paymentsTable(input),
    about: aboutTable({
      ...input,
      state: period.state,
      approvedBy: period.approvedBy === null ? null : (accounts.get(period.approvedBy) ?? null),
      approvedAt: period.approvedAt,
      checksum: period.checksum,
      exportedAt: ctx.at,
      filtered: shown.length < view.rows.length,
    }),
  };
  await activity(ctx, {
    action: 'Exported a pay run',
    detail: `${request.format.toUpperCase()}, ${String(shown.length)} ${shown.length === 1 ? 'employee' : 'employees'}`,
    subjectKind: 'pay_run',
    subjectId: month,
    subjectLabel: month,
  });
  return ok(
    FORMATS[request.format]({
      tables,
      layout: request.layout,
      csv: request.csv ?? ctx.settings.csv,
      // A file of a month nobody approved says so in its name, where it cannot be missed.
      stem: `payroll-${month}${isFinal(period) ? '' : '-preliminary'}`,
    }),
  );
}

/** The columns an import reads and an export of employees writes, in one order. */
export const EMPLOYEE_COLUMNS = [
  'Personnel number',
  'Name',
  'Email',
  'Department',
  'Location',
  'Legal entity',
  'Cost centre',
  'Start date',
  'End date',
  'Pay',
  'Pay per',
  'Currency',
  'Weekly hours',
  'Pay from',
  'IBAN',
  'BIC',
  'Account holder',
] as const;

/** P5: everybody as a file a provider's master data is filled from, and an import reads back. */
export async function exportEmployees(
  ctx: Ctx,
  request: { readonly format: Format; readonly csv: CsvStyle | null },
): Promise<Result<FileAnswer>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  const [employees, labels] = await Promise.all([ctx.tx.employees.list(), ctx.tx.labels.list()]);
  const labelNames = new Map(labels.map((l) => [`${l.kind}:${l.id}`, l.name]));
  const names = new Map(employees.map((e) => [e.personId, e.name]));
  const rows = employees
    .filter((e) => !e.excluded)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e): Cell[] => {
      const p = personOf(e, labelNames, names);
      const paid = inForce(e.compensation).at(-1) ?? null;
      return [
        e.number,
        e.name,
        e.email,
        p.department,
        p.location,
        p.entity,
        p.costCentre,
        e.start,
        e.end,
        paid === null ? null : { money: major(paid.amountMinor, paid.currency) },
        paid?.unit ?? null,
        paid?.currency ?? null,
        paid?.weeklyHours ?? null,
        paid?.effectiveFrom ?? null,
        e.bank?.iban ?? null,
        e.bank?.bic ?? null,
        e.bank?.holder ?? null,
      ];
    });
  const table: Table = { name: 'Employees', rows: [[...EMPLOYEE_COLUMNS], ...rows] };
  await activity(ctx, {
    action: 'Exported the employees in payroll',
    detail: `${request.format.toUpperCase()}, ${String(rows.length)} ${rows.length === 1 ? 'employee' : 'employees'}`,
    subjectKind: 'employee_list',
    subjectId: 'all',
    subjectLabel: null,
  });
  return ok(
    request.format === 'xlsx'
      ? file('payroll-employees.xlsx', xlsxOf([table]), XLSX_TYPE)
      : file(
          'payroll-employees.csv',
          csvOf(table.rows, request.csv ?? ctx.settings.csv),
          'text/csv; charset=utf-8',
        ),
  );
}

/** An empty file with the import's columns. */
export const importTemplate = (): FileAnswer =>
  file('payroll-employees-template.csv', csvOf([[...EMPLOYEE_COLUMNS]]), 'text/csv; charset=utf-8');
