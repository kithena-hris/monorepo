import { err, ok, type Result } from '@kithena/domain-kit';

import { addDays } from '../domain/calendar.js';
import { ZONES, type Zone } from '../domain/pay.js';
import { CHECKS, totalsOf } from '../domain/table.js';
import { forbidden, type Ctx } from './context.js';
import { visible } from './people.js';
import { worldOf } from './world.js';

/**
 * Where compensation stands (PRD §7, the overview): what everybody costs, who
 * needs a look, where people sit in their bands, what changed and what is
 * about to. The office reads the company; a manager, their people.
 */
export async function overviewScreen(ctx: Ctx): Promise<Result<unknown>> {
  const w = await worldOf(ctx);
  const rows = visible(ctx, w).filter((r) => !r.excluded && (r.end === null || r.end >= ctx.today));
  if (rows.length === 0 && !ctx.actor.office)
    return err(forbidden('Compensation is open to the people who run it'));
  const [cycles, waiting] = await Promise.all([ctx.tx.cycles.list(), ctx.tx.proposals.waiting()]);
  const zones = Object.fromEntries(ZONES.map((z) => [z, 0])) as Record<Zone, number>;
  for (const r of rows) if (r.zone !== null) zones[r.zone] += 1;
  const yearAgo = addDays(ctx.today, -365);
  const changed = rows.filter((r) => r.lastChange !== null && r.lastChange.on > yearAgo);
  const upcoming = rows.filter((r) => r.upcoming !== null);
  const brief = (r: (typeof rows)[number]) => ({
    personId: r.personId,
    name: r.name,
    department: r.department,
    currency: r.currency,
    amountMinor: r.amountMinor,
    basis: r.basis,
    lastChange: r.lastChange,
    upcoming: r.upcoming,
    checks: r.checks,
  });
  // The departments that cost the most, in the currency most people are paid in.
  const main = totalsOf(rows)[0]?.currency ?? ctx.settings.currency;
  const departments = new Map<string, { people: number; yearMinor: number }>();
  for (const r of rows) {
    if (r.currency !== main) continue;
    const d = departments.get(r.department ?? '') ?? { people: 0, yearMinor: 0 };
    d.people += 1;
    d.yearMinor += r.yearMinor ?? 0;
    departments.set(r.department ?? '', d);
  }
  const attention = rows.filter((r) => r.checks.length > 0);
  return ok({
    people: rows.length,
    totals: totalsOf(rows),
    counts: {
      ...Object.fromEntries(
        CHECKS.map((c) => [c, rows.filter((r) => r.checks.includes(c)).length]),
      ),
      attention: attention.length,
      changed: changed.length,
      upcoming: upcoming.length,
      unrated: rows.filter((r) => r.rating === null).length,
    },
    zones,
    currency: main,
    departments: [...departments.entries()]
      .map(([name, d]) => ({ name: name === '' ? null : name, ...d }))
      .sort((a, b) => b.yearMinor - a.yearMinor)
      .slice(0, 5),
    attention: attention.slice(0, 5).map(brief),
    changed: [...changed]
      .sort((a, b) => (b.lastChange?.on ?? '').localeCompare(a.lastChange?.on ?? ''))
      .slice(0, 5)
      .map(brief),
    upcoming: [...upcoming]
      .sort((a, b) => (a.upcoming?.on ?? '').localeCompare(b.upcoming?.on ?? ''))
      .slice(0, 5)
      .map(brief),
    cycles: cycles
      .filter((c) => c.state === 'open' || c.state === 'review' || c.state === 'approved')
      .filter((c) => ctx.actor.office || c.state !== 'approved')
      .slice(0, 5)
      .map((c) => ({
        id: c.id,
        name: c.name,
        state: c.state,
        effectiveFrom: c.effectiveFrom,
        dueOn: c.dueOn,
        waiting: waiting.filter((p) => p.cycleId === c.id).length,
      })),
    requests: waiting.filter(
      (p) =>
        p.cycleId === null &&
        (ctx.actor.office ||
          p.awaiting === ctx.actor.personId ||
          p.proposerId === ctx.actor.personId),
    ).length,
    canEdit: ctx.actor.office,
    today: ctx.today,
  });
}
