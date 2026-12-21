import { describe, expect, it } from 'vitest';

import {
  approve,
  budgetUse,
  cycleActs,
  DEFAULT_MATRIX,
  eligible,
  mayPropose,
  moveCycle,
  nextApprover,
  OFFICE,
  proposalActs,
  proposalChecks,
  sendBack,
  submit,
  suggest,
  within,
  type Candidate,
  type Cycle,
  type Proposal,
  type Who,
} from './cycle.js';

const cycle = (over: Partial<Cycle> = {}): Cycle => ({
  id: 'c1',
  name: 'Annual review 2027',
  state: 'draft',
  effectiveFrom: '2027-01-01',
  cutoff: '2026-10-01',
  dueOn: null,
  departments: [],
  locations: [],
  added: [],
  removed: [],
  budget: { kind: 'percent', percent: '4', hard: false },
  matrix: DEFAULT_MATRIX,
  cuts: [33.34, 66.67],
  trail: [],
  createdBy: 'u',
  createdAt: '2026-11-01T00:00:00.000Z',
  ...over,
});

const person = (over: Partial<Candidate> = {}): Candidate => ({
  personId: 'p',
  start: '2025-03-01',
  end: null,
  excluded: false,
  department: 'Sales',
  location: 'Lisbon',
  paid: true,
  ...over,
});

describe('a cycle', () => {
  it('takes whoever was employed by its cut-off, is paid, and is not leaving', () => {
    expect(eligible(cycle(), person())).toBe(true);
    expect(eligible(cycle(), person({ start: '2026-11-15' }))).toBe(false);
    expect(eligible(cycle(), person({ start: null }))).toBe(false);
    expect(eligible(cycle(), person({ paid: false }))).toBe(false);
    expect(eligible(cycle(), person({ excluded: true }))).toBe(false);
    expect(eligible(cycle(), person({ end: '2027-03-31' }))).toBe(false);
  });

  it('is narrowed to departments and locations, and adjusted by hand', () => {
    const sales = cycle({ departments: ['Sales'], locations: ['Berlin'] });
    expect(eligible(sales, person())).toBe(false);
    expect(eligible(sales, person({ location: 'Berlin' }))).toBe(true);
    // Added by hand: in, whatever the rules say, unless they are gone or unpaid.
    const added = cycle({ added: ['p'] });
    expect(eligible(added, person({ start: '2026-11-15' }))).toBe(true);
    expect(eligible(added, person({ end: '2027-03-31' }))).toBe(true);
    expect(eligible(added, person({ end: '2026-12-15' }))).toBe(false);
    expect(eligible(added, person({ paid: false }))).toBe(false);
    expect(eligible(cycle({ removed: ['p'] }), person())).toBe(false);
  });

  it('moves draft, open, review, approved, applied, and can be cancelled until applied', () => {
    expect(cycleActs('draft')).toEqual(['open', 'cancel']);
    expect(cycleActs('open')).toEqual(['close', 'cancel']);
    expect(cycleActs('review')).toEqual(['reopen', 'approve', 'cancel']);
    expect(cycleActs('approved')).toEqual(['apply', 'cancel']);
    expect(cycleActs('applied')).toEqual([]);
    const facts = { eligible: 3, waiting: 0 };
    expect(moveCycle(cycle(), 'open', facts)).toEqual({ ok: true, value: 'open' });
    expect(moveCycle(cycle(), 'apply', facts).ok).toBe(false);
    expect(moveCycle(cycle(), 'open', { eligible: 0, waiting: 0 }).ok).toBe(false);
    // Nothing is approved over somebody's head while a proposal waits.
    expect(moveCycle(cycle({ state: 'review' }), 'approve', { eligible: 3, waiting: 2 }).ok).toBe(
      false,
    );
    expect(moveCycle(cycle({ state: 'review' }), 'approve', facts)).toEqual({
      ok: true,
      value: 'approved',
    });
  });
});

describe('guidelines', () => {
  it('suggest more for a higher score and for pay lower in its band', () => {
    expect(suggest(DEFAULT_MATRIX, 'high', 'below')).toEqual({ min: '6', max: '10' });
    expect(suggest(DEFAULT_MATRIX, 'low', 'above')).toEqual({ min: '0', max: '0' });
    // No score, no band: the middle of each.
    expect(suggest(DEFAULT_MATRIX, null, null)).toEqual(suggest(DEFAULT_MATRIX, 'mid', 'middle'));
    expect(within({ min: '2', max: '4' }, '4.00')).toBe(true);
    expect(within({ min: '2', max: '4' }, '4.01')).toBe(false);
  });
});

describe('a budget', () => {
  const lines = [
    { currency: 'EUR', yearMinor: 6_000_000, proposedYearMinor: 6_300_000, awardMinor: 0 },
    { currency: 'EUR', yearMinor: 4_000_000, proposedYearMinor: null, awardMinor: 100_000 },
    { currency: 'USD', yearMinor: 9_000_000, proposedYearMinor: 9_450_000, awardMinor: 0 },
  ];

  it('is a share of the eligible pay, spent by the raises, one currency at a time', () => {
    expect(budgetUse({ kind: 'percent', percent: '4', hard: false }, lines)).toEqual([
      {
        currency: 'EUR',
        people: 2,
        proposed: 1,
        baseMinor: 10_000_000,
        budgetMinor: 400_000,
        spentMinor: 300_000,
        awardsMinor: 100_000,
        leftMinor: 100_000,
        over: false,
      },
      {
        currency: 'USD',
        people: 1,
        proposed: 1,
        baseMinor: 9_000_000,
        budgetMinor: 360_000,
        spentMinor: 450_000,
        awardsMinor: 0,
        leftMinor: -90_000,
        over: true,
      },
    ]);
  });

  it('as an amount, gives each manager the share their people’s pay is of everybody’s', () => {
    const budget = {
      kind: 'amounts' as const,
      amounts: [{ currency: 'EUR', amountMinor: 500_000 }],
      hard: true,
    };
    const mine = budgetUse(budget, lines.slice(0, 1), lines);
    expect(mine).toEqual([
      expect.objectContaining({
        currency: 'EUR',
        budgetMinor: 300_000,
        spentMinor: 300_000,
        leftMinor: 0,
        over: false,
      }),
    ]);
    // A currency the budget does not name has none: spending is counted, nothing is over.
    expect(budgetUse(budget, lines).find((u) => u.currency === 'USD')).toMatchObject({
      budgetMinor: null,
      leftMinor: null,
      over: false,
    });
    expect(budgetUse({ kind: 'none' }, lines)[0]).toMatchObject({ budgetMinor: null, over: false });
  });
});

const proposal = (over: Partial<Proposal> = {}): Proposal => ({
  id: 'x',
  cycleId: 'c1',
  personId: 'ada',
  proposerId: 'bob',
  amountMinor: 6_300_000,
  currency: 'EUR',
  basis: 'year',
  weeklyHours: '40',
  grade: null,
  awardMinor: null,
  awardTypeKey: null,
  reason: 'merit',
  note: null,
  state: 'draft',
  awaiting: null,
  effectiveFrom: null,
  trail: [],
  createdAt: '2026-11-02T00:00:00.000Z',
  updatedAt: '2026-11-02T00:00:00.000Z',
  ...over,
});

const AT = '2026-11-03T00:00:00.000Z';
// Ada reports to Bob, Bob to Cy, Cy to nobody.
const CHAIN = ['bob', 'cy'];
const bob: Who = { accountId: 'u-bob', personId: 'bob', office: false };
const cy: Who = { accountId: 'u-cy', personId: 'cy', office: false };
const hr: Who = { accountId: 'u-hr', personId: 'hana', office: true };

describe('a proposal', () => {
  it('is made by the direct manager or the office, nobody else', () => {
    expect(mayPropose(bob, CHAIN)).toBe(true);
    expect(mayPropose(cy, CHAIN)).toBe(false);
    expect(mayPropose(hr, CHAIN)).toBe(true);
    expect(mayPropose({ accountId: 'u', personId: 'ada', office: false }, CHAIN)).toBe(false);
  });

  it('climbs the management chain, then waits for the office', () => {
    expect(nextApprover(CHAIN, 'bob')).toBe('cy');
    expect(nextApprover(CHAIN, 'cy')).toBe(OFFICE);
    // Proposed by somebody outside the chain: the office decides.
    expect(nextApprover(CHAIN, 'hana')).toBe(OFFICE);
    expect(nextApprover([], null)).toBe(OFFICE);

    const sent = submit(proposal(), bob, CHAIN, AT);
    expect([sent.state, sent.awaiting]).toEqual(['submitted', 'cy']);
    const up = approve(sent, cy, CHAIN, AT);
    expect([up.state, up.awaiting]).toEqual(['submitted', OFFICE]);
    const done = approve(up, hr, CHAIN, AT);
    expect([done.state, done.awaiting]).toEqual(['approved', null]);
    expect(done.trail.map((t) => [t.act, t.personId])).toEqual([
      ['submitted', 'bob'],
      ['approved', 'cy'],
      ['approved', 'hana'],
    ]);
    // The office can end it at any step.
    expect(approve(sent, hr, CHAIN, AT).state).toBe('approved');
  });

  it('comes back with a reason and can be sent again', () => {
    const back = sendBack(submit(proposal(), bob, CHAIN, AT), cy, AT, 'Too high for the band');
    expect([back.state, back.awaiting, back.trail.at(-1)?.note]).toEqual([
      'returned',
      null,
      'Too high for the band',
    ]);
    expect(submit(back, bob, CHAIN, AT).awaiting).toBe('cy');
  });

  it('offers each person only what is theirs to do', () => {
    const draft = proposal();
    const sent = submit(draft, bob, CHAIN, AT);
    expect(proposalActs(draft, bob, 'open')).toEqual(['edit', 'submit', 'withdraw']);
    expect(proposalActs(draft, cy, 'open')).toEqual([]);
    expect(proposalActs(sent, bob, 'open')).toEqual(['withdraw']);
    expect(proposalActs(sent, cy, 'open')).toEqual(['edit', 'approve', 'return']);
    expect(proposalActs(sent, hr, 'open')).toEqual(['edit', 'approve', 'return', 'withdraw']);
    // Proposing is closed: managers finish approving, only the office changes anything.
    expect(proposalActs(draft, bob, 'review')).toEqual([]);
    expect(proposalActs(draft, hr, 'review')).toEqual(['edit', 'submit', 'withdraw']);
    expect(proposalActs(sent, cy, 'review')).toEqual(['approve', 'return']);
    expect(proposalActs(sent, hr, 'closed')).toEqual([]);
    expect(proposalActs(approve(sent, hr, CHAIN, AT), hr, 'open')).toEqual(['edit', 'return']);
  });

  it('is checked against the guideline and the band, and needs a note outside them', () => {
    const range = { min: '2', max: '4' };
    expect(proposalChecks({ pct: '3.00', range, zoneAfter: 'middle', note: null })).toEqual([]);
    expect(proposalChecks({ pct: '6.00', range, zoneAfter: 'above', note: null })).toEqual([
      'outside_guideline',
      'above_band',
      'needs_note',
    ]);
    expect(
      proposalChecks({ pct: '6.00', range, zoneAfter: 'high', note: 'Counter-offer' }),
    ).toEqual(['outside_guideline']);
    expect(proposalChecks({ pct: '-2.00', range: null, zoneAfter: 'below', note: ' ' })).toEqual([
      'decrease',
      'below_band',
      'needs_note',
    ]);
    // No change proposed is not outside anything.
    expect(proposalChecks({ pct: '0.00', range, zoneAfter: null, note: null })).toEqual([]);
  });
});
