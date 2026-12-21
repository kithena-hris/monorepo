import { describe, expect, it } from 'vitest';

import type { Band, BasePay, Rating } from './pay.js';
import {
  groupRows,
  inView,
  matches,
  optionsOf,
  pageOf,
  rowOf,
  sortRows,
  totalsOf,
  type Facts,
  type Person,
} from './table.js';

const person = (over: Partial<Person> = {}): Person => ({
  personId: 'ada',
  name: 'Ada Lovelace',
  department: 'Engineering',
  location: 'Lisbon',
  entity: null,
  managerId: 'bob',
  manager: 'Bob Okafor',
  start: '2024-03-01',
  end: null,
  grade: 'L3',
  excluded: false,
  ...over,
});

const pay = (over: Partial<BasePay> = {}): BasePay => ({
  id: 'hire',
  amountMinor: 6_000_000,
  currency: 'EUR',
  basis: 'year',
  weeklyHours: '40',
  effectiveFrom: '2024-03-01',
  reason: 'hire',
  note: null,
  supersedes: null,
  cycleId: null,
  proposalId: null,
  source: 'compensation',
  by: 'u',
  at: '2024-03-01T00:00:00.000Z',
  ...over,
});

const band: Band = {
  id: 'b',
  grade: 'L3',
  currency: 'EUR',
  location: null,
  minMinor: 5_000_000,
  midMinor: 6_000_000,
  maxMinor: 7_000_000,
  effectiveFrom: '2024-01-01',
  supersedes: null,
  source: 'compensation',
  by: 'u',
  at: '2024-01-01T00:00:00.000Z',
};

const rating: Rating = {
  id: 'r',
  scoreHundredths: 420,
  scaleMin: 1,
  scaleMax: 5,
  periodTo: '2026-06-30',
  cycleId: null,
  source: 'performance',
  supersedes: null,
  at: '2026-07-01T00:00:00.000Z',
};

const facts = (over: Partial<Facts> = {}): Facts => ({
  pay: [pay()],
  recurring: [],
  ratings: [rating],
  bands: [band],
  cuts: [33.34, 66.67],
  ...over,
});

const TODAY = '2026-12-01';

describe('a person’s row', () => {
  it('says what they are paid, where that sits, their score and the last change', () => {
    const row = rowOf(
      person(),
      facts({
        pay: [
          pay(),
          pay({
            id: 'merit',
            amountMinor: 6_600_000,
            effectiveFrom: '2026-01-01',
            reason: 'merit',
          }),
          pay({ id: 'next', amountMinor: 6_900_000, effectiveFrom: '2027-01-01', reason: 'merit' }),
        ],
      }),
      TODAY,
    );
    expect(row).toMatchObject({
      currency: 'EUR',
      amountMinor: 6_600_000,
      yearMinor: 6_600_000,
      since: '2026-01-01',
      compa: '1.10',
      rangePct: '80',
      zone: 'high',
      rating: { score: '4.20', tier: 'high', periodTo: '2026-06-30' },
      targetMinor: 6_600_000,
      lastChange: { on: '2026-01-01', pct: '10.00', reason: 'merit' },
      upcoming: { on: '2027-01-01', amountMinor: 6_900_000, pct: '4.55' },
      checks: [],
    });
  });

  it('flags what is missing or out of its band', () => {
    expect(rowOf(person(), facts({ pay: [] }), TODAY).checks).toEqual(['no_pay']);
    expect(rowOf(person({ grade: null }), facts(), TODAY).checks).toEqual(['no_grade']);
    expect(rowOf(person({ grade: 'L9' }), facts(), TODAY).checks).toEqual(['no_band']);
    expect(
      rowOf(person(), facts({ pay: [pay({ amountMinor: 4_000_000 })] }), TODAY).checks,
    ).toEqual(['below_band']);
    expect(
      rowOf(person(), facts({ pay: [pay({ amountMinor: 7_500_000 })] }), TODAY).checks,
    ).toEqual(['above_band']);
    expect(
      rowOf(
        person(),
        facts({ pay: [pay({ basis: 'hour', amountMinor: 3000, weeklyHours: null })] }),
        TODAY,
      ).checks,
    ).toEqual(['no_hours']);
  });
});

describe('the people table', () => {
  const rows = [
    rowOf(person(), facts(), TODAY),
    rowOf(
      person({
        personId: 'cy',
        name: 'Cy Park',
        department: 'Sales',
        grade: null,
        managerId: null,
        manager: null,
      }),
      facts({
        pay: [
          pay({
            amountMinor: 900_000,
            basis: 'month',
            currency: 'USD',
            effectiveFrom: '2026-05-01',
          }),
        ],
        ratings: [],
      }),
      TODAY,
    ),
    rowOf(
      person({ personId: 'dee', name: 'Dee Ito', department: 'Sales' }),
      facts({ pay: [] }),
      TODAY,
    ),
  ];

  it('is narrowed by a view, a search and conditions', () => {
    expect(rows.filter((r) => inView(r, 'no_pay')).map((r) => r.personId)).toEqual(['dee']);
    expect(rows.filter((r) => inView(r, 'changed', TODAY)).map((r) => r.personId)).toEqual(['cy']);
    expect(rows.filter((r) => matches(r, [], 'all', 'ito')).map((r) => r.personId)).toEqual([
      'dee',
    ]);
    const sales = [{ field: 'department' as const, op: 'any' as const, values: ['Sales'] }];
    expect(rows.filter((r) => matches(r, sales, 'all')).length).toBe(2);
    const ungraded = [{ field: 'check' as const, op: 'any' as const, values: ['no_grade'] }];
    expect(rows.filter((r) => matches(r, ungraded, 'all')).map((r) => r.personId)).toEqual(['cy']);
  });

  it('totals a year of pay per currency and never adds two currencies', () => {
    expect(totalsOf(rows)).toEqual([
      { currency: 'EUR', people: 1, yearMinor: 6_000_000, targetMinor: 6_000_000, compa: '1.00' },
      { currency: 'USD', people: 1, yearMinor: 10_800_000, targetMinor: 10_800_000, compa: null },
    ]);
  });

  it('groups, sorts and pages', () => {
    const groups = groupRows(rows, 'department');
    expect(groups.map((g) => [g.key, g.rows.length])).toEqual([
      ['Engineering', 1],
      ['Sales', 2],
    ]);
    expect(sortRows(rows, 'base', 'desc').map((r) => r.personId)).toEqual(['cy', 'ada', 'dee']);
    expect(sortRows(rows, 'name', 'asc').map((r) => r.personId)).toEqual(['ada', 'cy', 'dee']);
    const page = pageOf(groups, 1, 1);
    expect(page.groups.map((g) => [g.rows.length, g.count])).toEqual([
      [0, 1],
      [1, 2],
    ]);
    expect(page.next).toBe('2');
    expect(optionsOf(rows).grade).toEqual([
      { value: 'L3', label: 'L3', count: 2 },
      { value: '', label: null, count: 1 },
    ]);
  });
});
