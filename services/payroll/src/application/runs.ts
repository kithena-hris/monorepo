import { createHash } from 'node:crypto';
import { PayPeriodApproved, PayPeriodStateChanged } from '@kithena/contracts';
import { err, failure, ok, type Result } from '@kithena/domain-kit';

import { previous, shift, type Month } from '../domain/calendar.js';
import { BLOCKING, type Check } from '../domain/checks.js';
import { itemOf, validAmount, type PayItem } from '../domain/items.js';
import { inForce, lossOfPay, onDay, type Line } from '../domain/pay.js';
import { acts, canonical, move, type Act } from '../domain/period.js';
import {
  groupRows,
  inView,
  matches,
  optionsOf,
  pageOf,
  sortRows,
  totalsOf,
  VIEWS,
  type Cond,
  type Group,
  type Grouped,
  type Row,
  type Sort,
  type Totals,
  type View,
} from '../domain/table.js';
import { activity, event, invalid, notFound, preparer, staff, type Ctx } from './context.js';
import type { PeriodRecord, Summary, TimeRecord } from './ports.js';
import {
  blank,
  isFinal,
  monthList,
  monthView,
  personWorld,
  standing,
  viewOf,
  worldOf,
  type MonthList,
} from './world.js';
import { t } from './reader-words.js';

/**
 * A month's run (PRD §6, §7; PAY-024, PAY-025): what its screens read, and
 * what moves it, adjusts it and feeds it.
 */

/** How a list is narrowed and laid out: the same on the screen and in a file. */
export interface TableQuery {
  readonly view: View;
  readonly q: string;
  readonly conds: readonly Cond[];
  readonly match: 'all' | 'any';
  readonly group: Group | null;
  readonly sort: Sort;
  readonly dir: 'asc' | 'desc';
}

export const narrowed = (rows: readonly Row[], query: TableQuery): Row[] =>
  sortRows(
    rows.filter((r) => inView(r, query.view) && matches(r, query.conds, query.match, query.q)),
    query.sort,
    query.dir,
  );

const blockingIn = (rows: readonly Row[]): number =>
  rows.filter((r) => r.checks.some((c) => BLOCKING.includes(c))).length;

const summaryOf = (totals: readonly Totals[]): Summary[] =>
  totals.map((x) => ({
    currency: x.currency,
    employees: x.employees,
    grossMinor: x.grossMinor,
    deductionsMinor: x.deductionsMinor,
    totalMinor: x.totalMinor,
  }));

const itemName = (items: readonly PayItem[], key: string): string => {
  const item = itemOf(items, key);
  return item === undefined ? key : item.system === true ? t(`items.${key}`, item.name) : item.name;
};

function periodOf(ctx: Ctx, view: Pick<MonthList, 'period' | 'submittedBy' | 'approvedBy'>) {
  const { period } = view;
  return {
    month: period.month,
    state: period.state,
    payDate: period.payDate,
    paidOn: period.paidOn,
    reason: period.reason,
    checksum: period.checksum,
    submittedBy: view.submittedBy,
    submittedAt: period.submittedAt,
    approvedBy: view.approvedBy,
    approvedAt: period.approvedAt,
    acts: acts(period, ctx.actor, ctx.settings.secondApprover),
    /** The month's inputs can be changed: open, by somebody who prepares it. */
    canEdit: period.state === 'open' && (ctx.actor.admin || ctx.actor.preparer),
  };
}

/** P3: a month, one row an employee. */
export async function runScreen(
  ctx: Ctx,
  month: Month,
  query: TableQuery,
  /** Where this read's rows start: 0, or the `next` the read before answered with. */
  after = 0,
): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  // Every page of a month and every way of narrowing it read the same rows.
  const view = await monthList(ctx, month);
  const shown = narrowed(view.rows, query);
  const { groups, next } = pageOf<Grouped>(groupRows(shown, query.group), after);
  // A later page is rows alone: the first read already said everything else.
  if (after > 0) return ok({ groups, next });
  const stored = view.periods.map((p) => p.month);
  return ok({
    month,
    // The months a reader can switch to from this one, itself among them.
    months: monthsListed([...stored, month], ctx.month),
    previousMonth: previous(month),
    nextMonth: shift(month, 1),
    thisMonth: ctx.month,
    period: periodOf(ctx, view),
    final: isFinal(view.period),
    blocking: blockingIn(view.rows),
    views: Object.fromEntries(
      VIEWS.map((v) => [v, view.rows.filter((r) => inView(r, v)).length]),
    ) as Record<View, number>,
    groups,
    next,
    totals: totalsOf(shown),
    allTotals: totalsOf(view.rows),
    options: optionsOf(view.rows),
    items: view.items.map((i) => ({ ...i, name: itemName(view.items, i.key) })),
    count: { shown: shown.length, all: view.rows.length },
    /** Time Off has said something of somebody in the month: the table has its columns. */
    timed: view.rows.some((r) => r.time !== null),
  });
}

const describe = (items: readonly PayItem[], l: Line) => ({
  ...l,
  name: itemName(items, l.itemKey),
  category: itemOf(items, l.itemKey)?.category ?? 'other',
  code: itemOf(items, l.itemKey)?.code ?? null,
});

/** P4: one employee's month, line by line. */
export async function runEmployeeScreen(
  ctx: Ctx,
  month: Month,
  personId: string,
): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  // Their own facts, read for them alone; the month's list only says who comes before and after.
  const [list, world] = await Promise.all([
    monthList(ctx, month),
    personWorld(ctx, month, personId),
  ]);
  const view = viewOf(ctx, world, month);
  const row = view.rows[0];
  const frozen = view.current[0];
  if (row === undefined || frozen === undefined) return err(notFound('employee in this month'));
  const employee = world.employees[0] ?? null;
  const time = view.world.time.get(`${month}:${personId}`) ?? null;
  const sent = view.world.sent.get(`${month}:${personId}`) ?? null;
  const before = view.previous.get(personId) ?? null;
  const { items } = view.world;
  const history = (await ctx.tx.frozen.forPerson(personId))
    .map((f) => f.statement)
    .filter((s) => s.month < month)
    .sort((a, b) => b.month.localeCompare(a.month))
    .slice(0, 12)
    .map((s) => ({
      month: s.month,
      currency: s.currency,
      grossMinor: s.grossMinor,
      totalMinor: s.totalMinor,
    }));
  const ids = list.rows.map((r) => r.personId);
  const at = ids.indexOf(personId);
  return ok({
    month,
    period: periodOf(ctx, list),
    final: isFinal(view.period),
    row,
    lines: frozen.statement.lines.map((l) => describe(items, l)),
    statement: {
      currency: frozen.statement.currency,
      grossMinor: frozen.statement.grossMinor,
      deductionsMinor: frozen.statement.deductionsMinor,
      totalMinor: frozen.statement.totalMinor,
      employedFrom: frozen.statement.employedFrom,
      employedTo: frozen.statement.employedTo,
    },
    previous:
      before === null
        ? null
        : {
            month: before.month,
            grossMinor: before.grossMinor,
            totalMinor: before.totalMinor,
            lines: before.lines.map((l) => describe(items, l)),
          },
    time:
      time === null
        ? null
        : {
            unpaidDays: time.unpaidDays,
            overtimeHours: time.overtimeHours,
            workedHours: time.workedHours,
            overtimeAmountMinor: time.overtimeAmountMinor,
            source: time.source,
            // What Time Off counted, when somebody entered other days here.
            sentUnpaidDays: time.source === 'payroll' ? (sent?.unpaidDays ?? null) : null,
          },
    /** What the month pays less than a full one, and how it was worked out (PRD §5). */
    loss: lossOfPay(frozen.statement, ctx.settings.proration),
    /** Every absence Time Off counted in the month, paid or not. */
    leave: sent?.leave ?? [],
    overtimeMultiplier: ctx.settings.overtimeMultiplier,
    adjustments: (view.world.adjustments.get(month) ?? [])
      .filter((a) => a.personId === personId)
      .map((a) => ({
        ...a,
        name: itemName(items, a.itemKey),
        kind: itemOf(items, a.itemKey)?.kind,
      })),
    compensation:
      employee === null
        ? null
        : (onDay(inForce(employee.compensation), frozen.statement.employedTo) ?? null),
    history,
    items: items
      .filter((i) => i.system !== true && i.active)
      .map((i) => ({ key: i.key, name: i.name, kind: i.kind, category: i.category })),
    before: at > 0 ? (ids[at - 1] ?? null) : null,
    after: at >= 0 && at < ids.length - 1 ? (ids[at + 1] ?? null) : null,
  });
}

/** The month somebody has to work on: the earliest one started and not yet paid, else this one. */
export async function workingMonth(ctx: Ctx): Promise<Month> {
  const started = (await ctx.tx.periods.list())
    .filter((p) => p.state !== 'paid' && p.month <= ctx.month)
    .map((p) => p.month)
    .sort();
  return started[0] ?? ctx.month;
}

/** How many rows the overview sends of each of its lists: what a widget shows. */
export const LISTED = 5;

/** P1: where payroll stands. */
export async function overviewScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  const month = await workingMonth(ctx);
  const view = await monthList(ctx, month);
  const periods = new Map(view.periods.map((p) => [p.month, p]));
  const totals = totalsOf(view.rows);
  const currency = totals[0]?.currency ?? ctx.settings.currency;
  const own = view.rows.filter((r) => r.currency === currency);
  const byDepartment = groupRows(own, 'department').map((g) => ({
    key: g.key,
    label: g.label,
    employees: g.rows.length,
    totalMinor: g.totals[0]?.totalMinor ?? 0,
    deltaMinor: g.totals[0]?.deltaMinor ?? 0,
  }));
  // Twelve months to here: what each approved month came to, and this one as it stands.
  const trend = Array.from({ length: 12 }, (_, i) => shift(month, i - 11)).map((m) => {
    const period = periods.get(m);
    const sum =
      m === month
        ? totals.find((x) => x.currency === currency)
        : period?.summary?.find((x) => x.currency === currency);
    return {
      month: m,
      state: period?.state ?? (m === month ? 'open' : null),
      totalMinor: sum?.totalMinor ?? null,
      employees: sum?.employees ?? null,
    };
  });
  const flagged = (check: Check) => view.rows.filter((r) => r.checks.includes(check));
  const moved = (r: Row) => Math.abs(r.change?.deltaMinor ?? 0);
  const lists = {
    attention: view.rows.filter((r) => inView(r, 'attention')),
    // The largest change first, whichever way it went.
    movers: view.rows.filter((r) => moved(r) !== 0).sort((a, b) => moved(b) - moved(a)),
    joiners: flagged('joined'),
    leavers: flagged('left'),
  };
  return ok({
    month,
    thisMonth: ctx.month,
    currency,
    period: periodOf(ctx, view),
    final: isFinal(view.period),
    totals,
    blocking: blockingIn(view.rows),
    employees: view.rows.length,
    // A widget lists a handful: the lists are cut here and counted whole.
    ...(Object.fromEntries(
      Object.entries(lists).map(([list, rows]) => [list, rows.slice(0, LISTED)]),
    ) as Record<keyof typeof lists, Row[]>),
    counts: Object.fromEntries(
      Object.entries(lists).map(([list, rows]) => [list, rows.length]),
    ) as Record<keyof typeof lists, number>,
    byDepartment,
    trend,
    /** Nobody to pay yet: the screen says how to add people instead of showing zeros. */
    empty: view.employed === 0,
  });
}

/**
 * The months Payroll lists, newest first: the last twelve, and every month
 * with a run before or after them.
 */
export function monthsListed(stored: readonly Month[], thisMonth: Month): Month[] {
  const known = [...stored].sort();
  const first = [known[0] ?? thisMonth, shift(thisMonth, -11)].sort()[0] ?? thisMonth;
  const last = [known.at(-1) ?? thisMonth, thisMonth].sort().at(-1) ?? thisMonth;
  const months: Month[] = [];
  for (let m = last; m >= first; m = previous(m)) months.push(m);
  return months;
}

/** P2: every month. */
export async function runsScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  // This month's list knows every month's record and who approved it.
  const here = await monthList(ctx, ctx.month);
  const periods = new Map(here.periods.map((p) => [p.month, p]));
  const months = monthsListed([...periods.keys()], ctx.month);
  const rows = [];
  for (const month of months) {
    const period = periods.get(month) ?? blank(month, ctx.settings);
    // ponytail: a month still open is computed to list it; only ones started, and this one.
    const computes = !isFinal(period) && (periods.has(month) || month === ctx.month);
    let summary: readonly Summary[] | null = period.summary;
    let attention: number | null = null;
    if (computes) {
      // eslint-disable-next-line no-await-in-loop -- one or two months, each its own read
      const view = month === ctx.month ? here : await monthList(ctx, month);
      summary = summaryOf(totalsOf(view.rows));
      attention = view.rows.filter((r) => inView(r, 'attention')).length;
    }
    rows.push({
      month,
      state: period.state,
      started: periods.has(month),
      payDate: period.payDate,
      paidOn: period.paidOn,
      approvedBy: period.approvedBy === null ? null : (here.actors[period.approvedBy] ?? null),
      approvedAt: period.approvedAt,
      summary,
      attention,
    });
  }
  return ok({ thisMonth: ctx.month, rows });
}

/** A month's own record, made the first time anything is written to it. */
async function periodFor(ctx: Ctx, month: Month): Promise<PeriodRecord> {
  const held = await ctx.tx.periods.get(month);
  return held ?? { ...blank(month, ctx.settings), id: ctx.deps.newId() };
}

const ACTION: Readonly<Record<Act, string>> = {
  submit: 'Sent a pay run for approval',
  approve: 'Approved a pay run',
  send_back: 'Sent a pay run back',
  mark_paid: 'Marked a pay run as paid',
  reopen: 'Reopened a pay run',
};

/** Send, approve, send back, mark paid or reopen a month. */
export async function movePeriod(
  ctx: Ctx,
  month: Month,
  input: {
    readonly act: Act;
    readonly reason?: string | undefined;
    readonly paidOn?: string | undefined;
  },
): Promise<Result<unknown>> {
  if (month > shift(ctx.month, 1))
    return err(failure('TOO_EARLY', 'That month is too far ahead to run'));
  const period = await periodFor(ctx, month);
  const world = await worldOf(ctx, month);
  if (
    input.act === 'reopen' &&
    [...world.periods.values()].some((p) => p.month > month && isFinal(p))
  )
    return err(
      failure(
        'LATER_APPROVED',
        'A later month is already approved. Correct this month there: the difference is paid as retroactive pay',
      ),
    );
  const view = await monthView(ctx, month);
  const moved = move(period, input.act, ctx.actor, {
    blocking: blockingIn(view.rows),
    secondApprover: ctx.settings.secondApprover,
    at: ctx.at,
    reason: input.reason,
    paidOn: input.paidOn,
  });
  if (!moved.ok) return moved;
  let next: PeriodRecord = { ...period, ...moved.value };
  const events = [
    event(
      ctx,
      PayPeriodStateChanged.name,
      { type: 'pay_period', id: period.id },
      { periodId: period.id, month, previous: period.state, next: next.state },
    ),
  ];
  if (input.act === 'approve') {
    const rows = standing(world, month, ctx.settings);
    const checksum = createHash('sha256')
      .update(canonical(rows.map((f) => f.statement)))
      .digest('hex');
    next = { ...next, checksum, summary: summaryOf(totalsOf(view.rows)) };
    await ctx.tx.frozen.replace(month, rows);
    events.push(
      event(
        ctx,
        PayPeriodApproved.name,
        { type: 'pay_period', id: period.id },
        { periodId: period.id, month, employees: rows.length, checksum },
      ),
    );
  }
  if (input.act === 'reopen') {
    next = { ...next, summary: null };
    await ctx.tx.frozen.replace(month, []);
  }
  await ctx.tx.periods.save(next);
  await ctx.tx.outbox.publish(events);
  await activity(ctx, {
    action: ACTION[input.act],
    subjectKind: 'pay_run',
    subjectId: month,
    subjectLabel: month,
    reason: input.reason?.trim() || null,
  });
  return ok({ month, state: next.state });
}

/** A month's inputs change only while it is open, by somebody who prepares it. */
async function editable(ctx: Ctx, month: Month): Promise<Result<PeriodRecord>> {
  const may = preparer(ctx);
  if (!may.ok) return may;
  if (month > shift(ctx.month, 1))
    return err(failure('TOO_EARLY', 'That month is too far ahead to run'));
  const period = await periodFor(ctx, month);
  if (period.state !== 'open')
    return err(
      failure(
        'NOT_OPEN',
        period.state === 'in_review'
          ? 'This run is with its approver. Have it sent back to change it'
          : 'This run is approved. Reopen it to change it',
      ),
    );
  return ok(period);
}

export async function setPayDate(
  ctx: Ctx,
  month: Month,
  payDate: string,
): Promise<Result<unknown>> {
  const period = await editable(ctx, month);
  if (!period.ok) return period;
  await ctx.tx.periods.save({ ...period.value, payDate });
  return ok({ month, payDate });
}

export interface AdjustmentInput {
  readonly personIds: readonly string[];
  readonly itemKey: string;
  readonly amountMinor: number;
  readonly quantity: string | null;
  readonly rateMinor: number | null;
  readonly note: string | null;
}

/** One adjustment for each person picked: a bonus for one, or for a whole selection. */
export async function addAdjustments(
  ctx: Ctx,
  month: Month,
  input: AdjustmentInput,
): Promise<Result<unknown>> {
  const period = await editable(ctx, month);
  if (!period.ok) return period;
  const world = await worldOf(ctx, month);
  const item = itemOf(world.items, input.itemKey);
  if (item === undefined || !item.active || item.system === true)
    return err(invalid('Pick a pay item from the list', ['itemKey']));
  if (!validAmount(item.kind, input.amountMinor))
    return err(
      invalid(
        item.kind === 'deduction'
          ? 'A deduction is an amount above zero'
          : 'The amount cannot be zero',
        ['amountMinor'],
      ),
    );
  const known = new Set(world.employees.filter((e) => !e.excluded).map((e) => e.personId));
  const people = [...new Set(input.personIds)];
  if (people.length === 0 || people.some((id) => !known.has(id))) return err(notFound('employee'));
  await ctx.tx.periods.save(period.value);
  const ids: string[] = [];
  for (const personId of people) {
    const id = ctx.deps.newId();
    ids.push(id);
    // eslint-disable-next-line no-await-in-loop -- one transaction, in order
    await ctx.tx.adjustments.save({
      id,
      month,
      personId,
      itemKey: item.key,
      amountMinor: input.amountMinor,
      quantity: input.quantity,
      rateMinor: input.rateMinor,
      note: input.note,
      by: ctx.caller.accountId,
      at: ctx.at,
    });
  }
  const only = people.length === 1 ? world.people.get(people[0] ?? '') : undefined;
  await activity(ctx, {
    action: 'Added an adjustment to a pay run',
    detail: `${item.name}, ${String(people.length)} ${people.length === 1 ? 'employee' : 'employees'}`,
    subjectKind: 'pay_run',
    subjectId: month,
    subjectLabel: only === undefined ? month : `${month} · ${only.name}`,
  });
  return ok({ ids });
}

export async function removeAdjustment(
  ctx: Ctx,
  month: Month,
  id: string,
): Promise<Result<unknown>> {
  const period = await editable(ctx, month);
  if (!period.ok) return period;
  const held = await ctx.tx.adjustments.get(id);
  if (held === null || held.month !== month) return err(notFound('adjustment'));
  await ctx.tx.adjustments.remove(id);
  await activity(ctx, {
    action: 'Removed an adjustment from a pay run',
    subjectKind: 'pay_run',
    subjectId: month,
    subjectLabel: month,
  });
  return ok({ ok: true });
}

export interface TimeEntry {
  readonly unpaidDays: string;
  readonly overtimeHours: string;
  readonly workedHours: string | null;
}

/** Unpaid days, overtime and hours entered here; `null` goes back to what Time Off sent. */
export async function setTime(
  ctx: Ctx,
  month: Month,
  personId: string,
  entry: TimeEntry | null,
): Promise<Result<unknown>> {
  const period = await editable(ctx, month);
  if (!period.ok) return period;
  if ((await ctx.tx.employees.get(personId)) === null) return err(notFound('employee'));
  await ctx.tx.periods.save(period.value);
  if (entry === null) await ctx.tx.time.remove(month, personId, 'payroll');
  else {
    const record: TimeRecord = {
      month,
      personId,
      source: 'payroll',
      unpaidDays: entry.unpaidDays,
      overtimeHours: entry.overtimeHours,
      workedHours: entry.workedHours,
      // Hours entered here are priced here: Time Off's price was for its own hours.
      overtimeAmountMinor: null,
    };
    await ctx.tx.time.save(record);
  }
  return ok({ ok: true });
}
