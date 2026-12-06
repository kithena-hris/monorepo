import { Avatar, locale } from '@reach/ui';
import {
  DayBoard,
  type DayBoardBar,
  type DayBoardDay,
  type DayBoardHandle,
} from '@reach/ui/day-board';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX, type Ref } from 'react';

import {
  addDays,
  lookOf,
  spanLabel,
  tentative,
  type CalendarView,
  type LeaveTypeLook,
} from '../approvals/words';
import { t } from '../i18n';
import {
  createPages,
  keyOf,
  monthOf,
  shiftMonth,
  type LoadRange,
  type Pages,
  type Scope,
} from './pages';

/**
 * The timeline (T13) as a board that never ends: people by days, scrolled
 * sideways through the months and down through the people, with only what is
 * on screen drawn (Reach's `DayBoard`).
 *
 * It draws from what the calendar has read (`pages.ts`): a month at a time,
 * for each of the team, the company and the caller alone, and reads ahead:
 * the months in view first, then the month before and the month after, so a
 * scroll lands on days that are already there. The month the page opened on
 * came with the page and is never asked for again. The other two scopes are
 * read once the browser is idle, so switching between them does not wait on
 * Time Off.
 *
 * A file of its own, fetched with the Timeline tab: the month and the year
 * never load it, nor Reach's board behind it.
 */

export type { LoadRange, Scope } from './pages';

/** A leave type's colour as CSS, for a bar. */
const colorOf = (tone: string): string =>
  tone.startsWith('chart-') ? `var(--color-${tone})` : 'var(--color-fg-subtle)';

export interface BoardProps {
  readonly scope: Scope;
  readonly teamKey: string | null;
  /** What came with the page: its scope, its month and that month's calendar. */
  readonly seed: {
    readonly scope: Scope;
    readonly teamKey: string | null;
    readonly month: string;
    readonly calendar: CalendarView;
  };
  readonly types: readonly LeaveTypeLook[];
  /** The leave types asked for; none is all of them. */
  readonly shown: readonly string[];
  /** The holiday calendar asked for: a location, `none`, or all of them. */
  readonly holidays: string;
  readonly today: string;
  /** The person whose request clashes: first, and washed in the accent. */
  readonly highlight?: string | undefined;
  readonly label: string;
  readonly onLoadRange?: LoadRange | undefined;
  readonly onMonth?: ((month: string) => void) | undefined;
  /** Free days after today pressed on the caller's own row: a request for them. */
  readonly onPick?: ((from: string, to: string) => void) | undefined;
  readonly handle?: Ref<DayBoardHandle>;
}

export function Board({
  scope,
  teamKey,
  seed,
  types,
  shown,
  holidays,
  today,
  highlight,
  label,
  onLoadRange,
  onMonth,
  onPick,
  handle,
}: BoardProps): JSX.Element {
  // What has been read. A month landing draws the board again.
  const [, redraw] = useState(0);
  const load = useRef(onLoadRange);
  load.current = onLoadRange;
  const pages = useRef<Pages | null>(null);
  pages.current ??= createPages(
    () => load.current,
    () => {
      redraw((n) => n + 1);
    },
  );
  const store = pages.current;

  // The page's own month is here already.
  const seeded = useRef<CalendarView | null>(null);
  if (seeded.current !== seed.calendar) {
    seeded.current = seed.calendar;
    store.seed(seed.scope, seed.teamKey, seed.month, seed.calendar);
  }
  const ensure = store.ensure;

  // The months in view first, then the one before and the one after.
  const range = useRef<{ from: string; to: string } | null>(null);
  const read = useCallback(
    (from: string, to: string): void => {
      range.current = { from, to };
      const months: string[] = [];
      for (let m = monthOf(from); m <= monthOf(to); m = shiftMonth(m, 1)) months.push(m);
      const first = months[0] ?? monthOf(from);
      const last = months.at(-1) ?? first;
      for (const m of [...months, shiftMonth(first, -1), shiftMonth(last, 1)])
        ensure(scope, teamKey, m);
    },
    [ensure, scope, teamKey],
  );
  // A scope chosen with the board open reads the days in view for it.
  useEffect(() => {
    if (range.current !== null) read(range.current.from, range.current.to);
  }, [read]);

  // The other scopes, once the browser has nothing better to do: a switch then waits on nobody.
  useEffect(() => {
    const month = seed.month;
    const ahead = (): void => {
      for (const s of ['me', 'team', 'company'] as const)
        ensure(s, s === 'team' ? teamKey : null, month);
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(ahead, { timeout: 3000 });
      return () => {
        window.cancelIdleCallback(id);
      };
    }
    const timer = window.setTimeout(ahead, 1500);
    return () => {
      window.clearTimeout(timer);
    };
  }, [ensure, seed.month, teamKey]);

  const key = keyOf(scope, teamKey);
  // Until a scope's people have come, the rows it replaces stay: nothing blinks.
  const kept = useRef(key);
  if (store.people.has(key)) kept.current = key;
  const drawn = kept.current;
  const people = store.people.get(drawn) ?? [];
  const me = store.people.get(keyOf('me', null))?.[0]?.personId ?? null;
  const version = store.days.size;

  const { bars, marks, counted } = useMemo(() => {
    const seen = new Set<string>();
    const out: DayBoardBar[] = [];
    const days = new Map<string, DayBoardDay>();
    const names = new Map<string, Set<string>>();
    let anyCount = false;
    for (const [page, value] of store.days) {
      if (!page.startsWith(`${drawn}|`)) continue;
      for (const e of value.entries) {
        const id = `${e.requestId}:${e.span.from}`;
        if (seen.has(id)) continue;
        seen.add(id);
        if (shown.length > 0 && (e.leaveTypeKey === null || !shown.includes(e.leaveTypeKey)))
          continue;
        const look = lookOf(types, e.leaveTypeKey);
        const waiting = tentative(e.status);
        out.push({
          id,
          row: e.personId,
          from: e.span.from,
          to: e.span.to,
          label: look.name,
          tip: waiting
            ? t('calendar.board.tip_waiting', '{{name}} · {{dates}} · waiting for approval', {
                name: look.name,
                dates: spanLabel(e.span.from, e.span.to),
              })
            : t('calendar.board.tip', '{{name}} · {{dates}}', {
                name: look.name,
                dates: spanLabel(e.span.from, e.span.to),
              }),
          color: colorOf(look.tone),
          ...(waiting ? { tentative: true } : {}),
        });
      }
      for (const h of value.holidays) {
        if (holidays === 'none' || (holidays !== '' && h.locationKey !== holidays)) continue;
        const set = names.get(h.date) ?? new Set<string>();
        set.add(h.name);
        names.set(h.date, set);
      }
      for (const c of value.coverage) {
        if (!c.checked) continue;
        anyCount = true;
        days.set(c.date, {
          count: c.in,
          ...(c.below
            ? {
                clash: true,
                note: t('calendar.board.of_in', '{{in}} of {{of}} in', {
                  in: String(c.in),
                  of: String(c.of),
                }),
              }
            : {}),
        });
      }
    }
    for (const [date, set] of names) {
      const was = days.get(date);
      days.set(date, {
        ...was,
        hatched: true,
        note: [...set, ...(was?.note === undefined ? [] : [was.note])].join(' · '),
      });
    }
    return { bars: out, marks: days, counted: anyCount };
    // `version` stands for the store, which is a ref: a month landing redraws and recomputes.
  }, [drawn, version, shown.join(','), holidays, types]);

  const rows = useMemo(
    () =>
      [...people]
        .toSorted(
          (a, b) =>
            Number(b.personId === highlight) - Number(a.personId === highlight) ||
            Number(b.personId === me) - Number(a.personId === me),
        )
        .map((p) => ({
          id: p.personId,
          label: p.displayName,
          leading: <Avatar name={p.displayName} size="sm" aria-hidden />,
          ...(p.personId === highlight ? { highlighted: true } : {}),
        })),
    [people, highlight, me],
  );

  return (
    <DayBoard
      {...(handle === undefined ? {} : { ref: handle })}
      label={label}
      rows={rows}
      bars={bars}
      day={(date) => marks.get(date)}
      // On today's month, today with the days just before it; else the month's first day.
      anchor={monthOf(today) === seed.month ? addDays(today, -3) : `${seed.month}-01`}
      today={today}
      locale={locale()}
      {...(counted ? { countLabel: t('calendar.board.in', 'In') } : {})}
      onRange={read}
      {...(onMonth === undefined ? {} : { onMonth })}
      // A request is the caller's own: started on their own line, and nowhere else.
      pickable={(row) => row === me}
      {...(onPick === undefined
        ? {}
        : {
            onPick: (_row, from, to) => {
              onPick(from, to);
            },
          })}
      pickLabel={t('calendar.board.request_time_off', 'Request time off')}
    />
  );
}
