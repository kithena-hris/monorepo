import 'server-only';

import { compensation, people } from './people';
import type { ScreenLoad, ScreenQuery } from './people-screens';
import type { OperationName } from './compensation-operations';

/**
 * The data each Compensation screen is drawn from, fetched on the server before
 * the page is sent, through the router, as the person signed in (CMP-051).
 */

async function read(
  name: OperationName,
  variables: Record<string, unknown> = {},
): Promise<ScreenLoad> {
  const answer = await compensation<unknown>(name, variables);
  return answer.ok
    ? { status: 'ready', data: answer.data }
    : answer.code === 'UNREACHABLE'
      ? { status: 'error', message: answer.message, unreachable: true }
      : { status: 'error', message: answer.message, code: answer.code };
}

/** A list's view, search, conditions, grouping and order, as the address holds them. */
function table(search: Readonly<Record<string, string>>): Record<string, string | null> {
  const of = (key: string): string | null => {
    const value = search[key];
    return value === undefined || value === '' ? null : value;
  };
  return {
    view: of('view'),
    q: of('q'),
    conds: of('conds'),
    match: of('match'),
    group: of('group'),
    sort: of('sort'),
    dir: of('dir'),
  };
}

/** The most people one ask names: People's own limit (`NAMES_LIMIT`). */
const FACES = 100;

/** Everybody the data names: an object with a `personId` and a `name`, at any depth. */
function namedIn(data: unknown, found: string[] = []): string[] {
  if (Array.isArray(data)) for (const x of data) namedIn(x, found);
  else if (data !== null && typeof data === 'object') {
    const o = data as Record<string, unknown>;
    if (typeof o['personId'] === 'string' && typeof o['name'] === 'string')
      found.push(o['personId']);
    for (const x of Object.values(o)) namedIn(x, found);
  }
  return found;
}

/** The data again, with a `photo` on everybody `photos` has one for. */
function faced(data: unknown, photos: ReadonlyMap<string, string>): unknown {
  if (Array.isArray(data)) return data.map((x) => faced(x, photos));
  if (data === null || typeof data !== 'object') return data;
  const o = data as Record<string, unknown>;
  const photo =
    typeof o['personId'] === 'string' && typeof o['name'] === 'string'
      ? photos.get(o['personId'])
      : undefined;
  return {
    ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, faced(v, photos)])),
    ...(photo === undefined ? {} : { photo }),
  };
}

/**
 * Faces on whoever a screen names, as People lets the reader see them (the
 * Inbox's rule, `inbox/sources.ts`): Compensation holds no photo, and a module
 * does not ask another. Without People, or where it refuses, the screen is
 * drawn as Compensation answered it and a face is initials.
 *
 * `first` are named before anybody else, for a list longer than one ask.
 * ponytail: one ask, so a list of more than a hundred people (the settings'
 * pickers) has faces on its first hundred; a paged names read when that shows.
 */
async function withFaces(load: ScreenLoad, first: readonly string[] = []): Promise<ScreenLoad> {
  if (load.status !== 'ready') return load;
  const personIds = [...new Set([...first, ...namedIn(load.data)])].slice(0, FACES);
  if (personIds.length === 0) return load;
  const named = await people<{
    people: readonly { personId: string; avatarUrl: string | null }[];
  }>('Names', { personIds });
  if (!named.ok) return load;
  const photos = new Map(
    named.data.people.flatMap((p) => (p.avatarUrl === null ? [] : [[p.personId, p.avatarUrl]])),
  );
  return photos.size === 0 ? load : { ...load, data: faced(load.data, photos) };
}

/** Who the settings name as running compensation: their faces before the rest of the list's. */
function chosen(load: ScreenLoad): readonly string[] {
  if (load.status !== 'ready') return [];
  const ids = (load.data as { settings?: Record<string, unknown> } | null)?.settings?.['partners'];
  return Array.isArray(ids) ? ids.filter((id): id is string => typeof id === 'string') : [];
}

/**
 * The page a screen is drawn from. Two arguments and no more: the shell's
 * shared area hands every loader the route's path as a third, and a path
 * taken for a place in a list is refused by Compensation.
 */
export async function loadScreen(component: string, query: ScreenQuery): Promise<ScreenLoad> {
  return loadPage(component, query, null);
}

/**
 * `after` is where a list's rows start: null for the page a screen is drawn
 * from, then the `next` each answer names, for the rows a reader scrolls to.
 */
export async function loadPage(
  component: string,
  query: ScreenQuery,
  after: string | null,
): Promise<ScreenLoad> {
  const load = await page(component, query, after);
  return withFaces(load, component === 'Settings' ? chosen(load) : []);
}

async function page(
  component: string,
  query: ScreenQuery,
  after: string | null,
): Promise<ScreenLoad> {
  switch (component) {
    case 'Overview':
      return read('CompensationOverview');
    case 'People':
      return read('CompensationPeople', { ...table(query.search), after });
    case 'Person':
      return read('CompensationPerson', { personId: query.params['personId'] ?? '' });
    case 'Me':
      return read('MyCompensation');
    case 'Cycles':
      return read('CompensationCycles');
    case 'Cycle':
      return read('CompensationCycle', {
        id: query.params['cycleId'] ?? '',
        ...table(query.search),
        after,
      });
    case 'Requests':
      return read('CompensationRequests', {
        view: query.search['view'] === 'done' ? 'done' : 'open',
      });
    case 'Bands':
      return read('CompensationBands');
    case 'Settings':
      return read('CompensationSettings');
    case 'Components':
      return read('CompensationComponents');
    default:
      return { status: 'none' };
  }
}
