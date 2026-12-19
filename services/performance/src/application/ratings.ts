import type { PerformanceRating } from '@kithena/contracts';
import { ok, type Result } from '@kithena/domain-kit';

import type { Cycle } from '../domain/cycle.js';
import { ratingOf, type Review } from '../domain/review.js';
import { event, hrOnly, publish, type Ctx } from './context.js';
import { settingsOf } from './settings.js';

/**
 * The performance score, for whoever outside Performance needs it (PRD §17.6,
 * PRF-202). Two ways in, one rule (`ratingOf`) behind both:
 *
 * - `performance.rating.finalized`, once per person when a score is final:
 *   at calibration's finalise, or when the cycle closes without one. A later
 *   change carries `supersedes`, so a consumer keeping its own copy replaces
 *   rather than adds.
 * - `GET /v1/ratings`, the same rows on request, shaped by `PerformanceRating`
 *   in `packages/contracts`: a consumer that starts late, or lost an event,
 *   reads here and is then in step.
 *
 * A score and nothing else: no answer, comment or name leaves with it.
 */

const closed = (c: Cycle): boolean => c.state === 'closed' || c.state === 'archived';

/** Tell the other modules one person's score is final, and remember on the review that we did. */
export async function announce(
  ctx: Ctx,
  c: Cycle,
  r: Review,
  sessionId: string | null,
): Promise<boolean> {
  const rating = ratingOf([r], true);
  // Said already, and unchanged: once is the contract.
  if (rating === null || r.rated?.hundredths === rating.scoreHundredths) return false;
  const scale = (await settingsOf(ctx)).general.scale;
  const e = event(
    ctx,
    'performance.rating.finalized',
    { type: 'rating', id: `${c.id}:${r.subjectId}` },
    {
      cycleId: c.id,
      sessionId,
      personId: r.subjectId,
      scoreHundredths: rating.scoreHundredths,
      scaleMin: scale[0]?.value ?? 1,
      scaleMax: scale.at(-1)?.value ?? 5,
      periodTo: c.period.to,
      supersedes: rating.eventId,
    },
    c.period.to,
  );
  await publish(ctx, e);
  await ctx.tx.reviews.save({
    ...r,
    rated: { eventId: e.eventId, hundredths: rating.scoreHundredths, at: ctx.at },
  });
  return true;
}

/** A cycle closing makes every score in it final: announce the ones calibration did not. */
export async function announceClosed(ctx: Ctx, c: Cycle): Promise<number> {
  let said = 0;
  for (const r of await ctx.tx.reviews.find({ cycleId: c.id }))
    if (r.kind === 'manager' && (await announce(ctx, c, r, r.calibrated?.sessionId ?? null)))
      said += 1;
  return said;
}

/** Scores as other modules read them: one row a person a cycle, newest period first. */
export async function ratings(
  ctx: Ctx,
  filter: {
    personId?: string | undefined;
    cycleId?: string | undefined;
    all?: boolean | undefined;
  },
): Promise<Result<{ rows: PerformanceRating[] }>> {
  const may = hrOnly(ctx);
  if (!may.ok) return may;
  const scale = (await settingsOf(ctx)).general.scale;
  const word = (hundredths: number): string =>
    scale.reduce(
      (best, o) =>
        Math.abs(o.value - hundredths / 100) <= Math.abs(best.value - hundredths / 100) ? o : best,
      scale[0] ?? { value: 0, label: '' },
    ).label;
  const cycles = (await ctx.tx.cycles.find()).filter(
    (c) => filter.cycleId === undefined || c.id === filter.cycleId,
  );
  const rows: PerformanceRating[] = [];
  for (const c of cycles) {
    const bySubject = new Map<string, Review[]>();
    for (const r of await ctx.tx.reviews.find({ cycleId: c.id })) {
      if (filter.personId !== undefined && r.subjectId !== filter.personId) continue;
      bySubject.set(r.subjectId, [...(bySubject.get(r.subjectId) ?? []), r]);
    }
    for (const reviews of bySubject.values()) {
      const rating = ratingOf(reviews, closed(c));
      if (rating === null || (!rating.final && filter.all !== true)) continue;
      const r = reviews.find((x) => x.id === rating.reviewId);
      rows.push({
        cycleId: c.id,
        cycleName: c.name,
        reviewId: rating.reviewId,
        personId: rating.personId,
        scoreHundredths: rating.scoreHundredths,
        scaleMin: scale[0]?.value ?? 1,
        scaleMax: scale.at(-1)?.value ?? 5,
        label: word(rating.scoreHundredths),
        periodFrom: c.period.from,
        periodTo: c.period.to,
        calibrated: rating.calibrated,
        final: rating.final,
        finalAt: rating.final ? (r?.rated?.at ?? r?.calibrated?.at ?? c.closedAt ?? null) : null,
      } as PerformanceRating);
    }
  }
  return ok({
    rows: rows.toSorted(
      (a, b) => b.periodTo.localeCompare(a.periodTo) || a.personId.localeCompare(b.personId),
    ),
  });
}
