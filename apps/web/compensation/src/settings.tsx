import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Combobox,
  DataTable,
  EmptyState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  FormSaveBar,
  NumberField,
  Switch,
  icons,
  type DataColumn,
} from '@reach/ui';
import { useEffect, useRef, useState, type JSX } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import { Ask, Pick, Refusal, TextField, useAct, type Acting } from './shared';
import type {
  Component,
  ComponentsData,
  Named,
  ScreenProps,
  Settings as SettingsShape,
  SettingsData,
} from './types';

/**
 * C9, how Compensation reads pay and who may see it, one option a row. C10,
 * the components pay is made of beside the base.
 */

// The currencies a company here is likeliest to pay in; its own is always in the list.
const CURRENCIES = [
  'EUR',
  'USD',
  'GBP',
  'CHF',
  'SEK',
  'NOK',
  'DKK',
  'PLN',
  'CZK',
  'CAD',
  'AUD',
  'INR',
];

export function Settings(props: ScreenProps<SettingsData>): JSX.Element {
  return (
    <Loaded
      load={props.load}
      what={t('settings.compensations_settings', 'Compensation’s settings')}
    >
      {(data) => <SettingsBody data={data} props={props} />}
    </Loaded>
  );
}

/** What tells a change from none: 40 and 40.0 are one week. */
const told = (x: SettingsShape): string =>
  JSON.stringify({ ...x, weeklyHours: Number(x.weeklyHours), partners: x.partners.toSorted() });

function SettingsBody({
  data,
  props,
}: {
  readonly data: SettingsData;
  readonly props: ScreenProps<SettingsData>;
}): JSX.Element {
  const acting = useAct(props);
  const [s, setS] = useState<SettingsShape>(data.settings);
  // A number is empty while somebody retypes it, which no setting is: kept apart until saved.
  const [hours, setHours] = useState<number | null>(Number(data.settings.weeklyHours));
  const [low, setLow] = useState<number | null>(data.settings.cuts[0]);
  const [high, setHigh] = useState<number | null>(data.settings.cuts[1]);
  const known: readonly Named[] = data.partners.map((p) => ({
    personId: p.personId,
    name: p.name ?? p.personId,
    ...(p.photo === undefined ? {} : { photo: p.photo }),
  }));
  // Everybody a search has answered: a chosen partner keeps their name after the next word.
  const [found, setFound] = useState<readonly Named[]>(known);
  const asked = useRef(0);
  const search = (q: string): void => {
    const turn = (asked.current += 1);
    void acting.call('CompensationPeopleNamed', { q }).then((done) => {
      if (!done.ok || turn !== asked.current) return;
      const people = (done.data as { people?: readonly Named[] } | null)?.people ?? [];
      setFound((was) => [
        ...was.filter((k) => !people.some((p) => p.personId === k.personId)),
        ...people,
      ]);
    });
  };
  const began = useRef(false);
  useEffect(() => {
    if (began.current || !data.canEdit) return;
    began.current = true;
    search('');
  });
  const set = <K extends keyof SettingsShape>(key: K, value: SettingsShape[K]): void => {
    setS((was) => ({ ...was, [key]: value }));
  };
  const off = !data.canEdit;
  const cutsOk = low !== null && high !== null && low > 0 && low < high && high < 100;
  const draft: SettingsShape | null =
    hours === null || hours <= 0 || !cutsOk
      ? null
      : { ...s, weeklyHours: String(hours), cuts: [low, high] };
  const changed = draft === null || told(draft) !== told(data.settings);
  return (
    // The page's title and its cards in one column, read top to bottom and centred.
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Header
        fallback={{
          title: t('settings.title', 'Compensation'),
          description: t('settings.description', 'How pay is read, and who may see it.'),
        }}
      />
      <Refusal error={acting.error} />
      {off ? (
        <Alert tone="info" title={t('settings.read_only', 'Only an administrator changes these')} />
      ) : null}
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('settings.group_pay', 'Pay')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Pick
            label={t('settings.currency', 'Currency')}
            value={s.currency}
            disabled={off}
            onChange={(v) => {
              set('currency', v);
            }}
            options={[...new Set([s.currency, ...CURRENCIES])].map((c) => ({ value: c, label: c }))}
            description={t(
              'settings.currency_description',
              'What new pay is in, and the currency the overview leads with. Pay in another is added up apart.',
            )}
          />
          <NumberField
            label={t('settings.weekly_hours', 'A full week')}
            hint={t(
              'settings.weekly_hours_description',
              'Hours a week for somebody with none of their own. It turns an hourly rate into a year.',
            )}
            value={hours}
            min={1}
            max={80}
            precision={2}
            disabled={off}
            invalid={hours === null || hours <= 0}
            onChange={setHours}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('settings.group_access', 'Who sees pay')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Field>
            <FieldLabel>{t('settings.partners', 'Who runs compensation')}</FieldLabel>
            <FieldControl>
              <Combobox
                label={t('settings.partners', 'Who runs compensation')}
                multiple
                chips
                disabled={off}
                onSearchChange={search}
                options={found.map((p) => ({
                  value: p.personId,
                  label: p.name,
                  icon: <Avatar size="xs" name={p.name} src={p.photo} />,
                }))}
                value={s.partners}
                onChange={(v) => {
                  set('partners', Array.isArray(v) ? (v as readonly string[]) : []);
                }}
              />
            </FieldControl>
            <FieldDescription>
              {t(
                'settings.partners_description',
                'They see everybody’s pay, change it, run review cycles and give the last approval. Administrators always can.',
              )}
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <span className="flex min-w-0 flex-col gap-1">
              <FieldLabel>
                {t('settings.managers_see_team', 'Managers see their team’s pay')}
              </FieldLabel>
              <FieldDescription>
                {t(
                  'settings.managers_see_team_description',
                  'Everybody below them, outside a review as well. In a review a manager always sees who they propose for.',
                )}
              </FieldDescription>
            </span>
            <FieldControl>
              <Switch
                disabled={off}
                checked={s.managersSeeTeam}
                onCheckedChange={(on) => {
                  set('managersSeeTeam', on);
                }}
              />
            </FieldControl>
          </Field>
          <Field orientation="horizontal">
            <span className="flex min-w-0 flex-col gap-1">
              <FieldLabel>
                {t('settings.employees_see_own', 'Employees see their own pay')}
              </FieldLabel>
              <FieldDescription>
                {t(
                  'settings.employees_see_own_description',
                  'Their pay and its history, without the notes or their band.',
                )}
              </FieldDescription>
            </span>
            <FieldControl>
              <Switch
                disabled={off}
                checked={s.employeesSeeOwn}
                onCheckedChange={(on) => {
                  set('employeesSeeOwn', on);
                }}
              />
            </FieldControl>
          </Field>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('settings.group_scores', 'Performance scores')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <NumberField
            label={t('settings.cut_low', 'A low score is below')}
            hint={t(
              'settings.cut_low_description',
              'In percent of the scale’s width, whatever the scale: 33.34 is the lowest third.',
            )}
            value={low}
            min={1}
            max={99}
            precision={2}
            suffix="%"
            disabled={off}
            invalid={!cutsOk}
            onChange={setLow}
          />
          <NumberField
            label={t('settings.cut_high', 'A high score is from')}
            hint={t(
              'settings.cut_high_description',
              'Above the first. A review’s guideline reads low, middle and high from these.',
            )}
            value={high}
            min={1}
            max={99}
            precision={2}
            suffix="%"
            disabled={off}
            invalid={!cutsOk}
            onChange={setHigh}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('settings.group_export', 'Export')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Pick
            label={t('settings.csv', 'CSV files are written with')}
            value={s.csv}
            disabled={off}
            onChange={(v) => {
              set('csv', v as SettingsShape['csv']);
            }}
            options={[
              { value: 'comma', label: t('settings.csv_comma', 'Comma, decimal point (1,234.50)') },
              {
                value: 'semicolon',
                label: t('settings.csv_semicolon', 'Semicolon, decimal comma (1.234,50)'),
              },
            ]}
            description={t(
              'settings.csv_description',
              'What a spreadsheet in your country opens cleanly.',
            )}
          />
        </CardContent>
      </Card>
      <FormSaveBar
        open={!off && changed}
        saving={acting.pending}
        onSave={() => {
          // An emptied number is marked where it stands; nothing is sent until it is filled.
          if (draft !== null) acting.run('SaveCompensationSettings', { input: draft });
        }}
        onDiscard={() => {
          setS(data.settings);
          setHours(Number(data.settings.weeklyHours));
          setLow(data.settings.cuts[0]);
          setHigh(data.settings.cuts[1]);
        }}
      />
    </div>
  );
}

/* ---------------------------------------------------------- components -- */

export function categoryLabel(category: string): string {
  switch (category) {
    case 'bonus':
      return t('settings.category_bonus', 'Bonus');
    case 'commission':
      return t('settings.category_commission', 'Commission');
    case 'allowance':
      return t('settings.category_allowance', 'Allowance');
    case 'equity':
      return t('settings.category_equity', 'Equity');
    case 'benefit':
      return t('settings.category_benefit', 'Benefit');
    default:
      return t('settings.category_other', 'Other');
  }
}

function ComponentDialog({
  initial,
  categories,
  acting,
  onClose,
}: {
  readonly initial: Component | null;
  readonly categories: readonly string[];
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [name, setName] = useState(initial?.name ?? '');
  const [frequency, setFrequency] = useState<string>(initial?.frequency ?? 'recurring');
  const [category, setCategory] = useState(initial?.category ?? categories[0] ?? 'bonus');
  const [unit, setUnit] = useState<string>(initial?.unit ?? 'amount');
  const [active, setActive] = useState(initial?.active ?? true);
  const fixed = t(
    'settings.fixed_once_made',
    'Fixed once made: pay already recorded was written with it.',
  );
  return (
    <Ask
      open
      onClose={onClose}
      title={
        initial === null
          ? t('settings.add_component', 'Add a component')
          : t('settings.edit_component', 'Edit {{name}}', { name: initial.name })
      }
      confirm={t('settings.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={name.trim() === ''}
      onConfirm={() => {
        acting.run(
          'SaveCompensationComponent',
          {
            input: {
              key: initial?.key ?? null,
              name: name.trim(),
              frequency,
              category,
              // One payment is an amount: a share of base pay has nothing to run across.
              unit: frequency === 'one_time' ? 'amount' : unit,
              active,
            },
          },
          onClose,
        );
      }}
    >
      <TextField label={t('settings.component_name', 'Name')} value={name} onChange={setName} />
      <Pick
        label={t('settings.component_frequency', 'It is paid')}
        value={frequency}
        onChange={setFrequency}
        disabled={initial !== null}
        options={[
          { value: 'recurring', label: t('settings.frequency_recurring', 'While it runs') },
          { value: 'one_time', label: t('settings.frequency_one_time', 'Once') },
        ]}
        {...(initial === null ? {} : { description: fixed })}
      />
      {frequency === 'recurring' ? (
        <Pick
          label={t('settings.component_unit', 'Entered as')}
          value={unit}
          onChange={setUnit}
          disabled={initial !== null}
          options={[
            { value: 'amount', label: t('settings.unit_amount', 'An amount') },
            { value: 'percent', label: t('settings.unit_percent', 'A percentage of base pay') },
          ]}
        />
      ) : null}
      <Pick
        label={t('settings.component_category', 'Kind')}
        value={category}
        onChange={setCategory}
        options={categories.map((c) => ({ value: c, label: categoryLabel(c) }))}
      />
      <Field orientation="horizontal">
        <span className="flex min-w-0 flex-col gap-1">
          <FieldLabel>{t('settings.component_active', 'In use')}</FieldLabel>
          <FieldDescription>
            {t(
              'settings.component_active_description',
              'Off, it can no longer be chosen; pay that already uses it stays.',
            )}
          </FieldDescription>
        </span>
        <FieldControl>
          <Switch checked={active} onCheckedChange={setActive} />
        </FieldControl>
      </Field>
    </Ask>
  );
}

export function Components(props: ScreenProps<ComponentsData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('settings.pay_components', 'pay components')}>
      {(data) => <ComponentsBody data={data} props={props} />}
    </Loaded>
  );
}

function ComponentsBody({
  data,
  props,
}: {
  readonly data: ComponentsData;
  readonly props: ScreenProps<ComponentsData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<{ readonly item: Component | null } | null>(null);
  const show = (item: Component | null): void => {
    acting.clear();
    setDialog({ item });
  };
  const columns: DataColumn<Component>[] = [
    {
      id: 'name',
      header: t('settings.component_name', 'Name'),
      cell: (c) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{c.name}</span>
          {c.active ? null : (
            <Badge size="sm" tone="warning">
              {t('settings.not_in_use', 'Not in use')}
            </Badge>
          )}
        </span>
      ),
    },
    {
      id: 'frequency',
      header: t('settings.component_frequency', 'It is paid'),
      hideOnCard: true,
      cell: (c) =>
        c.frequency === 'one_time'
          ? t('settings.frequency_one_time', 'Once')
          : c.unit === 'percent'
            ? t('settings.frequency_recurring_percent', 'While it runs, as a share of base pay')
            : t('settings.frequency_recurring', 'While it runs'),
    },
    {
      id: 'category',
      header: t('settings.component_category', 'Kind'),
      hideOnCard: true,
      cell: (c) => categoryLabel(c.category),
    },
    {
      id: 'people',
      header: t('settings.component_people', 'People'),
      numeric: true,
      cardTrailing: true,
      cell: (c) => String(c.people ?? 0),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Header
        fallback={{
          title: t('settings.components_title', 'Pay components'),
          description: t(
            'settings.components_description',
            'What pay is made of beside the base: what runs, like a target bonus, and what is paid once.',
          ),
        }}
        actions={
          data.canEdit ? (
            <Button
              variant="primary"
              startIcon={<icons.add aria-hidden />}
              onClick={() => {
                show(null);
              }}
            >
              {t('settings.add_component', 'Add a component')}
            </Button>
          ) : undefined
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      <Card>
        <DataTable
          fill
          label={t('settings.components_title', 'Pay components')}
          rows={data.components}
          rowId={(c) => c.key}
          describeRow={(c) => c.name}
          columns={columns}
          {...(data.canEdit
            ? {
                onRowClick: show,
                rowActions: (c: Component) => [
                  {
                    id: 'edit',
                    label: t('settings.edit', 'Edit'),
                    onSelect: () => {
                      show(c);
                    },
                  },
                ],
              }
            : {})}
          empty={<EmptyState title={t('settings.no_components', 'No components')} />}
        />
      </Card>
      {dialog === null ? null : (
        <ComponentDialog
          initial={dialog.item}
          categories={data.categories}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}
