import {
  Alert,
  Button,
  CalendarHeatmap,
  ChartLegend,
  CopyField,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Scheduler,
  SegmentedControl,
  SegmentedControlItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  icons,
  type SchedulerEvent,
} from '@reach/ui';
import { lazy, Suspense, type JSX, useEffect, useRef, useState, useTransition } from 'react';

import { Loaded, type Loadable, type Outcome } from '../load';
import type { DecisionData } from '../approvals/decision';
import { TeamTimeline, calendarColumns } from '../approvals/timeline';
import {
  addDays,
  datesIn,
  firstName,
  isWeekend,
  lookOf,
  monthName,
  placeName,
  spanLabel,
  tentative,
  type CalendarView,
  type LeaveTypeLook,
  type Range,
} from '../approvals/words';
import type { DayBoardHandle } from '@reach/ui/day-board';

import type { LoadRange, Pages } from './pages';
import { t as tr } from '../i18n';
import { PeriodNav } from '../period';
import { Header } from '../frame';

/**
 * The team calendar (T12–T15, MT13, MT14, §10.1): who is away by month, as
 * a timeline with the count of who is in, and across the year. Each view is
 * its own address; the team or company or me, the month or week and the
 * clash being solved are in the query, and so are the types and holiday
 * calendars shown and the day open, which the screen applies to what it
 * has without asking Time Off again.
 *
 * Under 40rem of its own width it is MT13: a working week of the timeline,
 * a week at a time, and a tapped day opens as a sheet (MT14).
 */

export type CalendarViewName = 'month' | 'timeline' | 'year';
export type Scope = 'team' | 'company' | 'me';

export interface TeamCalendarData {
  readonly view: CalendarViewName;
  readonly scope: Scope;
  readonly teamKey: string | null;
  /** "2026-10". */
  readonly month: string;
  /** The Monday of the week a phone shows. */
  readonly week: string;
  readonly year: number;
  readonly today: string;
  /** Month and timeline: the month, and the phone's week where it crosses into another. */
  readonly calendar: CalendarView | null;
  /** Year: how many people are off each day. */
  readonly days: readonly { readonly date: string; readonly off: number }[] | null;
  readonly types: readonly LeaveTypeLook[];
  /** Timeline: a request that breaks the minimum, and the fixes for it (T15). */
  readonly clash: DecisionData | null;
}

export interface TeamCalendarProps {
  readonly load: Loadable<TeamCalendarData>;
  /** The address it is drawn at, without its query. */
  readonly path?: string;
  /** The query as it is now. */
  readonly query?: Readonly<Record<string, string>>;
  /** What Time Off answers differently: a month, a week, a scope, a team, a clash. */
  readonly onNavigate?: (href: string) => void;
  /** What the screen applies itself: the types, the holidays, the day open. */
  readonly onFilter?: (patch: Readonly<Record<string, string | null>>) => void;
  /** A signed feed address for this scope, for a calendar app (§10.1). */
  readonly onSubscribe?: (
    scope: Scope,
  ) => Promise<
    { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string }
  >;
  readonly onSuggest?: (
    requestId: string,
    proposals: readonly { readonly spans: readonly Range[] }[],
  ) => Promise<Outcome>;
  readonly onDecide?: (requestId: string, decision: 'approve' | 'decline') => Promise<Outcome>;
  /** A range of the timeline, as it is scrolled to or read ahead of a scroll. */
  readonly onLoadRange?: LoadRange;
}

/**
 * The timeline's board, with Reach's behind it: a chunk of its own, fetched
 * with the Timeline tab, so the month and the year load without it.
 */
/** One day's panel: a chunk of its own, fetched when a day is opened. */
const DayDetail = lazy(() => import('./day-detail').then((m) => ({ default: m.DayDetail })));
/**
 * What Kithena would do about a clash: a chunk of its own, with the assistant's
 * container behind it, fetched only when the timeline has a clash to solve.
 */
const ClashCard = lazy(() => import('./clash').then((m) => ({ default: m.ClashCard })));
const loadBoard = () => import('./board');
const Board = lazy(() => loadBoard().then((m) => ({ default: m.Board })));

const viewOf = (path: string | undefined): CalendarViewName =>
  path?.endsWith('/timeline') === true
    ? 'timeline'
    : path?.endsWith('/year') === true
      ? 'year'
      : 'month';

export function TeamCalendar(props: TeamCalendarProps): JSX.Element {
  const { load, path } = props;
  if (load.status === 'loading') return <TeamCalendarSkeleton view={viewOf(path)} />;
  return (
    <div className="@container/calendar flex flex-col gap-4">
      <Header
        fallback={{
          title: tr('calendar.calendar.calendar', 'Calendar'),
          description: tr(
            'calendar.calendar.description',
            'Who is away and when, by month, as a timeline or across the year',
          ),
        }}
      />
      <Loaded load={load} what={tr('calendar.calendar.the_calendar', 'the calendar')}>
        {(data) => <Ready {...props} data={data} />}
      </Loaded>
    </div>
  );
}

/** Under 40rem of the screen's width, and above it. */
const phoneOnly = 'hidden @max-[40rem]/calendar:flex';
const deskOnly = '@max-[40rem]/calendar:hidden';

function hrefOf(
  path: string,
  query: Readonly<Record<string, string>>,
  patch: Readonly<Record<string, string | null>>,
): string {
  const next = new URLSearchParams(query);
  for (const [key, value] of Object.entries(patch)) {
    if (value === null || value === '') next.delete(key);
    else next.set(key, value);
  }
  const qs = next.toString();
  return qs === '' ? path : `${path}?${qs}`;
}

function shiftMonth(month: string, by: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  const at = new Date(Date.UTC(y, m - 1 + by, 1));
  return at.toISOString().slice(0, 7);
}

function Ready({
  data,
  path = `/time-off/calendar/${data.view}`,
  query = {},
  onNavigate,
  onFilter,
  onSubscribe,
  onSuggest,
  onDecide,
  onLoadRange,
}: TeamCalendarProps & { readonly data: TeamCalendarData }): JSX.Element {
  const go = (patch: Readonly<Record<string, string | null>>): void => {
    onNavigate?.(hrefOf(path, query, patch));
  };
  // Whose time off, the control's at once: it never waits on the page it asks for.
  const [scope, setScope] = useState(data.scope);
  useEffect(() => {
    setScope(data.scope);
  }, [data.scope]);
  // The month shown: the page's, until the board is scrolled or the month's grid is stepped.
  const [month, setMonth] = useState(data.month);
  useEffect(() => {
    setMonth(data.month);
  }, [data.month]);
  // The timeline's board reads its own days: there a scope is a switch, not a page.
  const endless = data.view === 'timeline' && onLoadRange !== undefined;
  const board = useRef<DayBoardHandle>(null);
  // Its chunk is asked for as the tab is drawn, not after it.
  if (endless && typeof window !== 'undefined') void loadBoard();

  // The month's grid reads further months and scopes itself too, once the page's own code is
  // in: what does that is fetched when the browser is next idle, never as part of a first load.
  const load = useRef(onLoadRange);
  load.current = onLoadRange;
  const [pages, setPages] = useState<Pages | null>(null);
  const [, redraw] = useState(0);
  const reads = data.view === 'month' && onLoadRange !== undefined && onFilter !== undefined;
  useEffect(() => {
    if (!reads) return;
    let gone = false;
    const begin = (): void => {
      void import('./pages').then((m) => {
        if (gone) return;
        setPages(
          m.createPages(
            () => load.current,
            () => {
              redraw((n) => n + 1);
            },
          ),
        );
      });
    };
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(begin, { timeout: 3000 });
      return () => {
        gone = true;
        window.cancelIdleCallback(id);
      };
    }
    const timer = window.setTimeout(begin, 1500);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
  }, [reads]);
  const local = reads && pages !== null;
  // What came with the page is here already; and the months and scopes beside what is shown
  // are read before they are asked for.
  const seeded = useRef<unknown>(null);
  if (local && data.calendar !== null && seeded.current !== data.calendar) {
    seeded.current = data.calendar;
    pages.seed(data.scope, data.teamKey, data.month, data.calendar);
  }
  useEffect(() => {
    if (!local) return;
    pages.ensure(scope, data.teamKey, month);
    for (const by of [1, -1]) pages.ensure(scope, data.teamKey, shiftMonth(month, by));
    for (const other of ['team', 'company', 'me'] as const)
      pages.ensure(other, data.teamKey, month);
  }, [local, pages, scope, month, data.teamKey]);
  // Back and Forward move the address; the grid follows it without asking for a page.
  const address = `${query['scope'] ?? ''}|${query['month'] ?? ''}`;
  const followed = useRef(address);
  useEffect(() => {
    if (followed.current === address) return;
    followed.current = address;
    if (!local) return;
    const [asked = '', at = ''] = address.split('|');
    setScope(asked === 'company' || asked === 'me' ? asked : 'team');
    setMonth(/^\d{4}-\d{2}$/.test(at) ? at : data.today.slice(0, 7));
  }, [address, local, data.today]);
  // Until what was asked for has come, what it replaces stays: nothing blinks.
  const kept = useRef(data.calendar);
  const read = local ? pages.month(scope, data.teamKey, month) : undefined;
  if (!local) kept.current = data.calendar;
  else if (read !== undefined) kept.current = read;
  const calendar = kept.current;
  /** A scope or a month: shown from what has been read where the grid reads, a page otherwise. */
  const move = (patch: Readonly<Record<string, string | null>>): void => {
    if (local || (endless && onFilter !== undefined)) onFilter(patch);
    else go(patch);
  };
  const shown = (query['types'] ?? '').split(',').filter(Boolean);
  const holidays = query['holidays'] ?? '';
  const day = /^\d{4}-\d{2}-\d{2}$/.test(query['day'] ?? '') ? (query['day'] ?? null) : null;
  // The types and holiday calendars asked for, applied to what Time Off sent.
  const view =
    calendar === null
      ? null
      : {
          ...calendar,
          entries: calendar.entries.filter(
            (e) =>
              shown.length === 0 || (e.leaveTypeKey !== null && shown.includes(e.leaveTypeKey)),
          ),
          holidays: calendar.holidays.filter(
            (h) => holidays === '' || (holidays !== 'none' && h.locationKey === holidays),
          ),
        };
  const teams = [
    ...new Map(
      (calendar?.people ?? [])
        .filter((p) => p.teamKey !== null)
        .map((p) => [p.teamKey ?? '', p.teamName ?? p.teamKey ?? '']),
    ),
  ];
  // Each location once, with the name people call it: its key is an identifier, not a name.
  const locations = [
    ...new Map((calendar?.holidays ?? []).map((h) => [h.locationKey, h.locationName ?? null])),
  ];
  const first = `${month}-01`;
  const last = addDays(`${shiftMonth(month, 1)}-01`, -1);
  const weekEnd = addDays(data.week, 4);
  const present = data.types.filter((t) => calendar?.entries.some((e) => e.leaveTypeKey === t.key));
  const selectDay = (date: string): void => {
    onFilter?.({ day: date });
  };
  const closeDay = (): void => {
    onFilter?.({ day: null });
  };
  // Who is off that day: fetched when a day is opened, with nothing shown in its place meanwhile.
  const detail =
    view === null || day === null ? undefined : (
      <Suspense fallback={null}>
        <DayDetail view={view} types={data.types} date={day} />
      </Suspense>
    );

  return (
    <>
      {/*
        One row: where, and which way (a month at a desk, a week on a phone, a
        year), then whose time off and which holidays, then the feed.
      */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
        {data.view === 'year' ? (
          <PeriodNav
            title={data.year}
            today={{
              label: tr('calendar.calendar.this_year', 'This year'),
              onPress: () => {
                go({ year: null });
              },
            }}
            previous={{
              label: tr('calendar.calendar.previous_year', 'Previous year'),
              onPress: () => {
                go({ year: String(data.year - 1) });
              },
            }}
            next={{
              label: tr('calendar.calendar.next_year', 'Next year'),
              onPress: () => {
                go({ year: String(data.year + 1) });
              },
            }}
          />
        ) : (
          <>
            <PeriodNav
              className={deskOnly}
              label={tr('calendar.calendar.month', 'Month')}
              title={monthName(month)}
              today={{
                label: tr('calendar.calendar.today', 'Today'),
                onPress: () => {
                  // On the board, a scroll: nothing is fetched to go where the days already are.
                  if (endless) board.current?.go(addDays(data.today, -3));
                  else {
                    if (local) setMonth(data.today.slice(0, 7));
                    move({ month: null, week: null });
                  }
                },
              }}
              previous={{
                label: tr('calendar.calendar.previous_month', 'Previous month'),
                onPress: () => {
                  const to = shiftMonth(month, -1);
                  if (endless) board.current?.go(`${to}-01`);
                  else {
                    if (local) setMonth(to);
                    move({ month: to, week: null });
                  }
                },
              }}
              next={{
                label: tr('calendar.calendar.next_month', 'Next month'),
                onPress: () => {
                  const to = shiftMonth(month, 1);
                  if (endless) board.current?.go(`${to}-01`);
                  else {
                    if (local) setMonth(to);
                    move({ month: to, week: null });
                  }
                },
              }}
            />
            <PeriodNav
              className={phoneOnly}
              label={tr('calendar.calendar.week', 'Week')}
              title={spanLabel(data.week, weekEnd)}
              today={{
                label: tr('calendar.calendar.today', 'Today'),
                onPress: () => {
                  go({ month: null, week: null });
                },
              }}
              previous={{
                label: tr('calendar.calendar.previous_week', 'Previous week'),
                onPress: () => {
                  const week = addDays(data.week, -7);
                  go({ week, month: addDays(week, 4).slice(0, 7) });
                },
              }}
              next={{
                label: tr('calendar.calendar.next_week', 'Next week'),
                onPress: () => {
                  const week = addDays(data.week, 7);
                  go({ week, month: week.slice(0, 7) });
                },
              }}
            />
          </>
        )}
        <span className="flex-1" />
        {/* Before the control, which then stays where it is when this comes or goes with a scope. */}
        {teams.length > 1 || data.teamKey !== null ? (
          <Select
            value={scope === 'team' ? (data.teamKey ?? teams[0]?.[0] ?? '') : 'all'}
            onValueChange={(team) => {
              go(
                team === 'all'
                  ? { scope: 'company', team: null }
                  : { scope: null, team, request: null },
              );
            }}
          >
            <SelectTrigger
              size="sm"
              aria-label={tr('calendar.calendar.team', 'Team')}
              className="w-44"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{tr('calendar.calendar.all_teams', 'All teams')}</SelectItem>
              {teams.map(([key, name]) => (
                <SelectItem key={key} value={key}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        <SegmentedControl
          aria-label={tr('calendar.calendar.whose_time_off', 'Whose time off')}
          size="sm"
          value={scope}
          onValueChange={(next) => {
            if (next !== 'team' && next !== 'company' && next !== 'me') return;
            setScope(next);
            // Where the other scopes are read ahead, the address is told and no page is asked for.
            move({ scope: next === 'team' ? null : next, team: null, request: null });
          }}
        >
          <SegmentedControlItem value="team">
            {tr('calendar.calendar.team', 'Team')}
          </SegmentedControlItem>
          <SegmentedControlItem value="company">
            {tr('calendar.calendar.company', 'Company')}
          </SegmentedControlItem>
          <SegmentedControlItem value="me">{tr('calendar.calendar.me', 'Me')}</SegmentedControlItem>
        </SegmentedControl>
        {locations.length === 0 ? null : (
          <Select
            value={holidays === '' ? 'all' : holidays}
            onValueChange={(value) => onFilter?.({ holidays: value === 'all' ? null : value })}
          >
            <SelectTrigger
              size="sm"
              aria-label={tr('calendar.calendar.holidays', 'Holidays')}
              className="w-48"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">
                {tr('calendar.calendar.holidays_everywhere', 'Holidays: everywhere')}
              </SelectItem>
              {locations.map(([key, name]) => (
                <SelectItem key={key} value={key}>
                  {tr('calendar.calendar.holidays_2', 'Holidays: {{placeName}}', {
                    placeName: placeName(key, name),
                  })}
                </SelectItem>
              ))}
              <SelectItem value="none">
                {tr('calendar.calendar.no_holidays', 'No holidays')}
              </SelectItem>
            </SelectContent>
          </Select>
        )}
        <Subscribe scope={scope} onSubscribe={onSubscribe} />
      </div>

      {data.view === 'year' ? (
        <CalendarHeatmap
          label={tr('calendar.calendar.days_off_across', 'Days off across {{year}}', {
            year: String(data.year),
          })}
          from={`${String(data.year)}-01-01`}
          to={`${String(data.year)}-12-31`}
          data={(data.days ?? []).map((d) => ({ date: d.date, value: d.off }))}
          describe={(value) =>
            tr(
              'calendar.calendar.off',
              { one: '{{count}} person off', other: '{{count}} people off' },
              { count: value },
            )
          }
          summary={tr(
            'calendar.calendar.how_many_people_are_off_each',
            'How many people are off each day in {{year}}.',
            { year: String(data.year) },
          )}
          focus={new Date().toISOString().slice(0, 10)}
        />
      ) : view === null ? null : (
        <>
          {/* A desk: the month as a grid, or as a timeline. */}
          <div className={`flex-col gap-4 ${deskOnly} flex`}>
            {data.view === 'month' ? (
              <Scheduler
                view="month"
                label={monthName(month)}
                columns={calendarColumns(view, first, last)}
                events={monthEvents(view, data.types, first, last)}
                today={data.today}
                {...(day === null ? {} : { selected: day })}
                onSelect={selectDay}
                {...(detail === undefined ? {} : { detail })}
                onDismiss={closeDay}
              />
            ) : endless ? (
              // The board: every month and everybody, with only what is on screen drawn.
              <Suspense
                // While the board's chunk is on its way, the month as it came: the same people
                // and the same days, never a placeholder in their place.
                fallback={
                  <TeamTimeline
                    view={view}
                    types={data.types}
                    from={first}
                    to={last}
                    today={data.today}
                    {...(data.clash === null ? {} : { highlight: data.clash.member.personId })}
                    label={monthName(data.month)}
                  />
                }
              >
                <Board
                  handle={board}
                  scope={scope}
                  teamKey={data.teamKey}
                  seed={{
                    scope: data.scope,
                    teamKey: data.teamKey,
                    month: data.month,
                    calendar: data.calendar ?? view,
                  }}
                  types={data.types}
                  shown={shown}
                  holidays={holidays}
                  today={data.today}
                  highlight={data.clash?.member.personId}
                  label={tr('calendar.calendar.the_timeline', 'Time off by person and day')}
                  onLoadRange={onLoadRange}
                  onMonth={setMonth}
                  onPick={(from, to) => {
                    onNavigate?.(`/time-off/request?from=${from}&to=${to}`);
                  }}
                />
              </Suspense>
            ) : (
              // Where nothing reads further days (a host with no router, a test): the month as it came.
              <TeamTimeline
                view={view}
                types={data.types}
                from={first}
                to={last}
                today={data.today}
                {...(data.clash === null ? {} : { highlight: data.clash.member.personId })}
                label={monthName(data.month)}
              />
            )}
          </div>
          {/* A phone: one working week, a tapped day as a sheet. */}
          <div className={`flex-col gap-4 ${phoneOnly}`}>
            <TeamTimeline
              view={view}
              types={data.types}
              from={data.week}
              to={weekEnd}
              today={data.today}
              label={tr('calendar.calendar.the_week_of', 'The week of {{spanLabel}}', {
                spanLabel: spanLabel(data.week, weekEnd),
              })}
              {...(day === null ? {} : { selected: day })}
              onSelect={selectDay}
              {...(detail === undefined ? {} : { detail })}
              onDismiss={closeDay}
            />
          </div>
          {/* What Kithena would do about a clash: offered at the window's foot, once, at either width. */}
          {data.clash === null || data.view !== 'timeline' ? null : (
            <Suspense fallback={null}>
              <ClashCard data={data.clash} onSuggest={onSuggest} onDecide={onDecide} />
            </Suspense>
          )}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            {present.length === 0 ? null : (
              <ChartLegend
                items={present.map((t) => ({
                  label: t.name,
                  tone: lookOf(data.types, t.key).tone,
                }))}
                hidden={
                  shown.length === 0
                    ? []
                    : present.filter((t) => !shown.includes(t.key)).map((t) => t.name)
                }
                onHiddenChange={(hidden) => {
                  const keys = present.filter((t) => !hidden.includes(t.name)).map((t) => t.key);
                  onFilter?.({ types: keys.length === present.length ? null : keys.join(',') });
                }}
              />
            )}
            <p className="text-xs text-fg-subtle">
              {tr(
                'calendar.calendar.outlined_and_striped_waiting_for_approval',
                'Outlined and striped: waiting for approval. Weekends and holidays are shaded.',
              )}
            </p>
          </div>
        </>
      )}
    </>
  );
}

/**
 * A chip on each working day someone is off: the month draws an event on
 * every day it covers, and nobody is away on a weekend.
 */
function monthEvents(
  view: CalendarView,
  types: readonly LeaveTypeLook[],
  first: string,
  last: string,
): SchedulerEvent[] {
  const names = new Map(view.people.map((p) => [p.personId, firstName(p.displayName)]));
  return view.entries.flatMap((e) => {
    const look = lookOf(types, e.leaveTypeKey);
    const waiting = tentative(e.status);
    return datesIn(e.span.from < first ? first : e.span.from, e.span.to > last ? last : e.span.to)
      .filter((d) => !isWeekend(d))
      .map((d) => ({
        id: `${e.requestId}:${d}`,
        column: d,
        start: 0,
        end: 0,
        allDay: true,
        title: names.get(e.personId) ?? '',
        detail: waiting
          ? tr('calendar.calendar.waiting_for_approval', '{{name}}, waiting for approval', {
              name: look.name,
            })
          : look.name,
        tone: look.tone,
        ...(waiting ? { tentative: true } : {}),
      }));
  });
}

/* ---------------------------------------------------------- subscribe -- */

/** Subscribe (§10.1): a signed feed address for this scope, issued when asked for. */
function Subscribe({
  scope,
  onSubscribe,
}: {
  readonly scope: Scope;
  readonly onSubscribe: TeamCalendarProps['onSubscribe'];
}): JSX.Element {
  const [answer, setAnswer] = useState<
    { ok: true; url: string } | { ok: false; message: string } | null
  >(null);
  const [pending, start] = useTransition();
  return (
    <Popover
      onOpenChange={(open) => {
        if (!open || onSubscribe === undefined || answer?.ok === true) return;
        start(async () => {
          setAnswer(await onSubscribe(scope));
        });
      }}
    >
      <PopoverTrigger asChild>
        <Button
          size="sm"
          variant="ghost"
          startIcon={<icons.calendar aria-hidden />}
          disabled={onSubscribe === undefined}
        >
          {tr('calendar.calendar.subscribe', 'Subscribe')}
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="flex w-96 flex-col gap-3">
        <p className="text-sm font-semibold">
          {tr('calendar.calendar.add_to_your_calendar_app', 'Add to your calendar app')}
        </p>
        {answer === null || pending ? (
          <Skeleton className="h-10 rounded-md" />
        ) : answer.ok ? (
          <CopyField
            label={tr('calendar.calendar.feed_address', 'Feed address')}
            value={answer.url}
            mono
            size="sm"
          />
        ) : (
          <Alert tone="danger" title={tr('calendar.calendar.no_feed_address', 'No feed address')}>
            {answer.message}
          </Alert>
        )}
        <p className="text-xs text-fg-muted">
          {tr(
            'calendar.calendar.it_shows_what_you_see_here',
            'It shows what you see here and nothing more. Anyone with the address sees it too, so keep it to yourself.',
          )}
        </p>
      </PopoverContent>
    </Popover>
  );
}

/* ----------------------------------------------------------- skeleton -- */

/** The calendar while it loads, in the view's shape: the bars of controls, then the grid. */
export function TeamCalendarSkeleton({ view }: { readonly view: CalendarViewName }): JSX.Element {
  return (
    <div className="@container/calendar flex flex-col gap-4">
      <Header
        fallback={{
          title: tr('calendar.calendar.calendar', 'Calendar'),
          description: tr(
            'calendar.calendar.description',
            'Who is away and when, by month, as a timeline or across the year',
          ),
        }}
      />
      <div role="status" className="flex flex-col gap-4">
        <span className="sr-only">
          {tr('calendar.calendar.loading_the_calendar', 'Loading the calendar')}
        </span>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-16 rounded-full" />
          <Skeleton className="h-8 w-40" />
          <span className="flex-1" />
          <Skeleton className="h-8 w-28 rounded-full" />
        </div>
        <div className="flex items-center gap-2">
          <Skeleton className="h-8 w-56 rounded-full" />
          <Skeleton className="h-8 w-44 rounded-md" />
        </div>
        <Skeleton
          className={
            view === 'month'
              ? 'h-[50rem] rounded-lg @max-[40rem]/calendar:h-[26rem]'
              : view === 'timeline'
                ? 'h-[26rem] rounded-lg'
                : 'h-48 rounded-lg'
          }
        />
      </div>
    </div>
  );
}
