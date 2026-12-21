import { AwardGranted, AwardRevoked, SalaryChanged } from '@kithena/contracts';
import { err, failure, ok, type Result } from '@kithena/domain-kit';

import { isDay, type Day } from '../domain/calendar.js';
import {
  annualMinor,
  history,
  inForce,
  payOn,
  ratingsInForce,
  recurringYearMinor,
  running,
  scoreText,
  tierOf,
  type Award,
  type BasePay,
  type Basis,
  type Rating,
  type Reason,
  type Recurring,
} from '../domain/pay.js';
import {
  groupRows,
  inView,
  matches,
  optionsOf,
  pageOf,
  sortRows,
  totalsOf,
  VIEWS,
  type Cond,
  type Group,
  type Sort,
  type View,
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
import type { Employee } from './ports.js';
import { sees, worldOf, type Listed, type World } from './world.js';

/**
 * Everybody's pay and one person's (CMP-021, PRD §7): the list, the page with
 * its history, and every change the office makes directly. A change made in a
 * cycle or through a request arrives here too, through `paid`.
 */

export interface Query {
  readonly view: View;
  readonly q: string;
  readonly conds: readonly Cond[];
  readonly match: 'all' | 'any';
  readonly group: Group | null;
  readonly sort: Sort;
  readonly dir: 'asc' | 'desc';
}

/** The rows the caller may read outside a cycle. */
export function visible(ctx: Ctx, w: World): readonly Listed[] {
  if (ctx.actor.office) return w.rows;
  const me = ctx.actor.personId;
  if (me === null || !ctx.settings.managersSeeTeam) return [];
  const mine = w.under(me);
  return w.rows.filter((r) => mine.has(r.personId));
}

export async function peopleScreen(ctx: Ctx, query: Query, after = 0): Promise<Result<unknown>> {
  const w = await worldOf(ctx);
  const all = visible(ctx, w).filter((r) => !r.excluded || query.view === 'all');
  if (all.length === 0 && !ctx.actor.office)
    return err(forbidden('Compensation is open to the people who run it'));
  const inThisView = all.filter((r) => inView(r, query.view, ctx.today));
  const shown = sortRows(
    inThisView.filter((r) => matches(r, query.conds, query.match, query.q)),
    query.sort,
    query.dir,
  );
  const page = pageOf(groupRows(shown, query.group), after);
  return ok({
    views: Object.fromEntries(
      VIEWS.map((v) => [v, all.filter((r) => inView(r, v, ctx.today)).length]),
    ),
    groups: page.groups,
    next: page.next,
    totals: totalsOf(shown),
    allTotals: totalsOf(all),
    options: optionsOf(inThisView),
    count: { shown: shown.length, all: inThisView.length },
    canEdit: ctx.actor.office,
    /** People owns who they are: nobody is added here. */
    fromPeople: [...w.employees.values()].some((e) => e.source === 'people'),
    currency: ctx.settings.currency,
  });
}

/** Up to twenty people by name, for a picker: nobody is sent five thousand names to choose from. */
export async function peopleNamed(ctx: Ctx, q: string): Promise<Result<unknown>> {
  const w = await worldOf(ctx);
  const asked = q.trim().toLowerCase();
  const seen = ctx.actor.office ? w.rows : visible(ctx, w);
  return ok({
    people: seen
      .filter((r) => asked === '' || r.name.toLowerCase().includes(asked))
      .slice(0, 20)
      .map((r) => ({ personId: r.personId, name: r.name, department: r.department })),
  });
}

/** Whose account wrote a row, by name where the account is somebody's. */
export function writers(w: World): (by: string) => string | null {
  const names = new Map<string, string>();
  for (const e of w.employees.values()) if (e.accountId !== null) names.set(e.accountId, e.name);
  return (by) => names.get(by) ?? null;
}

async function pageOfPerson(
  ctx: Ctx,
  w: World,
  e: Employee,
  own: boolean,
): Promise<Record<string, unknown>> {
  const row = w.row.get(e.personId);
  const types = await componentsOf(ctx.tx);
  const typeName = (key: string): string => types.find((t) => t.key === key)?.name ?? key;
  const writer = writers(w);
  const standing = ratingsInForce(e.ratings);
  return {
    row,
    employee: {
      personId: e.personId,
      name: e.name,
      email: e.email,
      department: row?.department ?? null,
      location: row?.location ?? null,
      entity: row?.entity ?? null,
      managerId: e.managerId,
      manager: row?.manager ?? null,
      start: e.start,
      end: e.end,
      grade: e.grade,
      excluded: e.excluded,
      source: e.source,
    },
    history: history(e.pay).map((s) => ({
      ...s,
      yearMinor: annualMinor(s.pay),
      // Why somebody's pay changed is the office's to read, not theirs.
      pay: { ...s.pay, note: own ? null : s.pay.note, byName: writer(s.pay.by) },
    })),
    recurring: [...e.recurring]
      .sort((a, b) => b.from.localeCompare(a.from))
      .map((r) => ({
        ...r,
        note: own ? null : r.note,
        name: typeName(r.typeKey),
        running: running(r, ctx.today),
        yearMinor: recurringYearMinor(r, row?.yearMinor ?? null),
      })),
    awards: [...e.awards]
      .sort((a, b) => b.on.localeCompare(a.on))
      .map((a) => ({ ...a, note: own ? null : a.note, name: typeName(a.typeKey) })),
    ratings: [...e.ratings]
      .sort((a, b) => b.periodTo.localeCompare(a.periodTo) || b.at.localeCompare(a.at))
      .map((r) => ({
        id: r.id,
        score: scoreText(r),
        scaleMin: r.scaleMin,
        scaleMax: r.scaleMax,
        tier: tierOf(r, ctx.settings.cuts),
        periodTo: r.periodTo,
        source: r.source,
        superseded: !standing.includes(r),
      })),
    currency: row?.currency ?? ctx.settings.currency,
    weeklyHours: payOn(e.pay, ctx.today)?.weeklyHours ?? ctx.settings.weeklyHours,
  };
}

export async function personScreen(ctx: Ctx, personId: string): Promise<Result<unknown>> {
  const w = await worldOf(ctx);
  const e = w.employees.get(personId);
  if (e === undefined) return err(notFound('person'));
  if (!sees(ctx, w, personId) || personId === ctx.actor.personId)
    // Their own pay is on My pay, where the company's switch decides.
    if (!ctx.actor.office) return err(forbidden('You cannot see this person’s pay'));
  const distinct = (pick: (r: Listed) => string | null): string[] =>
    [...new Set(w.rows.map(pick).filter((v): v is string => v !== null && v !== ''))].sort((a, b) =>
      a.localeCompare(b),
    );
  const [waiting, requests] = await Promise.all([
    ctx.tx.proposals.waiting(),
    ctx.tx.proposals.requests(),
  ]);
  return ok({
    ...(await pageOfPerson(ctx, w, e, false)),
    components: (await componentsOf(ctx.tx)).filter((t) => t.active),
    /** What is in flight for them: said, so nobody changes pay under a proposal. */
    pending: [...waiting, ...requests.filter((p) => p.state === 'draft' || p.state === 'returned')]
      .filter((p, i, all) => p.personId === personId && all.findIndex((x) => x.id === p.id) === i)
      .map((p) => ({ id: p.id, cycleId: p.cycleId, state: p.state })),
    choices: {
      grades: [...new Set([...distinct((r) => r.grade), ...w.bands.map((b) => b.grade)])].sort(
        (a, b) => a.localeCompare(b),
      ),
      departments: distinct((r) => r.department),
      locations: distinct((r) => r.location),
      entities: distinct((r) => r.entity),
    },
    canEdit: ctx.actor.office,
    canRequest:
      !ctx.actor.office &&
      ctx.actor.personId !== null &&
      w.chain(personId)[0] === ctx.actor.personId,
  });
}

/** An employee's own package and its history (PRD §7, "My pay"). */
export async function meScreen(ctx: Ctx): Promise<Result<unknown>> {
  if (ctx.me === null) return err(notFound('pay for you'));
  if (!ctx.settings.employeesSeeOwn)
    return err(forbidden('Your company does not show pay here. Ask whoever runs compensation'));
  return ok(await pageOfPerson(ctx, await worldOf(ctx), ctx.me, true));
}

// ───────────────────────────────────────────────────────────────── writes

export interface PersonInput {
  readonly name: string;
  readonly email: string | null;
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly managerId: string | null;
  readonly start: Day | null;
  readonly end: Day | null;
  readonly grade: string | null;
}

export const blank = (personId: string): Employee => ({
  personId,
  accountId: null,
  name: '',
  email: null,
  orgUnitId: null,
  locationId: null,
  entityId: null,
  department: null,
  location: null,
  entity: null,
  managerId: null,
  start: null,
  end: null,
  excluded: false,
  source: 'compensation',
  grade: null,
  pay: [],
  recurring: [],
  awards: [],
  ratings: [],
});

/** Somebody People does not hold: added here, or changed here. */
export async function savePerson(
  ctx: Ctx,
  personId: string | null,
  input: PersonInput,
): Promise<Result<{ personId: string }>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const held = personId === null ? null : await ctx.tx.employees.get(personId);
  if (personId !== null && held === null) return err(notFound('person'));
  if (held?.source === 'people')
    return err(
      failure('OWNED_BY_PEOPLE', 'This person comes from People. Change who they are there'),
    );
  if (input.start !== null && input.end !== null && input.end < input.start)
    return err(invalid('The last day is before the first', ['end']));
  if (input.managerId !== null) {
    if (input.managerId === personId)
      return err(invalid('Nobody is their own manager', ['managerId']));
    if ((await ctx.tx.employees.get(input.managerId)) === null)
      return err(invalid('Pick a manager from the list', ['managerId']));
  }
  const id = held?.personId ?? ctx.deps.newId();
  await ctx.tx.employees.save({ ...(held ?? blank(id)), ...input, source: 'compensation' });
  await activity(ctx, {
    action: held === null ? 'Added a person to compensation' : 'Changed a person in compensation',
    subjectKind: 'person',
    subjectId: id,
    subjectLabel: input.name,
  });
  return ok({ personId: id });
}

async function heldBy(ctx: Ctx, personId: string): Promise<Result<Employee>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const e = await ctx.tx.employees.get(personId);
  return e === null ? err(notFound('person')) : ok(e);
}

async function change(
  ctx: Ctx,
  e: Employee,
  action: string,
  reason: string | null = null,
): Promise<Result<{ ok: true }>> {
  await ctx.tx.employees.save(e);
  await activity(ctx, {
    action,
    reason,
    subjectKind: 'person',
    subjectId: e.personId,
    subjectLabel: e.name,
  });
  return ok({ ok: true });
}

export async function setGrade(
  ctx: Ctx,
  personId: string,
  grade: string | null,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  return change(ctx, { ...e.value, grade }, grade === null ? 'Cleared a grade' : 'Set a grade');
}

export async function setExcluded(
  ctx: Ctx,
  personId: string,
  excluded: boolean,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  return change(
    ctx,
    { ...e.value, excluded },
    excluded ? 'Left a person out of compensation' : 'Put a person back into compensation',
  );
}

export interface PayInput {
  readonly amountMinor: number;
  readonly currency: string;
  readonly basis: Basis;
  readonly weeklyHours: string | null;
  readonly effectiveFrom: Day;
  readonly reason: Reason;
  readonly note: string | null;
  /** The row this corrects. */
  readonly supersedes: string | null;
}

/**
 * Somebody's base pay from a day, and the event Payroll pays from (PRD §6).
 * The one place a pay row is written, whoever decided it: the office
 * directly, a cycle applied, a request approved.
 */
export async function paid(
  ctx: Ctx,
  e: Employee,
  input: PayInput & { readonly cycleId: string | null; readonly proposalId: string | null },
): Promise<Employee> {
  const row: BasePay = {
    id: ctx.deps.newId(),
    ...input,
    source: 'compensation',
    by: ctx.caller.accountId,
    at: ctx.at,
  };
  // What stood before its day, with the row it replaces out of the way.
  const before =
    inForce(e.pay.filter((p) => p.id !== input.supersedes)).findLast(
      (p) => p.effectiveFrom < row.effectiveFrom,
    ) ?? null;
  await ctx.tx.outbox.publish([
    event(
      ctx,
      SalaryChanged.name,
      { type: 'person', id: e.personId },
      {
        personId: e.personId,
        amount: { amountMinor: row.amountMinor, currency: row.currency },
        previousAmount:
          before === null ? null : { amountMinor: before.amountMinor, currency: before.currency },
        basis: row.basis,
        weeklyHours: row.weeklyHours,
        reason: row.reason,
        cycleId: row.cycleId,
        supersedes: row.supersedes,
      },
      row.effectiveFrom,
      row.id,
    ),
  ]);
  return { ...e, pay: [...e.pay, row] };
}

export function payProblem(e: Employee, input: PayInput): Result<true> {
  if (!isDay(input.effectiveFrom)) return err(invalid('Pick a day', ['effectiveFrom']));
  if (input.amountMinor <= 0) return err(invalid('Pay is more than nothing', ['amountMinor']));
  if (input.basis === 'hour' && input.weeklyHours === null)
    return err(invalid('An hourly rate needs the hours a week', ['weeklyHours']));
  if (e.start !== null && input.effectiveFrom < e.start)
    return err(invalid('That is before they started', ['effectiveFrom']));
  if (input.supersedes !== null && !inForce(e.pay).some((p) => p.id === input.supersedes))
    return err(invalid('That row is no longer in force', ['supersedes']));
  if (
    input.supersedes === null &&
    inForce(e.pay).some((p) => p.effectiveFrom === input.effectiveFrom)
  )
    return err(
      failure('CONFLICT', 'Their pay already changes on that day. Correct that row instead', [
        'effectiveFrom',
      ]),
    );
  return ok(true);
}

export async function setPay(
  ctx: Ctx,
  personId: string,
  input: PayInput,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  const fine = payProblem(e.value, input);
  if (!fine.ok) return fine;
  return change(
    ctx,
    await paid(ctx, e.value, { ...input, cycleId: null, proposalId: null }),
    input.supersedes === null ? 'Changed somebody’s pay' : 'Corrected somebody’s pay',
    input.note,
  );
}

export interface RecurringInput {
  readonly id: string | null;
  readonly typeKey: string;
  readonly amountMinor: number | null;
  readonly percent: string | null;
  readonly per: 'year' | 'month';
  readonly from: Day;
  readonly to: Day | null;
  readonly note: string | null;
}

export async function saveRecurring(
  ctx: Ctx,
  personId: string,
  input: RecurringInput,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  const type = (await componentsOf(ctx.tx)).find((t) => t.key === input.typeKey);
  if (type?.frequency !== 'recurring') return err(invalid('Pick a component', ['typeKey']));
  if (input.to !== null && input.to < input.from)
    return err(invalid('It ends before it starts', ['to']));
  const percent = type.unit === 'percent';
  if (percent ? input.percent === null : (input.amountMinor ?? 0) <= 0)
    return err(invalid('Say how much', [percent ? 'percent' : 'amountMinor']));
  const row: Recurring = {
    ...input,
    id: input.id ?? ctx.deps.newId(),
    amountMinor: percent ? null : input.amountMinor,
    percent: percent ? input.percent : null,
    by: ctx.caller.accountId,
    at: ctx.at,
  };
  if (input.id !== null && !e.value.recurring.some((r) => r.id === input.id))
    return err(notFound('component'));
  return change(
    ctx,
    { ...e.value, recurring: [...e.value.recurring.filter((r) => r.id !== row.id), row] },
    input.id === null ? `Added ${type.name}` : `Changed ${type.name}`,
  );
}

export async function removeRecurring(
  ctx: Ctx,
  personId: string,
  id: string,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  if (!e.value.recurring.some((r) => r.id === id)) return err(notFound('component'));
  return change(
    ctx,
    { ...e.value, recurring: e.value.recurring.filter((r) => r.id !== id) },
    'Removed a pay component',
  );
}

export interface AwardInput {
  readonly typeKey: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly on: Day;
  readonly note: string | null;
}

/** A one-time payment, and the event Payroll adds to the month from. */
export async function awarded(
  ctx: Ctx,
  e: Employee,
  input: AwardInput & { readonly cycleId: string | null },
): Promise<Result<Employee>> {
  const type = (await componentsOf(ctx.tx)).find((t) => t.key === input.typeKey);
  if (type?.frequency !== 'one_time') return err(invalid('Pick a one-time component', ['typeKey']));
  if (input.amountMinor <= 0) return err(invalid('An award is more than nothing', ['amountMinor']));
  const award: Award = { id: ctx.deps.newId(), ...input, by: ctx.caller.accountId, at: ctx.at };
  await ctx.tx.outbox.publish([
    event(
      ctx,
      AwardGranted.name,
      { type: 'person', id: e.personId },
      {
        awardId: award.id,
        personId: e.personId,
        amount: { amountMinor: award.amountMinor, currency: award.currency },
        label: type.name,
        cycleId: award.cycleId,
      },
      award.on,
    ),
  ]);
  return ok({ ...e, awards: [...e.awards, award] });
}

export async function giveAward(
  ctx: Ctx,
  personId: string,
  input: AwardInput,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  const next = await awarded(ctx, e.value, { ...input, cycleId: null });
  return next.ok ? change(ctx, next.value, 'Gave a one-time award', input.note) : next;
}

export async function revokeAward(
  ctx: Ctx,
  personId: string,
  awardId: string,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  if (!e.value.awards.some((a) => a.id === awardId)) return err(notFound('award'));
  await ctx.tx.outbox.publish([
    event(ctx, AwardRevoked.name, { type: 'person', id: personId }, { awardId, personId }),
  ]);
  return change(
    ctx,
    { ...e.value, awards: e.value.awards.filter((a) => a.id !== awardId) },
    'Took back a one-time award',
  );
}

export interface RatingInput {
  /** On the scale given, as a decimal: `3.8`. */
  readonly score: string;
  readonly scaleMin: number;
  readonly scaleMax: number;
  readonly periodTo: Day;
}

export const ratingFrom = (
  ctx: Pick<Ctx, 'deps' | 'at'>,
  input: RatingInput,
  supersedes: string | null,
): Rating => ({
  id: ctx.deps.newId(),
  scoreHundredths: Math.round(Number(input.score) * 100),
  scaleMin: input.scaleMin,
  scaleMax: input.scaleMax,
  periodTo: input.periodTo,
  cycleId: null,
  source: 'compensation',
  supersedes,
  at: ctx.at,
});

/** A score entered here, for a company whose reviews happen elsewhere. */
export async function saveRating(
  ctx: Ctx,
  personId: string,
  input: RatingInput,
): Promise<Result<unknown>> {
  const e = await heldBy(ctx, personId);
  if (!e.ok) return e;
  const score = Number(input.score);
  if (input.scaleMax <= input.scaleMin) return err(invalid('The scale has no room', ['scaleMax']));
  if (score < input.scaleMin || score > input.scaleMax)
    return err(invalid('The score is off the scale', ['score']));
  // The same period again is a correction of what was entered for it.
  const same = ratingsInForce(e.value.ratings).find(
    (r) => r.periodTo === input.periodTo && r.source === 'compensation',
  );
  return change(
    ctx,
    { ...e.value, ratings: [...e.value.ratings, ratingFrom(ctx, input, same?.id ?? null)] },
    same === undefined ? 'Entered a performance score' : 'Corrected a performance score',
  );
}
