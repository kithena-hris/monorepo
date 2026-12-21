import {
  Alert,
  Avatar,
  BarChart,
  Button,
  Card,
  DataTable,
  EmptyState,
  List,
  ListItem,
  Stat,
  Widget,
  WidgetGrid,
  WIDGET_LIMIT,
  icons,
  numberFormat,
  type DataColumn,
} from '@reach/ui';
import type { JSX, ReactNode } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import { Amount, Delta, Flags, StateBadge, To, day, major, monthName, monthShort } from './shared';
import { Suggestions, overviewSuggestions } from './suggestions';
import type { OverviewData, Row, RunsData, ScreenProps, Summary } from './types';

/**
 * P1, where payroll stands: the month somebody has to work on, what it comes
 * to, what stops it, and who moved. P2, every month. Every figure is
 * Payroll's own: nothing is added up here.
 */

const runPath = (month: string): string => `/payroll/runs/${month}`;

/** What happens next to a month, in a sentence. */
function nextStep(data: OverviewData): string {
  const { period, blocking } = data;
  switch (period.state) {
    case 'open':
      return blocking > 0
        ? t(
            'overview.next_fix',
            {
              one: '{{count}} employee has to be fixed before this run can be sent for approval.',
              other:
                '{{count}} employees have to be fixed before this run can be sent for approval.',
            },
            { count: blocking },
          )
        : t('overview.next_send', 'Check the figures, then send the run for approval.');
    case 'in_review':
      return t('overview.next_approve', 'Sent by {{name}}. It waits for an approver.', {
        name: period.submittedBy ?? t('overview.somebody', 'somebody'),
      });
    case 'approved':
      return t(
        'overview.next_pay',
        'Approved. Export the payments file, pay it, then mark the run as paid.',
      );
    case 'paid':
      return t('overview.next_done', 'Paid on {{date}}.', { date: day(period.paidOn) });
  }
}

/** One employee in a widget's list: their name, a line under it, a figure at the end. */
function Person({
  row,
  month,
  detail,
  end,
  onNavigate,
}: {
  readonly row: Row;
  readonly month: string;
  readonly detail: ReactNode;
  readonly end: ReactNode;
  readonly onNavigate: ScreenProps<unknown>['onNavigate'];
}): JSX.Element {
  return (
    <ListItem
      leading={<Avatar size="sm" name={row.name} src={row.photo} aria-hidden />}
      description={detail}
      trailing={end}
    >
      <To href={`${runPath(month)}/${row.personId}`} onNavigate={onNavigate}>
        {row.name}
      </To>
    </ListItem>
  );
}

function SeeAll({
  href,
  count,
  onNavigate,
}: {
  readonly href: string;
  readonly count: number;
  readonly onNavigate: ScreenProps<unknown>['onNavigate'];
}): JSX.Element | undefined {
  // Only when the list was cut: a widget of three says nothing about a fourth.
  return count <= WIDGET_LIMIT ? undefined : (
    <Button asChild size="sm" variant="ghost" endIcon={<icons.forward aria-hidden />}>
      <a
        href={href}
        onClick={(e) => {
          if (onNavigate === undefined || e.metaKey || e.ctrlKey) return;
          e.preventDefault();
          onNavigate(href);
        }}
      >
        {t('overview.see_all', 'See all {{count}}', { count: String(count) })}
      </a>
    </Button>
  );
}

export function Overview(props: ScreenProps<OverviewData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('overview.payroll', 'payroll')}>
      {(data) => <OverviewBody data={data} onNavigate={props.onNavigate} />}
    </Loaded>
  );
}

function OverviewBody({
  data,
  onNavigate,
}: {
  readonly data: OverviewData;
  readonly onNavigate: ScreenProps<unknown>['onNavigate'];
}): JSX.Element {
  const { month, currency, period } = data;
  const own = data.totals.find((x) => x.currency === currency);
  const others = data.totals.filter((x) => x.currency !== currency);
  const run = runPath(month);
  const compact = numberFormat({
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const header = (
    <Header
      fallback={{
        title: t('overview.title', 'Overview'),
        description: t(
          'overview.description',
          'What this month comes to before it goes to your payroll provider.',
        ),
      }}
      actions={
        data.empty ? undefined : (
          <Button asChild variant="primary" endIcon={<icons.forward aria-hidden />}>
            <a href={run}>
              {t('overview.open_run', 'Open {{month}}', { month: monthName(month) })}
            </a>
          </Button>
        )
      }
    />
  );
  if (data.empty)
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Card>
          <EmptyState
            icon={<icons.payroll aria-hidden />}
            title={t('overview.nobody_to_pay_yet', 'Nobody to pay yet')}
            description={t(
              'overview.nobody_description',
              'Add the people you pay, with what each is paid, or import them from a file. A month is computed as soon as somebody has a salary.',
            )}
            action={
              <Button asChild variant="primary">
                <a href="/payroll/employees">{t('overview.add_employees', 'Add employees')}</a>
              </Button>
            }
          />
        </Card>
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      {header}
      {data.blocking === 0 || period.state !== 'open' ? null : (
        <Alert
          tone="warning"
          title={t(
            'overview.blocked',
            {
              one: '{{count}} employee stops {{month}} from being sent',
              other: '{{count}} employees stop {{month}} from being sent',
            },
            { count: data.blocking, month: monthName(month) },
          )}
          action={
            <Button asChild size="sm">
              <a href={`${run}?view=attention`}>{t('overview.review_them', 'Review them')}</a>
            </Button>
          }
        >
          {t(
            'overview.blocked_why',
            'Somebody has no salary, an hourly employee has no hours, or a month comes to less than zero.',
          )}
        </Alert>
      )}
      {/* The month's figures: tiles of one size, edge to edge. */}
      <WidgetGrid size="sm" fill>
        <Stat
          label={t('overview.total_to_pay', '{{month}}, total to pay', { month: monthName(month) })}
          href={run}
          icon={<icons.payroll aria-hidden />}
          iconPosition="start"
          tone="chart-1"
          value={<Amount minor={own?.totalMinor ?? 0} currency={currency} />}
          description={
            <span className="flex flex-wrap items-center gap-2">
              <StateBadge state={period.state} />
              {own === undefined || own.deltaMinor === 0 ? null : (
                <span className="text-xs text-fg-muted">
                  <Delta minor={own.deltaMinor} currency={currency} />{' '}
                  {t('overview.on_last_month', 'on last month')}
                </span>
              )}
            </span>
          }
        />
        <Stat
          label={t('overview.employees', 'Employees')}
          href={run}
          icon={<icons.people aria-hidden />}
          iconPosition="start"
          tone="chart-2"
          value={String(data.employees)}
          description={t('overview.joined_left', '{{joined}} joined, {{left}} left', {
            joined: String(data.joiners.length),
            left: String(data.leavers.length),
          })}
        />
        <Stat
          label={t('overview.needs_attention', 'Needs attention')}
          href={`${run}?view=attention`}
          icon={<icons.warning aria-hidden />}
          iconPosition="start"
          tone="chart-3"
          value={String(data.attention.length)}
          description={
            data.blocking === 0
              ? t('overview.none_blocking', 'None stops the run')
              : t(
                  'overview.count_blocking',
                  { one: '{{count}} stops the run', other: '{{count}} stop the run' },
                  { count: data.blocking },
                )
          }
        />
        <Stat
          label={
            period.state === 'paid'
              ? t('overview.paid_on', 'Paid on')
              : t('overview.pay_date', 'Pay date')
          }
          icon={<icons.calendar aria-hidden />}
          iconPosition="start"
          tone="chart-4"
          value={day(period.paidOn ?? period.payDate)}
          description={nextStep(data)}
        />
      </WidgetGrid>
      {others.length === 0 ? null : (
        <p className="text-sm text-fg-muted">
          {t('overview.also_paid_in', 'Also paid in other currencies:')}{' '}
          {others.map((x, i) => (
            <span key={x.currency}>
              {i === 0 ? '' : ', '}
              <Amount minor={x.totalMinor} currency={x.currency} /> (
              {t(
                'overview.count_employees',
                { one: '{{count}} employee', other: '{{count}} employees' },
                { count: x.employees },
              )}
              )
            </span>
          ))}
        </p>
      )}
      <WidgetGrid>
        <Widget
          title={t('overview.twelve_months', 'Twelve months')}
          icon={<icons.analytics aria-hidden />}
          tone="chart-1"
          description={t(
            'overview.twelve_months_description',
            'What each approved month came to, and this one as it stands.',
          )}
          span={4}
        >
          <BarChart
            label={t('overview.total_by_month', 'Total to pay by month, in {{currency}}', {
              currency,
            })}
            data={data.trend.map((m) => ({
              label: monthShort(m.month),
              value: major(m.totalMinor ?? 0, currency),
            }))}
            highlightIndex={data.trend.length - 1}
            format={(v) => compact.format(v)}
            height={200}
          />
        </Widget>
        <Widget
          title={t('overview.needs_attention', 'Needs attention')}
          icon={<icons.warning aria-hidden />}
          tone="chart-3"
          {...(data.attention.length === 0 ? {} : { meta: data.attention.length })}
          action={
            <SeeAll
              href={`${run}?view=attention`}
              count={data.attention.length}
              onNavigate={onNavigate}
            />
          }
          span={2}
          flush={data.attention.length > 0}
        >
          {data.attention.length === 0 ? (
            <EmptyState
              title={t('overview.nothing_flagged', 'Nothing is flagged')}
              description={t(
                'overview.nothing_flagged_description',
                'Everybody has a salary, a bank account and a personnel number, and nobody’s pay moved by much.',
              )}
            />
          ) : (
            <List>
              {data.attention.slice(0, WIDGET_LIMIT).map((r) => (
                <Person
                  key={r.personId}
                  row={r}
                  month={month}
                  onNavigate={onNavigate}
                  detail={<Flags checks={r.checks} />}
                  end={<Amount minor={r.totalMinor} currency={r.currency} />}
                />
              ))}
            </List>
          )}
        </Widget>
        <Widget
          title={t('overview.biggest_changes', 'Biggest changes on last month')}
          icon={<icons.history aria-hidden />}
          tone="chart-2"
          {...(data.movers.length === 0 ? {} : { meta: data.movers.length })}
          action={
            <SeeAll
              href={`${run}?view=changed&sort=delta&dir=desc`}
              count={data.movers.length}
              onNavigate={onNavigate}
            />
          }
          span={2}
          flush={data.movers.length > 0}
        >
          {data.movers.length === 0 ? (
            <EmptyState
              title={t('overview.nothing_moved', 'Nobody’s pay changed')}
              description={t(
                'overview.nothing_moved_description',
                'Everybody comes to what they came to last month.',
              )}
            />
          ) : (
            <List>
              {[...data.movers]
                .sort(
                  (a, b) =>
                    Math.abs(b.change?.deltaMinor ?? 0) - Math.abs(a.change?.deltaMinor ?? 0),
                )
                .slice(0, WIDGET_LIMIT)
                .map((r) => (
                  <Person
                    key={r.personId}
                    row={r}
                    month={month}
                    onNavigate={onNavigate}
                    detail={r.department ?? t('overview.no_department', 'No department')}
                    end={
                      <Delta
                        minor={r.change?.deltaMinor ?? 0}
                        pct={r.change?.pct ?? null}
                        currency={r.currency}
                      />
                    }
                  />
                ))}
            </List>
          )}
        </Widget>
        <Widget
          title={t('overview.by_department', 'By department')}
          icon={<icons.hierarchy aria-hidden />}
          tone="chart-4"
          action={
            <SeeAll
              href={`${run}?group=department`}
              count={data.byDepartment.length}
              onNavigate={onNavigate}
            />
          }
          span={2}
          flush
        >
          <List>
            {[...data.byDepartment]
              .sort((a, b) => b.totalMinor - a.totalMinor)
              .slice(0, WIDGET_LIMIT)
              .map((d) => (
                <ListItem
                  key={d.key}
                  description={t(
                    'overview.count_employees',
                    { one: '{{count}} employee', other: '{{count}} employees' },
                    { count: d.employees },
                  )}
                  trailing={<Amount minor={d.totalMinor} currency={currency} />}
                >
                  {d.label ?? t('overview.no_department', 'No department')}
                </ListItem>
              ))}
          </List>
        </Widget>
        <Widget
          title={t('overview.joiners_and_leavers', 'Joiners and leavers')}
          icon={<icons.people aria-hidden />}
          tone="chart-5"
          {...(data.joiners.length + data.leavers.length === 0
            ? {}
            : { meta: data.joiners.length + data.leavers.length })}
          span={2}
          flush={data.joiners.length + data.leavers.length > 0}
        >
          {data.joiners.length + data.leavers.length === 0 ? (
            <EmptyState
              title={t('overview.nobody_joined_or_left', 'Nobody joined or left')}
              description={t(
                'overview.nobody_joined_description',
                'Everybody is paid for the whole month.',
              )}
            />
          ) : (
            <List>
              {[...data.joiners, ...data.leavers].slice(0, WIDGET_LIMIT).map((r) => (
                <Person
                  key={r.personId}
                  row={r}
                  month={month}
                  onNavigate={onNavigate}
                  detail={
                    r.checks.includes('joined')
                      ? t('overview.joined_on', 'Joined on {{date}}', { date: day(r.start) })
                      : t('overview.left_on', 'Left on {{date}}', { date: day(r.end) })
                  }
                  end={<Amount minor={r.totalMinor} currency={r.currency} />}
                />
              ))}
            </List>
          )}
        </Widget>
      </WidgetGrid>
      <Suggestions items={overviewSuggestions(data)} />
    </div>
  );
}

/* ------------------------------------------------------------- months -- */

type RunRow = RunsData['rows'][number];

const first = (summary: readonly Summary[] | null): Summary | undefined => summary?.[0];

export function Runs(props: ScreenProps<RunsData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('overview.pay_runs', 'pay runs')}>
      {(data) => {
        const columns: DataColumn<RunRow>[] = [
          {
            id: 'month',
            header: t('overview.month', 'Month'),
            cell: (r) => (
              <To href={runPath(r.month)} onNavigate={props.onNavigate}>
                {monthName(r.month)}
              </To>
            ),
          },
          {
            id: 'state',
            header: t('overview.state', 'State'),
            cell: (r) =>
              r.started || r.month === data.thisMonth ? (
                <StateBadge state={r.state} />
              ) : (
                <span className="text-fg-subtle">{t('overview.not_run', 'Not run')}</span>
              ),
          },
          {
            id: 'employees',
            header: t('overview.employees', 'Employees'),
            numeric: true,
            cell: (r) => first(r.summary)?.employees ?? '—',
          },
          {
            id: 'gross',
            header: t('overview.gross', 'Gross'),
            numeric: true,
            hideOnCard: true,
            cell: (r) => {
              const s = first(r.summary);
              return s === undefined ? '—' : <Amount minor={s.grossMinor} currency={s.currency} />;
            },
          },
          {
            id: 'total',
            header: t('overview.total', 'Total to pay'),
            numeric: true,
            cardTrailing: true,
            cell: (r) => {
              const s = first(r.summary);
              return s === undefined ? '—' : <Amount minor={s.totalMinor} currency={s.currency} />;
            },
          },
          {
            id: 'payDate',
            header: t('overview.pay_date', 'Pay date'),
            cell: (r) => day(r.paidOn ?? r.payDate),
          },
          {
            id: 'approvedBy',
            header: t('overview.approved_by', 'Approved by'),
            hideOnCard: true,
            cell: (r) => r.approvedBy ?? '—',
          },
          {
            id: 'attention',
            header: t('overview.needs_attention', 'Needs attention'),
            numeric: true,
            hideOnCard: true,
            cell: (r) => (r.attention === null || r.attention === 0 ? '—' : r.attention),
          },
        ];
        return (
          <div className="flex flex-col gap-4">
            <Header
              fallback={{
                title: t('overview.pay_runs_title', 'Pay runs'),
                description: t(
                  'overview.pay_runs_description',
                  'Every month, from the one being prepared back to the first.',
                ),
              }}
            />
            <Card>
              <DataTable
                arrive
                fill
                label={t('overview.pay_runs_title', 'Pay runs')}
                rows={data.rows}
                rowId={(r) => r.month}
                describeRow={(r) => monthName(r.month)}
                columns={columns}
                onRowClick={(r) => {
                  props.onNavigate?.(runPath(r.month));
                }}
              />
            </Card>
          </div>
        );
      }}
    </Loaded>
  );
}
