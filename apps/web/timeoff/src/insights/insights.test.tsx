import { TooltipProvider } from '@reach/ui';
import { fireEvent, render as draw, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { axeViolations } from '../test/axe';
import { adaInsights, adaNudging } from './acme.fixture';
import { Insights } from './insights';

// The charts' tooltips need the provider `framed` gives every screen.
const render = (ui: ReactElement) => draw(<TooltipProvider>{ui}</TooltipProvider>);

/** Insights (T27) for Ada on Acme's 1 October: each tab, the people behind a point, and the cohort rule. */

const ready = (over: Parameters<typeof adaInsights>[0] = {}) => ({
  status: 'ready' as const,
  data: adaInsights(over),
});

describe('insights', () => {
  it('says the month in points, each with where it came from and its people', async () => {
    sessionStorage.clear();
    const { container } = render(<Insights load={ready()} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Insights' })).toBeTruthy();
    expect(
      screen.getByText(/Across the company · 6 people · as of Thursday 1 October/),
    ).toBeTruthy();
    // What changed is offered in the window's foot, a point at a time, each with the press
    // that acts on it: never a card on the page.
    expect(screen.queryByRole('heading', { name: /October in/ })).toBeNull();
    expect(screen.getByText(/people would lose days at the year end/)).toBeTruthy();
    expect(screen.getByText(/1240 days of vacation are still unbooked/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByText('4 people have gone without a day off')).toBeTruthy();
    expect(screen.getByText('Nudge the 4', { selector: 'a.sr-only' }).getAttribute('href')).toBe(
      '/time-off/insights?point=no_break&nudge=no_break',
    );
    // A point about a count leads to the page that puts it right.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByText('Missed clock-outs this month')).toBeTruthy();
    expect(
      screen.getByText('Open exceptions', { selector: 'a.sr-only' }).getAttribute('href'),
    ).toBe('/time-off/attendance/exceptions');
    sessionStorage.clear();
    expect(screen.getByRole('heading', { name: 'Days taken by month' })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('opens the people behind a point beside it, and offers to nudge them', () => {
    render(<Insights load={ready({ point: 'no_break' })} />);
    const behind = within(screen.getByRole('list', { name: 'The people behind it' }));
    expect(behind.getAllByRole('listitem').map((r) => r.textContent)).toEqual([
      expect.stringContaining('Omar Haddad'),
      expect.stringContaining('Ravi Patel'),
      expect.stringContaining('Leo Rossi'),
      expect.stringContaining('Yuki Sato'),
    ]);
    expect(behind.getByText('Last day off Thu 30 Apr')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Nudge the 4' }).getAttribute('href')).toBe(
      '/time-off/insights?point=no_break&nudge=no_break',
    );
  });

  it('shows sick leave only for a group the cohort minimum allows, and says what it left out', () => {
    const { unmount } = render(<Insights load={ready()} />);
    expect(screen.getAllByText('Sick').length).toBeGreaterThan(0);
    expect(screen.getByText(/3 smaller teams are left out of the per-team figures/)).toBeTruthy();
    // Every team once, with all it has to say: one table.
    const teams = within(screen.getByRole('table', { name: 'By team' }));
    expect(teams.getAllByRole('row')).toHaveLength(3);
    expect(teams.getAllByRole('columnheader').map((h) => h.textContent)).toEqual([
      'Team',
      'People',
      'Days taken',
      'Overtime',
      'Days left',
    ]);
    expect(screen.queryByRole('table', { name: 'Overtime by team' })).toBeNull();
    unmount();
    render(
      <Insights
        load={ready({
          scope: 'team',
          teams: [],
          months: adaInsights().months.map((m) => ({ ...m, sick: null })),
        })}
      />,
    );
    expect(screen.queryByText('Sick')).toBeNull();
    expect(screen.getAllByText('No team is large enough to describe on its own.')).not.toHaveLength(
      0,
    );
  });

  it('draws attendance and balances on the same page, above what changed', async () => {
    const { container } = render(<Insights load={ready()} />);
    expect(screen.getByRole('heading', { name: 'Missed clock-outs by month' })).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Overtime by month' })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
    const losing = within(screen.getByRole('list', { name: 'Who would lose days' }));
    expect(losing.getAllByRole('listitem').map((r) => r.textContent)).toEqual([
      expect.stringContaining('Omar Haddad'),
      expect.stringContaining('Adam Novak'),
      expect.stringContaining('Hana Kim'),
    ]);
  });

  it('lists a page of who would lose days, and asks for more in the address', () => {
    const [most] = adaInsights().losing;
    render(<Insights load={ready({ losing: most === undefined ? [] : [most] })} />);
    expect(screen.getByRole('link', { name: 'Show 2 more' }).getAttribute('href')).toBe(
      '/time-off/insights?shown=51',
    );
  });

  it('nudges the people without a break, each with only their own numbers (T28)', async () => {
    const onAsk = vi.fn();
    const onSend = vi.fn(() =>
      Promise.resolve({ ok: true as const, sent: 3, unreachable: 1, failed: 0 }),
    );
    render(
      <Insights
        load={{ status: 'ready', data: adaNudging() }}
        onAsk={onAsk}
        onSendNudges={onSend}
      />,
    );
    const dialog = within(screen.getByRole('dialog', { name: 'Nudge 4 people to take a break' }));
    expect(dialog.getByText('Preview for Leo Rossi')).toBeTruthy();
    expect(dialog.getByText('Leo, you haven’t had a day off since June')).toBeTruthy();
    expect(dialog.getByText('1 person without a work email won’t get one.')).toBeTruthy();
    fireEvent.click(dialog.getByRole('checkbox', { name: /Days they’ll lose/ }));
    expect(onAsk).toHaveBeenCalledWith({ losing: '1' });
    fireEvent.click(dialog.getByRole('button', { name: 'Send now' }));
    expect(onSend).toHaveBeenCalledWith({ balance: true, bridge: true, losing: false });
    expect(await dialog.findByText('Sent to 3 people')).toBeTruthy();
    expect(dialog.getByText('1 person has no work email Time Off knows.')).toBeTruthy();
    expect(await axeViolations(document.body)).toEqual([]);
  });

  it('loads in the page’s shape', async () => {
    const { container } = render(<Insights load={{ status: 'loading' }} />);
    expect(screen.getByRole('status').textContent).toBe('Loading the insights');
    expect(await axeViolations(container)).toEqual([]);
  });
});
