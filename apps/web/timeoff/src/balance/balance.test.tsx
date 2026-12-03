import { fireEvent, render, screen, within } from '@testing-library/react';
import { TooltipProvider } from '@reach/ui';
import { describe, expect, it, vi } from 'vitest';

import { Holidays } from '../holidays/holidays';
import { axeViolations } from '../test/axe';
import { madrid, vacation } from './acme.fixture';
import { Balance } from './balance';

/**
 * Where the days went (MT20) and the holidays where you work (MT21), on
 * Acme's demo data: Adam in Madrid on 1 October 2026. Every state passes axe.
 */

describe('where the days went', () => {
  it('draws the balance beside every line it folds from, newest first, the corrected one left out', async () => {
    const { container } = render(<Balance load={{ status: 'ready', data: vacation() }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Vacation' })).toBeTruthy();
    expect(
      screen.getByRole('img', { name: 'Vacation: 10.5 used, 3 booked, 25 a year' }),
    ).toBeTruthy();
    const lines = within(screen.getByRole('region', { name: 'Every change' })).getAllByRole(
      'listitem',
    );
    expect(lines.map((li) => li.textContent)).toEqual([
      'Earned in OctoberThu 1 Oct+2.083',
      'BookedMon 21 Sept−3',
      'TakenFri 7 Aug−5',
      'Corrected by HRFri 10 Jul · recorded Tue 14 Jul · A half day, not a whole one−0.5',
      'TakenFri 20 Feb−5',
      'Carried over from 2025Thu 1 Jan+3',
    ]);
    expect(screen.getByRole('link', { name: /^Booked/ })).toHaveAttribute(
      'href',
      '/time-off/requests/0199a000-0000-7000-8000-000000000011',
    );
    expect(await axeViolations(container)).toEqual([]);
  });

  it('loads in its shape, and fails with a way to try again', async () => {
    const { container, rerender } = render(<Balance load={{ status: 'loading' }} />);
    expect(screen.getByRole('status').textContent).toContain('Loading this balance');
    expect(await axeViolations(container)).toEqual([]);
    const retry = vi.fn();
    rerender(<Balance load={{ status: 'error', message: 'No such leave type', retry }} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalled();
  });
});

describe('holidays where you work', () => {
  it('leads with the next holiday, then the year by month: a picture, when and why for each', async () => {
    const { container } = render(<Holidays load={{ status: 'ready', data: madrid() }} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Holidays in 2026' })).toBeTruthy();
    expect(screen.getByText('Madrid · national, regional and city holidays')).toBeTruthy();
    // The next one leads, with why it is a day off.
    const next = screen.getByRole('heading', { level: 2, name: 'Fiesta Nacional' });
    expect(next.parentElement?.textContent).toBe(
      'Next holiday · In 11 daysFiesta NacionalMonday 12 OctoberSpain’s national day, on the date Columbus first reached the Americas in 1492.',
    );
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Fiesta Nacional',
      'May',
      'October',
      'November',
      'December',
    ]);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      '🛠️Fiesta del TrabajoFri 1 May · PassedHonours workers and the labour movement.National',
      '⛵Fiesta NacionalMon 12 Oct · In 11 daysSpain’s national day, on the date Columbus first reached the Americas in 1492.National',
      '🕯️Todos los SantosMon 2 Nov · In 32 days · moved from Sun 1 NovA day to remember the saints and, by custom, to visit the graves of family.Regional',
      '⛪La AlmudenaMon 9 Nov · In 39 daysThe feast of the Virgin of Almudena, patron of the city of Madrid.City',
      '✨Inmaculada ConcepciónTue 8 Dec · In 68 daysA Catholic feast honouring Mary, who is the patron saint of Spain.Take Mon 7 Dec → 4 days offNational',
      '🎄NavidadFri 25 Dec · In 85 daysChristmas Day, celebrating the birth of Jesus, and for many a day with family.National',
    ]);
    // The day that turns one into four asks for itself.
    expect(
      screen.getByRole('link', { name: 'Take Mon 7 Dec → 4 days off' }).getAttribute('href'),
    ).toBe('/time-off/request?from=2026-12-07&to=2026-12-07');
    expect(await axeViolations(container)).toEqual([]);
  });

  it('names the location as people do, never by its key, and a holiday it does not know plainly', () => {
    render(
      <Holidays
        load={{
          status: 'ready',
          data: {
            ...madrid(),
            // An identifier nobody could read, as People's locations are keyed.
            locationKey: '0199a000-0000-7000-8000-0000000000a1',
            locationName: 'Madrid office',
            holidays: [
              { date: '2026-11-20', name: 'Founders’ Day', layer: 'company', movedFrom: null },
            ],
            bridges: [],
          },
        }}
      />,
    );
    expect(screen.getByText('Madrid office')).toBeTruthy();
    expect(screen.queryByText(/0199a000/)).toBeNull();
    expect(screen.getByRole('listitem').textContent).toBe(
      '🗓️Founders’ DayFri 20 Nov · In 50 daysA public holiday where you work.',
    );
  });

  it('moves between the years that came with the page at once, and says last year is over', () => {
    const onNavigate = vi.fn();
    const onYear = vi.fn();
    const base = madrid();
    const data = {
      ...base,
      years: [
        {
          ...base,
          year: 2025,
          holidays: [{ date: '2025-12-25', name: 'Navidad', layer: 'national', movedFrom: null }],
          bridges: [],
        },
        base,
        { ...base, year: 2027, holidays: [], bridges: [] },
      ],
    };
    const { rerender } = render(
      <Holidays load={{ status: 'ready', data }} onNavigate={onNavigate} onYear={onYear} />,
    );
    fireEvent.click(screen.getByRole('radio', { name: '2025 · past' }));
    // Nothing is asked for: the address is told, and the year is here.
    expect(onYear).toHaveBeenCalledWith(2025);
    expect(onNavigate).not.toHaveBeenCalled();
    expect(screen.getByRole('heading', { level: 1, name: 'Holidays in 2025' })).toBeTruthy();
    expect(screen.getByText('2025 is over')).toBeTruthy();
    expect(screen.queryByText(/^Next holiday/)).toBeNull();
    expect(screen.getByRole('listitem').textContent).toContain('Thu 25 Dec · Passed');
    // Back moves the address, and the page follows it.
    rerender(
      <Holidays
        load={{ status: 'ready', data }}
        year={2026}
        onNavigate={onNavigate}
        onYear={onYear}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Holidays in 2026' })).toBeTruthy();
  });

  it('goes to the address of a year that did not come with the page', () => {
    const onNavigate = vi.fn();
    render(<Holidays load={{ status: 'ready', data: madrid() }} onNavigate={onNavigate} />);
    fireEvent.click(screen.getByRole('radio', { name: '2027' }));
    expect(onNavigate).toHaveBeenCalledWith('/time-off/holidays/2027');
  });

  it('adds them to a calendar through the feed, or says why not', async () => {
    const onSubscribe = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, message: 'Time Off did not answer' })
      .mockResolvedValueOnce({
        ok: true,
        url: 'https://api.kithena.test/v1/timeoff/calendar/feed.ics?token=t',
      });
    // The copy button's tooltip needs the provider `framed` gives every screen.
    const { container } = render(
      <TooltipProvider>
        <Holidays load={{ status: 'ready', data: madrid() }} onSubscribe={onSubscribe} />
      </TooltipProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Add to my calendar' }));
    expect(await screen.findByText('Time Off did not answer')).toBeTruthy();
    fireEvent.click(await screen.findByRole('button', { name: 'Add to my calendar' }));
    expect(await screen.findByRole('link', { name: 'Open in my calendar' })).toHaveAttribute(
      'href',
      'webcal://api.kithena.test/v1/timeoff/calendar/feed.ics?token=t',
    );
    expect(screen.getByRole('button', { name: 'Copy the feed address' })).toBeTruthy();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('loads in its shape', async () => {
    const { container } = render(<Holidays load={{ status: 'loading' }} />);
    expect(screen.getByRole('status').textContent).toContain('Loading the holidays');
    expect(await axeViolations(container)).toEqual([]);
  });
});
