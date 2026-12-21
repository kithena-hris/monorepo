import { describe, expect, it } from 'vitest';

import {
  annualMinor,
  bandFor,
  history,
  inForce,
  payOn,
  pctBetween,
  position,
  raised,
  ratingOn,
  scoreText,
  targetCashMinor,
  tierOf,
  type Band,
  type BasePay,
  type Rating,
  type Recurring,
} from './pay.js';

const pay = (over: Partial<BasePay>): BasePay => ({
  id: 'a',
  amountMinor: 6_000_000,
  currency: 'EUR',
  basis: 'year',
  weeklyHours: '40',
  effectiveFrom: '2026-01-01',
  reason: 'hire',
  note: null,
  supersedes: null,
  cycleId: null,
  proposalId: null,
  source: 'compensation',
  by: 'u',
  at: '2026-01-01T00:00:00.000Z',
  ...over,
});

describe('base pay', () => {
  it('is a year whatever it is quoted per', () => {
    expect(annualMinor(pay({}))).toBe(6_000_000);
    expect(annualMinor(pay({ basis: 'month', amountMinor: 500_000 }))).toBe(6_000_000);
    // 25.00 an hour, 37.5 hours a week, 52 weeks.
    expect(annualMinor(pay({ basis: 'hour', amountMinor: 2500, weeklyHours: '37.5' }))).toBe(
      4_875_000,
    );
    // An hourly rate with no hours is not guessed at.
    expect(annualMinor(pay({ basis: 'hour', amountMinor: 2500, weeklyHours: null }))).toBeNull();
  });

  it('is the row in force on a day, a correction replacing the row it names', () => {
    const rows = [
      pay({ id: 'hire' }),
      pay({ id: 'raise', amountMinor: 6_600_000, effectiveFrom: '2026-07-01', reason: 'merit' }),
      pay({
        id: 'fixed',
        amountMinor: 6_500_000,
        effectiveFrom: '2026-07-01',
        reason: 'correction',
        supersedes: 'raise',
        at: '2026-08-01T00:00:00.000Z',
      }),
    ];
    expect(inForce(rows).map((r) => r.id)).toEqual(['hire', 'fixed']);
    expect(payOn(rows, '2026-06-30')?.id).toBe('hire');
    expect(payOn(rows, '2026-07-01')?.id).toBe('fixed');
    expect(payOn(rows, '2025-12-31')).toBeNull();
  });

  it('tells its history newest first, each step against the pay before it', () => {
    const steps = history([
      pay({ id: 'hire' }),
      pay({ id: 'raise', amountMinor: 6_600_000, effectiveFrom: '2026-07-01', reason: 'merit' }),
      pay({
        id: 'fixed',
        amountMinor: 6_300_000,
        effectiveFrom: '2026-07-01',
        reason: 'correction',
        supersedes: 'raise',
        at: '2026-08-01T00:00:00.000Z',
      }),
    ]);
    expect(steps.map((s) => [s.pay.id, s.superseded, s.pct])).toEqual([
      ['fixed', false, '5.00'],
      ['raise', true, '10.00'],
      ['hire', false, null],
    ]);
    expect(steps[0]?.deltaMinor).toBe(300_000);
  });

  it('raises by a percentage to a whole minor unit, and says a change as one', () => {
    expect(raised(6_000_000, '3.5')).toBe(6_210_000);
    expect(raised(333_333, '2.5')).toBe(341_666);
    expect(pctBetween(6_000_000, 6_210_000)).toBe('3.50');
    expect(pctBetween(6_000_000, 5_400_000)).toBe('-10.00');
    expect(pctBetween(0, 100)).toBeNull();
  });
});

const band = (over: Partial<Band>): Band => ({
  id: 'b',
  grade: 'L3',
  currency: 'EUR',
  location: null,
  minMinor: 5_000_000,
  midMinor: 6_000_000,
  maxMinor: 7_000_000,
  effectiveFrom: '2026-01-01',
  supersedes: null,
  source: 'compensation',
  by: 'u',
  at: '2026-01-01T00:00:00.000Z',
  ...over,
});

describe('bands', () => {
  const bands = [
    band({}),
    band({ id: 'berlin', location: 'Berlin', midMinor: 6_600_000, maxMinor: 7_800_000 }),
    band({ id: 'next', effectiveFrom: '2027-01-01', midMinor: 6_300_000 }),
    band({ id: 'usd', currency: 'USD' }),
  ];

  it('match a grade and a currency, a location’s own band before the one for everywhere', () => {
    const who = { grade: 'L3', currency: 'EUR', location: 'Lisbon' };
    expect(bandFor(bands, who, '2026-06-01')?.id).toBe('b');
    expect(bandFor(bands, { ...who, location: 'Berlin' }, '2026-06-01')?.id).toBe('berlin');
    expect(bandFor(bands, who, '2027-03-01')?.id).toBe('next');
    expect(bandFor(bands, { ...who, grade: 'L9' }, '2026-06-01')).toBeNull();
    expect(bandFor(bands, { ...who, grade: null }, '2026-06-01')).toBeNull();
  });

  it('place pay in the band: compa-ratio, how far up the range, and which part', () => {
    expect(position(6_000_000, band({}))).toEqual({ compa: '1.00', pct: '50', zone: 'middle' });
    expect(position(5_200_000, band({}))).toEqual({ compa: '0.87', pct: '10', zone: 'low' });
    expect(position(6_900_000, band({}))).toEqual({ compa: '1.15', pct: '95', zone: 'high' });
    expect(position(4_500_000, band({})).zone).toBe('below');
    expect(position(7_700_000, band({}))).toEqual({ compa: '1.28', pct: '135', zone: 'above' });
  });
});

const rating = (over: Partial<Rating>): Rating => ({
  id: 'r',
  scoreHundredths: 380,
  scaleMin: 1,
  scaleMax: 5,
  periodTo: '2026-06-30',
  cycleId: null,
  source: 'performance',
  supersedes: null,
  at: '2026-07-10T00:00:00.000Z',
  ...over,
});

describe('ratings', () => {
  it('are the latest final score on a day, a correction replacing its first', () => {
    const all = [
      rating({ id: 'old', periodTo: '2025-12-31', scoreHundredths: 300 }),
      rating({}),
      rating({ id: 'fixed', scoreHundredths: 420, supersedes: 'r' }),
    ];
    expect(ratingOn(all, '2026-12-01')?.id).toBe('fixed');
    expect(ratingOn(all, '2026-03-01')?.id).toBe('old');
    expect(ratingOn(all, '2025-01-01')).toBeNull();
    expect(scoreText(rating({}))).toBe('3.80');
  });

  it('fall in a third of the company scale, or wherever the company cuts it', () => {
    expect(tierOf(rating({ scoreHundredths: 200 }))).toBe('low');
    expect(tierOf(rating({ scoreHundredths: 300 }))).toBe('mid');
    expect(tierOf(rating({}))).toBe('high');
    expect(tierOf(rating({}), [50, 80])).toBe('mid');
    // A scale of one point has no thirds.
    expect(tierOf(rating({ scaleMin: 3, scaleMax: 3, scoreHundredths: 300 }))).toBe('mid');
  });
});

describe('target cash', () => {
  const recurring = (over: Partial<Recurring>): Recurring => ({
    id: 'c',
    typeKey: 'target_bonus',
    amountMinor: null,
    percent: '10',
    per: 'year',
    from: '2026-01-01',
    to: null,
    note: null,
    by: 'u',
    at: '2026-01-01T00:00:00.000Z',
    ...over,
  });

  it('adds the components running on the day to a year’s base', () => {
    const all = [
      recurring({}),
      recurring({
        id: 'car',
        typeKey: 'allowance',
        percent: null,
        amountMinor: 40_000,
        per: 'month',
      }),
      recurring({ id: 'ended', percent: '5', to: '2026-03-31' }),
    ];
    // 60,000 + 10% + 12 × 400.
    expect(targetCashMinor(6_000_000, all, '2026-06-01')).toBe(7_080_000);
    expect(targetCashMinor(6_000_000, all, '2026-02-01')).toBe(7_380_000);
    expect(targetCashMinor(null, all, '2026-06-01')).toBeNull();
  });
});
