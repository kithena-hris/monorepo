import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardToolbar,
  ChipGroup,
  ChipGroupItem,
  DataTable,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  KeyValues,
  Stat,
  Textarea,
  WidgetGrid,
  icons,
  numberFormat,
  type DataColumn,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { Header, type Crumb } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import {
  Amount,
  AmountField,
  Ask,
  CATEGORIES,
  Delta,
  Faced,
  Flags,
  ListToolbar,
  Pick,
  Refusal,
  StateBadge,
  To,
  categoryLabel,
  choicesOf,
  condsOf,
  day,
  download,
  hiddenOf,
  isMonth,
  minorOf,
  monthName,
  payTypeLabel,
  unitLabel,
  useAct,
  usePaged,
  type Acting,
} from './shared';
import { Suggestions, employeeSuggestions, runSuggestions } from './suggestions';
import type {
  Absence,
  Act,
  Category,
  FileAnswer,
  Item,
  Line,
  LossOfPay,
  Period,
  Row,
  RunData,
  RunEmployeeData,
  ScreenProps,
  TimeFacts,
  Totals,
} from './types';

/**
 * P3, a month as a table, one row an employee: narrowed, grouped and ordered
 * by its toolbar, moved through its states from its header, and written to a
 * file. P4, one employee's month, line by line. The rows, the subtotals and
 * the totals are Payroll's: the screen never adds two amounts.
 */

const VIEWS = ['all', 'attention', 'changed', 'retro', 'joiners', 'leavers'] as const;

function viewLabel(view: string): string {
  switch (view) {
    case 'attention':
      return t('run.view_attention', 'Needs attention');
    case 'changed':
      return t('run.view_changed', 'Changed');
    case 'retro':
      return t('run.view_retrospective', 'Retrospective');
    case 'joiners':
      return t('run.view_joiners', 'Joiners');
    case 'leavers':
      return t('run.view_leavers', 'Leavers');
    default:
      return t('run.view_all', 'Everybody');
  }
}

const sorts = () => [
  { value: 'name:asc', label: t('run.sort_name', 'Name') },
  { value: 'department:asc', label: t('run.sort_department', 'Department') },
  { value: 'total:desc', label: t('run.sort_total_most', 'Total, highest first') },
  { value: 'total:asc', label: t('run.sort_total_least', 'Total, lowest first') },
  { value: 'base:desc', label: t('run.sort_base', 'Base pay, highest first') },
  { value: 'gross:desc', label: t('run.sort_gross', 'Gross, highest first') },
  { value: 'delta:desc', label: t('run.sort_delta_up', 'Change, biggest rise first') },
  { value: 'delta:asc', label: t('run.sort_delta_down', 'Change, biggest fall first') },
];

const GROUPS = [
  'department',
  'location',
  'entity',
  'costCentre',
  'manager',
  'payType',
  'currency',
] as const;

function actLabel(act: Act): string {
  switch (act) {
    case 'submit':
      return t('run.act_submit', 'Send for approval');
    case 'approve':
      return t('run.act_approve', 'Approve');
    case 'send_back':
      return t('run.act_send_back', 'Send back');
    case 'mark_paid':
      return t('run.act_mark_paid', 'Mark as paid');
    case 'reopen':
      return t('run.act_reopen', 'Reopen');
  }
}

/** Where a month stands, in a sentence under its title. */
function standing(period: Period): string {
  switch (period.state) {
    case 'open':
      return period.reason === null
        ? t('run.standing_open', 'Being prepared. Pay date {{date}}.', {
            date: day(period.payDate),
          })
        : t('run.standing_reopened', 'Being prepared. Last note: {{reason}}', {
            reason: period.reason,
          });
    case 'in_review':
      return t('run.standing_in_review', 'Sent by {{name}}. Pay date {{date}}.', {
        name: period.submittedBy ?? t('run.somebody', 'somebody'),
        date: day(period.payDate),
      });
    case 'approved':
      return t('run.standing_approved', 'Approved by {{name}} on {{on}}. Pay date {{date}}.', {
        name: period.approvedBy ?? t('run.somebody', 'somebody'),
        on: day(period.approvedAt),
        date: day(period.payDate),
      });
    case 'paid':
      return t('run.standing_paid', 'Approved by {{name}}. Paid on {{date}}.', {
        name: period.approvedBy ?? t('run.somebody', 'somebody'),
        date: day(period.paidOn),
      });
  }
}

/* ------------------------------------------------------------ dialogs -- */

/** Moving a month: sending back and reopening say why; paying says when. */
function MoveDialog({
  act,
  month,
  period,
  blocking,
  acting,
  onClose,
}: {
  readonly act: Act;
  readonly month: string;
  readonly period: Period;
  readonly blocking: number;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [reason, setReason] = useState('');
  const [paidOn, setPaidOn] = useState<string | null>(period.payDate);
  const needsReason = act === 'send_back' || act === 'reopen';
  const name = monthName(month);
  const description =
    act === 'submit'
      ? t(
          'run.submit_description',
          'Nothing in {{month}} can be changed while it waits for approval.',
          { month: name },
        )
      : act === 'approve'
        ? t(
            'run.approve_description',
            'Approving fixes every figure of {{month}} as it stands now. A change made later is paid as back pay in the next month.',
            { month: name },
          )
        : act === 'send_back'
          ? t('run.send_back_description', '{{month}} goes back to whoever prepares it.', {
              month: name,
            })
          : act === 'mark_paid'
            ? t('run.mark_paid_description', 'Records that {{month}} was paid.', { month: name })
            : t(
                'run.reopen_description',
                'The approved figures of {{month}} are dropped and it is computed again. Files already exported no longer match.',
                { month: name },
              );
  return (
    <Ask
      open
      onClose={onClose}
      title={t('run.move_title', '{{action}}: {{month}}', { action: actLabel(act), month: name })}
      description={description}
      confirm={actLabel(act)}
      destructive={act === 'reopen'}
      pending={acting.pending}
      error={acting.error}
      disabled={
        (needsReason && reason.trim() === '') ||
        (act === 'mark_paid' && paidOn === null) ||
        (act === 'submit' && blocking > 0)
      }
      onConfirm={() => {
        acting.run(
          'MovePayrollRun',
          {
            month,
            input: {
              act,
              ...(needsReason ? { reason: reason.trim() } : {}),
              ...(act === 'mark_paid' && paidOn !== null ? { paidOn } : {}),
            },
          },
          onClose,
        );
      }}
    >
      {act === 'submit' && blocking > 0 ? (
        <Alert tone="warning" title={t('run.cannot_send_yet', 'This run cannot be sent yet')}>
          {t(
            'run.cannot_send_why',
            {
              one: '{{count}} employee has no salary, no hours or a total below zero. Fix them, or leave them out of payroll.',
              other:
                '{{count}} employees have no salary, no hours or a total below zero. Fix them, or leave them out of payroll.',
            },
            { count: blocking },
          )}
        </Alert>
      ) : null}
      {needsReason ? (
        <Field>
          <FieldLabel>{t('run.reason', 'Reason')}</FieldLabel>
          <FieldControl>
            <Textarea
              autoResize
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
              }}
            />
          </FieldControl>
          <FieldDescription>
            {t('run.reason_description', 'Kept in the activity log and shown on the run.')}
          </FieldDescription>
        </Field>
      ) : null}
      {act === 'mark_paid' ? (
        <Field>
          <FieldLabel>{t('run.paid_on', 'Paid on')}</FieldLabel>
          <FieldControl>
            <DatePicker label={t('run.paid_on', 'Paid on')} value={paidOn} onChange={setPaidOn} />
          </FieldControl>
        </Field>
      ) : null}
    </Ask>
  );
}

function PayDateDialog({
  month,
  period,
  acting,
  onClose,
}: {
  readonly month: string;
  readonly period: Period;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [payDate, setPayDate] = useState<string | null>(period.payDate);
  return (
    <Ask
      open
      onClose={onClose}
      title={t('run.pay_date_title', 'Pay date for {{month}}', { month: monthName(month) })}
      description={t(
        'run.pay_date_description',
        'The day the money should arrive. It is written into the payments file.',
      )}
      confirm={t('run.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={payDate === null}
      onConfirm={() => {
        acting.run('SetPayrollPayDate', { month, input: { payDate } }, onClose);
      }}
    >
      <Field>
        <FieldLabel>{t('run.pay_date', 'Pay date')}</FieldLabel>
        <FieldControl>
          <DatePicker label={t('run.pay_date', 'Pay date')} value={payDate} onChange={setPayDate} />
        </FieldControl>
      </Field>
    </Ask>
  );
}

/** A one-off line for one employee or a selection: a bonus, a deduction. */
export function AdjustmentDialog({
  month,
  people,
  items,
  currency,
  acting,
  onClose,
}: {
  readonly month: string;
  readonly people: readonly { readonly personId: string; readonly name: string }[];
  readonly items: readonly Item[];
  readonly currency: string;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const choices = items.filter((i) => i.system !== true && i.active !== false);
  const [itemKey, setItemKey] = useState(choices[0]?.key ?? '');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const item = choices.find((i) => i.key === itemKey);
  const minor = minorOf(amount, currency);
  const only = people.length === 1 ? people[0] : undefined;
  return (
    <Ask
      open
      onClose={onClose}
      title={
        only === undefined
          ? t(
              'run.adjust_many',
              { one: 'Add to {{count}} employee', other: 'Add to {{count}} employees' },
              { count: people.length },
            )
          : t('run.adjust_one', 'Add to {{name}}’s {{month}}', {
              name: only.name,
              month: monthName(month),
            })
      }
      description={t(
        'run.adjust_description',
        'A line for this month only. For something paid every month, add it on the employee’s page.',
      )}
      confirm={t('run.add', 'Add')}
      pending={acting.pending}
      error={acting.error}
      disabled={item === undefined || minor === null || minor === 0}
      onConfirm={() => {
        acting.run(
          'AddPayrollAdjustments',
          {
            month,
            input: {
              personIds: people.map((p) => p.personId),
              itemKey,
              amountMinor: minor,
              note: note.trim() === '' ? null : note.trim(),
            },
          },
          onClose,
        );
      }}
    >
      {choices.length === 0 ? (
        <Alert tone="info" title={t('run.no_items', 'No pay items to choose from')}>
          {t('run.no_items_description', 'Add one under Settings, Payroll, Pay items.')}
        </Alert>
      ) : (
        <>
          <Pick
            label={t('run.pay_item', 'Pay item')}
            value={itemKey}
            onChange={setItemKey}
            options={choices.map((i) => ({
              value: i.key,
              label:
                i.kind === 'deduction'
                  ? t('run.item_deduction', '{{name}} (deduction)', { name: i.name })
                  : i.name,
            }))}
          />
          <AmountField
            label={
              only === undefined ? t('run.amount_each', 'Amount each') : t('run.amount', 'Amount')
            }
            value={amount}
            onChange={setAmount}
            currency={currency}
            invalid={amount !== '' && minor === null}
            description={
              item?.kind === 'deduction'
                ? t('run.deduction_hint', 'Taken off the total.')
                : t('run.earning_hint', 'Added to the total. A minus takes it off.')
            }
          />
          <Field>
            <FieldLabel>{t('run.note', 'Note')}</FieldLabel>
            <FieldControl>
              <Input
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
            </FieldControl>
            <FieldDescription>
              {t('run.note_description', 'Written beside the line in the file.')}
            </FieldDescription>
          </Field>
        </>
      )}
    </Ask>
  );
}

/** A month as a file: a workbook of everything, or one table as a CSV. */
function ExportDialog({
  data,
  search,
  acting,
  onClose,
}: {
  readonly data: RunData;
  readonly search: Readonly<Record<string, string>> | undefined;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const narrowed = data.count.shown !== data.count.all;
  const [format, setFormat] = useState('xlsx');
  const [layout, setLayout] = useState('summary');
  const [scope, setScope] = useState(narrowed ? 'shown' : 'everybody');
  const [csv, setCsv] = useState('default');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const save = (): void => {
    setWorking(true);
    setError(null);
    void acting
      .call('ExportPayrollRun', {
        month: data.month,
        input: {
          format,
          layout,
          csv: csv === 'default' ? null : csv,
          everybody: scope === 'everybody',
          view: search?.['view'] ?? 'all',
          q: search?.['q'] ?? '',
          conds: JSON.stringify(condsOf(search)),
          match: search?.['match'] === 'any' ? 'any' : 'all',
        },
      })
      .then((done) => {
        setWorking(false);
        if (!done.ok) {
          setError(done.message);
          return;
        }
        download(done.data as FileAnswer);
        onClose();
      });
  };
  return (
    <Ask
      open
      onClose={onClose}
      title={t('run.export_title', 'Export {{month}}', { month: monthName(data.month) })}
      description={
        data.final
          ? t(
              'run.export_final',
              'The approved figures, with who approved them and a checksum of the run.',
            )
          : t(
              'run.export_preliminary',
              'This run is not approved yet: the file is named preliminary and its figures can still change.',
            )
      }
      confirm={t('run.download', 'Download')}
      pending={working}
      error={error}
      onConfirm={save}
    >
      <Pick
        label={t('run.format', 'Format')}
        value={format}
        onChange={setFormat}
        options={[
          { value: 'xlsx', label: t('run.format_xlsx', 'Excel workbook (.xlsx)') },
          { value: 'csv', label: t('run.format_csv', 'CSV') },
        ]}
        description={
          format === 'xlsx'
            ? t(
                'run.format_xlsx_description',
                'Four sheets: one row an employee, every line, the payments, and about this run.',
              )
            : t('run.format_csv_description', 'One table, for a bank, a provider or a script.')
        }
      />
      {format === 'csv' ? (
        <>
          <Pick
            label={t('run.table', 'Table')}
            value={layout}
            onChange={setLayout}
            options={[
              { value: 'summary', label: t('run.layout_summary', 'One row an employee') },
              { value: 'lines', label: t('run.layout_lines', 'Every line of every employee') },
              {
                value: 'payments',
                label: t('run.layout_payments', 'Payments: name, account, amount'),
              },
            ]}
            description={
              layout === 'payments'
                ? t(
                    'run.layout_payments_description',
                    'What your bank or payment provider needs to pay everybody. Preliminary pay is before tax: pay only what your payroll provider confirms.',
                  )
                : layout === 'lines'
                  ? t(
                      'run.layout_lines_description',
                      'Each pay item with its provider code, for import into payroll software.',
                    )
                  : t(
                      'run.layout_summary_description',
                      'The table on this page, with a column for each kind of pay.',
                    )
            }
          />
          <Pick
            label={t('run.csv_style', 'Separator')}
            value={csv}
            onChange={setCsv}
            options={[
              { value: 'default', label: t('run.csv_default', 'As set in Payroll’s settings') },
              { value: 'comma', label: t('run.csv_comma', 'Comma, decimal point (1,234.50)') },
              {
                value: 'semicolon',
                label: t('run.csv_semicolon', 'Semicolon, decimal comma (1.234,50)'),
              },
            ]}
          />
        </>
      ) : null}
      {narrowed ? (
        <Pick
          label={t('run.who', 'Who')}
          value={scope}
          onChange={setScope}
          options={[
            {
              value: 'shown',
              label: t(
                'run.scope_shown',
                { one: 'The {{count}} employee shown', other: 'The {{count}} employees shown' },
                { count: data.count.shown },
              ),
            },
            {
              value: 'everybody',
              label: t('run.scope_everybody', 'Everybody in the run ({{count}})', {
                count: String(data.count.all),
              }),
            },
          ]}
        />
      ) : null}
    </Ask>
  );
}

/* ---------------------------------------------------------- the month -- */

export function Run(props: ScreenProps<RunData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('run.this_pay_run', 'this pay run')}>
      {(data) => <RunBody data={data} props={props} />}
    </Loaded>
  );
}

type Dialog =
  | { readonly kind: 'move'; readonly act: Act }
  | { readonly kind: 'payDate' }
  | { readonly kind: 'export' }
  | { readonly kind: 'adjust'; readonly people: readonly Row[] };

/** The acts in the order a month moves: the way forward first. */
const FORWARD: readonly Act[] = ['submit', 'approve', 'mark_paid'];

function TotalsBand({ totals }: { readonly totals: readonly Totals[] }): JSX.Element | null {
  const own = totals[0];
  if (own === undefined) return null;
  const others = totals.slice(1);
  return (
    <>
      <WidgetGrid size="sm" fill>
        <Stat
          label={t('run.total_to_pay', 'Total to pay')}
          tone="chart-1"
          icon={<icons.payroll aria-hidden />}
          iconPosition="start"
          value={<Amount minor={own.totalMinor} currency={own.currency} />}
          description={
            own.deltaMinor === 0 ? (
              t('run.same_as_last_month', 'As last month')
            ) : (
              <>
                <Delta minor={own.deltaMinor} currency={own.currency} />{' '}
                {t('run.on_last_month', 'on last month')}
              </>
            )
          }
        />
        <Stat
          label={t('run.gross', 'Gross')}
          tone="chart-2"
          icon={<icons.add aria-hidden />}
          iconPosition="start"
          value={<Amount minor={own.grossMinor} currency={own.currency} />}
        />
        <Stat
          label={t('run.deductions', 'Deductions')}
          tone="chart-3"
          icon={<icons.remove aria-hidden />}
          iconPosition="start"
          value={<Amount minor={own.deductionsMinor} currency={own.currency} />}
        />
        <Stat
          label={t('run.employees', 'Employees')}
          tone="chart-4"
          icon={<icons.people aria-hidden />}
          iconPosition="start"
          value={String(own.employees)}
        />
      </WidgetGrid>
      {others.length === 0 ? null : (
        <p className="text-sm text-fg-muted">
          {t('run.other_currencies', 'In other currencies, never added to the above:')}{' '}
          {others.map((x, i) => (
            <span key={x.currency}>
              {i === 0 ? '' : ', '}
              <Amount minor={x.totalMinor} currency={x.currency} /> (
              {t(
                'run.count_employees',
                { one: '{{count}} employee', other: '{{count}} employees' },
                { count: x.employees },
              )}
              )
            </span>
          ))}
        </p>
      )}
    </>
  );
}

/** A group's sum for a column as Payroll added it, one currency a line: never two currencies added. */
function sums(
  totals: readonly Totals[],
  pick: (totals: Totals) => number,
  /** A change on last month, so it carries its sign as each row's does. */
  change = false,
): JSX.Element {
  return (
    <span className="flex flex-col items-end">
      {totals.map((x) =>
        change ? (
          <Delta key={x.currency} minor={pick(x)} currency={x.currency} />
        ) : (
          <Amount key={x.currency} minor={pick(x)} currency={x.currency} />
        ),
      )}
    </span>
  );
}

/** Payroll › Pay runs › December 2026: the month is a menu of the others. */
Run.crumbs = (props: ScreenProps<RunData>): readonly Crumb[] => {
  const data = props.load.status === 'ready' ? props.load.data : undefined;
  const month = data?.month ?? props.params?.['month'];
  if (!isMonth(month)) return [];
  return [
    {
      label: monthName(month),
      others: {
        label: t('run.months', 'Months'),
        items: (data?.months ?? [month]).filter(isMonth).map((m) => ({
          href: `/payroll/runs/${m}`,
          label: monthName(m),
          current: m === month,
        })),
      },
    },
  ];
};

function RunBody({
  data,
  props,
}: {
  readonly data: RunData;
  readonly props: ScreenProps<RunData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [selected, setSelected] = useState<readonly string[]>([]);
  const { period, month } = data;
  const search = props.search;
  const view = search?.['view'] ?? 'all';
  const group = search?.['group'] ?? '';
  const hidden = hiddenOf(search);
  const paged = usePaged(data.groups, data.next, group, props.onLoadMore);
  const { rows } = paged;
  const currency = data.allTotals[0]?.currency ?? rows[0]?.currency ?? 'EUR';
  const open = (to: string): void => {
    props.onNavigate?.(to);
  };
  // A column for each kind of pay anybody in the run has.
  const present = CATEGORIES.filter((c) =>
    data.allTotals.some((x) => (x.byCategory[c] ?? 0) !== 0),
  );
  const money = (
    id: string,
    header: string,
    pick: (row: Row) => number,
    sum: (totals: Totals) => number,
    extra: Partial<DataColumn<Row>> = {},
  ): DataColumn<Row> => ({
    id,
    header,
    numeric: true,
    width: '8.5rem',
    hideOnCard: true,
    cell: (r) => {
      const minor = pick(r);
      return minor === 0 ? (
        <span className="text-fg-subtle">—</span>
      ) : (
        <Amount minor={minor} currency={r.currency} signed />
      );
    },
    aggregate: (leaves) => sums(paged.totalsOf(leaves), sum),
    ...extra,
  });
  /** Hours or days as Time Off counted them: "—" where it said nothing. */
  const counted = (
    id: string,
    header: string,
    pick: (time: TimeFacts) => string | null,
  ): DataColumn<Row> => ({
    id,
    header,
    numeric: true,
    width: '6.5rem',
    hideOnCard: true,
    cell: (r) => {
      const said = r.time == null ? null : pick(r.time);
      return said === null ? (
        <span className="text-fg-subtle">—</span>
      ) : (
        numberFormat({ maximumFractionDigits: 2 }).format(Number(said))
      );
    },
  });
  const all: DataColumn<Row>[] = [
    {
      id: 'name',
      header: t('run.employee', 'Employee'),
      width: '16rem',
      sticky: true,
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar size="sm" name={r.name} src={r.photo} aria-hidden />
          <span className="flex min-w-0 flex-col">
            <To href={`/payroll/runs/${month}/${r.personId}`} onNavigate={props.onNavigate}>
              {r.name}
            </To>
            <span className="truncate text-xs text-fg-muted">
              {[r.number, r.payType === 'hourly' ? payTypeLabel('hourly') : null]
                .filter((x) => x !== null && x !== '')
                .join(' · ')}
            </span>
          </span>
        </span>
      ),
    },
    {
      id: 'department',
      header: t('run.department', 'Department'),
      width: '10rem',
      cell: (r) => r.department ?? <span className="text-fg-subtle">—</span>,
    },
    // What Time Off counted for the month, once it has said anything of anybody.
    ...(data.timed === true
      ? [
          counted('worked', t('run.hours_worked', 'Hours worked'), (x) => x.workedHours),
          counted('overtime', t('run.overtime_hours', 'Overtime hours'), (x) => x.overtimeHours),
          counted('unpaid', t('run.unpaid_days', 'Unpaid days'), (x) => x.unpaidDays),
          counted('leave', t('run.leave_taken', 'Leave taken'), (x) => x.leaveDays),
          counted('leave_left', t('run.leave_left', 'Leave left'), (x) => x.leaveLeftDays),
          counted(
            'leave_pending',
            t('run.leave_pending', 'Leave pending'),
            (x) => x.leavePendingDays,
          ),
        ]
      : []),
    ...present.map((c: Category) =>
      money(
        `cat_${c}`,
        categoryLabel(c),
        (r) => r.byCategory[c] ?? 0,
        (x) => x.byCategory[c] ?? 0,
        // A change made after its month was approved stands out, as it does in a file.
        c === 'retro'
          ? {
              cell: (r) =>
                (r.byCategory.retro ?? 0) === 0 ? (
                  <span className="text-fg-subtle">—</span>
                ) : (
                  <Badge tone="warning">
                    <Amount minor={r.byCategory.retro ?? 0} currency={r.currency} signed />
                  </Badge>
                ),
            }
          : {},
      ),
    ),
    // What the month pays less than a full one, when anybody's does.
    ...(data.allTotals.some((x) => x.lossMinor !== 0)
      ? [
          money(
            'loss',
            t('run.loss_of_pay', 'Loss of pay'),
            (r) => -r.lossMinor,
            (x) => -x.lossMinor,
          ),
        ]
      : []),
    money(
      'gross',
      t('run.gross', 'Gross'),
      (r) => r.grossMinor,
      (x) => x.grossMinor,
    ),
    money(
      'deductions',
      t('run.deductions', 'Deductions'),
      (r) => r.deductionsMinor,
      (x) => x.deductionsMinor,
    ),
    money(
      'total',
      t('run.total', 'Total to pay'),
      (r) => r.totalMinor,
      (x) => x.totalMinor,
      {
        hideOnCard: false,
        cardTrailing: true,
        cell: (r) => (
          <span className="font-semibold">
            <Amount minor={r.totalMinor} currency={r.currency} signed />
          </span>
        ),
      },
    ),
    {
      id: 'change',
      header: t('run.on_last_month_column', 'On last month'),
      numeric: true,
      width: '10rem',
      hideOnCard: true,
      cell: (r) =>
        r.change === null ? (
          <span className="text-fg-subtle">{t('run.new', 'New')}</span>
        ) : (
          <Delta minor={r.change.deltaMinor} pct={r.change.pct} currency={r.currency} />
        ),
      aggregate: (leaves) => sums(paged.totalsOf(leaves), (x) => x.deltaMinor, true),
    },
    {
      id: 'checks',
      header: t('run.checks', 'Checks'),
      width: '14rem',
      cell: (r) => <Flags checks={r.checks} />,
    },
  ];
  const columns = all.filter((c) => c.id === 'name' || !hidden.has(c.id));
  const forward = FORWARD.find((a) => period.acts.includes(a));
  const others = period.acts.filter((a) => a !== forward);
  return (
    <div className="flex flex-col gap-4">
      <Header
        title={monthName(month)}
        description={standing(period)}
        meta={<StateBadge state={period.state} />}
        actions={
          <>
            <Button
              variant="secondary"
              startIcon={<icons.download aria-hidden />}
              onClick={() => {
                setDialog({ kind: 'export' });
              }}
            >
              {t('run.export', 'Export')}
            </Button>
            {forward === undefined ? null : (
              <Button
                variant="primary"
                onClick={() => {
                  acting.clear();
                  setDialog({ kind: 'move', act: forward });
                }}
              >
                {actLabel(forward)}
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  aria-label={t('run.more', 'More')}
                  startIcon={<icons.more aria-hidden />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                {others.map((a) => (
                  <DropdownMenuItem
                    key={a}
                    onSelect={() => {
                      acting.clear();
                      setDialog({ kind: 'move', act: a });
                    }}
                  >
                    {actLabel(a)}
                  </DropdownMenuItem>
                ))}
                {period.canEdit ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      acting.clear();
                      setDialog({ kind: 'payDate' });
                    }}
                  >
                    {t('run.change_pay_date', 'Change the pay date')}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  onSelect={() => {
                    open(`/payroll/runs/${data.previousMonth}`);
                  }}
                >
                  {t('run.go_to', 'Go to {{month}}', { month: monthName(data.previousMonth) })}
                </DropdownMenuItem>
                {data.nextMonth > data.thisMonth && month >= data.thisMonth ? null : (
                  <DropdownMenuItem
                    onSelect={() => {
                      open(`/payroll/runs/${data.nextMonth}`);
                    }}
                  >
                    {t('run.go_to', 'Go to {{month}}', { month: monthName(data.nextMonth) })}
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      {data.blocking > 0 && period.state === 'open' ? (
        <Alert
          tone="warning"
          title={t(
            'run.blocked',
            {
              one: '{{count}} employee stops this run from being sent',
              other: '{{count}} employees stop this run from being sent',
            },
            { count: data.blocking },
          )}
          action={
            view === 'attention' ? undefined : (
              <Button
                size="sm"
                onClick={() => {
                  props.onFilter?.({ view: 'attention' });
                }}
              >
                {t('run.show_them', 'Show them')}
              </Button>
            )
          }
        >
          {t(
            'run.blocked_why',
            'Give each a salary or their hours, or leave them out of payroll on their page.',
          )}
        </Alert>
      ) : null}
      <TotalsBand totals={data.totals} />
      {/* The run by what it holds, each with its count whichever is open. */}
      <ChipGroup
        type="single"
        scroll
        aria-label={t('run.views', 'Views')}
        value={view}
        onValueChange={(v) => {
          props.onFilter?.({ view: v === '' || v === 'all' ? null : v });
        }}
        className="min-w-0 gap-1.5"
      >
        {VIEWS.map((v) => (
          <ChipGroupItem key={v} value={v} variant="view" count={data.views[v] ?? 0}>
            {viewLabel(v)}
          </ChipGroupItem>
        ))}
      </ChipGroup>
      <Card>
        <CardToolbar>
          <ListToolbar
            search={search}
            onFilter={props.onFilter}
            options={data.options}
            searchLabel={t('run.search', 'Search employees')}
            count={data.count}
            sorts={sorts()}
            groups={GROUPS}
            columns={choicesOf(all)}
          />
        </CardToolbar>
        <DataTable
          arrive
          fill
          label={t('run.table_label', 'Pay run for {{month}}', { month: monthName(month) })}
          rows={rows}
          rowId={(r) => r.personId}
          describeRow={(r) => r.name}
          columns={columns}
          // Laid out on the declared widths: a column sized on the rows in
          // view moved as they scrolled past.
          columnSizing="fill"
          estimateRowHeight={57}
          {...(group === '' ? {} : { groupBy: paged.groupOf, groupCount: paged.held })}
          {...(paged.loadMore === undefined ? {} : { onEndReached: paged.loadMore })}
          loadingMore={paged.loading}
          total={data.count.shown}
          onRowClick={(r) => {
            open(`/payroll/runs/${month}/${r.personId}`);
          }}
          {...(period.canEdit
            ? {
                selectable: true,
                selected,
                onSelectedChange: setSelected,
                bulkActions: (picked: Row[]) => (
                  <Button
                    size="sm"
                    variant="primary"
                    startIcon={<icons.add aria-hidden />}
                    onClick={() => {
                      acting.clear();
                      setDialog({ kind: 'adjust', people: picked });
                    }}
                  >
                    {t('run.add_adjustment', 'Add adjustment')}
                  </Button>
                ),
              }
            : {})}
          rowActions={(r) => [
            {
              id: 'open',
              label: t('run.open_their_month', 'Open their month'),
              onSelect: () => {
                open(`/payroll/runs/${month}/${r.personId}`);
              },
            },
            {
              id: 'employee',
              label: t('run.open_their_pay', 'Open their pay and bank account'),
              onSelect: () => {
                open(`/payroll/employees/${r.personId}`);
              },
            },
            ...(period.canEdit
              ? [
                  {
                    id: 'adjust',
                    label: t('run.add_adjustment', 'Add adjustment'),
                    onSelect: () => {
                      acting.clear();
                      setDialog({ kind: 'adjust', people: [r] });
                    },
                  },
                ]
              : []),
          ]}
          endLabel={t(
            'run.thats_everyone',
            {
              one: 'That’s everyone · {{count}} employee',
              other: 'That’s everyone · {{count}} employees',
            },
            { count: data.count.shown },
          )}
          empty={
            <EmptyState
              title={
                data.count.all === 0
                  ? t('run.nobody_in_month', 'Nobody is paid in this month')
                  : t('run.nobody_matches', 'Nobody matches')
              }
              description={
                data.count.all === 0
                  ? t(
                      'run.nobody_in_month_description',
                      'Employees appear here once they have started and are not left out of payroll.',
                    )
                  : t(
                      'run.nobody_matches_description',
                      'Change the view, the search or the filters.',
                    )
              }
              action={
                data.count.all === 0 ? (
                  <Button asChild variant="primary">
                    <a href="/payroll/employees">{t('run.open_employees', 'Open employees')}</a>
                  </Button>
                ) : (
                  <Button
                    onClick={() => {
                      props.onFilter?.({ view: null, q: null, conds: null, match: null });
                    }}
                  >
                    {t('run.clear_filters', 'Clear filters')}
                  </Button>
                )
              }
            />
          }
        />
      </Card>
      {dialog === null ? <Suggestions items={runSuggestions(data, view)} /> : null}
      {dialog?.kind === 'move' ? (
        <MoveDialog
          act={dialog.act}
          month={month}
          period={period}
          blocking={data.blocking}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === 'payDate' ? (
        <PayDateDialog
          month={month}
          period={period}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === 'export' ? (
        <ExportDialog
          data={data}
          search={search}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog?.kind === 'adjust' ? (
        <AdjustmentDialog
          month={month}
          people={dialog.people}
          items={data.items}
          currency={dialog.people[0]?.currency ?? currency}
          acting={acting}
          onClose={() => {
            setDialog(null);
            setSelected([]);
          }}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------- one employee's month -- */

export function RunEmployee(props: ScreenProps<RunEmployeeData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('run.this_employees_month', 'this employee’s month')}>
      {(data) => <RunEmployeeBody data={data} props={props} />}
    </Loaded>
  );
}

/** What a line was worked out from: "21 days × €142.86", "December 2026". */
function basis(line: Line, currency: string): JSX.Element | string {
  const parts: (JSX.Element | string)[] = [];
  if (line.quantity !== null && line.rateMinor !== null)
    parts.push(
      <span key="q">
        {line.quantity} {line.unit === 'hours' ? t('run.hours', 'hours') : t('run.days', 'days')} ×{' '}
        <Amount minor={line.rateMinor} currency={currency} />
      </span>,
    );
  if (line.forMonth !== null)
    parts.push(t('run.for_month', 'for {{month}}', { month: monthName(line.forMonth) }));
  else if (line.from !== null && line.to !== null && line.source === 'salary')
    parts.push(t('run.from_to', '{{from}} to {{to}}', { from: day(line.from), to: day(line.to) }));
  if (line.note !== null && line.note !== '') parts.push(line.note);
  if (parts.length === 0) return '';
  return (
    <span className="flex flex-wrap gap-x-2">
      {parts.map((p, i) => (
        <span key={typeof p === 'string' ? p : `p${String(i)}`}>{p}</span>
      ))}
    </span>
  );
}

function sourceLabel(source: Line['source']): string {
  switch (source) {
    case 'salary':
      return t('run.source_salary', 'Salary');
    case 'time':
      return t('run.source_time', 'Time');
    case 'recurring':
      return t('run.source_recurring', 'Every month');
    case 'adjustment':
      return t('run.source_adjustment', 'This month');
    case 'retro':
      return t('run.source_retro', 'Back pay');
  }
}

function TimeDialog({
  data,
  acting,
  onClose,
}: {
  readonly data: RunEmployeeData;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const hourly = data.row.payType === 'hourly';
  const [unpaid, setUnpaid] = useState(data.time?.unpaidDays ?? '0');
  const [overtime, setOvertime] = useState(data.time?.overtimeHours ?? '0');
  const [worked, setWorked] = useState(data.time?.workedHours ?? '');
  const number = (v: string): string | null => {
    const s = v.trim().replace(',', '.');
    return /^\d{1,4}(\.\d{1,2})?$/u.test(s) ? s : null;
  };
  const entry = {
    unpaidDays: number(unpaid),
    overtimeHours: number(overtime),
    workedHours: worked.trim() === '' ? null : number(worked),
  };
  const bad =
    entry.unpaidDays === null ||
    entry.overtimeHours === null ||
    (worked.trim() !== '' && entry.workedHours === null) ||
    (hourly && entry.workedHours === null);
  const field = (label: string, value: string, set: (v: string) => void, hint: string) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <FieldControl>
        <Input
          inputMode="decimal"
          value={value}
          onChange={(e) => {
            set(e.target.value);
          }}
        />
      </FieldControl>
      <FieldDescription>{hint}</FieldDescription>
    </Field>
  );
  return (
    <Ask
      open
      onClose={onClose}
      title={t('run.time_title', '{{name}}’s time in {{month}}', {
        name: data.row.name,
        month: monthName(data.month),
      })}
      description={t(
        'run.time_description',
        'What is entered here is used instead of what Time Off sent for this month.',
      )}
      confirm={t('run.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={bad}
      onConfirm={() => {
        acting.run(
          'SetPayrollTime',
          { month: data.month, personId: data.row.personId, input: { entry } },
          onClose,
        );
      }}
    >
      {hourly
        ? field(
            t('run.hours_worked', 'Hours worked'),
            worked,
            setWorked,
            t('run.hours_worked_hint', 'Paid at the hourly rate.'),
          )
        : null}
      {field(
        t('run.unpaid_days', 'Unpaid days'),
        unpaid,
        setUnpaid,
        t('run.unpaid_days_hint', 'Days of unpaid leave, taken off the salary.'),
      )}
      {field(
        t('run.overtime_hours', 'Overtime hours'),
        overtime,
        setOvertime,
        t('run.overtime_hours_hint', 'Paid at the overtime rate set in Payroll’s settings.'),
      )}
    </Ask>
  );
}

const daysOf = (count: string | number): string =>
  t('run.count_days', { one: '{{count}} day', other: '{{count}} days' }, { count: Number(count) });

/** What a day is worth, by the company's rule, in a sentence. */
function ruleSentence(loss: LossOfPay, month: string): string {
  const values = { days: loss.basisDays, month: monthName(month) };
  switch (loss.rule) {
    case 'calendar_days':
      return t(
        'run.rule_calendar_days',
        'One day is the monthly salary divided by the {{days}} calendar days of {{month}}.',
        values,
      );
    case 'working_days':
      return t(
        'run.rule_working_days',
        'One day is the monthly salary divided by the {{days}} working days, Monday to Friday, of {{month}}.',
        values,
      );
    case 'thirtieths':
      return t(
        'run.rule_thirtieths',
        'One day is a thirtieth of the monthly salary, whatever the length of the month.',
      );
  }
}

/**
 * Loss of pay, worked out in the open: a full month, what the days outside
 * somebody's employment and their unpaid leave took off, and what one day is
 * worth. Payroll's own figures: the screen adds nothing.
 */
function LossCard({ data }: { readonly data: RunEmployeeData }): JSX.Element {
  const { loss, statement, month } = data;
  const currency = statement.currency;
  const overtime = data.lines.find((l) => l.itemKey === 'overtime');
  return (
    <Card>
      <CardHeader>
        <CardTitle level={2}>{t('run.loss_of_pay', 'Loss of pay')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {loss === null || loss === undefined ? (
          <p className="text-sm text-fg-muted">
            {t(
              'run.loss_hourly',
              'Paid by the hour: the month pays the hours worked, so nothing is taken off for leave or a part month.',
            )}
          </p>
        ) : (
          <>
            <KeyValues
              layout="split"
              items={[
                {
                  label: t('run.full_month', 'A full month'),
                  value: <Amount minor={loss.fullMinor} currency={currency} />,
                },
                ...(loss.notEmployed === null
                  ? []
                  : [
                      {
                        label: t(
                          'run.not_employed',
                          'Not employed for {{days}} of {{basis}} days · paid {{from}} to {{to}}',
                          {
                            days: loss.notEmployed.days,
                            basis: loss.basisDays,
                            from: day(statement.employedFrom),
                            to: day(statement.employedTo),
                          },
                        ),
                        value: (
                          <Amount
                            minor={-loss.notEmployed.amountMinor}
                            currency={currency}
                            signed
                          />
                        ),
                      },
                    ]),
                ...(loss.unpaid === null
                  ? []
                  : [
                      {
                        id: 'unpaid',
                        label:
                          loss.unpaid.dayRateMinor === null ? (
                            t('run.unpaid_leave_of', 'Unpaid leave · {{days}}', {
                              days: daysOf(loss.unpaid.days),
                            })
                          ) : (
                            <>
                              {t('run.unpaid_leave_of', 'Unpaid leave · {{days}}', {
                                days: daysOf(loss.unpaid.days),
                              })}{' '}
                              × <Amount minor={loss.unpaid.dayRateMinor} currency={currency} />
                            </>
                          ),
                        value: (
                          <Amount minor={-loss.unpaid.amountMinor} currency={currency} signed />
                        ),
                      },
                    ]),
                {
                  label: (
                    <span className="font-semibold text-fg">
                      {t('run.loss_total', 'Taken off this month')}
                    </span>
                  ),
                  id: 'total',
                  value:
                    loss.totalMinor === 0 ? (
                      t('run.loss_none', 'Nothing')
                    ) : (
                      <span className="font-semibold">
                        <Amount minor={-loss.totalMinor} currency={currency} signed />
                      </span>
                    ),
                },
              ]}
            />
            <p className="text-sm text-fg-muted">
              {loss.totalMinor === 0
                ? t(
                    'run.loss_none_description',
                    'Employed for the whole month, with no unpaid leave.',
                  )
                : ruleSentence(loss, month)}{' '}
              {t('run.paid_leave_no_change', 'Paid and statutory leave do not change pay.')}
              {overtime === undefined || data.overtimeMultiplier === undefined
                ? null
                : ` ${t(
                    'run.overtime_basis',
                    'An overtime hour is the monthly salary × 12 ÷ 52 ÷ the weekly hours, paid {{multiplier}} times.',
                    { multiplier: data.overtimeMultiplier },
                  )}`}
            </p>
          </>
        )}
        {data.time?.sentUnpaidDays === undefined ||
        data.time.sentUnpaidDays === null ||
        Number(data.time.sentUnpaidDays) === Number(data.time.unpaidDays) ? null : (
          <Alert
            tone="info"
            title={t(
              'run.unpaid_entered_here',
              'Unpaid days were entered here: {{entered}}. Time Off counted {{sent}}.',
              {
                entered: daysOf(data.time.unpaidDays),
                sent: daysOf(data.time.sentUnpaidDays),
              },
            )}
          />
        )}
      </CardContent>
    </Card>
  );
}

function paidLabel(paid: Absence['paid']): string {
  switch (paid) {
    case 'paid':
      return t('run.leave_paid', 'Paid · no change to pay');
    case 'statutory':
      return t('run.leave_statutory', 'Statutory · no change to pay');
    case 'unpaid':
      return t('run.leave_unpaid', 'Unpaid · taken off pay');
  }
}

/** Every absence Time Off counted in the month, by type, and what each does to pay. */
function LeaveCard({ leave }: { readonly leave: readonly Absence[] }): JSX.Element {
  return (
    <Card>
      <CardHeader>
        <CardTitle level={2}>{t('run.leave_in_month', 'Leave in this month')}</CardTitle>
      </CardHeader>
      <DataTable
        fill
        label={t('run.leave_in_month', 'Leave in this month')}
        rows={leave.map((l, i) => ({ ...l, at: i }))}
        rowId={(l) => String(l.at)}
        describeRow={(l) => l.name ?? t('run.leave_unnamed', 'Time off')}
        columns={[
          {
            id: 'type',
            header: t('run.leave_type', 'Leave type'),
            cell: (l) => (
              <span className="flex flex-col">
                <span className="font-medium">{l.name ?? t('run.leave_unnamed', 'Time off')}</span>
                <span className="text-xs text-fg-muted">
                  {l.from === l.to
                    ? day(l.from)
                    : t('run.from_to', '{{from}} to {{to}}', { from: day(l.from), to: day(l.to) })}
                </span>
              </span>
            ),
          },
          {
            id: 'days',
            header: t('run.working_days', 'Working days'),
            numeric: true,
            width: '8rem',
            cardTrailing: true,
            cell: (l) => String(Number(l.days)),
          },
          {
            id: 'paid',
            header: t('run.effect_on_pay', 'Effect on pay'),
            width: '13rem',
            cell: (l) => (
              <Badge size="sm" tone={l.paid === 'unpaid' ? 'warning' : 'neutral'}>
                {paidLabel(l.paid)}
              </Badge>
            ),
          },
        ]}
        empty={
          <EmptyState
            title={t('run.no_leave', 'No leave counted')}
            description={t(
              'run.no_leave_description',
              'Leave appears here, by type, once Time Off sends the month to Payroll.',
            )}
          />
        }
      />
    </Card>
  );
}

/** Payroll › Pay runs › December 2026 › Ana Costa: the month leads back to its run. */
RunEmployee.crumbs = (props: ScreenProps<RunEmployeeData>): readonly Crumb[] => {
  const data = props.load.status === 'ready' ? props.load.data : undefined;
  const month = data?.month ?? props.params?.['month'];
  if (!isMonth(month)) return [];
  return [
    { label: monthName(month), href: `/payroll/runs/${month}` },
    ...(data === undefined ? [] : [{ label: data.row.name }]),
  ];
};

function RunEmployeeBody({
  data,
  props,
}: {
  readonly data: RunEmployeeData;
  readonly props: ScreenProps<RunEmployeeData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<'adjust' | 'time' | null>(null);
  const { row, statement, period, month } = data;
  const currency = statement.currency;
  const run = `/payroll/runs/${month}`;
  const go = (personId: string | null) =>
    personId === null ? undefined : (
      <Button asChild variant="secondary">
        <a href={`${run}/${personId}`}>
          {personId === data.before
            ? t('run.previous_employee', 'Previous')
            : t('run.next_employee', 'Next')}
        </a>
      </Button>
    );
  const adjustment = new Map(data.adjustments.map((a) => [a.id, a]));
  const lines: DataColumn<Line>[] = [
    {
      id: 'item',
      header: t('run.pay_item', 'Pay item'),
      cell: (l) => (
        <span className="flex flex-col">
          <span className="font-medium">{l.name}</span>
          <span className="text-xs text-fg-muted">{basis(l, currency)}</span>
        </span>
      ),
    },
    {
      id: 'source',
      header: t('run.from', 'From'),
      width: '9rem',
      hideOnCard: true,
      cell: (l) => (
        <Badge size="sm" tone="neutral">
          {sourceLabel(l.source)}
        </Badge>
      ),
    },
    {
      id: 'code',
      header: t('run.code', 'Provider code'),
      width: '8rem',
      hideOnCard: true,
      cell: (l) => l.code ?? <span className="text-fg-subtle">—</span>,
    },
    {
      id: 'amount',
      header: t('run.amount', 'Amount'),
      numeric: true,
      width: '9rem',
      cardTrailing: true,
      cell: (l) => (
        <Amount
          minor={l.kind === 'deduction' ? -l.amountMinor : l.amountMinor}
          currency={currency}
          signed
        />
      ),
    },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Header
        title={<Faced who={row} />}
        description={t('run.employee_month_description', '{{month}} · {{state}}', {
          month: monthName(month),
          state: standing(period),
        })}
        meta={<StateBadge state={period.state} />}
        actions={
          <>
            {go(data.before)}
            {go(data.after)}
            {period.canEdit ? (
              <Button
                variant="primary"
                startIcon={<icons.add aria-hidden />}
                onClick={() => {
                  acting.clear();
                  setDialog('adjust');
                }}
              >
                {t('run.add_adjustment', 'Add adjustment')}
              </Button>
            ) : null}
          </>
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      {row.checks.length === 0 ? null : (
        <Alert
          tone={
            row.checks.some((c) => ['no_salary', 'no_hours', 'negative'].includes(c))
              ? 'warning'
              : 'info'
          }
          title={t('run.flagged', 'Flagged in this run')}
          action={
            <Button asChild size="sm">
              <a href={`/payroll/employees/${row.personId}`}>
                {t('run.open_their_page', 'Open their pay')}
              </a>
            </Button>
          }
        >
          <Flags checks={row.checks} />
        </Alert>
      )}
      <WidgetGrid size="sm" fill>
        <Stat
          label={t('run.total_to_pay', 'Total to pay')}
          tone="chart-1"
          icon={<icons.payroll aria-hidden />}
          iconPosition="start"
          value={<Amount minor={statement.totalMinor} currency={currency} />}
          description={
            row.change === null ? (
              t('run.no_month_before', 'No approved month before this one')
            ) : row.change.deltaMinor === 0 ? (
              t('run.same_as_last_month', 'As last month')
            ) : (
              <>
                <Delta minor={row.change.deltaMinor} pct={row.change.pct} currency={currency} />{' '}
                {t('run.on_last_month', 'on last month')}
              </>
            )
          }
        />
        <Stat
          label={t('run.gross', 'Gross')}
          tone="chart-2"
          icon={<icons.add aria-hidden />}
          iconPosition="start"
          value={<Amount minor={statement.grossMinor} currency={currency} />}
        />
        <Stat
          label={t('run.deductions', 'Deductions')}
          tone="chart-3"
          icon={<icons.remove aria-hidden />}
          iconPosition="start"
          value={<Amount minor={statement.deductionsMinor} currency={currency} />}
        />
      </WidgetGrid>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('run.lines', 'What the month is made of')}</CardTitle>
        </CardHeader>
        <DataTable
          fill
          label={t('run.lines', 'What the month is made of')}
          rows={data.lines.map((l, i) => ({ ...l, at: i }))}
          rowId={(l) => String((l as Line & { at: number }).at)}
          describeRow={(l) => l.name}
          columns={lines}
          {...(period.canEdit
            ? {
                rowActions: (l: Line) =>
                  l.source === 'adjustment' && l.refId !== null && adjustment.has(l.refId)
                    ? [
                        {
                          id: 'remove',
                          label: t('run.remove_adjustment', 'Remove this adjustment'),
                          destructive: true,
                          onSelect: () => {
                            acting.run('RemovePayrollAdjustment', { month, id: l.refId });
                          },
                        },
                      ]
                    : [],
              }
            : {})}
          empty={
            <EmptyState
              title={t('run.no_lines', 'Nothing to pay')}
              description={t(
                'run.no_lines_description',
                'No salary is in force for this month and nothing was added.',
              )}
            />
          }
        />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <LossCard data={data} />
        <LeaveCard leave={data.leave ?? []} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('run.time', 'Time')}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            <KeyValues
              layout="aligned"
              items={[
                {
                  label: t('run.unpaid_days', 'Unpaid days'),
                  value: data.time?.unpaidDays ?? '0',
                },
                {
                  label: t('run.overtime_hours', 'Overtime hours'),
                  value: data.time?.overtimeHours ?? '0',
                },
                ...(row.payType === 'hourly'
                  ? [
                      {
                        label: t('run.hours_worked', 'Hours worked'),
                        value: data.time?.workedHours ?? t('run.not_entered', 'Not entered'),
                      },
                    ]
                  : []),
                {
                  label: t('run.from', 'From'),
                  value:
                    data.time === null
                      ? t('run.nothing_recorded', 'Nothing recorded')
                      : data.time.source === 'timeoff'
                        ? t('run.from_time_off', 'Time Off’s month close')
                        : t('run.entered_here', 'Entered here'),
                },
              ]}
            />
            {period.canEdit ? (
              <span className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    acting.clear();
                    setDialog('time');
                  }}
                >
                  {t('run.enter_time', 'Enter time')}
                </Button>
                {data.time?.source === 'payroll' ? (
                  <Button
                    variant="ghost"
                    loading={acting.pending}
                    onClick={() => {
                      acting.run('SetPayrollTime', {
                        month,
                        personId: row.personId,
                        input: { entry: null },
                      });
                    }}
                  >
                    {t('run.use_time_offs', 'Use Time Off’s figures')}
                  </Button>
                ) : null}
              </span>
            ) : null}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('run.employment', 'Employment')}</CardTitle>
          </CardHeader>
          <CardContent>
            <KeyValues
              layout="aligned"
              items={[
                {
                  label: t('run.personnel_number', 'Personnel number'),
                  value: row.number ?? '—',
                },
                { label: t('run.department', 'Department'), value: row.department ?? '—' },
                {
                  label: t('run.pay', 'Pay'),
                  value:
                    data.compensation === null ? (
                      t('run.no_pay_set', 'No pay set')
                    ) : (
                      <>
                        <Amount
                          minor={data.compensation.amountMinor}
                          currency={data.compensation.currency}
                        />{' '}
                        {unitLabel(data.compensation.unit)}
                      </>
                    ),
                },
                {
                  label: t('run.paid_for', 'Paid for'),
                  value: t('run.from_to', '{{from}} to {{to}}', {
                    from: day(statement.employedFrom),
                    to: day(statement.employedTo),
                  }),
                },
                {
                  label: t('run.bank_account', 'Bank account'),
                  value: row.hasBank ? t('run.on_file', 'On file') : t('run.missing', 'Missing'),
                },
              ]}
            />
          </CardContent>
        </Card>
      </div>
      {data.history.length === 0 ? null : (
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('run.earlier_months', 'Earlier months')}</CardTitle>
          </CardHeader>
          <DataTable
            fill
            label={t('run.earlier_months', 'Earlier months')}
            rows={data.history}
            rowId={(h) => h.month}
            describeRow={(h) => monthName(h.month)}
            columns={[
              {
                id: 'month',
                header: t('run.month', 'Month'),
                cell: (h) => (
                  <To
                    href={`/payroll/runs/${h.month}/${row.personId}`}
                    onNavigate={props.onNavigate}
                  >
                    {monthName(h.month)}
                  </To>
                ),
              },
              {
                id: 'gross',
                header: t('run.gross', 'Gross'),
                numeric: true,
                hideOnCard: true,
                cell: (h) => <Amount minor={h.grossMinor} currency={h.currency} />,
              },
              {
                id: 'total',
                header: t('run.total', 'Total to pay'),
                numeric: true,
                cardTrailing: true,
                cell: (h) => <Amount minor={h.totalMinor} currency={h.currency} />,
              },
            ]}
          />
        </Card>
      )}
      {dialog === null ? <Suggestions items={employeeSuggestions(data)} /> : null}
      {dialog === 'adjust' ? (
        <AdjustmentDialog
          month={month}
          people={[row]}
          items={data.items}
          currency={currency}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
      {dialog === 'time' ? (
        <TimeDialog
          data={data}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
    </div>
  );
}
