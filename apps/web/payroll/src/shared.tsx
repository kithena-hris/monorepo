import {
  Alert,
  Avatar,
  Badge,
  Button,
  Chip,
  ChipRow,
  ColumnChooser,
  Combobox,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  FilterBuilder,
  Input,
  Money,
  SearchField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toolbar,
  ViewMenu,
  ViewMenuSection,
  dateFormat,
  icons,
  isConditionComplete,
  numberFormat,
  type FilterField,
  type FilterGroup,
} from '@reach/ui';
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type JSX,
  type MouseEvent,
  type ReactNode,
} from 'react';

import { t } from './i18n';
import type {
  Category,
  Check,
  Cond,
  Done,
  Field as TableField,
  FileAnswer,
  Grouped,
  Named,
  Options,
  PeriodState,
  ScreenProps,
  Totals,
} from './types';

/**
 * What every Payroll screen does the same way: a link that stays in the app,
 * a write with its pending state and refusal, money, months and days in the
 * reader's form, the words for a state and a check, and a list's one toolbar.
 */

export type Tone = 'neutral' | 'accent' | 'info' | 'success' | 'warning' | 'danger';

/** A link the shell's router follows without a page load. */
export function To({
  href,
  onNavigate,
  children,
  className,
}: {
  readonly href: string;
  readonly onNavigate?: ((to: string) => void) | undefined;
  readonly children: ReactNode;
  readonly className?: string;
}): JSX.Element {
  return (
    <a
      href={href}
      className={className ?? 'font-medium text-fg hover:underline'}
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (onNavigate === undefined || e.metaKey || e.ctrlKey || e.shiftKey) return;
        e.preventDefault();
        onNavigate(href);
      }}
    >
      {children}
    </a>
  );
}

export interface Acting {
  readonly pending: boolean;
  readonly error: string | null;
  readonly clear: () => void;
  readonly run: (
    name: string,
    variables: Readonly<Record<string, unknown>>,
    after?: (data: unknown) => void,
  ) => void;
  readonly call: (name: string, variables: Readonly<Record<string, unknown>>) => Promise<Done>;
}

/** One write: run it, show its refusal, refresh the page's data when it lands. */
export function useAct(props: Pick<ScreenProps<unknown>, 'onAct' | 'onRefresh'>): Acting {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const call = async (name: string, variables: Readonly<Record<string, unknown>>): Promise<Done> =>
    props.onAct === undefined
      ? { ok: false, message: t('shared.not_available_here', 'Not available here') }
      : props.onAct(name, variables);
  return {
    pending,
    error,
    clear: () => {
      setError(null);
    },
    call,
    run: (name, variables, after) => {
      setError(null);
      start(async () => {
        const done = await call(name, variables);
        if (!done.ok) {
          setError(done.message);
          return;
        }
        after?.(done.data);
        props.onRefresh?.();
      });
    },
  };
}

export function Refusal({ error }: { readonly error: string | null }): JSX.Element | null {
  return error === null ? null : (
    <Alert tone="danger" title={t('shared.that_did_not_go_through', 'That did not go through')}>
      {error}
    </Alert>
  );
}

/* ------------------------------------------------------------- figures -- */

/** Minor units as money: exact, in the currency's own places. */
export function Amount({
  minor,
  currency,
  signed = false,
  className,
}: {
  readonly minor: number;
  readonly currency: string;
  /** Negatives in the danger tone: a deduction, a month below the last. */
  readonly signed?: boolean;
  readonly className?: string;
}): JSX.Element {
  return (
    <Money
      minorUnits={String(minor)}
      currency={currency}
      {...(signed ? { signColored: true } : {})}
      {...(className === undefined ? {} : { className })}
    />
  );
}

/** How many decimal places a currency keeps: 2 for EUR, 0 for JPY. */
const places = (currency: string): number =>
  numberFormat({ style: 'currency', currency }).resolvedOptions().maximumFractionDigits ?? 2;

/** Minor units as a number of the currency's own unit, for a chart's scale only. */
export const major = (minor: number, currency: string): number => minor / 10 ** places(currency);

/** Minor units as the reader writes money, for a sentence: "€3,000.00". */
export const moneyText = (minor: number, currency: string): string =>
  numberFormat({ style: 'currency', currency }).format(major(minor, currency));

/** Minor units as the text a field holds: "3000.00". */
export const majorText = (minor: number, currency: string): string =>
  (minor / 10 ** places(currency)).toFixed(places(currency));

/**
 * What somebody typed as minor units, or null when it is not an amount.
 * "2.400,50" and "2,400.50" both read as 240050: with both marks the last is
 * the decimal one; a lone mark followed by exactly three digits is thousands.
 */
export function minorOf(text: string, currency: string): number | null {
  const digits = places(currency);
  let s = text.replaceAll(/[\s'’]/gu, '');
  const negative = s.startsWith('-');
  if (negative) s = s.slice(1);
  if (!/^\d[\d.,]*$/u.test(s)) return null;
  const last = Math.max(s.lastIndexOf('.'), s.lastIndexOf(','));
  const marks = (s.match(/[.,]/gu) ?? []).length;
  const thousands = marks === 1 && s.length - last - 1 === 3 && digits !== 3;
  const whole = last === -1 || thousands ? s.replaceAll(/[.,]/gu, '') : s.slice(0, last);
  const part = last === -1 || thousands ? '' : s.slice(last + 1);
  if (part.length > digits || /[.,]/u.test(part)) return null;
  const minor = Number(whole.replaceAll(/[.,]/gu, '') + part.padEnd(digits, '0'));
  return Number.isSafeInteger(minor) ? (negative ? -minor : minor) : null;
}

const MONTH = dateFormat({ month: 'long', year: 'numeric', timeZone: 'UTC' });
const MONTH_SHORT = dateFormat({ month: 'short', year: '2-digit', timeZone: 'UTC' });
const DAY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

/** "2026-12" as "December 2026". */
export const monthName = (month: string): string => MONTH.format(new Date(`${month}-01T00:00:00Z`));
/** "2026-12" as "Dec 26", for a chart's axis. */
export const monthShort = (month: string): string =>
  MONTH_SHORT.format(new Date(`${month}-01T00:00:00Z`));
/** "2026-12-31" as "31 Dec 2026". */
export const day = (iso: string | null): string =>
  iso === null || iso === '' ? '—' : DAY.format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

/** A change against last month: "+€500.00 · +4.2%". */
export function Delta({
  minor,
  pct,
  currency,
}: {
  readonly minor: number;
  readonly pct?: string | null;
  readonly currency: string;
}): JSX.Element {
  if (minor === 0) return <span className="text-fg-subtle">—</span>;
  return (
    <span className="inline-flex items-baseline gap-1.5">
      <span>
        {minor > 0 ? '+' : ''}
        <Amount minor={minor} currency={currency} />
      </span>
      {pct == null ? null : (
        <span className="text-xs text-fg-muted">
          {minor > 0 ? '+' : ''}
          {pct}%
        </span>
      )}
    </span>
  );
}

/* --------------------------------------------------------------- words -- */

const STATE: Readonly<Record<PeriodState, { readonly tone: Tone; readonly label: () => string }>> =
  {
    open: { tone: 'neutral', label: () => t('shared.state_open', 'Open') },
    in_review: {
      tone: 'warning',
      label: () => t('shared.state_in_review', 'Waiting for approval'),
    },
    approved: { tone: 'success', label: () => t('shared.state_approved', 'Approved') },
    paid: { tone: 'accent', label: () => t('shared.state_paid', 'Paid') },
  };

export const stateLabel = (state: PeriodState): string => STATE[state].label();

export function StateBadge({ state }: { readonly state: PeriodState }): JSX.Element {
  return (
    <Badge size="sm" tone={STATE[state].tone}>
      {stateLabel(state)}
    </Badge>
  );
}

const CHECK: Readonly<Record<Check, { readonly tone: Tone; readonly label: () => string }>> = {
  no_salary: { tone: 'danger', label: () => t('shared.check_no_salary', 'No salary') },
  no_hours: { tone: 'danger', label: () => t('shared.check_no_hours', 'No hours') },
  negative: { tone: 'danger', label: () => t('shared.check_negative', 'Below zero') },
  no_bank: { tone: 'warning', label: () => t('shared.check_no_bank', 'No bank account') },
  no_number: { tone: 'warning', label: () => t('shared.check_no_number', 'No personnel number') },
  moved: { tone: 'warning', label: () => t('shared.check_moved', 'Large change') },
  joined: { tone: 'info', label: () => t('shared.check_joined', 'Joined') },
  left: { tone: 'info', label: () => t('shared.check_left', 'Left') },
  salary_changed: {
    tone: 'neutral',
    label: () => t('shared.check_salary_changed', 'Salary changed'),
  },
  unpaid_leave: { tone: 'neutral', label: () => t('shared.check_unpaid_leave', 'Unpaid leave') },
  // Yellow, as a file highlights it: a change made after its month was approved.
  retro: { tone: 'warning', label: () => t('shared.check_retrospective', 'Retrospective') },
};

export const checkLabel = (check: string): string =>
  check in CHECK ? CHECK[check as Check].label() : check;

/** A row's checks as badges, what stops the run first. */
export function Flags({ checks }: { readonly checks: readonly Check[] }): JSX.Element | null {
  if (checks.length === 0) return null;
  return (
    <span className="flex flex-wrap gap-1">
      {checks.map((c) => (
        <Badge key={c} size="sm" tone={CHECK[c].tone}>
          {CHECK[c].label()}
        </Badge>
      ))}
    </span>
  );
}

export const CATEGORIES: readonly Category[] = [
  'salary',
  'bonus',
  'commission',
  'overtime',
  'allowance',
  'reimbursement',
  'unpaid_leave',
  'retro',
  'other',
];

export function categoryLabel(category: Category): string {
  switch (category) {
    case 'salary':
      return t('shared.category_salary', 'Base pay');
    case 'bonus':
      return t('shared.category_bonus', 'Bonus');
    case 'commission':
      return t('shared.category_commission', 'Commission');
    case 'overtime':
      return t('shared.category_overtime', 'Overtime');
    case 'allowance':
      return t('shared.category_allowance', 'Allowances');
    case 'reimbursement':
      return t('shared.category_reimbursement', 'Reimbursements');
    case 'unpaid_leave':
      return t('shared.category_unpaid_leave', 'Unpaid leave');
    case 'retro':
      return t('shared.category_retrospective', 'Retrospective pay');
    case 'other':
      return t('shared.category_other', 'Other');
  }
}

export function payTypeLabel(type: string): string {
  return type === 'salaried'
    ? t('shared.pay_salaried', 'Salaried')
    : type === 'hourly'
      ? t('shared.pay_hourly', 'Hourly')
      : t('shared.pay_none', 'No pay set');
}

export function unitLabel(unit: string): string {
  return unit === 'hour'
    ? t('shared.per_hour', 'an hour')
    : unit === 'year'
      ? t('shared.per_year', 'a year')
      : t('shared.per_month', 'a month');
}

/* --------------------------------------------------------------- files -- */

/** Hands the browser a file Payroll wrote, to save. */
export function download(file: FileAnswer): void {
  const bytes = Uint8Array.from(atob(file.base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: file.mediaType }));
  const link = document.createElement('a');
  link.href = url;
  link.download = file.filename;
  link.click();
  URL.revokeObjectURL(url);
}

/* --------------------------------------------------------------- forms -- */

/** An amount of money, typed: Reach's `Input`, read as minor units by `minorOf`. */
export function AmountField({
  label,
  value,
  onChange,
  currency,
  description,
  invalid = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly currency: string;
  readonly description?: string;
  readonly invalid?: boolean;
}): JSX.Element {
  return (
    <Field {...(invalid ? { invalid: true } : {})}>
      <FieldLabel>{label}</FieldLabel>
      <FieldControl>
        <Input
          inputMode="decimal"
          value={value}
          endAdornment={currency}
          onChange={(e) => {
            onChange(e.target.value);
          }}
        />
      </FieldControl>
      {description === undefined ? null : <FieldDescription>{description}</FieldDescription>}
    </Field>
  );
}

/** One of a short list, labelled: Reach's `Select` in a `Field`. */
export function Pick({
  label,
  value,
  onChange,
  options,
  description,
  disabled = false,
}: {
  readonly label: string;
  readonly value: string;
  readonly onChange: (value: string) => void;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly description?: string;
  readonly disabled?: boolean;
}): JSX.Element {
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <FieldControl>
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
        </FieldControl>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {description === undefined ? null : <FieldDescription>{description}</FieldDescription>}
    </Field>
  );
}

/**
 * One of a list that grows: picked from what the company already uses, or a
 * new one made by typing its name, so the first department can exist.
 */
export function PickOrAdd({
  label,
  value,
  onChange,
  options,
}: {
  readonly label: string;
  readonly value: string | null;
  readonly onChange: (value: string | null) => void;
  readonly options: readonly string[];
}): JSX.Element {
  const [query, setQuery] = useState('');
  const typed = query.trim();
  const known = [...new Set([...options, ...(value === null ? [] : [value])])].filter(
    (o) => o !== '',
  );
  return (
    <Field>
      <FieldLabel>{label}</FieldLabel>
      <FieldControl>
        <Combobox
          label={label}
          clearable
          value={value}
          onSearchChange={setQuery}
          onChange={(v) => {
            onChange(typeof v === 'string' ? v : null);
          }}
          options={[
            ...known.map((o) => ({ value: o, label: o })),
            ...(typed === '' || known.some((o) => o.toLowerCase() === typed.toLowerCase())
              ? []
              : [
                  { value: typed, label: t('shared.add_named', 'Add “{{name}}”', { name: typed }) },
                ]),
          ]}
        />
      </FieldControl>
    </Field>
  );
}

/** A dialog that asks, then acts: its refusal stays inside it. */
export function Ask({
  open,
  onClose,
  title,
  description,
  children,
  confirm,
  onConfirm,
  pending = false,
  disabled = false,
  error = null,
  destructive = false,
  wide = false,
}: {
  readonly open: boolean;
  readonly onClose: () => void;
  readonly title: string;
  readonly description?: string;
  readonly children?: ReactNode;
  readonly confirm: string;
  readonly onConfirm: () => void;
  readonly pending?: boolean;
  readonly disabled?: boolean;
  readonly error?: string | null;
  readonly destructive?: boolean;
  readonly wide?: boolean;
}): JSX.Element {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent {...(wide ? { className: 'max-w-170' } : {})}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description === undefined ? null : <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <Refusal error={error} />
          {children}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t('shared.cancel', 'Cancel')}
          </Button>
          <Button
            variant={destructive ? 'destructive' : 'primary'}
            loading={pending}
            disabled={disabled}
            onClick={onConfirm}
          >
            {confirm}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ------------------------------------------------------- a list's row -- */

/** A search box whose words go to the address on Enter, so a search is a link. */
function Search({
  label,
  initial,
  onSearch,
}: {
  readonly label: string;
  readonly initial: string;
  readonly onSearch: (q: string) => void;
}): JSX.Element {
  const [value, setValue] = useState(initial);
  return (
    <SearchField
      label={label}
      placeholder={label}
      value={value}
      onValueChange={setValue}
      onSearch={onSearch}
    />
  );
}

/** Read when drawn, so the words are the reader's language. */
const is = () =>
  [
    { id: 'any', label: t('shared.is_any_of', 'is any of'), value: 'options' },
    { id: 'none', label: t('shared.is_none_of', 'is none of'), value: 'options' },
  ] as const;

export function fieldLabel(field: TableField): string {
  switch (field) {
    case 'department':
      return t('shared.field_department', 'Department');
    case 'location':
      return t('shared.field_location', 'Location');
    case 'entity':
      return t('shared.field_entity', 'Legal entity');
    case 'costCentre':
      return t('shared.field_cost_centre', 'Cost centre');
    case 'manager':
      return t('shared.field_manager', 'Manager');
    case 'payType':
      return t('shared.field_pay_type', 'Pay type');
    case 'currency':
      return t('shared.field_currency', 'Currency');
    case 'check':
      return t('shared.field_check', 'Check');
  }
}

const NONE = '';
const optionLabel = (field: TableField, value: string, label: string | null): string =>
  value === NONE
    ? t('shared.none', 'None')
    : field === 'check'
      ? checkLabel(value)
      : field === 'payType'
        ? payTypeLabel(value)
        : (label ?? value);

const FIELDS: readonly TableField[] = [
  'department',
  'location',
  'entity',
  'costCentre',
  'manager',
  'payType',
  'currency',
  'check',
];

/** What a list can be narrowed by: every field with something to choose between. */
function fieldsOf(options: Options): FilterField[] {
  return FIELDS.filter((f) => options[f].some((o) => o.value !== NONE)).map((f) => ({
    id: f,
    label: fieldLabel(f),
    operators: is(),
    options: options[f].map((o) => ({
      // The builder holds no empty value: "none" travels as a word of its own.
      value: o.value === NONE ? '∅' : o.value,
      label: `${optionLabel(f, o.value, o.label)} (${String(o.count)})`,
    })),
  }));
}

const toGroup = (conds: readonly Cond[], match: 'all' | 'any'): FilterGroup => ({
  match,
  conditions: conds.map((c, i) => ({
    id: `${c.field}-${String(i)}`,
    field: c.field,
    operator: c.op,
    values: c.values.map((v) => (v === NONE ? '∅' : v)),
  })),
});

const toConds = (group: FilterGroup): Cond[] =>
  group.conditions
    .filter((c) => c.values.length > 0)
    .map((c) => ({
      field: c.field as TableField,
      op: c.operator === 'none' ? 'none' : 'any',
      values: c.values.map((v) => (v === '∅' ? NONE : v)),
    }));

/** The conditions the address holds, or none when it holds nonsense. */
export function condsOf(search: Readonly<Record<string, string>> | undefined): Cond[] {
  try {
    const parsed: unknown = JSON.parse(search?.['conds'] ?? '[]');
    return Array.isArray(parsed) ? (parsed as Cond[]) : [];
  } catch {
    return [];
  }
}

/**
 * The filters in force as chips, and Add filter, which opens the builder in a
 * dialog applied on Apply: Performance's, for the fields a pay run has.
 */
function FilterChips({
  options,
  value,
  match,
  onApply,
}: {
  readonly options: Options;
  readonly value: readonly Cond[];
  readonly match: 'all' | 'any';
  readonly onApply: (conds: Cond[], match: 'all' | 'any') => void;
}): JSX.Element {
  const fields = fieldsOf(options);
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterGroup>(() => toGroup(value, match));
  return (
    <>
      <ChipRow role="group" aria-label={t('shared.filters_in_force', 'Filters in force')}>
        {match === 'any' && value.length > 1 ? (
          <span className="text-xs text-fg-muted">{t('shared.any_of', 'Any of:')}</span>
        ) : null}
        {value.map((c, i) => {
          const field = fieldLabel(c.field);
          const named = c.values
            .map((v) =>
              optionLabel(c.field, v, options[c.field].find((o) => o.value === v)?.label ?? null),
            )
            .join(', ');
          const text = c.op === 'none' ? t('shared.not', 'not {{named}}', { named }) : named;
          return (
            <Chip
              key={`${c.field}-${String(i)}`}
              field={field}
              onRemove={() => {
                onApply(
                  value.filter((_, at) => at !== i),
                  match,
                );
              }}
              removeLabel={t('shared.remove_filter', 'Remove {{field}} {{text}}', { field, text })}
            >
              {text}
            </Chip>
          );
        })}
        <Chip
          variant="dashed"
          startIcon={<icons.add aria-hidden />}
          onClick={() => {
            setDraft(toGroup(value, match));
            setOpen(true);
          }}
        >
          {t('shared.add_filter', 'Add filter')}
        </Chip>
        {value.length === 0 ? null : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onApply([], 'all');
            }}
          >
            {t('shared.clear_all', 'Clear all')}
          </Button>
        )}
      </ChipRow>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-170">
          <DialogHeader>
            <DialogTitle>{t('shared.filter_employees', 'Filter employees')}</DialogTitle>
            <DialogDescription>
              {t(
                'shared.filter_description',
                'Who they are, how they are paid and what was flagged. Nothing applies until you press Apply.',
              )}
            </DialogDescription>
          </DialogHeader>
          <DialogBody>
            <FilterBuilder
              label={t('shared.conditions', 'Conditions')}
              fields={fields}
              value={draft}
              onChange={setDraft}
              maxConditions={12}
            />
          </DialogBody>
          <DialogFooter>
            <Button
              variant="ghost"
              className="me-auto"
              onClick={() => {
                setDraft({ match: 'all', conditions: [] });
              }}
            >
              {t('shared.clear', 'Clear')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setOpen(false);
              }}
            >
              {t('shared.cancel', 'Cancel')}
            </Button>
            <Button
              variant="primary"
              onClick={() => {
                onApply(
                  toConds({
                    ...draft,
                    conditions: draft.conditions.filter((x) => isConditionComplete(fields, x)),
                  }),
                  draft.match,
                );
                setOpen(false);
              }}
            >
              {t('shared.apply', 'Apply')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export interface ColumnChoice {
  readonly id: string;
  readonly label: string;
  readonly locked?: boolean;
}

/** A table's columns as the chooser lists them: the first is always shown. */
export const choicesOf = (
  columns: readonly { readonly id: string; readonly header: unknown }[],
): ColumnChoice[] =>
  columns.map((c, i) => ({
    id: c.id,
    label: typeof c.header === 'string' ? c.header : c.id,
    ...(i === 0 ? { locked: true } : {}),
  }));

/** The columns the address hides: `cols` is the list of them. */
export const hiddenOf = (search: Readonly<Record<string, string>> | undefined): Set<string> =>
  new Set((search?.['cols'] ?? '').split(',').filter((c) => c !== ''));

/**
 * A list's one row (DESIGN.md, "One toolbar"): search, the filters in force
 * with Add filter, then how many rows and one View menu for the order, the
 * grouping and the columns. Everything it changes is in the address.
 */
export function ListToolbar({
  search,
  onFilter,
  options,
  searchLabel,
  count,
  sorts,
  groups,
  columns,
}: {
  readonly search: Readonly<Record<string, string>> | undefined;
  readonly onFilter: ScreenProps<unknown>['onFilter'];
  readonly options: Options;
  readonly searchLabel: string;
  readonly count: { readonly shown: number; readonly all: number };
  readonly sorts: readonly { readonly value: string; readonly label: string }[];
  readonly groups: readonly TableField[];
  readonly columns: readonly ColumnChoice[];
}): JSX.Element {
  const conds = condsOf(search);
  const match = search?.['match'] === 'any' ? 'any' : 'all';
  const group = search?.['group'] ?? '';
  const sort = `${search?.['sort'] ?? 'name'}:${search?.['dir'] ?? 'asc'}`;
  const hidden = hiddenOf(search);
  const ids = columns.map((c) => c.id);
  return (
    <Toolbar
      search={
        <Search
          // Remounted when the address's words change, so Back restores them.
          key={search?.['q'] ?? ''}
          label={searchLabel}
          initial={search?.['q'] ?? ''}
          onSearch={(q) => {
            onFilter?.({ q: q === '' ? null : q });
          }}
        />
      }
      filters={
        <FilterChips
          options={options}
          value={conds}
          match={match}
          onApply={(next, m) => {
            onFilter?.({
              conds: next.length === 0 ? null : JSON.stringify(next),
              match: m === 'any' ? 'any' : null,
            });
          }}
        />
      }
      actions={
        <span className="flex items-center gap-2">
          <span className="text-sm whitespace-nowrap text-fg-muted">
            {count.shown === count.all
              ? t(
                  'shared.count_employees',
                  { one: '{{count}} employee', other: '{{count}} employees' },
                  { count: count.all },
                )
              : t('shared.shown_of', '{{shown}} of {{all}}', {
                  shown: String(count.shown),
                  all: String(count.all),
                })}
          </span>
          <ViewMenu
            {...(group === ''
              ? {}
              : {
                  label: t('shared.view_by', 'View · by {{value}}', {
                    value: fieldLabel(group as TableField).toLowerCase(),
                  }),
                })}
          >
            <ViewMenuSection label={t('shared.sort_by', 'Sort by')}>
              <Select
                value={sort}
                onValueChange={(v) => {
                  const [by = 'name', dir = 'asc'] = v.split(':');
                  onFilter?.({
                    sort: by === 'name' ? null : by,
                    dir: dir === 'asc' ? null : dir,
                  });
                }}
              >
                <SelectTrigger aria-label={t('shared.sort_by', 'Sort by')} size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {sorts.map((s) => (
                    <SelectItem key={s.value} value={s.value}>
                      {s.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ViewMenuSection>
            <ViewMenuSection label={t('shared.group_by', 'Group by')}>
              <Select
                value={group === '' ? 'none' : group}
                onValueChange={(v) => {
                  onFilter?.({ group: v === 'none' ? null : v });
                }}
              >
                <SelectTrigger aria-label={t('shared.group_by', 'Group by')} size="sm">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">{t('shared.no_grouping', 'No grouping')}</SelectItem>
                  {groups.map((g) => (
                    <SelectItem key={g} value={g}>
                      {fieldLabel(g)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </ViewMenuSection>
            <ViewMenuSection label={t('shared.columns', 'Columns')}>
              <ColumnChooser
                inline
                columns={columns.map((c) => ({
                  id: c.id,
                  label: c.label,
                  ...(c.locked === true ? { locked: true } : {}),
                }))}
                value={{ order: ids, visible: ids.filter((id) => !hidden.has(id)) }}
                onChange={(next) => {
                  const off = ids.filter((id) => !next.visible.includes(id));
                  onFilter?.({ cols: off.length === 0 ? null : off.join(',') });
                }}
              />
              {hidden.size === 0 ? null : (
                <Button
                  size="xs"
                  variant="ghost"
                  onClick={() => {
                    onFilter?.({ cols: null });
                  }}
                >
                  {t('shared.reset_columns', 'Reset columns')}
                </Button>
              )}
            </ViewMenuSection>
          </ViewMenu>
        </span>
      }
    />
  );
}

/** Somebody's name with their face before it: a page's title. */
export function Faced({ who }: { readonly who: Named }): JSX.Element {
  return (
    <span className="flex min-w-0 items-center gap-3">
      <Avatar size="md" name={who.name} src={who.photo} aria-hidden />
      <span className="truncate">{who.name}</span>
    </span>
  );
}

/** "2026-12", and nothing else: an address can say anything where a month goes. */
export const isMonth = (text: string | undefined): text is string =>
  text !== undefined && /^\d{4}-(?:0[1-9]|1[0-2])$/u.test(text);

/** A group's name as its heading: the nameless group says so. */
export const groupName = (label: string | null, field: string): string =>
  field === ''
    ? ''
    : label === null || label === ''
      ? t('shared.no_group_value', 'No {{field}}', {
          field: fieldLabel(field as TableField).toLowerCase(),
        })
      : field === 'payType'
        ? payTypeLabel(label)
        : label;

/**
 * A list's rows: the first page as the shell drew it, then each page after
 * it. One page is always fetched and held beyond what is drawn, so the end
 * of the list shows it at once instead of asking and waiting; the page after
 * that is then asked for. Each place is asked for once, and a new query is a
 * new first page. Every group arrives whole in the first answer but for its
 * rows, so a heading counts and totals its group before the rows are here.
 */
export interface Paged<R> {
  readonly rows: readonly R[];
  /** The reader is at the end and the next page has not landed. */
  readonly loading: boolean;
  /** Absent once every row is here. */
  readonly loadMore: (() => void) | undefined;
  /** The heading a row sits under. */
  readonly groupOf: (row: R) => string;
  /** How many rows a group holds, loaded or not. */
  readonly held: (heading: string) => number | undefined;
  /** A group's totals as Payroll added them, from any of its rows. */
  readonly totalsOf: (leaves: readonly R[]) => readonly Totals[];
}

export function usePaged<R extends { readonly personId: string }>(
  first: readonly Grouped<R>[],
  next: string | null | undefined,
  field: string,
  onLoadMore: ScreenProps<unknown>['onLoadMore'],
): Paged<R> {
  const start = next ?? null;
  // Every page fetched, and how many of them are drawn: one more than is
  // fetched while the reader waits at the end.
  const [got, setGot] = useState<{
    pages: readonly (readonly Grouped<R>[])[];
    next: string | null;
  }>({ pages: [], next: start });
  const [shown, setShown] = useState(0);
  // Reset while rendering, not after: an effect would leave one render holding the old query's place.
  const [query, setQuery] = useState(first);
  if (query !== first) {
    setQuery(first);
    setGot({ pages: [], next: start });
    setShown(0);
  }
  const fetched = got.pages.length;
  const asked = useRef<{ first: unknown; places: Set<string> }>({ first, places: new Set() });
  const fetchAhead = (): void => {
    const after = got.next;
    // Nothing to ask, or a page is in hand already.
    if (onLoadMore === undefined || after === null || fetched > shown) return;
    if (asked.current.first !== first) asked.current = { first, places: new Set() };
    if (asked.current.places.has(after)) return;
    asked.current.places.add(after);
    void onLoadMore(after).then((answer) => {
      const page = answer as { groups: readonly Grouped<R>[]; next: string | null } | null;
      // Nothing came: the reader stops waiting, and the next trigger asks again.
      if (page === null) {
        asked.current.places.delete(after);
        setShown((n) => Math.min(n, fetched));
        return;
      }
      setGot((g) => (g.next === after ? { pages: [...g.pages, page.groups], next: page.next } : g));
    });
  };
  const ahead = useRef(fetchAhead);
  ahead.current = fetchAhead;
  useEffect(() => {
    ahead.current();
  }, [first, fetched, shown]);
  const loadMore =
    onLoadMore === undefined || (got.next === null && shown >= fetched)
      ? undefined
      : () => {
          setShown((n) => Math.min(n + 1, fetched + (got.next === null ? 0 : 1)));
        };
  const pages = useMemo(() => got.pages.slice(0, shown), [got.pages, shown]);
  // One list for as long as nothing in it changes: a new array on every render redraws every row.
  const { rows, byPerson, byName } = useMemo(() => {
    const all: R[] = [];
    const person = new Map<string, string>();
    const name = new Map<string, Grouped<R>>();
    for (const g of first) {
      const heading = groupName(g.label, field);
      name.set(heading, g);
      for (const page of [first, ...pages])
        for (const r of page.find((x) => x.key === g.key)?.rows ?? []) {
          all.push(r);
          person.set(r.personId, heading);
        }
    }
    return { rows: all, byPerson: person, byName: name };
  }, [first, pages, field]);
  return {
    rows,
    loading: shown > fetched,
    loadMore,
    groupOf: (row: R): string => byPerson.get(row.personId) ?? '',
    held: (heading: string): number | undefined => byName.get(heading)?.count,
    totalsOf: (leaves: readonly R[]): readonly Totals[] =>
      (leaves[0] === undefined ? undefined : byName.get(byPerson.get(leaves[0].personId) ?? ''))
        ?.totals ?? [],
  };
}
