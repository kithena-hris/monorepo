import {
  CompensationCycleStateChanged,
  type CalendarDate,
  type InboxItem,
} from '@kithena/contracts';
import { Decimal } from 'decimal.js';
import { err, failure, ok, type Result } from '@kithena/domain-kit';

import { isDay, type Day } from '../domain/calendar.js';
import {
  approve,
  budgetUse,
  changed,
  cycleActs,
  eligible,
  mayPropose,
  moveCycle,
  NEW_CYCLE,
  OFFICE,
  proposalActs,
  proposalChecks,
  sendBack,
  submit,
  suggest,
  withdraw,
  type Budget,
  type BudgetUse,
  type Cycle,
  type CycleAct,
  type Line,
  type Matrix,
  type Phase,
  type Proposal,
  type ProposalAct,
  type ProposalCheck,
  type Range,
} from '../domain/cycle.js';
import {
  annualMinor,
  bandFor,
  inForce,
  pctBetween,
  position,
  raised,
  type Cuts,
  type Reason,
  type Zone,
} from '../domain/pay.js';
import {
  groupRows,
  matches,
  optionsOf,
  pageOf,
  rowOf,
  sortRows,
  totalsOf,
  type Cond,
  type Group,
  type Sort,
} from '../domain/table.js';
import {
  activity,
  componentsOf,
  event,
  forbidden,
  invalid,
  notFound,
  office,
  type Ctx,
} from './context.js';
import { awarded, paid, writers } from './people.js';
import type { Employee } from './ports.js';
import { t } from './reader-words.js';
import { keptOf, worldOf, type Listed, type World } from './world.js';

/**
 * Review cycles, the proposals in them, and requests outside any (CMP-024,
 * CMP-025; PRD §5, §6). A cycle's worksheet is one row a person: what they are
 * paid on its day, their score, what the guideline suggests and what somebody
 * proposed. A request is a proposal with its own day, applied the moment the
 * office approves it.
 */

// ─────────────────────────────────────────────────────────────── the sheet

export interface ProposalView {
  readonly id: string;
  readonly cycleId: string | null;
  readonly personId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly yearMinor: number | null;
  readonly pct: string | null;
  readonly compaAfter: string | null;
  readonly zoneAfter: Zone | null;
  readonly grade: string | null;
  readonly awardMinor: number | null;
  readonly awardTypeKey: string | null;
  readonly reason: Reason;
  readonly note: string | null;
  readonly state: Proposal['state'];
  readonly awaiting: string | null;
  readonly awaitingName: string | null;
  readonly proposerId: string | null;
  readonly proposerName: string | null;
  readonly effectiveFrom: Day | null;
  readonly checks: readonly ProposalCheck[];
  readonly trail: readonly (Proposal['trail'][number] & { readonly name: string | null })[];
  readonly updatedAt: string;
}

/** A person as a cycle or a request reads them: on its day, without what it itself changed. */
export interface SheetRow extends Listed {
  readonly range: Range | null;
  readonly proposal: ProposalView | null;
}

/** Their pay rows without the ones this cycle or this request wrote. */
const without = (e: Employee, of: { cycleId?: string | null; proposalId?: string | null }) =>
  e.pay.filter(
    (p) =>
      (of.cycleId == null || p.cycleId !== of.cycleId) &&
      (of.proposalId == null || p.proposalId !== of.proposalId),
  );

function baseOf(
  w: World,
  e: Employee,
  day: Day,
  cuts: Cuts,
  of: { cycleId?: string | null; proposalId?: string | null },
): Listed | null {
  const listed = w.row.get(e.personId);
  if (listed === undefined) return null;
  return {
    ...listed,
    ...rowOf(
      listed,
      { pay: without(e, of), recurring: e.recurring, ratings: e.ratings, bands: w.bands, cuts },
      day,
    ),
  };
}

function viewOf(w: World, base: Listed, p: Proposal, range: Range | null, day: Day): ProposalView {
  const yearMinor = annualMinor(p);
  const pct =
    base.yearMinor === null || yearMinor === null ? null : pctBetween(base.yearMinor, yearMinor);
  const band = bandFor(
    w.bands,
    { grade: p.grade ?? base.grade, currency: p.currency, location: base.location },
    day,
  );
  const after = yearMinor === null || band === null ? null : position(yearMinor, band);
  const writer = writers(w);
  const named = (id: string | null): string | null =>
    id === null || id === OFFICE ? null : (w.row.get(id)?.name ?? null);
  return {
    id: p.id,
    cycleId: p.cycleId,
    personId: p.personId,
    amountMinor: p.amountMinor,
    currency: p.currency,
    yearMinor,
    pct,
    compaAfter: after?.compa ?? null,
    zoneAfter: after?.zone ?? null,
    grade: p.grade,
    awardMinor: p.awardMinor,
    awardTypeKey: p.awardTypeKey,
    reason: p.reason,
    note: p.note,
    state: p.state,
    awaiting: p.awaiting,
    awaitingName: named(p.awaiting),
    proposerId: p.proposerId,
    proposerName: named(p.proposerId),
    effectiveFrom: p.effectiveFrom,
    checks: proposalChecks({ pct, range, zoneAfter: after?.zone ?? null, note: p.note }),
    trail: p.trail.map((s) => ({ ...s, name: named(s.personId) ?? writer(s.by) })),
    updatedAt: p.updatedAt,
  };
}

/** A proposal nobody took back: the one a person has in a cycle. */
const live = (p: Proposal): boolean => p.state !== 'withdrawn';

const isEligible = (cycle: Cycle, e: Employee, row: Listed): boolean =>
  eligible(cycle, {
    personId: e.personId,
    start: e.start,
    end: e.end,
    excluded: e.excluded,
    department: row.department,
    location: row.location,
    paid: inForce(without(e, { cycleId: cycle.id })).some(
      (p) => p.effectiveFrom <= cycle.effectiveFrom,
    ),
  });

/** Everybody in a cycle, whoever is looking: kept until the company is next written to. */
const sheetOf = (ctx: Ctx, cycle: Cycle): Promise<readonly SheetRow[]> =>
  keptOf(ctx, `sheet:${cycle.id}:${ctx.today}`, async () => {
    const w = await worldOf(ctx);
    const proposals = new Map(
      (await ctx.tx.proposals.forCycle(cycle.id)).filter(live).map((p) => [p.personId, p]),
    );
    const rows: SheetRow[] = [];
    for (const e of w.employees.values()) {
      const listed = w.row.get(e.personId);
      if (listed === undefined || !isEligible(cycle, e, listed)) continue;
      const base = baseOf(w, e, cycle.effectiveFrom, cycle.cuts, { cycleId: cycle.id });
      if (base === null) continue;
      const range = suggest(cycle.matrix, base.rating?.tier ?? null, base.zone);
      const p = proposals.get(e.personId);
      rows.push({
        ...base,
        range,
        proposal: p === undefined ? null : viewOf(w, base, p, range, cycle.effectiveFrom),
      });
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name));
  });

const phaseOf = (cycle: Cycle | null): Phase =>
  cycle === null || cycle.state === 'open'
    ? 'open'
    : cycle.state === 'review'
      ? 'review'
      : 'closed';

/** The rows of a cycle the caller has a part in: the office all, a manager everybody under them. */
function mine(ctx: Ctx, w: World, rows: readonly SheetRow[]): readonly SheetRow[] {
  if (ctx.actor.office) return rows;
  const me = ctx.actor.personId;
  if (me === null) return [];
  const under = w.under(me);
  return rows.filter((r) => under.has(r.personId));
}

const lineOf = (r: SheetRow): Line => ({
  currency: r.currency ?? '',
  yearMinor: r.yearMinor,
  proposedYearMinor: r.proposal?.yearMinor ?? null,
  awardMinor: r.proposal?.awardMinor ?? 0,
});

// ─────────────────────────────────────────────────────────────────── cycles

export interface CycleInput {
  readonly name: string;
  readonly effectiveFrom: Day;
  readonly cutoff: Day;
  readonly dueOn: Day | null;
  readonly departments: readonly string[];
  readonly locations: readonly string[];
  readonly added: readonly string[];
  readonly removed: readonly string[];
  readonly budget: Budget;
  /** Absent: the starting guideline, or the one the cycle has. */
  readonly matrix?: Matrix | undefined;
}

export async function saveCycle(
  ctx: Ctx,
  id: string | null,
  input: CycleInput,
): Promise<Result<{ id: string }>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const held = id === null ? null : await ctx.tx.cycles.get(id);
  if (id !== null && held === null) return err(notFound('cycle'));
  if (held !== null && !['draft', 'open', 'review'].includes(held.state))
    return err(invalid('A cycle that was approved is no longer changed'));
  if (!isDay(input.effectiveFrom)) return err(invalid('Pick a day', ['effectiveFrom']));
  if (!isDay(input.cutoff)) return err(invalid('Pick a day', ['cutoff']));
  if (held !== null && held.state !== 'draft' && held.effectiveFrom !== input.effectiveFrom)
    return err(invalid('The day cannot move once a cycle is open', ['effectiveFrom']));
  for (const cell of Object.values(input.matrix ?? {}).flatMap((r) => Object.values(r)))
    if (new Decimal(cell.min).gt(cell.max))
      return err(invalid('A guideline runs from its lower figure to its higher', ['matrix']));
  const cycle: Cycle = {
    id: held?.id ?? ctx.deps.newId(),
    state: held?.state ?? 'draft',
    cuts: held?.cuts ?? ctx.settings.cuts,
    trail: held?.trail ?? [],
    createdBy: held?.createdBy ?? ctx.caller.accountId,
    createdAt: held?.createdAt ?? ctx.at,
    ...input,
    matrix: input.matrix ?? held?.matrix ?? NEW_CYCLE.matrix,
  };
  await ctx.tx.cycles.save(cycle);
  await activity(ctx, {
    action: held === null ? 'Created a compensation cycle' : 'Changed a compensation cycle',
    subjectKind: 'cycle',
    subjectId: cycle.id,
    subjectLabel: cycle.name,
  });
  return ok({ id: cycle.id });
}

/** What a proposal does to somebody once it stands: their pay, their grade, an award. */
async function apply(
  ctx: Ctx,
  e: Employee,
  p: Proposal,
  day: Day,
): Promise<Result<{ employee: Employee; proposal: Proposal }>> {
  let next = e;
  const standing = inForce(e.pay);
  const before = standing.findLast((x) => x.effectiveFrom <= day) ?? null;
  const moved =
    before === null ||
    before.amountMinor !== p.amountMinor ||
    before.basis !== p.basis ||
    before.currency !== p.currency;
  if (moved)
    next = await paid(ctx, next, {
      amountMinor: p.amountMinor,
      currency: p.currency,
      basis: p.basis,
      weeklyHours: p.weeklyHours,
      effectiveFrom: day,
      reason: p.reason,
      note: p.note,
      // A change already recorded for that very day is the one this replaces.
      supersedes: standing.find((x) => x.effectiveFrom === day)?.id ?? null,
      cycleId: p.cycleId,
      proposalId: p.id,
    });
  if (p.grade !== null) next = { ...next, grade: p.grade };
  if (p.awardMinor !== null && p.awardMinor > 0 && p.awardTypeKey !== null) {
    const given = await awarded(ctx, next, {
      typeKey: p.awardTypeKey,
      amountMinor: p.awardMinor,
      currency: p.currency,
      on: day,
      note: null,
      cycleId: p.cycleId,
    });
    if (!given.ok) return given;
    next = given.value;
  }
  return ok({
    employee: next,
    proposal: {
      ...p,
      state: 'applied',
      awaiting: null,
      effectiveFrom: day,
      trail: [
        ...p.trail,
        {
          act: 'applied',
          by: ctx.caller.accountId,
          personId: ctx.actor.personId,
          at: ctx.at,
          note: null,
        },
      ],
      updatedAt: ctx.at,
    },
  });
}

export async function moveCycleTo(
  ctx: Ctx,
  id: string,
  act: CycleAct,
  reason: string | null,
): Promise<Result<unknown>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const cycle = await ctx.tx.cycles.get(id);
  if (cycle === null) return err(notFound('cycle'));
  const rows = await sheetOf(ctx, cycle);
  const proposals = (await ctx.tx.proposals.forCycle(id)).filter(live);
  const to = moveCycle(cycle, act, {
    eligible: rows.length,
    waiting: proposals.filter((p) => p.state === 'submitted').length,
  });
  if (!to.ok) return to;
  if (act === 'apply') {
    // ponytail: one transaction for the whole cycle; in batches behind a job when a company's cycle outgrows a request.
    for (const p of proposals.filter((x) => x.state === 'approved')) {
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      const e = await ctx.tx.employees.get(p.personId);
      if (e === null) continue;
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      const done = await apply(ctx, e, p, cycle.effectiveFrom);
      if (!done.ok) return done;
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      await ctx.tx.employees.save(done.value.employee);
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      await ctx.tx.proposals.save(done.value.proposal);
    }
  }
  await ctx.tx.cycles.save({
    ...cycle,
    state: to.value,
    trail: [
      ...cycle.trail,
      { from: cycle.state, to: to.value, by: ctx.caller.accountId, at: ctx.at, reason },
    ],
  });
  await ctx.tx.outbox.publish([
    event(
      ctx,
      CompensationCycleStateChanged.name,
      { type: 'cycle', id },
      { cycleId: id, previous: cycle.state, next: to.value, people: rows.length },
      cycle.effectiveFrom,
    ),
  ]);
  await activity(ctx, {
    action: WORDS[act],
    reason,
    subjectKind: 'cycle',
    subjectId: id,
    subjectLabel: cycle.name,
  });
  return ok({ state: to.value });
}

const WORDS: Readonly<Record<CycleAct, string>> = {
  open: 'Opened a compensation cycle',
  close: 'Closed a compensation cycle to proposals',
  reopen: 'Reopened a compensation cycle',
  approve: 'Approved a compensation cycle',
  apply: 'Applied a compensation cycle',
  cancel: 'Cancelled a compensation cycle',
};

/** Whether the caller has anybody in a cycle. */
const inCycle = (ctx: Ctx, w: World, cycle: Cycle): boolean => {
  if (ctx.actor.office) return true;
  const me = ctx.actor.personId;
  if (me === null || cycle.state === 'draft' || cycle.state === 'cancelled') return false;
  const under = w.under(me);
  for (const id of under) {
    const e = w.employees.get(id);
    const row = w.row.get(id);
    if (e !== undefined && row !== undefined && isEligible(cycle, e, row)) return true;
  }
  return false;
};

const waitsFor = (ctx: Ctx, p: Pick<Proposal, 'awaiting' | 'state'>): boolean =>
  p.state === 'submitted' &&
  (p.awaiting === OFFICE
    ? ctx.actor.office
    : p.awaiting !== null && p.awaiting === ctx.actor.personId);

/** What a cycle's eligibility is picked from: the departments and locations people are in. */
function choicesOf(w: World): { departments: string[]; locations: string[] } {
  const distinct = (values: readonly (string | null)[]): string[] =>
    [...new Set(values.filter((v): v is string => v !== null && v !== ''))].sort((a, b) =>
      a.localeCompare(b),
    );
  return {
    departments: distinct(w.rows.map((r) => r.department)),
    locations: distinct(w.rows.map((r) => r.location)),
  };
}

export async function cyclesScreen(ctx: Ctx): Promise<Result<unknown>> {
  const w = await worldOf(ctx);
  const [cycles, waiting] = await Promise.all([ctx.tx.cycles.list(), ctx.tx.proposals.waiting()]);
  const seen = cycles.filter((c) => inCycle(ctx, w, c));
  if (
    seen.length === 0 &&
    !ctx.actor.office &&
    !(ctx.actor.personId !== null && w.manages(ctx.actor.personId))
  )
    return err(forbidden('Compensation cycles are for the people who take part in one'));
  return ok({
    cycles: seen.map((c) => ({
      id: c.id,
      name: c.name,
      state: c.state,
      effectiveFrom: c.effectiveFrom,
      dueOn: c.dueOn,
      waiting: waiting.filter((p) => p.cycleId === c.id).length,
      forMe: waiting.filter((p) => p.cycleId === c.id && waitsFor(ctx, p)).length,
    })),
    canEdit: ctx.actor.office,
    ...(ctx.actor.office ? { choices: choicesOf(w), currency: ctx.settings.currency } : {}),
    today: ctx.today,
  });
}

export const SHEET_VIEWS = ['all', 'todo', 'for_me', 'submitted', 'approved', 'flagged'] as const;
export type SheetView = (typeof SHEET_VIEWS)[number];

function inSheetView(ctx: Ctx, r: SheetRow, view: SheetView): boolean {
  const p = r.proposal;
  switch (view) {
    case 'all':
      return true;
    case 'todo':
      return p === null || p.state === 'draft' || p.state === 'returned';
    case 'for_me':
      return p !== null && waitsFor(ctx, p);
    case 'submitted':
      return p?.state === 'submitted';
    case 'approved':
      return p?.state === 'approved' || p?.state === 'applied';
    case 'flagged':
      return (p?.checks.length ?? 0) > 0;
  }
}

export interface SheetQuery {
  readonly view: SheetView;
  readonly q: string;
  readonly conds: readonly Cond[];
  readonly match: 'all' | 'any';
  readonly group: Group | null;
  readonly sort: Sort;
  readonly dir: 'asc' | 'desc';
}

async function proposalOf(ctx: Ctx, id: string | undefined): Promise<Proposal | null> {
  return id === undefined ? null : ctx.tx.proposals.get(id);
}

/** A row with what the caller may do on it. */
const acted = (ctx: Ctx, w: World, r: SheetRow, phase: Phase, raw: Proposal | null) => ({
  ...r,
  acts: raw === null ? [] : proposalActs(raw, ctx.actor, phase),
  canPropose:
    raw === null &&
    (phase === 'open' || (phase === 'review' && ctx.actor.office)) &&
    mayPropose(ctx.actor, w.chain(r.personId)),
});

export async function narrowedSheet(
  ctx: Ctx,
  id: string,
  query: SheetQuery,
): Promise<
  Result<{
    cycle: Cycle;
    w: World;
    all: readonly SheetRow[];
    seen: readonly SheetRow[];
    shown: SheetRow[];
  }>
> {
  const cycle = await ctx.tx.cycles.get(id);
  if (cycle === null) return err(notFound('cycle'));
  const w = await worldOf(ctx);
  if (!inCycle(ctx, w, cycle)) return err(forbidden('You have nobody in this cycle'));
  const all = await sheetOf(ctx, cycle);
  const seen = mine(ctx, w, all);
  const shown = sortRows(
    seen.filter(
      (r) => inSheetView(ctx, r, query.view) && matches(r, query.conds, query.match, query.q),
    ),
    query.sort,
    query.dir,
  );
  return ok({ cycle, w, all, seen, shown });
}

export async function cycleScreen(
  ctx: Ctx,
  id: string,
  query: SheetQuery,
  after = 0,
): Promise<Result<unknown>> {
  const found = await narrowedSheet(ctx, id, query);
  if (!found.ok) return found;
  const { cycle, w, all, seen, shown } = found.value;
  const phase = phaseOf(cycle);
  const page = pageOf(groupRows(shown, query.group), after);
  // What somebody may do on a row is read from the proposal itself, for the page's rows only.
  const raws = new Map<string, Proposal | null>();
  for (const r of page.groups.flatMap((g) => g.rows))
    // eslint-disable-next-line no-await-in-loop -- a page of reads in one transaction
    raws.set(r.personId, await proposalOf(ctx, r.proposal?.id));
  const inThisView = seen.filter((r) => inSheetView(ctx, r, query.view));
  const count = (keep: (r: SheetRow) => boolean) => seen.filter(keep).length;
  return ok({
    cycle: {
      id: cycle.id,
      name: cycle.name,
      state: cycle.state,
      effectiveFrom: cycle.effectiveFrom,
      cutoff: cycle.cutoff,
      dueOn: cycle.dueOn,
      // How it was set up is the office's to read; a manager reads each row's guideline.
      ...(ctx.actor.office
        ? {
            departments: cycle.departments,
            locations: cycle.locations,
            added: cycle.added.map((x) => ({ personId: x, name: w.row.get(x)?.name ?? null })),
            removed: cycle.removed.map((x) => ({ personId: x, name: w.row.get(x)?.name ?? null })),
            budget: cycle.budget,
            matrix: cycle.matrix,
            trail: cycle.trail.map((s) => ({ ...s, name: writers(w)(s.by) })),
          }
        : {}),
    },
    acts: ctx.actor.office ? cycleActs(cycle.state) : [],
    phase,
    views: Object.fromEntries(SHEET_VIEWS.map((v) => [v, count((r) => inSheetView(ctx, r, v))])),
    groups: page.groups.map((g) => ({
      ...g,
      rows: g.rows.map((r) => acted(ctx, w, r, phase, raws.get(r.personId) ?? null)),
    })),
    next: page.next,
    totals: totalsOf(shown),
    options: optionsOf(inThisView),
    count: { shown: shown.length, all: inThisView.length },
    progress: {
      people: seen.length,
      proposed: count((r) => r.proposal !== null),
      submitted: count((r) => r.proposal?.state === 'submitted'),
      approved: count((r) => r.proposal?.state === 'approved' || r.proposal?.state === 'applied'),
    },
    budget: budgetUse(cycle.budget, seen.map(lineOf), all.map(lineOf)),
    hard: cycle.budget.kind !== 'none' && cycle.budget.hard,
    awards: (await componentsOf(ctx.tx)).filter((t) => t.active && t.frequency === 'one_time'),
    grades: [
      ...new Set([...w.bands.map((b) => b.grade), ...all.flatMap((r) => r.grade ?? [])]),
    ].sort((a, b) => a.localeCompare(b)),
    canEdit: ctx.actor.office,
    ...(ctx.actor.office ? { choices: choicesOf(w), currency: ctx.settings.currency } : {}),
    today: ctx.today,
  });
}

// ──────────────────────────────────────────────────────────────── proposals

export interface ProposalInput {
  readonly personId: string;
  /** The base pay proposed, quoted as their pay is now. */
  readonly amountMinor: number;
  readonly grade: string | null;
  readonly awardMinor: number | null;
  readonly awardTypeKey: string | null;
  readonly reason: Reason;
  readonly note: string | null;
  /** A request's own day; a cycle has its own. */
  readonly effectiveFrom: Day | null;
}

const overBudget = (uses: readonly BudgetUse[], currency: string): boolean =>
  uses.some((u) => u.currency === currency && u.over);

/**
 * Whether a cycle's hard budget refuses these proposals: the proposer's people
 * against their share of it, the office against the whole.
 */
function refusedByBudget(
  ctx: Ctx,
  w: World,
  cycle: Cycle,
  all: readonly SheetRow[],
  p: Proposal,
): boolean {
  if (cycle.budget.kind === 'none' || !cycle.budget.hard) return false;
  // The sheet as it will stand with this proposal in it.
  const year = annualMinor(p);
  const lines = (rows: readonly SheetRow[]) =>
    rows.map((r) =>
      r.personId === p.personId
        ? { ...lineOf(r), proposedYearMinor: year, awardMinor: p.awardMinor ?? 0 }
        : lineOf(r),
    );
  return overBudget(budgetUse(cycle.budget, lines(mine(ctx, w, all)), lines(all)), p.currency);
}

function submitted(
  ctx: Ctx,
  w: World,
  p: Proposal,
  cycle: Cycle | null,
  sheet: readonly SheetRow[] | null,
): Result<Proposal> {
  const e = w.employees.get(p.personId);
  if (e === undefined) return err(notFound('person'));
  const day = cycle?.effectiveFrom ?? p.effectiveFrom ?? ctx.today;
  const base = baseOf(w, e, day, cycle?.cuts ?? ctx.settings.cuts, {
    cycleId: cycle?.id ?? null,
    proposalId: p.id,
  });
  if (base === null) return err(notFound('person'));
  const range = cycle === null ? null : suggest(cycle.matrix, base.rating?.tier ?? null, base.zone);
  const view = viewOf(w, base, p, range, day);
  if (view.checks.includes('needs_note'))
    return err(
      invalid(
        view.checks.includes('decrease')
          ? 'Say why their pay goes down'
          : 'Say why this is outside the guideline',
        ['note'],
      ),
    );
  if (cycle === null && (p.note ?? '').trim() === '')
    return err(invalid('Say why their pay should change', ['note']));
  if (cycle !== null && sheet !== null && refusedByBudget(ctx, w, cycle, sheet, p))
    return err(
      failure('OVER_BUDGET', 'This takes your proposals over the budget. Lower one of them first'),
    );
  return ok(submit(p, ctx.actor, w.chain(p.personId), ctx.at));
}

/** Somebody's proposal in a cycle or as a request: written, changed, and submitted when asked. */
export async function saveProposal(
  ctx: Ctx,
  cycleId: string | null,
  input: ProposalInput,
  thenSubmit: boolean,
): Promise<Result<{ id: string; state: Proposal['state'] }>> {
  const w = await worldOf(ctx);
  const e = w.employees.get(input.personId);
  const listed = w.row.get(input.personId);
  if (e === undefined || listed === undefined) return err(notFound('person'));
  const cycle = cycleId === null ? null : await ctx.tx.cycles.get(cycleId);
  if (cycleId !== null && cycle === null) return err(notFound('cycle'));
  const phase = phaseOf(cycle);
  const chain = w.chain(e.personId);
  const day = cycle?.effectiveFrom ?? input.effectiveFrom;
  if (day === null || !isDay(day)) return err(invalid('Pick a day', ['effectiveFrom']));
  if (cycle !== null && !isEligible(cycle, e, listed))
    return err(invalid('They are not in this cycle'));
  const held =
    (await ctx.tx.proposals.forPerson(e.personId)).find(
      (p) =>
        p.cycleId === cycleId &&
        live(p) &&
        // A request that was applied is history; the next one is new.
        (cycleId !== null || p.state !== 'applied'),
    ) ?? null;
  if (held === null) {
    if (!mayPropose(ctx.actor, chain))
      return err(forbidden('Only their manager proposes their pay'));
    if (phase === 'closed' || (phase === 'review' && !ctx.actor.office))
      return err(invalid('This cycle is not open to proposals'));
  } else if (!proposalActs(held, ctx.actor, phase).includes('edit'))
    return err(forbidden('This proposal cannot be changed now'));
  const before =
    inForce(without(e, { cycleId, proposalId: held?.id ?? null })).findLast(
      (p) => p.effectiveFrom <= day,
    ) ?? null;
  if (before === null) return err(invalid('Set their pay before proposing a change to it'));
  if (input.amountMinor <= 0) return err(invalid('Pay is more than nothing', ['amountMinor']));
  if (e.start !== null && day < e.start)
    return err(invalid('That is before they started', ['effectiveFrom']));
  const award = input.awardMinor !== null && input.awardMinor > 0;
  if (award) {
    const type = (await componentsOf(ctx.tx)).find((t) => t.key === input.awardTypeKey);
    if (type?.frequency !== 'one_time' || !type.active)
      return err(invalid('Pick what the award is', ['awardTypeKey']));
  }
  const fields = {
    amountMinor: input.amountMinor,
    currency: before.currency,
    basis: before.basis,
    weeklyHours: before.weeklyHours,
    grade: input.grade === e.grade ? null : input.grade,
    awardMinor: award ? input.awardMinor : null,
    awardTypeKey: award ? input.awardTypeKey : null,
    reason: input.reason,
    note: input.note,
    effectiveFrom: cycle === null ? day : null,
  };
  let p: Proposal =
    held === null
      ? {
          id: ctx.deps.newId(),
          cycleId,
          personId: e.personId,
          proposerId: ctx.actor.personId,
          ...fields,
          state: 'draft',
          awaiting: null,
          trail: [],
          createdAt: ctx.at,
          updatedAt: ctx.at,
        }
      : { ...held, ...fields, updatedAt: ctx.at };
  // Somebody else's hand on it is said in its trail.
  if (held !== null && held.state !== 'draft' && held.proposerId !== ctx.actor.personId)
    p = changed(p, ctx.actor, ctx.at);
  if (thenSubmit && (p.state === 'draft' || p.state === 'returned')) {
    const sent = submitted(ctx, w, p, cycle, cycle === null ? null : await sheetOf(ctx, cycle));
    if (!sent.ok) return sent;
    p = sent.value;
  }
  await ctx.tx.proposals.save(p);
  if (held === null || p.state !== held.state)
    await activity(ctx, {
      action:
        p.state === 'submitted'
          ? 'Submitted a pay proposal'
          : cycle === null
            ? 'Drafted a pay change request'
            : 'Drafted a pay proposal',
      subjectKind: 'person',
      subjectId: e.personId,
      subjectLabel: e.name,
    });
  return ok({ id: p.id, state: p.state });
}

const ACT_WORDS: Readonly<Record<Exclude<ProposalAct, 'edit'>, string>> = {
  submit: 'Submitted a pay proposal',
  approve: 'Approved a pay proposal',
  return: 'Sent a pay proposal back',
  withdraw: 'Withdrew a pay proposal',
};

async function act(
  ctx: Ctx,
  w: World,
  p: Proposal,
  cycle: Cycle | null,
  sheet: readonly SheetRow[] | null,
  what: Exclude<ProposalAct, 'edit'>,
  note: string | null,
): Promise<Result<Proposal>> {
  if (!proposalActs(p, ctx.actor, phaseOf(cycle)).includes(what))
    return err(forbidden('This proposal cannot be moved this way now'));
  const chain = w.chain(p.personId);
  let next: Proposal;
  if (what === 'submit') {
    const sent = submitted(ctx, w, p, cycle, sheet);
    if (!sent.ok) return sent;
    next = sent.value;
  } else if (what === 'approve') next = approve(p, ctx.actor, chain, ctx.at);
  else if (what === 'return') {
    if ((note ?? '').trim() === '') return err(invalid('Say what should change', ['note']));
    next = sendBack(p, ctx.actor, ctx.at, note ?? '');
  } else next = withdraw(p, ctx.actor, ctx.at);
  // A request stands the moment the office approves it; a cycle's wait for the cycle.
  if (cycle === null && next.state === 'approved') {
    const e = await ctx.tx.employees.get(p.personId);
    if (e === null) return err(notFound('person'));
    const done = await apply(ctx, e, next, next.effectiveFrom ?? ctx.today);
    if (!done.ok) return done;
    await ctx.tx.employees.save(done.value.employee);
    next = done.value.proposal;
  }
  await ctx.tx.proposals.save(next);
  return ok(next);
}

export async function actOnProposal(
  ctx: Ctx,
  id: string,
  what: Exclude<ProposalAct, 'edit'>,
  note: string | null,
): Promise<Result<{ state: Proposal['state'] }>> {
  const p = await ctx.tx.proposals.get(id);
  if (p === null) return err(notFound('proposal'));
  const cycle = p.cycleId === null ? null : await ctx.tx.cycles.get(p.cycleId);
  const w = await worldOf(ctx);
  const sheet = cycle === null || what !== 'submit' ? null : await sheetOf(ctx, cycle);
  const done = await act(ctx, w, p, cycle, sheet, what, note);
  if (!done.ok) return done;
  await activity(ctx, {
    action: ACT_WORDS[what],
    reason: what === 'return' ? note : null,
    subjectKind: 'person',
    subjectId: p.personId,
    subjectLabel: w.row.get(p.personId)?.name ?? null,
  });
  return ok({ state: done.value.state });
}

export const BULK = ['fill', 'submit', 'approve'] as const;
export type Bulk = (typeof BULK)[number];

/**
 * A cycle's rows in one go: a draft at the middle of each guideline for
 * everybody without a proposal, every draft submitted, or everything waiting
 * for the caller approved. What cannot be done is counted, not refused.
 */
export async function bulk(
  ctx: Ctx,
  cycleId: string,
  what: Bulk,
): Promise<Result<{ done: number; skipped: number }>> {
  const cycle = await ctx.tx.cycles.get(cycleId);
  if (cycle === null) return err(notFound('cycle'));
  const w = await worldOf(ctx);
  if (!inCycle(ctx, w, cycle)) return err(forbidden('You have nobody in this cycle'));
  const phase = phaseOf(cycle);
  const all = await sheetOf(ctx, cycle);
  const seen = mine(ctx, w, all);
  let done = 0;
  let skipped = 0;
  if (what === 'fill') {
    if (phase !== 'open' && !(phase === 'review' && ctx.actor.office))
      return err(invalid('This cycle is not open to proposals'));
    for (const r of seen) {
      if (r.proposal !== null || !mayPropose(ctx.actor, w.chain(r.personId))) continue;
      if (r.amountMinor === null || r.currency === null || r.basis === null || r.range === null) {
        skipped += 1;
        continue;
      }
      const middle = new Decimal(r.range.min).plus(r.range.max).div(2).toString();
      const e = w.employees.get(r.personId);
      if (e === undefined) continue;
      const hours =
        inForce(without(e, { cycleId })).findLast((p) => p.effectiveFrom <= cycle.effectiveFrom)
          ?.weeklyHours ?? null;
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      await ctx.tx.proposals.save({
        id: ctx.deps.newId(),
        cycleId,
        personId: r.personId,
        proposerId: ctx.actor.personId,
        amountMinor: raised(r.amountMinor, middle),
        currency: r.currency,
        basis: r.basis,
        weeklyHours: hours,
        grade: null,
        awardMinor: null,
        awardTypeKey: null,
        reason: 'merit',
        note: null,
        state: 'draft',
        awaiting: null,
        effectiveFrom: null,
        trail: [],
        createdAt: ctx.at,
        updatedAt: ctx.at,
      });
      done += 1;
    }
  } else {
    const wanted = what === 'submit' ? 'submit' : 'approve';
    for (const r of seen) {
      if (r.proposal === null) continue;
      if (what === 'submit' && r.proposal.state !== 'draft' && r.proposal.state !== 'returned')
        continue;
      if (what === 'approve' && !waitsFor(ctx, r.proposal)) continue;
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      const p = await ctx.tx.proposals.get(r.proposal.id);
      if (p === null) continue;
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      const moved = await act(ctx, w, p, cycle, all, wanted, null);
      if (moved.ok) done += 1;
      else skipped += 1;
    }
  }
  if (done > 0)
    await activity(ctx, {
      action:
        what === 'fill'
          ? 'Drafted pay proposals from the guideline'
          : what === 'submit'
            ? 'Submitted pay proposals'
            : 'Approved pay proposals',
      detail: `${String(done)} ${done === 1 ? 'person' : 'people'}`,
      subjectKind: 'cycle',
      subjectId: cycleId,
      subjectLabel: cycle.name,
    });
  return ok({ done, skipped });
}

// ───────────────────────────────────────────────────────────────── requests

/** Whether the caller has a part in a request: the office, whoever wrote it, whoever it waits for, anybody above the person. */
const inRequest = (ctx: Ctx, w: World, p: Proposal): boolean => {
  if (ctx.actor.office) return true;
  const me = ctx.actor.personId;
  return (
    me !== null && (p.proposerId === me || p.awaiting === me || w.chain(p.personId).includes(me))
  );
};

export const REQUEST_VIEWS = ['open', 'done'] as const;
export type RequestView = (typeof REQUEST_VIEWS)[number];

const isOpen = (p: Proposal): boolean =>
  p.state === 'draft' || p.state === 'submitted' || p.state === 'returned';

export async function requestsScreen(ctx: Ctx, view: RequestView): Promise<Result<unknown>> {
  const w = await worldOf(ctx);
  const me = ctx.actor.personId;
  const manager = me !== null && w.manages(me);
  if (!ctx.actor.office && !manager)
    return err(
      forbidden('Pay change requests are for managers and the people who run compensation'),
    );
  const seen = (await ctx.tx.proposals.requests()).filter((p) => inRequest(ctx, w, p));
  const rows = seen
    .filter((p) => (view === 'open' ? isOpen(p) : !isOpen(p)))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    // ponytail: the newest two hundred; a page of them when a company has more.
    .slice(0, 200)
    .flatMap((p) => {
      const e = w.employees.get(p.personId);
      const day = p.effectiveFrom ?? ctx.today;
      const base =
        e === undefined ? null : baseOf(w, e, day, ctx.settings.cuts, { proposalId: p.id });
      if (base === null) return [];
      return [
        {
          ...base,
          range: null,
          proposal: viewOf(w, base, p, null, day),
          acts: proposalActs(p, ctx.actor, 'open'),
          forMe: waitsFor(ctx, p),
        },
      ];
    });
  return ok({
    rows,
    views: {
      open: seen.filter(isOpen).length,
      done: seen.filter((p) => !isOpen(p)).length,
    },
    awards: (await componentsOf(ctx.tx)).filter((t) => t.active && t.frequency === 'one_time'),
    grades: [...new Set(w.bands.map((b) => b.grade))].sort((a, b) => a.localeCompare(b)),
    /**
     * Who the caller can ask for: the people they manage directly, as they are
     * paid today. A manager sees the pay they propose a change to, as in a cycle.
     */
    reports:
      me === null
        ? []
        : w.rows
            .filter((r) => !r.excluded && r.amountMinor !== null && w.chain(r.personId)[0] === me)
            .map((r) => ({ ...r, range: null, proposal: null, acts: [] })),
    canRequest: ctx.actor.office || manager,
    today: ctx.today,
  });
}

// ──────────────────────────────────────────────────────────────────── inbox

export interface Task {
  readonly kind: 'approve_cycle' | 'approve_request' | 'propose' | 'returned';
  readonly id: string;
  readonly cycleId: string | null;
  readonly cycle: string | null;
  readonly person: string | null;
  readonly count: number;
  readonly due: Day | null;
}

/** What waits for the caller in Compensation, for their Inbox (CMP-052). */
export async function tasksScreen(ctx: Ctx): Promise<Result<{ tasks: Task[] }>> {
  const w = await worldOf(ctx);
  const me = ctx.actor.personId;
  const tasks: Task[] = [];
  const [cycles, waiting, requests] = await Promise.all([
    ctx.tx.cycles.list(),
    ctx.tx.proposals.waiting(),
    ctx.tx.proposals.requests(),
  ]);
  const named = new Map(cycles.map((c) => [c.id, c]));
  const forMe = waiting.filter((p) => waitsFor(ctx, p));
  for (const [cycleId, count] of Map.groupBy(
    forMe.filter((p) => p.cycleId !== null),
    (p) => p.cycleId ?? '',
  )
    .entries()
    .map(([id, ps]) => [id, ps.length] as const)) {
    const c = named.get(cycleId);
    if (c === undefined || (c.state !== 'open' && c.state !== 'review')) continue;
    tasks.push({
      kind: 'approve_cycle',
      id: `approve:${cycleId}`,
      cycleId,
      cycle: c.name,
      person: null,
      count,
      due: c.dueOn,
    });
  }
  for (const p of forMe.filter((x) => x.cycleId === null))
    tasks.push({
      kind: 'approve_request',
      id: `request:${p.id}`,
      cycleId: null,
      cycle: null,
      person: w.row.get(p.personId)?.name ?? null,
      count: 1,
      due: p.effectiveFrom,
    });
  if (me !== null) {
    for (const c of cycles.filter((x) => x.state === 'open')) {
      // eslint-disable-next-line no-await-in-loop -- one read a cycle that is open, and few are
      const sheet = await sheetOf(ctx, c);
      const todo = sheet.filter(
        (r) =>
          r.managerId === me &&
          (r.proposal === null || r.proposal.state === 'draft' || r.proposal.state === 'returned'),
      );
      const returned = todo.filter((r) => r.proposal?.state === 'returned').length;
      if (todo.length - returned > 0)
        tasks.push({
          kind: 'propose',
          id: `propose:${c.id}`,
          cycleId: c.id,
          cycle: c.name,
          person: null,
          count: todo.length - returned,
          due: c.dueOn,
        });
      if (returned > 0)
        tasks.push({
          kind: 'returned',
          id: `returned:${c.id}`,
          cycleId: c.id,
          cycle: c.name,
          person: null,
          count: returned,
          due: c.dueOn,
        });
    }
    for (const p of requests.filter((x) => x.state === 'returned' && x.proposerId === me))
      tasks.push({
        kind: 'returned',
        id: `returned:${p.id}`,
        cycleId: null,
        cycle: null,
        person: w.row.get(p.personId)?.name ?? null,
        count: 1,
        due: null,
      });
  }
  return ok({ tasks });
}

/**
 * The same, as the Inbox reads every module (`InboxAnswer`): a row a queue,
 * counted once, opening the worksheet or the requests where it is done.
 *
 * ponytail: `at` is now, since a queue has no one moment it arrived at; the
 * oldest waiting proposal's time when the Inbox's order by age matters here.
 */
export async function inboxScreen(ctx: Ctx): Promise<Result<{ items: InboxItem[] }>> {
  const tasks = await tasksScreen(ctx);
  if (!tasks.ok) return tasks;
  const area = t('inbox.compensation', 'Compensation');
  const titleOf = (task: Task): string => {
    const vars = { count: task.count, cycle: task.cycle ?? '', name: task.person ?? '' };
    switch (task.kind) {
      case 'approve_cycle':
        return task.count === 1
          ? t('inbox.approve_one', 'A pay proposal to approve in {{cycle}}', vars)
          : t('inbox.approve_many', '{{count}} pay proposals to approve in {{cycle}}', vars);
      case 'approve_request':
        return t('inbox.approve_request', 'A pay change for {{name}} to approve', vars);
      case 'propose':
        return task.count === 1
          ? t('inbox.propose_one', 'Propose pay for one person in {{cycle}}', vars)
          : t('inbox.propose_many', 'Propose pay for {{count}} people in {{cycle}}', vars);
      case 'returned':
        return task.cycleId === null
          ? t('inbox.returned_request', 'Your pay change for {{name}} was sent back', vars)
          : task.count === 1
            ? t('inbox.returned_one', 'A pay proposal was sent back in {{cycle}}', vars)
            : t('inbox.returned_many', '{{count}} pay proposals were sent back in {{cycle}}', vars);
    }
  };
  return ok({
    items: tasks.value.tasks.map((task): InboxItem => {
      const approval = task.kind === 'approve_cycle' || task.kind === 'approve_request';
      return {
        id: `compensation:${task.id}`,
        lane: 'task',
        kind: approval ? 'compensation.approval' : 'compensation.proposal',
        module: 'compensation',
        area,
        icon: 'pay',
        tone: task.kind === 'returned' ? 'warning' : null,
        title: titleOf(task),
        summary: null,
        from: null,
        at: ctx.at,
        due: task.due as CalendarDate | null,
        dueVerb: approval ? 'decide' : 'due',
        status: null,
        outcome: null,
        count: task.cycleId === null ? null : task.count,
        team: null,
        replies: 0,
        link:
          task.cycleId === null
            ? '/compensation/requests'
            : `/compensation/cycles/${task.cycleId}?view=${approval ? 'for_me' : 'todo'}`,
        openIn: area,
        message: null,
        detail: null,
      };
    }),
  });
}
