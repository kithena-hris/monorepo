import {
  Alert,
  Avatar,
  BarChart,
  Button,
  Card,
  EmptyState,
  List,
  ListItem,
  Stat,
  Widget,
  WidgetGrid,
  WIDGET_LIMIT,
  icons,
  numberFormat,
} from '@reach/ui';
import type { JSX, ReactNode } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import {
  Amount,
  CycleBadge,
  Flags,
  Pct,
  To,
  ZONES,
  basisLabel,
  day,
  major,
  zoneLabel,
} from './shared';
import type { Brief, OverviewData, ScreenProps } from './types';

/**
 * C1, where pay stands: what it comes to a year, where it sits against the
 * bands, who needs a look, what changed and what is about to. Every figure is
 * Compensation's own: nothing is added up here.
 */

const PEOPLE = '/compensation/people';

function Person({
  row,
  detail,
  end,
  onNavigate,
}: {
  readonly row: Brief;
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
      <To href={`${PEOPLE}/${row.personId}`} onNavigate={onNavigate}>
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
    <Loaded load={props.load} what={t('overview.compensation', 'compensation')}>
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
  const { currency, counts } = data;
  const own = data.totals.find((x) => x.currency === currency);
  const others = data.totals.filter((x) => x.currency !== currency);
  const count = (key: string): number => counts[key] ?? 0;
  const live = data.cycles.filter((c) => c.state === 'open' || c.state === 'review');
  const banded = ZONES.reduce((n, z) => n + data.zones[z], 0);
  const outside = data.zones.below + data.zones.above;
  const compact = numberFormat({
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  const pay = (r: Brief): ReactNode =>
    r.amountMinor === null || r.currency === null ? null : (
      <Amount minor={r.amountMinor} currency={r.currency} />
    );
  const header = (
    <Header
      fallback={{
        title: t('overview.title', 'Overview'),
        description: t(
          'overview.description',
          'What everybody is paid, where it sits in their band and what is about to change.',
        ),
      }}
      actions={
        data.people === 0 ? undefined : (
          <Button asChild variant="primary" endIcon={<icons.forward aria-hidden />}>
            <a href={PEOPLE}>{t('overview.open_people', 'Open everybody’s pay')}</a>
          </Button>
        )
      }
    />
  );
  if (data.people === 0)
    return (
      <div className="flex flex-col gap-4">
        {header}
        <Card>
          <EmptyState
            icon={<icons.pay aria-hidden />}
            title={t('overview.nobody_yet', 'Nobody’s pay is here yet')}
            description={t(
              'overview.nobody_description',
              'Set what each person is paid, or import it from a file. Their history starts with the first amount.',
            )}
            action={
              data.canEdit ? (
                <Button asChild variant="primary">
                  <a href={PEOPLE}>{t('overview.set_pay', 'Set people’s pay')}</a>
                </Button>
              ) : undefined
            }
          />
        </Card>
      </div>
    );
  return (
    <div className="flex flex-col gap-4">
      {header}
      {count('no_pay') === 0 ? null : (
        <Alert
          tone="warning"
          title={t(
            'overview.no_pay',
            { one: '{{count}} person has no pay set', other: '{{count}} people have no pay set' },
            { count: count('no_pay') },
          )}
          action={
            <Button asChild size="sm">
              <a href={`${PEOPLE}?view=no_pay`}>{t('overview.set_it', 'Set it')}</a>
            </Button>
          }
        >
          {t(
            'overview.no_pay_why',
            'Until it is, they are in no review cycle and count towards no total.',
          )}
        </Alert>
      )}
      <WidgetGrid size="sm" fill>
        <Stat
          label={t('overview.base_a_year', 'Base pay a year')}
          href={PEOPLE}
          icon={<icons.pay aria-hidden />}
          iconPosition="start"
          tone="chart-1"
          value={<Amount minor={own?.yearMinor ?? 0} currency={currency} />}
          description={
            own === undefined || own.targetMinor === own.yearMinor ? (
              t(
                'overview.count_people',
                { one: '{{count}} person', other: '{{count}} people' },
                { count: own?.people ?? 0 },
              )
            ) : (
              <span>
                <Amount minor={own.targetMinor} currency={currency} />{' '}
                {t('overview.with_components', 'with components')}
              </span>
            )
          }
        />
        <Stat
          label={t('overview.compa', 'Compa-ratio, on average')}
          href={`${PEOPLE}?view=out_of_band`}
          icon={<icons.adjust aria-hidden />}
          iconPosition="start"
          tone="chart-2"
          value={own?.compa ?? '—'}
          description={
            banded === 0
              ? t('overview.no_bands', 'No pay bands yet')
              : t(
                  'overview.outside_band',
                  { one: '{{count}} outside their band', other: '{{count}} outside their band' },
                  { count: outside },
                )
          }
        />
        <Stat
          label={t('overview.needs_attention', 'Needs a look')}
          href={`${PEOPLE}?view=no_pay`}
          icon={<icons.warning aria-hidden />}
          iconPosition="start"
          tone="chart-3"
          value={String(count('attention'))}
          description={t('overview.unrated', '{{count}} with no performance score', {
            count: String(count('unrated')),
          })}
        />
        <Stat
          label={t('overview.in_review', 'Waiting for a decision')}
          href={
            live[0] === undefined ? '/compensation/requests' : `/compensation/cycles/${live[0].id}`
          }
          icon={<icons.approve aria-hidden />}
          iconPosition="start"
          tone="chart-4"
          value={String(live.reduce((n, c) => n + c.waiting, 0) + data.requests)}
          description={t(
            'overview.in_review_split',
            '{{cycles}} in a review, {{requests}} requests',
            {
              cycles: String(live.reduce((n, c) => n + c.waiting, 0)),
              requests: String(data.requests),
            },
          )}
        />
      </WidgetGrid>
      {others.length === 0 ? null : (
        <p className="text-sm text-fg-muted">
          {t('overview.also_paid_in', 'Also paid in other currencies:')}{' '}
          {others.map((x, i) => (
            <span key={x.currency}>
              {i === 0 ? '' : ', '}
              <Amount minor={x.yearMinor} currency={x.currency} /> (
              {t(
                'overview.count_people',
                { one: '{{count}} person', other: '{{count}} people' },
                { count: x.people },
              )}
              )
            </span>
          ))}
        </p>
      )}
      <WidgetGrid>
        <Widget
          title={t('overview.in_bands', 'Where pay sits in the bands')}
          icon={<icons.adjust aria-hidden />}
          tone="chart-2"
          description={t(
            'overview.in_bands_description',
            'Everybody with a band for their grade, by the third of it their pay falls in.',
          )}
          span={2}
        >
          {banded === 0 ? (
            <EmptyState
              title={t('overview.no_bands', 'No pay bands yet')}
              description={t(
                'overview.no_bands_description',
                'With a band for a grade, pay shows where it sits and a review suggests an increase from it.',
              )}
              action={
                data.canEdit ? (
                  <Button asChild>
                    <a href="/compensation/bands">{t('overview.add_bands', 'Add pay bands')}</a>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <BarChart
              label={t('overview.people_by_zone', 'People by where their pay sits in the band')}
              data={ZONES.map((z) => ({ label: zoneLabel(z), value: data.zones[z] }))}
              height={200}
            />
          )}
        </Widget>
        <Widget
          title={t('overview.by_department', 'Pay by department')}
          icon={<icons.hierarchy aria-hidden />}
          tone="chart-1"
          description={t(
            'overview.by_department_description',
            'Base pay a year in {{currency}}, the five largest.',
            { currency },
          )}
          span={2}
        >
          <BarChart
            label={t(
              'overview.base_by_department',
              'Base pay a year by department, in {{currency}}',
              {
                currency,
              },
            )}
            data={data.departments.map((d) => ({
              label: d.name ?? t('overview.no_department', 'No department'),
              value: major(d.yearMinor, currency),
            }))}
            format={(v) => compact.format(v)}
            height={200}
          />
        </Widget>
        <Widget
          title={t('overview.needs_attention', 'Needs a look')}
          icon={<icons.warning aria-hidden />}
          tone="chart-3"
          {...(count('attention') === 0 ? {} : { meta: count('attention') })}
          action={
            <SeeAll
              href={`${PEOPLE}?view=out_of_band`}
              count={count('attention')}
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
                'Everybody has pay, and nobody’s is outside their band.',
              )}
            />
          ) : (
            <List>
              {data.attention.slice(0, WIDGET_LIMIT).map((r) => (
                <Person
                  key={r.personId}
                  row={r}
                  onNavigate={onNavigate}
                  detail={<Flags checks={r.checks} />}
                  end={pay(r)}
                />
              ))}
            </List>
          )}
        </Widget>
        <Widget
          title={t('overview.cycles', 'Review cycles')}
          icon={<icons.calendar aria-hidden />}
          tone="chart-4"
          action={
            <SeeAll
              href="/compensation/cycles"
              count={data.cycles.length}
              onNavigate={onNavigate}
            />
          }
          span={2}
          flush={data.cycles.length > 0}
        >
          {data.cycles.length === 0 ? (
            <EmptyState
              title={t('overview.no_cycles', 'No review cycle yet')}
              description={t(
                'overview.no_cycles_description',
                'A cycle gathers everybody’s proposed pay against one budget.',
              )}
              action={
                data.canEdit ? (
                  <Button asChild>
                    <a href="/compensation/cycles">{t('overview.start_cycle', 'Start one')}</a>
                  </Button>
                ) : undefined
              }
            />
          ) : (
            <List>
              {data.cycles.slice(0, WIDGET_LIMIT).map((c) => (
                <ListItem
                  key={c.id}
                  description={t('overview.cycle_from', 'New pay from {{date}}', {
                    date: day(c.effectiveFrom),
                  })}
                  trailing={<CycleBadge state={c.state} />}
                >
                  <To href={`/compensation/cycles/${c.id}`} onNavigate={onNavigate}>
                    {c.name}
                  </To>
                </ListItem>
              ))}
            </List>
          )}
        </Widget>
        <Widget
          title={t('overview.changed', 'Changed lately')}
          icon={<icons.history aria-hidden />}
          tone="chart-1"
          action={
            <SeeAll
              href={`${PEOPLE}?view=changed`}
              count={count('changed')}
              onNavigate={onNavigate}
            />
          }
          span={2}
          flush={data.changed.length > 0}
        >
          {data.changed.length === 0 ? (
            <EmptyState
              title={t('overview.nothing_changed', 'Nobody’s pay changed this year')}
              description={t(
                'overview.nothing_changed_description',
                'A change shows here as it takes effect.',
              )}
            />
          ) : (
            <List>
              {data.changed.slice(0, WIDGET_LIMIT).map((r) => (
                <Person
                  key={r.personId}
                  row={r}
                  onNavigate={onNavigate}
                  detail={
                    r.lastChange === null ? null : (
                      <span>
                        {day(r.lastChange.on)} · <Pct value={r.lastChange.pct} />
                      </span>
                    )
                  }
                  end={pay(r)}
                />
              ))}
            </List>
          )}
        </Widget>
        <Widget
          title={t('overview.upcoming', 'Changes coming')}
          icon={<icons.forward aria-hidden />}
          tone="chart-2"
          action={
            <SeeAll
              href={`${PEOPLE}?view=upcoming`}
              count={count('upcoming')}
              onNavigate={onNavigate}
            />
          }
          span={2}
          flush={data.upcoming.length > 0}
        >
          {data.upcoming.length === 0 ? (
            <EmptyState
              title={t('overview.nothing_upcoming', 'Nothing is recorded for a later day')}
              description={t(
                'overview.nothing_upcoming_description',
                'Pay entered ahead of its day waits here until it applies.',
              )}
            />
          ) : (
            <List>
              {data.upcoming.slice(0, WIDGET_LIMIT).map((r) => (
                <Person
                  key={r.personId}
                  row={r}
                  onNavigate={onNavigate}
                  detail={
                    r.upcoming === null ? null : (
                      <span>
                        {day(r.upcoming.on)} · <Pct value={r.upcoming.pct} />
                      </span>
                    )
                  }
                  end={
                    r.upcoming === null || r.currency === null ? null : (
                      <span>
                        <Amount minor={r.upcoming.amountMinor} currency={r.currency} />{' '}
                        {r.basis === null ? null : (
                          <span className="text-xs text-fg-muted">{basisLabel(r.basis)}</span>
                        )}
                      </span>
                    )
                  }
                />
              ))}
            </List>
          )}
        </Widget>
      </WidgetGrid>
    </div>
  );
}
