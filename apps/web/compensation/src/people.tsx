import {
  Alert,
  Avatar,
  Badge,
  BarChart,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardToolbar,
  ChipGroup,
  ChipGroupItem,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Dropzone,
  EmptyState,
  ImportSummary,
  KeyValues,
  Progress,
  Stat,
  WidgetGrid,
  icons,
  numberFormat,
  type DataColumn,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import { ProposalDialog } from './proposal';
import {
  Amount,
  AmountField,
  Ask,
  DayField,
  Faced,
  Flags,
  ListToolbar,
  Pct,
  PersonPicker,
  Pick,
  PickOrAdd,
  Position,
  REASONS,
  Refusal,
  Score,
  TextField,
  To,
  basisLabel,
  choicesOf,
  day,
  download,
  hiddenOf,
  major,
  majorText,
  minorOf,
  moneyText,
  reasonLabel,
  tierLabel,
  useAct,
  usePaged,
  type Acting,
} from './shared';
import type {
  Award,
  FileAnswer,
  ImportAnswer,
  PeopleData,
  PersonData,
  Rating,
  Recurring,
  Row,
  ScreenProps,
  Step,
  Totals,
} from './types';

/**
 * C2, everybody's pay, C3, one person's with its history, and C8, an
 * employee's own. Where People is switched on the person is People's and only
 * pay is kept here; alone, Compensation keeps the person as well.
 */

const VIEWS = ['all', 'no_pay', 'out_of_band', 'changed', 'upcoming'] as const;

function viewLabel(view: string): string {
  switch (view) {
    case 'no_pay':
      return t('people.view_no_pay', 'No pay set');
    case 'out_of_band':
      return t('people.view_out_of_band', 'Outside their band');
    case 'changed':
      return t('people.view_changed', 'Changed this year');
    case 'upcoming':
      return t('people.view_upcoming', 'Change coming');
    default:
      return t('people.view_all', 'Everybody');
  }
}

const sorts = () => [
  { value: 'name:asc', label: t('people.sort_name', 'Name') },
  { value: 'department:asc', label: t('people.sort_department', 'Department') },
  { value: 'base:desc', label: t('people.sort_base_most', 'Pay, highest first') },
  { value: 'base:asc', label: t('people.sort_base_least', 'Pay, lowest first') },
  { value: 'compa:asc', label: t('people.sort_compa_least', 'Compa-ratio, lowest first') },
  { value: 'compa:desc', label: t('people.sort_compa_most', 'Compa-ratio, highest first') },
  { value: 'rating:desc', label: t('people.sort_rating', 'Performance, highest first') },
  { value: 'changed:asc', label: t('people.sort_changed', 'Longest since a change') },
];

const GROUPS = ['department', 'location', 'entity', 'manager', 'grade', 'zone', 'tier'] as const;

const today = (): string => new Date().toISOString().slice(0, 10);
const dash = <span className="text-fg-subtle">—</span>;
const path = (personId: string): string => `/compensation/people/${personId}`;

/** What a list comes to, a currency at a time: amounts in two currencies are never added. */
export function TotalsLine({ totals }: { readonly totals: readonly Totals[] }): JSX.Element | null {
  if (totals.length === 0) return null;
  return (
    <p className="text-sm text-fg-muted">
      {totals.map((x, i) => (
        <span key={x.currency}>
          {i === 0 ? '' : ' · '}
          <Amount minor={x.yearMinor} currency={x.currency} className="text-fg" />{' '}
          {t(
            'people.total_a_year',
            { one: 'a year for {{count}} person', other: 'a year for {{count}} people' },
            { count: x.people },
          )}
          {x.compa === null
            ? ''
            : t('people.total_compa', ', compa-ratio {{compa}} on average', { compa: x.compa })}
        </span>
      ))}
    </p>
  );
}

/* ------------------------------------------------------------ dialogs -- */

const IMPORT_LIMIT = 700_000;

function ImportDialog({
  acting,
  onClose,
  onDone,
}: {
  readonly acting: Acting;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): JSX.Element {
  const [kind, setKind] = useState('pay');
  const [csv, setCsv] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [checked, setChecked] = useState<ImportAnswer | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = (as: string, text: string, preview: boolean): void => {
    setWorking(true);
    setError(null);
    void acting
      .call('ImportCompensation', { kind: as, input: { csv: text, preview } })
      .then((x) => {
        setWorking(false);
        if (!x.ok) {
          setError(x.message);
          return;
        }
        if (preview) setChecked(x.data as ImportAnswer);
        else {
          onDone();
          onClose();
        }
      });
  };
  const problems = checked?.problems ?? [];
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={t('people.import_title', 'Import from a CSV')}
      description={t(
        'people.import_description',
        'One row a person, matched by email. Nothing is written until every row reads.',
      )}
      confirm={
        checked === null
          ? t('people.check_file', 'Check the file')
          : t(
              'people.import_count',
              { one: 'Import {{count}} row', other: 'Import {{count}} rows' },
              { count: checked.written },
            )
      }
      pending={working}
      error={error}
      disabled={
        csv === null || (checked !== null && (problems.length > 0 || checked.written === 0))
      }
      onConfirm={() => {
        if (csv !== null) send(kind, csv, checked === null);
      }}
    >
      <Pick
        label={t('people.import_what', 'What the file holds')}
        value={kind}
        onChange={(v) => {
          setKind(v);
          setChecked(null);
          if (csv !== null) send(v, csv, true);
        }}
        options={[
          { value: 'pay', label: t('people.import_pay', 'Base pay, with the day it applies from') },
          { value: 'bands', label: t('people.import_bands', 'Pay bands') },
          { value: 'scores', label: t('people.import_scores', 'Performance scores') },
        ]}
      />
      <Dropzone
        accept=".csv,text/csv"
        label={
          name === ''
            ? t('people.drop_csv', 'Drop a CSV here, or choose one')
            : t('people.chosen_file', '{{name}}. Drop another to replace it.', { name })
        }
        hint={t('people.drop_hint', 'Comma or semicolon separated. Up to 700 KB.')}
        rejectMessage={t('people.not_csv', 'That is not a CSV file')}
        onFiles={(files) => {
          const file = files[0];
          if (file === undefined) return;
          setChecked(null);
          if (file.size > IMPORT_LIMIT) {
            setCsv(null);
            setName('');
            setError(t('people.too_big', 'That file is over 700 KB. Split it in two.'));
            return;
          }
          void file.text().then((text) => {
            setName(file.name);
            setCsv(text);
            send(kind, text, true);
          });
        }}
      />
      <span>
        <Button
          size="sm"
          variant="ghost"
          startIcon={<icons.download aria-hidden />}
          onClick={() => {
            void acting.call('CompensationImportTemplate', { kind }).then((x) => {
              if (x.ok) download(x.data as FileAnswer);
              else setError(x.message);
            });
          }}
        >
          {t('people.download_template', 'Download a template')}
        </Button>
      </span>
      {checked === null ? null : (
        <>
          <ImportSummary
            label={t('people.rows_by_outcome', 'Rows by outcome')}
            tiles={[
              {
                id: 'read',
                label: t('people.rows_read', 'Rows to write'),
                count: checked.written,
                tone: 'success',
              },
              {
                id: 'problems',
                label: t('people.rows_problems', 'Problems'),
                count: problems.length,
                tone: problems.length === 0 ? 'neutral' : 'danger',
              },
            ]}
          />
          {problems.length === 0 ? null : (
            <Alert
              tone="danger"
              title={t('people.fix_file', 'Fix these in the file, then drop it again')}
            >
              <ul className="flex flex-col gap-1">
                {problems.slice(0, 20).map((p) => (
                  <li key={`${String(p.line)}-${p.message}`}>
                    {t('people.problem_line', 'Line {{line}}: {{message}}', {
                      line: String(p.line),
                      message: p.message,
                    })}
                  </li>
                ))}
                {problems.length > 20 ? (
                  <li>
                    {t('people.more_problems', 'and {{count}} more', {
                      count: String(problems.length - 20),
                    })}
                  </li>
                ) : null}
              </ul>
            </Alert>
          )}
        </>
      )}
    </Ask>
  );
}

/** A file of what a list shows: the same rows, the same order. */
export function ExportDialog({
  title,
  description,
  operation,
  variables,
  layouts,
  acting,
  onClose,
}: {
  readonly title: string;
  readonly description: string;
  readonly operation: string;
  /** What the list is narrowed by, sent with the format so the file holds the same rows. */
  readonly variables: Readonly<Record<string, unknown>>;
  readonly layouts?: readonly { readonly value: string; readonly label: string }[];
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [format, setFormat] = useState('xlsx');
  const [layout, setLayout] = useState(layouts?.[0]?.value ?? '');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { input, ...rest } = variables as { input?: Record<string, unknown> };
  return (
    <Ask
      open
      onClose={onClose}
      title={title}
      description={description}
      confirm={t('people.download', 'Download')}
      pending={working}
      error={error}
      onConfirm={() => {
        setWorking(true);
        setError(null);
        void acting
          .call(operation, {
            ...rest,
            input: { ...input, format, ...(layout === '' ? {} : { layout }) },
          })
          .then((x) => {
            setWorking(false);
            if (!x.ok) {
              setError(x.message);
              return;
            }
            download(x.data as FileAnswer);
            onClose();
          });
      }}
    >
      {layouts === undefined ? null : (
        <Pick
          label={t('people.export_what', 'What to export')}
          value={layout}
          onChange={setLayout}
          options={layouts}
        />
      )}
      <Pick
        label={t('people.format', 'Format')}
        value={format}
        onChange={setFormat}
        options={[
          { value: 'xlsx', label: t('people.format_xlsx', 'Excel workbook (.xlsx)') },
          { value: 'csv', label: t('people.format_csv', 'CSV') },
        ]}
      />
    </Ask>
  );
}

/** How a list is narrowed, as an export is asked for the same rows. */
export function narrowed(
  search: Readonly<Record<string, string>> | undefined,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ['view', 'q', 'conds', 'match', 'group', 'sort', 'dir'])
    if (search?.[key] !== undefined && search[key] !== '') out[key] = search[key];
  return out;
}

type Employee = PersonData['employee'];

function PersonDialog({
  initial,
  choices,
  acting,
  onClose,
  onAdded,
}: {
  readonly initial: Employee | null;
  readonly choices: NonNullable<PersonData['choices']>;
  readonly acting: Acting;
  readonly onClose: () => void;
  readonly onAdded?: (personId: string) => void;
}): JSX.Element {
  const [name, setName] = useState(initial?.name ?? '');
  const [email, setEmail] = useState(initial?.email ?? '');
  const [department, setDepartment] = useState(initial?.department ?? null);
  const [location, setLocation] = useState(initial?.location ?? null);
  const [entity, setEntity] = useState(initial?.entity ?? null);
  const [managerId, setManagerId] = useState(initial?.managerId ?? null);
  const [grade, setGrade] = useState(initial?.grade ?? null);
  const [start, setStart] = useState(initial?.start ?? null);
  const [end, setEnd] = useState(initial?.end ?? null);
  const input = {
    name: name.trim(),
    email: email.trim() === '' ? null : email.trim(),
    department,
    location,
    entity,
    managerId,
    start,
    end,
    grade,
  };
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={
        initial === null
          ? t('people.add_person', 'Add a person')
          : t('people.edit_person', 'Edit {{name}}', { name: initial.name })
      }
      confirm={t('people.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={input.name === ''}
      onConfirm={() => {
        if (initial === null)
          acting.run('AddCompensationPerson', { input }, (data) => {
            onClose();
            const id = (data as { personId?: string } | null)?.personId;
            if (id !== undefined) onAdded?.(id);
          });
        else acting.run('SaveCompensationPerson', { personId: initial.personId, input }, onClose);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField label={t('people.name', 'Name')} value={name} onChange={setName} />
        <TextField
          label={t('people.email', 'Email')}
          value={email}
          inputMode="email"
          onChange={setEmail}
        />
        <PickOrAdd
          label={t('people.department', 'Department')}
          value={department}
          onChange={setDepartment}
          options={choices.departments}
        />
        <PickOrAdd
          label={t('people.location', 'Location')}
          value={location}
          onChange={setLocation}
          options={choices.locations}
        />
        <PickOrAdd
          label={t('people.entity', 'Legal entity')}
          value={entity}
          onChange={setEntity}
          options={choices.entities}
        />
        <PickOrAdd
          label={t('people.grade', 'Grade')}
          value={grade}
          onChange={setGrade}
          options={choices.grades}
        />
        <DayField label={t('people.start', 'First day')} value={start} onChange={setStart} />
        <DayField label={t('people.end', 'Last day')} value={end} onChange={setEnd} />
      </div>
      <PersonPicker
        label={t('people.manager', 'Manager')}
        value={managerId}
        acting={acting}
        onChange={(id) => {
          setManagerId(id);
        }}
        {...(initial?.managerId != null && initial.manager !== null
          ? { known: [{ personId: initial.managerId, name: initial.manager }] }
          : {})}
        description={t(
          'people.manager_description',
          'Who proposes their pay in a review, and the first to approve a request.',
        )}
      />
    </Ask>
  );
}

function PayDialog({
  data,
  correcting,
  acting,
  onClose,
}: {
  readonly data: PersonData;
  /** The row being corrected: its day is kept, and it is marked replaced. */
  readonly correcting: Step | null;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const now = correcting?.pay ?? data.history.find((s) => !s.superseded)?.pay;
  const [basis, setBasis] = useState<string>(now?.basis ?? 'year');
  const [currency, setCurrency] = useState(now?.currency ?? data.currency);
  const [amount, setAmount] = useState(
    correcting === null ? '' : majorText(correcting.pay.amountMinor, correcting.pay.currency),
  );
  const [hours, setHours] = useState(now?.weeklyHours ?? data.weeklyHours);
  const [from, setFrom] = useState<string | null>(
    correcting?.pay.effectiveFrom ??
      (now === undefined ? (data.employee.start ?? today()) : today()),
  );
  const [reason, setReason] = useState<string>(
    correcting === null ? (now === undefined ? 'hire' : 'merit') : 'correction',
  );
  const [note, setNote] = useState('');
  const minor = minorOf(amount, currency);
  const weekly = hours.trim().replace(',', '.');
  const hoursOk = /^\d{1,3}(\.\d{1,2})?$/u.test(weekly) && Number(weekly) > 0;
  const currencies = [...new Set([data.currency, currency, 'EUR', 'USD', 'GBP', 'CHF'])];
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={
        correcting !== null
          ? t('people.correct_pay', 'Correct the pay from {{date}}', {
              date: day(correcting.pay.effectiveFrom),
            })
          : now === undefined
            ? t('people.set_pay', 'Set {{name}}’s pay', { name: data.employee.name })
            : t('people.change_pay', 'Change {{name}}’s pay', { name: data.employee.name })
      }
      description={
        correcting !== null
          ? t(
              'people.correct_description',
              'What was recorded is kept and marked as replaced: a correction, never an edit.',
            )
          : t(
              'people.pay_description',
              'It applies from the day you choose, and what they were paid before stays in the history.',
            )
      }
      confirm={t('people.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={minor === null || minor <= 0 || from === null || !hoursOk}
      onConfirm={() => {
        acting.run(
          'SetCompensationPay',
          {
            personId: data.employee.personId,
            input: {
              amountMinor: minor,
              currency,
              basis,
              weeklyHours: weekly,
              effectiveFrom: from,
              reason,
              note: note.trim() === '' ? null : note.trim(),
              supersedes: correcting?.pay.id ?? null,
            },
          },
          onClose,
        );
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Pick
          label={t('people.paid', 'Paid')}
          value={basis}
          onChange={setBasis}
          options={[
            { value: 'year', label: t('people.basis_year', 'A salary a year') },
            { value: 'month', label: t('people.basis_month', 'A salary a month') },
            { value: 'hour', label: t('people.basis_hour', 'By the hour') },
          ]}
        />
        <Pick
          label={t('people.currency', 'Currency')}
          value={currency}
          onChange={setCurrency}
          options={currencies.map((c) => ({ value: c, label: c }))}
        />
        <AmountField
          label={t('people.amount', 'Amount')}
          value={amount}
          onChange={setAmount}
          currency={currency}
          invalid={amount !== '' && (minor === null || minor <= 0)}
          {...(now === undefined || correcting !== null
            ? {}
            : {
                description: t('people.now_paid', 'Now {{amount}} {{per}}.', {
                  amount: moneyText(now.amountMinor, now.currency),
                  per: basisLabel(now.basis),
                }),
              })}
        />
        <TextField
          label={t('people.weekly_hours', 'Hours a week')}
          value={hours}
          inputMode="decimal"
          invalid={!hoursOk}
          onChange={setHours}
          description={t('people.weekly_hours_hint', 'What turns an hourly rate into a year.')}
        />
        {correcting === null ? (
          <DayField label={t('people.from', 'From')} value={from} onChange={setFrom} />
        ) : null}
        <Pick
          label={t('people.reason', 'Reason')}
          value={reason}
          onChange={setReason}
          options={REASONS.map((r) => ({ value: r, label: reasonLabel(r) }))}
        />
      </div>
      <TextField label={t('people.note', 'Note')} value={note} onChange={setNote} />
    </Ask>
  );
}

function GradeDialog({
  data,
  acting,
  onClose,
}: {
  readonly data: PersonData;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [grade, setGrade] = useState(data.employee.grade);
  return (
    <Ask
      open
      onClose={onClose}
      title={t('people.set_grade_title', 'Set {{name}}’s grade', { name: data.employee.name })}
      description={t(
        'people.set_grade_description',
        'The grade decides which pay band their pay is read against.',
      )}
      confirm={t('people.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      onConfirm={() => {
        acting.run(
          'SetCompensationGrade',
          { personId: data.employee.personId, input: { grade } },
          onClose,
        );
      }}
    >
      <PickOrAdd
        label={t('people.grade', 'Grade')}
        value={grade}
        onChange={setGrade}
        options={data.choices?.grades ?? []}
      />
    </Ask>
  );
}

function RecurringDialog({
  data,
  initial,
  acting,
  onClose,
}: {
  readonly data: PersonData;
  readonly initial: Recurring | null;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const types = (data.components ?? []).filter((c) => c.frequency === 'recurring');
  const [typeKey, setTypeKey] = useState(initial?.typeKey ?? types[0]?.key ?? '');
  const type = types.find((c) => c.key === typeKey);
  const percent = type?.unit === 'percent';
  const [amount, setAmount] = useState(
    initial?.amountMinor == null ? '' : majorText(initial.amountMinor, data.currency),
  );
  const [pct, setPct] = useState(initial?.percent ?? '');
  const [per, setPer] = useState<string>(initial?.per ?? 'year');
  const [from, setFrom] = useState<string | null>(initial?.from ?? today());
  const [to, setTo] = useState<string | null>(initial?.to ?? null);
  const [note, setNote] = useState(initial?.note ?? '');
  const minor = minorOf(amount, data.currency);
  const share = pct.trim().replace(',', '.');
  const ok = percent ? /^\d{1,3}(\.\d{1,2})?$/u.test(share) && Number(share) > 0 : (minor ?? 0) > 0;
  return (
    <Ask
      open
      onClose={onClose}
      title={
        initial === null
          ? t('people.add_recurring', 'Add a recurring component')
          : t('people.edit_recurring', 'Change {{name}}', { name: initial.name })
      }
      description={t(
        'people.recurring_description',
        'Pay beside the base that runs between two days: a target bonus, an allowance.',
      )}
      confirm={t('people.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={!ok || typeKey === '' || from === null}
      onConfirm={() => {
        acting.run(
          'SaveCompensationRecurring',
          {
            personId: data.employee.personId,
            input: {
              id: initial?.id ?? null,
              typeKey,
              amountMinor: percent ? null : minor,
              percent: percent ? share : null,
              per,
              from,
              to,
              note: note.trim() === '' ? null : note.trim(),
            },
          },
          onClose,
        );
      }}
    >
      <Pick
        label={t('people.component', 'Component')}
        value={typeKey}
        onChange={setTypeKey}
        options={types.map((c) => ({ value: c.key, label: c.name }))}
      />
      {percent ? (
        <TextField
          label={t('people.percent_of_base', 'Of base pay')}
          value={pct}
          inputMode="decimal"
          endAdornment="%"
          onChange={setPct}
        />
      ) : (
        <>
          <AmountField
            label={t('people.amount', 'Amount')}
            value={amount}
            onChange={setAmount}
            currency={data.currency}
          />
          <Pick
            label={t('people.paid_per', 'Per')}
            value={per}
            onChange={setPer}
            options={[
              { value: 'year', label: t('people.per_year', 'Year') },
              { value: 'month', label: t('people.per_month', 'Month') },
            ]}
          />
        </>
      )}
      <DayField label={t('people.from', 'From')} value={from} onChange={setFrom} />
      <DayField
        label={t('people.until', 'Until')}
        value={to}
        onChange={setTo}
        description={t('people.until_hint', 'Empty while it has no end.')}
      />
      <TextField label={t('people.note', 'Note')} value={note} onChange={setNote} />
    </Ask>
  );
}

function AwardDialog({
  data,
  acting,
  onClose,
}: {
  readonly data: PersonData;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const types = (data.components ?? []).filter((c) => c.frequency === 'one_time');
  const [typeKey, setTypeKey] = useState(types[0]?.key ?? '');
  const [amount, setAmount] = useState('');
  const [on, setOn] = useState<string | null>(today());
  const [note, setNote] = useState('');
  const minor = minorOf(amount, data.currency);
  return (
    <Ask
      open
      onClose={onClose}
      title={t('people.give_award', 'Give {{name}} a one-time award', { name: data.employee.name })}
      description={t(
        'people.award_description',
        'One payment on one day: a spot bonus, a signing bonus. Payroll adds it to that month.',
      )}
      confirm={t('people.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={(minor ?? 0) <= 0 || typeKey === '' || on === null}
      onConfirm={() => {
        acting.run(
          'GiveCompensationAward',
          {
            personId: data.employee.personId,
            input: {
              typeKey,
              amountMinor: minor,
              currency: data.currency,
              on,
              note: note.trim() === '' ? null : note.trim(),
            },
          },
          onClose,
        );
      }}
    >
      <Pick
        label={t('people.component', 'Component')}
        value={typeKey}
        onChange={setTypeKey}
        options={types.map((c) => ({ value: c.key, label: c.name }))}
      />
      <AmountField
        label={t('people.amount', 'Amount')}
        value={amount}
        onChange={setAmount}
        currency={data.currency}
      />
      <DayField label={t('people.paid_on', 'Paid on')} value={on} onChange={setOn} />
      <TextField label={t('people.note', 'Note')} value={note} onChange={setNote} />
    </Ask>
  );
}

function RatingDialog({
  data,
  acting,
  onClose,
}: {
  readonly data: PersonData;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const last = data.ratings[0];
  const [score, setScore] = useState('');
  const [min, setMin] = useState(String(last?.scaleMin ?? 1));
  const [max, setMax] = useState(String(last?.scaleMax ?? 5));
  const [periodTo, setPeriodTo] = useState<string | null>(today());
  const s = score.trim().replace(',', '.');
  const ok =
    /^\d{1,4}(\.\d{1,2})?$/u.test(s) &&
    /^\d{1,3}$/u.test(min) &&
    /^\d{1,4}$/u.test(max) &&
    Number(min) < Number(max) &&
    Number(s) >= Number(min) &&
    Number(s) <= Number(max);
  return (
    <Ask
      open
      onClose={onClose}
      title={t('people.enter_score', 'Enter a performance score')}
      description={t(
        'people.score_description',
        'For a company that scores performance elsewhere. A score from Performance arrives by itself.',
      )}
      confirm={t('people.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={!ok || periodTo === null}
      onConfirm={() => {
        acting.run(
          'SaveCompensationRating',
          {
            personId: data.employee.personId,
            input: { score: s, scaleMin: Number(min), scaleMax: Number(max), periodTo },
          },
          onClose,
        );
      }}
    >
      <TextField
        label={t('people.score', 'Score')}
        value={score}
        inputMode="decimal"
        onChange={setScore}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField
          label={t('people.scale_from', 'Scale from')}
          value={min}
          inputMode="decimal"
          onChange={setMin}
        />
        <TextField
          label={t('people.scale_to', 'Scale to')}
          value={max}
          inputMode="decimal"
          onChange={setMax}
        />
      </div>
      <DayField
        label={t('people.period_to', 'For the period ending')}
        value={periodTo}
        onChange={setPeriodTo}
      />
    </Ask>
  );
}

/* ----------------------------------------------------------- the list -- */

export function People(props: ScreenProps<PeopleData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('people.everybodys_pay', 'everybody’s pay')}>
      {(data) => <PeopleBody data={data} props={props} />}
    </Loaded>
  );
}

const NO_CHOICES = { grades: [], departments: [], locations: [], entities: [] };

function PeopleBody({
  data,
  props,
}: {
  readonly data: PeopleData;
  readonly props: ScreenProps<PeopleData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<'add' | 'import' | 'export' | null>(null);
  const search = props.search;
  const view = search?.['view'] ?? 'all';
  const group = search?.['group'] ?? '';
  const hidden = hiddenOf(search);
  const paged = usePaged(data.groups, data.next, group, props.onLoadMore);
  const open = (personId: string): void => {
    props.onNavigate?.(path(personId));
  };
  const values = (field: 'department' | 'location' | 'entity' | 'grade'): string[] =>
    data.options[field].map((o) => o.value).filter((v) => v !== '');
  const all: DataColumn<Row>[] = [
    {
      id: 'name',
      header: t('people.person', 'Person'),
      width: '16rem',
      sticky: true,
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar size="sm" name={r.name} src={r.photo} aria-hidden />
          <span className="flex min-w-0 flex-col">
            <To href={path(r.personId)} onNavigate={props.onNavigate}>
              {r.name}
            </To>
            <span className="truncate text-xs text-fg-muted">{r.grade ?? ''}</span>
          </span>
        </span>
      ),
    },
    {
      id: 'department',
      header: t('people.department', 'Department'),
      width: '10rem',
      cell: (r) => r.department ?? dash,
    },
    {
      id: 'manager',
      header: t('people.manager', 'Manager'),
      width: '11rem',
      hideOnCard: true,
      cell: (r) => r.manager ?? dash,
    },
    {
      id: 'pay',
      header: t('people.base_pay', 'Base pay'),
      numeric: true,
      width: '12rem',
      cardTrailing: true,
      cell: (r) =>
        r.amountMinor === null || r.basis === null || r.currency === null ? (
          <Badge size="sm" tone="danger">
            {t('people.no_pay', 'No pay set')}
          </Badge>
        ) : (
          <span>
            <Amount minor={r.amountMinor} currency={r.currency} />{' '}
            <span className="text-xs text-fg-muted">{basisLabel(r.basis)}</span>
          </span>
        ),
    },
    {
      id: 'year',
      header: t('people.a_year', 'A year'),
      numeric: true,
      width: '9rem',
      hideOnCard: true,
      cell: (r) =>
        r.yearMinor === null || r.currency === null ? (
          dash
        ) : (
          <Amount minor={r.yearMinor} currency={r.currency} />
        ),
    },
    {
      id: 'target',
      header: t('people.target', 'With components'),
      numeric: true,
      width: '10rem',
      hideOnCard: true,
      cell: (r) =>
        r.targetMinor === null || r.currency === null ? (
          dash
        ) : (
          <Amount minor={r.targetMinor} currency={r.currency} />
        ),
    },
    {
      id: 'position',
      header: t('people.in_band', 'In their band'),
      width: '12rem',
      cell: (r) => <Position compa={r.compa} zone={r.zone} />,
    },
    {
      id: 'rating',
      header: t('people.performance', 'Performance'),
      width: '9rem',
      hideOnCard: true,
      cell: (r) => <Score rating={r.rating} />,
    },
    {
      id: 'changed',
      header: t('people.last_change', 'Last change'),
      width: '11rem',
      hideOnCard: true,
      className: 'whitespace-nowrap',
      cell: (r) =>
        r.lastChange === null ? (
          dash
        ) : (
          <span className="inline-flex items-baseline gap-1.5">
            {day(r.lastChange.on)}
            <span className="text-xs text-fg-muted">
              <Pct value={r.lastChange.pct} />
            </span>
          </span>
        ),
    },
    {
      id: 'upcoming',
      header: t('people.coming', 'Coming'),
      width: '11rem',
      hideOnCard: true,
      className: 'whitespace-nowrap',
      cell: (r) =>
        r.upcoming === null ? (
          dash
        ) : (
          <span className="inline-flex items-baseline gap-1.5">
            {day(r.upcoming.on)}
            <span className="text-xs text-fg-muted">
              <Pct value={r.upcoming.pct} />
            </span>
          </span>
        ),
    },
    {
      id: 'checks',
      header: t('people.flags', 'Flags'),
      width: '14rem',
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          {r.excluded ? (
            <Badge size="sm" tone="neutral">
              {t('people.left_out', 'Left out')}
            </Badge>
          ) : null}
          <Flags checks={r.checks} />
        </span>
      ),
    },
  ];
  const columns = all.filter((c) => c.id === 'name' || !hidden.has(c.id));
  const canAdd = data.canEdit && !data.fromPeople;
  return (
    <div className="flex flex-col gap-4">
      <Header
        fallback={{
          title: t('people.title', 'People'),
          description: t(
            'people.description',
            'What everybody is paid, where it sits in their band and when it last changed.',
          ),
        }}
        actions={
          data.canEdit ? (
            <>
              {canAdd ? (
                <Button
                  variant="primary"
                  startIcon={<icons.add aria-hidden />}
                  onClick={() => {
                    acting.clear();
                    setDialog('add');
                  }}
                >
                  {t('people.add_person', 'Add a person')}
                </Button>
              ) : null}
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    aria-label={t('people.more', 'More')}
                    startIcon={<icons.more aria-hidden />}
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-56">
                  <DropdownMenuItem
                    onSelect={() => {
                      setDialog('import');
                    }}
                  >
                    {t('people.import_from_csv', 'Import from a CSV')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      setDialog('export');
                    }}
                  >
                    {t('people.export', 'Export')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : undefined
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      <ChipGroup
        type="single"
        scroll
        aria-label={t('people.views', 'Views')}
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
      <TotalsLine totals={data.totals} />
      <Card>
        <CardToolbar>
          <ListToolbar
            search={search}
            onFilter={props.onFilter}
            options={data.options}
            searchLabel={t('people.search', 'Search people')}
            count={data.count}
            sorts={sorts()}
            groups={GROUPS}
            columns={choicesOf(all)}
          />
        </CardToolbar>
        <DataTable
          arrive
          fill
          label={t('people.title', 'People')}
          rows={paged.rows}
          rowId={(r) => r.personId}
          describeRow={(r) => r.name}
          columns={columns}
          columnSizing="fill"
          estimateRowHeight={57}
          {...(group === '' ? {} : { groupBy: paged.groupOf, groupCount: paged.held })}
          {...(paged.loadMore === undefined ? {} : { onEndReached: paged.loadMore })}
          loadingMore={paged.loading}
          total={data.count.shown}
          onRowClick={(r) => {
            open(r.personId);
          }}
          endLabel={t(
            'people.thats_everyone',
            {
              one: 'That’s everyone · {{count}} person',
              other: 'That’s everyone · {{count}} people',
            },
            { count: data.count.shown },
          )}
          empty={
            data.count.all === 0 && view === 'all' ? (
              <EmptyState
                icon={<icons.people aria-hidden />}
                title={t('people.nobody_yet', 'Nobody here yet')}
                description={
                  data.fromPeople
                    ? t(
                        'people.nobody_yet_people',
                        'People appear here as they are added in People.',
                      )
                    : t(
                        'people.nobody_yet_description',
                        'Add them one by one, then import everybody’s pay from a CSV.',
                      )
                }
                action={
                  canAdd ? (
                    <Button
                      variant="primary"
                      onClick={() => {
                        setDialog('add');
                      }}
                    >
                      {t('people.add_person', 'Add a person')}
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <EmptyState
                title={t('people.nobody_matches', 'Nobody matches')}
                description={t(
                  'people.nobody_matches_description',
                  'Change the view, the search or the filters.',
                )}
                action={
                  <Button
                    onClick={() => {
                      props.onFilter?.({ view: null, q: null, conds: null, match: null });
                    }}
                  >
                    {t('people.show_everybody', 'Show everybody')}
                  </Button>
                }
              />
            )
          }
        />
      </Card>
      {dialog === 'add' ? (
        <PersonDialog
          initial={null}
          choices={{
            ...NO_CHOICES,
            grades: values('grade'),
            departments: values('department'),
            locations: values('location'),
            entities: values('entity'),
          }}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
          onAdded={open}
        />
      ) : null}
      {dialog === 'import' ? (
        <ImportDialog
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
          onDone={() => {
            props.onRefresh?.();
          }}
        />
      ) : null}
      {dialog === 'export' ? (
        <ExportDialog
          title={t('people.export_title', 'Export pay')}
          description={t(
            'people.export_description',
            'The people this list shows, as it is narrowed now.',
          )}
          operation="ExportCompensationPeople"
          variables={{ input: narrowed(search) }}
          layouts={[
            { value: 'people', label: t('people.export_people', 'Everybody’s pay today') },
            { value: 'history', label: t('people.export_history', 'Every change, a row each') },
          ]}
          acting={acting}
          onClose={() => {
            setDialog(null);
          }}
        />
      ) : null}
    </div>
  );
}

/* ---------------------------------------------------------- one person -- */

export function Person(props: ScreenProps<PersonData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('people.this_persons_pay', 'this person’s pay')}>
      {(data) => <PersonBody data={data} props={props} own={false} />}
    </Loaded>
  );
}
Person.crumbs = (props: ScreenProps<PersonData>) =>
  props.load.status === 'ready' ? [{ label: props.load.data.employee.name }] : [];

/** C8: an employee's own pay, with its history and never why it changed. */
export function Me(props: ScreenProps<PersonData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('people.your_pay', 'your pay')}>
      {(data) => <PersonBody data={data} props={props} own />}
    </Loaded>
  );
}

type Open =
  | { readonly kind: 'pay'; readonly correcting: Step | null }
  | { readonly kind: 'edit' | 'grade' | 'award' | 'rating' | 'request' }
  | { readonly kind: 'recurring'; readonly row: Recurring | null }
  | { readonly kind: 'removeRecurring'; readonly row: Recurring }
  | { readonly kind: 'revoke'; readonly row: Award };

function PersonBody({
  data,
  props,
  own,
}: {
  readonly data: PersonData;
  readonly props: ScreenProps<PersonData>;
  readonly own: boolean;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<Open | null>(null);
  const { employee, row } = data;
  const canEdit = data.canEdit === true;
  const id = employee.personId;
  const ours = employee.source === 'compensation';
  const show = (next: Open): void => {
    acting.clear();
    setDialog(next);
  };
  const close = (): void => {
    setDialog(null);
  };
  const now = data.history.find((s) => !s.superseded && s.pay.effectiveFrom <= today());
  const currency = data.currency;
  const compact = numberFormat({
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  });
  // The pay that stood, oldest first: what the chart climbs through.
  const stood = data.history
    .filter((s) => !s.superseded && s.yearMinor !== null && s.pay.currency === currency)
    .toReversed();
  const pending = data.pending ?? [];
  return (
    <div className="flex flex-col gap-4">
      <Header
        title={own ? undefined : <Faced who={employee} />}
        {...(own
          ? {
              fallback: {
                title: t('people.my_pay', 'My pay'),
                description: t(
                  'people.my_pay_description',
                  'What you are paid, and how it got there.',
                ),
              },
            }
          : {
              description:
                [employee.grade, employee.department, employee.location]
                  .filter((x) => x !== null && x !== '')
                  .join(' · ') || t('people.person', 'Person'),
            })}
        meta={
          employee.excluded && !own ? (
            <Badge size="sm" tone="neutral">
              {t('people.left_out_of_compensation', 'Left out of compensation')}
            </Badge>
          ) : undefined
        }
        actions={
          canEdit ? (
            <>
              <Button
                variant="primary"
                onClick={() => {
                  show({ kind: 'pay', correcting: null });
                }}
              >
                {now === undefined && data.history.length === 0
                  ? t('people.set_pay_short', 'Set pay')
                  : t('people.change_pay_short', 'Change pay')}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    aria-label={t('people.more', 'More')}
                    startIcon={<icons.more aria-hidden />}
                  />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="min-w-56">
                  {ours ? (
                    <DropdownMenuItem
                      onSelect={() => {
                        show({ kind: 'edit' });
                      }}
                    >
                      {t('people.edit_details', 'Edit details')}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      onSelect={() => {
                        show({ kind: 'grade' });
                      }}
                    >
                      {t('people.set_grade', 'Set the grade')}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onSelect={() => {
                      show({ kind: 'recurring', row: null });
                    }}
                  >
                    {t('people.add_recurring', 'Add a recurring component')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      show({ kind: 'award' });
                    }}
                  >
                    {t('people.give_award_short', 'Give a one-time award')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      show({ kind: 'rating' });
                    }}
                  >
                    {t('people.enter_score', 'Enter a performance score')}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    onSelect={() => {
                      acting.run('SetCompensationExcluded', {
                        personId: id,
                        input: { excluded: !employee.excluded },
                      });
                    }}
                  >
                    {employee.excluded
                      ? t('people.put_back', 'Put back into compensation')
                      : t('people.leave_out', 'Leave out of compensation')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : data.canRequest === true && row !== undefined ? (
            <Button
              variant="primary"
              onClick={() => {
                show({ kind: 'request' });
              }}
            >
              {t('people.ask_for_change', 'Ask for a pay change')}
            </Button>
          ) : undefined
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      {pending.length === 0 ? null : (
        <Alert
          tone="info"
          title={t('people.in_flight', 'A change to their pay is already proposed')}
          action={
            <Button asChild size="sm">
              <a
                href={
                  pending[0]?.cycleId == null
                    ? '/compensation/requests'
                    : `/compensation/cycles/${pending[0].cycleId}`
                }
              >
                {t('people.open_it', 'Open it')}
              </a>
            </Button>
          }
        >
          {t(
            'people.in_flight_description',
            'Changing pay here as well would leave the proposal reading against the wrong amount.',
          )}
        </Alert>
      )}
      {row === undefined || row.checks.length === 0 || own ? null : (
        <Alert tone="warning" title={t('people.flagged', 'Worth a look')}>
          <Flags checks={row.checks} />
        </Alert>
      )}
      <WidgetGrid size="sm" fill>
        <Stat
          label={t('people.base_pay', 'Base pay')}
          icon={<icons.pay aria-hidden />}
          iconPosition="start"
          tone="chart-1"
          value={
            row?.amountMinor == null || row.currency === null ? (
              '—'
            ) : (
              <Amount minor={row.amountMinor} currency={row.currency} />
            )
          }
          description={
            row?.basis == null
              ? t('people.no_pay', 'No pay set')
              : row.since === null
                ? basisLabel(row.basis)
                : t('people.per_since', '{{per}}, since {{date}}', {
                    per: basisLabel(row.basis),
                    date: day(row.since),
                  })
          }
        />
        <Stat
          label={t('people.target_a_year', 'A year, with components')}
          icon={<icons.analytics aria-hidden />}
          iconPosition="start"
          tone="chart-2"
          value={
            row?.targetMinor == null || row.currency === null ? (
              '—'
            ) : (
              <Amount minor={row.targetMinor} currency={row.currency} />
            )
          }
          description={
            row?.yearMinor == null || row.currency === null ? (
              ' '
            ) : (
              <span>
                {t('people.of_it_base', 'Base')}{' '}
                <Amount minor={row.yearMinor} currency={row.currency} />
              </span>
            )
          }
        />
        <Stat
          label={t('people.in_band', 'In their band')}
          icon={<icons.adjust aria-hidden />}
          iconPosition="start"
          tone="chart-3"
          value={row?.compa ?? '—'}
          {...(row?.band == null || row.yearMinor === null
            ? {}
            : {
                // The band drawn from its least to its most, filled to where their pay sits.
                chart: (
                  <Progress
                    size="sm"
                    label={t('people.position_in_band', 'Where their pay sits in the band')}
                    max={Math.max(row.band.maxMinor - row.band.minMinor, 1)}
                    value={Math.min(
                      Math.max(row.yearMinor - row.band.minMinor, 0),
                      Math.max(row.band.maxMinor - row.band.minMinor, 1),
                    )}
                  />
                ),
              })}
          description={
            row?.band == null || row.currency === null ? (
              t('people.no_band', 'No band for their grade')
            ) : (
              <span>
                <Amount minor={row.band.minMinor} currency={row.currency} /> –{' '}
                <Amount minor={row.band.maxMinor} currency={row.currency} />
              </span>
            )
          }
        />
        <Stat
          label={t('people.performance', 'Performance')}
          icon={<icons.goal aria-hidden />}
          iconPosition="start"
          tone="chart-4"
          value={row?.rating == null ? '—' : row.rating.score}
          description={
            row?.rating == null
              ? t('people.no_score', 'No score yet')
              : t('people.score_tier', '{{tier}}, for the period to {{date}}', {
                  tier: tierLabel(row.rating.tier),
                  date: day(row.rating.periodTo),
                })
          }
        />
      </WidgetGrid>
      {row?.upcoming == null || row.currency === null ? null : (
        <Alert
          tone="info"
          title={t('people.change_coming', 'A change is recorded for a later day')}
        >
          {t('people.change_coming_description', 'From {{date}}: {{amount}} {{per}}.', {
            date: day(row.upcoming.on),
            amount: moneyText(row.upcoming.amountMinor, row.currency),
            per: row.basis === null ? '' : basisLabel(row.basis),
          })}
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('people.over_time', 'Pay over time')}</CardTitle>
            <CardDescription>
              {t('people.over_time_description', 'A year of base pay at each change.')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {stood.length < 2 ? (
              <p className="text-sm text-fg-muted">
                {t('people.one_step', 'One amount so far. The second change draws the line.')}
              </p>
            ) : (
              <BarChart
                label={t('people.chart_label', 'Base pay a year at each change, in {{currency}}', {
                  currency,
                })}
                data={stood.map((s) => ({
                  label: day(s.pay.effectiveFrom),
                  value: major(s.yearMinor ?? 0, currency),
                }))}
                highlightIndex={stood.length - 1}
                format={(v) => compact.format(v)}
                height={200}
              />
            )}
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('people.details', 'Details')}</CardTitle>
            <CardDescription>
              {ours
                ? t('people.kept_here', 'Kept in Compensation.')
                : t('people.kept_in_people', 'From People, where they are changed.')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <KeyValues
              layout="aligned"
              items={[
                { label: t('people.grade', 'Grade'), value: employee.grade ?? '—' },
                { label: t('people.department', 'Department'), value: employee.department ?? '—' },
                { label: t('people.location', 'Location'), value: employee.location ?? '—' },
                { label: t('people.entity', 'Legal entity'), value: employee.entity ?? '—' },
                { label: t('people.manager', 'Manager'), value: employee.manager ?? '—' },
                { label: t('people.start', 'First day'), value: day(employee.start) },
                ...(employee.end === null
                  ? []
                  : [{ label: t('people.end', 'Last day'), value: day(employee.end) }]),
              ]}
            />
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('people.history', 'Pay history')}</CardTitle>
          <CardDescription>
            {t('people.history_description', 'Every change with the day it applies from.')}
          </CardDescription>
        </CardHeader>
        <DataTable<Step>
          fill
          label={t('people.history', 'Pay history')}
          rows={data.history}
          rowId={(s) => s.pay.id}
          describeRow={(s) => day(s.pay.effectiveFrom)}
          columns={[
            {
              id: 'from',
              header: t('people.from', 'From'),
              cell: (s) => (
                <span className="flex flex-wrap items-center gap-2">
                  {day(s.pay.effectiveFrom)}
                  {s.superseded ? (
                    <Badge size="sm" tone="neutral">
                      {t('people.replaced', 'Replaced')}
                    </Badge>
                  ) : s.pay.id === now?.pay.id ? (
                    <Badge size="sm" tone="success">
                      {t('people.in_force', 'In force')}
                    </Badge>
                  ) : s.pay.effectiveFrom > today() ? (
                    <Badge size="sm" tone="info">
                      {t('people.upcoming', 'Upcoming')}
                    </Badge>
                  ) : null}
                </span>
              ),
            },
            {
              id: 'pay',
              header: t('people.base_pay', 'Base pay'),
              numeric: true,
              cardTrailing: true,
              cell: (s) => (
                <span>
                  <Amount minor={s.pay.amountMinor} currency={s.pay.currency} />{' '}
                  <span className="text-xs text-fg-muted">{basisLabel(s.pay.basis)}</span>
                </span>
              ),
            },
            {
              id: 'change',
              header: t('people.change', 'Change'),
              numeric: true,
              cell: (s) =>
                s.deltaMinor === null || s.superseded ? (
                  dash
                ) : (
                  <span className="inline-flex items-baseline gap-1.5">
                    <Amount minor={s.deltaMinor} currency={s.pay.currency} signed />
                    <span className="text-xs text-fg-muted">
                      <Pct value={s.pct} />
                    </span>
                  </span>
                ),
            },
            {
              id: 'reason',
              header: t('people.reason', 'Reason'),
              hideOnCard: true,
              cell: (s) => reasonLabel(s.pay.reason),
            },
            {
              id: 'source',
              header: t('people.set_in', 'Set in'),
              hideOnCard: true,
              cell: (s) =>
                s.pay.source === 'people'
                  ? t('people.source_people', 'People')
                  : s.pay.cycleId === null
                    ? (s.pay.byName ?? t('people.source_here', 'Compensation'))
                    : t('people.source_cycle', 'A review cycle'),
            },
            ...(own
              ? []
              : [
                  {
                    id: 'note',
                    header: t('people.note', 'Note'),
                    hideOnCard: true,
                    cell: (s: Step) => s.pay.note ?? '',
                  },
                ]),
          ]}
          {...(canEdit
            ? {
                rowActions: (s: Step) =>
                  s.superseded
                    ? []
                    : [
                        {
                          id: 'correct',
                          label: t('people.correct', 'Correct this'),
                          onSelect: () => {
                            show({ kind: 'pay', correcting: s });
                          },
                        },
                      ],
              }
            : {})}
          empty={
            <EmptyState
              title={t('people.no_pay', 'No pay set')}
              description={
                own
                  ? t('people.no_pay_own', 'Nothing is recorded for you yet.')
                  : t(
                      'people.no_pay_description',
                      'Until it is, they are in no review cycle and count towards no total.',
                    )
              }
            />
          }
        />
      </Card>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('people.recurring', 'Recurring components')}</CardTitle>
            <CardDescription>
              {t('people.recurring_card', 'Pay beside the base, while it runs.')}
            </CardDescription>
          </CardHeader>
          <DataTable<Recurring>
            fill
            label={t('people.recurring', 'Recurring components')}
            rows={data.recurring}
            rowId={(r) => r.id}
            describeRow={(r) => r.name}
            columns={[
              {
                id: 'name',
                header: t('people.component', 'Component'),
                cell: (r) => (
                  <span className="flex flex-wrap items-center gap-2">
                    {r.name}
                    {r.running ? null : (
                      <Badge size="sm" tone="neutral">
                        {r.from > today()
                          ? t('people.not_yet', 'Not yet')
                          : t('people.ended', 'Ended')}
                      </Badge>
                    )}
                  </span>
                ),
              },
              {
                id: 'amount',
                header: t('people.amount', 'Amount'),
                numeric: true,
                cardTrailing: true,
                cell: (r) =>
                  r.percent !== null ? (
                    t('people.pct_of_base', '{{pct}}% of base', { pct: r.percent })
                  ) : r.amountMinor === null ? (
                    dash
                  ) : (
                    <span>
                      <Amount minor={r.amountMinor} currency={currency} />{' '}
                      <span className="text-xs text-fg-muted">{basisLabel(r.per)}</span>
                    </span>
                  ),
              },
              {
                id: 'dates',
                header: t('people.runs', 'Runs'),
                hideOnCard: true,
                className: 'whitespace-nowrap',
                cell: (r) =>
                  r.to === null
                    ? t('people.from_date', 'From {{date}}', { date: day(r.from) })
                    : `${day(r.from)} – ${day(r.to)}`,
              },
            ]}
            {...(canEdit
              ? {
                  rowActions: (r: Recurring) => [
                    {
                      id: 'edit',
                      label: t('people.change', 'Change'),
                      onSelect: () => {
                        show({ kind: 'recurring', row: r });
                      },
                    },
                    {
                      id: 'remove',
                      label: t('people.remove', 'Remove'),
                      destructive: true,
                      onSelect: () => {
                        show({ kind: 'removeRecurring', row: r });
                      },
                    },
                  ],
                }
              : {})}
            empty={
              <EmptyState
                title={t('people.no_recurring', 'Nothing beside the base')}
                description={t(
                  'people.no_recurring_description',
                  'A target bonus or an allowance is added here.',
                )}
              />
            }
          />
        </Card>
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('people.awards', 'One-time awards')}</CardTitle>
            <CardDescription>
              {t('people.awards_card', 'Each paid once, on its day.')}
            </CardDescription>
          </CardHeader>
          <DataTable<Award>
            fill
            label={t('people.awards', 'One-time awards')}
            rows={data.awards}
            rowId={(a) => a.id}
            describeRow={(a) => a.name}
            columns={[
              { id: 'name', header: t('people.component', 'Component'), cell: (a) => a.name },
              {
                id: 'amount',
                header: t('people.amount', 'Amount'),
                numeric: true,
                cardTrailing: true,
                cell: (a) => <Amount minor={a.amountMinor} currency={a.currency} />,
              },
              {
                id: 'on',
                header: t('people.paid_on', 'Paid on'),
                className: 'whitespace-nowrap',
                cell: (a) => day(a.on),
              },
            ]}
            {...(canEdit
              ? {
                  rowActions: (a: Award) => [
                    {
                      id: 'revoke',
                      label: t('people.take_back', 'Take back'),
                      destructive: true,
                      onSelect: () => {
                        show({ kind: 'revoke', row: a });
                      },
                    },
                  ],
                }
              : {})}
            empty={
              <EmptyState
                title={t('people.no_awards', 'No awards')}
                description={t(
                  'people.no_awards_description',
                  'A spot bonus or a signing bonus is recorded here.',
                )}
              />
            }
          />
        </Card>
      </div>
      {own ? null : (
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('people.scores', 'Performance scores')}</CardTitle>
            <CardDescription>
              {t(
                'people.scores_card',
                'What a review reads their pay against. From Performance, or entered here.',
              )}
            </CardDescription>
          </CardHeader>
          <DataTable<Rating>
            fill
            label={t('people.scores', 'Performance scores')}
            rows={data.ratings}
            rowId={(r) => r.id}
            describeRow={(r) => day(r.periodTo)}
            columns={[
              {
                id: 'period',
                header: t('people.period_ending', 'Period ending'),
                className: 'whitespace-nowrap',
                cell: (r) => (
                  <span className="flex flex-wrap items-center gap-2">
                    {day(r.periodTo)}
                    {r.superseded ? (
                      <Badge size="sm" tone="neutral">
                        {t('people.replaced', 'Replaced')}
                      </Badge>
                    ) : null}
                  </span>
                ),
              },
              {
                id: 'score',
                header: t('people.score', 'Score'),
                cardTrailing: true,
                cell: (r) => <Score rating={r} />,
              },
              {
                id: 'scale',
                header: t('people.scale', 'Scale'),
                hideOnCard: true,
                cell: (r) => `${String(r.scaleMin)} – ${String(r.scaleMax)}`,
              },
              {
                id: 'source',
                header: t('people.from_where', 'From'),
                hideOnCard: true,
                cell: (r) =>
                  r.source === 'performance'
                    ? t('people.source_performance', 'Performance')
                    : t('people.source_entered', 'Entered here'),
              },
            ]}
            empty={
              <EmptyState
                title={t('people.no_score', 'No score yet')}
                description={t(
                  'people.no_score_description',
                  'A review then reads their pay as it would a middling score.',
                )}
              />
            }
          />
        </Card>
      )}
      {dialog?.kind === 'pay' ? (
        <PayDialog data={data} correcting={dialog.correcting} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'edit' && data.choices !== undefined ? (
        <PersonDialog initial={employee} choices={data.choices} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'grade' ? (
        <GradeDialog data={data} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'recurring' ? (
        <RecurringDialog data={data} initial={dialog.row} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'award' ? (
        <AwardDialog data={data} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'rating' ? (
        <RatingDialog data={data} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'request' && row !== undefined ? (
        <ProposalDialog
          row={{ ...row, range: null, proposal: null }}
          cycleId={null}
          awards={[]}
          grades={[]}
          today={today()}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'removeRecurring' ? (
        <Ask
          open
          destructive
          onClose={close}
          title={t('people.remove_recurring', 'Remove {{name}}?', { name: dialog.row.name })}
          description={t(
            'people.remove_recurring_description',
            'To stop it from a day instead, change it and give it an end.',
          )}
          confirm={t('people.remove', 'Remove')}
          pending={acting.pending}
          error={acting.error}
          onConfirm={() => {
            acting.run('RemoveCompensationRecurring', { personId: id, id: dialog.row.id }, close);
          }}
        />
      ) : null}
      {dialog?.kind === 'revoke' ? (
        <Ask
          open
          destructive
          onClose={close}
          title={t('people.revoke_title', 'Take back {{name}}?', { name: dialog.row.name })}
          description={t(
            'people.revoke_description',
            'Payroll drops it from the month it was in, unless that run is already with its approver.',
          )}
          confirm={t('people.take_back', 'Take back')}
          pending={acting.pending}
          error={acting.error}
          onConfirm={() => {
            acting.run('RevokeCompensationAward', { personId: id, id: dialog.row.id }, close);
          }}
        />
      ) : null}
    </div>
  );
}
