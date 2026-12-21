import { err, failure, ok, type Result } from '@kithena/domain-kit';

import { masked, tidy, validAccount, validBic } from '../domain/bank.js';
import type { Day } from '../domain/calendar.js';
import type { Check } from '../domain/checks.js';
import { itemOf, validAmount } from '../domain/items.js';
import { inForce, onDay, type PayUnit } from '../domain/pay.js';
import {
  groupRows,
  matches,
  optionsOf,
  pageOf,
  sortRows,
  totalsOf,
  type Row,
} from '../domain/table.js';
import { activity, invalid, itemsOf, notFound, preparer, staff, type Ctx } from './context.js';
import type { CompensationRecord, Employee } from './ports.js';
import type { TableQuery } from './runs.js';
import { keptOf, personOf } from './world.js';

/**
 * Who is paid (PRD §4; PAY-021): the employees Payroll knows, from People's
 * events or entered here, and what each is paid.
 */

export const EMPLOYEE_VIEWS = ['active', 'leavers', 'left_out', 'all'] as const;
export type EmployeeView = (typeof EMPLOYEE_VIEWS)[number];

const monthlyOf = (c: CompensationRecord): number | null =>
  c.unit === 'hour' ? null : c.unit === 'year' ? Math.round(c.amountMinor / 12) : c.amountMinor;

/**
 * An employee as a row of the same table a run is: what they are paid today
 * where a run has what a month came to, so one filter, one grouping and one
 * sort serve both lists.
 */
function standingRow(
  e: Employee,
  person: ReturnType<typeof personOf>,
  today: Day,
  currency: string,
): Row {
  const paid = onDay(e.compensation, e.end !== null && e.end < today ? e.end : today);
  // Somebody starting later is paid from their first salary on.
  const first = paid ?? inForce(e.compensation)[0] ?? null;
  const monthly = first === null ? null : monthlyOf(first);
  const checks: Check[] = [
    ...(first === null ? (['no_salary'] as const) : []),
    ...(e.bank === null ? (['no_bank'] as const) : []),
    ...(e.number === null || e.number === '' ? (['no_number'] as const) : []),
  ];
  return {
    ...person,
    payType: first === null ? 'none' : first.unit === 'hour' ? 'hourly' : 'salaried',
    currency: first?.currency ?? currency,
    monthlyMinor: monthly,
    byCategory: monthly === null ? {} : { salary: monthly },
    grossMinor: monthly ?? 0,
    deductionsMinor: 0,
    totalMinor: monthly ?? 0,
    lossMinor: 0,
    change: null,
    checks,
    time: null,
  };
}

/** An employee in the list: their row, and what only this list says of them. */
type Listed = Row & {
  readonly excluded: boolean;
  readonly source: Employee['source'];
  readonly amountMinor: number | null;
  readonly unit: PayUnit | null;
  /** Whether they sign in: who can be named to prepare or approve. */
  readonly account: boolean;
};

/**
 * Everybody Payroll holds as the lists show them, kept between reads
 * (`keptOf`): no bank account, only whether there is one.
 */
export interface Directory {
  readonly rows: readonly Listed[];
  /** The pay items somebody is paid every month. */
  readonly recurring: readonly string[];
}

export const directoryOf = (ctx: Ctx): Promise<Directory> =>
  keptOf(ctx, `directory:${ctx.today}`, async () => {
    const { employees, person } = await directory(ctx);
    return {
      rows: employees.map((e) => {
        const paid = inForce(e.compensation).at(-1) ?? null;
        return {
          ...standingRow(e, person(e), ctx.today, ctx.settings.currency),
          excluded: e.excluded,
          source: e.source,
          amountMinor: paid?.amountMinor ?? null,
          unit: paid?.unit ?? null,
          account: e.accountId !== null,
        };
      }),
      recurring: [...new Set(employees.flatMap((e) => e.recurring.map((r) => r.itemKey)))],
    };
  });

const inEmployeeView = (
  e: Pick<Listed, 'end' | 'excluded'>,
  view: EmployeeView,
  today: Day,
): boolean => {
  const gone = e.end !== null && e.end < today;
  switch (view) {
    case 'all':
      return true;
    case 'left_out':
      return e.excluded;
    case 'leavers':
      return e.end !== null && !e.excluded;
    case 'active':
      return !gone && !e.excluded;
  }
};

async function directory(ctx: Ctx) {
  const [employees, labels] = await Promise.all([ctx.tx.employees.list(), ctx.tx.labels.list()]);
  const labelNames = new Map(labels.map((l) => [`${l.kind}:${l.id}`, l.name]));
  const names = new Map(employees.map((e) => [e.personId, e.name]));
  return { employees, person: (e: Employee) => personOf(e, labelNames, names) };
}

/** P5: everybody Payroll knows. */
export async function employeesScreen(
  ctx: Ctx,
  query: Omit<TableQuery, 'view'> & { readonly view: EmployeeView },
  /** Where this read's rows start: 0, or the `next` the read before answered with. */
  after = 0,
): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  // Every page of the list and every way of narrowing it read the same rows.
  const employees = (await directoryOf(ctx)).rows;
  const all = employees.filter((e) => inEmployeeView(e, query.view, ctx.today));
  const shown = sortRows(
    all.filter((r) => matches(r, query.conds, query.match, query.q)),
    query.sort,
    query.dir,
  );
  // The rows are the directory's own, so each still says what only this list does.
  const { groups, next } = pageOf(groupRows(shown, query.group), after);
  // A later page is rows alone: the first read already said everything else.
  if (after > 0) return ok({ groups, next });
  return ok({
    views: Object.fromEntries(
      EMPLOYEE_VIEWS.map((v) => [
        v,
        employees.filter((e) => inEmployeeView(e, v, ctx.today)).length,
      ]),
    ),
    groups,
    next,
    totals: totalsOf(shown),
    options: optionsOf(all),
    count: { shown: shown.length, all: all.length },
    /** People sends employees: nobody is added by hand. */
    fromPeople: employees.some((e) => e.source === 'people'),
    canEdit: ctx.actor.admin || ctx.actor.preparer,
  });
}

/** P6: one employee: who they are to payroll and what they are paid. */
export async function employeeScreen(ctx: Ctx, personId: string): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  // Their own record, read alone; everybody else only as what can be picked.
  const [e, labels, everybody] = await Promise.all([
    ctx.tx.employees.get(personId),
    ctx.tx.labels.list(),
    directoryOf(ctx),
  ]);
  if (e === null) return err(notFound('employee'));
  const employees = everybody.rows;
  const labelNames = new Map(labels.map((l) => [`${l.kind}:${l.id}`, l.name]));
  const names = new Map(employees.map((x) => [x.personId, x.name]));
  const person = (x: Employee) => personOf(x, labelNames, names);
  const items = await itemsOf(ctx.tx);
  const periods = new Map((await ctx.tx.periods.list()).map((p) => [p.month, p.state]));
  const current = onDay(e.compensation, ctx.today)?.id ?? null;
  const distinct = (pick: (p: Row) => string | null) =>
    [...new Set(employees.map(pick).filter((v): v is string => v !== null))].sort();
  return ok({
    employee: {
      ...person(e),
      email: e.email,
      excluded: e.excluded,
      source: e.source,
    },
    row: standingRow(e, person(e), ctx.today, ctx.settings.currency),
    compensation: [...e.compensation]
      .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.at.localeCompare(a.at))
      .map((c) => ({
        ...c,
        current: c.id === current,
        replaced: c.supersededBy != null,
      })),
    recurring: e.recurring.map((r) => ({
      ...r,
      name: itemOf(items, r.itemKey)?.name ?? r.itemKey,
      kind: itemOf(items, r.itemKey)?.kind ?? 'earning',
      ended: r.to !== null && r.to < ctx.today,
    })),
    bank:
      e.bank === null
        ? null
        : { account: masked(e.bank.iban), bic: e.bank.bic, holder: e.bank.holder },
    keepsBank: ctx.deps.keepsBank,
    history: (await ctx.tx.frozen.forPerson(personId))
      .map((f) => f.statement)
      .sort((a, b) => b.month.localeCompare(a.month))
      .slice(0, 24)
      .map((s) => ({
        month: s.month,
        state: periods.get(s.month) ?? 'approved',
        currency: s.currency,
        grossMinor: s.grossMinor,
        deductionsMinor: s.deductionsMinor,
        totalMinor: s.totalMinor,
      })),
    items: items
      .filter((i) => i.system !== true && i.active)
      .map((i) => ({ key: i.key, name: i.name, kind: i.kind })),
    currency: ctx.settings.currency,
    /** What a department, a location, an entity and a manager can be picked from. */
    choices: {
      departments: distinct((p) => p.department),
      locations: distinct((p) => p.location),
      entities: distinct((p) => p.entity),
      costCentres: distinct((p) => p.costCentre),
      managers: employees
        .filter((x) => x.personId !== personId)
        .map((x) => ({ personId: x.personId, name: x.name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    },
    canEdit: ctx.actor.admin || ctx.actor.preparer,
  });
}

export interface EmployeeInput {
  readonly name: string;
  readonly email: string | null;
  readonly number: string | null;
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly costCentre: string | null;
  readonly managerId: string | null;
  readonly start: Day | null;
  readonly end: Day | null;
}

const numberTaken = (all: readonly Employee[], number: string | null, but: string | null) =>
  number !== null && number !== '' && all.some((e) => e.number === number && e.personId !== but);

/** Add somebody, or change somebody Payroll itself holds. People's employees change in People. */
export async function saveEmployee(
  ctx: Ctx,
  personId: string | null,
  input: EmployeeInput,
): Promise<Result<{ personId: string }>> {
  const may = preparer(ctx);
  if (!may.ok) return may;
  const all = await ctx.tx.employees.list();
  const held = personId === null ? null : (all.find((e) => e.personId === personId) ?? null);
  if (personId !== null && held === null) return err(notFound('employee'));
  if (held?.source === 'people')
    return err(
      failure('OWNED_BY_PEOPLE', 'This employee comes from People. Change who they are there'),
    );
  if (input.start !== null && input.end !== null && input.end < input.start)
    return err(invalid('The last day is before the first', ['end']));
  if (numberTaken(all, input.number, personId))
    return err(invalid('Somebody else has that personnel number', ['number']));
  if (input.managerId !== null && !all.some((e) => e.personId === input.managerId))
    return err(invalid('Pick a manager from the list', ['managerId']));
  const id = held?.personId ?? ctx.deps.newId();
  await ctx.tx.employees.save({
    personId: id,
    accountId: held?.accountId ?? null,
    orgUnitId: null,
    locationId: null,
    entityId: null,
    excluded: held?.excluded ?? false,
    source: 'payroll',
    compensation: held?.compensation ?? [],
    recurring: held?.recurring ?? [],
    bank: held?.bank ?? null,
    ...input,
    number: input.number === '' ? null : input.number,
  });
  await activity(ctx, {
    action: held === null ? 'Added an employee to payroll' : 'Changed an employee in payroll',
    subjectKind: 'employee',
    subjectId: id,
    subjectLabel: input.name,
  });
  return ok({ personId: id });
}

async function held(ctx: Ctx, personId: string): Promise<Result<Employee>> {
  const may = preparer(ctx);
  if (!may.ok) return may;
  const e = await ctx.tx.employees.get(personId);
  return e === null ? err(notFound('employee')) : ok(e);
}

async function change(
  ctx: Ctx,
  e: Employee,
  action: string,
  detail: string | null = null,
): Promise<Result<{ ok: true }>> {
  await ctx.tx.employees.save(e);
  await activity(ctx, {
    action,
    detail,
    subjectKind: 'employee',
    subjectId: e.personId,
    subjectLabel: e.name,
  });
  return ok({ ok: true });
}

/** The provider's personnel number: Payroll's own to set, whoever holds the employee. */
export async function setNumber(
  ctx: Ctx,
  personId: string,
  number: string | null,
): Promise<Result<unknown>> {
  const e = await held(ctx, personId);
  if (!e.ok) return e;
  const next = number === null || number.trim() === '' ? null : number.trim();
  if (numberTaken(await ctx.tx.employees.list(), next, personId))
    return err(invalid('Somebody else has that personnel number', ['number']));
  return change(ctx, { ...e.value, number: next }, 'Set a personnel number');
}

export async function setExcluded(
  ctx: Ctx,
  personId: string,
  excluded: boolean,
): Promise<Result<unknown>> {
  const e = await held(ctx, personId);
  if (!e.ok) return e;
  return change(
    ctx,
    { ...e.value, excluded },
    excluded ? 'Left an employee out of payroll' : 'Put an employee back into payroll',
  );
}

export interface CompensationInput {
  readonly amountMinor: number;
  readonly currency: string;
  readonly unit: PayUnit;
  readonly weeklyHours: string;
  readonly effectiveFrom: Day;
  readonly note: string | null;
}

/**
 * A salary from a day on. One already in force from that same day is replaced
 * by it and kept, marked with what replaced it: a correction, never an edit.
 */
export function withCompensation(e: Employee, row: CompensationRecord): Employee {
  return {
    ...e,
    compensation: [
      ...e.compensation.map((c) =>
        c.supersededBy == null && c.effectiveFrom === row.effectiveFrom
          ? { ...c, supersededBy: row.id }
          : c,
      ),
      row,
    ],
  };
}

export async function setCompensation(
  ctx: Ctx,
  personId: string,
  input: CompensationInput,
): Promise<Result<unknown>> {
  const e = await held(ctx, personId);
  if (!e.ok) return e;
  if (input.amountMinor <= 0) return err(invalid('The amount is above zero', ['amountMinor']));
  if (!(Number(input.weeklyHours) > 0 && Number(input.weeklyHours) <= 168))
    return err(invalid('Weekly hours are between 1 and 168', ['weeklyHours']));
  const row: CompensationRecord = {
    id: ctx.deps.newId(),
    ...input,
    source: 'payroll',
    by: ctx.caller.accountId,
    at: ctx.at,
  };
  return change(
    ctx,
    withCompensation(e.value, row),
    'Set what an employee is paid',
    `From ${input.effectiveFrom}`,
  );
}

/** Take a salary row out of force: one entered on the wrong day. It stays on the record. */
export async function voidCompensation(
  ctx: Ctx,
  personId: string,
  id: string,
): Promise<Result<unknown>> {
  const e = await held(ctx, personId);
  if (!e.ok) return e;
  if (!e.value.compensation.some((c) => c.id === id && c.supersededBy == null))
    return err(notFound('salary'));
  return change(
    ctx,
    {
      ...e.value,
      compensation: e.value.compensation.map((c) =>
        c.id === id ? { ...c, supersededBy: 'void' } : c,
      ),
    },
    'Removed a salary entered by mistake',
  );
}

export async function setBank(
  ctx: Ctx,
  personId: string,
  input: {
    readonly iban: string;
    readonly bic: string | null;
    readonly holder: string | null;
  } | null,
): Promise<Result<unknown>> {
  const e = await held(ctx, personId);
  if (!e.ok) return e;
  if (input === null) return change(ctx, { ...e.value, bank: null }, 'Removed a bank account');
  if (!ctx.deps.keepsBank)
    return err(
      failure('UNAVAILABLE', 'Bank accounts cannot be kept until Payroll has its encryption key'),
    );
  const iban = tidy(input.iban);
  const bic = input.bic === null || tidy(input.bic) === '' ? null : tidy(input.bic);
  if (!validAccount(iban))
    return err(invalid('That is not a valid IBAN or account number', ['iban']));
  if (bic !== null && !validBic(bic)) return err(invalid('That is not a valid BIC', ['bic']));
  return change(
    ctx,
    { ...e.value, bank: { iban, bic, holder: input.holder?.trim() || null } },
    'Set a bank account',
  );
}

export interface RecurringInput {
  readonly id: string | null;
  readonly itemKey: string;
  readonly amountMinor: number;
  readonly from: Day;
  readonly to: Day | null;
  readonly note: string | null;
}

export async function saveRecurring(
  ctx: Ctx,
  personId: string,
  input: RecurringInput,
): Promise<Result<unknown>> {
  const e = await held(ctx, personId);
  if (!e.ok) return e;
  const item = itemOf(await itemsOf(ctx.tx), input.itemKey);
  if (item === undefined || item.system === true || (!item.active && input.id === null))
    return err(invalid('Pick a pay item from the list', ['itemKey']));
  if (!validAmount(item.kind, input.amountMinor))
    return err(invalid('The amount cannot be zero', ['amountMinor']));
  if (input.to !== null && input.to < input.from)
    return err(invalid('It ends before it starts', ['to']));
  if (input.id !== null && !e.value.recurring.some((r) => r.id === input.id))
    return err(notFound('recurring item'));
  const row = { ...input, id: input.id ?? ctx.deps.newId() };
  return change(
    ctx,
    {
      ...e.value,
      recurring:
        input.id === null
          ? [...e.value.recurring, row]
          : e.value.recurring.map((r) => (r.id === input.id ? row : r)),
    },
    input.id === null ? 'Added a recurring pay item' : 'Changed a recurring pay item',
    item.name,
  );
}

export async function removeRecurring(
  ctx: Ctx,
  personId: string,
  id: string,
): Promise<Result<unknown>> {
  const e = await held(ctx, personId);
  if (!e.ok) return e;
  if (!e.value.recurring.some((r) => r.id === id)) return err(notFound('recurring item'));
  return change(
    ctx,
    { ...e.value, recurring: e.value.recurring.filter((r) => r.id !== id) },
    'Removed a recurring pay item',
  );
}
