// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentPropsWithoutRef } from 'react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

let pathname = '/time-off/overview';
const router = vi.hoisted(() => ({
  push: vi.fn(),
  refresh: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => pathname,
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('next/link', () => ({
  default: (props: ComponentPropsWithoutRef<'a'>) => <a data-next-link="" {...props} />,
}));
vi.mock('../app/(app)/people/actions', () => ({ searchPeople: vi.fn(() => Promise.resolve([])) }));
vi.mock('../app/(app)/inbox/actions', () => ({
  markAllRead: vi.fn(),
  markRead: vi.fn(),
  askInbox: vi.fn(),
  nudgeItem: vi.fn(),
}));
vi.mock('../app/(app)/settings/shortcuts/actions', () => ({
  saveShortcuts: vi.fn(() => Promise.resolve({ ok: true })),
}));
vi.mock('../app/(app)/settings/language/actions', () => ({
  saveLanguage: vi.fn(() => Promise.resolve({ ok: true })),
}));
vi.mock('../app/assistant/actions', () => ({ askAssistant: vi.fn() }));
const punch = vi.fn((..._args: unknown[]) => Promise.resolve({ ok: true }));
vi.mock('../app/(app)/time-off/actions', () => ({ punch, correctPunch: vi.fn() }));
/*
 * The remote's code is the remote's to test (`apps/web/timeoff/src/clock/`);
 * here a stand-in shows what the shell hands a place in its chrome, and
 * presses the pill as the clock would.
 */
vi.mock('./remote-screen', () => ({
  warmRemotes: vi.fn(),
  RemoteScreen: (props: {
    name: string;
    slot?: string;
    route: { component: string };
    props: { load: { status: string }; onPunch: (...a: unknown[]) => unknown };
  }) => (
    <button
      type="button"
      data-slot={props.slot}
      onClick={() => void props.props.onPunch('in', 'office', 'web')}
    >
      {`${props.name} ${props.route.component} ${props.props.load.status}`}
    </button>
  ),
}));

const { AppShell } = await import('./app-shell');
const { placesFor } = await import('../lib/remotes');
const { matchRoute } = await import('../lib/remote-manifest');
const { EMPTY_SHELL, timeOffCounts, timeOffRoles } = await import('../lib/shell-data');
const timeOff = (await import('../../timeoff/public/routes.json')).default;

beforeAll(() => {
  Element.prototype.scrollIntoView = vi.fn();
  window.matchMedia = (query: string): MediaQueryList =>
    ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
});

afterEach(() => {
  cleanup();
  pathname = '/time-off/overview';
});

const nav = matchRoute(timeOff, '/time-off/overview')?.nav ?? {
  sections: [],
  actions: [],
  settings: [],
};

type Viewer = Parameters<typeof timeOffRoles>[1];

/**
 * The shell as Time Off's manifest draws it for somebody with these roles,
 * and what Time Off says of them (`timeOffViewer`), as `shell.ts` cuts it.
 */
function renderShell(
  roles: { hr: boolean; admin: boolean; finance: boolean },
  viewer: Viewer = null,
) {
  const places = placesFor(nav, timeOffRoles(roles, viewer));
  const counts = timeOffCounts(viewer, places.sections);
  const shell = {
    ...EMPTY_SHELL,
    roles,
    remotes: {
      timeoff: {
        ...places,
        routes: timeOff.routes.map((r) => r.path),
        counts: counts.sections,
        tabCounts: counts.tabs,
      },
    },
  };
  return render(
    <AppShell
      person={{ name: 'Adam Novak', email: 'adam@acme.example' }}
      companyName="Acme"
      entitlements={['module.people', 'module.timeoff']}
      shell={shell}
    >
      <p>Page</p>
    </AppShell>,
  );
}

/** An area's sections fly out of its icon in the rail: as focus reaches it, here. */
function openArea(name: string): void {
  fireEvent.focus(
    within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('link', { name }),
  );
}

const sections = () => {
  openArea('Time off');
  return within(screen.getByRole('navigation', { name: 'Time off sections' }))
    .getAllByRole('link')
    .map((a) => a.textContent);
};

describe('Time off in the shell', () => {
  it('lists an employee’s sections under Time off, without Insights, the current one marked', () => {
    renderShell({ hr: false, admin: false, finance: false });
    expect(sections()).toEqual(['Overview', 'Requests', 'Calendar', 'Attendance']);
    const list = within(screen.getByRole('navigation', { name: 'Time off sections' }));
    expect(list.getByRole('link', { name: 'Overview' }).getAttribute('aria-current')).toBe('page');
    // An employee's Attendance opens on their own week: Today is the team's.
    expect(list.getByRole('link', { name: 'Attendance' }).getAttribute('href')).toBe(
      '/time-off/attendance/timesheet',
    );
  });

  // TOF-058a: approving is Time Off's fact about the org graph, not a role.
  it('opens the queue to Marco, who approves and holds no admin role, with what waits for him', () => {
    pathname = '/time-off/approvals/waiting';
    renderShell(
      { hr: false, admin: false, finance: false },
      {
        approves: true,
        hrAdmin: false,
        member: true,
        counts: { requestsWaiting: 2, attendanceExceptions: 1 },
      },
    );
    // Each count is read out after its section: "Requests 2 waiting".
    expect(sections()).toEqual([
      'Overview',
      'Requests2 waiting',
      'Calendar',
      'Attendance1 waiting',
      'Insights',
    ]);
    // One section for his own requests and the ones he decides, opening on what waits for him.
    const list = within(screen.getByRole('navigation', { name: 'Time off sections' }));
    expect(list.getByRole('link', { name: /^Requests/ }).getAttribute('href')).toBe(
      '/time-off/approvals/waiting',
    );
  });

  it('keeps Adam, who approves nobody, on his own requests, with no queue and no counts', () => {
    pathname = '/time-off/requests';
    renderShell(
      { hr: false, admin: false, finance: false },
      {
        approves: false,
        hrAdmin: false,
        member: true,
        counts: { requestsWaiting: 0, attendanceExceptions: 0 },
      },
    );
    expect(sections()).toEqual(['Overview', 'Requests', 'Calendar', 'Attendance']);
    expect(screen.queryByText(/waiting/)).toBeNull();
  });

  it('gives HR Insights, and their Requests open on what waits for them', () => {
    pathname = '/time-off/approvals/decided';
    renderShell({ hr: true, admin: false, finance: false });
    expect(sections()).toEqual(['Overview', 'Requests', 'Calendar', 'Attendance', 'Insights']);
    // Two groups: time off itself under the flyout's own title, hours and reports under theirs.
    const flyout = within(screen.getByRole('navigation', { name: 'Time off sections' }));
    expect(
      within(flyout.getByRole('list', { name: 'Hours and reports' }))
        .getAllByRole('link')
        .map((a) => a.textContent),
    ).toEqual(['Attendance', 'Insights']);
    expect(flyout.queryByRole('list', { name: 'Time off' })).toBeNull();
    const requests = within(
      screen.getByRole('navigation', { name: 'Time off sections' }),
    ).getByRole('link', { name: 'Requests' });
    expect(requests.getAttribute('href')).toBe('/time-off/approvals/waiting');
    expect(requests.getAttribute('aria-current')).toBe('page');
  });

  // `/time-off` only redirects there: a press on it was two round trips, the
  // second only once the first came back (379 ms against 50 ms a tab).
  it('links the sidebar’s Time off to its first section, not the address that redirects to it', () => {
    pathname = '/people/directory/list';
    renderShell({ hr: false, admin: false, finance: false });
    const areas = within(screen.getByRole('navigation', { name: 'Areas' }));
    expect(areas.getByRole('link', { name: 'Time off' }).getAttribute('href')).toBe(
      '/time-off/overview',
    );
  });

  it('puts Time off between Home and People in the phone’s tab bar', () => {
    renderShell({ hr: false, admin: false, finance: false });
    const tabs = within(screen.getByRole('navigation', { name: 'Main, compact' }));
    expect(tabs.getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Home',
      'Time off',
      'People',
      'Inbox',
      'Me',
    ]);
    expect(tabs.getByRole('link', { name: 'Time off' }).getAttribute('href')).toBe(
      '/time-off/overview',
    );
  });
});

describe('the clock, at the foot of Time off’s sections (TOF-059)', () => {
  const slot = {
    area: 'timeoff' as const,
    slot: 'topBar' as const,
    route: { entry: '/_timeoff/remoteEntry.js', component: 'TopBarClock' },
    load: { status: 'ready' as const, data: {} },
  };

  it('is drawn on a People page for a company with Time Off, and punches through the shell', () => {
    pathname = '/people/directory';
    render(
      <AppShell
        person={{ name: 'Adam Novak', email: 'adam@acme.example' }}
        companyName="Acme"
        entitlements={['module.people', 'module.timeoff']}
        shell={EMPTY_SHELL}
        slots={[slot]}
      >
        <p>Directory</p>
      </AppShell>,
    );
    openArea('Time off');
    const pill = screen.getByRole('button', { name: 'timeoff TopBarClock ready' });
    expect(pill.getAttribute('data-slot')).toBe('topBar');
    pill.click();
    expect(punch).toHaveBeenCalledWith('in', 'office', 'web');
  });

  it('draws nothing there for a company without it', () => {
    render(
      <AppShell
        person={{ name: 'Adam Novak', email: 'adam@acme.example' }}
        companyName="Acme"
        entitlements={['module.people']}
        shell={EMPTY_SHELL}
      >
        <p>Directory</p>
      </AppShell>,
    );
    expect(screen.queryByRole('button', { name: /TopBarClock/ })).toBeNull();
  });
});

describe('the sidebar: a rail of areas, each one’s sections flying out of it', () => {
  it('keeps every area in the rail, and shows an area’s sections only when asked', () => {
    renderShell({ hr: false, admin: false, finance: false });
    const areas = within(screen.getByRole('navigation', { name: 'Areas' }));
    expect(areas.getAllByRole('link').map((a) => a.textContent)).toEqual([
      'Home',
      'Inbox',
      'Time off',
      'People',
    ]);
    // Not there all the time: the page keeps its width.
    expect(screen.queryByRole('navigation', { name: 'Time off sections' })).toBeNull();
    openArea('Time off');
    expect(screen.getByRole('navigation', { name: 'Time off sections' })).toBeTruthy();
    // Search and Settings stay in the rail, whichever area is open.
    expect(screen.getByRole('button', { name: 'Search' })).toBeTruthy();
    expect(
      within(screen.getByRole('navigation', { name: 'Account' })).getByRole('link', {
        name: 'Settings',
      }),
    ).toBeTruthy();
  });

  it('says the page is on its way at a press, then loads it the ordinary way if it never comes', () => {
    vi.useFakeTimers();
    const assign = vi.fn();
    const real = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { assign, origin: 'http://localhost', href: real.href, pathname: real.pathname },
    });
    try {
      renderShell({ hr: false, admin: false, finance: false });
      const home = within(screen.getByRole('navigation', { name: 'Areas' })).getByRole('link', {
        name: 'Home',
      });
      fireEvent.click(home);
      expect(home.getAttribute('aria-busy')).toBe('true');
      act(() => {
        vi.advanceTimersByTime(8000);
      });
      expect(assign).toHaveBeenCalledWith('/');
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: real });
      vi.useRealTimers();
    }
  });

  it('fetches the pages it leads to as the pointer moves in it, one at a time, once', () => {
    vi.useFakeTimers();
    router.prefetch.mockClear();
    renderShell({ hr: false, admin: false, finance: false });
    const rail = screen.getByRole('navigation', { name: 'Areas' });
    fireEvent.pointerMove(rail);
    // The first now, the rest as the browser idles.
    expect(router.prefetch.mock.calls).toHaveLength(1);
    // And what an area's sections lead to, once they are out.
    openArea('Time off');
    const panel = screen.getByRole('navigation', { name: 'Time off sections' });
    fireEvent.pointerMove(panel);
    act(() => {
      vi.advanceTimersByTime(5000);
    });
    vi.useRealTimers();
    const fetched = router.prefetch.mock.calls.map(([href]) => href as string);
    expect(fetched).toEqual(
      expect.arrayContaining(['/time-off/overview', '/time-off/calendar/month', '/inbox']),
    );
    const count = fetched.length;
    fireEvent.pointerMove(panel);
    expect(router.prefetch.mock.calls).toHaveLength(count);
  });
});
