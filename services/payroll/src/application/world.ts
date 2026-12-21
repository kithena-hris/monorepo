import { previous, shift, type Month } from '../domain/calendar.js';
import { kindOf, type PayItem } from '../domain/items.js';
import {
  compute,
  LOOKBACK_MONTHS,
  NO_TIME,
  type Statement,
  type TimeInput,
} from '../domain/pay.js';
import { payDay, type Period } from '../domain/period.js';
import { rowOf, type Person, type Row } from '../domain/table.js';
import { itemsOf, type Ctx, type Settings } from './context.js';
import type {
  AdjustmentRecord,
  Employee,
  Frozen,
  Label,
  PeriodRecord,
  TimeRecord,
} from './ports.js';

/**
 * A month as Payroll holds it (PRD §5, §6): computed live from today's facts
 * while it is open or in review, read from its frozen rows once approved.
 * Every screen and every file reads a month through here, so they agree.
 */

export const isFinal = (period: Pick<Period, 'state'>): boolean =>
  period.state === 'approved' || period.state === 'paid';

/** A month nobody has touched yet: open, pay day by the company's rule. */
export const blank = (month: Month, settings: Settings): PeriodRecord => ({
  id: '',
  month,
  state: 'open',
  payDate: payDay(month, settings.payDay),
  submittedBy: null,
  submittedAt: null,
  approvedBy: null,
  approvedAt: null,
  paidOn: null,
  checksum: null,
  reason: null,
  summary: null,
});

export function personOf(
  e: Employee,
  labels: ReadonlyMap<string, string>,
  names: ReadonlyMap<string, string>,
): Person {
  const named = (kind: Label['kind'], id: string | null, own: string | null) =>
    (id === null ? undefined : labels.get(`${kind}:${id}`)) ?? own;
  return {
    personId: e.personId,
    name: e.name,
    number: e.number,
    department: named('org_unit', e.orgUnitId, e.department),
    location: named('location', e.locationId, e.location),
    entity: named('entity', e.entityId, e.entity),
    costCentre: e.costCentre,
    managerId: e.managerId,
    manager: e.managerId === null ? null : (names.get(e.managerId) ?? null),
    start: e.start,
    end: e.end,
    hasBank: e.bank !== null,
  };
}

export interface World {
  readonly employees: readonly Employee[];
  readonly people: ReadonlyMap<string, Person>;
  readonly items: readonly PayItem[];
  readonly periods: ReadonlyMap<Month, PeriodRecord>;
  /** Frozen rows of the lookback, by person. */
  readonly frozen: ReadonlyMap<string, readonly Frozen[]>;
  readonly frozenByMonth: ReadonlyMap<Month, readonly Frozen[]>;
  readonly time: ReadonlyMap<string, TimeRecord>;
  /** What Time Off sent for a month and a person, whichever record the pay is computed from. */
  readonly sent: ReadonlyMap<string, TimeRecord>;
  readonly adjustments: ReadonlyMap<Month, readonly AdjustmentRecord[]>;
}

const grouped = <T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> => {
  const out = new Map<string, T[]>();
  for (const item of items) {
    const k = key(item);
    const held = out.get(k);
    if (held === undefined) out.set(k, [item]);
    else held.push(item);
  }
  return out;
};

/** Everything a month and the month before it are computed from, read once. */
export async function worldOf(ctx: Ctx, month: Month): Promise<World> {
  const { tx } = ctx;
  const from = shift(month, -(LOOKBACK_MONTHS + 1));
  const [employees, labels, items, periods, frozen, time, now, before] = await Promise.all([
    tx.employees.list(),
    tx.labels.list(),
    itemsOf(tx),
    tx.periods.list(),
    tx.frozen.between(from, month),
    tx.time.between(from, month),
    tx.adjustments.forMonth(month),
    tx.adjustments.forMonth(previous(month)),
  ]);
  const labelNames = new Map(labels.map((l) => [`${l.kind}:${l.id}`, l.name]));
  const names = new Map(employees.map((e) => [e.personId, e.name]));
  // What was entered here wins over what Time Off sent.
  const timeBy = new Map<string, TimeRecord>();
  for (const t of [...time].sort(
    (a, b) => Number(a.source === 'payroll') - Number(b.source === 'payroll'),
  ))
    timeBy.set(`${t.month}:${t.personId}`, t);
  return {
    employees,
    people: new Map(employees.map((e) => [e.personId, personOf(e, labelNames, names)])),
    items,
    periods: new Map(periods.map((p) => [p.month, p])),
    frozen: grouped(frozen, (f) => f.statement.personId),
    frozenByMonth: grouped(frozen, (f) => f.statement.month),
    time: timeBy,
    sent: new Map(
      time.filter((t) => t.source === 'timeoff').map((t) => [`${t.month}:${t.personId}`, t]),
    ),
    adjustments: new Map([
      [month, now],
      [previous(month), before],
    ]),
  };
}

export const timeOf = (w: World, month: Month, personId: string): TimeInput =>
  w.time.get(`${month}:${personId}`) ?? NO_TIME;

/** A month from today's facts: one row an employee who is owed something or was employed in it. */
export function live(w: World, month: Month, settings: Settings): Frozen[] {
  const closed = [...w.periods.values()]
    .filter((p) => isFinal(p) && p.month < month)
    .map((p) => p.month);
  const adjustments = grouped(w.adjustments.get(month) ?? [], (a) => a.personId);
  const out: Frozen[] = [];
  for (const e of w.employees) {
    if (e.excluded) continue;
    const statement = compute({
      subject: {
        personId: e.personId,
        start: e.start,
        end: e.end,
        currency: settings.currency,
        compensation: e.compensation,
        recurring: e.recurring,
      },
      month,
      time: timeOf(w, month, e.personId),
      adjustments: adjustments.get(e.personId) ?? [],
      rules: settings,
      closed,
      frozen: (w.frozen.get(e.personId) ?? []).map((f) => f.statement),
      timeFor: (m) => timeOf(w, m, e.personId),
      items: (key) => kindOf(w.items, key),
    });
    const person = w.people.get(e.personId);
    if (statement !== null && person !== undefined) out.push({ statement, person });
  }
  return out;
}

/** A month's rows as they stand: frozen once approved, live before. */
export const standing = (w: World, month: Month, settings: Settings): readonly Frozen[] => {
  const period = w.periods.get(month);
  return period !== undefined && isFinal(period)
    ? (w.frozenByMonth.get(month) ?? [])
    : live(w, month, settings);
};

export interface MonthView {
  readonly month: Month;
  readonly period: PeriodRecord;
  readonly world: World;
  readonly current: readonly Frozen[];
  readonly previous: ReadonlyMap<string, Statement>;
  readonly rows: readonly Row[];
}

/**
 * What a month's list is drawn from, without the employees it was computed
 * from: kept between reads (`Kept`), so a reader scrolling a month computes
 * it once and no bank account stays in memory for it.
 */
export interface MonthList {
  readonly period: PeriodRecord;
  readonly items: readonly PayItem[];
  readonly rows: readonly Row[];
  /** The names behind the accounts that sent and approved the month, when Payroll knows them. */
  readonly submittedBy: string | null;
  readonly approvedBy: string | null;
}

/** The name behind an account that acted on a month, when Payroll knows them. */
export function nameOf(view: MonthView, accountId: string | null): string | null {
  if (accountId === null) return null;
  return view.world.employees.find((e) => e.accountId === accountId)?.name ?? null;
}

export const listOf = (view: MonthView): MonthList => ({
  period: view.period,
  items: view.world.items,
  rows: view.rows,
  submittedBy: nameOf(view, view.period.submittedBy),
  approvedBy: nameOf(view, view.period.approvedBy),
});

/** A month's list: computed, or the one a read before this one computed from the same facts. */
export async function monthList(ctx: Ctx, month: Month): Promise<MonthList> {
  const make = async (): Promise<MonthList> => listOf(await monthView(ctx, month));
  return ctx.deps.kept === undefined
    ? make()
    : ctx.deps.kept.of(ctx.caller.tenantId, `list:${month}:${ctx.today}`, make);
}

/** A month with the month before it beside each row. */
export async function monthView(ctx: Ctx, month: Month): Promise<MonthView> {
  const world = await worldOf(ctx, month);
  const period = world.periods.get(month) ?? blank(month, ctx.settings);
  const current = standing(world, month, ctx.settings);
  const before = new Map(
    standing(world, previous(month), ctx.settings).map((f) => [f.statement.personId, f.statement]),
  );
  const rows = current.map((f) =>
    rowOf(
      // Who they were when the month was approved, but the bank account they have now.
      { ...f.person, hasBank: world.people.get(f.person.personId)?.hasBank ?? f.person.hasBank },
      f.statement,
      before.get(f.statement.personId) ?? null,
      world.items,
      ctx.settings.thresholdPct,
      ctx.settings.proration,
    ),
  );
  return { month, period, world, current, previous: before, rows };
}
