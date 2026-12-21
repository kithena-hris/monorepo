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
  Input,
  NumberField,
  Switch,
  icons,
  type DataColumn,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import { Ask, CATEGORIES, Pick, Refusal, categoryLabel, useAct, type Acting } from './shared';
import type {
  Item,
  ItemsData,
  ScreenProps,
  Settings as SettingsShape,
  SettingsData,
} from './types';

/**
 * P7, how Payroll computes and who may run it, one option a row. P8, the pay
 * items a month is made of, each with the code a payroll provider knows it by.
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
    <Loaded load={props.load} what={t('settings.payrolls_settings', 'Payroll’s settings')}>
      {(data) => <SettingsBody data={data} props={props} />}
    </Loaded>
  );
}

/** What tells a change from none: 1.5 and 1.50 are one rate. */
const told = (x: SettingsShape): string =>
  JSON.stringify({ ...x, overtimeMultiplier: Number(x.overtimeMultiplier) });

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
  const [rate, setRate] = useState<number | null>(Number(data.settings.overtimeMultiplier));
  const [pct, setPct] = useState<number | null>(data.settings.thresholdPct);
  const [day, setDay] = useState<number | null>(
    data.settings.payDay.kind === 'day' ? data.settings.payDay.day : 25,
  );
  const set = <K extends keyof SettingsShape>(key: K, value: SettingsShape[K]): void => {
    setS((was) => ({ ...was, [key]: value }));
  };
  const off = !data.canEdit;
  const fixed = s.payDay.kind === 'day';
  const draft: SettingsShape | null =
    rate === null || pct === null || (fixed && day === null)
      ? null
      : {
          ...s,
          overtimeMultiplier: String(rate),
          thresholdPct: pct,
          payDay: s.payDay.kind === 'day' ? { ...s.payDay, day: day ?? 25 } : s.payDay,
        };
  const changed = draft === null || told(draft) !== told(data.settings);
  const people = data.people.map((p) => ({
    value: p.personId,
    label: p.name,
    icon: <Avatar size="xs" name={p.name} src={p.photo} />,
  }));
  const many = (v: string | readonly string[] | null): readonly string[] =>
    Array.isArray(v) ? (v as readonly string[]) : [];
  return (
    // The page's title and its cards in one column, read top to bottom and centred.
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-4">
      <Header
        fallback={{
          title: t('settings.title', 'Payroll'),
          description: t('settings.description', 'How a month is computed, and who may run it.'),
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
              'What a new salary is in, and the currency the overview adds up. Somebody paid in another is listed apart.',
            )}
          />
          <Pick
            label={t('settings.pay_day', 'Pay day')}
            value={s.payDay.kind}
            disabled={off}
            onChange={(v) => {
              set(
                'payDay',
                v === 'day' ? { kind: 'day', day: day ?? 25 } : { kind: 'last_working_day' },
              );
            }}
            options={[
              {
                value: 'last_working_day',
                label: t('settings.pay_day_last', 'The last working day of the month'),
              },
              { value: 'day', label: t('settings.pay_day_fixed', 'The same day every month') },
            ]}
            description={t(
              'settings.pay_day_description',
              'What a new run’s pay date starts as. It can be changed on each run.',
            )}
          />
          {fixed ? (
            <NumberField
              label={t('settings.day_of_month', 'Day of the month')}
              hint={t(
                'settings.day_of_month_description',
                '1 to 31. A weekend moves to the Friday before; a month too short ends on its last working day.',
              )}
              value={day}
              min={1}
              max={31}
              precision={0}
              disabled={off}
              invalid={day === null}
              onChange={(n) => {
                setDay(n === null ? null : Math.round(n));
              }}
            />
          ) : null}
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('settings.group_rules', 'Part months and overtime')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <Pick
            label={t('settings.proration', 'A part month is paid by')}
            value={s.proration}
            disabled={off}
            onChange={(v) => {
              set('proration', v as SettingsShape['proration']);
            }}
            options={[
              {
                value: 'calendar_days',
                label: t('settings.proration_calendar', 'Calendar days of the month'),
              },
              {
                value: 'working_days',
                label: t('settings.proration_working', 'Working days, Monday to Friday'),
              },
              {
                value: 'thirtieths',
                label: t('settings.proration_thirtieths', 'Thirtieths: every month is 30 days'),
              },
            ]}
            description={t(
              'settings.proration_description',
              'For somebody who joins, leaves or changes salary inside a month, and for a day of unpaid leave. Public holidays count as working days.',
            )}
          />
          <NumberField
            label={t('settings.overtime', 'Overtime is paid at')}
            hint={t(
              'settings.overtime_description',
              'Times the hourly rate: 1.25 pays an overtime hour a quarter more. Between 1 and 9.99.',
            )}
            value={rate}
            min={1}
            max={9.99}
            step={0.05}
            precision={2}
            suffix="×"
            disabled={off}
            invalid={rate === null}
            onChange={(n) => {
              setRate(n === null ? null : Number(n.toFixed(2)));
            }}
          />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('settings.group_approval', 'Checks and approval')}</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-5">
          <NumberField
            label={t('settings.threshold', 'Flag a change of more than')}
            hint={t(
              'settings.threshold_description',
              'Somebody whose total moves by more than this on last month is flagged for a look. 1 to 100.',
            )}
            value={pct}
            min={1}
            max={100}
            precision={0}
            suffix="%"
            disabled={off}
            invalid={pct === null}
            onChange={(n) => {
              setPct(n === null ? null : Math.round(n));
            }}
          />
          <Field>
            <FieldLabel>{t('settings.preparers', 'Who prepares a run')}</FieldLabel>
            <FieldControl>
              <Combobox
                label={t('settings.preparers', 'Who prepares a run')}
                multiple
                chips
                disabled={off}
                options={people}
                value={s.preparers}
                onChange={(v) => {
                  set('preparers', many(v));
                }}
              />
            </FieldControl>
            <FieldDescription>
              {t(
                'settings.preparers_description',
                'They see everybody’s pay, change it and send a run for approval. Administrators always can.',
              )}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel>{t('settings.approvers', 'Who approves a run')}</FieldLabel>
            <FieldControl>
              <Combobox
                label={t('settings.approvers', 'Who approves a run')}
                multiple
                chips
                disabled={off}
                options={people}
                value={s.approvers}
                onChange={(v) => {
                  set('approvers', many(v));
                }}
              />
            </FieldControl>
            <FieldDescription>
              {t(
                'settings.approvers_description',
                'They see everybody’s pay and approve, send back or reopen a run. Administrators always can.',
              )}
            </FieldDescription>
          </Field>
          <Field orientation="horizontal">
            <span className="flex min-w-0 flex-col gap-1">
              <FieldLabel>{t('settings.second_approver', 'A second person approves')}</FieldLabel>
              <FieldDescription>
                {t(
                  'settings.second_approver_description',
                  'Whoever sent a run for approval cannot approve it themselves.',
                )}
              </FieldDescription>
            </span>
            <FieldControl>
              <Switch
                disabled={off}
                checked={s.secondApprover}
                onCheckedChange={(on) => {
                  set('secondApprover', on);
                }}
              />
            </FieldControl>
          </Field>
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
              'What a spreadsheet in your country opens cleanly. An export can still choose the other.',
            )}
          />
        </CardContent>
      </Card>
      {data.keepsBank ? null : (
        <Alert tone="info" title={t('settings.no_bank_key', 'Bank accounts are not kept yet')}>
          {t(
            'settings.no_bank_key_description',
            'This installation has no key to encrypt them with, so the payments file leaves the account column empty.',
          )}
        </Alert>
      )}
      <FormSaveBar
        open={!off && changed}
        saving={acting.pending}
        onSave={() => {
          // An emptied number is marked where it stands; nothing is sent until it is filled.
          if (draft !== null) acting.run('SavePayrollSettings', { input: draft });
        }}
        onDiscard={() => {
          setS(data.settings);
          setRate(Number(data.settings.overtimeMultiplier));
          setPct(data.settings.thresholdPct);
          setDay(data.settings.payDay.kind === 'day' ? data.settings.payDay.day : 25);
        }}
      />
    </div>
  );
}

/* --------------------------------------------------------------- items -- */

function ItemDialog({
  initial,
  acting,
  onClose,
}: {
  readonly initial: Item | null;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [name, setName] = useState(initial?.name ?? '');
  const [kind, setKind] = useState<string>(initial?.kind ?? 'earning');
  const [category, setCategory] = useState<string>(initial?.category ?? 'allowance');
  const [code, setCode] = useState(initial?.code ?? '');
  const [active, setActive] = useState(initial?.active ?? true);
  const system = initial?.system === true;
  return (
    <Ask
      open
      onClose={onClose}
      title={
        initial === null
          ? t('settings.add_item', 'Add pay item')
          : t('settings.edit_item', 'Edit {{name}}', { name: initial.name })
      }
      confirm={t('settings.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={name.trim() === ''}
      onConfirm={() => {
        acting.run(
          'SavePayrollItem',
          {
            input: {
              key: initial?.key ?? null,
              name: name.trim(),
              kind,
              category,
              code: code.trim() === '' ? null : code.trim(),
              active,
            },
          },
          onClose,
        );
      }}
    >
      <Field>
        <FieldLabel>{t('settings.item_name', 'Name')}</FieldLabel>
        <FieldControl>
          <Input
            value={name}
            onChange={(e) => {
              setName(e.target.value);
            }}
          />
        </FieldControl>
      </Field>
      <Pick
        label={t('settings.item_kind', 'It is')}
        value={kind}
        onChange={setKind}
        disabled={initial !== null}
        options={[
          { value: 'earning', label: t('settings.kind_earning', 'Added to pay') },
          { value: 'deduction', label: t('settings.kind_deduction', 'Taken off pay') },
        ]}
        {...(initial === null
          ? {}
          : {
              description: t(
                'settings.kind_fixed',
                'Fixed once made: months already approved were computed with it.',
              ),
            })}
      />
      <Pick
        label={t('settings.item_category', 'Column in the run')}
        value={category}
        onChange={setCategory}
        disabled={system}
        options={CATEGORIES.filter(
          (c) => system || !['salary', 'overtime', 'unpaid_leave', 'retro'].includes(c),
        ).map((c) => ({ value: c, label: categoryLabel(c) }))}
      />
      <Field>
        <FieldLabel>{t('settings.item_code', 'Provider code')}</FieldLabel>
        <FieldControl>
          <Input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
            }}
          />
        </FieldControl>
        <FieldDescription>
          {t(
            'settings.item_code_description',
            'The wage type number your payroll provider uses for it. Written beside every line in an export.',
          )}
        </FieldDescription>
      </Field>
      {system ? null : (
        <Field orientation="horizontal">
          <span className="flex min-w-0 flex-col gap-1">
            <FieldLabel>{t('settings.item_active', 'In use')}</FieldLabel>
            <FieldDescription>
              {t(
                'settings.item_active_description',
                'Off, it can no longer be chosen; lines that already use it stay.',
              )}
            </FieldDescription>
          </span>
          <FieldControl>
            <Switch checked={active} onCheckedChange={setActive} />
          </FieldControl>
        </Field>
      )}
    </Ask>
  );
}

export function Items(props: ScreenProps<ItemsData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('settings.pay_items', 'pay items')}>
      {(data) => <ItemsBody data={data} props={props} />}
    </Loaded>
  );
}

function ItemsBody({
  data,
  props,
}: {
  readonly data: ItemsData;
  readonly props: ScreenProps<ItemsData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<{ readonly item: Item | null } | null>(null);
  const show = (item: Item | null): void => {
    acting.clear();
    setDialog({ item });
  };
  const columns: DataColumn<Item>[] = [
    {
      id: 'name',
      header: t('settings.item_name', 'Name'),
      cell: (i) => (
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-medium">{i.name}</span>
          {i.system === true ? (
            <Badge size="sm" tone="neutral">
              {t('settings.built_in', 'Built in')}
            </Badge>
          ) : null}
          {i.active === false ? (
            <Badge size="sm" tone="warning">
              {t('settings.not_in_use', 'Not in use')}
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: 'kind',
      header: t('settings.item_kind', 'It is'),
      hideOnCard: true,
      cell: (i) =>
        i.kind === 'deduction'
          ? t('settings.kind_deduction', 'Taken off pay')
          : t('settings.kind_earning', 'Added to pay'),
    },
    {
      id: 'category',
      header: t('settings.item_category', 'Column in the run'),
      hideOnCard: true,
      cell: (i) => categoryLabel(i.category),
    },
    {
      id: 'code',
      header: t('settings.item_code', 'Provider code'),
      cardTrailing: true,
      cell: (i) => i.code ?? <span className="text-fg-subtle">—</span>,
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Header
        fallback={{
          title: t('settings.pay_items_title', 'Pay items'),
          description: t(
            'settings.pay_items_description',
            'What a month’s pay is made of, each with the code your payroll provider knows it by.',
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
              {t('settings.add_item', 'Add pay item')}
            </Button>
          ) : undefined
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      <Card>
        <DataTable
          fill
          label={t('settings.pay_items_title', 'Pay items')}
          rows={data.items}
          rowId={(i) => i.key}
          describeRow={(i) => i.name}
          columns={columns}
          {...(data.canEdit
            ? {
                onRowClick: show,
                rowActions: (i: Item) => [
                  {
                    id: 'edit',
                    label: t('settings.edit', 'Edit'),
                    onSelect: () => {
                      show(i);
                    },
                  },
                ],
              }
            : {})}
          empty={<EmptyState title={t('settings.no_items', 'No pay items')} />}
        />
      </Card>
      {dialog === null ? null : (
        <ItemDialog
          initial={dialog.item}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      )}
    </div>
  );
}
