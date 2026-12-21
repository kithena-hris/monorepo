import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import manifest from '../public/routes.json';
import * as screens from './index';
import { Run, RunEmployee } from './run';
import { minorOf, usePaged } from './shared';
import { axeViolations } from './test/axe';
import type {
  EmployeeData,
  EmployeesData,
  Line,
  OverviewData,
  Period,
  Grouped,
  Row,
  RunData,
  RunEmployeeData,
  RunsData,
  SettingsData,
  Totals,
} from './types';

const ready = <T,>(data: T) => ({ status: 'ready' as const, data });
const routes = new Set(manifest.routes.map((r) => r.path));

describe('routes.json', () => {
  it('points every route at a screen index.ts exports', () => {
    const exported = new Set(Object.keys(screens));
    expect(manifest.routes.filter((r) => !exported.has(r.component))).toEqual([]);
  });

  it('lists every place and owned path as a route of its own', () => {
    const places: readonly { path: string; owns?: readonly string[] }[] = [
      ...manifest.sections,
      ...manifest.settings,
    ];
    expect(
      places.flatMap((p) => [p.path, ...(p.owns ?? [])]).filter((p) => !routes.has(p)),
    ).toEqual([]);
  });

  it('opens every place to payroll staff only', () => {
    expect(manifest.sections.every((s) => s.for.includes('payroll'))).toBe(true);
    expect(manifest.settings.every((s) => s.for.includes('payrollAdmin'))).toBe(true);
  });
});

describe('an amount as typed', () => {
  it('reads either decimal mark and refuses what is not money', () => {
    expect(minorOf('2400', 'EUR')).toBe(240_000);
    expect(minorOf('2.400,50', 'EUR')).toBe(240_050);
    expect(minorOf('2,400.50', 'EUR')).toBe(240_050);
    expect(minorOf('2,400', 'EUR')).toBe(240_000);
    expect(minorOf('0,5', 'EUR')).toBe(50);
    expect(minorOf('-120.5', 'EUR')).toBe(-12_050);
    expect(minorOf('1200', 'JPY')).toBe(1200);
    expect(minorOf('12.345', 'EUR')).toBe(1_234_500);
    expect(minorOf('1.2345', 'EUR')).toBeNull();
    expect(minorOf('abc', 'EUR')).toBeNull();
    expect(minorOf('', 'EUR')).toBeNull();
  });
});

const period: Period = {
  month: '2026-12',
  state: 'open',
  payDate: '2026-12-31',
  paidOn: null,
  reason: null,
  checksum: null,
  submittedBy: null,
  submittedAt: null,
  approvedBy: null,
  approvedAt: null,
  acts: ['submit'],
  canEdit: true,
};

const person = (over: Partial<Row>): Row => ({
  personId: 'a',
  name: 'Ana Costa',
  number: '1001',
  department: 'Sales',
  location: 'Lisbon',
  entity: null,
  costCentre: null,
  managerId: null,
  manager: null,
  start: '2024-03-01',
  end: null,
  hasBank: true,
  payType: 'salaried',
  currency: 'EUR',
  monthlyMinor: 400_000,
  byCategory: { salary: 400_000, bonus: 50_000 },
  grossMinor: 450_000,
  deductionsMinor: 0,
  totalMinor: 450_000,
  lossMinor: 0,
  change: { deltaMinor: 50_000, pct: '12.5', reasons: [{ category: 'bonus', deltaMinor: 50_000 }] },
  checks: ['moved'],
  ...over,
});

const ana = person({});
const ben = person({
  personId: 'b',
  name: 'Ben Okafor',
  number: null,
  department: 'Engineering',
  monthlyMinor: null,
  payType: 'none',
  byCategory: {},
  grossMinor: 0,
  totalMinor: 0,
  change: null,
  checks: ['no_salary', 'no_number'],
});

const totals: Totals = {
  currency: 'EUR',
  employees: 2,
  grossMinor: 450_000,
  deductionsMinor: 0,
  totalMinor: 450_000,
  lossMinor: 0,
  deltaMinor: 50_000,
  byCategory: { salary: 400_000, bonus: 50_000 },
};

const options = {
  department: [
    { value: 'Engineering', label: 'Engineering', count: 1 },
    { value: 'Sales', label: 'Sales', count: 1 },
  ],
  location: [{ value: 'Lisbon', label: 'Lisbon', count: 2 }],
  entity: [],
  costCentre: [],
  manager: [],
  payType: [
    { value: 'salaried', label: null, count: 1 },
    { value: 'none', label: null, count: 1 },
  ],
  currency: [{ value: 'EUR', label: 'EUR', count: 2 }],
  check: [{ value: 'no_salary', label: null, count: 1 }],
};

const run: RunData = {
  month: '2026-12',
  previousMonth: '2026-11',
  nextMonth: '2027-01',
  thisMonth: '2026-12',
  period,
  final: false,
  blocking: 1,
  views: { all: 2, attention: 2, changed: 1, joiners: 0, leavers: 0 },
  groups: [
    { key: 'Engineering', label: 'Engineering', rows: [ben], totals: [] },
    { key: 'Sales', label: 'Sales', rows: [ana], totals: [totals] },
  ],
  totals: [totals],
  allTotals: [totals],
  options,
  items: [{ key: 'bonus', name: 'Bonus', kind: 'earning', category: 'bonus' }],
  count: { shown: 2, all: 2 },
};

describe('P3, a month as a table', () => {
  it('groups by the address, sums each group and says what stops the run', async () => {
    const { container } = render(
      <screens.Run
        load={ready(run)}
        params={{ month: '2026-12' }}
        search={{
          group: 'department',
          conds: JSON.stringify([{ field: 'department', op: 'any', values: ['Sales'] }]),
        }}
      />,
    );
    expect(screen.getByRole('link', { name: 'Ana Costa' }).getAttribute('href')).toBe(
      '/payroll/runs/2026-12/a',
    );
    expect(screen.getByText('1 employee stops this run from being sent')).toBeTruthy();
    expect(screen.getAllByText('No salary').length).toBeGreaterThan(0);
    // The filter in force is a chip, with Add filter after it.
    expect(screen.getByRole('button', { name: 'Remove Department Sales' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add filter' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send for approval' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Export' })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('asks for the rows after the first page, and a heading counts its whole group', async () => {
    const cy = person({ personId: 'c', name: 'Cy Lund', lossMinor: 19_355 });
    const lost = { ...totals, lossMinor: 19_355 };
    const asked: string[] = [];
    render(
      <screens.Run
        load={ready({
          ...run,
          groups: [
            { key: 'Engineering', label: 'Engineering', rows: [ben], count: 1, totals: [] },
            { key: 'Sales', label: 'Sales', rows: [ana], count: 2, totals: [lost] },
          ],
          next: '2',
          allTotals: [lost],
          count: { shown: 3, all: 3 },
        })}
        params={{ month: '2026-12' }}
        search={{ group: 'department' }}
        onLoadMore={(after) => {
          asked.push(after);
          return Promise.resolve({
            groups: [
              { key: 'Engineering', label: 'Engineering', rows: [], count: 1, totals: [] },
              { key: 'Sales', label: 'Sales', rows: [cy], count: 2, totals: [lost] },
            ],
            next: null,
          });
        }}
      />,
    );
    // Before the second page is here, Sales already says it holds two.
    expect(screen.getByRole('button', { name: 'Sales 2 rows' })).toBeTruthy();
    expect(await screen.findByRole('link', { name: 'Cy Lund' })).toBeTruthy();
    expect(asked).toEqual(['2']);
    // Somebody lost pay, so the run has the column.
    expect(screen.getByRole('columnheader', { name: /Loss of pay/u })).toBeTruthy();
  });

  it('shows what Time Off counted beside the pay, and a retrospective change in yellow', () => {
    const time = {
      workedHours: '152.500',
      overtimeHours: '0.000',
      unpaidDays: '2.000',
      leaveDays: '3',
      leaveLeftDays: '12.500',
      leavePendingDays: null,
    };
    const late: Row = {
      ...ana,
      time,
      checks: ['retro'],
      byCategory: { ...ana.byCategory, retro: 28_065 },
    };
    render(
      <screens.Run
        load={ready({
          ...run,
          timed: true,
          views: { ...run.views, retro: 1 },
          allTotals: run.allTotals.map((x) => ({
            ...x,
            byCategory: { ...x.byCategory, retro: 28_065 },
          })),
          groups: [{ ...(run.groups[0] as Grouped), rows: [late] }],
        })}
        params={{ month: '2026-12' }}
        search={{}}
      />,
    );
    for (const header of ['Hours worked', 'Leave taken', 'Leave left', 'Leave pending'])
      expect(screen.getByRole('columnheader', { name: header })).toBeTruthy();
    // As Time Off counted them, in the reader's own format; nothing said is a dash.
    expect(screen.getByText('152.5')).toBeTruthy();
    expect(screen.getByText('12.5')).toBeTruthy();
    // Its own view, and its own word on the row.
    expect(screen.getByRole('radio', { name: /Retrospective/u })).toBeTruthy();
    expect(screen.getAllByText('Retrospective').length).toBeGreaterThan(1);
  });

  it('keeps Time Off’s columns out of a month it has said nothing of', () => {
    render(<screens.Run load={ready(run)} params={{ month: '2026-12' }} search={{}} />);
    expect(screen.queryByRole('columnheader', { name: 'Hours worked' })).toBeNull();
  });

  it('names its month in the trail, as a menu of the months to switch to', () => {
    const months = ['2027-01', '2026-12', '2026-11'];
    expect(Run.crumbs({ load: ready({ ...run, months }), params: { month: '2026-12' } })).toEqual([
      {
        label: 'December 2026',
        others: {
          label: 'Months',
          items: [
            { href: '/payroll/runs/2027-01', label: 'January 2027', current: false },
            { href: '/payroll/runs/2026-12', label: 'December 2026', current: true },
            { href: '/payroll/runs/2026-11', label: 'November 2026', current: false },
          ],
        },
      },
    ]);
    // Still loading: the month the address names, alone.
    expect(Run.crumbs({ load: { status: 'loading' }, params: { month: '2026-11' } })).toEqual([
      {
        label: 'November 2026',
        others: {
          label: 'Months',
          items: [{ href: '/payroll/runs/2026-11', label: 'November 2026', current: true }],
        },
      },
    ]);
    // An address that names no month draws no crumb, and does not throw.
    expect(Run.crumbs({ load: { status: 'loading' }, params: { month: 'nope' } })).toEqual([]);

    render(
      <screens.Run
        load={ready({ ...run, months })}
        params={{ month: '2026-12' }}
        search={{}}
        frame={{ section: 'Pay runs' }}
      />,
    );
    const trail = screen.getByRole('navigation', { name: /breadcrumb/iu });
    expect(within(trail).getByRole('button', { name: /December 2026/u })).toBeTruthy();
    expect(within(trail).getByText('Pay runs')).toBeTruthy();
  });

  it('holds the next page in hand, so the end of the list draws it without waiting', async () => {
    const page = (personId: string, next: string | null) => ({
      groups: [{ key: '', label: null, rows: [person({ personId })], count: 3, totals: [] }],
      next,
    });
    const asked: string[] = [];
    const first = page('a', '2').groups;
    const { result } = renderHook(() =>
      usePaged(first, '2', '', (after) => {
        asked.push(after);
        return Promise.resolve(after === '2' ? page('b', '3') : page('c', null));
      }),
    );
    const drawn = (): string[] => result.current.rows.map((r) => r.personId);
    // Asked for before anybody scrolls, and kept back until they do.
    await waitFor(() => {
      expect(asked).toEqual(['2']);
    });
    await act(async () => {});
    expect(drawn()).toEqual(['a']);
    act(() => {
      result.current.loadMore?.();
    });
    // Drawn in the same turn: nothing was waited for.
    expect(drawn()).toEqual(['a', 'b']);
    expect(result.current.loading).toBe(false);
    // And the page after it is already on its way.
    await waitFor(() => {
      expect(asked).toEqual(['2', '3']);
    });
    await act(async () => {});
    act(() => {
      result.current.loadMore?.();
    });
    expect(drawn()).toEqual(['a', 'b', 'c']);
    expect(result.current.loadMore).toBeUndefined();
  });
});

const overview: OverviewData = {
  month: '2026-12',
  thisMonth: '2026-12',
  currency: 'EUR',
  period,
  final: false,
  totals: [totals],
  blocking: 1,
  employees: 2,
  attention: [ben, ana],
  movers: [ana],
  joiners: [],
  leavers: [],
  counts: { attention: 2, movers: 1, joiners: 0, leavers: 0 },
  byDepartment: [
    { key: 'Sales', label: 'Sales', employees: 1, totalMinor: 450_000, deltaMinor: 50_000 },
    { key: 'Engineering', label: 'Engineering', employees: 1, totalMinor: 0, deltaMinor: 0 },
  ],
  trend: [
    { month: '2026-11', state: 'paid', totalMinor: 400_000, employees: 1 },
    { month: '2026-12', state: 'open', totalMinor: 450_000, employees: 2 },
  ],
  empty: false,
};

describe('P1, where payroll stands', () => {
  it('leads to the month and to who needs a look', async () => {
    const { container } = render(<screens.Overview load={ready(overview)} />);
    expect(screen.getByRole('link', { name: 'Open December 2026' }).getAttribute('href')).toBe(
      '/payroll/runs/2026-12',
    );
    expect(screen.getByRole('link', { name: 'Ben Okafor' }).getAttribute('href')).toBe(
      '/payroll/runs/2026-12/b',
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('asks for employees when nobody is paid yet', () => {
    render(<screens.Overview load={ready({ ...overview, empty: true })} />);
    expect(screen.getByRole('link', { name: 'Add employees' }).getAttribute('href')).toBe(
      '/payroll/employees',
    );
  });
});

const employees: EmployeesData = {
  views: { active: 2, leavers: 0, left_out: 0, all: 2 },
  groups: [
    {
      key: '',
      label: null,
      rows: [
        { ...ana, excluded: false, source: 'payroll', amountMinor: 400_000, unit: 'month' },
        { ...ben, excluded: false, source: 'payroll', amountMinor: null, unit: null },
      ],
      totals: [totals],
    },
  ],
  totals: [totals],
  options,
  count: { shown: 2, all: 2 },
  fromPeople: false,
  canEdit: true,
};

describe('P5, everybody Payroll pays', () => {
  it('offers adding and importing where Payroll keeps its own people', async () => {
    const { container } = render(<screens.Employees load={ready(employees)} />);
    expect(screen.getByRole('button', { name: 'Add employee' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ben Okafor' }).getAttribute('href')).toBe(
      '/payroll/employees/b',
    );
    expect(screen.getByText('No pay set')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds nobody where they come from People', () => {
    render(<screens.Employees load={ready({ ...employees, fromPeople: true })} />);
    expect(screen.queryByRole('button', { name: 'Add employee' })).toBeNull();
  });
});

const items = [
  {
    key: 'salary',
    name: 'Salary',
    kind: 'earning',
    category: 'salary',
    code: '2000',
    active: true,
    system: true,
  },
  {
    key: 'bonus',
    name: 'Bonus',
    kind: 'earning',
    category: 'bonus',
    code: null,
    active: true,
    system: false,
  },
  {
    key: 'parking',
    name: 'Parking',
    kind: 'deduction',
    category: 'other',
    code: '9100',
    active: false,
    system: false,
  },
] as const;

const salary = {
  id: 'c1',
  effectiveFrom: '2024-03-01',
  amountMinor: 400_000,
  currency: 'EUR',
  unit: 'month',
  weeklyHours: '40',
  source: 'payroll',
  current: true,
} as const;

const runs: RunsData = {
  thisMonth: '2026-12',
  rows: [
    {
      month: '2026-12',
      state: 'open',
      started: true,
      payDate: '2026-12-31',
      paidOn: null,
      approvedBy: null,
      approvedAt: null,
      summary: [totals],
      attention: 2,
    },
    {
      month: '2026-11',
      state: 'paid',
      started: true,
      payDate: '2026-11-30',
      paidOn: '2026-11-27',
      approvedBy: 'Dana Weiss',
      approvedAt: '2026-11-25T10:00:00.000Z',
      summary: [{ ...totals, totalMinor: 400_000, grossMinor: 400_000, employees: 1 }],
      attention: 0,
    },
    {
      month: '2026-10',
      state: 'open',
      started: false,
      payDate: '2026-10-30',
      paidOn: null,
      approvedBy: null,
      approvedAt: null,
      summary: null,
      attention: null,
    },
  ],
};

describe('P2, every month', () => {
  it('links each month to its run and says which were never run', async () => {
    const { container } = render(<screens.Runs load={ready(runs)} />);
    expect(screen.getByRole('link', { name: 'November 2026' }).getAttribute('href')).toBe(
      '/payroll/runs/2026-11',
    );
    expect(screen.getByText('Not run')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

const line = (over: Partial<Line>): Line => ({
  itemKey: 'salary',
  name: 'Salary',
  kind: 'earning',
  category: 'salary',
  code: '2000',
  amountMinor: 400_000,
  quantity: null,
  unit: null,
  rateMinor: null,
  source: 'salary',
  note: null,
  forMonth: null,
  from: '2026-12-01',
  to: '2026-12-31',
  refId: null,
  ...over,
});

const runEmployee: RunEmployeeData = {
  month: '2026-12',
  period,
  final: false,
  row: ana,
  lines: [
    line({}),
    line({
      itemKey: 'bonus',
      name: 'Bonus',
      category: 'bonus',
      code: null,
      amountMinor: 50_000,
      source: 'adjustment',
      note: 'Q4 target',
      from: null,
      to: null,
      refId: 'adj1',
    }),
    line({
      itemKey: 'overtime',
      name: 'Overtime',
      category: 'overtime',
      amountMinor: 14_423,
      quantity: '5',
      unit: 'hours',
      rateMinor: 2_885,
      source: 'time',
      from: null,
      to: null,
    }),
  ],
  statement: {
    currency: 'EUR',
    grossMinor: 464_423,
    deductionsMinor: 0,
    totalMinor: 464_423,
    employedFrom: '2026-12-01',
    employedTo: '2026-12-31',
  },
  previous: { month: '2026-11', grossMinor: 400_000, totalMinor: 400_000 },
  time: { unpaidDays: '2', overtimeHours: '5', workedHours: null, source: 'timeoff' },
  loss: {
    rule: 'calendar_days',
    basisDays: 31,
    fullMinor: 400_000,
    notEmployed: null,
    unpaid: { days: '2', dayRateMinor: 12_903, amountMinor: 25_806 },
    totalMinor: 25_806,
  },
  leave: [
    {
      leaveTypeKey: 'unpaid',
      name: 'Unpaid leave',
      paid: 'unpaid',
      from: '2026-12-03',
      to: '2026-12-04',
      days: '2.000',
    },
    {
      leaveTypeKey: 'sick',
      name: null,
      paid: 'paid',
      from: '2026-12-10',
      to: '2026-12-10',
      days: '1.000',
    },
  ],
  overtimeMultiplier: '1.5',
  adjustments: [
    {
      id: 'adj1',
      itemKey: 'bonus',
      name: 'Bonus',
      kind: 'earning',
      amountMinor: 50_000,
      note: 'Q4 target',
    },
  ],
  compensation: salary,
  history: [
    { month: '2026-11', currency: 'EUR', grossMinor: 400_000, totalMinor: 400_000 },
    { month: '2026-10', currency: 'EUR', grossMinor: 400_000, totalMinor: 400_000 },
  ],
  items,
  before: null,
  after: 'b',
};

describe('P4, one employee’s month', () => {
  it('leads back to its month from the trail', () => {
    expect(
      RunEmployee.crumbs({
        load: ready(runEmployee),
        params: { month: '2026-12', personId: 'a' },
      }),
    ).toEqual([
      { label: 'December 2026', href: '/payroll/runs/2026-12' },
      { label: runEmployee.row.name },
    ]);
  });

  it('shows every line the total is made of and lets an open month be adjusted', async () => {
    const { container } = render(
      <screens.RunEmployee
        load={ready(runEmployee)}
        params={{ month: '2026-12', personId: 'a' }}
      />,
    );
    expect(screen.getAllByText('Q4 target').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Overtime').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Add adjustment' })).toBeTruthy();
    // Loss of pay worked out in the open, and every absence by type.
    expect(
      screen.getByText(/One day is the monthly salary divided by the 31 calendar days/u),
    ).toBeTruthy();
    expect(screen.getByText(/Unpaid leave · 2 days/u)).toBeTruthy();
    expect(screen.getAllByText('Unpaid · taken off pay').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Paid · no change to pay').length).toBeGreaterThan(0);
    // What is unusual about the month is offered at the window's foot.
    expect(
      await screen.findByText(/^Paid differently from last month, mostly bonus/u),
    ).toBeTruthy();
    // A type Time Off keeps to itself is not named.
    expect(screen.getAllByText('Time off').length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });
});

const employee: EmployeeData = {
  employee: {
    personId: 'a',
    name: 'Ana Costa',
    email: 'ana@example.com',
    number: '1001',
    department: 'Sales',
    location: 'Lisbon',
    entity: null,
    costCentre: null,
    managerId: null,
    manager: null,
    start: '2024-03-01',
    end: null,
    excluded: false,
    source: 'payroll',
  },
  row: ana,
  compensation: [salary],
  recurring: [
    {
      id: 'r1',
      itemKey: 'parking',
      name: 'Parking',
      kind: 'deduction',
      amountMinor: 4_000,
      from: '2026-01-01',
      to: null,
      note: null,
      ended: false,
    },
  ],
  bank: { account: 'PT50 •••• 4321', bic: null, holder: 'Ana Costa' },
  keepsBank: true,
  history: [
    {
      month: '2026-11',
      state: 'paid',
      currency: 'EUR',
      grossMinor: 400_000,
      deductionsMinor: 4_000,
      totalMinor: 396_000,
    },
  ],
  items,
  currency: 'EUR',
  choices: {
    departments: ['Sales'],
    locations: ['Lisbon'],
    entities: [],
    costCentres: [],
    managers: [],
  },
  canEdit: true,
};

describe('P6, one employee', () => {
  it('shows what they are paid, what repeats and where it goes', async () => {
    const { container } = render(
      <screens.Employee load={ready(employee)} params={{ personId: 'a' }} />,
    );
    expect(screen.getAllByText('Parking').length).toBeGreaterThan(0);
    expect(screen.getByText('PT50 •••• 4321')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});

const settings: SettingsData = {
  settings: {
    currency: 'EUR',
    proration: 'calendar_days',
    overtimeMultiplier: '1.25',
    payDay: { kind: 'last_working_day' },
    thresholdPct: 10,
    secondApprover: true,
    preparers: ['a'],
    approvers: ['b'],
    csv: 'semicolon',
  },
  people: [
    { personId: 'a', name: 'Ana Costa' },
    { personId: 'b', name: 'Ben Okafor' },
  ],
  fromPeople: false,
  keepsBank: true,
  canEdit: true,
};

describe('P7 and P8, how payroll is run', () => {
  it('draws every setting on one page', async () => {
    const { container } = render(<screens.Settings load={ready(settings)} />);
    expect(screen.getAllByText('Ana Costa').length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('offers Save once a setting has changed, and sends every setting', async () => {
    const onAct = vi.fn(() => Promise.resolve({ ok: true as const, data: null }));
    render(<screens.Settings load={ready(settings)} onAct={onAct} />);
    expect(screen.queryByText('Unsaved changes')).toBeNull();
    fireEvent.click(screen.getByRole('switch'));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onAct).toHaveBeenCalledWith('SavePayrollSettings', {
        input: { ...settings.settings, secondApprover: false },
      });
    });
  });

  it('lists the pay items with the code a provider knows each by', async () => {
    const { container } = render(<screens.Items load={ready({ items, canEdit: true })} />);
    expect(screen.getByText('9100')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});
