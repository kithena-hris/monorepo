import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CardToolbar,
  ChipGroup,
  ChipGroupItem,
  Combobox,
  DataTable,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  Dropzone,
  EmptyState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  ImportSummary,
  Input,
  KeyValues,
  icons,
  type DataColumn,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import {
  Amount,
  AmountField,
  Ask,
  Faced,
  Flags,
  ListToolbar,
  Pick,
  PickOrAdd,
  Refusal,
  StateBadge,
  To,
  choicesOf,
  day,
  download,
  hiddenOf,
  majorText,
  minorOf,
  monthName,
  payTypeLabel,
  unitLabel,
  useAct,
  usePaged,
  type Acting,
} from './shared';
import type {
  Compensation,
  EmployeeData,
  EmployeeRow,
  EmployeesData,
  FileAnswer,
  ImportAnswer,
  Named,
  ScreenProps,
} from './types';

/**
 * P5, everybody Payroll pays, and P6, one of them: who they are, what they are
 * paid and from when, what is added every month, and the account it goes to.
 * Where People is switched on the person is People's and only pay is kept
 * here; alone, Payroll keeps the person as well.
 */

const VIEWS = ['active', 'leavers', 'left_out', 'all'] as const;

function viewLabel(view: string): string {
  switch (view) {
    case 'leavers':
      return t('employees.view_leavers', 'Leaving or left');
    case 'left_out':
      return t('employees.view_left_out', 'Left out of payroll');
    case 'all':
      return t('employees.view_all', 'Everybody');
    default:
      return t('employees.view_active', 'Paid now');
  }
}

const sorts = () => [
  { value: 'name:asc', label: t('employees.sort_name', 'Name') },
  { value: 'department:asc', label: t('employees.sort_department', 'Department') },
  { value: 'base:desc', label: t('employees.sort_base_most', 'Pay, highest first') },
  { value: 'base:asc', label: t('employees.sort_base_least', 'Pay, lowest first') },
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

interface Choices {
  readonly departments: readonly string[];
  readonly locations: readonly string[];
  readonly entities: readonly string[];
  readonly costCentres: readonly string[];
  readonly managers: readonly Named[];
}

interface Details {
  readonly personId: string | null;
  readonly name: string;
  readonly email: string | null;
  readonly number: string | null;
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly costCentre: string | null;
  readonly managerId: string | null;
  readonly start: string | null;
  readonly end: string | null;
}

const NOBODY: Details = {
  personId: null,
  name: '',
  email: null,
  number: null,
  department: null,
  location: null,
  entity: null,
  costCentre: null,
  managerId: null,
  start: null,
  end: null,
};

/* ------------------------------------------------------------ dialogs -- */

/** Somebody Payroll keeps itself: added, or changed. */
function EmployeeDialog({
  initial,
  choices,
  acting,
  onClose,
  onAdded,
}: {
  readonly initial: Details;
  readonly choices: Choices;
  readonly acting: Acting;
  readonly onClose: () => void;
  readonly onAdded?: (personId: string) => void;
}): JSX.Element {
  const [d, setD] = useState<Details>(initial);
  const set = <K extends keyof Details>(key: K, value: Details[K]): void => {
    setD((was) => ({ ...was, [key]: value }));
  };
  const blank = (v: string): string | null => (v.trim() === '' ? null : v.trim());
  const typed = (label: string, key: 'name' | 'email' | 'number', hint?: string) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <FieldControl>
        <Input
          {...(key === 'email' ? { type: 'email', autoComplete: 'off' } : {})}
          value={d[key] ?? ''}
          onChange={(e) => {
            set(key, key === 'name' ? e.target.value : blank(e.target.value));
          }}
        />
      </FieldControl>
      {hint === undefined ? null : <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
  const adding = initial.personId === null;
  const { personId: _id, ...body } = d;
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={
        adding
          ? t('employees.add_employee', 'Add employee')
          : t('employees.edit_named', 'Edit {{name}}', { name: initial.name })
      }
      {...(adding
        ? {
            description: t(
              'employees.add_description',
              'Who they are. Their pay and bank account are set on their page next.',
            ),
          }
        : {})}
      confirm={adding ? t('employees.add', 'Add') : t('employees.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={d.name.trim() === ''}
      onConfirm={() => {
        const input = { ...body, name: d.name.trim() };
        if (adding)
          acting.run('AddPayrollEmployee', { input }, (data) => {
            onClose();
            const made = (data as { personId?: string } | null)?.personId;
            if (made !== undefined) onAdded?.(made);
          });
        else acting.run('SavePayrollEmployee', { personId: initial.personId, input }, onClose);
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {typed(t('employees.name', 'Name'), 'name')}
        {typed(t('employees.email', 'Email'), 'email')}
        {typed(
          t('employees.personnel_number', 'Personnel number'),
          'number',
          t('employees.personnel_number_hint', 'The number your payroll provider knows them by.'),
        )}
        <Field>
          <FieldLabel>{t('employees.manager', 'Manager')}</FieldLabel>
          <FieldControl>
            <Combobox
              label={t('employees.manager', 'Manager')}
              clearable
              value={d.managerId}
              onChange={(v) => {
                set('managerId', typeof v === 'string' ? v : null);
              }}
              options={choices.managers
                .filter((m) => m.personId !== initial.personId)
                .map((m) => ({
                  value: m.personId,
                  label: m.name,
                  icon: <Avatar size="xs" name={m.name} src={m.photo} />,
                }))}
            />
          </FieldControl>
        </Field>
        <PickOrAdd
          label={t('employees.department', 'Department')}
          value={d.department}
          options={choices.departments}
          onChange={(v) => {
            set('department', v);
          }}
        />
        <PickOrAdd
          label={t('employees.location', 'Location')}
          value={d.location}
          options={choices.locations}
          onChange={(v) => {
            set('location', v);
          }}
        />
        <PickOrAdd
          label={t('employees.entity', 'Legal entity')}
          value={d.entity}
          options={choices.entities}
          onChange={(v) => {
            set('entity', v);
          }}
        />
        <PickOrAdd
          label={t('employees.cost_centre', 'Cost centre')}
          value={d.costCentre}
          options={choices.costCentres}
          onChange={(v) => {
            set('costCentre', v);
          }}
        />
        <Field>
          <FieldLabel>{t('employees.start', 'First day')}</FieldLabel>
          <FieldControl>
            <DatePicker
              label={t('employees.start', 'First day')}
              value={d.start}
              onChange={(v) => {
                set('start', v);
              }}
            />
          </FieldControl>
        </Field>
        <Field>
          <FieldLabel>{t('employees.end', 'Last day')}</FieldLabel>
          <FieldControl>
            <DatePicker
              label={t('employees.end', 'Last day')}
              value={d.end}
              onChange={(v) => {
                set('end', v);
              }}
            />
          </FieldControl>
          <FieldDescription>
            {t('employees.end_hint', 'Empty while they work here.')}
          </FieldDescription>
        </Field>
      </div>
    </Ask>
  );
}

/**
 * A server action takes one megabyte, so a file is held under it.
 * ponytail: one request a file; upload in parts when a company has more
 * than about ten thousand employees in one CSV.
 */
const IMPORT_LIMIT = 700_000;

/** Employees and their pay from a CSV: checked first, written on Apply. */
function ImportDialog({
  acting,
  onClose,
  onDone,
}: {
  readonly acting: Acting;
  readonly onClose: () => void;
  readonly onDone: () => void;
}): JSX.Element {
  const [csv, setCsv] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [checked, setChecked] = useState<ImportAnswer | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = (text: string, preview: boolean): void => {
    setWorking(true);
    setError(null);
    void acting.call('ImportPayrollEmployees', { input: { csv: text, preview } }).then((done) => {
      setWorking(false);
      if (!done.ok) {
        setError(done.message);
        return;
      }
      if (preview) setChecked(done.data as ImportAnswer);
      else {
        onDone();
        onClose();
      }
    });
  };
  const template = (): void => {
    void acting.call('PayrollImportTemplate', {}).then((done) => {
      if (done.ok) download(done.data as FileAnswer);
      else setError(done.message);
    });
  };
  const problems = checked?.problems ?? [];
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={t('employees.import_title', 'Import employees')}
      description={t(
        'employees.import_description',
        'A CSV with one row an employee: who they are, their pay and their bank account. Somebody already here, matched by personnel number or email, is updated.',
      )}
      confirm={
        checked === null
          ? t('employees.check_file', 'Check the file')
          : t(
              'employees.import_count',
              { one: 'Import {{count}} row', other: 'Import {{count}} rows' },
              { count: checked.added + checked.changed },
            )
      }
      pending={working}
      error={error}
      disabled={
        csv === null ||
        (checked !== null && (problems.length > 0 || checked.added + checked.changed === 0))
      }
      onConfirm={() => {
        if (csv !== null) send(csv, checked === null);
      }}
    >
      <Dropzone
        accept=".csv,text/csv"
        label={
          name === ''
            ? t('employees.drop_csv', 'Drop a CSV here, or choose one')
            : t('employees.chosen_file', '{{name}}. Drop another to replace it.', { name })
        }
        hint={t('employees.drop_hint', 'Comma or semicolon separated. Up to 700 KB.')}
        rejectMessage={t('employees.not_csv', 'That is not a CSV file')}
        onFiles={(files) => {
          const file = files[0];
          if (file === undefined) return;
          setChecked(null);
          if (file.size > IMPORT_LIMIT) {
            setCsv(null);
            setName('');
            setError(
              t('employees.too_big', 'That file is over 700 KB. Split it in two and import each.'),
            );
            return;
          }
          void file.text().then((text) => {
            setName(file.name);
            setCsv(text);
            send(text, true);
          });
        }}
      />
      <span>
        <Button
          size="sm"
          variant="ghost"
          startIcon={<icons.download aria-hidden />}
          onClick={template}
        >
          {t('employees.download_template', 'Download a template')}
        </Button>
      </span>
      {checked === null ? null : (
        <>
          <ImportSummary
            label={t('employees.rows_by_outcome', 'Rows by outcome')}
            tiles={[
              {
                id: 'added',
                label: t('employees.rows_new', 'New employees'),
                count: checked.added,
                tone: 'success',
              },
              {
                id: 'changed',
                label: t('employees.rows_changed', 'Updated'),
                count: checked.changed,
                tone: 'info',
              },
              {
                id: 'problems',
                label: t('employees.rows_problems', 'Problems'),
                count: problems.length,
                tone: problems.length === 0 ? 'neutral' : 'danger',
              },
            ]}
          />
          {problems.length === 0 ? null : (
            <Alert
              tone="danger"
              title={t('employees.fix_file', 'Fix these in the file, then drop it again')}
            >
              <ul className="flex flex-col gap-1">
                {problems.slice(0, 20).map((p) => (
                  <li key={`${String(p.line)}-${p.message}`}>
                    {t('employees.problem_line', 'Line {{line}}: {{message}}', {
                      line: String(p.line),
                      message: p.message,
                    })}
                  </li>
                ))}
                {problems.length > 20 ? (
                  <li>
                    {t('employees.more_problems', 'and {{count}} more', {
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

function ExportDialog({
  acting,
  onClose,
}: {
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [format, setFormat] = useState('xlsx');
  const [csv, setCsv] = useState('default');
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Ask
      open
      onClose={onClose}
      title={t('employees.export_title', 'Export employees')}
      description={t(
        'employees.export_description',
        'Everybody with their pay, in the columns the import reads: change it in a spreadsheet and import it back.',
      )}
      confirm={t('employees.download', 'Download')}
      pending={working}
      error={error}
      onConfirm={() => {
        setWorking(true);
        setError(null);
        void acting
          .call('ExportPayrollEmployees', {
            input: { format, csv: csv === 'default' ? null : csv },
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
      }}
    >
      <Pick
        label={t('employees.format', 'Format')}
        value={format}
        onChange={setFormat}
        options={[
          { value: 'xlsx', label: t('employees.format_xlsx', 'Excel workbook (.xlsx)') },
          { value: 'csv', label: t('employees.format_csv', 'CSV') },
        ]}
      />
      {format === 'csv' ? (
        <Pick
          label={t('employees.csv_style', 'Separator')}
          value={csv}
          onChange={setCsv}
          options={[
            { value: 'default', label: t('employees.csv_default', 'As set in Payroll’s settings') },
            { value: 'comma', label: t('employees.csv_comma', 'Comma, decimal point (1,234.50)') },
            {
              value: 'semicolon',
              label: t('employees.csv_semicolon', 'Semicolon, decimal comma (1.234,50)'),
            },
          ]}
        />
      ) : null}
    </Ask>
  );
}

/* ----------------------------------------------------------- the list -- */

export function Employees(props: ScreenProps<EmployeesData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('employees.employees', 'employees')}>
      {(data) => <EmployeesBody data={data} props={props} />}
    </Loaded>
  );
}

function EmployeesBody({
  data,
  props,
}: {
  readonly data: EmployeesData;
  readonly props: ScreenProps<EmployeesData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<'add' | 'import' | 'export' | null>(null);
  const search = props.search;
  const view = search?.['view'] ?? 'active';
  const group = search?.['group'] ?? '';
  const hidden = hiddenOf(search);
  const paged = usePaged(data.groups, data.next, group, props.onLoadMore);
  const { rows } = paged;
  const names = (field: 'department' | 'location' | 'entity' | 'costCentre'): string[] =>
    data.options[field].map((o) => o.value).filter((v) => v !== '');
  const choices: Choices = {
    departments: names('department'),
    locations: names('location'),
    entities: names('entity'),
    costCentres: names('costCentre'),
    managers: rows.map((r) => ({ personId: r.personId, name: r.name, photo: r.photo })),
  };
  const open = (personId: string): void => {
    props.onNavigate?.(`/payroll/employees/${personId}`);
  };
  const dash = <span className="text-fg-subtle">—</span>;
  const all: DataColumn<EmployeeRow>[] = [
    {
      id: 'name',
      header: t('employees.employee', 'Employee'),
      width: '16rem',
      sticky: true,
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar size="sm" name={r.name} src={r.photo} aria-hidden />
          <span className="flex min-w-0 flex-col">
            <To href={`/payroll/employees/${r.personId}`} onNavigate={props.onNavigate}>
              {r.name}
            </To>
            <span className="truncate text-xs text-fg-muted">{r.number ?? ''}</span>
          </span>
        </span>
      ),
    },
    {
      id: 'department',
      header: t('employees.department', 'Department'),
      width: '10rem',
      cell: (r) => r.department ?? dash,
    },
    {
      id: 'location',
      header: t('employees.location', 'Location'),
      width: '10rem',
      hideOnCard: true,
      cell: (r) => r.location ?? dash,
    },
    {
      id: 'manager',
      header: t('employees.manager', 'Manager'),
      width: '11rem',
      hideOnCard: true,
      cell: (r) => r.manager ?? dash,
    },
    {
      id: 'pay',
      header: t('employees.pay', 'Pay'),
      numeric: true,
      width: '12rem',
      cardTrailing: true,
      cell: (r) =>
        r.amountMinor === null || r.unit === null ? (
          <Badge size="sm" tone="danger">
            {payTypeLabel('none')}
          </Badge>
        ) : (
          <span>
            <Amount minor={r.amountMinor} currency={r.currency} />{' '}
            <span className="text-xs text-fg-muted">{unitLabel(r.unit)}</span>
          </span>
        ),
    },
    {
      id: 'monthly',
      header: t('employees.monthly', 'A full month'),
      numeric: true,
      width: '9rem',
      hideOnCard: true,
      cell: (r) =>
        r.monthlyMinor === null ? dash : <Amount minor={r.monthlyMinor} currency={r.currency} />,
    },
    {
      id: 'start',
      header: t('employees.start', 'First day'),
      width: '8rem',
      hideOnCard: true,
      className: 'whitespace-nowrap',
      cell: (r) => day(r.start),
    },
    {
      id: 'end',
      header: t('employees.end', 'Last day'),
      width: '8rem',
      hideOnCard: true,
      className: 'whitespace-nowrap',
      cell: (r) => (r.end === null ? dash : day(r.end)),
    },
    {
      id: 'checks',
      header: t('employees.status', 'Status'),
      width: '14rem',
      cell: (r) => (
        <span className="flex flex-wrap gap-1">
          {r.excluded ? (
            <Badge size="sm" tone="neutral">
              {t('employees.left_out', 'Left out')}
            </Badge>
          ) : null}
          <Flags
            checks={r.checks.filter(
              (c) => c === 'no_bank' || c === 'no_number' || c === 'no_hours',
            )}
          />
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
          title: t('employees.title', 'Employees'),
          description: t(
            'employees.description',
            'Everybody Payroll pays, what each is paid and where it goes.',
          ),
        }}
        actions={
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
                {t('employees.add_employee', 'Add employee')}
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  aria-label={t('employees.more', 'More')}
                  startIcon={<icons.more aria-hidden />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-56">
                {data.canEdit ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      setDialog('import');
                    }}
                  >
                    {t('employees.import_from_csv', 'Import from a CSV')}
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem
                  onSelect={() => {
                    setDialog('export');
                  }}
                >
                  {t('employees.export', 'Export')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      {data.fromPeople ? (
        <Alert tone="info" title={t('employees.from_people', 'Employees come from People')}>
          {t(
            'employees.from_people_description',
            'Names, departments and dates are changed in People. Pay, the personnel number and the bank account are kept here.',
          )}
        </Alert>
      ) : null}
      <ChipGroup
        type="single"
        scroll
        aria-label={t('employees.views', 'Views')}
        value={view}
        onValueChange={(v) => {
          props.onFilter?.({ view: v === '' || v === 'active' ? null : v });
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
            searchLabel={t('employees.search', 'Search employees')}
            count={data.count}
            sorts={sorts()}
            groups={GROUPS}
            columns={choicesOf(all)}
          />
        </CardToolbar>
        <DataTable
          arrive
          fill
          label={t('employees.title', 'Employees')}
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
            open(r.personId);
          }}
          rowActions={(r) => [
            {
              id: 'open',
              label: t('employees.open', 'Open'),
              onSelect: () => {
                open(r.personId);
              },
            },
            ...(data.canEdit
              ? [
                  {
                    id: 'exclude',
                    label: r.excluded
                      ? t('employees.put_back', 'Put back into payroll')
                      : t('employees.leave_out', 'Leave out of payroll'),
                    onSelect: () => {
                      acting.run('SetPayrollExcluded', {
                        personId: r.personId,
                        input: { excluded: !r.excluded },
                      });
                    },
                  },
                ]
              : []),
          ]}
          endLabel={t(
            'employees.thats_everyone',
            {
              one: 'That’s everyone · {{count}} employee',
              other: 'That’s everyone · {{count}} employees',
            },
            { count: data.count.shown },
          )}
          empty={
            data.count.all === 0 && view === 'active' ? (
              <EmptyState
                icon={<icons.people aria-hidden />}
                title={t('employees.nobody_yet', 'Nobody to pay yet')}
                description={
                  data.fromPeople
                    ? t(
                        'employees.nobody_yet_people',
                        'Employees appear here as they are added in People.',
                      )
                    : t(
                        'employees.nobody_yet_description',
                        'Add them one by one, or import everybody with their pay from a CSV.',
                      )
                }
                action={
                  canAdd ? (
                    <span className="flex flex-wrap justify-center gap-2">
                      <Button
                        variant="primary"
                        onClick={() => {
                          setDialog('add');
                        }}
                      >
                        {t('employees.add_employee', 'Add employee')}
                      </Button>
                      <Button
                        onClick={() => {
                          setDialog('import');
                        }}
                      >
                        {t('employees.import_from_csv', 'Import from a CSV')}
                      </Button>
                    </span>
                  ) : undefined
                }
              />
            ) : (
              <EmptyState
                title={t('employees.nobody_matches', 'Nobody matches')}
                description={t(
                  'employees.nobody_matches_description',
                  'Change the view, the search or the filters.',
                )}
                action={
                  <Button
                    onClick={() => {
                      props.onFilter?.({ view: 'all', q: null, conds: null, match: null });
                    }}
                  >
                    {t('employees.show_everybody', 'Show everybody')}
                  </Button>
                }
              />
            )
          }
        />
      </Card>
      {dialog === 'add' ? (
        <EmployeeDialog
          initial={NOBODY}
          choices={choices}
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

export function Employee(props: ScreenProps<EmployeeData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('employees.this_employee', 'this employee')}>
      {(data) => <EmployeeBody data={data} props={props} />}
    </Loaded>
  );
}

const today = (): string => new Date().toISOString().slice(0, 10);

function PayDialog({
  data,
  acting,
  onClose,
}: {
  readonly data: EmployeeData;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const now = data.compensation.find((c) => c.current === true);
  const [unit, setUnit] = useState<string>(now?.unit ?? 'month');
  const [currency, setCurrency] = useState(now?.currency ?? data.currency);
  const [amount, setAmount] = useState('');
  const [hours, setHours] = useState(now?.weeklyHours ?? '40');
  const [from, setFrom] = useState<string | null>(data.employee.start ?? today());
  const [note, setNote] = useState('');
  const minor = minorOf(amount, currency);
  const weekly = hours.trim().replace(',', '.');
  const hoursOk = /^\d{1,3}(\.\d{1,2})?$/u.test(weekly) && Number(weekly) > 0;
  const currencies = [...new Set([data.currency, currency, 'EUR', 'USD', 'GBP', 'CHF'])];
  return (
    <Ask
      open
      onClose={onClose}
      title={
        now === undefined
          ? t('employees.set_pay', 'Set {{name}}’s pay', { name: data.employee.name })
          : t('employees.change_pay', 'Change {{name}}’s pay', { name: data.employee.name })
      }
      description={t(
        'employees.pay_description',
        'It applies from the day you choose. A day in a month already approved is paid as back pay in the next run.',
      )}
      confirm={t('employees.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={minor === null || minor <= 0 || from === null || !hoursOk}
      onConfirm={() => {
        acting.run(
          'SetPayrollCompensation',
          {
            personId: data.employee.personId,
            input: {
              amountMinor: minor,
              currency,
              unit,
              weeklyHours: weekly,
              effectiveFrom: from,
              note: note.trim() === '' ? null : note.trim(),
            },
          },
          onClose,
        );
      }}
    >
      <Pick
        label={t('employees.paid', 'Paid')}
        value={unit}
        onChange={setUnit}
        options={[
          { value: 'month', label: t('employees.unit_month', 'A salary a month') },
          { value: 'year', label: t('employees.unit_year', 'A salary a year') },
          { value: 'hour', label: t('employees.unit_hour', 'By the hour') },
        ]}
      />
      <AmountField
        label={t('employees.amount', 'Amount')}
        value={amount}
        onChange={setAmount}
        currency={currency}
        invalid={amount !== '' && (minor === null || minor <= 0)}
        {...(now === undefined
          ? {}
          : {
              description: t('employees.now_paid', 'Now {{amount}} {{unit}}.', {
                amount: majorText(now.amountMinor, now.currency),
                unit: unitLabel(now.unit),
              }),
            })}
      />
      <Pick
        label={t('employees.currency', 'Currency')}
        value={currency}
        onChange={setCurrency}
        options={currencies.map((c) => ({ value: c, label: c }))}
      />
      <Field {...(hoursOk ? {} : { invalid: true })}>
        <FieldLabel>{t('employees.weekly_hours', 'Hours a week')}</FieldLabel>
        <FieldControl>
          <Input
            inputMode="decimal"
            value={hours}
            onChange={(e) => {
              setHours(e.target.value);
            }}
          />
        </FieldControl>
        <FieldDescription>
          {t(
            'employees.weekly_hours_hint',
            'What a full week is for them: it sets the hourly rate overtime is paid at.',
          )}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel>{t('employees.from', 'From')}</FieldLabel>
        <FieldControl>
          <DatePicker label={t('employees.from', 'From')} value={from} onChange={setFrom} />
        </FieldControl>
      </Field>
      <Field>
        <FieldLabel>{t('employees.note', 'Note')}</FieldLabel>
        <FieldControl>
          <Input
            value={note}
            onChange={(e) => {
              setNote(e.target.value);
            }}
          />
        </FieldControl>
      </Field>
    </Ask>
  );
}

type Recurring = EmployeeData['recurring'][number];

function RecurringDialog({
  data,
  initial,
  acting,
  onClose,
}: {
  readonly data: EmployeeData;
  readonly initial: Recurring | null;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const choices = data.items.filter((i) => i.active !== false);
  const [itemKey, setItemKey] = useState(initial?.itemKey ?? choices[0]?.key ?? '');
  const [amount, setAmount] = useState(
    initial === null ? '' : majorText(initial.amountMinor, data.currency),
  );
  const [from, setFrom] = useState<string | null>(initial?.from ?? today());
  const [to, setTo] = useState<string | null>(initial?.to ?? null);
  const [note, setNote] = useState(initial?.note ?? '');
  const minor = minorOf(amount, data.currency);
  return (
    <Ask
      open
      onClose={onClose}
      title={
        initial === null
          ? t('employees.add_recurring', 'Add something paid every month')
          : t('employees.edit_recurring', 'Edit {{name}}', { name: initial.name })
      }
      description={t(
        'employees.recurring_description',
        'An allowance or a deduction in every month from the first day to the last, in full even when the month is only partly covered.',
      )}
      confirm={t('employees.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={
        itemKey === '' ||
        minor === null ||
        minor === 0 ||
        from === null ||
        (to !== null && to < from)
      }
      onConfirm={() => {
        acting.run(
          'SavePayrollRecurring',
          {
            personId: data.employee.personId,
            input: {
              id: initial?.id ?? null,
              itemKey,
              amountMinor: minor,
              from,
              to,
              note: note.trim() === '' ? null : note.trim(),
            },
          },
          onClose,
        );
      }}
    >
      {choices.length === 0 ? (
        <Alert tone="info" title={t('employees.no_items', 'No pay items to choose from')}>
          {t('employees.no_items_description', 'Add one under Settings, Payroll, Pay items.')}
        </Alert>
      ) : (
        <>
          <Pick
            label={t('employees.pay_item', 'Pay item')}
            value={itemKey}
            onChange={setItemKey}
            disabled={initial !== null}
            options={choices.map((i) => ({
              value: i.key,
              label:
                i.kind === 'deduction'
                  ? t('employees.item_deduction', '{{name}} (deduction)', { name: i.name })
                  : i.name,
            }))}
          />
          <AmountField
            label={t('employees.amount_a_month', 'Amount a month')}
            value={amount}
            onChange={setAmount}
            currency={data.currency}
            invalid={amount !== '' && minor === null}
          />
          <Field>
            <FieldLabel>{t('employees.from', 'From')}</FieldLabel>
            <FieldControl>
              <DatePicker label={t('employees.from', 'From')} value={from} onChange={setFrom} />
            </FieldControl>
          </Field>
          <Field {...(to !== null && from !== null && to < from ? { invalid: true } : {})}>
            <FieldLabel>{t('employees.until', 'Until')}</FieldLabel>
            <FieldControl>
              <DatePicker label={t('employees.until', 'Until')} value={to} onChange={setTo} />
            </FieldControl>
            <FieldDescription>{t('employees.until_hint', 'Empty for no end.')}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel>{t('employees.note', 'Note')}</FieldLabel>
            <FieldControl>
              <Input
                value={note}
                onChange={(e) => {
                  setNote(e.target.value);
                }}
              />
            </FieldControl>
          </Field>
        </>
      )}
    </Ask>
  );
}

function BankDialog({
  data,
  acting,
  onClose,
}: {
  readonly data: EmployeeData;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [iban, setIban] = useState('');
  const [bic, setBic] = useState(data.bank?.bic ?? '');
  const [holder, setHolder] = useState(data.bank?.holder ?? data.employee.name);
  const typed = (label: string, value: string, set: (v: string) => void, hint?: string) => (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <FieldControl>
        <Input
          autoComplete="off"
          value={value}
          onChange={(e) => {
            set(e.target.value);
          }}
        />
      </FieldControl>
      {hint === undefined ? null : <FieldDescription>{hint}</FieldDescription>}
    </Field>
  );
  return (
    <Ask
      open
      onClose={onClose}
      title={t('employees.bank_title', '{{name}}’s bank account', { name: data.employee.name })}
      description={t(
        'employees.bank_description',
        'Kept encrypted. Only its last four characters are shown again; the whole number is written into the payments file.',
      )}
      confirm={t('employees.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={iban.trim().length < 4}
      onConfirm={() => {
        acting.run(
          'SetPayrollBank',
          {
            personId: data.employee.personId,
            input: {
              account: {
                iban: iban.trim(),
                bic: bic.trim() === '' ? null : bic.trim(),
                holder: holder.trim() === '' ? null : holder.trim(),
              },
            },
          },
          onClose,
        );
      }}
    >
      {typed(
        t('employees.iban', 'IBAN or account number'),
        iban,
        setIban,
        data.bank === null
          ? t('employees.iban_hint', 'An IBAN is checked; another number is kept as typed.')
          : t('employees.iban_replace', 'Replaces {{account}}.', { account: data.bank.account }),
      )}
      {typed(t('employees.bic', 'BIC'), bic, setBic)}
      {typed(t('employees.holder', 'Account holder'), holder, setHolder)}
    </Ask>
  );
}

function NumberDialog({
  data,
  acting,
  onClose,
}: {
  readonly data: EmployeeData;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [number, setNumber] = useState(data.employee.number ?? '');
  return (
    <Ask
      open
      onClose={onClose}
      title={t('employees.number_title', '{{name}}’s personnel number', {
        name: data.employee.name,
      })}
      description={t(
        'employees.number_description',
        'The number your payroll provider knows them by. It is written into every export.',
      )}
      confirm={t('employees.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      onConfirm={() => {
        acting.run(
          'SetPayrollNumber',
          {
            personId: data.employee.personId,
            input: { number: number.trim() === '' ? null : number.trim() },
          },
          onClose,
        );
      }}
    >
      <Field>
        <FieldLabel>{t('employees.personnel_number', 'Personnel number')}</FieldLabel>
        <FieldControl>
          <Input
            value={number}
            onChange={(e) => {
              setNumber(e.target.value);
            }}
          />
        </FieldControl>
      </Field>
    </Ask>
  );
}

type Open =
  | { readonly kind: 'edit' | 'pay' | 'bank' | 'number' | 'removeBank' }
  | { readonly kind: 'recurring'; readonly item: Recurring | null };

function EmployeeBody({
  data,
  props,
}: {
  readonly data: EmployeeData;
  readonly props: ScreenProps<EmployeeData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<Open | null>(null);
  const { employee, row, canEdit } = data;
  const id = employee.personId;
  const ours = employee.source === 'payroll';
  const show = (next: Open): void => {
    acting.clear();
    setDialog(next);
  };
  const close = (): void => {
    setDialog(null);
  };
  const now = data.compensation.find((c) => c.current === true);
  return (
    <div className="flex flex-col gap-4">
      <Header
        title={<Faced who={employee} />}
        description={
          [employee.number, employee.department, employee.location]
            .filter((x) => x !== null && x !== '')
            .join(' · ') || t('employees.employee', 'Employee')
        }
        meta={
          employee.excluded ? (
            <Badge size="sm" tone="neutral">
              {t('employees.left_out_of_payroll', 'Left out of payroll')}
            </Badge>
          ) : undefined
        }
        actions={
          canEdit ? (
            <>
              <Button
                variant="primary"
                onClick={() => {
                  show({ kind: 'pay' });
                }}
              >
                {now === undefined
                  ? t('employees.set_pay_short', 'Set pay')
                  : t('employees.change_pay_short', 'Change pay')}
              </Button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="secondary"
                    aria-label={t('employees.more', 'More')}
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
                      {t('employees.edit_details', 'Edit details')}
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem
                      onSelect={() => {
                        show({ kind: 'number' });
                      }}
                    >
                      {t('employees.set_number', 'Set the personnel number')}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onSelect={() => {
                      acting.run('SetPayrollExcluded', {
                        personId: id,
                        input: { excluded: !employee.excluded },
                      });
                    }}
                  >
                    {employee.excluded
                      ? t('employees.put_back', 'Put back into payroll')
                      : t('employees.leave_out', 'Leave out of payroll')}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          ) : undefined
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      {row.checks.length === 0 || employee.excluded ? null : (
        <Alert
          tone={row.checks.some((c) => c === 'no_salary' || c === 'no_hours') ? 'warning' : 'info'}
          title={t('employees.flagged', 'Flagged in this month’s run')}
        >
          <Flags checks={row.checks} />
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('employees.details', 'Details')}</CardTitle>
            <CardDescription>
              {ours
                ? t('employees.kept_here', 'Kept in Payroll.')
                : t('employees.kept_in_people', 'From People, where they are changed.')}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <KeyValues
              layout="aligned"
              items={[
                { label: t('employees.email', 'Email'), value: employee.email ?? '—' },
                {
                  label: t('employees.personnel_number', 'Personnel number'),
                  value: employee.number ?? '—',
                },
                {
                  label: t('employees.department', 'Department'),
                  value: employee.department ?? '—',
                },
                { label: t('employees.location', 'Location'), value: employee.location ?? '—' },
                { label: t('employees.entity', 'Legal entity'), value: employee.entity ?? '—' },
                {
                  label: t('employees.cost_centre', 'Cost centre'),
                  value: employee.costCentre ?? '—',
                },
                { label: t('employees.manager', 'Manager'), value: employee.manager ?? '—' },
                { label: t('employees.start', 'First day'), value: day(employee.start) },
                { label: t('employees.end', 'Last day'), value: day(employee.end) },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('employees.bank_account', 'Bank account')}</CardTitle>
            <CardDescription>
              {t('employees.bank_card_description', 'Where their pay goes, for the payments file.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {!data.keepsBank ? (
              <Alert
                tone="info"
                title={t('employees.no_bank_here', 'Bank accounts are not kept yet')}
              >
                {t(
                  'employees.no_bank_here_description',
                  'This installation has no key to encrypt them with. The payments file leaves the account column empty.',
                )}
              </Alert>
            ) : data.bank === null ? (
              <p className="text-sm text-fg-muted">
                {t('employees.no_bank', 'No account on file.')}
              </p>
            ) : (
              <KeyValues
                layout="aligned"
                items={[
                  { label: t('employees.account', 'Account'), value: data.bank.account },
                  { label: t('employees.bic', 'BIC'), value: data.bank.bic ?? '—' },
                  {
                    label: t('employees.holder', 'Account holder'),
                    value: data.bank.holder ?? '—',
                  },
                ]}
              />
            )}
            {canEdit && data.keepsBank ? (
              <span className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    show({ kind: 'bank' });
                  }}
                >
                  {data.bank === null
                    ? t('employees.add_account', 'Add account')
                    : t('employees.replace_account', 'Replace account')}
                </Button>
                {data.bank === null ? null : (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      show({ kind: 'removeBank' });
                    }}
                  >
                    {t('employees.remove', 'Remove')}
                  </Button>
                )}
              </span>
            ) : null}
          </CardContent>
        </Card>
      </div>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('employees.pay', 'Pay')}</CardTitle>
          <CardDescription>
            {t('employees.pay_card_description', 'Each change with the day it applies from.')}
          </CardDescription>
        </CardHeader>
        <DataTable<Compensation>
          fill
          label={t('employees.pay', 'Pay')}
          rows={data.compensation}
          rowId={(c) => c.id}
          describeRow={(c) => day(c.effectiveFrom)}
          columns={[
            {
              id: 'from',
              header: t('employees.from', 'From'),
              cell: (c) => (
                <span className="flex flex-wrap items-center gap-2">
                  {day(c.effectiveFrom)}
                  {c.current === true ? (
                    <Badge size="sm" tone="success">
                      {t('employees.in_force', 'In force')}
                    </Badge>
                  ) : c.replaced === true ? (
                    <Badge size="sm" tone="neutral">
                      {t('employees.replaced', 'Replaced')}
                    </Badge>
                  ) : c.effectiveFrom > today() ? (
                    <Badge size="sm" tone="info">
                      {t('employees.upcoming', 'Upcoming')}
                    </Badge>
                  ) : null}
                </span>
              ),
            },
            {
              id: 'amount',
              header: t('employees.amount', 'Amount'),
              numeric: true,
              cardTrailing: true,
              cell: (c) => (
                <span>
                  <Amount minor={c.amountMinor} currency={c.currency} />{' '}
                  <span className="text-xs text-fg-muted">{unitLabel(c.unit)}</span>
                </span>
              ),
            },
            {
              id: 'hours',
              header: t('employees.weekly_hours', 'Hours a week'),
              numeric: true,
              hideOnCard: true,
              cell: (c) => c.weeklyHours,
            },
            {
              id: 'source',
              header: t('employees.set_in', 'Set in'),
              hideOnCard: true,
              cell: (c) =>
                c.source === 'people'
                  ? t('employees.people', 'People')
                  : c.source === 'compensation'
                    ? t('employees.compensation', 'Compensation')
                    : t('employees.payroll', 'Payroll'),
            },
            {
              id: 'note',
              header: t('employees.note', 'Note'),
              hideOnCard: true,
              cell: (c) => c.note ?? '',
            },
          ]}
          {...(canEdit
            ? {
                rowActions: (c: Compensation) =>
                  c.replaced === true
                    ? []
                    : [
                        {
                          id: 'void',
                          label: t('employees.take_back', 'Take this change back'),
                          destructive: true,
                          onSelect: () => {
                            acting.run('VoidPayrollCompensation', { personId: id, id: c.id });
                          },
                        },
                      ],
              }
            : {})}
          empty={
            <EmptyState
              title={t('employees.no_pay', 'No pay set')}
              description={t(
                'employees.no_pay_description',
                'Until it is, this employee stops the run from being sent for approval.',
              )}
              action={
                canEdit ? (
                  <Button
                    variant="primary"
                    onClick={() => {
                      show({ kind: 'pay' });
                    }}
                  >
                    {t('employees.set_pay_short', 'Set pay')}
                  </Button>
                ) : undefined
              }
            />
          }
        />
      </Card>
      <Card>
        <CardHeader>
          <CardTitle level={2}>{t('employees.every_month', 'Every month')}</CardTitle>
          <CardDescription>
            {t(
              'employees.every_month_description',
              'Allowances and deductions added to each run without being entered again.',
            )}
          </CardDescription>
        </CardHeader>
        <DataTable<Recurring>
          fill
          label={t('employees.every_month', 'Every month')}
          rows={data.recurring}
          rowId={(r) => r.id}
          describeRow={(r) => r.name}
          columns={[
            {
              id: 'item',
              header: t('employees.pay_item', 'Pay item'),
              cell: (r) => (
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.name}</span>
                  {r.ended ? (
                    <Badge size="sm" tone="neutral">
                      {t('employees.ended', 'Ended')}
                    </Badge>
                  ) : null}
                </span>
              ),
            },
            {
              id: 'amount',
              header: t('employees.amount_a_month', 'Amount a month'),
              numeric: true,
              cardTrailing: true,
              cell: (r) => (
                <Amount
                  minor={r.kind === 'deduction' ? -r.amountMinor : r.amountMinor}
                  currency={data.currency}
                  signed
                />
              ),
            },
            {
              id: 'from',
              header: t('employees.from', 'From'),
              hideOnCard: true,
              cell: (r) => day(r.from),
            },
            {
              id: 'to',
              header: t('employees.until', 'Until'),
              hideOnCard: true,
              cell: (r) => (r.to === null ? t('employees.no_end', 'No end') : day(r.to)),
            },
            {
              id: 'note',
              header: t('employees.note', 'Note'),
              hideOnCard: true,
              cell: (r) => r.note ?? '',
            },
          ]}
          {...(canEdit
            ? {
                rowActions: (r: Recurring) => [
                  {
                    id: 'edit',
                    label: t('employees.edit', 'Edit'),
                    onSelect: () => {
                      show({ kind: 'recurring', item: r });
                    },
                  },
                  {
                    id: 'remove',
                    label: t('employees.remove', 'Remove'),
                    destructive: true,
                    onSelect: () => {
                      acting.run('RemovePayrollRecurring', { personId: id, id: r.id });
                    },
                  },
                ],
              }
            : {})}
          empty={
            <EmptyState
              title={t('employees.nothing_every_month', 'Nothing is added every month')}
              description={t(
                'employees.nothing_every_month_description',
                'A travel allowance, a company pension, a meal deduction.',
              )}
            />
          }
        />
        {canEdit ? (
          <CardContent>
            <Button
              startIcon={<icons.add aria-hidden />}
              onClick={() => {
                show({ kind: 'recurring', item: null });
              }}
            >
              {t('employees.add_recurring_short', 'Add')}
            </Button>
          </CardContent>
        ) : null}
      </Card>
      {data.history.length === 0 ? null : (
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('employees.months', 'Months')}</CardTitle>
          </CardHeader>
          <DataTable
            fill
            label={t('employees.months', 'Months')}
            rows={data.history}
            rowId={(h) => h.month}
            describeRow={(h) => monthName(h.month)}
            onRowClick={(h) => {
              props.onNavigate?.(`/payroll/runs/${h.month}/${id}`);
            }}
            columns={[
              {
                id: 'month',
                header: t('employees.month', 'Month'),
                cell: (h) => (
                  <To href={`/payroll/runs/${h.month}/${id}`} onNavigate={props.onNavigate}>
                    {monthName(h.month)}
                  </To>
                ),
              },
              {
                id: 'state',
                header: t('employees.state', 'State'),
                hideOnCard: true,
                cell: (h) => <StateBadge state={h.state} />,
              },
              {
                id: 'gross',
                header: t('employees.gross', 'Gross'),
                numeric: true,
                hideOnCard: true,
                cell: (h) => <Amount minor={h.grossMinor} currency={h.currency} />,
              },
              {
                id: 'deductions',
                header: t('employees.deductions', 'Deductions'),
                numeric: true,
                hideOnCard: true,
                cell: (h) => <Amount minor={h.deductionsMinor} currency={h.currency} />,
              },
              {
                id: 'total',
                header: t('employees.total', 'Total to pay'),
                numeric: true,
                cardTrailing: true,
                cell: (h) => <Amount minor={h.totalMinor} currency={h.currency} />,
              },
            ]}
          />
        </Card>
      )}
      {dialog?.kind === 'edit' ? (
        <EmployeeDialog
          initial={{ ...employee }}
          choices={data.choices}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'pay' ? <PayDialog data={data} acting={acting} onClose={close} /> : null}
      {dialog?.kind === 'bank' ? <BankDialog data={data} acting={acting} onClose={close} /> : null}
      {dialog?.kind === 'number' ? (
        <NumberDialog data={data} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'recurring' ? (
        <RecurringDialog data={data} initial={dialog.item} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'removeBank' ? (
        <Ask
          open
          destructive
          onClose={close}
          title={t('employees.remove_bank_title', 'Remove {{name}}’s bank account?', {
            name: employee.name,
          })}
          description={t(
            'employees.remove_bank_description',
            'The payments file leaves their account empty until one is added again.',
          )}
          confirm={t('employees.remove', 'Remove')}
          pending={acting.pending}
          error={acting.error}
          onConfirm={() => {
            acting.run('SetPayrollBank', { personId: id, input: { account: null } }, close);
          }}
        />
      ) : null}
    </div>
  );
}
