import { Decimal } from 'decimal.js';

import type { Day } from './calendar.js';

/**
 * What somebody is paid and where that sits (PRD §4, §5): dated base pay, the
 * components beside it, the band for their grade and the score Performance
 * finalised. Pure, `decimal.js`, minor units in and out; every comparison is
 * of a year's pay in the person's own currency.
 */

export const BASES = ['year', 'month', 'hour'] as const;
export type Basis = (typeof BASES)[number];

export const REASONS = ['hire', 'merit', 'promotion', 'market', 'correction', 'other'] as const;
export type Reason = (typeof REASONS)[number];

export interface BasePay {
  readonly id: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly basis: Basis;
  /** Hours a week, as a decimal; what makes an hourly rate a year. */
  readonly weeklyHours: string | null;
  readonly effectiveFrom: Day;
  readonly reason: Reason;
  readonly note: string | null;
  /** The row this one corrects: it is no longer in force. */
  readonly supersedes: string | null;
  /** The cycle and the proposal it was decided in; null for a change made directly. */
  readonly cycleId: string | null;
  readonly proposalId: string | null;
  /** `people`: sent by People's event. `compensation`: entered, imported or applied here. */
  readonly source: 'people' | 'compensation';
  readonly by: string;
  readonly at: string;
}

const round = (value: Decimal): number =>
  value.toDecimalPlaces(0, Decimal.ROUND_HALF_EVEN).toNumber();

/** The rows nothing supersedes, oldest first; of two from one day, the later write. */
export function inForce(rows: readonly BasePay[]): BasePay[] {
  const replaced = new Set(rows.map((r) => r.supersedes));
  return rows
    .filter((r) => !replaced.has(r.id))
    .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom) || a.at.localeCompare(b.at));
}

export const payOn = (rows: readonly BasePay[], day: Day): BasePay | null =>
  inForce(rows).findLast((r) => r.effectiveFrom <= day) ?? null;

/** A year of it; null for an hourly rate nobody gave hours for. */
export function annualMinor(
  pay: Pick<BasePay, 'amountMinor' | 'basis' | 'weeklyHours'>,
): number | null {
  if (pay.basis === 'year') return pay.amountMinor;
  if (pay.basis === 'month') return pay.amountMinor * 12;
  if (pay.weeklyHours === null) return null;
  return round(new Decimal(pay.amountMinor).times(pay.weeklyHours).times(52));
}

/** An amount `pct` percent higher, to a whole minor unit. */
export const raised = (amountMinor: number, pct: string): number =>
  round(new Decimal(amountMinor).times(new Decimal(pct).div(100).plus(1)));

/** The change from one amount to another in percent, two places; null from nothing. */
export const pctBetween = (beforeMinor: number, afterMinor: number): string | null =>
  beforeMinor === 0
    ? null
    : new Decimal(afterMinor).minus(beforeMinor).div(beforeMinor).times(100).toFixed(2);

export interface Step {
  readonly pay: BasePay;
  /** Corrected since: kept so the history says what was once recorded. */
  readonly superseded: boolean;
  /** Against the pay in force before its day, a year of each; null for the first, or across currencies. */
  readonly deltaMinor: number | null;
  readonly pct: string | null;
}

/** Every row ever recorded, newest first. */
export function history(rows: readonly BasePay[]): Step[] {
  const standing = inForce(rows);
  return [...rows]
    .sort((a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.at.localeCompare(a.at))
    .map((pay) => {
      const before = standing.findLast((r) => r.effectiveFrom < pay.effectiveFrom) ?? null;
      const now = annualMinor(pay);
      const was = before === null ? null : annualMinor(before);
      const comparable =
        before !== null && now !== null && was !== null && before.currency === pay.currency;
      return {
        pay,
        superseded: !standing.includes(pay),
        deltaMinor: comparable ? now - was : null,
        pct: comparable ? pctBetween(was, now) : null,
      };
    });
}

// ───────────────────────────────────────────────────────────────── bands

export interface Band {
  readonly id: string;
  readonly grade: string;
  readonly currency: string;
  /** A location's own band; null is the band everywhere else. */
  readonly location: string | null;
  /** A year, minor units. */
  readonly minMinor: number;
  readonly midMinor: number;
  readonly maxMinor: number;
  readonly effectiveFrom: Day;
  readonly supersedes: string | null;
  readonly source: 'people' | 'compensation';
  readonly by: string;
  readonly at: string;
}

/** Each grade, currency and location's band on a day. */
export function bandsOn(bands: readonly Band[], day: Day): Band[] {
  const replaced = new Set(bands.map((b) => b.supersedes));
  const latest = new Map<string, Band>();
  for (const b of [...bands].sort(
    (x, y) => x.effectiveFrom.localeCompare(y.effectiveFrom) || x.at.localeCompare(y.at),
  )) {
    if (replaced.has(b.id) || b.effectiveFrom > day) continue;
    latest.set(`${b.grade}\n${b.currency}\n${b.location ?? ''}`, b);
  }
  return [...latest.values()];
}

/** A location's own band, else the one for everywhere (PRD §10.6). */
export function bandFor(
  bands: readonly Band[],
  who: {
    readonly grade: string | null;
    readonly currency: string;
    readonly location: string | null;
  },
  day: Day,
): Band | null {
  if (who.grade === null) return null;
  const mine = bandsOn(bands, day).filter(
    (b) => b.grade === who.grade && b.currency === who.currency,
  );
  return (
    mine.find((b) => b.location !== null && b.location === who.location) ??
    mine.find((b) => b.location === null) ??
    null
  );
}

export const ZONES = ['below', 'low', 'middle', 'high', 'above'] as const;
export type Zone = (typeof ZONES)[number];

export interface Position {
  /** A year's pay over the midpoint, two places. */
  readonly compa: string;
  /** How far up the range, in whole percent: under 0 is below the band, over 100 above it. */
  readonly pct: string;
  readonly zone: Zone;
}

export function position(
  yearMinor: number,
  band: Pick<Band, 'minMinor' | 'midMinor' | 'maxMinor'>,
): Position {
  const width = band.maxMinor - band.minMinor;
  const up =
    width <= 0 ? new Decimal(50) : new Decimal(yearMinor - band.minMinor).div(width).times(100);
  const zone: Zone =
    yearMinor < band.minMinor
      ? 'below'
      : yearMinor > band.maxMinor
        ? 'above'
        : up.lt(100 / 3)
          ? 'low'
          : up.lt(200 / 3)
            ? 'middle'
            : 'high';
  return {
    compa: band.midMinor === 0 ? '0.00' : new Decimal(yearMinor).div(band.midMinor).toFixed(2),
    pct: up.toFixed(0),
    zone,
  };
}

// ─────────────────────────────────────────────────────────────── ratings

export interface Rating {
  readonly id: string;
  /** Hundredths on the company scale: 380 is 3.80. */
  readonly scoreHundredths: number;
  readonly scaleMin: number;
  readonly scaleMax: number;
  /** The end of the period it was for: the day it counts from. */
  readonly periodTo: Day;
  /** Performance's cycle; null for one entered here. */
  readonly cycleId: string | null;
  readonly source: 'performance' | 'compensation';
  readonly supersedes: string | null;
  readonly at: string;
}

export const ratingsInForce = (ratings: readonly Rating[]): Rating[] => {
  const replaced = new Set(ratings.map((r) => r.supersedes));
  return ratings
    .filter((r) => !replaced.has(r.id))
    .sort((a, b) => a.periodTo.localeCompare(b.periodTo) || a.at.localeCompare(b.at));
};

export const ratingOn = (ratings: readonly Rating[], day: Day): Rating | null =>
  ratingsInForce(ratings).findLast((r) => r.periodTo <= day) ?? null;

export const scoreText = (rating: Pick<Rating, 'scoreHundredths'>): string =>
  new Decimal(rating.scoreHundredths).div(100).toFixed(2);

export const TIERS = ['low', 'mid', 'high'] as const;
export type Tier = (typeof TIERS)[number];

/** Where the scale is cut, in percent of its width: thirds unless the company moves them. */
export type Cuts = readonly [number, number];
export const THIRDS: Cuts = [33.34, 66.67];

export function tierOf(rating: Rating, cuts: Cuts = THIRDS): Tier {
  const width = rating.scaleMax - rating.scaleMin;
  if (width <= 0) return 'mid';
  const at = new Decimal(rating.scoreHundredths)
    .div(100)
    .minus(rating.scaleMin)
    .div(width)
    .times(100);
  return at.lt(cuts[0]) ? 'low' : at.lt(cuts[1]) ? 'mid' : 'high';
}

// ──────────────────────────────────────────────────────────── components

export const COMPONENT_CATEGORIES = [
  'bonus',
  'commission',
  'allowance',
  'equity',
  'benefit',
  'other',
] as const;
export type ComponentCategory = (typeof COMPONENT_CATEGORIES)[number];

/** A kind of pay beside the base, from the company's catalogue. */
export interface ComponentType {
  readonly key: string;
  readonly name: string;
  readonly frequency: 'recurring' | 'one_time';
  readonly category: ComponentCategory;
  /** A recurring one is an amount, or a percentage of base pay. */
  readonly unit: 'amount' | 'percent';
  readonly active: boolean;
}

/** What a company starts with, so the first component has something to pick. */
export const STARTER_COMPONENTS: readonly ComponentType[] = [
  {
    key: 'target_bonus',
    name: 'Target bonus',
    frequency: 'recurring',
    category: 'bonus',
    unit: 'percent',
    active: true,
  },
  {
    key: 'allowance',
    name: 'Allowance',
    frequency: 'recurring',
    category: 'allowance',
    unit: 'amount',
    active: true,
  },
  {
    key: 'spot_bonus',
    name: 'Spot bonus',
    frequency: 'one_time',
    category: 'bonus',
    unit: 'amount',
    active: true,
  },
  {
    key: 'signing_bonus',
    name: 'Signing bonus',
    frequency: 'one_time',
    category: 'bonus',
    unit: 'amount',
    active: true,
  },
];

/** A component somebody has between two days, in their pay's currency. */
export interface Recurring {
  readonly id: string;
  readonly typeKey: string;
  readonly amountMinor: number | null;
  /** Of base pay, as a decimal; set instead of an amount. */
  readonly percent: string | null;
  readonly per: 'year' | 'month';
  readonly from: Day;
  /** The last day it runs; null while it has no end. */
  readonly to: Day | null;
  readonly note: string | null;
  readonly by: string;
  readonly at: string;
}

/** One payment on one day. */
export interface Award {
  readonly id: string;
  readonly typeKey: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly on: Day;
  readonly note: string | null;
  readonly cycleId: string | null;
  readonly by: string;
  readonly at: string;
}

export const running = (r: Pick<Recurring, 'from' | 'to'>, day: Day): boolean =>
  r.from <= day && (r.to === null || r.to >= day);

/** A year of a recurring component; null for a percentage of pay nobody knows. */
export function recurringYearMinor(r: Recurring, baseYearMinor: number | null): number | null {
  if (r.percent !== null)
    return baseYearMinor === null
      ? null
      : round(new Decimal(baseYearMinor).times(r.percent).div(100));
  return (r.amountMinor ?? 0) * (r.per === 'month' ? 12 : 1);
}

/** A year's base and every component running on the day; null with no base to add to. */
export function targetCashMinor(
  baseYearMinor: number | null,
  recurring: readonly Recurring[],
  day: Day,
): number | null {
  if (baseYearMinor === null) return null;
  return recurring
    .filter((r) => running(r, day))
    .reduce((sum, r) => sum + (recurringYearMinor(r, baseYearMinor) ?? 0), baseYearMinor);
}
