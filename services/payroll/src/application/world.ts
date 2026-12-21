import { previous, shift, type Month } from '../domain/calendar.js';
import { kindOf, type PayItem } from '../domain/items.js';
import {
  compute,
  daysAway,
  LOOKBACK_MONTHS,
  NO_TIME,
  type Statement,
  type TimeInput,
} from '../domain/pay.js';
import { payDay, type Period } from '../domain/period.js';
import { rowOf, type Person, type Row, type TimeFacts } from '../domain/table.js';
import { itemsOf, type Ctx, type Settings } from './context.js';
import { wroteIn } from './kept.js';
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

/**
 * What a read worked out, kept until the company is next written to
 * (`kept.ts`), where the service keeps anything; made afresh in a transaction
 * that has itself written.
 */
export function keptOf<T>(ctx: Ctx, key: string, make: () => Promise<T>): Promise<T> {
  const { kept } = ctx.deps;
  return kept === undefined || wroteIn(ctx.tx) ? make() : kept.of(ctx.caller.tenantId, key, make);
}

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
  const names = new Map(employees.map((e) => [e.personId, e.name]));
  return worldFrom(month, { employees, names, labels, items, periods, frozen, time, now, before });
}

/**
 * The same for one employee: what their month's page reads, without reading
 * everybody else to draw it.
 */
export async function personWorld(ctx: Ctx, month: Month, personId: string): Promise<World> {
  const { tx } = ctx;
  const from = shift(month, -(LOOKBACK_MONTHS + 1));
  const [e, labels, items, periods, frozen, time, now, before] = await Promise.all([
    tx.employees.get(personId),
    tx.labels.list(),
    itemsOf(tx),
    tx.periods.list(),
    tx.frozen.forPerson(personId),
    tx.time.forPerson(personId, from, month),
    tx.adjustments.forMonth(month),
    tx.adjustments.forMonth(previous(month)),
  ]);
  const manager = e?.managerId == null ? null : await tx.employees.get(e.managerId);
  const theirs = <T extends { readonly personId: string }>(all: readonly T[]) =>
    all.filter((a) => a.personId === personId);
  return worldFrom(month, {
    employees: e === null ? [] : [e],
    names: new Map(manager === null ? [] : [[manager.personId, manager.name]]),
    labels,
    items,
    periods,
    frozen: frozen.filter((f) => f.statement.month >= from && f.statement.month <= month),
    time,
    now: theirs(now),
    before: theirs(before),
  });
}

function worldFrom(
  month: Month,
  read: {
    readonly employees: readonly Employee[];
    /** Names by person, for a manager's. */
    readonly names: ReadonlyMap<string, string>;
    readonly labels: readonly Label[];
    readonly items: readonly PayItem[];
    readonly periods: readonly PeriodRecord[];
    readonly frozen: readonly Frozen[];
    readonly time: readonly TimeRecord[];
    readonly now: readonly AdjustmentRecord[];
    readonly before: readonly AdjustmentRecord[];
  },
): World {
  const { employees, names, labels, items, periods, frozen, time, now, before } = read;
  const labelNames = new Map(labels.map((l) => [`${l.kind}:${l.id}`, l.name]));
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

/** What Time Off counted for somebody's month, with what was entered here over it; null before it says. */
export function timeFacts(w: World, month: Month, personId: string): TimeFacts | null {
  const sent = w.sent.get(`${month}:${personId}`);
  const used = w.time.get(`${month}:${personId}`) ?? sent;
  if (used === undefined) return null;
  return {
    workedHours: used.workedHours,
    overtimeHours: used.overtimeHours,
    unpaidDays: used.unpaidDays,
    leaveDays: daysAway(sent?.leave ?? []),
    leaveLeftDays: sent?.leaveLeftDays ?? null,
    leavePendingDays: sent?.leavePendingDays ?? null,
  };
}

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
  /** Every month with a record, for the lists of months. */
  readonly periods: readonly PeriodRecord[];
  /** How many employees Payroll holds, whether or not the month pays them. */
  readonly employed: number;
  /** The names behind the accounts that sent or approved any month, when Payroll knows them. */
  readonly actors: Readonly<Record<string, string>>;
  readonly submittedBy: string | null;
  readonly approvedBy: string | null;
}

export function listOf(view: MonthView): MonthList {
  const periods = [...view.world.periods.values()];
  const acted = new Set([view.period, ...periods].flatMap((p) => [p.submittedBy, p.approvedBy]));
  const actors = Object.fromEntries(
    view.world.employees.flatMap((e) =>
      e.accountId !== null && acted.has(e.accountId) ? [[e.accountId, e.name] as const] : [],
    ),
  );
  const named = (accountId: string | null) =>
    accountId === null ? null : (actors[accountId] ?? null);
  return {
    period: view.period,
    items: view.world.items,
    rows: view.rows,
    periods,
    employed: view.world.employees.length,
    actors,
    submittedBy: named(view.period.submittedBy),
    approvedBy: named(view.period.approvedBy),
  };
}

/** A month's list: computed, or the one a read before this one computed from the same facts. */
export const monthList = (ctx: Ctx, month: Month): Promise<MonthList> =>
  keptOf(ctx, `list:${month}:${ctx.today}`, async () => listOf(await monthView(ctx, month)));

/** A month with the month before it beside each row. */
export const monthView = async (ctx: Ctx, month: Month): Promise<MonthView> =>
  viewOf(ctx, await worldOf(ctx, month), month);

/** A month as its world stands: everybody's, or one employee's (`personWorld`). */
export function viewOf(ctx: Ctx, world: World, month: Month): MonthView {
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
      timeFacts(world, month, f.statement.personId),
    ),
  );
  return { month, period, world, current, previous: before, rows };
}
