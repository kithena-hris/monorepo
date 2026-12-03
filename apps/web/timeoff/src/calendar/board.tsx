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

/**
 * The timeline (T13) as a board that never ends: people by days, scrolled
 * sideways through the months and down through the people, with only what is
 * on screen drawn (Reach's `DayBoard`).
 *
 * It keeps what it has read, a month at a time, for each of the team, the
 * company and the caller alone, and reads ahead: the months in view first,
 * then the month before and the month after, so a scroll lands on days that
 * are already there. The month the page opened on came with the page and is
 * never asked for again. The other two scopes are read once the browser is
 * idle, so switching between them does not wait on Time Off.
 *
 * A further month is asked for without its people (`people: false`): the rows
 * came with the scope's first month, and the days alone are a fraction of the
 * answer. ponytail: somebody who joins or leaves the scope in a later month
 * is not a row until the page is opened on that month.
 *
 * A file of its own, fetched with the Timeline tab: the month and the year
 * never load it, nor Reach's board behind it.
 */

export type Scope = 'team' | 'company' | 'me';

type Days = Pick<CalendarView, 'entries' | 'holidays' | 'coverage'>;
type People = CalendarView['people'];

export type LoadRange = (asked: {
  readonly scope: Scope;
  readonly teamKey: string | null;
  readonly from: string;
  readonly to: string;
  readonly people: boolean;
}) => Promise<unknown>;

/** How long a month Time Off did not answer for waits before it is asked for again. */
const AGAIN_MS = 5000;

const monthOf = (date: string): string => date.slice(0, 7);
function shiftMonth(month: string, by: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
const lastOf = (month: string): string => addDays(`${shiftMonth(month, 1)}-01`, -1);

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
  const keyOf = (s: Scope, team: string | null): string =>
    `${s}|${s === 'team' ? (team ?? '') : ''}`;
  // What has been read: a month of days per scope, the people per scope, and what is on its way.
  const store = useRef({
    days: new Map<string, Days>(),
    people: new Map<string, People>(),
    asked: new Map<string, number | 'loading'>(),
  });
  const [, redraw] = useState(0);
  const load = useRef(onLoadRange);
  load.current = onLoadRange;

  // The page's own month is here already.
  const seeded = useRef<CalendarView | null>(null);
  if (seeded.current !== seed.calendar) {
    seeded.current = seed.calendar;
    const key = keyOf(seed.scope, seed.teamKey);
    store.current.days.set(`${key}|${seed.month}`, seed.calendar);
    store.current.people.set(key, seed.calendar.people);
  }

  const ensure = useCallback((s: Scope, team: string | null, month: string): void => {
    const key = keyOf(s, team);
    const page = `${key}|${month}`;
    const { days, people, asked } = store.current;
    const was = asked.get(page);
    if (days.has(page) || was === 'loading') return;
    if (typeof was === 'number' && Date.now() - was < AGAIN_MS) return;
    if (load.current === undefined) return;
    asked.set(page, 'loading');
    const withPeople = !people.has(key);
    void load
      .current({
        scope: s,
        teamKey: team,
        from: `${month}-01`,
        to: lastOf(month),
        people: withPeople,
      })
      .then(
        (answer) => answer as (Days & { people?: People }) | null,
        () => null,
      )
      .then((answer) => {
        if (answer === null) {
          asked.set(page, Date.now());
          return;
        }
        asked.delete(page);
        days.set(page, answer);
        if (answer.people !== undefined && !people.has(key)) people.set(key, answer.people);
        redraw((n) => n + 1);
      });
    // `keyOf` is a pure function of its arguments.
  }, []);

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
  if (store.current.people.has(key)) kept.current = key;
  const drawn = kept.current;
  const people = store.current.people.get(drawn) ?? [];
  const me = store.current.people.get(keyOf('me', null))?.[0]?.personId ?? null;
  const version = store.current.days.size;

  const { bars, marks, counted } = useMemo(() => {
    const seen = new Set<string>();
    const out: DayBoardBar[] = [];
    const days = new Map<string, DayBoardDay>();
    const names = new Map<string, Set<string>>();
    let anyCount = false;
    for (const [page, value] of store.current.days) {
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
