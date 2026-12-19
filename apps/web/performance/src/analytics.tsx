import {
  AssistantComposer,
  AssistantSuggestion,
  AssistantSuggestions,
  Badge,
  BarChart,
  Button,
  ChartCard,
  EmptyState,
  HorizontalBarChart,
  Progress,
  Stat,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TrendChart,
  icons,
  staggerStyle,
  useArrival,
  WidgetGrid,
  widgetSpan,
} from '@reach/ui';
import { useState, type CSSProperties, type JSX } from 'react';

import { Refusal, day, kindLabel, useAct } from './shared';
import { Suggestions, type Suggestion } from './suggestions';
import type { ScreenProps } from './types';
import { t as tr } from './i18n';

/**
 * Analytics (PRD §18; design PF7 v3): one page for a cycle. The figures first,
 * each against the cycle before it; then every chart two to a row: who has
 * submitted, the scores, how raters compare, fairness, and the trend. A chart
 * can be asked for in words and kept, and a kept chart is drawn again from
 * today's answers. What stands out in the numbers is said at the window's
 * foot. No group smaller than the minimum is shown: its value reads "—".
 */

/** A chart's way on: where its figure is worked on. */
function Go({ href, children }: { readonly href: string; readonly children: string }): JSX.Element {
  return (
    <Button asChild size="sm" variant="ghost" endIcon={<icons.forward aria-hidden />}>
      <a href={href}>{children}</a>
    </Button>
  );
}

interface Metric {
  readonly label: string;
  readonly value: number | null;
  readonly n: number;
}

interface Plan {
  readonly title: string;
  readonly chart: string;
  readonly metric?: string;
}

export interface AnalyticsData {
  readonly tab: string;
  readonly cycles: readonly { readonly id: string; readonly name: string }[];
  readonly cycleId: string | null;
  readonly cohort: number;
  readonly empty?: boolean;
  readonly tiles?: {
    readonly completion: number;
    readonly byKind: Readonly<Record<string, number>>;
    readonly onTime: number | null;
    readonly average: number | null;
    readonly acknowledged: number;
    readonly released: number;
    readonly overdue?: number;
  };
  readonly byDepartment?: readonly Metric[];
  readonly distribution?: readonly {
    readonly label: string;
    readonly value: number;
    readonly count: number;
  }[];
  readonly perDay?: readonly { readonly day: string; readonly count: number }[];
  readonly company?: number | null;
  readonly raters?: readonly {
    readonly name: string;
    readonly average: number | null;
    readonly count: number;
    readonly spread: readonly number[];
  }[];
  readonly hiddenRaters?: number;
  readonly trend?: readonly {
    readonly cycle: string;
    readonly average: number | null;
    readonly onTime: number | null;
  }[];
  readonly prefill?: readonly Metric[];
  readonly hidden?: readonly { readonly title: string; readonly detail: string }[];
  readonly saved?: readonly {
    readonly id: string;
    readonly title: string;
    readonly plan: unknown;
    readonly data?: readonly Metric[];
  }[];
}

const pct = (v: number | null | undefined): string =>
  v === null || v === undefined ? '—' : `${String(v)}%`;
const shown = (rows: readonly Metric[]): { label: string; value: number }[] =>
  rows.filter((r) => r.value !== null).map((r) => ({ label: r.label, value: r.value ?? 0 }));
const signed = (v: number, digits = 2): string =>
  `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(digits)}`;

const known = (m: Metric | undefined): m is Metric & { readonly value: number } =>
  m !== undefined && m.value !== null;

/** How far a rater's average sits from the company's before it is worth saying. */
const APART = 0.5;
/** How far an average moves between cycles, or between two groups, before it is worth saying. */
const MOVED = 0.3;

/** Each view of one cycle's analytics, as Performance answers it; any may be missing (not allowed). */
export type CycleAnalyticsData = Partial<
  Record<'cycle' | 'raters' | 'fairness' | 'trends' | 'ask', AnalyticsData>
>;

/** This cycle and the one before it on the trend, by the order Performance lists them in. */
function against(views: CycleAnalyticsData): {
  readonly now: NonNullable<AnalyticsData['trend']>[number] | undefined;
  readonly before: NonNullable<AnalyticsData['trend']>[number] | undefined;
} {
  const from = views.trends;
  const at = from?.cycles.findIndex((c) => c.id === from.cycleId) ?? -1;
  const named = (i: number): NonNullable<AnalyticsData['trend']>[number] | undefined =>
    from?.trend?.find((t) => t.cycle === from.cycles[i]?.name);
  // Newest first, so the cycle before this one is the next in the list.
  return at < 0 ? { now: undefined, before: undefined } : { now: named(at), before: named(at + 1) };
}

/**
 * What stands out in a cycle's numbers, most pressing first. Every figure is
 * Performance's; these only pick which to say and where each is worked on.
 */
export function insightsOf(id: string, views: CycleAnalyticsData): Suggestion[] {
  const cycle = `/performance/cycles/${id}`;
  const calibration = `/performance/calibration?cycle=${id}`;
  const tiles = views.cycle?.tiles;
  const kinds = Object.entries(tiles?.byKind ?? {}).toSorted(([, a], [, b]) => a - b);
  const departments = shown(views.cycle?.byDepartment ?? []).toSorted((a, b) => a.value - b.value);
  const company = views.raters?.company ?? null;
  const { now, before } = against(views);
  const [used, without] = views.fairness?.prefill ?? [];
  const out: Suggestion[] = [];
  if (tiles !== undefined && (tiles.overdue ?? 0) > 0)
    out.push({
      id: `overdue:${id}:${String(tiles.overdue)}`,
      title: tr(
        'analytics.insight_overdue',
        { one: '{{count}} review is overdue', other: '{{count}} reviews are overdue' },
        { count: tiles.overdue ?? 0 },
      ),
      ...(kinds[0] === undefined
        ? {}
        : {
            detail: tr(
              'analytics.insight_overdue_detail',
              '{{kind}} is furthest behind, at {{value}}% submitted.',
              { kind: kindLabel(kinds[0][0]), value: String(kinds[0][1]) },
            ),
          }),
      action: tr('analytics.chase', 'Chase'),
      href: cycle,
    });
  const [last] = departments;
  if (last !== undefined && departments.length > 1 && tiles !== undefined)
    out.push({
      id: `department:${id}:${last.label}`,
      title: tr(
        'analytics.insight_department',
        '{{department}} is furthest behind on self reviews, at {{value}}%',
        { department: last.label, value: String(Math.round(last.value)) },
      ),
      detail: tr('analytics.insight_department_detail', 'The company is at {{value}}%.', {
        value: String(tiles.byKind['self'] ?? tiles.completion),
      }),
      action: tr('analytics.chase', 'Chase'),
      href: cycle,
    });
  for (const r of views.raters?.raters ?? []) {
    if (r.average === null || company === null || Math.abs(r.average - company) < APART) continue;
    out.push({
      id: `rater:${id}:${r.name}`,
      title:
        r.average > company
          ? tr('analytics.insight_rater_above', '{{name}} scores {{by}} above the company', {
              name: r.name,
              by: (r.average - company).toFixed(2),
            })
          : tr('analytics.insight_rater_below', '{{name}} scores {{by}} below the company', {
              name: r.name,
              by: (company - r.average).toFixed(2),
            }),
      detail: tr(
        'analytics.insight_rater_detail',
        { one: 'Over {{count}} manager review.', other: 'Over {{count}} manager reviews.' },
        { count: r.count },
      ),
      action: tr('analytics.calibrate', 'Calibrate'),
      href: calibration,
    });
  }
  if (
    now?.average !== null &&
    now?.average !== undefined &&
    before?.average !== null &&
    before?.average !== undefined &&
    Math.abs(now.average - before.average) >= MOVED
  )
    out.push({
      id: `moved:${id}`,
      title:
        now.average > before.average
          ? tr(
              'analytics.insight_moved_up',
              'The average score is {{by}} higher than in {{cycle}}',
              {
                by: (now.average - before.average).toFixed(2),
                cycle: before.cycle,
              },
            )
          : tr(
              'analytics.insight_moved_down',
              'The average score is {{by}} lower than in {{cycle}}',
              {
                by: (before.average - now.average).toFixed(2),
                cycle: before.cycle,
              },
            ),
      action: tr('analytics.calibrate', 'Calibrate'),
      href: calibration,
    });
  if (known(used) && known(without) && Math.abs(used.value - without.value) >= MOVED)
    out.push({
      id: `prefill:${id}`,
      title:
        used.value > without.value
          ? tr(
              'analytics.insight_prefill_higher',
              'Reviews started from a prefill score {{by}} higher than those written without',
              { by: (used.value - without.value).toFixed(2) },
            )
          : tr(
              'analytics.insight_prefill_lower',
              'Reviews started from a prefill score {{by}} lower than those written without',
              { by: (without.value - used.value).toFixed(2) },
            ),
      detail: tr(
        'analytics.insight_prefill_detail',
        '{{used}} with a prefill, {{without}} without.',
        { used: String(used.n), without: String(without.n) },
      ),
    });
  return out;
}

/** A line where a chart would be, when there is not enough to draw. */
function Nothing({ children }: { readonly children: string }): JSX.Element {
  return <p className="text-sm text-fg-muted">{children}</p>;
}

const SPREAD = ['chart-5', 'chart-4', 'chart-3', 'chart-2', 'chart-1'] as const;

/**
 * A cycle's analytics on its own page. A draft has none: analytics answers
 * for the latest launched cycle when asked about one, so a view about another
 * cycle is not shown.
 */
export function CycleAnalytics({
  id,
  views,
  ...props
}: ScreenProps<unknown> & {
  readonly id: string;
  readonly views: CycleAnalyticsData;
}): JSX.Element {
  const act = useAct(props);
  const arrive = useArrival();
  const [question, setQuestion] = useState('');
  const [asked, setAsked] = useState<string | null>(null);
  const [answer, setAnswer] = useState<{
    plan: Plan;
    data: readonly Metric[];
    insights: readonly string[];
  } | null>(null);
  const first = views.cycle ?? views.raters;
  if (first === undefined)
    return (
      <EmptyState
        icon={<icons.analytics aria-hidden />}
        title={tr('analytics.analytics_arent_open_to_you', 'Analytics aren’t open to you')}
        description={tr(
          'analytics.they_are_for_hr_and_calibrators',
          'They are for HR and calibrators.',
        )}
      />
    );
  if (first.empty === true || first.cycleId !== id)
    return (
      <EmptyState
        icon={<icons.analytics aria-hidden />}
        title={tr('analytics.nothing_to_measure_yet', 'Nothing to measure yet')}
        description={tr(
          'analytics.numbers_appear_once_this_cycle_has',
          'Numbers appear once this cycle has launched and reviews are written.',
        )}
      />
    );
  const cycle = `/performance/cycles/${id}`;
  const calibration = `/performance/calibration?cycle=${id}`;
  const { tiles, distribution = [], perDay = [], byDepartment = [] } = views.cycle ?? {};
  const { now, before } = against(views);
  const company = views.raters?.company ?? null;
  const trend = views.trends?.trend ?? [];
  const [used, without] = views.fairness?.prefill ?? [];
  // Charts arrive one after another, in reading order.
  let nth = 0;
  const card = (span: 2 | 4): { className: string; style?: CSSProperties } => {
    const a = arrive(nth);
    nth += 1;
    return {
      className: [widgetSpan(span), a.className].filter(Boolean).join(' '),
      ...(a.style === undefined ? {} : { style: a.style }),
    };
  };
  /** A figure's move since the cycle before, for a `Stat`. */
  const since = (
    a: number | null | undefined,
    b: number | null | undefined,
    digits: number,
  ): Partial<Parameters<typeof Stat>[0]> =>
    a === null || a === undefined || b === null || b === undefined || before === undefined
      ? {}
      : {
          delta: signed(a - b, digits),
          direction: a > b ? 'up' : a < b ? 'down' : 'flat',
          sentiment: 'neutral',
          deltaLabel: tr('analytics.since_cycle', 'since {{cycle}}', { cycle: before.cycle }),
        };
  const ask = (words: string): void => {
    setAsked(words);
    void act.call('AskPerformanceChart', { input: { question: words, cycleId: id } }).then((d) => {
      setAsked(null);
      if (d.ok) setAnswer(d.data as NonNullable<typeof answer>);
    });
  };
  const format = (plan: Plan | null): ((v: number) => string) =>
    plan?.metric === 'score'
      ? (v) => v.toFixed(2)
      : plan?.metric === 'submitted'
        ? (v) => String(v)
        : (v) => `${String(Math.round(v))}%`;
  const drawn = (plan: Plan | null, title: string, data: readonly Metric[]): JSX.Element =>
    shown(data).length === 0 ? (
      <Nothing>
        {tr('analytics.no_group_is_large_enough_to', 'No group is large enough to show.')}
      </Nothing>
    ) : plan?.chart === 'columns' ? (
      <BarChart label={title} showValues format={format(plan)} data={shown(data)} />
    ) : (
      <HorizontalBarChart label={title} showValues format={format(plan)} data={shown(data)} />
    );
  const STARTERS = [
    tr(
      'analytics.which_departments_are_furthest_behind_on',
      'Which departments are furthest behind on self reviews?',
    ),
    tr('analytics.starter_score_by_manager', 'Average score by manager'),
    tr('analytics.starter_on_time_by_department', 'Who submits on time, by department?'),
    tr('analytics.starter_submitted_by_kind', 'How many reviews are in, by kind?'),
  ];
  return (
    <div className="flex flex-col gap-5">
      <Refusal error={act.error} />
      {tiles === undefined ? null : (
        <WidgetGrid size="sm" fill>
          {[
            <Stat
              key="submitted"
              label={tr('analytics.submitted', 'Submitted')}
              href={cycle}
              icon={<icons.success aria-hidden />}
              tone="chart-1"
              value={pct(tiles.completion)}
              description={tr(
                'analytics.of_every_review_in_the_cycle',
                'Of every review in the cycle',
              )}
            />,
            <Stat
              key="on-time"
              label={tr('analytics.on_time', 'On time')}
              href={cycle}
              icon={<icons.scheduled aria-hidden />}
              tone="chart-2"
              value={pct(tiles.onTime)}
              description={tr('analytics.of_those_submitted', 'Of those submitted')}
              {...since(tiles.onTime, before?.onTime, 0)}
            />,
            <Stat
              key="overdue"
              label={tr('analytics.overdue', 'Overdue')}
              href={cycle}
              icon={<icons.warning aria-hidden />}
              tone="chart-5"
              value={String(tiles.overdue ?? 0)}
              description={tr('analytics.reviews_past_their_date', 'Reviews past their date')}
              {...((tiles.overdue ?? 0) > 0 ? { sentiment: 'negative' as const } : {})}
            />,
            <Stat
              key="average"
              label={tr('analytics.average_score', 'Average score')}
              href={calibration}
              icon={<icons.analytics aria-hidden />}
              tone="chart-3"
              value={tiles.average === null ? '—' : tiles.average.toFixed(2)}
              description={tr('analytics.manager_reviews', 'Manager reviews')}
              {...since(now?.average ?? tiles.average, before?.average, 2)}
            />,
            <Stat
              key="released"
              label={tr('analytics.released', 'Released')}
              href={cycle}
              icon={<icons.document aria-hidden />}
              tone="chart-4"
              value={String(tiles.released)}
              description={tr('analytics.acknowledged', '{{acknowledged}} acknowledged', {
                acknowledged: String(tiles.acknowledged),
              })}
            />,
          ].map((stat, i) => (
            <div
              key={stat.key}
              className="motion-safe:animate-arrive"
              style={staggerStyle(i, 'animation')}
            >
              {stat}
            </div>
          ))}
        </WidgetGrid>
      )}
      <WidgetGrid>
        {tiles === undefined ? null : (
          <>
            <ChartCard
              {...card(2)}
              title={tr('analytics.submitted_by_kind', 'Submitted, by kind')}
              action={<Go href={cycle}>{tr('analytics.chase', 'Chase')}</Go>}
            >
              <HorizontalBarChart
                label={tr('analytics.submitted_by_kind_2', 'Submitted by kind')}
                showValues
                format={(v) => `${String(v)}%`}
                data={Object.entries(tiles.byKind).map(([k, v]) => ({
                  label: kindLabel(k),
                  value: v,
                }))}
              />
            </ChartCard>
            <ChartCard
              {...card(2)}
              title={tr('analytics.scores', 'Scores')}
              description={tr('analytics.people_at_each_score', 'People at each score')}
              action={<Go href={calibration}>{tr('analytics.calibrate', 'Calibrate')}</Go>}
            >
              <BarChart
                label={tr('analytics.people_by_score', 'People by score')}
                showValues
                data={distribution.map((d) => ({ label: d.label, value: d.count }))}
              />
            </ChartCard>
            <ChartCard
              {...card(2)}
              title={tr(
                'analytics.self_reviews_submitted_by_department',
                'Self reviews submitted, by department',
              )}
              action={<Go href={cycle}>{tr('analytics.chase', 'Chase')}</Go>}
            >
              {shown(byDepartment).length === 0 ? (
                <Nothing>
                  {tr(
                    'analytics.no_department_is_large_enough_to',
                    'No department is large enough to show.',
                  )}
                </Nothing>
              ) : (
                <HorizontalBarChart
                  label={tr('analytics.completion_by_department', 'Completion by department')}
                  showValues
                  sorted
                  format={(v) => `${String(Math.round(v))}%`}
                  data={shown(byDepartment)}
                />
              )}
            </ChartCard>
            <ChartCard
              {...card(2)}
              title={tr('analytics.submitted_each_day', 'Submitted each day')}
              action={<Go href={cycle}>{tr('analytics.open_the_cycle', 'Open the cycle')}</Go>}
            >
              {perDay.length < 2 ? (
                <Nothing>{tr('analytics.not_enough_days_yet', 'Not enough days yet.')}</Nothing>
              ) : (
                <TrendChart
                  label={tr('analytics.reviews_submitted_per_day', 'Reviews submitted per day')}
                  series={[
                    {
                      label: tr('analytics.submitted', 'Submitted'),
                      data: perDay.map((d) => ({ label: day(d.day), value: d.count })),
                    },
                  ]}
                />
              )}
            </ChartCard>
          </>
        )}
        {views.raters === undefined ? null : (
          <ChartCard
            {...card(4)}
            title={tr('analytics.raters', 'Raters')}
            description={
              company === null
                ? tr('analytics.how_each_manager_scores', 'How each manager scores')
                : tr(
                    'analytics.how_each_manager_scores_against',
                    'How each manager scores, against a company average of {{company}}',
                    { company: company.toFixed(2) },
                  )
            }
            action={<Go href={calibration}>{tr('analytics.calibrate', 'Calibrate')}</Go>}
          >
            {(views.raters.raters ?? []).length === 0 ? (
              <Nothing>
                {tr(
                  'analytics.no_rater_has_enough_reviews_to',
                  'No rater has enough reviews to show.',
                )}
              </Nothing>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>{tr('analytics.rater', 'Rater')}</TableHead>
                      <TableHead>{tr('analytics.reviews', 'Reviews')}</TableHead>
                      <TableHead>{tr('analytics.average', 'Average')}</TableHead>
                      <TableHead>
                        {tr('analytics.against_the_company', 'Against the company')}
                      </TableHead>
                      <TableHead className="min-w-40">{tr('analytics.spread', 'Spread')}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(views.raters.raters ?? []).map((r) => {
                      const apart =
                        r.average === null || company === null ? null : r.average - company;
                      return (
                        <TableRow key={r.name}>
                          <TableCell className="font-medium">{r.name}</TableCell>
                          <TableCell className="text-sm">{String(r.count)}</TableCell>
                          <TableCell className="text-sm">{r.average?.toFixed(2) ?? '—'}</TableCell>
                          <TableCell className="text-sm">
                            {apart === null ? (
                              '—'
                            ) : Math.abs(apart) >= APART ? (
                              <Badge size="sm" tone="warning">
                                {signed(apart)}
                              </Badge>
                            ) : (
                              signed(apart)
                            )}
                          </TableCell>
                          <TableCell>
                            <Progress
                              label={tr('analytics.spread_of', 'Scores {{name}} gave', {
                                name: r.name,
                              })}
                              max={Math.max(1, r.count)}
                              segments={r.spread.map((count, i) => ({
                                value: count,
                                label: `${distribution[i]?.label ?? String(i + 1)}: ${String(count)}`,
                                tone: SPREAD[i % SPREAD.length] ?? 'chart-1',
                              }))}
                            />
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
            {(views.raters.hiddenRaters ?? 0) > 0 ? (
              <p className="mt-2 text-sm text-fg-muted">
                {tr(
                  'analytics.raters_with_fewer_than_reviews_are',
                  '{{hiddenRaters}} raters with fewer than {{cohort}} reviews are not shown.',
                  {
                    hiddenRaters: String(views.raters.hiddenRaters),
                    cohort: String(views.raters.cohort),
                  },
                )}
              </p>
            ) : null}
          </ChartCard>
        )}
        {views.fairness === undefined ? null : (
          <>
            <ChartCard
              {...card(2)}
              title={tr('analytics.average_score_by_department', 'Average score, by department')}
              action={<Go href={calibration}>{tr('analytics.calibrate', 'Calibrate')}</Go>}
            >
              {shown(views.fairness.byDepartment ?? []).length === 0 ? (
                <Nothing>
                  {tr(
                    'analytics.no_department_is_large_enough_to',
                    'No department is large enough to show.',
                  )}
                </Nothing>
              ) : (
                <HorizontalBarChart
                  label={tr('analytics.score_by_department', 'Score by department')}
                  showValues
                  sorted
                  format={(v) => v.toFixed(2)}
                  data={shown(views.fairness.byDepartment ?? [])}
                />
              )}
            </ChartCard>
            <ChartCard
              {...card(2)}
              title={tr('analytics.with_and_without_a_prefill', 'With and without a prefill')}
              description={tr(
                'analytics.average_score_of_manager_reviews_started',
                'Average score of manager reviews Kithena started, beside those it did not',
              )}
            >
              {!known(used) && !known(without) ? (
                <Nothing>
                  {tr('analytics.no_group_is_large_enough_to', 'No group is large enough to show.')}
                </Nothing>
              ) : (
                <HorizontalBarChart
                  label={tr('analytics.score_with_and_without', 'Score with and without a prefill')}
                  showValues
                  format={(v) => v.toFixed(2)}
                  data={[
                    ...(!known(used)
                      ? []
                      : [
                          {
                            label: tr('analytics.prefill_used', 'Prefill used ({{n}})', {
                              n: String(used.n),
                            }),
                            value: used.value,
                          },
                        ]),
                    ...(!known(without)
                      ? []
                      : [
                          {
                            label: tr('analytics.written_without', 'Written without ({{n}})', {
                              n: String(without.n),
                            }),
                            value: without.value,
                          },
                        ]),
                  ]}
                />
              )}
            </ChartCard>
          </>
        )}
        {views.trends === undefined ? null : (
          <>
            <ChartCard
              {...card(2)}
              title={tr('analytics.average_score_across_cycles', 'Average score, across cycles')}
              action={
                <Go href="/performance/cycles">{tr('analytics.all_cycles', 'All cycles')}</Go>
              }
            >
              {trend.filter((t) => t.average !== null).length < 2 ? (
                <Nothing>
                  {tr('analytics.a_trend_needs_two_cycles', 'A trend needs two cycles.')}
                </Nothing>
              ) : (
                <TrendChart
                  label={tr('analytics.average_score_across_cycles_2', 'Average score by cycle')}
                  format={(v) => v.toFixed(2)}
                  series={[
                    {
                      label: tr('analytics.average_score', 'Average score'),
                      tone: 'chart-3',
                      data: trend
                        .filter((t) => t.average !== null)
                        .map((t) => ({ label: t.cycle, value: t.average ?? 0 })),
                    },
                  ]}
                />
              )}
            </ChartCard>
            <ChartCard
              {...card(2)}
              title={tr('analytics.on_time_across_cycles', 'On time, across cycles')}
              action={
                <Go href="/performance/cycles">{tr('analytics.all_cycles', 'All cycles')}</Go>
              }
            >
              {trend.filter((t) => t.onTime !== null).length < 2 ? (
                <Nothing>
                  {tr('analytics.a_trend_needs_two_cycles', 'A trend needs two cycles.')}
                </Nothing>
              ) : (
                <TrendChart
                  label={tr('analytics.on_time_share_by_cycle', 'On-time share by cycle')}
                  format={(v) => `${String(Math.round(v))}%`}
                  series={[
                    {
                      label: tr('analytics.on_time', 'On time'),
                      tone: 'chart-2',
                      data: trend
                        .filter((t) => t.onTime !== null)
                        .map((t) => ({ label: t.cycle, value: t.onTime ?? 0 })),
                    },
                  ]}
                />
              )}
            </ChartCard>
          </>
        )}
        {(views.ask?.saved ?? []).map((c) => (
          <ChartCard
            key={c.id}
            {...card(2)}
            title={c.title}
            action={
              <Button
                size="sm"
                variant="ghost"
                loading={act.pending}
                onClick={() => {
                  act.run('RemovePerformanceChart', { id: c.id });
                }}
              >
                {tr('analytics.remove', 'Remove')}
              </Button>
            }
          >
            {drawn(c.plan as Plan | null, c.title, c.data ?? [])}
          </ChartCard>
        ))}
        {answer === null ? null : (
          <ChartCard
            // Keyed by its title, so a new answer arrives rather than swaps.
            key={answer.plan.title}
            className={`${widgetSpan(4)} motion-safe:animate-arrive`}
            title={answer.plan.title}
            description={tr(
              'analytics.the_numbers_are_kithenas_ai_chose',
              'The numbers are Kithena’s; AI chose the chart and wrote the sentences.',
            )}
            action={
              <Button
                size="sm"
                variant="secondary"
                loading={act.pending}
                onClick={() => {
                  act.run(
                    'SavePerformanceChart',
                    { input: { title: answer.plan.title, plan: answer.plan } },
                    () => {
                      setAnswer(null);
                    },
                  );
                }}
              >
                {tr('analytics.keep_on_this_page', 'Keep on this page')}
              </Button>
            }
          >
            <div className="flex flex-col gap-3">
              {drawn(answer.plan, answer.plan.title, answer.data)}
              {answer.insights.map((i) => (
                <p key={i} className="text-sm">
                  {i}
                </p>
              ))}
            </div>
          </ChartCard>
        )}
        {views.ask === undefined ? null : (
          <ChartCard
            {...card(4)}
            title={tr('analytics.ask_for_a_chart', 'Ask for a chart')}
            description={tr(
              'analytics.in_your_own_words_kithena_picks',
              'In your own words. Kithena picks the chart and counts the numbers itself.',
            )}
          >
            <div className="flex flex-col gap-3">
              <AssistantSuggestions>
                {STARTERS.map((s) => (
                  <AssistantSuggestion
                    key={s}
                    disabled={asked !== null}
                    onClick={() => {
                      ask(s);
                    }}
                  >
                    {s}
                  </AssistantSuggestion>
                ))}
              </AssistantSuggestions>
              <AssistantComposer
                value={question}
                onValueChange={setQuestion}
                onSubmit={(words) => {
                  if (words.trim().length < 3) return;
                  setQuestion('');
                  ask(words.trim());
                }}
                placeholder={tr('analytics.ask_about_this_cycle', 'Ask about this cycle')}
                disclaimer={null}
              />
            </div>
          </ChartCard>
        )}
      </WidgetGrid>
      <p className="text-sm text-fg-muted">
        {[
          tr(
            'analytics.groups_smaller_than_are_hidden',
            'Groups smaller than {{cohort}} are hidden.',
            {
              cohort: String(first.cohort),
            },
          ),
          ...(views.fairness?.hidden ?? []).map((h) => `${h.title}. ${h.detail}`),
        ].join(' ')}
      </p>
      <Suggestions
        onNavigate={props.onNavigate}
        items={insightsOf(id, views)}
        working={
          asked === null
            ? undefined
            : { label: tr('analytics.choosing_a_chart', 'Choosing a chart'), detail: asked }
        }
      />
    </div>
  );
}
