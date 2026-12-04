import {
  Alert,
  Badge,
  Button,
  Card,
  CopyField,
  formatList,
  List,
  ListItem,
  PageHeader,
  tallyFigures,
  SegmentedControl,
  SegmentedControlItem,
  Skeleton,
  icons,
} from '@reach/ui';
import { useEffect, useState, useTransition, type JSX } from 'react';

import { placeName } from '../approvals/words';
import { Loaded, type Loadable } from '../load';
import type { Bridge } from '../overview/overview';
import { bridgeDays, longDate, monthName, relativeDay, shortDate } from '../words';
import { t } from '../i18n';
import { whyOf } from './why';

/**
 * Holidays where you work (MT21, PRD §10.2): the public holidays the
 * caller's work location observes in a year — national, regional and city
 * layers already resolved by Time Off, a holiday moved off a weekend saying
 * so — each with a picture and a sentence on why it is a day off (`why.ts`),
 * the day that turns one into four, and "Add to my calendar", which issues
 * the caller's own iCalendar feed (their time off and these).
 *
 * One centred column under the header: the next holiday leads, then the year month by month.
 * Last year, this one and the next come with the page, so choosing another
 * is at once: the address is told (`onYear`) and nothing is asked for. Last
 * year is there to look back on, and says it is over.
 */

export interface HolidaysYear {
  readonly year: number;
  readonly locationKey: string | null;
  /** The location as people call it; `null` or absent when Time Off holds no name for the key. */
  readonly locationName?: string | null;
  readonly holidays: readonly {
    readonly date: string;
    readonly name: string;
    /** `national`, `regional` or `city`, or the layer's key. */
    readonly layer: string;
    readonly movedFrom: string | null;
  }[];
  /** The year's bridge days still ahead, as Time Off found them (TOF-085). */
  readonly bridges: readonly Pick<Bridge, 'from' | 'to' | 'away' | 'holidays'>[];
}

export interface HolidaysData extends HolidaysYear {
  readonly today: string;
  /** The years that came with the page, this one among them: moved between without asking. */
  readonly years?: readonly HolidaysYear[];
}

export type Feed =
  { readonly ok: true; readonly url: string } | { readonly ok: false; readonly message: string };

export interface HolidaysProps {
  readonly load: Loadable<HolidaysData>;
  /** The year the address names now, where the host follows it: Back and Forward move it. */
  readonly year?: number | undefined;
  /** A year that came with the page was chosen: the host puts it in the address. */
  readonly onYear?: ((year: number) => void) | undefined;
  /** A year that did not come with the page: the host goes to its address. */
  readonly onNavigate?: ((href: string) => void) | undefined;
  /** Issue the caller's feed and answer with its address. */
  readonly onSubscribe?: (() => Promise<Feed>) | undefined;
}

/**
 * One centred column under the page's header, at a width a sentence reads
 * well in. The header keeps the page's width, as on every Time Off page, so
 * its title and buttons do not move on the way here.
 */
const COLUMN = '@container/holidays mx-auto flex w-full max-w-3xl flex-col gap-6';

export function Holidays({ load, ...rest }: HolidaysProps): JSX.Element {
  if (load.status === 'loading') return <HolidaysSkeleton />;
  return (
    <div className="flex flex-col gap-6">
      {load.status === 'error' ? (
        <PageHeader title={t('holidays.holidays.holidays', 'Holidays')} />
      ) : null}
      <Loaded load={load} what={t('holidays.holidays.the_holidays', 'the holidays')}>
        {(data) => <Ready data={data} {...rest} />}
      </Loaded>
    </div>
  );
}

/** The layers a person has a word for; a layer under a key of its own is not named. */
const LAYER: Readonly<Record<string, () => string>> = {
  national: () => t('holidays.holidays.national', 'National'),
  regional: () => t('holidays.holidays.regional', 'Regional'),
  city: () => t('holidays.holidays.city', 'City'),
};
const TONE: Readonly<Record<string, 'chart-1' | 'chart-2' | 'chart-3'>> = {
  national: 'chart-1',
  regional: 'chart-2',
  city: 'chart-3',
};

function Ready({
  data,
  year,
  onYear,
  onNavigate,
  onSubscribe,
}: { readonly data: HolidaysData } & Omit<HolidaysProps, 'load'>): JSX.Element {
  const thisYear = Number(data.today.slice(0, 4));
  const years = data.years ?? [data];
  // The year shown: the control's at once, and the address's when Back or Forward moves it.
  const [picked, setPicked] = useState(data.year);
  useEffect(() => {
    setPicked(data.year);
  }, [data.year]);
  useEffect(() => {
    if (year !== undefined && years.some((y) => y.year === year)) setPicked(year);
    // `years` is the page's own answer: the same years for as long as `data` is.
  }, [year, data]);
  const shown = years.find((y) => y.year === picked) ?? data;
  const choose = (next: number): void => {
    if (!years.some((y) => y.year === next)) {
      onNavigate?.(`/time-off/holidays/${String(next)}`);
      return;
    }
    setPicked(next);
    onYear?.(next);
  };
  const past = shown.year < thisYear;
  const layers = [...new Set(shown.holidays.map((h) => h.layer))]
    .map((l) => LAYER[l]?.().toLowerCase())
    .filter((l): l is string => l !== undefined);
  const place =
    shown.locationKey === null ? null : placeName(shown.locationKey, shown.locationName);
  const next = past ? undefined : shown.holidays.find((h) => h.date >= data.today);
  const bridgeOf = (date: string): HolidaysYear['bridges'][number] | undefined =>
    shown.bridges.find((b) => b.holidays[0]?.date === date);
  const months = [...new Set(shown.holidays.map((h) => h.date.slice(0, 7)))];
  return (
    <>
      <PageHeader
        title={t('holidays.holidays.holidays_in', 'Holidays in {{year}}', {
          year: String(shown.year),
        })}
        figures={tallyFigures(
          {
            label: t('holidays.holidays.figure_holidays', 'holidays'),
            value: shown.holidays.length,
          },
          past
            ? []
            : [
                {
                  label: t('holidays.holidays.figure_to_come', 'still to come'),
                  value: shown.holidays.filter((h) => h.date >= data.today).length,
                  tone: 'info',
                },
              ],
        )}
        description={
          place === null
            ? t(
                'holidays.holidays.no_work_location_is_on_your',
                'No work location is on your record, so no public holidays apply.',
              )
            : layers.length === 0
              ? place
              : t('holidays.holidays.place_and_layers', '{{place}} · {{layers}} holidays', {
                  place,
                  layers: formatList(layers),
                })
        }
      />
      <div className={COLUMN}>
        {/* The year, and the feed: one toolbar row, as every Time Off page has. */}
        <div className="flex flex-wrap items-start justify-between gap-3">
          <SegmentedControl
            aria-label={t('holidays.holidays.year', 'Year')}
            value={String(shown.year)}
            onValueChange={(value) => {
              choose(Number(value));
            }}
          >
            {[...new Set([thisYear - 1, thisYear, thisYear + 1, data.year])]
              .toSorted((a, b) => a - b)
              .map((y) => (
                <SegmentedControlItem key={y} value={String(y)}>
                  {y < thisYear
                    ? t('holidays.holidays.year_past', '{{year}} · past', { year: String(y) })
                    : String(y)}
                </SegmentedControlItem>
              ))}
          </SegmentedControl>
          <Subscribe onSubscribe={onSubscribe} />
        </div>
        {past ? (
          <Alert
            tone="info"
            title={t('holidays.holidays.year_is_over', '{{year}} is over', {
              year: String(shown.year),
            })}
          >
            {t(
              'holidays.holidays.year_is_over_detail',
              'These are the holidays that were kept that year, to look back on.',
            )}
          </Alert>
        ) : null}
        {next === undefined ? null : (
          <NextHoliday holiday={next} today={data.today} bridge={bridgeOf(next.date)} />
        )}
        {shown.holidays.length === 0 ? (
          <p className="text-sm text-fg-muted">
            {past
              ? t(
                  'holidays.holidays.no_holidays_on_record',
                  'No public holidays are on record for {{year}}.',
                  { year: String(shown.year) },
                )
              : t(
                  'holidays.holidays.no_public_holidays_on_your_calendar',
                  'No public holidays on your calendar this year.',
                )}
          </p>
        ) : (
          months.map((month) => (
            <section key={month} className="flex flex-col gap-2">
              <h2 className="px-1 text-sm font-semibold text-fg-muted">
                {monthName(`${month}-01`)}
              </h2>
              <List>
                {shown.holidays
                  .filter((h) => h.date.startsWith(month))
                  .map((h) => {
                    const why = whyOf(h.name, h.layer);
                    const bridge = bridgeOf(h.date);
                    const layer = LAYER[h.layer]?.();
                    const when =
                      h.date >= data.today
                        ? relativeDay(data.today, h.date)
                        : t('holidays.holidays.passed', 'Passed');
                    return (
                      <ListItem
                        key={h.date}
                        icon={<span className="text-xl leading-none">{why.art}</span>}
                        iconTone={TONE[h.layer] ?? 'neutral'}
                        description={
                          h.movedFrom === null
                            ? t('holidays.holidays.text', '{{date}} · {{note}}', {
                                date: shortDate(h.date),
                                note: when,
                              })
                            : t(
                                'holidays.holidays.date_moved',
                                '{{date}} · {{note}} · moved from {{movedFrom}}',
                                {
                                  date: shortDate(h.date),
                                  note: when,
                                  movedFrom: shortDate(h.movedFrom),
                                },
                              )
                        }
                        supporting={why.text}
                        trailing={
                          <>
                            {bridge === undefined ? null : (
                              <Button
                                variant="link"
                                size="xs"
                                asChild
                                className="@max-[40rem]/holidays:hidden"
                              >
                                <a href={`/time-off/request?from=${bridge.from}&to=${bridge.to}`}>
                                  {t(
                                    'holidays.holidays.take_days_off',
                                    'Take {{bridgeDays}} → {{days}} days off',
                                    {
                                      bridgeDays: bridgeDays(bridge),
                                      days: String(bridge.away.days),
                                    },
                                  )}
                                </a>
                              </Button>
                            )}
                            {layer === undefined ? null : <Badge size="sm">{layer}</Badge>}
                          </>
                        }
                      >
                        {h.name}
                      </ListItem>
                    );
                  })}
              </List>
            </section>
          ))
        )}
      </div>
    </>
  );
}

/** The next day off, leading the page: its picture, when it is, why it is, and the day that stretches it. */
function NextHoliday({
  holiday,
  today,
  bridge,
}: {
  readonly holiday: HolidaysYear['holidays'][number];
  readonly today: string;
  readonly bridge: HolidaysYear['bridges'][number] | undefined;
}): JSX.Element {
  const why = whyOf(holiday.name, holiday.layer);
  return (
    <Card padded className="flex items-start gap-4">
      <span
        aria-hidden
        className="flex size-16 shrink-0 items-center justify-center rounded-2xl bg-surface-sunken text-4xl leading-none"
      >
        {why.art}
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <p className="text-sm font-medium text-fg-muted">
          {t('holidays.holidays.next_holiday', 'Next holiday · {{when}}', {
            when: relativeDay(today, holiday.date),
          })}
        </p>
        <h2 className="font-display text-2xl leading-tight font-bold tracking-tight text-fg">
          {holiday.name}
        </h2>
        <p className="text-sm text-fg-muted">{longDate(holiday.date)}</p>
        <p className="mt-1 text-pretty text-fg">{why.text}</p>
        {bridge === undefined ? null : (
          <Button asChild variant="primary" size="sm" className="mt-2 self-start">
            <a href={`/time-off/request?from=${bridge.from}&to=${bridge.to}`}>
              {t(
                'holidays.holidays.take_for_days_off',
                'Take {{bridgeDays}} for {{days}} days off',
                { bridgeDays: bridgeDays(bridge), days: String(bridge.away.days) },
              )}
            </a>
          </Button>
        )}
      </div>
    </Card>
  );
}

function Subscribe({ onSubscribe }: Pick<HolidaysProps, 'onSubscribe'>): JSX.Element {
  const [feed, setFeed] = useState<Feed | null>(null);
  const [pending, start] = useTransition();
  if (feed?.ok === true) {
    return (
      <div className="flex w-full flex-col gap-3">
        <CopyField
          label={t('holidays.holidays.copy_the_feed_address', 'Copy the feed address')}
          value={feed.url}
        />
        <p className="text-sm text-fg-muted">
          {t(
            'holidays.holidays.subscribe_to_it_in_your_calendar',
            'Subscribe to it in your calendar app: your time off and these holidays, kept up to date.',
          )}
        </p>
        <Button asChild startIcon={<icons.calendar aria-hidden />}>
          <a href={feed.url.replace(/^https?:/, 'webcal:')}>
            {t('holidays.holidays.open_in_my_calendar', 'Open in my calendar')}
          </a>
        </Button>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      <Button
        startIcon={<icons.calendar aria-hidden />}
        disabled={onSubscribe === undefined}
        loading={pending}
        onClick={() => {
          if (onSubscribe === undefined) return;
          start(async () => {
            setFeed(await onSubscribe());
          });
        }}
      >
        {t('holidays.holidays.add_to_my_calendar', 'Add to my calendar')}
      </Button>
      {feed?.ok === false ? (
        <Alert tone="danger" title={t('holidays.holidays.no_calendar_feed', 'No calendar feed')}>
          {feed.message}
        </Alert>
      ) : null}
    </div>
  );
}

/** The page while it loads, in its shape: the years, the list, the button. */
function HolidaysSkeleton(): JSX.Element {
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t('holidays.holidays.holidays', 'Holidays')} description={' '} />
      <div role="status" className={COLUMN}>
        <span className="sr-only">
          {t('holidays.holidays.loading_the_holidays', 'Loading the holidays')}
        </span>
        <Skeleton className="h-9 rounded-full" />
        {[0, 1, 2, 3, 4, 5].map((n) => (
          <Skeleton key={n} className="h-16 rounded-md" />
        ))}
        <Skeleton className="h-10 rounded-full" />
      </div>
    </div>
  );
}
