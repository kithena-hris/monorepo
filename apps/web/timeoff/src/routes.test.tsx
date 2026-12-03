import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import manifest from '../public/routes.json';
import * as screens from './index';
import { axeViolations } from './test/axe';

const routes = new Set(manifest.routes.map((r) => r.path));
const places = [...manifest.sections, ...manifest.actions, ...manifest.settings];

describe('routes.json', () => {
  it('points every route at a screen index.ts exports', () => {
    const exported = new Set(Object.keys(screens));
    const missing = manifest.routes.filter((r) => !exported.has(r.component));
    expect(missing).toEqual([]);
  });

  it('lists every place, tab and owned path as a route of its own', () => {
    const paths = places.flatMap((p) => [
      p.path,
      ...('owns' in p ? p.owns : []),
      ...('tabs' in p ? p.tabs.flatMap((t) => t.path) : []),
    ]);
    // An action may open one step of a route that takes it (`/time-off/parental/plan`).
    const answered = (path: string): boolean =>
      routes.has(path) ||
      [...routes].some((r) => new RegExp(`^${r.replaceAll(/:[^/]+/gu, '[^/]+')}$`, 'u').test(path));
    expect(paths.filter((p) => !answered(p))).toEqual([]);
  });

  it('offers the same actions on every page of every section', () => {
    // A tab's other view at an address of its own (the team's History) is a page of it too.
    const views = (place: object): string[] =>
      ('owns' in place ? (place.owns as readonly string[]) : []).filter(
        (path) => !path.includes('/:'),
      );
    const pages = manifest.sections.flatMap((s) =>
      'tabs' in s ? s.tabs.flatMap((t) => [t.path, ...views(t)]) : [s.path],
    );
    for (const a of manifest.actions) expect([...a.on].toSorted()).toEqual(pages.toSorted());
  });

  it('puts every action but the one button under a heading in the menu', () => {
    const [button, ...menu] = manifest.actions;
    expect(button?.path).toBe('/time-off/request');
    for (const a of menu) expect('menu' in a && a.menu && 'group' in a && a.group).toBeTruthy();
  });

  it('fills the shell’s places with exports too', () => {
    const exported = new Set(Object.keys(screens));
    expect(Object.values(manifest.slots).filter((c) => !exported.has(c))).toEqual([]);
  });

  it('keeps every section to three tabs at most', () => {
    for (const s of manifest.sections) {
      if ('tabs' in s) expect(s.tabs.length).toBeLessThanOrEqual(3);
    }
  });

  it('starts each umbrella section at its first tab', () => {
    for (const s of manifest.sections) {
      if ('tabs' in s) expect(s.path).toBe(s.tabs[0]?.path);
    }
  });
});

describe('the frame', () => {
  const frame = {
    section: 'Attendance',
    description: 'Clocked hours, breaks and overtime',
    tabs: [
      { href: '/time-off/attendance/now', label: 'Today', current: false },
      { href: '/time-off/attendance/timesheet', label: 'My week', current: true },
    ],
    actions: [
      { href: '/time-off/request', label: 'Request time off', icon: 'add' },
      {
        href: '/time-off/approvals/delegation',
        label: 'Delegate approvals',
        menu: true,
        group: 'Time off',
      },
      {
        href: '/time-off/attendance/kiosk-code',
        label: 'Kiosk code',
        menu: true,
        group: 'Attendance',
      },
    ],
  };

  it('gives every tab the section’s title and line, and puts what is not the page’s one thing under Actions', async () => {
    const { container } = render(<screens.Timesheet load={{ status: 'loading' }} frame={frame} />);
    const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(trail.getByRole('link', { name: 'Time off' }).getAttribute('href')).toBe('/time-off');
    expect(screen.getByRole('heading', { level: 1, name: 'Attendance' })).toBeTruthy();
    expect(screen.getByText('Clocked hours, breaks and overtime')).toBeTruthy();
    const tabs = within(screen.getByRole('navigation', { name: 'Attendance tabs' }));
    expect(tabs.getByRole('link', { name: 'Today' }).getAttribute('href')).toBe(
      '/time-off/attendance/now',
    );
    // The tabs are the row under the header and nowhere else: no crumb repeats them.
    expect(trail.queryByText('My week')).toBeNull();
    expect(screen.getAllByRole('link', { name: 'Request time off' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Actions' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Kiosk code' })).toBeNull();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('draws no row of tabs for a section with one tab', () => {
    render(
      <screens.Timesheet
        load={{ status: 'loading' }}
        frame={{
          ...frame,
          tabs: [{ href: '/time-off/attendance/timesheet', label: 'My week', current: true }],
        }}
      />,
    );
    expect(screen.queryByRole('navigation', { name: 'Attendance tabs' })).toBeNull();
  });
});
