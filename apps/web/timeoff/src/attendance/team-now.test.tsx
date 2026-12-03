import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { axeViolations } from '../test/axe';
import { marcoBoard } from './acme.fixture';
import { TeamNow } from './team-now';

/**
 * Team, right now (T22, MT19) on Acme's demo data: Marco's reports on
 * Platform at 12:33 on Thursday 1 October.
 */

const ready = () => ({ status: 'ready' as const, data: marcoBoard() });

describe('team, right now', () => {
  it('counts who is in, on a break, not in yet and away, each count a filter of the list', async () => {
    const onShow = vi.fn();
    const { container } = render(<TeamNow load={ready()} onShow={onShow} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Attendance' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Everyone 6' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'In 4' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'On a break 1' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Not in yet 0' })).toBeTruthy();
    expect(screen.getByRole('radio', { name: 'Away 1' })).toBeTruthy();
    fireEvent.click(screen.getByRole('radio', { name: 'Away 1' }));
    expect(onShow).toHaveBeenCalledWith('away');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('lists only the people a count names', () => {
    render(<TeamNow load={ready()} show="away" onShow={vi.fn()} />);
    const team = within(screen.getByRole('list', { name: 'Your team' }));
    expect(team.getAllByRole('listitem')).toHaveLength(1);
    expect(team.getByText('Hana Kim')).toBeTruthy();
  });

  it('shows each person’s status, office or remote, and today’s bar, and no trail', () => {
    render(<TeamNow load={ready()} />);
    const team = within(screen.getByRole('list', { name: 'Your team' }));
    const rows = team.getAllByRole('listitem');
    const text = (name: string): string =>
      rows.find((r) => r.textContent.includes(name))?.textContent ?? '';
    expect(text('Omar Haddad')).toContain('Office');
    expect(text('Omar Haddad')).toContain('In · 4h 02m');
    expect(text('Yuki Sato')).toContain('Break · 12m');
    expect(text('Ravi Patel')).toContain('Remote');
    expect(text('Ravi Patel')).toContain('In · 2h 21m');
    expect(text('Hana Kim')).toContain('Back Mon 5 Oct');
    expect(text('Hana Kim')).toContain('Away');
    expect(team.getByRole('figure', { name: 'Leo Rossi today' })).toBeTruthy();
    expect(team.queryByRole('figure', { name: 'Hana Kim today' })).toBeNull();
    expect(screen.getByText(/No location trail and no screen tracking/)).toBeTruthy();
  });

  it('lists what needs Marco: a late correction and overtime to decide', () => {
    render(<TeamNow load={ready()} />);
    const needs = within(
      screen.getByRole('heading', { name: 'Needs you' }).closest('section') as HTMLElement,
    );
    expect(needs.getByText('Adam Novak · Wednesday clock-out')).toBeTruthy();
    expect(needs.getByText('Omar Haddad · 1h 30m overtime')).toBeTruthy();
    expect(
      needs.getByRole('link', { name: 'Review Omar Haddad’s overtime' }).getAttribute('href'),
    ).toBe('/time-off/attendance/requests');
  });

  it('offers what needs doing, then today in a sentence, in the window’s foot', () => {
    sessionStorage.clear();
    render(<TeamNow load={ready()} />);
    // Never a card on the page.
    expect(screen.queryByRole('heading', { name: 'Today, in a sentence' })).toBeNull();
    // What waits for a decision first, with the press that opens it.
    expect(screen.getByText(/wait for you|waits for you/)).toBeTruthy();
    expect(screen.getByText('Review', { selector: 'a.sr-only' }).getAttribute('href')).toBe(
      '/time-off/attendance/requests',
    );
    // Put away, the sentence is said, with nothing to press but its cross.
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.getByText('Today, in a sentence')).toBeTruthy();
    expect(screen.getByText(/Ravi started at 10:12, inside the team’s hours/)).toBeTruthy();
    // A template, so no AI tag; a model's sentence carries one.
    expect(screen.queryByText('AI')).toBeNull();
    cleanup();
    sessionStorage.clear();
    render(
      <TeamNow
        load={{
          status: 'ready',
          data: {
            ...marcoBoard(),
            needsYou: [],
            sentence: { text: 'All in, as usual.', ai: true },
          },
        }}
      />,
    );
    expect(screen.getByText('All in, as usual.')).toBeTruthy();
    expect(screen.getByText('AI')).toBeTruthy();
    sessionStorage.clear();
  });

  it('draws its loading state in the page’s shape', async () => {
    const { container } = render(<TeamNow load={{ status: 'loading' }} />);
    expect(screen.getByRole('status').textContent).toBe('Loading your team right now');
    expect(await axeViolations(container)).toEqual([]);
  });
});
