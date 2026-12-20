import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import manifest from '../public/routes.json';
import * as screens from './index';
import { minorOf } from './shared';
import { axeViolations } from './test/axe';
import type { EmployeesData, OverviewData, Period, Row, RunData, Totals } from './types';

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
