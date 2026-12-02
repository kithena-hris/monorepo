import {
  Avatar,
  Badge,
  BarChart,
  Button,
  ChartCard,
  dateFormat,
  formatNumber,
  List,
  ListItem,
  PageSection,
  Skeleton,
  StackedBarChart,
  Stat,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  WidgetGrid,
  widgetSpan,
  icons,
} from '@reach/ui';
import type { JSX } from 'react';

import { Loaded, type Loadable } from '../load';
import { amount, longDate, shortDate } from '../words';
import { Nudge, type NudgeData, type NudgeProps } from './nudge';
import { t as tr } from '../i18n';
import { Header } from '../frame';
import { Suggestions, type Suggestion } from '../suggestions';

/**
 * Insights (T27, PRD §14.2): time off and attendance across the company for
 * HR, or a manager's reports, on one page read top to bottom: the trends
 * month by month beside who would lose days, every team in one table, and
 * last what changed this month with the press that acts on each point
 * (`Suggestions`).
 *
 * Every number is Time Off's; the sentences are written from them (templated
 * until the assistant writes them). Every point links to the people behind
 * it (`?point=`), drawn beside it. **A group smaller than the cohort minimum
 * is never described**: small teams are left out of the per-team figures,
 * and sick leave appears only as a total for a group at or above it.
 */

type PointKind = 'unbooked' | 'no_break' | 'missed_clock_outs' | 'overtime';

export interface InsightsData {
  /** The point whose people are open beside it. */
  readonly point: string | null;
  readonly asOf: string;
  readonly scope: 'company' | 'team';
  readonly cohortMinimum: number;
  readonly points: readonly {
    readonly kind: PointKind;
    readonly figure: string;
    readonly text: string;
    /** A model wrote `text` (TOF-097 on the assistant's writer). */
    readonly ai?: boolean;
    readonly sources: readonly string[];
    /** How many people are behind it. */
    readonly people: number;
  }[];
  readonly months: readonly {
    readonly month: string;
    readonly vacation: string;
    readonly personal: string;
    readonly sick: string | null;
    readonly missedClockOuts: number;
    readonly overtimeMinutes: number;
  }[];
  readonly teams: readonly {
    readonly team: string;
    readonly teamName: string | null;
    readonly people: number;
    readonly daysTaken: string;
    readonly overtimeMinutes: number;
    readonly left: string;
  }[];
  readonly hiddenTeams: number;
  /** Everyone the insights are over. */
  readonly headcount: number;
  /** Days left to book, everyone's together. */
  readonly unbooked: string;
  /** Who would lose days at the year end, most first: a page of them (`?shown=`). */
  readonly losing: readonly InsightPerson[];
  readonly losingCount: number;
  /** The people behind the open point, a page of them. */
  readonly behind: readonly InsightPerson[];
  /** T28's dialog, open (`?nudge=no_break`) with who it reaches and one message. */
  readonly nudge?: NudgeData | null;
}

interface InsightPerson {
  readonly personId: string;
  readonly displayName: string;
  readonly teamName: string | null;
  readonly left: string;
  readonly losesAtYearEnd: string;
  readonly lastDayOff: string | null;
}

export interface InsightsProps {
  readonly load: Loadable<InsightsData>;
  /** Another state in the address: the nudge opened or closed, what it includes. */
  readonly onAsk?: (patch: Readonly<Record<string, string | null>>) => void;
  /** T28's send: each person their own message. */
  readonly onSendNudges?: NudgeProps['onSend'];
}

const body =
  'flex flex-col gap-6 @min-[60rem]/insights:grid @min-[60rem]/insights:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] @min-[60rem]/insights:items-start';

const monthShort = (month: string): string =>
  dateFormat({ month: 'short', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
const monthLong = (month: string): string =>
  dateFormat({ month: 'long', timeZone: 'UTC' }).format(new Date(`${month}-01T00:00:00Z`));
const n = (s: string): number => Number(s);
const people = (count: number): string =>
  tr(
    'insights.insights.people',
    { one: '{{count}} person', other: '{{count}} people' },
    { count: count },
  );
const hoursOf = (minutes: number): string =>
  tr('insights.insights.h', '{{round}}h', { round: formatNumber(Math.round(minutes / 60)) });

export function Insights({ load, onAsk, onSendNudges }: InsightsProps): JSX.Element {
  if (load.status === 'loading') return <InsightsSkeleton />;
  return (
    <div className="@container/insights flex flex-col gap-6">
      {load.status === 'error' ? (
        <Header
          fallback={{
            title: tr('insights.insights.insights', 'Insights'),
            description: tr(
              'insights.insights.description',
              'What changed, time taken, attendance and balances across your people',
            ),
          }}
        />
      ) : null}
      <Loaded load={load} what={tr('insights.insights.the_insights', 'the insights')}>
        {(data) => (
          <>
            <Header
              fallback={{
                title: tr('insights.insights.insights', 'Insights'),
                description: tr(
                  'insights.insights.description',
                  'What changed, time taken, attendance and balances across your people',
                ),
              }}
            />
            <p className="-mt-2 text-sm text-fg-muted">
              {data.scope === 'company'
                ? tr(
                    'insights.insights.across_the_company_as_of',
                    'Across the company · {{people}} · as of {{longDate}}',
                    { people: people(data.headcount), longDate: longDate(data.asOf) },
                  )
                : tr(
                    'insights.insights.for_your_team_as_of',
                    'Your team · {{people}} · as of {{longDate}}',
                    { people: people(data.headcount), longDate: longDate(data.asOf) },
                  )}
            </p>
            {/* One page, read top to bottom, one width throughout: the figures, the trends, every team beside who would lose days, then what to do about it. */}
            <WidgetGrid size="sm" fill>
              <Stat
                label={tr('insights.insights.unbooked_days', 'Unbooked days')}
                href="/time-off/calendar/year"
                value={amount(data.unbooked)}
              />
              <Stat
                label={tr('insights.insights.would_lose_some', 'Would lose some')}
                value={formatNumber(data.losingCount)}
              />
            </WidgetGrid>
            <Trends data={data} />
            <WidgetGrid>
              <ByTeam data={data} />
              <Losing data={data} />
            </WidgetGrid>
            <WhatChanged data={data} />
            <p className="text-xs text-fg-muted">
              {data.hiddenTeams === 0
                ? tr(
                    'insights.insights.groups_under_people_are_never_described',
                    'Groups under {{cohortMinimum}} people are never described, and sick leave is only ever a total for a group that size or larger.',
                    { cohortMinimum: data.cohortMinimum },
                  )
                : tr(
                    'insights.insights.groups_never_described_teams_left_out',
                    {
                      one: 'Groups under {{cohortMinimum}} people are never described, and sick leave is only ever a total for a group that size or larger. {{count}} smaller team is left out of the per-team figures.',
                      other:
                        'Groups under {{cohortMinimum}} people are never described, and sick leave is only ever a total for a group that size or larger. {{count}} smaller teams are left out of the per-team figures.',
                    },
                    { cohortMinimum: data.cohortMinimum, count: data.hiddenTeams },
                  )}
            </p>
            {data.nudge === null || data.nudge === undefined ? null : (
              <Nudge
                nudge={data.nudge}
                onAsk={onAsk}
                onSend={onSendNudges}
                onClose={() => onAsk?.({ nudge: null })}
              />
            )}
          </>
        )}
      </Loaded>
    </div>
  );
}

/* ---------------------------------------------------------- what changed -- */

/** What a point asks for: its name, its press, and where the press goes. */
function pointSuggestion(p: InsightsData['points'][number]): Suggestion {
  // A bare count gets its thousands marked; a figure with its unit comes written.
  const figure = /^\d+(\.\d+)?$/.test(p.figure) ? amount(p.figure) : p.figure;
  const base = { id: `insight:${p.kind}:${p.figure}`, figure, detail: p.text };
  switch (p.kind) {
    case 'unbooked':
      return {
        ...base,
        kind: 'problem',
        title: tr(
          'insights.insights.suggest_unbooked',
          {
            one: '{{count}} person would lose days at the year end',
            other: '{{count}} people would lose days at the year end',
          },
          { count: p.people },
        ),
        action: tr('insights.insights.see_the_2', 'See the {{length}}', {
          length: String(p.people),
        }),
        href: `/time-off/insights?point=unbooked#${WHAT_CHANGED}`,
      };
    case 'no_break':
      return {
        ...base,
        kind: 'problem',
        title: tr(
          'insights.insights.suggest_no_break',
          {
            one: '{{count}} person has gone without a day off',
            other: '{{count}} people have gone without a day off',
          },
          { count: p.people },
        ),
        action: tr('insights.insights.nudge_the', 'Nudge the {{length}}', {
          length: String(p.people),
        }),
        href: `/time-off/insights?point=no_break&nudge=no_break#${WHAT_CHANGED}`,
      };
    case 'missed_clock_outs':
      return {
        ...base,
        kind: 'gain',
        title: tr('insights.insights.suggest_missed_clock_outs', 'Missed clock-outs this month'),
        action: tr('insights.insights.open_exceptions', 'Open exceptions'),
        href: '/time-off/attendance/exceptions',
      };
    case 'overtime':
      return {
        ...base,
        kind: 'gain',
        title: tr('insights.insights.suggest_overtime', 'Overtime this month'),
        action: tr('insights.insights.review_overtime', 'Review overtime'),
        href: '/time-off/attendance/requests',
      };
  }
}

/** The card's id: a point's link names it, so the page lands on it. */
const WHAT_CHANGED = 'what-changed';

function WhatChanged({ data }: { readonly data: InsightsData }): JSX.Element {
  const month = data.asOf.slice(0, 7);
  const open = data.points.find((p) => p.kind === data.point && p.people > 0);
  return (
    // The people behind a point open beside it; until then the points have the width.
    <WidgetGrid>
      <Suggestions
        id={WHAT_CHANGED}
        className={widgetSpan(open === undefined ? 4 : 2)}
        title={tr(
          'insights.insights.in',
          { one: '{{monthLong}} in {{count}} point', other: '{{monthLong}} in {{count}} points' },
          { count: data.points.length, monthLong: monthLong(month) },
        )}
        ai={data.points.some((p) => p.ai === true)}
        items={data.points.map(pointSuggestion)}
        {...(data.points.length === 0
          ? {
              lead: tr(
                'insights.insights.nothing_changed_worth_saying_this_month',
                'Nothing changed worth saying this month.',
              ),
            }
          : {})}
        note={tr(
          'insights.insights.written_from_time_offs_own_numbers',
          'Written from Time Off’s own numbers. Each point links to the people behind it.',
        )}
      />
      {open === undefined ? null : <Behind data={data} point={open} />}
    </WidgetGrid>
  );
}

/** The people behind a point, with what it says about each. */
function Behind({
  data,
  point,
}: {
  readonly data: InsightsData;
  readonly point: InsightsData['points'][number];
}): JSX.Element {
  const who = data.behind;
  return (
    <PageSection
      title={
        point.kind === 'unbooked'
          ? tr('insights.insights.who_would_lose_days_2', 'Who would lose days')
          : tr('insights.insights.no_day_off_since', 'No day off since')
      }
      description={people(point.people)}
      className={widgetSpan(2)}
      actions={
        point.kind === 'no_break' ? (
          <Button asChild size="sm" variant="primary">
            <a href={`/time-off/insights?point=no_break&nudge=no_break`}>
              {tr('insights.insights.nudge_the', 'Nudge the {{length}}', {
                length: String(point.people),
              })}
            </a>
          </Button>
        ) : undefined
      }
      surface
    >
      <List aria-label={tr('insights.insights.the_people_behind_it', 'The people behind it')}>
        {who.map((p) => (
          <ListItem
            key={p.personId}
            leading={<Avatar name={p.displayName} />}
            description={
              point.kind === 'unbooked'
                ? tr(
                    'insights.insights.of_days_lost_at_the_year',
                    '{{losesAtYearEnd}} of {{left}} days lost at the year end',
                    { losesAtYearEnd: amount(p.losesAtYearEnd), left: amount(p.left) },
                  )
                : p.lastDayOff === null
                  ? tr('insights.insights.no_day_off_this_year', 'No day off this year')
                  : tr('insights.insights.last_day_off', 'Last day off {{lastDayOff}}', {
                      lastDayOff: shortDate(p.lastDayOff),
                    })
            }
            meta={p.teamName ?? undefined}
          >
            {p.displayName}
          </ListItem>
        ))}
      </List>
      <ShowMore data={data} shown={who.length} of={point.people} />
    </PageSection>
  );
}

/** More of a list of people than the page was sent, asked for in the address. */
function ShowMore({
  data,
  shown,
  of,
}: {
  readonly data: InsightsData;
  readonly shown: number;
  readonly of: number;
}): JSX.Element | null {
  if (shown >= of) return null;
  const point = data.point === null ? '' : `point=${data.point}&`;
  return (
    <Button asChild size="sm" variant="ghost">
      <a href={`/time-off/insights?${point}shown=${String(shown + 50)}`}>
        {tr('insights.insights.show_more', 'Show {{count}} more', {
          count: Math.min(50, of - shown),
        })}
      </a>
    </Button>
  );
}

function DaysTaken({ data }: { readonly data: InsightsData }): JSX.Element {
  const sick = data.months.every((m) => m.sick !== null);
  const year = data.months.filter((m) => m.month.startsWith(data.asOf.slice(0, 4)));
  const total = year.reduce(
    (t, m) => t + n(m.vacation) + n(m.personal) + (m.sick === null ? 0 : n(m.sick)),
    0,
  );
  return (
    <ChartCard
      className={widgetSpan(4)}
      title={tr('insights.insights.days_taken_by_month', 'Days taken by month')}
      value={amount(total.toFixed(3))}
      action={
        <Button asChild size="sm" variant="ghost" endIcon={<icons.forward aria-hidden />}>
          <a href="/time-off/calendar/month">
            {tr('insights.insights.team_calendar', 'Team calendar')}
          </a>
        </Button>
      }
      description={tr('insights.insights.the_last_months', 'The last {{length}} months', {
        length: String(data.months.length),
      })}
    >
      <StackedBarChart
        label={tr('insights.insights.days_taken_by_month', 'Days taken by month')}
        categories={data.months.map((m) => monthShort(m.month))}
        series={[
          {
            label: tr('insights.insights.vacation', 'Vacation'),
            tone: 'chart-1',
            values: data.months.map((m) => n(m.vacation)),
          },
          {
            label: tr('insights.insights.personal', 'Personal'),
            tone: 'chart-2',
            values: data.months.map((m) => n(m.personal)),
          },
          ...(sick
            ? [
                {
                  label: tr('insights.insights.sick', 'Sick'),
                  tone: 'chart-3' as const,
                  values: data.months.map((m) => n(m.sick ?? '0')),
                },
              ]
            : []),
        ]}
        height={160}
      />
    </ChartCard>
  );
}

/* -------------------------------------------------------------- trends -- */

/** What moved, month by month: each chart with its figure and the page that acts on it. */
function Trends({ data }: { readonly data: InsightsData }): JSX.Element {
  const now = data.months.at(-1);
  return (
    <PageSection title={tr('insights.insights.month_by_month', 'Month by month')}>
      <WidgetGrid>
        <DaysTaken data={data} />
        <ChartCard
          className={widgetSpan(2)}
          title={tr('insights.insights.missed_clock_outs_by_month', 'Missed clock-outs by month')}
          value={formatNumber(now?.missedClockOuts ?? 0)}
          action={
            <Button asChild size="sm" variant="ghost" endIcon={<icons.forward aria-hidden />}>
              <a href="/time-off/attendance/exceptions">
                {tr('insights.insights.exceptions', 'Exceptions')}
              </a>
            </Button>
          }
          description={tr('insights.insights.this_month_so_far', 'This month so far')}
        >
          <BarChart
            label={tr('insights.insights.missed_clock_outs_by_month', 'Missed clock-outs by month')}
            data={data.months.map((m) => ({
              label: monthShort(m.month),
              value: m.missedClockOuts,
            }))}
            tone="chart-4"
            height={140}
          />
        </ChartCard>
        <ChartCard
          className={widgetSpan(2)}
          title={tr('insights.insights.overtime_by_month', 'Overtime by month')}
          value={hoursOf(now?.overtimeMinutes ?? 0)}
          action={
            <Button asChild size="sm" variant="ghost" endIcon={<icons.forward aria-hidden />}>
              <a href="/time-off/attendance/timesheet">
                {tr('insights.insights.timesheets', 'Timesheets')}
              </a>
            </Button>
          }
          description={tr('insights.insights.this_month_so_far', 'This month so far')}
        >
          <BarChart
            label={tr('insights.insights.overtime_hours_by_month', 'Overtime hours by month')}
            data={data.months.map((m) => ({
              label: monthShort(m.month),
              value: Math.round(m.overtimeMinutes / 60),
            }))}
            tone="chart-5"
            format={(v) => tr('insights.insights.h_2', '{{v}}h', { v: formatNumber(v) })}
            height={140}
          />
        </ChartCard>
      </WidgetGrid>
    </PageSection>
  );
}

/** Who would lose days at the year end if nothing more is booked, most first. */
function Losing({ data }: { readonly data: InsightsData }): JSX.Element {
  const losing = data.losing;
  return (
    <PageSection
      title={tr('insights.insights.who_would_lose_days_2', 'Who would lose days')}
      description={tr(
        'insights.insights.above_the_carry_over_at_the',
        'Above the carry-over at the year end, if nothing more is booked',
      )}
      className={widgetSpan(2)}
      surface
    >
      {data.losingCount === 0 ? (
        <p className="text-sm text-fg-muted">
          {tr(
            'insights.insights.nobody_would_lose_days_at_the',
            'Nobody would lose days at the year end.',
          )}
        </p>
      ) : (
        <List aria-label={tr('insights.insights.who_would_lose_days_2', 'Who would lose days')}>
          {losing.map((p) => (
            <ListItem
              key={p.personId}
              leading={<Avatar name={p.displayName} />}
              description={tr('insights.insights.days_left', '{{left}} days left', {
                left: amount(p.left),
              })}
              meta={p.teamName ?? undefined}
              trailing={<Badge size="sm" tone="warning">{`−${amount(p.losesAtYearEnd)}`}</Badge>}
            >
              {p.displayName}
            </ListItem>
          ))}
        </List>
      )}
      <ShowMore data={data} shown={losing.length} of={data.losingCount} />
    </PageSection>
  );
}

/** Every team once, with all it has to say: one table where there were three. */
function ByTeam({ data }: { readonly data: InsightsData }): JSX.Element {
  const label = tr('insights.insights.by_team', 'By team');
  return (
    <PageSection
      title={label}
      description={tr(
        'insights.insights.by_team_description',
        'Days taken, overtime and days left, team by team',
      )}
      className={widgetSpan(2)}
      surface
    >
      {data.teams.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {tr(
            'insights.insights.no_team_is_large_enough_to',
            'No team is large enough to describe on its own.',
          )}
        </p>
      ) : (
        <Table aria-label={label}>
          <TableHeader>
            <TableRow>
              <TableHead>{tr('insights.insights.team', 'Team')}</TableHead>
              <TableHead className="text-end">
                {tr('insights.insights.people_2', 'People')}
              </TableHead>
              <TableHead className="text-end">
                {tr('insights.insights.days_taken', 'Days taken')}
              </TableHead>
              <TableHead className="text-end">
                {tr('insights.insights.overtime', 'Overtime')}
              </TableHead>
              <TableHead className="text-end">
                {tr('insights.insights.days_left_title', 'Days left')}
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {data.teams.map((t) => (
              <TableRow key={t.team}>
                <TableCell className="font-semibold">
                  {t.teamName ?? tr('insights.insights.no_team', 'No team')}
                </TableCell>
                <TableCell className="text-end tabular-nums">{formatNumber(t.people)}</TableCell>
                <TableCell className="text-end tabular-nums">{amount(t.daysTaken)}</TableCell>
                <TableCell className="text-end tabular-nums">
                  {hoursOf(t.overtimeMinutes)}
                </TableCell>
                <TableCell className="text-end tabular-nums">{amount(t.left)}</TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </PageSection>
  );
}

/** The page while it loads: the header, the summary card and the chart beside it. */
export function InsightsSkeleton(): JSX.Element {
  return (
    <div className="@container/insights flex flex-col gap-6">
      <Header
        fallback={{
          title: tr('insights.insights.insights', 'Insights'),
          description: tr(
            'insights.insights.description',
            'What changed, time taken, attendance and balances across your people',
          ),
        }}
      />
      <div role="status" className={body}>
        <span className="sr-only">
          {tr('insights.insights.loading_the_insights', 'Loading the insights')}
        </span>
        <Skeleton className="h-96 rounded-lg" />
        <Skeleton className="h-72 rounded-lg" />
      </div>
    </div>
  );
}
