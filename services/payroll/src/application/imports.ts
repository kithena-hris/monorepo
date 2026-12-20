import { ok, type Result } from '@kithena/domain-kit';

import { tidy, validAccount, validBic } from '../domain/bank.js';
import type { BankAccount } from '../domain/export.js';
import type { PayUnit } from '../domain/pay.js';
import { activity, preparer, type Ctx } from './context.js';
import { minorOf, parseCsv } from './csv.js';
import { withCompensation } from './employees.js';
import type { Employee } from './ports.js';

/**
 * Employees from a CSV (PAY-022): how a company without People, or with its
 * salaries somewhere else, gets everybody in at once. A row is matched to
 * somebody already here by personnel number, then by email; a column the file
 * does not have changes nothing, and neither does an empty cell.
 *
 * Somebody People holds keeps who they are from People: the file adds their
 * number, their pay and their bank account, and nothing else.
 */

/** The names a column goes by, lower-cased with spaces and marks removed. */
const COLUMNS = {
  number: ['personnelnumber', 'employeenumber', 'number', 'personalnummer', 'id'],
  name: ['name', 'fullname', 'employee', 'employeename'],
  email: ['email', 'workemail', 'emailaddress'],
  department: ['department', 'team', 'abteilung'],
  location: ['location', 'office', 'standort'],
  entity: ['legalentity', 'entity', 'company'],
  costCentre: ['costcentre', 'costcenter', 'kostenstelle'],
  start: ['startdate', 'start', 'hiredate', 'eintritt'],
  end: ['enddate', 'end', 'lastday', 'lastworkingday', 'austritt'],
  pay: ['pay', 'salary', 'amount', 'gehalt', 'rate'],
  unit: ['payper', 'per', 'unit', 'period'],
  currency: ['currency', 'wahrung'],
  weeklyHours: ['weeklyhours', 'hoursperweek', 'hours', 'wochenstunden'],
  payFrom: ['payfrom', 'effectivefrom', 'salaryfrom', 'validfrom'],
  iban: ['iban', 'account', 'accountnumber'],
  bic: ['bic', 'swift'],
  holder: ['accountholder', 'holder', 'kontoinhaber'],
} as const;
type Column = keyof typeof COLUMNS;

const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replaceAll(/[^a-z0-9]/gu, '');

/** A day as a file writes it: `2026-12-01`, `01.12.2026` or `01/12/2026`. */
function dayOf(text: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(text);
  const dmy = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/u.exec(text);
  const [y, m, d] = iso
    ? [iso[1], iso[2], iso[3]]
    : dmy
      ? [dmy[3], dmy[2]?.padStart(2, '0'), dmy[1]?.padStart(2, '0')]
      : [];
  if (y === undefined || m === undefined || d === undefined) return null;
  const day = `${y}-${m}-${d}`;
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day ? null : day;
}

const UNITS: Readonly<Record<string, PayUnit>> = {
  month: 'month',
  monthly: 'month',
  monat: 'month',
  year: 'year',
  yearly: 'year',
  annual: 'year',
  jahr: 'year',
  hour: 'hour',
  hourly: 'hour',
  stunde: 'hour',
};

export interface ImportAnswer {
  readonly rows: number;
  readonly added: number;
  readonly changed: number;
  /** What the file's columns were read as; one it has that Payroll does not read is left out. */
  readonly columns: readonly string[];
  readonly problems: readonly { readonly line: number; readonly message: string }[];
  /** Nothing was written: a look at what the file would do. */
  readonly preview: boolean;
}

export async function importEmployees(
  ctx: Ctx,
  input: { readonly csv: string; readonly preview: boolean },
): Promise<Result<ImportAnswer>> {
  const may = preparer(ctx);
  if (!may.ok) return may;
  const [head, ...lines] = parseCsv(input.csv);
  const at = new Map<Column, number>();
  (head ?? []).forEach((title, i) => {
    const found = (Object.keys(COLUMNS) as Column[]).find((c) =>
      (COLUMNS[c] as readonly string[]).includes(plain(title)),
    );
    if (found !== undefined && !at.has(found)) at.set(found, i);
  });
  const problems: { line: number; message: string }[] = [];
  if (!at.has('name') && !at.has('number') && !at.has('email'))
    return ok({
      rows: lines.length,
      added: 0,
      changed: 0,
      columns: [],
      problems: [
        { line: 1, message: 'The first row needs a Name, a Personnel number or an Email column' },
      ],
      preview: input.preview,
    });

  const all = new Map((await ctx.tx.employees.list()).map((e) => [e.personId, e]));
  let added = 0;
  let changed = 0;
  lines.forEach((cells, index) => {
    const line = index + 2;
    const cell = (c: Column): string | null => {
      const i = at.get(c);
      const text = i === undefined ? '' : (cells[i] ?? '').trim();
      return text === '' ? null : text;
    };
    const before = problems.length;
    const bad = (message: string) => {
      problems.push({ line, message });
    };
    const number = cell('number');
    const email = cell('email')?.toLowerCase() ?? null;
    const found =
      [...all.values()].find((e) => number !== null && e.number === number) ??
      [...all.values()].find((e) => email !== null && e.email?.toLowerCase() === email) ??
      null;
    const name = cell('name');
    if (found === null && name === null) {
      bad('A new employee needs a name');
      return;
    }

    const day = (c: Column): string | null | undefined => {
      const text = cell(c);
      if (text === null) return undefined;
      const read = dayOf(text);
      if (read === null) bad(`${text} is not a date`);
      return read;
    };
    const start = day('start');
    const end = day('end');

    const base: Employee = found ?? {
      personId: ctx.deps.newId(),
      accountId: null,
      name: name ?? '',
      email: null,
      number: null,
      orgUnitId: null,
      locationId: null,
      entityId: null,
      department: null,
      location: null,
      entity: null,
      costCentre: null,
      managerId: null,
      start: null,
      end: null,
      excluded: false,
      source: 'payroll',
      compensation: [],
      recurring: [],
      bank: null,
    };
    const own = base.source === 'payroll';
    let next: Employee = {
      ...base,
      number: number ?? base.number,
      ...(own
        ? {
            name: name ?? base.name,
            email: email ?? base.email,
            department: cell('department') ?? base.department,
            location: cell('location') ?? base.location,
            entity: cell('entity') ?? base.entity,
            costCentre: cell('costCentre') ?? base.costCentre,
            start: start ?? base.start,
            end: end ?? base.end,
          }
        : {}),
    };

    const pay = cell('pay');
    if (pay !== null) {
      const amountMinor = minorOf(pay);
      const unit = UNITS[plain(cell('unit') ?? 'month')];
      const currency = (cell('currency') ?? ctx.settings.currency).toUpperCase();
      const hours = (cell('weeklyHours') ?? '40').replace(',', '.');
      const from = day('payFrom') ?? next.start ?? `${ctx.month}-01`;
      if (amountMinor === null || amountMinor <= 0) bad(`${pay} is not an amount`);
      else if (unit === undefined) bad('Pay per is month, year or hour');
      else if (!/^[A-Z]{3}$/u.test(currency)) bad(`${currency} is not a currency`);
      else if (!(Number(hours) > 0 && Number(hours) <= 168))
        bad('Weekly hours are between 1 and 168');
      else {
        const current = next.compensation.find(
          (c) => c.supersededBy == null && c.effectiveFrom === from,
        );
        // The same file read twice writes the salary once.
        if (
          current?.amountMinor !== amountMinor ||
          current.unit !== unit ||
          current.currency !== currency ||
          current.weeklyHours !== hours
        )
          next = withCompensation(next, {
            id: ctx.deps.newId(),
            effectiveFrom: from,
            amountMinor,
            currency,
            unit,
            weeklyHours: hours,
            source: 'payroll',
            note: null,
            by: ctx.caller.accountId,
            at: ctx.at,
          });
      }
    }

    const iban = cell('iban');
    if (iban !== null) {
      const bic = cell('bic');
      const account: BankAccount = {
        iban: tidy(iban),
        bic: bic === null ? null : tidy(bic),
        holder: cell('holder'),
      };
      if (!validAccount(account.iban)) bad(`${iban} is not a valid IBAN or account number`);
      else if (account.bic !== null && !validBic(account.bic))
        bad(`${bic ?? ''} is not a valid BIC`);
      else if (!ctx.deps.keepsBank)
        bad('Bank accounts cannot be kept until Payroll has its encryption key');
      else next = { ...next, bank: account };
    }

    if (next.start !== null && next.end !== null && next.end < next.start)
      bad('The end date is before the start date');
    if (
      next.number !== null &&
      [...all.values()].some((e) => e.number === next.number && e.personId !== next.personId)
    )
      bad(`Personnel number ${next.number} is somebody else’s`);
    // A row with a problem writes nothing: half an employee is worse than none.
    if (problems.length > before) return undefined;
    if (found === null) added += 1;
    else if (JSON.stringify(found) !== JSON.stringify(next)) changed += 1;
    all.set(next.personId, next);
    return undefined;
  });

  if (!input.preview) {
    const before = new Map(
      (await ctx.tx.employees.list()).map((e) => [e.personId, JSON.stringify(e)]),
    );
    for (const e of all.values())
      if (before.get(e.personId) !== JSON.stringify(e))
        // eslint-disable-next-line no-await-in-loop -- one transaction, in order
        await ctx.tx.employees.save(e);
    if (added + changed > 0)
      await activity(ctx, {
        action: 'Imported employees into payroll',
        detail: `${String(added)} added, ${String(changed)} changed`,
        subjectKind: 'employee_list',
        subjectId: 'all',
        subjectLabel: null,
      });
  }
  return ok({
    rows: lines.length,
    added,
    changed,
    columns: [...at.keys()],
    problems,
    preview: input.preview,
  });
}
