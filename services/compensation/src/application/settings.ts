import { err, failure, ok, type Result } from '@kithena/domain-kit';

import { isDay, type Day } from '../domain/calendar.js';
import {
  bandsOn,
  COMPONENT_CATEGORIES,
  ZONES,
  type Band,
  type ComponentType,
  type Zone,
} from '../domain/pay.js';
import {
  activity,
  adminOnly,
  componentsOf,
  invalid,
  notFound,
  office,
  type Ctx,
  type Settings,
} from './context.js';
import { worldOf, type World } from './world.js';

/**
 * Pay bands, the components pay is made of, and how the company runs
 * compensation (CMP-023; PRD §4, §7).
 */

// ──────────────────────────────────────────────────────────────────── bands

const keyOf = (b: Pick<Band, 'grade' | 'currency' | 'location'>): string =>
  `${b.grade}\n${b.currency}\n${b.location ?? ''}`;

export interface BandWithPeople extends Band {
  readonly people: number;
  readonly zones: Readonly<Record<Zone, number>>;
  /** What the band was before, newest first. */
  readonly earlier: readonly Band[];
}

/** The bands in force today, each with who sits in it and where. */
export function bandsWithPeople(ctx: Ctx, w: World): BandWithPeople[] {
  const standing = bandsOn(w.bands, ctx.today);
  const replaced = new Set(w.bands.map((b) => b.supersedes));
  return standing
    .map((b) => {
      // A location's own band holds its people; the one for everywhere, whoever has none.
      const own = standing.some(
        (x) => x.grade === b.grade && x.currency === b.currency && x.location !== null,
      );
      const people = w.rows.filter(
        (r) =>
          !r.excluded &&
          r.grade === b.grade &&
          r.currency === b.currency &&
          (b.location === null
            ? !own ||
              !standing.some(
                (x) =>
                  x.grade === b.grade && x.currency === b.currency && x.location === r.location,
              )
            : r.location === b.location),
      );
      const zones = Object.fromEntries(ZONES.map((z) => [z, 0])) as Record<Zone, number>;
      for (const r of people) if (r.zone !== null) zones[r.zone] += 1;
      return {
        ...b,
        people: people.length,
        zones,
        earlier: w.bands
          .filter(
            (x) =>
              keyOf(x) === keyOf(b) &&
              x.id !== b.id &&
              !replaced.has(x.id) &&
              x.effectiveFrom < b.effectiveFrom,
          )
          .sort((x, y) => y.effectiveFrom.localeCompare(x.effectiveFrom)),
      };
    })
    .sort(
      (a, b) =>
        a.grade.localeCompare(b.grade, undefined, { numeric: true }) ||
        a.currency.localeCompare(b.currency) ||
        (a.location ?? '').localeCompare(b.location ?? ''),
    );
}

export async function bandsScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const w = await worldOf(ctx);
  const replaced = new Set(w.bands.map((b) => b.supersedes));
  const distinct = (values: readonly (string | null)[]): string[] =>
    [...new Set(values.filter((v): v is string => v !== null && v !== ''))].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    );
  return ok({
    bands: bandsWithPeople(ctx, w),
    upcoming: w.bands
      .filter((b) => b.effectiveFrom > ctx.today && !replaced.has(b.id))
      .sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom)),
    /** People with a grade no band answers to: the next band to write. */
    unbanded: distinct(w.rows.filter((r) => r.checks.includes('no_band')).map((r) => r.grade)),
    choices: {
      grades: distinct([...w.bands.map((b) => b.grade), ...w.rows.map((r) => r.grade)]),
      locations: distinct(w.rows.map((r) => r.location)),
      currencies: distinct([ctx.settings.currency, ...w.rows.map((r) => r.currency)]),
    },
    currency: ctx.settings.currency,
    today: ctx.today,
    canEdit: true,
  });
}

export interface BandInput {
  /** The band this corrects or takes over. */
  readonly supersedes: string | null;
  readonly grade: string;
  readonly currency: string;
  readonly location: string | null;
  readonly minMinor: number;
  readonly midMinor: number;
  readonly maxMinor: number;
  readonly effectiveFrom: Day;
}

export function bandProblem(bands: readonly Band[], input: BandInput): Result<true> {
  if (input.grade.trim() === '') return err(invalid('Name the grade', ['grade']));
  if (!isDay(input.effectiveFrom)) return err(invalid('Pick a day', ['effectiveFrom']));
  if (input.minMinor <= 0) return err(invalid('A band starts above nothing', ['minMinor']));
  if (input.midMinor < input.minMinor)
    return err(invalid('The midpoint is at or above the minimum', ['midMinor']));
  if (input.maxMinor < input.midMinor)
    return err(invalid('The maximum is at or above the midpoint', ['maxMinor']));
  const replaced = new Set(bands.map((b) => b.supersedes));
  if (input.supersedes !== null) {
    if (!bands.some((b) => b.id === input.supersedes && !replaced.has(b.id)))
      return err(invalid('That band is no longer in force', ['supersedes']));
  } else if (
    bands.some(
      (b) =>
        !replaced.has(b.id) && keyOf(b) === keyOf(input) && b.effectiveFrom === input.effectiveFrom,
    )
  )
    return err(
      failure('CONFLICT', 'This band already changes on that day. Correct that one instead', [
        'effectiveFrom',
      ]),
    );
  return ok(true);
}

export async function saveBand(ctx: Ctx, input: BandInput): Promise<Result<{ id: string }>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const fine = bandProblem(await ctx.tx.bands.list(), input);
  if (!fine.ok) return fine;
  const band: Band = {
    id: ctx.deps.newId(),
    ...input,
    grade: input.grade.trim(),
    source: 'compensation',
    by: ctx.caller.accountId,
    at: ctx.at,
  };
  await ctx.tx.bands.save(band);
  await activity(ctx, {
    action: input.supersedes === null ? 'Set a pay band' : 'Corrected a pay band',
    area: 'settings',
    subjectKind: 'band',
    subjectId: band.id,
    subjectLabel: band.location === null ? band.grade : `${band.grade}, ${band.location}`,
  });
  return ok({ id: band.id });
}

/** A band entered by mistake; one it had replaced stands again. */
export async function removeBand(ctx: Ctx, id: string): Promise<Result<unknown>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const band = (await ctx.tx.bands.list()).find((b) => b.id === id);
  if (band === undefined) return err(notFound('band'));
  if (band.source === 'people')
    return err(failure('OWNED_BY_PEOPLE', 'This band came from People. Replace it with one here'));
  await ctx.tx.bands.remove(id);
  await activity(ctx, {
    action: 'Removed a pay band',
    area: 'settings',
    subjectKind: 'band',
    subjectId: id,
    subjectLabel: band.grade,
  });
  return ok({ ok: true });
}

// ─────────────────────────────────────────────────────────────── components

export async function componentsScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const w = await worldOf(ctx);
  const used = new Map<string, number>();
  for (const e of w.employees.values())
    for (const key of new Set([
      ...e.recurring.map((r) => r.typeKey),
      ...e.awards.map((a) => a.typeKey),
    ]))
      used.set(key, (used.get(key) ?? 0) + 1);
  return ok({
    components: (await componentsOf(ctx.tx)).map((t) => ({ ...t, people: used.get(t.key) ?? 0 })),
    categories: COMPONENT_CATEGORIES,
    canEdit: true,
  });
}

export interface ComponentInput {
  /** Null: a new one. */
  readonly key: string | null;
  readonly name: string;
  readonly frequency: ComponentType['frequency'];
  readonly category: ComponentType['category'];
  readonly unit: ComponentType['unit'];
  readonly active: boolean;
}

export async function saveComponent(
  ctx: Ctx,
  input: ComponentInput,
): Promise<Result<{ key: string }>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const all = await componentsOf(ctx.tx);
  const held = input.key === null ? null : (all.find((t) => t.key === input.key) ?? null);
  if (input.key !== null && held === null) return err(notFound('component'));
  if (input.name.trim() === '') return err(invalid('Name it', ['name']));
  if (
    all.some((t) => t.key !== held?.key && t.name.toLowerCase() === input.name.trim().toLowerCase())
  )
    return err(invalid('Another component has that name', ['name']));
  if (input.frequency === 'one_time' && input.unit === 'percent')
    return err(invalid('A one-time payment is an amount', ['unit']));
  // What it is paid as cannot change under the rows that already use it.
  if (held !== null && (held.frequency !== input.frequency || held.unit !== input.unit))
    return err(invalid('How a component is paid cannot change once it exists', ['frequency']));
  const next: ComponentType = {
    key: held?.key ?? ctx.deps.newId(),
    name: input.name.trim(),
    frequency: input.frequency,
    category: input.category,
    unit: input.unit,
    active: input.active,
  };
  await ctx.tx.settings.set('components', [...all.filter((t) => t.key !== next.key), next]);
  await activity(ctx, {
    action: held === null ? 'Added a pay component' : 'Changed a pay component',
    area: 'settings',
    subjectKind: 'component',
    subjectId: next.key,
    subjectLabel: next.name,
  });
  return ok({ key: next.key });
}

// ───────────────────────────────────────────────────────────────── settings

export async function settingsScreen(ctx: Ctx): Promise<Result<unknown>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const w = await worldOf(ctx);
  return ok({
    settings: ctx.settings,
    partners: ctx.settings.partners.map((personId) => ({
      personId,
      name: w.row.get(personId)?.name ?? null,
    })),
    canEdit: ctx.actor.admin,
  });
}

export async function saveSettings(ctx: Ctx, input: Settings): Promise<Result<unknown>> {
  const may = adminOnly(ctx);
  if (!may.ok) return may;
  const [low, high] = input.cuts;
  if (!(low > 0 && low < high && high < 100))
    return err(invalid('The cuts run from the lower to the higher, inside the scale', ['cuts']));
  if (Number(input.weeklyHours) <= 0 || Number(input.weeklyHours) > 100)
    return err(invalid('A week has between one and a hundred hours', ['weeklyHours']));
  for (const personId of input.partners)
    // eslint-disable-next-line no-await-in-loop -- a handful of people
    if ((await ctx.tx.employees.get(personId)) === null)
      return err(invalid('Pick people from the list', ['partners']));
  await ctx.tx.settings.set('settings', input);
  await activity(ctx, {
    action: 'Changed how compensation is run',
    area: 'settings',
    subjectKind: 'settings',
    subjectId: 'compensation',
    subjectLabel: null,
  });
  return ok({ ok: true });
}
