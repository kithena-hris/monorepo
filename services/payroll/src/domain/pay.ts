import { Decimal } from 'decimal.js';

import {
  addDays,
  days,
  daysIn,
  earlier,
  firstDay,
  lastDay,
  later,
  shift,
  workingDays,
  type Day,
  type Month,
} from './calendar.js';

/**
 * What one employee is owed before tax for one month (PRD §5). Pure: the
 * facts in, the lines out, every amount in minor units and never a float on
 * the way. Nothing here knows a tax, a net figure or a provider.
 */

export type ProrationRule = 'calendar_days' | 'working_days' | 'thirtieths';
export type PayUnit = 'month' | 'year' | 'hour';
export type ItemKind = 'earning' | 'deduction';
export type PayType = 'salaried' | 'hourly' | 'none';

/** How far back an approved month is still corrected (PRD §5.7). */
export const LOOKBACK_MONTHS = 12;

export interface Rules {
  readonly proration: ProrationRule;
  /** A decimal: `1.5` pays overtime at time and a half. */
  readonly overtimeMultiplier: string;
}

export interface Compensation {
  readonly id: string;
  readonly effectiveFrom: Day;
  readonly amountMinor: number;
  readonly currency: string;
  readonly unit: PayUnit;
  /** A decimal. What a salaried hour is priced from. */
  readonly weeklyHours: string;
  /** The correction that replaced this row; a replaced row pays nothing. */
  readonly supersededBy?: string | null | undefined;
}

export interface Recurring {
  readonly id: string;
  readonly itemKey: string;
  /** Signed for an earning; positive for a deduction. */
  readonly amountMinor: number;
  readonly from: Day;
  readonly to: Day | null;
  readonly note: string | null;
}

export interface Adjustment {
  readonly id: string;
  readonly itemKey: string;
  /** Signed for an earning; positive for a deduction. */
  readonly amountMinor: number;
  readonly quantity: string | null;
  readonly rateMinor: number | null;
  readonly note: string | null;
}

export interface TimeInput {
  /** Decimals, as Time Off counts them. */
  readonly unpaidDays: string;
  readonly overtimeHours: string;
  /** Null: nobody said. Zero is an answer. */
  readonly workedHours: string | null;
  /** Time Off's own price for the overtime, when it knew the rate. */
  readonly overtimeAmountMinor: number | null;
}

/** An absence as Time Off's month close tells of it; `name` is null for a type it keeps to itself. */
export interface Absence {
  readonly leaveTypeKey: string;
  readonly name: string | null;
  readonly paid: 'paid' | 'unpaid' | 'statutory';
  readonly from: Day;
  readonly to: Day;
  /** Working days, a decimal. */
  readonly days: string;
}

/** The working days of a list of absences, as a decimal. */
export const daysAway = (leave: readonly Pick<Absence, 'days'>[]): string =>
  leave.reduce((total, a) => total.plus(a.days), new Decimal(0)).toString();

export const NO_TIME: TimeInput = {
  unpaidDays: '0',
  overtimeHours: '0',
  workedHours: null,
  overtimeAmountMinor: null,
};

export interface Subject {
  readonly personId: string;
  /** Null: employed since before anybody recorded. */
  readonly start: Day | null;
  readonly end: Day | null;
  /** The company's currency, for a row with no compensation to say. */
  readonly currency: string;
  readonly compensation: readonly Compensation[];
  readonly recurring: readonly Recurring[];
}

export type LineSource = 'salary' | 'time' | 'recurring' | 'adjustment' | 'retro';

export interface Line {
  readonly itemKey: string;
  readonly kind: ItemKind;
  /** Signed for an earning; positive for a deduction. */
  readonly amountMinor: number;
  readonly quantity: string | null;
  readonly unit: 'days' | 'hours' | null;
  readonly rateMinor: number | null;
  readonly source: LineSource;
  readonly note: string | null;
  /** The approved month a retroactive line corrects. */
  readonly forMonth: Month | null;
  readonly from: Day | null;
  readonly to: Day | null;
  /** The recurring item or adjustment it came from. */
  readonly refId: string | null;
}

export interface Statement {
  readonly personId: string;
  readonly month: Month;
  readonly currency: string;
  readonly payType: PayType;
  /** The salary in force at the month's end as a monthly amount; null when hourly or none. */
  readonly monthlyMinor: number | null;
  readonly employedFrom: Day;
  readonly employedTo: Day;
  readonly lines: readonly Line[];
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
}

const D = (value: Decimal.Value): Decimal => new Decimal(value);
const minor = (value: Decimal): number =>
  value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
const decimal = (text: string | null | undefined): Decimal => {
  try {
    const value = D(text ?? '0');
    return value.isFinite() ? value : D(0);
  } catch {
    return D(0);
  }
};

const line = (l: Partial<Line> & Pick<Line, 'itemKey' | 'amountMinor' | 'source'>): Line => ({
  kind: 'earning',
  quantity: null,
  unit: null,
  rateMinor: null,
  note: null,
  forMonth: null,
  from: null,
  to: null,
  refId: null,
  ...l,
});

/** The rows in force, oldest first; a later row on the same day wins. */
export function inForce<C extends Compensation>(compensation: readonly C[]): C[] {
  const kept = new Map<Day, C>();
  for (const c of compensation) if (c.supersededBy == null) kept.set(c.effectiveFrom, c);
  return [...kept.values()].sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
}

/** The compensation paying on a day; null before the first. */
export function onDay<C extends Compensation>(compensation: readonly C[], day: Day): C | null {
  let found: C | null = null;
  for (const c of inForce(compensation)) if (c.effectiveFrom <= day) found = c;
  return found;
}

/** A compensation as a monthly amount, exact; an hourly one has none. */
const monthly = (c: Compensation): Decimal | null =>
  c.unit === 'hour' ? null : c.unit === 'year' ? D(c.amountMinor).div(12) : D(c.amountMinor);

/** What an hour is priced at: the rate, or monthly × 12 ÷ 52 ÷ weekly hours. */
function hourly(c: Compensation): Decimal | null {
  if (c.unit === 'hour') return D(c.amountMinor);
  const hours = decimal(c.weeklyHours);
  const month = monthly(c);
  return month === null || hours.lte(0) ? null : month.mul(12).div(52).div(hours);
}

/** The days of the month somebody was employed; null when none. */
export function employed(
  subject: Pick<Subject, 'start' | 'end'>,
  month: Month,
): { readonly from: Day; readonly to: Day } | null {
  const from = subject.start === null ? firstDay(month) : later(subject.start, firstDay(month));
  const to = subject.end === null ? lastDay(month) : earlier(subject.end, lastDay(month));
  return from > to ? null : { from, to };
}

/** What a stretch of days is of the month, under the company's rule. */
function share(rule: ProrationRule, month: Month, from: Day, to: Day): Decimal {
  if (from === firstDay(month) && to === lastDay(month)) return D(1);
  if (rule === 'working_days') {
    const all = workingDays(firstDay(month), lastDay(month));
    return all === 0 ? D(0) : D(workingDays(from, to)).div(all);
  }
  if (rule === 'thirtieths') return D(Math.min(30, days(from, to))).div(30);
  return D(days(from, to)).div(daysIn(month));
}

/** What a day off costs: the monthly amount over the rule's days. */
function daily(rule: ProrationRule, month: Month, monthlyAmount: Decimal): Decimal {
  const over =
    rule === 'working_days'
      ? workingDays(firstDay(month), lastDay(month))
      : rule === 'thirtieths'
        ? 30
        : daysIn(month);
  return over === 0 ? D(0) : monthlyAmount.div(over);
}

/**
 * Base pay: the month cut where employment starts or ends and where the
 * salary changes, each piece at its own amount. One amount over a whole month
 * pays exactly that amount, whatever the rounding of its pieces.
 */
function basePay(subject: Subject, month: Month, rule: ProrationRule): Line[] {
  const span = employed(subject, month);
  if (span === null) return [];
  const cuts = inForce(subject.compensation)
    .map((c) => c.effectiveFrom)
    .filter((d) => d > span.from && d <= span.to);
  const starts = [span.from, ...cuts];
  const pieces = starts.flatMap((from, i) => {
    const to = i + 1 < starts.length ? addDays(starts[i + 1] as Day, -1) : span.to;
    const c = onDay(subject.compensation, from);
    const amount = c === null ? null : monthly(c);
    return amount === null ? [] : [{ from, to, amount }];
  });
  if (pieces.length === 0) return [];
  const whole =
    pieces[0]?.from === firstDay(month) &&
    pieces.at(-1)?.to === lastDay(month) &&
    pieces.length === starts.length;
  const shares = pieces.map((p) => share(rule, month, p.from, p.to));
  if (whole && pieces.length > 1) {
    const others = shares.slice(0, -1).reduce((sum, s) => sum.add(s), D(0));
    shares[shares.length - 1] = Decimal.max(0, D(1).sub(others));
  }
  const amounts = pieces.map((p, i) => minor(p.amount.mul(shares[i] as Decimal)));
  const first = pieces[0]?.amount as Decimal;
  if (whole && pieces.length > 1 && pieces.every((p) => p.amount.eq(first))) {
    const others = amounts.slice(0, -1).reduce((sum, a) => sum + a, 0);
    amounts[amounts.length - 1] = minor(first) - others;
  }
  const part = pieces.length > 1 || !whole;
  return pieces.map((p, i) =>
    line({
      itemKey: 'base_salary',
      amountMinor: amounts[i] as number,
      source: 'salary',
      rateMinor: minor(p.amount),
      ...(part
        ? { quantity: String(days(p.from, p.to)), unit: 'days' as const, from: p.from, to: p.to }
        : {}),
    }),
  );
}

/**
 * What a month owes from the facts alone: base pay or hours, unpaid leave and
 * overtime. A retroactive correction recomputes exactly this (PRD §5.7).
 */
export function derived(subject: Subject, month: Month, time: TimeInput, rules: Rules): Line[] {
  const span = employed(subject, month);
  if (span === null) return [];
  const last = onDay(subject.compensation, span.to);
  if (last === null) return [];
  const lines: Line[] = [];

  if (last.unit === 'hour') {
    if (time.workedHours !== null) {
      const hours = decimal(time.workedHours);
      lines.push(
        line({
          itemKey: 'hourly_wages',
          amountMinor: minor(hours.mul(last.amountMinor)),
          source: 'time',
          quantity: hours.toString(),
          unit: 'hours',
          rateMinor: last.amountMinor,
        }),
      );
    }
  } else {
    lines.push(...basePay(subject, month, rules.proration));
    const base = lines.reduce((sum, l) => sum + l.amountMinor, 0);
    const unpaid = decimal(time.unpaidDays);
    const month1 = monthly(last);
    if (unpaid.gt(0) && month1 !== null && base > 0) {
      const rate = daily(rules.proration, month, month1);
      lines.push(
        line({
          itemKey: 'unpaid_leave',
          amountMinor: -Math.min(base, minor(rate.mul(unpaid))),
          source: 'time',
          quantity: unpaid.toString(),
          unit: 'days',
          rateMinor: minor(rate),
        }),
      );
    }
  }

  const overtime = decimal(time.overtimeHours);
  if (time.overtimeAmountMinor !== null && time.overtimeAmountMinor !== 0) {
    lines.push(
      line({
        itemKey: 'overtime',
        amountMinor: time.overtimeAmountMinor,
        source: 'time',
        quantity: overtime.gt(0) ? overtime.toString() : null,
        unit: overtime.gt(0) ? 'hours' : null,
      }),
    );
  } else if (overtime.gt(0)) {
    const rate = hourly(last)?.mul(decimal(rules.overtimeMultiplier));
    if (rate !== undefined && rate.gt(0))
      lines.push(
        line({
          itemKey: 'overtime',
          amountMinor: minor(rate.mul(overtime)),
          source: 'time',
          quantity: overtime.toString(),
          unit: 'hours',
          rateMinor: minor(rate),
        }),
      );
  }
  return lines;
}

const sum = (lines: readonly Line[]): number =>
  lines.reduce((total, l) => total + l.amountMinor, 0);

/** What a frozen month derived from its facts: its adjustments and corrections left out. */
const derivedOf = (statement: Statement): number =>
  sum(statement.lines.filter((l) => l.source === 'salary' || l.source === 'time'));

/**
 * What the approved months were short or over by, against today's facts, less
 * what later months already settled: one line a month, naming it.
 */
function retro(input: ComputeInput, currency: string): Line[] {
  const lines: Line[] = [];
  for (let back = LOOKBACK_MONTHS; back >= 1; back -= 1) {
    const month = shift(input.month, -back);
    if (!input.closed.includes(month)) continue;
    const then = input.frozen.find((f) => f.month === month);
    if (then !== undefined && then.currency !== currency) continue;
    // A month with no row is owed only to somebody who started lately: an
    // employee of years, entered into Payroll today, is not owed a year of pay.
    if (
      then === undefined &&
      (input.subject.start === null ||
        input.subject.start < firstDay(shift(input.month, -LOOKBACK_MONTHS)))
    )
      continue;
    const now = sum(derived(input.subject, month, input.timeFor(month), input.rules));
    const settled = sum(
      input.frozen
        .filter((f) => f.month > month && f.month < input.month)
        .flatMap((f) => f.lines.filter((l) => l.source === 'retro' && l.forMonth === month)),
    );
    const owed = now - (then === undefined ? 0 : derivedOf(then)) - settled;
    if (owed !== 0)
      lines.push(
        line({ itemKey: 'retro_pay', amountMinor: owed, source: 'retro', forMonth: month }),
      );
  }
  return lines;
}

export interface ComputeInput {
  readonly subject: Subject;
  readonly month: Month;
  readonly time: TimeInput;
  readonly adjustments: readonly Adjustment[];
  readonly rules: Rules;
  /** The months before this one that are approved or paid. */
  readonly closed: readonly Month[];
  /** This employee's frozen rows in those months. */
  readonly frozen: readonly Statement[];
  /** The time inputs a past month holds today. */
  readonly timeFor: (month: Month) => TimeInput;
  /** Whether a pay item adds to gross or comes off after it. */
  readonly items: (itemKey: string) => ItemKind;
}

/** One employee's month; null when they were not employed in it and nothing is owed. */
export function compute(input: ComputeInput): Statement | null {
  const { subject, month } = input;
  const span = employed(subject, month);
  const last = span === null ? null : onDay(subject.compensation, span.to);
  const currency = last?.currency ?? subject.currency;
  const corrections = retro(input, currency);
  if (span === null && corrections.length === 0 && input.adjustments.length === 0) return null;

  const lines: Line[] = [
    ...(span === null ? [] : derived(subject, month, input.time, input.rules)),
    ...(span === null
      ? []
      : subject.recurring
          .filter((r) => r.from <= lastDay(month) && (r.to === null || r.to >= firstDay(month)))
          .map((r) =>
            line({
              itemKey: r.itemKey,
              kind: input.items(r.itemKey),
              amountMinor: r.amountMinor,
              source: 'recurring',
              note: r.note,
              refId: r.id,
            }),
          )),
    ...input.adjustments.map((a) =>
      line({
        itemKey: a.itemKey,
        kind: input.items(a.itemKey),
        amountMinor: a.amountMinor,
        source: 'adjustment',
        quantity: a.quantity,
        rateMinor: a.rateMinor,
        note: a.note,
        refId: a.id,
      }),
    ),
    ...corrections,
  ];
  const grossMinor = sum(lines.filter((l) => l.kind === 'earning'));
  const deductionsMinor = sum(lines.filter((l) => l.kind === 'deduction'));
  const month1 = last === null ? null : monthly(last);
  return {
    personId: subject.personId,
    month,
    currency,
    payType: last === null ? 'none' : last.unit === 'hour' ? 'hourly' : 'salaried',
    monthlyMinor: month1 === null ? null : minor(month1),
    employedFrom: span?.from ?? firstDay(month),
    employedTo: span?.to ?? firstDay(month),
    lines,
    grossMinor,
    deductionsMinor,
    totalMinor: grossMinor - deductionsMinor,
  };
}

/**
 * What a month pays less than a full one for days not worked (PRD §5, Loss of pay): the
 * days outside somebody's employment and their unpaid leave. Read from the
 * statement's own lines, so it says the same of a month frozen at approval as
 * of one computed today. Null for hourly pay, which has no full month.
 */
export interface LossOfPay {
  readonly rule: ProrationRule;
  /** What the rule divides a month by: its calendar days, its working days, or 30. */
  readonly basisDays: number;
  /** A full month: the salary in force at its end, as a monthly amount. */
  readonly fullMinor: number;
  /** The days of the month before the first day or after the last, by the rule, and the pay they did not earn. */
  readonly notEmployed: { readonly days: number; readonly amountMinor: number } | null;
  /** Unpaid leave: the days, what one costs, and what they cost together. */
  readonly unpaid: {
    readonly days: string;
    readonly dayRateMinor: number | null;
    readonly amountMinor: number;
  } | null;
  readonly totalMinor: number;
}

/** The days the rule counts in a stretch of the month. */
function counted(rule: ProrationRule, from: Day, to: Day): number {
  if (rule === 'working_days') return workingDays(from, to);
  return rule === 'thirtieths' ? Math.min(30, days(from, to)) : days(from, to);
}

// ponytail: read with the rule in force today; keep the rule on the frozen row if a company changes it and reads old months.
export function lossOfPay(statement: Statement, rule: ProrationRule): LossOfPay | null {
  if (statement.monthlyMinor === null) return null;
  const { month } = statement;
  const basisDays = rule === 'thirtieths' ? 30 : counted(rule, firstDay(month), lastDay(month));
  const salary = statement.lines.filter((l) => l.itemKey === 'base_salary');
  const leave = statement.lines.filter((l) => l.itemKey === 'unpaid_leave');
  const unpaidMinor = -sum(leave);
  const outside = Math.max(
    0,
    basisDays - counted(rule, statement.employedFrom, statement.employedTo),
  );
  // The missing days at the salary beside them: before the first day at the
  // first amount, after the last at the last. One amount all month is simply
  // the full month less what was paid.
  const rates = salary.map((l) => l.rateMinor ?? 0);
  const notEmployedMinor =
    outside === 0 || salary.length === 0
      ? 0
      : rates.every((r) => r === rates[0])
        ? Math.max(0, (rates[0] ?? 0) - sum(salary))
        : minor(
            D(rates[0] ?? 0)
              .mul(share(rule, month, firstDay(month), addDays(statement.employedFrom, -1)))
              .add(
                D(rates.at(-1) ?? 0).mul(
                  share(rule, month, addDays(statement.employedTo, 1), lastDay(month)),
                ),
              ),
          );
  return {
    rule,
    basisDays,
    fullMinor: statement.monthlyMinor,
    notEmployed: outside === 0 ? null : { days: outside, amountMinor: notEmployedMinor },
    unpaid:
      leave.length === 0
        ? null
        : {
            days: leave.reduce((total, l) => total.add(decimal(l.quantity)), D(0)).toString(),
            dayRateMinor: leave[0]?.rateMinor ?? null,
            amountMinor: unpaidMinor,
          },
    totalMinor: notEmployedMinor + unpaidMinor,
  };
}
