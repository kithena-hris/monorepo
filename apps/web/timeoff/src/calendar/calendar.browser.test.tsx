import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { page } from 'vitest/browser';

import { year } from '../approvals/acme.fixture';
import { TeamCalendar } from '../index';

/**
 * The year at a desk, in the real stylesheet: all twelve months fit the page,
 * so it opens on January and nothing is scrolled out of sight. (Month names
 * once widened their columns, the grid outgrew its box, and the year opened
 * scrolled to today with January and February gone.)
 */
it('shows the whole year at a desk, from January', async () => {
  // A phone scrolls the year by design: this is the desk's promise.
  if (window.innerWidth < 1000) return;
  await page.viewport(1280, 800);
  render(
    <TeamCalendar
      load={{ status: 'ready', data: year() }}
      path="/time-off/calendar/year"
      query={{}}
    />,
  );
  const months = screen.getByText('Jan').parentElement;
  if (months === null) throw new Error('the year has no months');
  const scroller = months.parentElement;
  if (scroller === null) throw new Error('the year has no scroller');
  expect(scroller.scrollWidth).toBeLessThanOrEqual(scroller.clientWidth);
  expect(scroller.scrollLeft).toBe(0);
  const box = scroller.getBoundingClientRect();
  expect(screen.getByText('Jan').getBoundingClientRect().left).toBeGreaterThanOrEqual(box.left);
});
