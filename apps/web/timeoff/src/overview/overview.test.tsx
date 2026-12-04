import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Overview as Framed } from '../index';
import { axeViolations } from '../test/axe';
import { adam } from './acme.fixture';
import { dayLog, Overview, overviewSuggestions, type OverviewData } from './overview';

/**
 * The overview (T1, MT1) in each state it can be handed, on Acme's demo data:
 * Adam at 12:33 on Thursday 1 October 2026, and the states around it. Every
 * state passes axe.
 */

const ready = (data: OverviewData) => ({ status: 'ready' as const, data });
/** The browser's clock at the fixture's minute, as a page loaded then would have it. */
const atSeedTime = (): void => {
  vi.useFakeTimers({ now: Date.parse(adam().now), toFake: ['Date'] });
};
const section = (name: string): HTMLElement => {
  const heading = screen.getByRole('heading', { name });
  const found = heading.closest('section') ?? heading.closest('[class*="flex-col"]');
  if (!(found instanceof HTMLElement)) throw new Error(`no part headed “${name}”`);
  return found;
};

afterEach(() => {
  vi.useRealTimers();
});

describe('the overview', () => {
  it('greets Adam with his day, the clock, his balances and the actions', async () => {
    atSeedTime();
    const { container } = render(<Overview load={ready(adam())} onPunch={vi.fn()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Good afternoon, Adam' })).toBeTruthy();
    expect(screen.getByText('Thursday 1 October · Platform')).toBeTruthy();
    // The header holds no button of the screen's own: every action is the frame's.
    expect(screen.queryByRole('link', { name: 'Plan parental leave' })).toBeNull();
    expect(screen.getByText('Clocked in')).toBeTruthy();
    expect(screen.getByRole('timer').textContent).toBe('3:41:00');
    expect(screen.getByText('Since 08:52 · 4h 19m left of your 8h day')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Start break' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clock out' })).toBeTruthy();
    const balances = within(screen.getByRole('region', { name: 'Your balances' }));
    expect(balances.getByText('11.5')).toBeTruthy();
    expect(
      balances.getByRole('img', { name: 'Vacation: 10.5 used, 3 booked, 25 a year' }),
    ).toBeTruthy();
    expect(balances.getByText('6h')).toBeTruthy();
    expect(balances.getByText('banked')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lists his requests and the holidays ahead, each in a widget of its own', () => {
    render(<Overview load={ready(adam())} />);
    const requests = within(section('Your requests'));
    expect(requests.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Vacation · 10–12 Nov3 daysApproved',
    ]);
    expect(requests.getByRole('link', { name: /^Vacation · 10–12 Nov/ })).toHaveProperty(
      'pathname',
      '/time-off/requests/0199a000-0000-7000-8000-000000000011',
    );
    expect(requests.getByRole('link', { name: 'All requests' }).getAttribute('href')).toBe(
      '/time-off/requests',
    );
    const holidays = within(section('Holidays'));
    expect(holidays.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Fiesta NacionalMon 12 Oct · public holidayIn 11 days',
      'La AlmudenaMon 9 Nov · public holidayIn 39 days',
      'Inmaculada ConcepciónTue 8 Dec · public holidayIn 68 days',
      'NavidadFri 25 Dec · public holidayIn 85 days',
    ]);
    expect(holidays.getByRole('link', { name: 'All holidays' }).getAttribute('href')).toBe(
      '/time-off/holidays/2026',
    );
  });

  it('offers what Kithena suggests in the window’s foot, one at a time, never as content', () => {
    sessionStorage.clear();
    render(<Overview load={ready(adam())} />);
    // No card of suggestions on the page.
    expect(screen.queryByRole('heading', { name: 'Kithena suggests' })).toBeNull();
    // The first: the bridge, with why and the press that asks for it.
    expect(screen.getByText('Take Mon 7 Dec: 1 day of leave for 4 days off')).toBeTruthy();
    expect(screen.getByText('4 days off, 5–8 Dec, with Inmaculada Concepción.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Request' })).toBeTruthy();
    // A template, so no AI tag.
    expect(screen.queryByText('AI')).toBeNull();
    expect(screen.getByText('Request', { selector: 'a' }).getAttribute('href')).toBe(
      '/time-off/request?type=vacation&from=2026-12-07&to=2026-12-07',
    );
    // Put away, the next is offered: from October, what is still unbooked.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByText('Take Mon 7 Dec: 1 day of leave for 4 days off')).toBeNull();
    expect(screen.getByText('11.5 days of Vacation are still unbooked')).toBeTruthy();
    expect(screen.getByText('Request', { selector: 'a' }).getAttribute('href')).toBe(
      '/time-off/request?type=vacation',
    );
    // And once that is put away too, nothing is offered, here or on the next visit.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    cleanup();
    render(<Overview load={ready(adam())} />);
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    sessionStorage.clear();
  });

  it('says who on the team is away', () => {
    render(<Overview load={ready(adam())} />);
    const team = within(section('Team today'));
    expect(team.getByText('Hana Kim')).toBeTruthy();
    expect(team.getByText('Back Mon 5 Oct')).toBeTruthy();
    expect(team.getByText('Away')).toBeTruthy();
  });

  it('shows the first five of a large team, and says how many there are', () => {
    const base = adam();
    const one = base.teamToday[0];
    if (one === undefined) throw new Error('the fixture has nobody away');
    render(
      <Overview
        load={ready({
          ...base,
          teamToday: Array.from({ length: 17 }, (_, n) => ({
            ...one,
            personId: `p${String(n)}`,
            displayName: `Person ${String(n)}`,
          })),
        })}
      />,
    );
    const team = within(section('Team today'));
    expect(team.getAllByRole('listitem')).toHaveLength(5);
    expect(team.getByText('Showing 5 of 17')).toBeTruthy();
    expect(team.getByRole('link', { name: 'See all 17' }).getAttribute('href')).toBe(
      '/time-off/calendar/month',
    );
  });

  it('suggests problems before gains, and only the days a balance covers', () => {
    const base = adam();
    const [vacation, ...others] = base.balances;
    const request = base.comingUp[0];
    const bridge = base.bridges[0];
    if (vacation === undefined || request === undefined || bridge === undefined)
      throw new Error('the fixture is missing a balance, a request or a bridge');
    const kinds = (data: OverviewData, today = '2026-10-01'): string[] =>
      overviewSuggestions(data, today).map((s) => s.id.split(':')[0] ?? '');
    // A request five days off that nobody decided, a balance below nothing: both before the gains.
    expect(
      kinds({
        ...base,
        balances: [vacation, ...others.map((b, n) => (n === 0 ? { ...b, left: '-1.500' } : b))],
        comingUp: [
          {
            ...request,
            status: 'pending',
            waitingOn: 'manager',
            span: { ...request.span, from: '2026-10-06', to: '2026-10-07' },
          },
        ],
      }),
    ).toEqual(['waiting', 'negative', 'bridge', 'unbooked']);
    // A bridge of three days is not suggested to somebody with two left.
    expect(
      kinds(
        {
          ...base,
          balances: [{ ...vacation, left: '2.000' }, ...others],
          bridges: [{ ...bridge, used: 3 }],
        },
        '2026-06-01',
      ),
    ).toEqual([]);
    // Before October the year's unbooked days are nobody's business yet.
    expect(kinds(base, '2026-06-01')).toEqual(['bridge']);
  });

  it('ticks the timer each second without drawing anything else again', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-01T10:33:00.000Z') });
    render(<Overview load={ready(adam())} />);
    act(() => {
      vi.advanceTimersByTime(65_000);
    });
    expect(screen.getByRole('timer').textContent).toBe('3:42:05');
  });

  it('logs a press before Time Off answers: the stretch it ends and the one it begins', () => {
    const morning = [{ kind: 'live', from: 532, to: 753 }];
    // Clocked in since 08:52, asked at 12:33, and it is now 12:40.
    expect(dayLog(morning, 'in', 753, 760)).toEqual([
      { kind: 'work', from: 532, to: 760, open: true },
    ]);
    // A break pressed at 12:35 closes the work there and runs since.
    expect(dayLog(morning, 'in', 753, 760, { kind: 'break_start', minute: 755 })).toEqual([
      { kind: 'work', from: 532, to: 755, open: false },
      { kind: 'break', from: 755, to: 760, open: true },
    ]);
    // Clocking out leaves nothing running; overtime is the same stretch of work.
    expect(
      dayLog(
        [
          { kind: 'worked', from: 480, to: 960 },
          { kind: 'overtime', from: 960, to: 1000 },
        ],
        'out',
        1000,
        1000,
      ),
    ).toEqual([{ kind: 'work', from: 480, to: 1000, open: false }]);
    // A break under a minute old is in no segment yet, and is still said.
    expect(dayLog([{ kind: 'worked', from: 532, to: 753 }], 'on_break', 753, 753).at(-1)).toEqual({
      kind: 'break',
      from: 753,
      to: 753,
      open: true,
    });
  });

  it('says in the window’s foot when the planned day is worked, at the minute it is', () => {
    sessionStorage.clear();
    vi.useFakeTimers({ now: Date.parse(adam().now) });
    const base = adam();
    const onPunch = vi.fn(() => Promise.resolve({ ok: true as const }));
    // Two minutes short of the 8 hours.
    render(
      <Overview
        load={ready({
          ...base,
          clock: base.clock && {
            ...base.clock,
            today: { ...base.clock.today, workedMinutes: 478 },
          },
        })}
        onPunch={onPunch}
      />,
    );
    expect(screen.queryByText('You have worked your 8h for today')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(121_000);
    });
    expect(screen.getByText('You have worked your 8h for today')).toBeTruthy();
    // Its button is the card's own clock-out.
    // The foot comes after the page: the last of the two.
    const outs = screen.getAllByRole('button', { name: 'Clock out' });
    expect(outs).toHaveLength(2);
    const offered = outs.at(-1);
    if (offered === undefined) throw new Error('no clock-out is offered');
    fireEvent.click(offered);
    expect(screen.getByText('Not clocked in')).toBeTruthy();
  });

  it('punches through the shell, and says so when Time Off refuses', async () => {
    const onPunch = vi.fn(() =>
      Promise.resolve({ ok: false as const, message: 'Already on a break' }),
    );
    render(<Overview load={ready(adam())} onPunch={onPunch} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start break' }));
    await waitFor(() => {
      expect(onPunch).toHaveBeenCalledWith('break_start', 'office', 'web', null);
    });
    expect(await screen.findByText('Already on a break')).toBeTruthy();
  });

  it('shows a press at once, before Time Off answers, and takes it back if the clock refuses', async () => {
    atSeedTime();
    const out = adam();
    let answer: (outcome: { ok: true } | { ok: false; message: string }) => void = () => undefined;
    const onPunch = vi.fn(
      () =>
        new Promise<{ ok: true } | { ok: false; message: string }>((resolve) => {
          answer = resolve;
        }),
    );
    render(
      <Overview
        load={ready({ ...out, clock: out.clock && { ...out.clock, state: 'out' } })}
        onPunch={onPunch}
      />,
    );
    expect(screen.getByText('Not clocked in')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Clock in' }));
    // Nothing has answered yet, and the clock already runs.
    expect(screen.getByText('Clocked in')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clock out' })).toBeTruthy();
    await waitFor(() => {
      expect(onPunch).toHaveBeenCalled();
    });
    await act(async () => {
      answer({ ok: false, message: 'Outside the office area' });
      await Promise.resolve();
    });
    expect(await screen.findByText('Outside the office area')).toBeTruthy();
    expect(screen.getByText('Not clocked in')).toBeTruthy();
  });

  it('on a break, offers to end it; clocked out, to clock in', async () => {
    atSeedTime();
    const onBreak = adam();
    const { container, rerender } = render(
      <Overview
        load={ready({
          ...onBreak,
          // In at 08:52, on a break since 12:00, and it is 12:33.
          clock: onBreak.clock && {
            ...onBreak.clock,
            state: 'on_break',
            today: {
              ...onBreak.clock.today,
              workedMinutes: 188,
              breakMinutes: 33,
              segments: [
                { kind: 'worked', from: 532, to: 720 },
                { kind: 'break', from: 720, to: 753 },
              ],
            },
          },
        })}
        onPunch={vi.fn()}
      />,
    );
    expect(screen.getByText('On a break')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'End break' })).toBeTruthy();
    // The clock counts the break; the work it interrupts is in the line under it and the log.
    expect(screen.getByRole('timer').textContent).toBe('0:33:00');
    expect(screen.getByRole('timer').getAttribute('aria-label')).toBe(
      '0 hours 33 minutes on this break',
    );
    expect(screen.getByText('3h 8m worked of 8h')).toBeTruthy();
    const log = within(screen.getByRole('list', { name: 'Today, stretch by stretch' }));
    expect(log.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Work3h 8m08:52 – 12:00',
      'Break33m12:00 – now',
    ]);
    expect(screen.getByText('Total worked · 33m of breaks').parentElement?.textContent).toBe(
      'Total worked · 33m of breaks3h 8m',
    );
    expect(await axeViolations(container)).toEqual([]);
    rerender(
      <Overview
        load={ready({ ...onBreak, clock: onBreak.clock && { ...onBreak.clock, state: 'out' } })}
        onPunch={vi.fn()}
      />,
    );
    expect(screen.getByText('Not clocked in')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Clock in' })).toBeTruthy();
  });

  it('gives an HR account that is not a member the page without a clock or balances', async () => {
    const { container } = render(
      <Overview
        load={ready({
          ...adam(),
          member: null,
          clock: null,
          balances: [],
          comingUp: [],
          bridges: [],
        })}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Time off' })).toBeTruthy();
    expect(screen.queryByRole('timer')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Your balances' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Dismiss' })).toBeNull();
    // Said plainly, not left as an empty page.
    expect(screen.getByText('Nothing here for you yet')).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('loads in its own shape, and fails with a way to try again', async () => {
    const { container, rerender } = render(<Overview load={{ status: 'loading' }} />);
    expect(screen.getByRole('status').textContent).toContain('Loading your time off');
    expect(screen.getByRole('heading', { level: 1, name: 'Time off' })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    const retry = vi.fn();
    rerender(
      <Overview load={{ status: 'error', message: 'Time Off did not answer in time', retry }} />,
    );
    expect(screen.getByText('Time Off did not answer in time')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('takes the host’s frame: the trail, Request time off, and the rest under Actions', () => {
    render(
      <Framed
        load={ready(adam())}
        frame={{
          section: 'Overview',
          actions: [
            { href: '/time-off/request', label: 'Request time off', icon: 'add' },
            {
              href: '/time-off/parental/plan',
              label: 'Plan parental leave',
              menu: true,
              group: 'Time off',
            },
          ],
        }}
      />,
    );
    expect(screen.getAllByRole('link', { name: 'Request time off' })[0]?.getAttribute('href')).toBe(
      '/time-off/request',
    );
    // Everything but the one button is in the menu, closed until asked for.
    expect(screen.getByRole('button', { name: 'Actions' })).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Plan parental leave' })).toBeNull();
  });
});
