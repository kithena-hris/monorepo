import 'server-only';

import { cache } from 'react';
import { compensation, payroll, people, performance, timeOff } from './people';
import { remoteNav } from './remote-manifest';
import { AREAS, placesFor, type Area } from './remotes';
import {
  countsOf,
  EMPTY_SHELL,
  noticesOf,
  timeOffCounts,
  timeOffRoles,
  type AreaPlaces,
  type Overview,
  type ShellData,
  type TimeOffViewer,
  type Waiting,
} from './shell-data';

export type { ShellData } from './shell-data';

/**
 * How many ID checks, duplicates and access requests wait, for HR and
 * finance: People's own count, as the person signed in, null for a queue they
 * do not have. Asked beside the roles, not after them: People answers nulls
 * for anybody else at once.
 */
async function waitingFor(): Promise<Waiting | null> {
  const answer = await people<Waiting>('Waiting');
  return answer.ok ? answer.data : null;
}

/**
 * Once per request, by entitlement set: the shell's layout and the page under
 * it both ask, and each read is several of People's.
 */
export function shellData(entitlements: readonly string[]): Promise<ShellData> {
  return shellDataOnce(entitlements.join('\n'));
}

const shellDataOnce = cache(async (key: string): Promise<ShellData> => {
  // Every other area's manifest, asked beside People rather than after it.
  const [shell, remotes] = await Promise.all([
    peopleShell(key === '' ? [] : key.split('\n')),
    remotesOnce(key),
  ]);
  return { ...shell, remotes };
});

/**
 * Every other area's places for this viewer, once per request, by entitlement
 * set: what a Time Off page's header needs from the shell, without waiting
 * for People's overview, the slowest read behind the rest of it.
 */
export function remotePlaces(
  entitlements: readonly string[],
): Promise<NonNullable<ShellData['remotes']>> {
  return remotesOnce(entitlements.join('\n'));
}

const remotesOnce = cache(async (key: string): Promise<NonNullable<ShellData['remotes']>> => {
  const entitlements = key === '' ? [] : key.split('\n');
  const others = Object.values(AREAS).filter(
    (a) => a !== AREAS.people && entitlements.includes(a.entitlement),
  );
  // Cut to the roles People answers with (its overview carries them too, when
  // only that answers), none where there is no People.
  const roles = entitlements.includes('module.people')
    ? people<ShellData['roles']>('Home').then(async (h) => {
        if (h.ok) return h.data;
        const overview = await people<Overview>('Overview');
        return overview.ok ? overview.data.roles : EMPTY_SHELL.roles;
      })
    : Promise.resolve(EMPTY_SHELL.roles);
  const areas = await Promise.all(
    others.map(async (a) => [a.name, await areaPlaces(a, roles)] as const),
  );
  return Object.fromEntries(areas.flatMap(([name, p]) => (p === null ? [] : [[name, p]])));
});

/**
 * An area's places for this viewer, from its manifest. Time Off is asked once
 * per page who the viewer is to it (`timeOffViewer`, TOF-058a), beside the
 * manifest: whether they approve anybody opens its queues, and what waits
 * for them is its counts. A Time Off that does not answer leaves the shell's
 * roles and no counts, never a guess.
 */
async function areaPlaces(
  area: Area,
  roles: Promise<ShellData['roles']>,
): Promise<AreaPlaces | null> {
  const [found, held, viewer, performer, payer, comp] = await Promise.all([
    remoteNav(area),
    roles,
    area === AREAS.timeoff
      ? timeOff<TimeOffViewer>('TimeOffViewer').then((a) => (a.ok ? a.data : null))
      : null,
    // Performance says who the viewer is to it: HR, a manager, a calibrator (PRF-070).
    area === AREAS.performance
      ? performance<Readonly<Record<string, boolean>>>('PerformanceViewer').then((a) =>
          a.ok ? a.data : null,
        )
      : null,
    // Payroll says whether the viewer runs it: nobody else is shown any of it (PAY-041).
    area === AREAS.payroll
      ? payroll<Readonly<Record<string, boolean>>>('PayrollViewer').then((a) =>
          a.ok ? a.data : null,
        )
      : null,
    // Compensation says who the viewer is to it: its office, a manager, somebody
    // who may see their own pay. Its keys are named for it (CMP-051).
    area === AREAS.compensation
      ? compensation<Readonly<Record<string, boolean>>>('CompensationViewer').then((a) =>
          a.ok ? a.data : null,
        )
      : null,
  ]);
  if (found === null) return null;
  const places = placesFor(
    found.nav,
    payer !== null || comp !== null
      ? { ...held, ...payer, ...comp }
      : performer === null
        ? timeOffRoles(held, viewer)
        : { ...held, ...performer, hr: held.hr || performer['hr'] === true },
  );
  const counts = timeOffCounts(viewer, places.sections);
  return {
    ...places,
    routes: found.routes,
    screens: found.screens,
    counts: counts.sections,
    tabCounts: counts.tabs,
    slots: found.slots,
  };
}

/**
 * People's reads behind the shell, started: each answered once per request
 * (`read` in `people.ts`), so whichever asks first starts them and the rest
 * find them on their way.
 */
function shellReads() {
  return [people<Overview>('Overview'), people<ShellData['roles']>('Home'), waitingFor()] as const;
}

/**
 * Start the shell's People reads now, before the session check returns and
 * before anything knows the company has People: a People page knows it is
 * one from its address, and these are what its header waits for. Every
 * answer is still withheld until the session is confirmed (`people.ts`); one
 * nobody uses is dropped.
 */
export function warmShell(): void {
  void Promise.all(shellReads());
}

/**
 * Start what another area's header waits for (`remotePlaces`) now, before the
 * session check returns, as `warmShell` does for People's: the roles People
 * answers and, for Time Off, who the viewer is to it. Both need nobody's
 * entitlements to be asked, and both are answered once per request, so
 * `areaPlaces` finds them on their way rather than starting them after the
 * check. Every answer is still withheld until the session is confirmed
 * (`people.ts`); one nobody uses (a company without People) is dropped.
 */
export function warmArea(area: Area): void {
  void people<ShellData['roles']>('Home');
  if (area === AREAS.timeoff) void timeOff<TimeOffViewer>('TimeOffViewer');
}

/** People's part of the shell: its places, counts and notices, for a company that has it. */
async function peopleShell(entitlements: readonly string[]): Promise<ShellData> {
  if (!entitlements.includes('module.people')) return EMPTY_SHELL;
  // All at once: the roles on their own (People answers them whether or not
  // anything is published yet, which the overview does not), the overview,
  // and what waits for a decision, which needs nobody's roles to be asked.
  const [route, overview, answered, waiting] = await Promise.all([
    // The manifest, whichever path is asked for: People's own front page is Home's now.
    remoteNav(AREAS.people).catch(() => null),
    ...shellReads(),
  ]);
  const data = overview.ok ? overview.data : null;
  const roles = answered.ok ? answered.data : (data?.roles ?? EMPTY_SHELL.roles);
  if (route === null) return { ...EMPTY_SHELL, roles };
  const places = placesFor(route.nav, roles);
  const counts = data === null ? null : countsOf(data, waiting, places.sections);
  return {
    roles,
    sections: places.sections,
    settings: places.settings,
    actions: places.actions,
    routes: route.routes,
    screens: route.screens,
    counts: counts?.sections ?? {},
    tabCounts: counts?.tabs ?? {},
    notices: data === null ? [] : noticesOf(data),
    waiting,
    viewedAs: data?.viewedAs ?? [],
    now: data?.now ?? null,
  };
}
