import { Decimal } from 'decimal.js';
import { err, failure, ok, type Result } from '@kithena/domain-kit';

import type { Day } from './calendar.js';
import { THIRDS, ZONES, type Basis, type Cuts, type Reason, type Tier, type Zone } from './pay.js';

/**
 * A review cycle and the proposals in it (PRD §5, §6): who is in, what the
 * guideline suggests, what the budget comes to, and the chain a proposal
 * climbs. Pure: the caller says who is acting and when.
 */

// ────────────────────────────────────────────────────────────── guidelines

/** The lowest and highest increase suggested, in percent. */
export interface Range {
  readonly min: string;
  readonly max: string;
}

type MatrixRow = Tier | 'unrated';
type MatrixColumn = Zone | 'none';
/** Score by position in the band: `unrated` and `none` are who has no score or no band. */
export type Matrix = Readonly<Record<MatrixRow, Readonly<Record<MatrixColumn, Range>>>>;

const row = (...cells: readonly (readonly [string, string])[]): Record<MatrixColumn, Range> => {
  const out = {} as Record<MatrixColumn, Range>;
  ZONES.forEach((zone, i) => {
    const [min, max] = cells[i] ?? ['0', '0'];
    out[zone] = { min, max };
  });
  // No band: the middle of the row.
  out.none = out.middle;
  return out;
};

const MID = row(['4', '6'], ['3', '5'], ['2', '4'], ['1', '3'], ['0', '2']);
export const DEFAULT_MATRIX: Matrix = {
  high: row(['6', '10'], ['5', '8'], ['4', '6'], ['3', '5'], ['0', '3']),
  mid: MID,
  low: row(['0', '2'], ['0', '1'], ['0', '1'], ['0', '0'], ['0', '0']),
  // No score: as a middling one.
  unrated: MID,
};

export const suggest = (matrix: Matrix, tier: Tier | null, zone: Zone | null): Range =>
  matrix[tier ?? 'unrated'][zone ?? 'none'];

export const within = (range: Range, pct: string): boolean =>
  new Decimal(pct).gte(range.min) && new Decimal(pct).lte(range.max);

// ────────────────────────────────────────────────────────────────── cycle

export const CYCLE_STATES = [
  'draft',
  'open',
  'review',
  'approved',
  'applied',
  'cancelled',
] as const;
export type CycleState = (typeof CYCLE_STATES)[number];

export type Budget =
  | { readonly kind: 'none' }
  /** A share of the eligible people's pay for a year. */
  | { readonly kind: 'percent'; readonly percent: string; readonly hard: boolean }
  | {
      readonly kind: 'amounts';
      readonly amounts: readonly { readonly currency: string; readonly amountMinor: number }[];
      readonly hard: boolean;
    };

export interface Cycle {
  readonly id: string;
  readonly name: string;
  readonly state: CycleState;
  /** The day its changes take effect. */
  readonly effectiveFrom: Day;
  /** Employed on or before this day to be in it. */
  readonly cutoff: Day;
  /** The day proposals are due; null when none is set. */
  readonly dueOn: Day | null;
  /** Narrowed to these, by name; none means everybody. */
  readonly departments: readonly string[];
  readonly locations: readonly string[];
  /** Person ids put in or taken out by hand. */
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly budget: Budget;
  readonly matrix: Matrix;
  readonly cuts: Cuts;
  readonly trail: readonly {
    readonly from: CycleState | null;
    readonly to: CycleState;
    readonly by: string;
    readonly at: string;
    readonly reason: string | null;
  }[];
  readonly createdBy: string;
  readonly createdAt: string;
}

export const NEW_CYCLE = { matrix: DEFAULT_MATRIX, cuts: THIRDS } as const;

export interface Candidate {
  readonly personId: string;
  readonly start: Day | null;
  readonly end: Day | null;
  readonly excluded: boolean;
  readonly department: string | null;
  readonly location: string | null;
  /** Has base pay on the cycle's day: there is something to raise. */
  readonly paid: boolean;
}

export function eligible(
  cycle: Pick<
    Cycle,
    'effectiveFrom' | 'cutoff' | 'departments' | 'locations' | 'added' | 'removed'
  >,
  c: Candidate,
): boolean {
  if (cycle.removed.includes(c.personId) || c.excluded || !c.paid) return false;
  // Gone before it takes effect: nobody's raise.
  if (c.end !== null && c.end < cycle.effectiveFrom) return false;
  if (cycle.added.includes(c.personId)) return true;
  if (c.end !== null) return false;
  if (c.start === null || c.start > cycle.cutoff) return false;
  if (cycle.departments.length > 0 && !cycle.departments.includes(c.department ?? '')) return false;
  if (cycle.locations.length > 0 && !cycle.locations.includes(c.location ?? '')) return false;
  return true;
}

export type CycleAct = 'open' | 'close' | 'reopen' | 'approve' | 'apply' | 'cancel';

const MOVES: Readonly<
  Record<CycleAct, { readonly from: readonly CycleState[]; readonly to: CycleState }>
> = {
  open: { from: ['draft'], to: 'open' },
  close: { from: ['open'], to: 'review' },
  reopen: { from: ['review'], to: 'open' },
  approve: { from: ['review'], to: 'approved' },
  apply: { from: ['approved'], to: 'applied' },
  cancel: { from: ['draft', 'open', 'review', 'approved'], to: 'cancelled' },
};

/** What can be done to a cycle as it stands: the buttons a screen shows. */
export const cycleActs = (state: CycleState): CycleAct[] =>
  (Object.keys(MOVES) as CycleAct[]).filter((act) => MOVES[act].from.includes(state));

export function moveCycle(
  cycle: Pick<Cycle, 'state'>,
  act: CycleAct,
  facts: { readonly eligible: number; readonly waiting: number },
): Result<CycleState> {
  if (!MOVES[act].from.includes(cycle.state))
    return err(failure('INVALID', `A cycle that is ${cycle.state} cannot be moved this way`));
  if (act === 'open' && facts.eligible === 0)
    return err(failure('INVALID', 'Nobody is eligible for this cycle yet'));
  if (act === 'approve' && facts.waiting > 0)
    return err(
      failure(
        'INVALID',
        `${String(facts.waiting)} proposal${facts.waiting === 1 ? '' : 's'} still wait${facts.waiting === 1 ? 's' : ''} for a decision`,
      ),
    );
  return ok(MOVES[act].to);
}

// ───────────────────────────────────────────────────────────────── budget

/** One person in a budget: a year of their pay now, and as proposed (null: nothing proposed). */
export interface Line {
  readonly currency: string;
  readonly yearMinor: number | null;
  readonly proposedYearMinor: number | null;
  readonly awardMinor: number;
}

export interface BudgetUse {
  readonly currency: string;
  readonly people: number;
  /** How many have a proposal. */
  readonly proposed: number;
  /** A year of everybody's pay as it stands. */
  readonly baseMinor: number;
  /** Null: no budget in this currency. */
  readonly budgetMinor: number | null;
  /** The raises proposed, a year of each. */
  readonly spentMinor: number;
  /** One-time awards: counted, never against the budget. */
  readonly awardsMinor: number;
  readonly leftMinor: number | null;
  readonly over: boolean;
}

const baseOf = (lines: readonly Line[], currency: string): number =>
  lines.reduce((sum, l) => sum + (l.currency === currency ? (l.yearMinor ?? 0) : 0), 0);

/**
 * What `lines` may spend and have spent, a currency at a time. `of` is
 * everybody in the cycle when `lines` are one manager's people: an amount is
 * shared in proportion to pay (PRD §5).
 */
export function budgetUse(
  budget: Budget,
  lines: readonly Line[],
  of: readonly Line[] = lines,
): BudgetUse[] {
  const currencies = [...new Set(lines.map((l) => l.currency))];
  return currencies
    .map((currency) => {
      const mine = lines.filter((l) => l.currency === currency);
      const baseMinor = baseOf(mine, currency);
      const whole = baseOf(of, currency);
      const named =
        budget.kind === 'amounts'
          ? (budget.amounts.find((a) => a.currency === currency)?.amountMinor ?? null)
          : null;
      const budgetMinor =
        budget.kind === 'percent'
          ? new Decimal(baseMinor).times(budget.percent).div(100).toDecimalPlaces(0).toNumber()
          : named === null || whole === 0
            ? null
            : new Decimal(named).times(baseMinor).div(whole).toDecimalPlaces(0).toNumber();
      const spentMinor = mine.reduce(
        (sum, l) =>
          sum +
          (l.proposedYearMinor === null || l.yearMinor === null
            ? 0
            : l.proposedYearMinor - l.yearMinor),
        0,
      );
      return {
        currency,
        people: mine.length,
        proposed: mine.filter((l) => l.proposedYearMinor !== null).length,
        baseMinor,
        budgetMinor,
        spentMinor,
        awardsMinor: mine.reduce((sum, l) => sum + l.awardMinor, 0),
        leftMinor: budgetMinor === null ? null : budgetMinor - spentMinor,
        over: budgetMinor !== null && spentMinor > budgetMinor,
      };
    })
    .sort((a, b) => b.people - a.people || a.currency.localeCompare(b.currency));
}

// ────────────────────────────────────────────────────────────── proposals

export const PROPOSAL_STATES = [
  'draft',
  'submitted',
  'approved',
  'returned',
  'withdrawn',
  'applied',
] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

/** Who a proposal waits for once the managers above have approved: an administrator or a partner. */
export const OFFICE = 'office';

export interface Proposal {
  readonly id: string;
  /** Null: a request outside a cycle, with its own day. */
  readonly cycleId: string | null;
  readonly personId: string;
  /** The person who proposed; null for somebody in the office with no employee record. */
  readonly proposerId: string | null;
  /** The base pay proposed, quoted as the person's pay is. */
  readonly amountMinor: number;
  readonly currency: string;
  readonly basis: Basis;
  readonly weeklyHours: string | null;
  /** A new grade: a promotion. Null leaves it. */
  readonly grade: string | null;
  readonly awardMinor: number | null;
  readonly awardTypeKey: string | null;
  readonly reason: Reason;
  readonly note: string | null;
  readonly state: ProposalState;
  /** A person id, or `OFFICE`; null when it waits for nobody. */
  readonly awaiting: string | null;
  readonly effectiveFrom: Day | null;
  readonly trail: readonly {
    readonly act: 'submitted' | 'approved' | 'returned' | 'withdrawn' | 'changed' | 'applied';
    readonly by: string;
    readonly personId: string | null;
    readonly at: string;
    readonly note: string | null;
  }[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Who is acting: `office` is an administrator or a partner. */
export interface Who {
  readonly accountId: string;
  readonly personId: string | null;
  readonly office: boolean;
}

/** The direct manager, or the office. `chain` is the managers above the person, nearest first. */
export const mayPropose = (who: Who, chain: readonly string[]): boolean =>
  who.office || (who.personId !== null && chain[0] === who.personId);

/** Whoever is above `after` in the chain; the office above the last, and for anybody outside it. */
export function nextApprover(chain: readonly string[], after: string | null): string {
  const at = after === null ? -1 : chain.indexOf(after);
  return at === -1 ? OFFICE : (chain[at + 1] ?? OFFICE);
}

export type ProposalAct = 'edit' | 'submit' | 'approve' | 'return' | 'withdraw';

/**
 * `open`: managers propose and approve. `review`: proposing is over, approvals
 * finish and only the office changes anything. `closed`: nothing moves.
 */
export type Phase = 'open' | 'review' | 'closed';

export function proposalActs(p: Proposal, who: Who, phase: Phase): ProposalAct[] {
  if (phase === 'closed') return [];
  const mine = who.personId !== null && p.proposerId === who.personId;
  const author = who.office || (mine && phase === 'open');
  const decider = who.office || (who.personId !== null && p.awaiting === who.personId);
  switch (p.state) {
    case 'draft':
    case 'returned':
      return author ? ['edit', 'submit', 'withdraw'] : [];
    case 'submitted':
      return [
        ...(decider ? (phase === 'open' || who.office ? (['edit'] as const) : []) : []),
        ...(decider ? (['approve', 'return'] as const) : []),
        ...(who.office || (mine && phase === 'open') ? (['withdraw'] as const) : []),
      ];
    case 'approved':
      return who.office ? ['edit', 'return'] : [];
    default:
      return [];
  }
}

const stamped = (
  p: Proposal,
  act: Proposal['trail'][number]['act'],
  who: Who,
  at: string,
  note: string | null = null,
): Pick<Proposal, 'trail' | 'updatedAt'> => ({
  trail: [...p.trail, { act, by: who.accountId, personId: who.personId, at, note }],
  updatedAt: at,
});

export const submit = (p: Proposal, who: Who, chain: readonly string[], at: string): Proposal => ({
  ...p,
  state: 'submitted',
  awaiting: nextApprover(chain, p.proposerId),
  ...stamped(p, 'submitted', who, at),
});

/** The office ends it; a manager passes it to whoever is above them. */
export function approve(p: Proposal, who: Who, chain: readonly string[], at: string): Proposal {
  const stamp = stamped(p, 'approved', who, at);
  return who.office
    ? { ...p, state: 'approved', awaiting: null, ...stamp }
    : { ...p, awaiting: nextApprover(chain, who.personId), ...stamp };
}

export const sendBack = (p: Proposal, who: Who, at: string, note: string): Proposal => ({
  ...p,
  state: 'returned',
  awaiting: null,
  ...stamped(p, 'returned', who, at, note),
});

export const withdraw = (p: Proposal, who: Who, at: string): Proposal => ({
  ...p,
  state: 'withdrawn',
  awaiting: null,
  ...stamped(p, 'withdrawn', who, at),
});

/** Changed by somebody other than its author: said in its trail. */
export const changed = (p: Proposal, who: Who, at: string): Proposal => ({
  ...p,
  ...stamped(p, 'changed', who, at),
});

export const PROPOSAL_CHECKS = [
  'outside_guideline',
  'decrease',
  'below_band',
  'above_band',
  'needs_note',
] as const;
export type ProposalCheck = (typeof PROPOSAL_CHECKS)[number];

/** `needs_note` stops a submission: a raise outside the guideline, or a cut, says why. */
export function proposalChecks(x: {
  /** The change proposed, in percent; null when there is no pay to compare with. */
  readonly pct: string | null;
  readonly range: Range | null;
  /** Where the proposed pay sits in the band for the grade proposed. */
  readonly zoneAfter: Zone | null;
  readonly note: string | null;
}): ProposalCheck[] {
  const pct = x.pct === null ? null : new Decimal(x.pct);
  const out: ProposalCheck[] = [];
  if (pct !== null && !pct.isZero()) {
    if (pct.isNegative()) out.push('decrease');
    else if (x.range !== null && !within(x.range, x.pct ?? '0')) out.push('outside_guideline');
  }
  if (x.zoneAfter === 'below') out.push('below_band');
  if (x.zoneAfter === 'above') out.push('above_band');
  if (
    (out.includes('outside_guideline') || out.includes('decrease')) &&
    (x.note ?? '').trim() === ''
  )
    out.push('needs_note');
  return out;
}
