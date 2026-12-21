import { wordsIn } from '@kithena/domain-kit';
import { describe, expect, it } from 'vitest';

import { masked, tidy, validAccount } from './bank.js';
import { ATTENTION, change, checksOf } from './checks.js';
import { aboutTable, linesTable, major, paymentsTable, summaryTable } from './export.js';
import { catalogue, categoryOf, validAmount, type PayItem } from './items.js';
import { NO_TIME, compute, type Statement, type Subject } from './pay.js';
import { acts, canonical, move, payDay, type Actor, type Period } from './period.js';
import {
  groupRows,
  pageOf,
  inView,
  matches,
  optionsOf,
  rowOf,
  sortRows,
  totalsOf,
  type Person,
  type Row,
} from './table.js';

const ITEMS: readonly PayItem[] = catalogue([
  { key: 'bonus', name: 'Bonus', kind: 'earning', category: 'bonus', code: '2100', active: true },
  { key: 'loan', name: 'Loan', kind: 'deduction', category: 'other', code: null, active: true },
]);
const kindOf = (key: string) => ITEMS.find((i) => i.key === key)?.kind ?? 'earning';

const subject = (personId: string, amountMinor: number, extra: Partial<Subject> = {}): Subject => ({
  personId,
  start: '2020-01-01',
  end: null,
  currency: 'EUR',
  compensation:
    amountMinor === 0
      ? []
      : [
          {
            id: `c-${personId}`,
            effectiveFrom: '2020-01-01',
            amountMinor,
            currency: 'EUR',
            unit: 'month',
            weeklyHours: '40',
          },
        ],
  recurring: [],
  ...extra,
});

const statement = (s: Subject, month: string, bonus = 0): Statement =>
  compute({
    subject: s,
    month,
    time: NO_TIME,
    adjustments:
      bonus === 0
        ? []
        : [
            {
              id: 'a',
              itemKey: 'bonus',
              amountMinor: bonus,
              quantity: null,
              rateMinor: null,
              note: null,
            },
          ],
    rules: { proration: 'calendar_days', overtimeMultiplier: '1' },
    closed: [],
    frozen: [],
    timeFor: () => NO_TIME,
    items: kindOf,
  }) as Statement;

const person = (personId: string, extra: Partial<Person> = {}): Person => ({
  personId,
  name: personId,
  number: `N-${personId}`,
  department: 'Engineering',
  location: 'Berlin',
  entity: 'GmbH',
  costCentre: null,
  managerId: null,
  manager: null,
  start: '2020-01-01',
  end: null,
  hasBank: true,
  ...extra,
});

const row = (
  personId: string,
  amountMinor: number,
  opts: {
    person?: Partial<Person>;
    previous?: number;
    bonus?: number;
    subject?: Partial<Subject>;
  } = {},
): Row => {
  const s = subject(personId, amountMinor, opts.subject);
  return rowOf(
    person(personId, opts.person),
    statement(s, '2026-12', opts.bonus),
    opts.previous === undefined ? null : statement(subject(personId, opts.previous), '2026-11'),
    ITEMS,
    10,
    'calendar_days',
  );
};

describe('pay items', () => {
  it('keeps the built-in items first and lets a company change only their code', () => {
    const items = catalogue([
      {
        key: 'base_salary',
        name: 'Renamed',
        kind: 'deduction',
        category: 'other',
        code: '1000',
        active: true,
      },
    ]);
    expect(items[0]).toMatchObject({
      key: 'base_salary',
      name: 'Base salary',
      kind: 'earning',
      code: '1000',
    });
    expect(categoryOf(ITEMS, 'bonus')).toBe('bonus');
    expect(categoryOf(ITEMS, 'gone')).toBe('other');
  });

  it('takes a deduction as a positive amount and an earning as anything but zero', () => {
    expect(validAmount('deduction', 100)).toBe(true);
    expect(validAmount('deduction', -100)).toBe(false);
    expect(validAmount('earning', -100)).toBe(true);
    expect(validAmount('earning', 0)).toBe(false);
  });
});

describe('a bank account', () => {
  it('checks an IBAN by its own checksum and takes a local number as given', () => {
    expect(validAccount(tidy('DE89 3704 0044 0532 0130 00'))).toBe(true);
    expect(validAccount('DE89370400440532013001')).toBe(false);
    expect(validAccount('GB82WEST12345698765432')).toBe(true);
    expect(validAccount('12345678')).toBe(true);
    expect(validAccount('12')).toBe(false);
    expect(masked('DE89370400440532013000')).toBe('•••• 3000');
  });
});

describe('checks on a row', () => {
  it('says what is missing', () => {
    const r = row('p1', 0, { person: { hasBank: false, number: null } });
    expect(r.checks).toEqual(expect.arrayContaining(['no_salary', 'no_bank', 'no_number']));
  });

  it('says who joined, who left and whose pay moved more than the threshold', () => {
    expect(row('p1', 300_000, { person: { start: '2026-12-10' } }).checks).toContain('joined');
    expect(row('p1', 300_000, { person: { end: '2026-12-10' } }).checks).toContain('left');
    expect(row('p1', 300_000, { previous: 300_000 }).checks).not.toContain('moved');
    expect(row('p1', 300_000, { previous: 250_000 }).checks).toEqual(
      expect.arrayContaining(['moved', 'salary_changed']),
    );
    expect(ATTENTION).toContain('moved');
  });

  it('explains a change by the categories that moved', () => {
    const now = statement(subject('p1', 320_000), '2026-12', 50_000);
    const then = statement(subject('p1', 300_000), '2026-11');
    expect(change(now, then, ITEMS)).toEqual({
      deltaMinor: 70_000,
      pct: '23.3',
      reasons: [
        { category: 'bonus', deltaMinor: 50_000 },
        { category: 'salary', deltaMinor: 20_000 },
      ],
    });
    expect(change(now, null, ITEMS)).toBeNull();
    expect(
      checksOf({ statement: now, previous: then, person: person('p1'), thresholdPct: 10 }),
    ).toContain('moved');
  });
});

describe('a month’s states', () => {
  const period: Period = {
    id: 'per',
    month: '2026-12',
    state: 'open',
    payDate: '2026-12-28',
    submittedBy: null,
    submittedAt: null,
    approvedBy: null,
    approvedAt: null,
    paidOn: null,
    checksum: null,
    reason: null,
  };
  const admin: Actor = { accountId: 'a', admin: true, preparer: false, approver: false };
  const preparer: Actor = { accountId: 'b', admin: false, preparer: true, approver: false };
  const approver: Actor = { accountId: 'c', admin: false, preparer: false, approver: true };
  const at = '2026-12-20T10:00:00.000Z';
  const go = (p: Period, act: Parameters<typeof move>[1], actor: Actor, extra = {}) =>
    move(p, act, actor, { blocking: 0, secondApprover: false, at, ...extra });

  it('goes open, in review, approved, paid', () => {
    const sent = go(period, 'submit', preparer);
    expect(sent.ok && sent.value).toMatchObject({ state: 'in_review', submittedBy: 'b' });
    const approved = go(sent.ok ? sent.value : period, 'approve', approver);
    expect(approved.ok && approved.value).toMatchObject({ state: 'approved', approvedBy: 'c' });
    const paid = go(approved.ok ? approved.value : period, 'mark_paid', admin, {
      paidOn: '2026-12-28',
    });
    expect(paid.ok && paid.value).toMatchObject({ state: 'paid', paidOn: '2026-12-28' });
    expect(go(paid.ok ? paid.value : period, 'reopen', admin, { reason: 'x' }).ok).toBe(false);
  });

  it('refuses to send a month with rows that cannot be paid', () => {
    const sent = go(period, 'submit', preparer, { blocking: 2 });
    expect(!sent.ok && sent.error.code).toBe('BLOCKED');
  });

  it('refuses whoever has no part in it', () => {
    const nobody: Actor = { accountId: 'z', admin: false, preparer: false, approver: false };
    expect(go(period, 'submit', nobody).ok).toBe(false);
    expect(go({ ...period, state: 'in_review' }, 'approve', preparer).ok).toBe(false);
    expect(acts(period, nobody, false)).toEqual([]);
  });

  it('asks a second person to approve when the company wants one', () => {
    const sent = { ...period, state: 'in_review' as const, submittedBy: 'a' };
    const own = go(sent, 'approve', admin, { secondApprover: true });
    expect(!own.ok && own.error.code).toBe('SECOND_PERSON');
    expect(go(sent, 'approve', approver, { secondApprover: true }).ok).toBe(true);
    expect(acts(sent, admin, true)).toEqual(['send_back']);
  });

  it('wants a reason to send back or reopen, and keeps it', () => {
    const sent = { ...period, state: 'in_review' as const, submittedBy: 'b' };
    expect(go(sent, 'send_back', approver).ok).toBe(false);
    const back = go(sent, 'send_back', approver, { reason: 'Bonus missing' });
    expect(back.ok && back.value).toMatchObject({ state: 'open', reason: 'Bonus missing' });
    const approved = { ...period, state: 'approved' as const, checksum: 'x', approvedBy: 'c' };
    expect(go(approved, 'reopen', approver, { reason: 'r' }).ok).toBe(false);
    const reopened = go(approved, 'reopen', admin, { reason: 'Wrong salary' });
    expect(reopened.ok && reopened.value).toMatchObject({
      state: 'open',
      checksum: null,
      approvedBy: null,
    });
  });

  it('finds pay day: the day asked, on the working day before a weekend', () => {
    // 28 December 2026 is a Monday; the 27th a Sunday.
    expect(payDay('2026-12', { kind: 'day', day: 28 })).toBe('2026-12-28');
    expect(payDay('2026-12', { kind: 'day', day: 27 })).toBe('2026-12-25');
    expect(payDay('2026-02', { kind: 'day', day: 31 })).toBe('2026-02-27');
    expect(payDay('2026-12', { kind: 'last_working_day' })).toBe('2026-12-31');
  });

  it('writes the frozen rows the same way whatever order they came in', () => {
    const a = statement(subject('a', 100_000), '2026-12');
    const b = statement(subject('b', 200_000), '2026-12');
    expect(canonical([a, b])).toBe(canonical([b, a]));
    expect(canonical([a])).not.toBe(canonical([b]));
  });
});

describe('the run as a table', () => {
  const rows = [
    row('ada', 300_000, { previous: 300_000 }),
    row('bob', 200_000, {
      person: { department: 'Sales', location: 'Paris', start: '2026-12-10' },
    }),
    row('cy', 0, { person: { department: null } }),
    row('dee', 400_000, { previous: 300_000, bonus: 50_000, person: { department: 'Sales' } }),
  ];

  it('narrows by view', () => {
    expect(rows.filter((r) => inView(r, 'attention')).map((r) => r.personId)).toEqual([
      'cy',
      'dee',
    ]);
    expect(rows.filter((r) => inView(r, 'joiners')).map((r) => r.personId)).toEqual(['bob']);
    expect(rows.filter((r) => inView(r, 'changed')).map((r) => r.personId)).toEqual(['dee']);
    // A row a change made after an approved month pays, and no other.
    expect(rows.filter((r) => inView(r, 'retro'))).toEqual([]);
    expect(inView({ ...(rows[0] as Row), checks: ['retro'] }, 'retro')).toBe(true);
  });

  it('narrows by search and by conditions, all or any', () => {
    const sales = { field: 'department', op: 'any', values: ['Sales'] } as const;
    const paris = { field: 'location', op: 'any', values: ['Paris'] } as const;
    const none = { field: 'department', op: 'none', values: ['Sales', ''] } as const;
    const names = (conds: Parameters<typeof matches>[1], match: 'all' | 'any', q = '') =>
      rows.filter((r) => matches(r, conds, match, q)).map((r) => r.personId);
    expect(names([sales, paris], 'all')).toEqual(['bob']);
    expect(names([sales, paris], 'any')).toEqual(['bob', 'dee']);
    expect(names([none], 'all')).toEqual(['ada']);
    expect(names([{ field: 'check', op: 'any', values: ['no_salary'] }], 'all')).toEqual(['cy']);
    expect(names([], 'all', 'AD')).toEqual(['ada']);
    expect(names([], 'all', 'n-bob')).toEqual(['bob']);
  });

  it('groups with subtotals, the nameless group last', () => {
    const groups = groupRows(rows, 'department');
    expect(groups.map((g) => [g.key, g.rows.length])).toEqual([
      ['Engineering', 1],
      ['Sales', 2],
      ['', 1],
    ]);
    expect(groups[1]?.totals[0]).toMatchObject({
      currency: 'EUR',
      employees: 2,
      totalMinor: 650_000,
    });
    expect(groupRows(rows, null)).toHaveLength(1);
  });

  it('totals per currency, with each category', () => {
    const [eur] = totalsOf(rows);
    expect(eur).toMatchObject({ currency: 'EUR', employees: 4, grossMinor: 950_000 });
    expect(eur?.byCategory).toMatchObject({ salary: 900_000, bonus: 50_000 });
  });

  it('sorts by what is asked, either way', () => {
    expect(sortRows(rows, 'total', 'desc').map((r) => r.personId)).toEqual([
      'dee',
      'ada',
      'bob',
      'cy',
    ]);
    expect(sortRows(rows, 'name', 'asc').map((r) => r.personId)).toEqual([
      'ada',
      'bob',
      'cy',
      'dee',
    ]);
    expect(sortRows(rows, 'delta', 'desc')[0]?.personId).toBe('dee');
  });

  it('lists what each filter can be narrowed to', () => {
    expect(optionsOf(rows).department).toEqual([
      { value: 'Engineering', label: 'Engineering', count: 1 },
      { value: 'Sales', label: 'Sales', count: 2 },
      { value: '', label: null, count: 1 },
    ]);
  });
});

describe('export tables', () => {
  const people = [person('ada'), person('bob', { number: '0042' })];
  const statements = [
    statement(subject('ada', 300_000), '2026-12', 50_000),
    statement(subject('bob', 200_050), '2026-12'),
  ];
  const input = {
    people,
    statements,
    items: ITEMS,
    bank: (id: string) => (id === 'ada' ? { iban: 'DE00', bic: 'BIC', holder: 'Ada L' } : null),
    month: '2026-12',
    t: wordsIn('en-GB', {}),
  };

  it('writes money as a decimal in the currency’s own places', () => {
    expect(major(123_456, 'EUR')).toBe('1234.56');
    expect(major(-5, 'EUR')).toBe('-0.05');
    expect(major(1234, 'JPY')).toBe('1234');
    expect(major(1234, 'KWD')).toBe('1.234');
  });

  it('has a row an employee and a column an item in use, with a totals row', () => {
    const { rows } = summaryTable(input);
    expect(rows[0]).toEqual(
      expect.arrayContaining([
        'Personnel number',
        'Employee',
        'Base salary',
        'Bonus',
        'Gross',
        'Total',
      ]),
    );
    expect(rows[0]).not.toContain('Loan');
    expect(rows).toHaveLength(4);
    const total = rows[0]?.indexOf('Total') ?? -1;
    expect(rows[1]?.[total]).toEqual({ money: '3500.00' });
    expect(rows[3]?.[total]).toEqual({ money: '5500.50' });
  });

  it('marks what a change made after its month was approved pays, and says what Time Off counted', () => {
    const [ada, bob] = statements as [Statement, Statement];
    const back = {
      ...(ada.lines[0] as Statement['lines'][number]),
      itemKey: 'retro_pay',
      source: 'retro' as const,
      forMonth: '2026-11',
      amountMinor: 10_000,
    };
    const late = {
      ...input,
      statements: [{ ...ada, lines: [...ada.lines, back] }, bob],
      time: (id: string) =>
        id === 'ada'
          ? {
              workedHours: '160',
              overtimeHours: '0',
              unpaidDays: '0',
              leaveDays: '2',
              leaveLeftDays: '12.5',
              leavePendingDays: null,
            }
          : null,
    };
    const summary = summaryTable(late);
    const at = summary.rows[0]?.indexOf('Retroactive pay') ?? -1;
    // Her name and the amount; nothing of Bob's.
    expect([...(summary.marked ?? [])].sort()).toEqual(['1:1', `1:${String(at)}`].sort());
    expect(summary.rows[0]?.slice(-6)).toEqual([
      'Hours worked',
      'Overtime hours',
      'Unpaid days',
      'Leave taken (days)',
      'Leave left (days)',
      'Leave pending (days)',
    ]);
    expect(summary.rows[1]?.slice(-6)).toEqual(['160', '0', '0', '2', '12.5', null]);
    // Where Time Off said nothing of anybody, the file has no such columns.
    expect(summaryTable(input).rows[0]).not.toContain('Hours worked');
    expect(summaryTable(input).marked?.size).toBe(0);

    const lines = linesTable(late);
    const retro = lines.rows.findIndex((r) => r.at(-1) === 'Yes');
    expect(lines.rows[retro]).toContain('2026-11');
    expect(lines.rows.filter((r) => r.at(-1) === 'Yes')).toHaveLength(1);
    // The line whole, and no other.
    expect(lines.marked?.size).toBe(lines.rows[0]?.length);
    expect(lines.marked?.has(`${String(retro)}:0`)).toBe(true);
  });

  it('has a row a pay line, with the item’s code', () => {
    const { rows } = linesTable(input);
    expect(rows).toHaveLength(4);
    const code = rows[0]?.indexOf('Item code') ?? -1;
    expect(rows.slice(1).map((r) => r[code])).toEqual([null, '2100', null]);
  });

  it('has a payment a person owed something, with the account when there is one', () => {
    const { rows } = paymentsTable(input);
    expect(rows[1]).toEqual([
      'N-ada',
      'Ada L',
      'DE00',
      'BIC',
      { money: '3500.00' },
      'EUR',
      'Salary 2026-12',
    ]);
    expect(rows[2]?.slice(1, 4)).toEqual(['bob', null, null]);
  });

  it('says in the file what state the month was in', () => {
    const { rows } = aboutTable({
      ...input,
      state: 'open',
      approvedBy: null,
      approvedAt: null,
      checksum: null,
      exportedAt: '2026-12-20T10:00:00.000Z',
      filtered: true,
    });
    expect(rows.flat()).toEqual(
      expect.arrayContaining(['Preliminary: not approved', 'Only the rows shown']),
    );
  });
});

describe('a page of rows', () => {
  const groups = [
    { key: 'a', rows: [1, 2, 3] },
    { key: 'b', rows: [4, 5] },
    { key: 'c', rows: [6] },
  ];

  it('windows the rows across groups, and every group keeps its count', () => {
    expect(pageOf(groups, 0, 4)).toEqual({
      groups: [
        { key: 'a', rows: [1, 2, 3], count: 3 },
        { key: 'b', rows: [4], count: 2 },
        { key: 'c', rows: [], count: 1 },
      ],
      next: '4',
    });
    expect(pageOf(groups, 4, 4)).toEqual({
      groups: [
        { key: 'a', rows: [], count: 3 },
        { key: 'b', rows: [5], count: 2 },
        { key: 'c', rows: [6], count: 1 },
      ],
      next: null,
    });
    expect(pageOf(groups, 0, 6).next).toBeNull();
    expect(pageOf(groups, 99, 4)).toMatchObject({ next: null });
  });
});
