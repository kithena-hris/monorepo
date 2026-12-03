import { render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';

import { october } from '../approvals/acme.fixture';
import { TeamCalendar } from '../index';

/**
 * The timeline at a desk, in the real stylesheet and a real layout: a board
 * that scrolls through the months without asking for a page, reads ahead of
 * the scroll, says what a bar is the moment it is hovered, and starts a
 * request from a press on the caller's own future days.
 */

const DAY = 36;

function drawn() {
  const data = { ...october('timeline'), clash: null };
  const people = data.calendar?.people ?? [];
  const adam = people.find((p) => p.displayName === 'Adam Novak');
  if (adam === undefined) throw new Error('the fixture has no Adam');
  const onLoadRange = vi.fn((asked: { scope: string; people: boolean }) =>
    Promise.resolve({
      entries: [],
      holidays: [],
      coverage: [],
      ...(asked.people ? { people: asked.scope === 'me' ? [adam] : people } : {}),
    }),
  );
  const onNavigate = vi.fn();
  const onFilter = vi.fn();
  render(
    <TeamCalendar
      load={{ status: 'ready', data }}
      path="/time-off/calendar/timeline"
      query={{}}
      onLoadRange={onLoadRange}
      onNavigate={onNavigate}
      onFilter={onFilter}
    />,
  );
  return { onLoadRange, onNavigate, onFilter };
}

const board = async (): Promise<HTMLElement> =>
  screen.findByRole('region', { name: 'Time off by person and day' });

/** The middle of a day's column, `days` after today's, and of a person's row. */
function at(box: HTMLElement, name: string, days: number): { clientX: number; clientY: number } {
  const today = box.querySelector('.bg-accent-solid');
  const row = [...box.querySelectorAll('li')].find((li) => li.textContent.includes(name));
  if (today === null || row === undefined) throw new Error(`no today, or no row for ${name}`);
  const t = today.getBoundingClientRect();
  const r = row.getBoundingClientRect();
  return { clientX: t.left + t.width / 2 + days * DAY, clientY: r.top + r.height / 2 };
}
const pointer = (box: HTMLElement, type: string, where: { clientX: number; clientY: number }) => {
  const target = document.elementFromPoint(where.clientX, where.clientY) ?? box;
  target.dispatchEvent(
    new PointerEvent(type, {
      bubbles: true,
      button: 0,
      pointerId: 1,
      pointerType: 'mouse',
      ...where,
    }),
  );
};

it('scrolls through the months without a page, reading ahead of the scroll', async () => {
  if (window.innerWidth < 1000) return;
  await page.viewport(1280, 800);
  const { onLoadRange, onNavigate } = drawn();
  const box = await board();
  expect(await screen.findByRole('heading', { name: 'October 2026' })).toBeTruthy();
  // It opens on today's days, not at the start of its twenty years.
  await waitFor(() => {
    expect(box.scrollLeft).toBeGreaterThan(100_000);
  });
  // The month the page came with is never asked for again; the months either side are.
  await waitFor(() => {
    const months = onLoadRange.mock.calls.map(([asked]) =>
      (asked as unknown as { from: string }).from.slice(0, 7),
    );
    expect(months).toContain('2026-09');
    expect(months).toContain('2026-11');
  });
  const team = onLoadRange.mock.calls
    .map(([asked]) => asked as unknown as { scope: string; from: string })
    .filter((asked) => asked.scope === 'team');
  expect(team.some((asked) => asked.from === '2026-10-01')).toBe(false);
  // Two months on: the title follows, more is read, and no page is asked for.
  box.scrollLeft += 61 * DAY;
  await waitFor(() => {
    expect(screen.getByRole('heading', { name: 'December 2026' })).toBeTruthy();
  });
  await waitFor(() => {
    expect(
      onLoadRange.mock.calls.some(
        ([asked]) => (asked as unknown as { from: string }).from === '2027-01-01',
      ),
    ).toBe(true);
  });
  expect(onNavigate).not.toHaveBeenCalled();
  // Only what is on screen is drawn: weeks of days, not twenty years of them.
  expect(box.querySelectorAll('[class*="size-5"], .text-xs.leading-none').length).toBeLessThan(120);
});

it('says what a bar is at once, and starts a request from the caller’s own future days', async () => {
  if (window.innerWidth < 1000) return;
  await page.viewport(1280, 800);
  const { onLoadRange, onNavigate } = drawn();
  const box = await board();
  // Hovered, a bar says its type and its days with no wait.
  const bar = [...box.querySelectorAll<HTMLElement>('[data-tip]')].find((b) =>
    b.dataset['tip']?.startsWith('Vacation'),
  );
  if (bar === undefined) throw new Error('no vacation on the board');
  const rect = bar.getBoundingClientRect();
  pointer(box, 'pointermove', { clientX: rect.left + 4, clientY: rect.top + 4 });
  await waitFor(() => {
    expect(screen.getAllByText(bar.dataset['tip'] ?? '').length).toBeGreaterThan(1);
  });
  // Whose row is the caller's is learnt from the caller's own scope, read ahead.
  await waitFor(
    () => {
      expect(
        onLoadRange.mock.calls.some(
          ([asked]) => (asked as unknown as { scope: string }).scope === 'me',
        ),
      ).toBe(true);
    },
    { timeout: 5000 },
  );
  await waitFor(() => {
    // Adam is first once the board knows him.
    expect(box.querySelector('li')?.textContent).toContain('Adam Novak');
  });
  // Today and before: nothing starts.
  pointer(box, 'pointerdown', at(box, 'Adam Novak', 0));
  pointer(box, 'pointerup', at(box, 'Adam Novak', 0));
  expect(onNavigate).not.toHaveBeenCalled();
  // Somebody else's row: nothing starts.
  pointer(box, 'pointerdown', at(box, 'Marco Ruiz', 4));
  pointer(box, 'pointerup', at(box, 'Marco Ruiz', 4));
  expect(onNavigate).not.toHaveBeenCalled();
  // His own free days after today, dragged across: a request for them.
  pointer(box, 'pointerdown', at(box, 'Adam Novak', 4));
  pointer(box, 'pointermove', at(box, 'Adam Novak', 6));
  pointer(box, 'pointerup', at(box, 'Adam Novak', 6));
  await waitFor(() => {
    expect(onNavigate).toHaveBeenCalledWith('/time-off/request?from=2026-10-05&to=2026-10-07');
  });
});

it('switches whose time off at once, telling the address and asking for no page', async () => {
  if (window.innerWidth < 1000) return;
  await page.viewport(1280, 800);
  const { onFilter, onNavigate } = drawn();
  await board();
  const company = screen.getByRole('radio', { name: 'Company' });
  company.click();
  await waitFor(() => {
    expect(company.getAttribute('aria-checked')).toBe('true');
  });
  expect(onFilter).toHaveBeenCalledWith({ scope: 'company', team: null, request: null });
  expect(onNavigate).not.toHaveBeenCalled();
});
