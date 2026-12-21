import { bandsOn, type Band } from '../domain/pay.js';
import { rowOf, type Person, type Row } from '../domain/table.js';
import type { Ctx } from './context.js';
import { wroteIn } from './kept.js';
import type { Employee, Label } from './ports.js';

/**
 * Everybody, worked out once (CMP-028): each person's row, who is above them
 * and who is under them. Kept until the company is next written to; a page of
 * a list, a cycle's worksheet and the overview all read it.
 */

/**
 * `make`'s answer, kept until the company is next written to; made afresh
 * where nothing is kept, and by a transaction that has itself written, whose
 * view is not yet anybody else's.
 */
export function keptOf<T>(ctx: Ctx, key: string, make: () => Promise<T>): Promise<T> {
  const answers = ctx.deps.kept;
  return answers === undefined || wroteIn(ctx.tx)
    ? make()
    : answers.of(ctx.caller.tenantId, key, make);
}

export function personOf(
  e: Employee,
  labels: ReadonlyMap<string, string>,
  names: ReadonlyMap<string, string>,
): Person {
  const named = (kind: Label['kind'], id: string | null, own: string | null) =>
    (id === null ? undefined : labels.get(`${kind}:${id}`)) ?? own;
  return {
    personId: e.personId,
    name: e.name,
    department: named('org_unit', e.orgUnitId, e.department),
    location: named('location', e.locationId, e.location),
    entity: named('entity', e.entityId, e.entity),
    managerId: e.managerId,
    manager: e.managerId === null ? null : (names.get(e.managerId) ?? null),
    start: e.start,
    end: e.end,
    grade: e.grade,
    excluded: e.excluded,
  };
}

export interface Listed extends Row {
  readonly account: boolean;
  readonly source: Employee['source'];
}

export interface World {
  readonly employees: ReadonlyMap<string, Employee>;
  /** Everybody's row today, by name. */
  readonly rows: readonly Listed[];
  readonly row: ReadonlyMap<string, Listed>;
  readonly bands: readonly Band[];
  /** The managers above somebody, nearest first. */
  readonly chain: (personId: string) => readonly string[];
  /** Everybody under somebody, through any number of managers. */
  readonly under: (personId: string) => ReadonlySet<string>;
  /** Whether anybody reports to them. */
  readonly manages: (personId: string) => boolean;
}

export const labelsOf = (labels: readonly Label[]): Map<string, string> =>
  new Map(labels.map((l) => [`${l.kind}:${l.id}`, l.name]));

function build(
  ctx: Ctx,
  employees: readonly Employee[],
  labels: readonly Label[],
  bands: readonly Band[],
): World {
  const byId = new Map(employees.map((e) => [e.personId, e]));
  const names = new Map(employees.map((e) => [e.personId, e.name]));
  const named = labelsOf(labels);
  const rows = employees
    .map((e): Listed => ({
      ...rowOf(
        personOf(e, named, names),
        { pay: e.pay, recurring: e.recurring, ratings: e.ratings, bands, cuts: ctx.settings.cuts },
        ctx.today,
      ),
      account: e.accountId !== null,
      source: e.source,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const reports = new Map<string, string[]>();
  for (const e of employees)
    if (e.managerId !== null && e.managerId !== e.personId)
      reports.set(e.managerId, [...(reports.get(e.managerId) ?? []), e.personId]);
  const chain = (personId: string): string[] => {
    const out: string[] = [];
    let at = byId.get(personId)?.managerId ?? null;
    // A loop in the reporting lines ends where it would begin again.
    while (at !== null && at !== personId && !out.includes(at)) {
      out.push(at);
      at = byId.get(at)?.managerId ?? null;
    }
    return out;
  };
  const under = (personId: string): Set<string> => {
    const out = new Set<string>();
    const queue = [...(reports.get(personId) ?? [])];
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) {
      if (out.has(next) || next === personId) continue;
      out.add(next);
      queue.push(...(reports.get(next) ?? []));
    }
    return out;
  };
  return {
    employees: byId,
    rows,
    row: new Map(rows.map((r) => [r.personId, r])),
    bands,
    chain,
    under,
    manages: (personId) => (reports.get(personId)?.length ?? 0) > 0,
  };
}

export const worldOf = (ctx: Ctx): Promise<World> =>
  keptOf(ctx, `world:${ctx.today}`, async () => {
    const [employees, labels, bands] = await Promise.all([
      ctx.tx.employees.list(),
      ctx.tx.labels.list(),
      ctx.tx.bands.list(),
    ]);
    return build(ctx, employees, labels, bands);
  });

/** The bands in force today, one a grade, currency and location. */
export const bandsToday = (ctx: Ctx, w: World): Band[] => bandsOn(w.bands, ctx.today);

/**
 * Whose pay the caller may read outside a cycle (PRD §2): the office
 * everybody's, a manager their people's when the company says so, anybody
 * their own when the company says so.
 */
export function sees(ctx: Ctx, w: World, personId: string): boolean {
  if (ctx.actor.office) return true;
  const me = ctx.actor.personId;
  if (me === null) return false;
  if (me === personId) return ctx.settings.employeesSeeOwn;
  return ctx.settings.managersSeeTeam && w.chain(personId).includes(me);
}
