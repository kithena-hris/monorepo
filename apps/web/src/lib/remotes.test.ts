import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EMPLOYEE, FINANCE, HR, PEOPLE_NAV } from './people-nav.fixture';
import {
  AREAS,
  areaOf,
  currentPlace,
  currentTab,
  firstUnder,
  headerFrame,
  matchPath,
  placesFor,
} from './remotes';
import { matchRoute, remoteNav, remoteRoute } from './remote-manifest';
import timeOff from '../../timeoff/public/routes.json';

describe('matchRoute', () => {
  const manifest = {
    routes: [
      { path: '/people', component: 'PeopleHome' },
      { path: '/people/:id', component: 'Profile' },
      { path: '/people/directory/list', component: 'Directory' },
    ],
  };

  it('names the component for a listed path', () => {
    expect(matchRoute(manifest, '/people')).toMatchObject({ component: 'PeopleHome', params: {} });
  });

  it('prefers a literal path to a pattern listed before it', () => {
    expect(matchRoute(manifest, '/people/directory/list')?.component).toBe('Directory');
  });

  it('reads a parameter out of a pattern', () => {
    expect(matchRoute(manifest, '/people/0190a3c4-0000-7000-8000-000000000001')).toMatchObject({
      component: 'Profile',
      path: '/people/:id',
      params: { id: '0190a3c4-0000-7000-8000-000000000001' },
    });
  });

  it('refuses a parameter that is not one plain segment', () => {
    expect(matchRoute(manifest, '/people/a.b')).toBeUndefined();
    expect(matchRoute(manifest, '/people/x/y')).toBeUndefined();
  });

  it('is undefined for a path the remote does not list', () => {
    expect(matchRoute(manifest, '/people/nobody/at-all')).toBeUndefined();
  });

  it('lists every path, for the shell to match the address against in the browser', () => {
    expect(matchRoute(manifest, '/people')?.routes).toEqual([
      '/people',
      '/people/:id',
      '/people/directory/list',
    ]);
  });

  it('is null for something that is not a manifest', () => {
    expect(matchRoute({ routes: [{ path: 'people' }] }, '/people')).toBeNull();
    expect(matchRoute('<html>', '/people')).toBeNull();
  });

  it('carries the sections, actions and settings, and none when a manifest lists none', () => {
    const nav = {
      sections: [
        { path: '/people/directory/list', label: 'Directory', summary: 'List, cards or org chart' },
        {
          path: '/people/insights/headcount',
          label: 'Insights',
          tabs: [
            { path: '/people/insights/headcount', label: 'Headcount' },
            { path: '/people/insights/pay', label: 'Pay & diversity', for: ['hr'] },
          ],
        },
      ],
      actions: [{ path: '/people/directory/list?add=person', label: 'Add employee', for: ['hr'] }],
      settings: [
        {
          path: '/settings/people/roles',
          label: 'Roles',
          description: 'Who holds which role.',
          for: ['hr'],
        },
      ],
    };
    expect(matchRoute({ ...manifest, ...nav }, '/people')?.nav).toEqual(nav);
    expect(matchRoute(manifest, '/people')?.nav).toEqual({
      sections: [],
      actions: [],
      settings: [],
    });
  });

  it('opens a setting only to the roles it lists', () => {
    const settings = [
      { path: '/settings/people/organisation', label: 'Organisation' },
      { path: '/settings/people/fields', label: 'Employee fields', for: ['admin'] },
    ];
    const cut = (roles: Record<string, boolean>) =>
      placesFor({ sections: [], actions: [], settings }, roles).settings.map((s) => s.label);
    expect(cut({ admin: true })).toEqual(['Organisation', 'Employee fields']);
    expect(cut({ hr: true })).toEqual(['Organisation']);
  });
});

describe('matchPath', () => {
  const paths = ['/people', '/people/:id', '/people/me', '/people/:id/history'];

  it('is the route the address is, a literal before a pattern', () => {
    expect(matchPath(paths, '/people/me')?.path).toBe('/people/me');
    expect(matchPath(paths, '/people/01a0')?.path).toBe('/people/:id');
    expect(matchPath(paths, '/people/01a0/history')?.path).toBe('/people/:id/history');
  });

  it('takes a field key, snake case, as a parameter, and nothing that leaves the segment', () => {
    const change = ['/settings/people/fields/:key/change'];
    expect(matchPath(change, '/settings/people/fields/first_day/change')?.params).toEqual({
      key: 'first_day',
    });
    expect(matchPath(change, '/settings/people/fields/a.b/change')).toBeUndefined();
    expect(matchPath(change, '/settings/people/fields/%2e%2e/change')).toBeUndefined();
  });

  it('marks the section the server would, from the address alone', () => {
    const hr = placesFor(PEOPLE_NAV, HR).sections;
    const at = (address: string) => currentPlace(hr, matchPath(paths, address)?.path ?? null);
    expect(at('/people/01a0')?.label).toBe('Directory');
    expect(at('/people/me')).toBeUndefined();
  });
});

describe('placesFor', () => {
  const nav = {
    sections: [
      { path: '/people', label: 'Overview' },
      { path: '/people/import', label: 'Import', for: ['hr'] },
      {
        path: '/people/data-health/access-requests',
        label: 'Access requests',
        for: ['finance', 'hr'],
      },
    ],
    actions: [{ path: '/people/directory/list?add=person', label: 'Add employee', for: ['hr'] }],
  };

  it('opens a place to any one of its roles, and everything unmarked to everybody', () => {
    const labels = (roles: Record<string, boolean>) => {
      const open = placesFor(nav, roles);
      return [...open.sections, ...open.actions].map((p) => p.label);
    };
    expect(labels({ hr: true })).toEqual(['Overview', 'Import', 'Access requests', 'Add employee']);
    expect(labels({ finance: true, hr: false })).toEqual(['Overview', 'Access requests']);
    expect(labels({})).toEqual(['Overview']);
  });

  it('keeps an umbrella page’s tabs the viewer opens, each named for them, linked to the first', () => {
    const review = (roles: Record<string, boolean>) =>
      placesFor(PEOPLE_NAV, roles).sections.find((s) => s.label === 'Review');
    expect(review(HR)?.path).toBe('/people/review/waiting');
    expect(review(HR)?.tabs?.map((t) => t.label)).toEqual([
      'Waiting for me',
      'Flagged',
      'I asked',
      'Decided',
    ]);
    // Finance's Review is its requests; anybody else's, their own changes.
    expect(review(FINANCE)?.tabs?.map((t) => t.label)).toEqual(['Your requests', 'Decided']);
    expect(review(EMPLOYEE)?.tabs?.map((t) => t.label)).toEqual(['Waiting', 'Decided']);
    expect(review(EMPLOYEE)?.path).toBe('/people/review/waiting');
  });

  it('drops an umbrella page none of whose tabs the viewer opens', () => {
    const one = {
      sections: [
        {
          path: '/people/a/one',
          label: 'A',
          tabs: [{ path: '/people/a/one', label: 'One', for: ['hr'] }],
        },
      ],
      actions: [],
    };
    expect(placesFor(one, { finance: true }).sections).toEqual([]);
  });
});

describe('currentPlace', () => {
  const hr = placesFor(PEOPLE_NAV, HR).sections;
  const at = (route: string | null) => currentPlace(hr, route)?.label;

  it('is the section of a tab, of what a section owns, and of a directory view', () => {
    expect(at('/people/review/decided')).toBe('Review');
    expect(at('/people/insights/workforce')).toBe('Insights');
    expect(at('/people/reports/:id')).toBe('Insights');
    expect(at('/people/directory/list')).toBe('Directory');
    expect(at('/people/directory/org-chart')).toBe('Directory');
    expect(at('/people/:id/history')).toBe('Directory');
    expect(at('/people/import')).toBe('Import and export');
  });

  it('is nothing for a route no place claims', () => {
    expect(at(null)).toBeUndefined();
    expect(at('/people')).toBeUndefined();
    expect(at('/people/me')).toBeUndefined();
  });

  it('finds the tab a route is, and none off an umbrella page', () => {
    const review = currentPlace(hr, '/people/review/flagged');
    expect(currentTab(review, '/people/review/flagged')?.label).toBe('Flagged');
    expect(currentTab(currentPlace(hr, '/people/reports'), '/people/reports')).toBeUndefined();
    expect(currentTab(currentPlace(hr, '/people/:id'), '/people/:id')).toBeUndefined();
  });
});

describe('headerFrame', () => {
  const hr = placesFor(PEOPLE_NAV, HR);
  const counts = {
    sections: { '/people/review/waiting': 9 },
    tabs: { '/people/review/waiting': 9 },
  };

  it('titles an umbrella page by its section, with its tabs, counts and the one you are on', () => {
    const frame = headerFrame(hr, '/people/review/flagged', '/people', counts);
    expect(frame.section).toBe('Review');
    expect(frame.tabs).toEqual([
      { href: '/people/review/waiting', label: 'Waiting for me', current: false, count: 9 },
      { href: '/people/review/flagged', label: 'Flagged', current: true },
      { href: '/people/review/asked', label: 'I asked', current: false },
      { href: '/people/review/decided', label: 'Decided', current: false },
    ]);
  });

  it('lists the sections as one group, each with its icon and count, this one marked', () => {
    const frame = headerFrame(hr, '/people/review/flagged', '/people', counts);
    expect(frame.siblingsLabel).toBe('People sections');
    expect(frame.siblings.map((g) => g.label)).toEqual(['People']);
    const items = frame.siblings[0]?.items ?? [];
    expect(items.map((i) => i.label)).toEqual([
      'Directory',
      'Review',
      'Import and export',
      'Insights',
    ]);
    expect(items.find((i) => i.current)?.label).toBe('Review');
    expect(items.find((i) => i.label === 'Review')).toMatchObject({ icon: 'approve', count: 9 });
  });

  it('has no tabs off an umbrella page, and on a page an umbrella tab only owns', () => {
    expect(headerFrame(hr, '/people/directory/list', '/people').tabs).toBeUndefined();
    const reports = headerFrame(hr, '/people/reports', '/people');
    expect(reports.section).toBe('Insights');
    expect(reports.tabs?.some((t) => t.current)).toBe(false);
  });

  it('has no tabs on one thing’s own page: the list’s tabs stay on the list', () => {
    // A report, a review being written: the umbrella's tabs are the list's.
    const report = headerFrame(hr, '/people/reports/:id', '/people');
    expect(report.section).toBe('Insights');
    expect(report.tabs).toBeUndefined();
  });

  it('offers adding somebody where it belongs, as the dialog over the directory', () => {
    expect(headerFrame(hr, '/people/directory/list', '/people').actions).toEqual([
      { href: '/people/directory/list?add=person', label: 'Add person', icon: 'hire' },
    ]);
    expect(
      headerFrame(placesFor(PEOPLE_NAV, EMPLOYEE), '/people/directory/list', '/people').actions,
    ).toEqual([]);
  });
});

describe('firstUnder', () => {
  const sections = (roles: Record<string, boolean>) => placesFor(PEOPLE_NAV, roles).sections;

  it('sends a bare section to the first tab or view the viewer opens', () => {
    expect(firstUnder(sections(HR), '/people/review')).toBe('/people/review/waiting');
    expect(firstUnder(sections(FINANCE), '/people/review')).toBe('/people/review/waiting');
    // People's own front page is Home's now: its bare path is the first section.
    expect(firstUnder(sections(EMPLOYEE), '/people')).toBe('/people/directory/list');
    expect(firstUnder(sections(HR), '/people/insights/')).toBe('/people/insights/what-changed');
    expect(firstUnder(sections(EMPLOYEE), '/people/directory')).toBe('/people/directory/list');
  });

  it('sends nothing else anywhere', () => {
    expect(firstUnder(sections(EMPLOYEE), '/people/data-health')).toBeUndefined();
    expect(firstUnder(sections(EMPLOYEE), '/people/insights')).toBeUndefined();
    expect(firstUnder(sections(HR), '/people/data')).toBeUndefined();
    expect(firstUnder(sections(HR), '/people/nobody')).toBeUndefined();
  });
});

describe('remoteRoute', () => {
  const asked: string[] = [];

  beforeEach(() => {
    asked.length = 0;
    vi.stubEnv('PEOPLE_REMOTE_URL', 'https://people.example/');
    vi.stubEnv('TIMEOFF_REMOTE_URL', 'https://timeoff.example');
    const manifests: Record<string, unknown> = {
      'https://people.example/routes.json': {
        routes: [{ path: '/people/:id', component: 'Profile' }],
      },
      'https://timeoff.example/routes.json': {
        routes: [
          { path: '/time-off/overview', component: 'Overview' },
          { path: '/settings/time-off/leave-types', component: 'LeaveTypes' },
        ],
        slots: { topBar: 'TopBarClock', sideBar: 'NotYet' },
      },
    };
    vi.stubGlobal('fetch', (url: string) => {
      asked.push(url);
      const body = manifests[url];
      return Promise.resolve(
        body === undefined ? new Response(null, { status: 404 }) : Response.json(body),
      );
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('reads a /time-off path, and a Time Off setting, from the Time Off remote', async () => {
    expect(await remoteRoute('/time-off/overview')).toMatchObject({
      area: AREAS.timeoff,
      base: 'https://timeoff.example',
      entry: '/_timeoff/remoteEntry.js',
      component: 'Overview',
    });
    expect(await remoteRoute('/settings/time-off/leave-types')).toMatchObject({
      component: 'LeaveTypes',
    });
    expect(asked).toEqual([
      'https://timeoff.example/routes.json',
      'https://timeoff.example/routes.json',
    ]);
  });

  it('reads a People path from the People remote, as it always has', async () => {
    expect(await remoteRoute('/people/p-1')).toMatchObject({
      area: AREAS.people,
      base: 'https://people.example',
      entry: '/_people/remoteEntry.js',
      component: 'Profile',
      params: { id: 'p-1' },
    });
    expect(asked).toEqual(['https://people.example/routes.json']);
  });

  it('finds the People remote on its local port when its URL is unset', async () => {
    vi.stubEnv('PEOPLE_REMOTE_URL', undefined);
    await remoteRoute('/people/p-1');
    expect(asked).toEqual(['http://localhost:3002/routes.json']);
  });

  it('finds the Time Off remote on its local port when its URL is unset', async () => {
    vi.stubEnv('TIMEOFF_REMOTE_URL', undefined);
    await remoteRoute('/time-off/overview');
    expect(asked).toEqual(['http://localhost:3003/routes.json']);
  });

  it('reads an area’s places whichever path is asked, and nothing from a remote that is down', async () => {
    expect(await remoteNav(AREAS.timeoff)).toMatchObject({
      routes: ['/time-off/overview', '/settings/time-off/leave-types'],
      nav: { sections: [], actions: [], settings: [] },
    });
    // The places in the chrome it fills; one this shell does not draw is left out.
    expect((await remoteNav(AREAS.timeoff))?.slots).toEqual({ topBar: 'TopBarClock' });
    vi.stubEnv('TIMEOFF_REMOTE_URL', 'https://down.example');
    expect(await remoteNav(AREAS.timeoff)).toBeNull();
  });

  it('is no screen for a path no remote owns', async () => {
    expect(areaOf('/time-offer')).toBeUndefined();
    expect(await remoteRoute('/settings/shortcuts')).toBeUndefined();
    expect(asked).toEqual([]);
  });
});

describe('the Time Off manifest', () => {
  const nav = matchRoute(timeOff, '/time-off/overview')?.nav ?? {
    sections: [],
    actions: [],
    settings: [],
  };
  const employee = placesFor(nav, { hr: false, admin: false, finance: false });
  const hr = placesFor(nav, { hr: true, admin: false, finance: false });

  it('is a manifest the shell reads, every route its own screen', () => {
    expect(matchRoute(timeOff, '/time-off/overview')).toMatchObject({ component: 'Overview' });
    expect(matchRoute(timeOff, '/time-off/requests/r-1')).toMatchObject({
      component: 'RequestDetail',
      params: { id: 'r-1' },
    });
    expect(matchRoute(timeOff, '/time-off/requests')?.component).toBe('MyRequests');
    expect(matchRoute(timeOff, '/time-off/insights')?.component).toBe('Insights');
    expect(matchRoute(timeOff, '/time-off')).toBeUndefined();
  });

  it('sends a bare /time-off to the overview, and a bare section to its first tab for the viewer', () => {
    expect(firstUnder(employee.sections, '/time-off')).toBe('/time-off/overview');
    expect(firstUnder(employee.sections, '/time-off/attendance')).toBe(
      '/time-off/attendance/timesheet',
    );
    expect(firstUnder(hr.sections, '/time-off/attendance')).toBe('/time-off/attendance/now');
    expect(firstUnder(employee.sections, '/time-off/insights')).toBeUndefined();
  });

  it('frames a screen as Time off › section, with the section’s tabs', () => {
    const frame = headerFrame(hr, '/time-off/approvals/decided', '/time-off', {}, 'Time off');
    expect(frame).toMatchObject({
      section: 'Requests',
      // The section's line, the same on each of its tabs.
      description: 'Time off asked for, and where each request stands',
      siblingsLabel: 'Time off sections',
    });
    // HR who is not an employee has no requests of their own: what waits, and the team's.
    expect(frame.tabs?.map((t) => t.label)).toEqual(['To approve', 'Team']);
    // The team's History is the Team tab's other view.
    expect(frame.tabs?.find((t) => t.current)?.label).toBe('Team');
    // Everything but the one button is the page's Actions menu, the same on every page of
    // Time Off, each action under the heading of what it is about.
    expect(frame.actions.filter((a) => a.menu === true).map((a) => [a.group, a.label])).toEqual([
      ['Time off', 'Delegate approvals'],
      ['Time off', 'Adjust a balance'],
      ['Time off', 'Parental leave cases'],
      ['Attendance', 'Overtime and corrections'],
      ['Attendance', 'Close the pay period'],
    ]);
    // HR who is not an employee has nothing to request: no button, and no Requests of their own.
    expect(frame.actions.filter((a) => a.menu !== true)).toEqual([]);
    // The sections under two headings: time off itself, then hours and reports.
    expect(frame.siblings.map((g) => [g.label, g.items.map((i) => i.label)])).toEqual([
      ['Time off', ['Overview', 'Requests', 'Calendar']],
      ['Hours and reports', ['Attendance', 'Insights']],
    ]);
  });
});
