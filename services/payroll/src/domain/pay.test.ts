import { describe, expect, it } from 'vitest';

import { daysIn, lastDay, previous, workingDays } from './calendar.js';
import {
  compute,
  daysAway,
  derived,
  lossOfPay,
  type Adjustment,
  type Compensation,
  type Rules,
  type Statement,
  type Subject,
  type TimeInput,
} from './pay.js';

const RULES: Rules = { proration: 'calendar_days', overtimeMultiplier: '1' };
const NO_TIME: TimeInput = {
  unpaidDays: '0',
  overtimeHours: '0',
  workedHours: null,
  overtimeAmountMinor: null,
};

const salary = (
  amountMinor: number,
  effectiveFrom = '2020-01-01',
  extra: Partial<Compensation> = {},
): Compensation => ({
  id: `c-${effectiveFrom}`,
  effectiveFrom,
  amountMinor,
  currency: 'EUR',
  unit: 'month',
  weeklyHours: '40',
  ...extra,
});

const subject = (extra: Partial<Subject> = {}): Subject => ({
  personId: 'p1',
  start: '2020-01-01',
  end: null,
  currency: 'EUR',
  compensation: [salary(300_000)],
  recurring: [],
  ...extra,
});

const run = (
  s: Subject,
  month: string,
  opts: {
    time?: Partial<TimeInput>;
    adjustments?: Adjustment[];
    rules?: Partial<Rules>;
    frozen?: Statement[];
    closed?: string[];
    timeFor?: (month: string) => TimeInput;
  } = {},
): Statement | null =>
  compute({
    subject: s,
    month,
    time: { ...NO_TIME, ...opts.time },
    adjustments: opts.adjustments ?? [],
    rules: { ...RULES, ...opts.rules },
    frozen: opts.frozen ?? [],
    closed: opts.closed ?? (opts.frozen ?? []).map((f) => f.month),
    timeFor: opts.timeFor ?? (() => NO_TIME),
    items: () => 'earning',
  });

const amounts = (s: Statement | null, itemKey: string): number[] =>
  (s?.lines ?? []).filter((l) => l.itemKey === itemKey).map((l) => l.amountMinor);

describe('the calendar a month is cut by', () => {
  it('knows a month’s days, its end and the month before', () => {
    expect(daysIn('2024-02')).toBe(29);
    expect(daysIn('2026-02')).toBe(28);
    expect(lastDay('2026-12')).toBe('2026-12-31');
    expect(previous('2026-01')).toBe('2025-12');
  });

  it('counts Monday to Friday', () => {
    // December 2026 starts on a Tuesday: 23 working days.
    expect(workingDays('2026-12-01', '2026-12-31')).toBe(23);
    expect(workingDays('2026-12-05', '2026-12-06')).toBe(0);
  });
});

describe('base pay', () => {
  it('pays a whole month in full, and a yearly amount as a twelfth', () => {
    expect(run(subject(), '2026-12')?.totalMinor).toBe(300_000);
    expect(
      run(subject({ compensation: [salary(4_800_000, '2020-01-01', { unit: 'year' })] }), '2026-12')
        ?.totalMinor,
    ).toBe(400_000);
  });

  it('pays nobody before they start or after they leave', () => {
    expect(run(subject({ start: '2027-01-01' }), '2026-12')).toBeNull();
    expect(run(subject({ end: '2026-11-30' }), '2026-12')).toBeNull();
  });

  it('pays a joiner the days they were there, by the calendar', () => {
    // 16 to 31 December: 16 of 31 days of 3,000.00.
    const s = run(subject({ start: '2026-12-16' }), '2026-12');
    expect(s?.totalMinor).toBe(154_839);
    expect(s?.lines[0]).toMatchObject({ itemKey: 'base_salary', quantity: '16', unit: 'days' });
  });

  it('pays a joiner by working days when the company counts those', () => {
    // 16 to 31 December 2026 is 12 of 23 working days.
    expect(
      run(subject({ start: '2026-12-16' }), '2026-12', { rules: { proration: 'working_days' } })
        ?.totalMinor,
    ).toBe(156_522);
  });

  it('pays a joiner by thirtieths when the company counts those', () => {
    expect(
      run(subject({ start: '2026-12-16' }), '2026-12', { rules: { proration: 'thirtieths' } })
        ?.totalMinor,
    ).toBe(160_000);
  });

  it('pays a leaver up to the last day', () => {
    expect(run(subject({ end: '2026-12-10' }), '2026-12')?.totalMinor).toBe(96_774);
  });

  it('cuts the month where the salary changes, each piece at its own amount', () => {
    const s = run(
      subject({ compensation: [salary(300_000), salary(360_000, '2026-12-16')] }),
      '2026-12',
    );
    // 15 days at 3,000.00 and 16 at 3,600.00.
    expect(amounts(s, 'base_salary')).toEqual([145_161, 185_806]);
  });

  it('makes the pieces of a whole month add up to one month under every rule', () => {
    for (const proration of ['calendar_days', 'working_days', 'thirtieths'] as const) {
      const s = run(
        subject({ compensation: [salary(300_000), salary(300_000, '2026-12-16')] }),
        '2026-12',
        { rules: { proration } },
      );
      expect(s?.totalMinor, proration).toBe(300_000);
    }
  });

  it('reads a corrected amount, never the row it replaced', () => {
    const wrong = salary(900_000, '2026-01-01', { id: 'wrong', supersededBy: 'right' });
    const right = salary(310_000, '2026-01-01', { id: 'right' });
    expect(
      run(subject({ compensation: [salary(300_000), wrong, right] }), '2026-12')?.totalMinor,
    ).toBe(310_000);
  });

  it('has a row and no pay for somebody with no salary yet', () => {
    const s = run(subject({ compensation: [] }), '2026-12');
    expect(s).toMatchObject({ totalMinor: 0, lines: [], payType: 'none', currency: 'EUR' });
  });
});

describe('hours, unpaid days and overtime', () => {
  const hourly = subject({
    compensation: [salary(2_500, '2020-01-01', { unit: 'hour', weeklyHours: '20' })],
  });

  it('pays an hourly employee their hours, and nothing with no hours given', () => {
    const paid = run(hourly, '2026-12', { time: { workedHours: '86.5' } });
    expect(paid?.totalMinor).toBe(216_250);
    expect(paid?.lines[0]).toMatchObject({
      itemKey: 'hourly_wages',
      quantity: '86.5',
      unit: 'hours',
      rateMinor: 2_500,
    });
    expect(run(hourly, '2026-12')).toMatchObject({ totalMinor: 0, payType: 'hourly', lines: [] });
  });

  it('takes unpaid days off at the daily rate, as a negative earning', () => {
    const s = run(subject(), '2026-12', { time: { unpaidDays: '2.5' } });
    // 3,000.00 / 31 × 2.5
    expect(amounts(s, 'unpaid_leave')).toEqual([-24_194]);
    expect(s?.grossMinor).toBe(275_806);
  });

  it('never takes more unpaid leave than the month’s base pay', () => {
    const s = run(subject({ start: '2026-12-30' }), '2026-12', { time: { unpaidDays: '20' } });
    expect(s?.grossMinor).toBe(0);
  });

  it('prices overtime from the salary: monthly × 12 ÷ 52 ÷ weekly hours', () => {
    const s = run(subject(), '2026-12', {
      time: { overtimeHours: '10' },
      rules: { overtimeMultiplier: '1.5' },
    });
    // 3,000.00 × 12 / 52 / 40 = 17.3077 an hour, × 1.5 = 25.96
    expect(s?.lines.find((l) => l.itemKey === 'overtime')).toMatchObject({
      amountMinor: 25_962,
      quantity: '10',
      rateMinor: 2_596,
    });
  });

  it('takes Time Off’s own price for overtime when it sent one', () => {
    const s = run(subject(), '2026-12', {
      time: { overtimeHours: '10', overtimeAmountMinor: 20_000 },
    });
    expect(amounts(s, 'overtime')).toEqual([20_000]);
  });
});

describe('days away', () => {
  it('adds the absences of a month as decimals, never as floats', () => {
    expect(daysAway([])).toBe('0');
    expect(daysAway([{ days: '2.000' }, { days: '0.500' }, { days: '0.100' }])).toBe('2.6');
  });
});

describe('recurring items and adjustments', () => {
  it('pays a recurring item in every month its dates touch', () => {
    const s = subject({
      recurring: [
        {
          id: 'r1',
          itemKey: 'travel',
          amountMinor: 5_000,
          from: '2026-12-15',
          to: '2027-01-31',
          note: null,
        },
      ],
    });
    expect(amounts(run(s, '2026-11'), 'travel')).toEqual([]);
    expect(amounts(run(s, '2026-12'), 'travel')).toEqual([5_000]);
    expect(amounts(run(s, '2027-02'), 'travel')).toEqual([]);
  });

  it('adds earnings to gross and takes deductions off after it', () => {
    const s = compute({
      subject: subject(),
      month: '2026-12',
      time: NO_TIME,
      adjustments: [
        {
          id: 'a1',
          itemKey: 'bonus',
          amountMinor: 50_000,
          quantity: null,
          rateMinor: null,
          note: 'Q4',
        },
        {
          id: 'a2',
          itemKey: 'bonus',
          amountMinor: -10_000,
          quantity: null,
          rateMinor: null,
          note: null,
        },
        {
          id: 'a3',
          itemKey: 'loan',
          amountMinor: 20_000,
          quantity: null,
          rateMinor: null,
          note: null,
        },
      ],
      rules: RULES,
      frozen: [],
      closed: [],
      timeFor: () => NO_TIME,
      items: (key) => (key === 'loan' ? 'deduction' : 'earning'),
    });
    expect(s).toMatchObject({ grossMinor: 340_000, deductionsMinor: 20_000, totalMinor: 320_000 });
  });
});

describe('retroactive pay', () => {
  const before = subject();
  const november = run(before, '2026-11') as Statement;
  const raised = subject({ compensation: [salary(300_000), salary(330_000, '2026-11-01')] });

  it('pays what an approved month was short by, in the open one, naming the month', () => {
    const december = run(raised, '2026-12', { frozen: [november] });
    expect(december?.lines.find((l) => l.itemKey === 'retro_pay')).toMatchObject({
      amountMinor: 30_000,
      forMonth: '2026-11',
    });
    expect(december?.totalMinor).toBe(360_000);
  });

  it('settles a month once: the month after sees nothing left to pay', () => {
    const december = run(raised, '2026-12', { frozen: [november] }) as Statement;
    const january = run(raised, '2027-01', { frozen: [november, december] });
    expect(amounts(january, 'retro_pay')).toEqual([]);
  });

  it('takes back an overpayment too', () => {
    const cut = subject({ compensation: [salary(300_000), salary(280_000, '2026-11-01')] });
    expect(amounts(run(cut, '2026-12', { frozen: [november] }), 'retro_pay')).toEqual([-20_000]);
  });

  it('corrects unpaid days that arrive after the month was approved', () => {
    const december = run(before, '2026-12', {
      frozen: [november],
      timeFor: (m) => (m === '2026-11' ? { ...NO_TIME, unpaidDays: '3' } : NO_TIME),
    });
    // 3,000.00 / 30 × 3
    expect(amounts(december, 'retro_pay')).toEqual([-30_000]);
  });

  it('pays an approved month somebody turned out to have worked in', () => {
    // Entered in December, started 16 November: half of November is owed.
    const late = subject({ start: '2026-11-16' });
    expect(amounts(run(late, '2026-12', { closed: ['2026-11'] }), 'retro_pay')).toEqual([150_000]);
  });

  it('owes no back pay to somebody of years who was only now entered', () => {
    expect(amounts(run(subject(), '2026-12', { closed: ['2026-11'] }), 'retro_pay')).toEqual([]);
  });

  it('looks back twelve months and no further', () => {
    const old = run(before, '2025-11') as Statement;
    const raisedThen = subject({ compensation: [salary(300_000), salary(330_000, '2025-11-01')] });
    expect(amounts(run(raisedThen, '2026-12', { frozen: [old] }), 'retro_pay')).toEqual([]);
  });

  it('leaves adjustments out of what it recomputes', () => {
    const withBonus: Statement = {
      ...november,
      lines: [
        ...november.lines,
        {
          itemKey: 'bonus',
          kind: 'earning',
          amountMinor: 99_000,
          quantity: null,
          unit: null,
          rateMinor: null,
          source: 'adjustment',
          note: null,
          forMonth: null,
          from: null,
          to: null,
          refId: 'a1',
        },
      ],
    };
    expect(amounts(run(before, '2026-12', { frozen: [withBonus] }), 'retro_pay')).toEqual([]);
  });
});

describe('what a month derives from the facts alone', () => {
  it('is base pay, hours, unpaid leave and overtime', () => {
    const lines = derived(subject(), '2026-12', { ...NO_TIME, unpaidDays: '1' }, RULES);
    expect(lines.map((l) => l.itemKey)).toEqual(['base_salary', 'unpaid_leave']);
  });
});

describe('loss of pay', () => {
  const loss = (s: Statement | null, rule: Rules['proration'] = 'calendar_days') =>
    s === null ? null : lossOfPay(s, rule);

  it('is nothing in a full month, and says what a full month is', () => {
    expect(loss(run(subject(), '2026-12'))).toEqual({
      rule: 'calendar_days',
      basisDays: 31,
      fullMinor: 300_000,
      notEmployed: null,
      unpaid: null,
      totalMinor: 0,
    });
  });

  it('counts unpaid leave: the days, what one costs and what they cost together', () => {
    const s = run(subject(), '2026-12', { time: { unpaidDays: '2.5' } });
    // 3,000.00 / 31 = 96.77 a day
    expect(loss(s)).toMatchObject({
      unpaid: { days: '2.5', dayRateMinor: 9_677, amountMinor: 24_194 },
      notEmployed: null,
      totalMinor: 24_194,
    });
  });

  it('counts the days before somebody started and after they left', () => {
    // 15 to 31 December: 17 of 31 days paid, 14 not.
    const joined = run(subject({ start: '2026-12-15' }), '2026-12');
    expect(joined?.grossMinor).toBe(164_516);
    expect(loss(joined)).toMatchObject({
      notEmployed: { days: 14, amountMinor: 135_484 },
      totalMinor: 135_484,
    });
    // December 2026 has 23 working days; 1 to 11 December is 9 of them.
    const left = run(subject({ end: '2026-12-11' }), '2026-12', {
      rules: { proration: 'working_days' },
    });
    expect(loss(left, 'working_days')).toMatchObject({
      basisDays: 23,
      notEmployed: { days: 14 },
    });
    const both = run(subject({ start: '2026-12-15' }), '2026-12', { time: { unpaidDays: '1' } });
    expect(loss(both)?.totalMinor).toBe(135_484 + 9_677);
  });

  it('is not a salary changing inside the month, and has no meaning for hourly pay', () => {
    const raised = subject({ compensation: [salary(300_000), salary(360_000, '2026-12-16')] });
    expect(loss(run(raised, '2026-12'))).toMatchObject({ notEmployed: null, totalMinor: 0 });
    const hourly = subject({ compensation: [salary(2_500, '2020-01-01', { unit: 'hour' })] });
    expect(loss(run(hourly, '2026-12', { time: { workedHours: '10' } }))).toBeNull();
  });
});
