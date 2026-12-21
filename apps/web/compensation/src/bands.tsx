import {
  Alert,
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Progress,
  icons,
  type DataColumn,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import { ExportDialog } from './people';
import {
  Amount,
  AmountField,
  Ask,
  DayField,
  Pick,
  PickOrAdd,
  Refusal,
  ZONES,
  day,
  majorText,
  minorOf,
  useAct,
  zoneLabel,
  type Acting,
} from './shared';
import type { Band, BandsData, ScreenProps } from './types';

/**
 * C7, the pay bands: for each grade, and a location where one differs, the
 * least, the midpoint and the most a year. A band is dated like pay: a change
 * from a day keeps what stood before it, and a mistake is corrected, never edited.
 */

const ANYWHERE = '';
const ZONE_TONE = {
  below: 'chart-4',
  low: 'chart-2',
  middle: 'chart-1',
  high: 'chart-2',
  above: 'chart-4',
} as const;

type Mode = 'add' | 'change' | 'correct';

function BandDialog({
  data,
  band,
  mode,
  grade,
  acting,
  onClose,
}: {
  readonly data: BandsData;
  readonly band: Band | null;
  readonly mode: Mode;
  /** A grade with people and no band: what Add starts with. */
  readonly grade?: string;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [name, setName] = useState<string | null>(band?.grade ?? grade ?? null);
  const [currency, setCurrency] = useState(band?.currency ?? data.currency);
  const [location, setLocation] = useState(band?.location ?? ANYWHERE);
  const text = (minor: number | undefined): string =>
    minor === undefined ? '' : majorText(minor, band?.currency ?? data.currency);
  const [min, setMin] = useState(text(band?.minMinor));
  const [mid, setMid] = useState(text(band?.midMinor));
  const [max, setMax] = useState(text(band?.maxMinor));
  const [from, setFrom] = useState<string | null>(
    mode === 'correct' ? (band?.effectiveFrom ?? data.today) : data.today,
  );
  const lo = minorOf(min, currency);
  const hi = minorOf(max, currency);
  // An empty midpoint is halfway: what most bands mean by it.
  const middle =
    mid.trim() === '' && lo !== null && hi !== null
      ? Math.round((lo + hi) / 2)
      : minorOf(mid, currency);
  const ok =
    name !== null &&
    name.trim() !== '' &&
    lo !== null &&
    hi !== null &&
    middle !== null &&
    lo > 0 &&
    lo <= middle &&
    middle <= hi &&
    from !== null;
  const whose = band !== null && mode !== 'add';
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={
        mode === 'correct'
          ? t('bands.correct_title', 'Correct the band for {{grade}}', { grade: band?.grade ?? '' })
          : mode === 'change'
            ? t('bands.change_title', 'Change the band for {{grade}}', { grade: band?.grade ?? '' })
            : t('bands.add_title', 'Add a pay band')
      }
      description={
        mode === 'correct'
          ? t(
              'bands.correct_description',
              'What was recorded is kept and marked as replaced: a correction, never an edit.',
            )
          : mode === 'change'
            ? t(
                'bands.change_description',
                'From the day you choose. Until then, and for every day before, the band as it is stands.',
              )
            : t(
                'bands.add_description',
                'What somebody at this grade is paid a year, at the least and at the most.',
              )
      }
      confirm={t('bands.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={!ok}
      onConfirm={() => {
        acting.run(
          'SaveCompensationBand',
          {
            input: {
              supersedes: mode === 'correct' ? (band?.id ?? null) : null,
              grade: (name ?? '').trim(),
              currency,
              location: location === ANYWHERE ? null : location,
              minMinor: lo,
              midMinor: middle,
              maxMinor: hi,
              effectiveFrom: from,
            },
          },
          onClose,
        );
      }}
    >
      {whose ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <PickOrAdd
            label={t('bands.grade', 'Grade')}
            value={name}
            onChange={setName}
            options={data.choices.grades}
          />
          <Pick
            label={t('bands.currency', 'Currency')}
            value={currency}
            onChange={setCurrency}
            options={[...new Set([data.currency, currency, ...data.choices.currencies])].map(
              (c) => ({
                value: c,
                label: c,
              }),
            )}
          />
          <Pick
            label={t('bands.location', 'Location')}
            value={location}
            onChange={setLocation}
            options={[
              { value: ANYWHERE, label: t('bands.anywhere', 'Everywhere') },
              ...data.choices.locations.map((l) => ({ value: l, label: l })),
            ]}
            description={t(
              'bands.location_description',
              'A band for one location wins over the one for everywhere.',
            )}
          />
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-3">
        <AmountField
          label={t('bands.min', 'Minimum')}
          value={min}
          onChange={setMin}
          currency={currency}
          invalid={min !== '' && (lo === null || lo <= 0)}
        />
        <AmountField
          label={t('bands.mid', 'Midpoint')}
          value={mid}
          onChange={setMid}
          currency={currency}
          invalid={middle !== null && lo !== null && hi !== null && (middle < lo || middle > hi)}
          description={t('bands.mid_description', 'Empty: halfway.')}
        />
        <AmountField
          label={t('bands.max', 'Maximum')}
          value={max}
          onChange={setMax}
          currency={currency}
          invalid={max !== '' && (hi === null || (lo !== null && hi < lo))}
        />
      </div>
      {mode === 'correct' ? null : (
        <DayField label={t('bands.from', 'From')} value={from} onChange={setFrom} />
      )}
    </Ask>
  );
}

export function Bands(props: ScreenProps<BandsData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('bands.the_pay_bands', 'the pay bands')}>
      {(data) => <BandsBody data={data} props={props} />}
    </Loaded>
  );
}

type Open =
  | { readonly kind: Mode; readonly band: Band | null; readonly grade?: string }
  | { readonly kind: 'remove'; readonly band: Band }
  | { readonly kind: 'export' };

function BandsBody({
  data,
  props,
}: {
  readonly data: BandsData;
  readonly props: ScreenProps<BandsData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<Open | null>(null);
  const canEdit = data.canEdit !== false;
  const show = (next: Open): void => {
    acting.clear();
    setDialog(next);
  };
  const close = (): void => {
    setDialog(null);
  };
  const amount = (minor: number, b: Band): JSX.Element => (
    <Amount minor={minor} currency={b.currency} />
  );
  const columns: DataColumn<Band>[] = [
    {
      id: 'grade',
      header: t('bands.grade', 'Grade'),
      width: '14rem',
      cell: (b) => (
        <span className="flex min-w-0 flex-col">
          <span className="font-medium">{b.grade}</span>
          <span className="truncate text-xs text-fg-muted">
            {b.location ?? t('bands.anywhere', 'Everywhere')}
          </span>
        </span>
      ),
    },
    {
      id: 'min',
      header: t('bands.min', 'Minimum'),
      numeric: true,
      hideOnCard: true,
      cell: (b) => amount(b.minMinor, b),
    },
    {
      id: 'mid',
      header: t('bands.mid', 'Midpoint'),
      numeric: true,
      cardTrailing: true,
      cell: (b) => amount(b.midMinor, b),
    },
    {
      id: 'max',
      header: t('bands.max', 'Maximum'),
      numeric: true,
      hideOnCard: true,
      cell: (b) => amount(b.maxMinor, b),
    },
    {
      id: 'people',
      header: t('bands.people', 'People'),
      width: '16rem',
      cell: (b) => {
        const people = b.people ?? 0;
        if (people === 0 || b.zones === undefined)
          return <span className="text-fg-subtle">{t('bands.nobody', 'Nobody yet')}</span>;
        const zones = b.zones;
        return (
          <Progress
            size="sm"
            max={people}
            label={t(
              'bands.people_in',
              { one: '{{count}} person', other: '{{count}} people' },
              { count: people },
            )}
            segments={ZONES.filter((z) => zones[z] > 0).map((z) => ({
              value: zones[z],
              label: `${String(zones[z])} ${zoneLabel(z).toLowerCase()}`,
              tone: ZONE_TONE[z],
            }))}
          />
        );
      },
    },
    {
      id: 'from',
      header: t('bands.since', 'Since'),
      hideOnCard: true,
      className: 'whitespace-nowrap',
      cell: (b) => (
        <span className="flex flex-wrap items-center gap-2">
          {day(b.effectiveFrom)}
          {b.source === 'people' ? (
            <Badge size="sm" tone="neutral">
              {t('bands.from_people', 'From People')}
            </Badge>
          ) : null}
        </span>
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Header
        fallback={{
          title: t('bands.title', 'Pay bands'),
          description: t(
            'bands.description',
            'What each grade is paid a year, at the least and at the most. Pay is read against these.',
          ),
        }}
        actions={
          canEdit ? (
            <>
              <Button
                variant="primary"
                startIcon={<icons.add aria-hidden />}
                onClick={() => {
                  show({ kind: 'add', band: null });
                }}
              >
                {t('bands.add', 'Add a band')}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    aria-label={t('bands.more', 'More')}
                    startIcon={<icons.more aria-hidden />}
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-56">
                  <DropdownMenuItem
                    onSelect={() => {
                      show({ kind: 'export' });
                    }}
                  >
                    {t('bands.export', 'Export')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : undefined
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      {data.unbanded.length === 0 ? null : (
        <Alert
          tone="warning"
          title={t(
            'bands.unbanded',
            {
              one: '{{count}} grade has people and no band',
              other: '{{count}} grades have people and no band',
            },
            { count: data.unbanded.length },
          )}
          {...(canEdit
            ? {
                action: (
                  <Button
                    size="sm"
                    onClick={() => {
                      const first = data.unbanded[0];
                      show({
                        kind: 'add',
                        band: null,
                        ...(first === undefined ? {} : { grade: first }),
                      });
                    }}
                  >
                    {t('bands.add_for', 'Add one for {{grade}}', { grade: data.unbanded[0] ?? '' })}
                  </Button>
                ),
              }
            : {})}
        >
          {data.unbanded.join(', ')}
        </Alert>
      )}
      <Card>
        <DataTable
          fill
          label={t('bands.title', 'Pay bands')}
          rows={data.bands}
          rowId={(b) => b.id}
          describeRow={(b) => b.grade}
          columns={columns}
          {...(canEdit
            ? {
                rowActions: (b: Band) => [
                  {
                    id: 'change',
                    label: t('bands.change', 'Change from a day'),
                    onSelect: () => {
                      show({ kind: 'change', band: b });
                    },
                  },
                  {
                    id: 'correct',
                    label: t('bands.correct', 'Correct this'),
                    onSelect: () => {
                      show({ kind: 'correct', band: b });
                    },
                  },
                  ...(b.source === 'compensation'
                    ? [
                        {
                          id: 'remove',
                          label: t('bands.remove', 'Remove'),
                          destructive: true,
                          onSelect: () => {
                            show({ kind: 'remove', band: b });
                          },
                        },
                      ]
                    : []),
                ],
              }
            : {})}
          empty={
            <EmptyState
              icon={<icons.adjust aria-hidden />}
              title={t('bands.none', 'No pay bands yet')}
              description={t(
                'bands.none_description',
                'With a band for a grade, everybody’s pay shows where it sits and a review suggests an increase from it.',
              )}
              action={
                canEdit ? (
                  <Button
                    variant="primary"
                    onClick={() => {
                      show({ kind: 'add', band: null });
                    }}
                  >
                    {t('bands.add', 'Add a band')}
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </Card>
      {data.upcoming.length === 0 ? null : (
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('bands.upcoming', 'Changes coming')}</CardTitle>
            <CardDescription>
              {t('bands.upcoming_description', 'Bands recorded for a later day.')}
            </CardDescription>
          </CardHeader>
          <DataTable
            fill
            label={t('bands.upcoming', 'Changes coming')}
            rows={data.upcoming}
            rowId={(b) => b.id}
            describeRow={(b) => b.grade}
            columns={columns.filter((c) => c.id !== 'people')}
            {...(canEdit
              ? {
                  rowActions: (b: Band) =>
                    b.source === 'compensation'
                      ? [
                          {
                            id: 'remove',
                            label: t('bands.remove', 'Remove'),
                            destructive: true,
                            onSelect: () => {
                              show({ kind: 'remove', band: b });
                            },
                          },
                        ]
                      : [],
                }
              : {})}
          />
        </Card>
      )}
      {dialog !== null && dialog.kind !== 'remove' && dialog.kind !== 'export' ? (
        <BandDialog
          data={data}
          band={dialog.band}
          mode={dialog.kind}
          {...(dialog.grade === undefined ? {} : { grade: dialog.grade })}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'remove' ? (
        <Ask
          open
          destructive
          onClose={close}
          title={t('bands.remove_title', 'Remove the band for {{grade}}?', {
            grade: dialog.band.grade,
          })}
          description={t(
            'bands.remove_description',
            'For one entered by mistake. A band it had replaced stands again.',
          )}
          confirm={t('bands.remove', 'Remove')}
          pending={acting.pending}
          error={acting.error}
          onConfirm={() => {
            acting.run('RemoveCompensationBand', { id: dialog.band.id }, close);
          }}
        />
      ) : null}
      {dialog?.kind === 'export' ? (
        <ExportDialog
          title={t('bands.export_title', 'Export the pay bands')}
          description={t('bands.export_description', 'Every band in force, a row each.')}
          operation="ExportCompensationBands"
          variables={{ input: {} }}
          acting={acting}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
