import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import manifest from '../public/routes.json';
import * as screens from './index';
import { axeViolations } from './test/axe';
import type {
  BandsData,
  ComponentsData,
  CycleData,
  CyclesData,
  Options,
  OverviewData,
  PeopleData,
  PersonData,
  Proposal,
  RequestsData,
  Row,
  SettingsData,
  SheetRow,
  Totals,
} from './types';

const ready = <T,>(data: T) => ({ status: 'ready' as const, data });
const routes = new Set(manifest.routes.map((r) => r.path));
const done = () => vi.fn(() => Promise.resolve({ ok: true as const, data: null }));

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

  it('opens every place on a role named for the module', () => {
    // The shell holds every module's roles in one record: a bare "manager" would be another's.
    const keys = [...manifest.sections, ...manifest.settings].flatMap((p) => p.for);
    expect(keys.filter((k) => !k.startsWith('compensation'))).toEqual([]);
  });
});

const options: Options = {
  department: [{ value: 'Engineering', label: 'Engineering', count: 2 }],
  location: [],
  entity: [],
  manager: [],
  grade: [{ value: 'L3', label: 'L3', count: 1 }],
  currency: [{ value: 'EUR', label: 'EUR', count: 2 }],
  zone: [],
  tier: [],
  check: [],
};

const ada: Row = {
  personId: 'a',
  name: 'Ada Example',
  department: 'Engineering',
  location: 'Berlin',
  entity: null,
  managerId: 'm',
  manager: 'Mo Lead',
  start: '2024-01-01',
  end: null,
  grade: 'L3',
  excluded: false,
  currency: 'EUR',
  basis: 'year',
  amountMinor: 6_000_000,
  yearMinor: 6_000_000,
  since: '2026-01-01',
  band: { minMinor: 5_000_000, midMinor: 6_500_000, maxMinor: 8_000_000 },
  compa: '0.92',
  rangePct: '33.33',
  zone: 'low',
  rating: { score: '4.20', tier: 'high', periodTo: '2026-06-30' },
  targetMinor: 6_600_000,
  lastChange: { on: '2026-01-01', pct: '5.00', reason: 'merit' },
  upcoming: null,
  checks: [],
  source: 'compensation',
};

const ben: Row = {
  ...ada,
  personId: 'b',
  name: 'Ben Example',
  grade: null,
  currency: null,
  basis: null,
  amountMinor: null,
  yearMinor: null,
  since: null,
  band: null,
  compa: null,
  rangePct: null,
  zone: null,
  rating: null,
  targetMinor: null,
  lastChange: null,
  checks: ['no_pay'],
};

const totals: Totals = {
  currency: 'EUR',
  people: 1,
  yearMinor: 6_000_000,
  targetMinor: 6_600_000,
  compa: '0.92',
};

const people: PeopleData = {
  views: { all: 2, no_pay: 1, out_of_band: 0, changed: 1, upcoming: 0 },
  groups: [{ key: '', label: null, rows: [ada, ben], totals: [totals] }],
  next: null,
  totals: [totals],
  allTotals: [totals],
  options,
  count: { shown: 2, all: 2 },
  canEdit: true,
  fromPeople: false,
  currency: 'EUR',
};

describe('C2, everybody’s pay', () => {
  it('links each person to their page and flags who has no pay', async () => {
    const { container } = render(<screens.People load={ready(people)} />);
    expect(screen.getByRole('link', { name: 'Ada Example' }).getAttribute('href')).toBe(
      '/compensation/people/a',
    );
    expect(screen.getAllByText('No pay set').length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Add a person' })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('adds nobody where they come from People', () => {
    render(<screens.People load={ready({ ...people, fromPeople: true })} />);
    expect(screen.queryByRole('button', { name: 'Add a person' })).toBeNull();
  });
});

const person: PersonData = {
  row: ada,
  employee: {
    personId: 'a',
    name: 'Ada Example',
    email: 'ada@example.com',
    department: 'Engineering',
    location: 'Berlin',
    entity: null,
    managerId: 'm',
    manager: 'Mo Lead',
    start: '2024-01-01',
    end: null,
    grade: 'L3',
    excluded: false,
    source: 'compensation',
  },
  history: [
    {
      pay: {
        id: 'p2',
        amountMinor: 6_000_000,
        currency: 'EUR',
        basis: 'year',
        weeklyHours: '40',
        effectiveFrom: '2026-01-01',
        reason: 'merit',
        note: 'Annual review',
        cycleId: null,
        source: 'compensation',
        byName: 'Mo Lead',
        at: '2025-12-10T10:00:00Z',
      },
      superseded: false,
      deltaMinor: 285_714,
      pct: '5.00',
      yearMinor: 6_000_000,
    },
    {
      pay: {
        id: 'p1',
        amountMinor: 5_714_286,
        currency: 'EUR',
        basis: 'year',
        weeklyHours: '40',
        effectiveFrom: '2024-01-01',
        reason: 'hire',
        note: null,
        cycleId: null,
        source: 'compensation',
        byName: null,
        at: '2024-01-01T10:00:00Z',
      },
      superseded: false,
      deltaMinor: null,
      pct: null,
      yearMinor: 5_714_286,
    },
  ],
  recurring: [],
  awards: [],
  ratings: [
    {
      id: 'r1',
      score: '4.20',
      scaleMin: 1,
      scaleMax: 5,
      tier: 'high',
      periodTo: '2026-06-30',
      source: 'performance',
      superseded: false,
    },
  ],
  currency: 'EUR',
  weeklyHours: '40',
  components: [],
  pending: [],
  choices: { grades: ['L3'], departments: ['Engineering'], locations: ['Berlin'], entities: [] },
  canEdit: true,
  canRequest: false,
};

describe('C3, one person’s pay', () => {
  it('shows the history with the score a review reads it against', async () => {
    const { container } = render(<screens.Person load={ready(person)} />);
    expect(screen.getByText('Annual review')).toBeTruthy();
    expect(screen.getByText('In force')).toBeTruthy();
    expect(screen.getAllByText('Performance').length).toBeGreaterThan(0);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('records a change of pay as a new dated amount', async () => {
    const onAct = done();
    render(<screens.Person load={ready(person)} onAct={onAct} />);
    fireEvent.click(screen.getByRole('button', { name: 'Change pay' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Amount'), { target: { value: '63000' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onAct).toHaveBeenCalledWith(
        'SetCompensationPay',
        expect.objectContaining({
          personId: 'a',
          input: expect.objectContaining({
            amountMinor: 6_300_000,
            currency: 'EUR',
            basis: 'year',
            reason: 'merit',
            supersedes: null,
          }) as unknown,
        }),
      );
    });
  });

  it('shows an employee their own pay without the notes or a way to change it', () => {
    const {
      components: _c,
      pending: _p,
      choices: _h,
      canEdit: _e,
      canRequest: _r,
      ...own
    } = person;
    render(<screens.Me load={ready(own)} />);
    expect(screen.getByText('My pay')).toBeTruthy();
    expect(screen.queryByText('Annual review')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change pay' })).toBeNull();
  });
});

const proposal: Proposal = {
  id: 'pr1',
  cycleId: 'c1',
  personId: 'a',
  amountMinor: 6_300_000,
  currency: 'EUR',
  yearMinor: 6_300_000,
  pct: '5.00',
  compaAfter: '0.97',
  zoneAfter: 'middle',
  grade: null,
  awardMinor: null,
  awardTypeKey: null,
  reason: 'merit',
  note: null,
  state: 'submitted',
  awaiting: 'm',
  awaitingName: 'Mo Lead',
  proposerId: 'x',
  proposerName: 'Xi Manager',
  effectiveFrom: null,
  checks: [],
  trail: [{ act: 'submitted', at: '2026-12-01T09:00:00Z', note: null, name: 'Xi Manager' }],
  updatedAt: '2026-12-01T09:00:00Z',
};

const sheet: readonly SheetRow[] = [
  { ...ada, range: { min: '5', max: '8' }, proposal, acts: ['approve', 'return'] },
  {
    ...ada,
    personId: 'c',
    name: 'Cy Example',
    range: { min: '2', max: '4' },
    proposal: null,
    acts: [],
    canPropose: true,
  },
];

const cycle: CycleData = {
  cycle: {
    id: 'c1',
    name: 'Annual review 2027',
    state: 'open',
    effectiveFrom: '2027-01-01',
    cutoff: '2026-09-30',
    dueOn: '2026-12-31',
    departments: [],
    locations: [],
    added: [],
    removed: [],
    budget: { kind: 'percent', percent: '4', hard: false },
    trail: [],
  },
  acts: ['close', 'cancel'],
  phase: 'open',
  views: { all: 2, todo: 1, for_me: 1, submitted: 1, approved: 0, flagged: 0 },
  groups: [{ key: '', label: null, rows: sheet, totals: [totals] }],
  next: null,
  totals: [totals],
  options,
  count: { shown: 2, all: 2 },
  progress: { people: 2, proposed: 1, submitted: 1, approved: 0 },
  budget: [
    {
      currency: 'EUR',
      people: 2,
      proposed: 1,
      baseMinor: 12_000_000,
      budgetMinor: 480_000,
      spentMinor: 300_000,
      awardsMinor: 0,
      leftMinor: 180_000,
      over: false,
    },
  ],
  hard: false,
  awards: [],
  grades: ['L3'],
  canEdit: true,
  choices: { departments: ['Engineering'], locations: ['Berlin'] },
  currency: 'EUR',
  today: '2026-12-21',
};

describe('C4 and C5, a review cycle', () => {
  it('lists the cycles and what waits in each', async () => {
    const cycles: CyclesData = {
      cycles: [
        {
          id: 'c1',
          name: 'Annual review 2027',
          state: 'open',
          effectiveFrom: '2027-01-01',
          dueOn: null,
          waiting: 3,
          forMe: 1,
        },
      ],
      canEdit: true,
      today: '2026-12-21',
    };
    const { container } = render(<screens.Cycles load={ready(cycles)} />);
    expect(screen.getByRole('link', { name: 'Annual review 2027' }).getAttribute('href')).toBe(
      '/compensation/cycles/c1',
    );
    expect(screen.getByText('3, 1 for you')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows the score, the guideline and the budget beside each proposal', async () => {
    const { container } = render(<screens.Cycle load={ready(cycle)} />);
    expect(screen.getAllByText('4.20').length).toBeGreaterThan(0);
    expect(screen.getByText('5–8%')).toBeTruthy();
    expect(screen.getByText('Waiting for Mo Lead')).toBeTruthy();
    expect(screen.getByText(/of €4,800\.00, €1,800\.00 left/u)).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('proposes an increase as a percentage of what they are paid now', async () => {
    const onAct = done();
    render(<screens.Cycle load={ready(cycle)} onAct={onAct} />);
    fireEvent.click(screen.getByText('Cy Example'));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByLabelText('Increase'), { target: { value: '3' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Submit' }));
    await waitFor(() => {
      expect(onAct).toHaveBeenCalledWith('ProposeCompensation', {
        id: 'c1',
        input: expect.objectContaining({
          personId: 'c',
          amountMinor: 6_180_000,
          reason: 'merit',
          submit: true,
        }) as unknown,
      });
    });
  });

  it('lists the requests made outside a cycle, and who each waits for', async () => {
    const requests: RequestsData = {
      rows: [
        {
          ...ada,
          range: null,
          proposal: { ...proposal, cycleId: null, effectiveFrom: '2027-02-01' },
          acts: [],
        },
      ],
      views: { open: 1, done: 0 },
      reports: [],
      awards: [],
      grades: [],
      canRequest: true,
      today: '2026-12-21',
    };
    const { container } = render(<screens.Requests load={ready(requests)} />);
    expect(screen.getByText('Waiting for Mo Lead')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Ask for a pay change' })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });
});

describe('C1, C7, C9 and C10', () => {
  it('leads from the overview to everybody’s pay and to who needs a look', async () => {
    const overview: OverviewData = {
      people: 2,
      totals: [totals],
      counts: { no_pay: 1, attention: 1, changed: 1, upcoming: 0, unrated: 1 },
      zones: { below: 0, low: 1, middle: 0, high: 0, above: 0 },
      currency: 'EUR',
      departments: [{ name: 'Engineering', people: 2, yearMinor: 6_000_000 }],
      attention: [{ ...ben, lastChange: null, upcoming: null }],
      changed: [ada],
      upcoming: [],
      cycles: [],
      requests: 0,
      canEdit: true,
      today: '2026-12-21',
    };
    const { container } = render(<screens.Overview load={ready(overview)} />);
    expect(screen.getByRole('link', { name: 'Set it' }).getAttribute('href')).toBe(
      '/compensation/people?view=no_pay',
    );
    expect(screen.getByRole('link', { name: 'Ben Example' }).getAttribute('href')).toBe(
      '/compensation/people/b',
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lists the bands and says which grade has people and none', async () => {
    const bands: BandsData = {
      bands: [
        {
          id: 'b1',
          grade: 'L3',
          currency: 'EUR',
          location: null,
          minMinor: 5_000_000,
          midMinor: 6_500_000,
          maxMinor: 8_000_000,
          effectiveFrom: '2026-01-01',
          source: 'compensation',
          people: 1,
          zones: { below: 0, low: 1, middle: 0, high: 0, above: 0 },
        },
      ],
      upcoming: [],
      unbanded: ['L4'],
      choices: { grades: ['L3', 'L4'], locations: ['Berlin'], currencies: ['EUR'] },
      currency: 'EUR',
      today: '2026-12-21',
      canEdit: true,
    };
    const { container } = render(<screens.Bands load={ready(bands)} />);
    expect(screen.getByText('1 grade has people and no band')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Add one for L4' })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  const settings: SettingsData = {
    settings: {
      currency: 'EUR',
      weeklyHours: '40',
      partners: ['m'],
      managersSeeTeam: false,
      employeesSeeOwn: true,
      cuts: [33.34, 66.67],
      csv: 'comma',
    },
    partners: [{ personId: 'm', name: 'Mo Lead' }],
    canEdit: true,
  };

  it('offers Save once a setting has changed, and sends every setting', async () => {
    const onAct = done();
    const { container } = render(<screens.Settings load={ready(settings)} onAct={onAct} />);
    expect(await axeViolations(container)).toEqual([]);
    fireEvent.click(screen.getByRole('switch', { name: 'Managers see their team’s pay' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => {
      expect(onAct).toHaveBeenCalledWith('SaveCompensationSettings', {
        input: { ...settings.settings, managersSeeTeam: true },
      });
    });
  });

  it('lists the components pay is made of beside the base', async () => {
    const components: ComponentsData = {
      components: [
        {
          key: 'target_bonus',
          name: 'Target bonus',
          frequency: 'recurring',
          category: 'bonus',
          unit: 'percent',
          active: true,
          people: 4,
        },
      ],
      categories: ['bonus', 'commission', 'allowance', 'equity', 'benefit', 'other'],
      canEdit: true,
    };
    const { container } = render(<screens.Components load={ready(components)} />);
    expect(screen.getByText('Target bonus')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });
});
