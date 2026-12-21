import {
  Alert,
  Avatar,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  CardToolbar,
  ChipGroup,
  ChipGroupItem,
  Combobox,
  DataTable,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FieldControl,
  FieldDescription,
  FieldLabel,
  Input,
  NumberField,
  Progress,
  Switch,
  Timeline,
  TimelineItem,
  icons,
  type DataColumn,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { Header } from './frame';
import { t } from './i18n';
import { Loaded } from './load';
import { ExportDialog, TotalsLine, narrowed } from './people';
import { ProposalDialog, ReturnDialog, proposalActions } from './proposal';
import {
  Amount,
  AmountField,
  Ask,
  CycleBadge,
  DayField,
  Flags,
  ListToolbar,
  Pct,
  PersonPicker,
  Pick,
  Position,
  ProposalBadge,
  Refusal,
  Score,
  TextField,
  To,
  ZONES,
  basisLabel,
  choicesOf,
  day,
  hiddenOf,
  majorText,
  minorOf,
  moneyText,
  reasonLabel,
  tierLabel,
  useAct,
  usePaged,
  zoneLabel,
  type Acting,
} from './shared';
import type {
  Budget,
  BudgetUse,
  CycleAct,
  CycleBrief,
  CycleChoices,
  CycleData,
  CyclesData,
  Matrix,
  Proposal,
  RequestsData,
  ScreenProps,
  SheetRow,
  Tier,
} from './types';

/**
 * C4, the review cycles; C5, one cycle's worksheet, where a manager proposes
 * and whoever is above them approves; C6, the requests made outside a cycle.
 */

const dash = <span className="text-fg-subtle">—</span>;
const path = (id: string): string => `/compensation/cycles/${id}`;

/* -------------------------------------------------------------- set up -- */

type Held = CycleData['cycle'];

/** A cycle as it is saved: every field, since a save replaces how it is set up. */
function inputOf(c: Held, patch: Readonly<Record<string, unknown>> = {}): Record<string, unknown> {
  return {
    name: c.name,
    effectiveFrom: c.effectiveFrom,
    cutoff: c.cutoff,
    dueOn: c.dueOn,
    departments: c.departments ?? [],
    locations: c.locations ?? [],
    added: (c.added ?? []).map((x) => x.personId),
    removed: (c.removed ?? []).map((x) => x.personId),
    budget: c.budget ?? { kind: 'none' },
    ...patch,
  };
}

function CycleDialog({
  held,
  choices,
  currency,
  today,
  acting,
  onClose,
  onMade,
}: {
  readonly held: Held | null;
  readonly choices: CycleChoices;
  readonly currency: string;
  readonly today: string;
  readonly acting: Acting;
  readonly onClose: () => void;
  readonly onMade?: (id: string) => void;
}): JSX.Element {
  const was: Budget = held?.budget ?? { kind: 'none' };
  const [name, setName] = useState(held?.name ?? '');
  const [from, setFrom] = useState<string | null>(held?.effectiveFrom ?? null);
  const [cutoff, setCutoff] = useState<string | null>(held?.cutoff ?? today);
  const [dueOn, setDueOn] = useState<string | null>(held?.dueOn ?? null);
  const [departments, setDepartments] = useState<readonly string[]>(held?.departments ?? []);
  const [locations, setLocations] = useState<readonly string[]>(held?.locations ?? []);
  const [kind, setKind] = useState<string>(was.kind);
  const [percent, setPercent] = useState<number | null>(
    was.kind === 'percent' ? Number(was.percent) : 3,
  );
  // An amount a currency: pay in two currencies is never added into one budget.
  const [amounts, setAmounts] = useState<Readonly<Record<string, string>>>(
    was.kind === 'amounts'
      ? Object.fromEntries(
          was.amounts.map((a) => [a.currency, majorText(a.amountMinor, a.currency)]),
        )
      : { [currency]: '' },
  );
  const [hard, setHard] = useState(was.kind === 'none' ? false : was.hard);
  const sums = Object.entries(amounts).map(([c, text]) => ({
    currency: c,
    amountMinor: minorOf(text, c),
  }));
  const budget: Budget | null =
    kind === 'percent'
      ? percent === null
        ? null
        : { kind: 'percent', percent: String(percent), hard }
      : kind === 'amounts'
        ? sums.every((a) => a.amountMinor !== null && a.amountMinor > 0)
          ? {
              kind: 'amounts',
              amounts: sums.map((a) => ({ currency: a.currency, amountMinor: a.amountMinor ?? 0 })),
              hard,
            }
          : null
        : { kind: 'none' };
  const many = (v: string | readonly string[] | null): readonly string[] =>
    Array.isArray(v) ? (v as readonly string[]) : [];
  const open = held !== null && held.state !== 'draft';
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={
        held === null
          ? t('cycles.new_title', 'New review cycle')
          : t('cycles.edit_title', 'Set up {{name}}', { name: held.name })
      }
      description={t(
        'cycles.setup_description',
        'Who is in it, the day their new pay starts and what there is to spend. Nobody is told until you open it.',
      )}
      confirm={t('cycles.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={name.trim() === '' || from === null || cutoff === null || budget === null}
      onConfirm={() => {
        const input = {
          ...(held === null ? { added: [], removed: [] } : inputOf(held)),
          name: name.trim(),
          effectiveFrom: from,
          cutoff,
          dueOn,
          departments,
          locations,
          budget,
        };
        if (held === null)
          acting.run('AddCompensationCycle', { input }, (data) => {
            onClose();
            const id = (data as { id?: string } | null)?.id;
            if (id !== undefined) onMade?.(id);
          });
        else acting.run('SaveCompensationCycle', { id: held.id, input }, onClose);
      }}
    >
      <TextField label={t('cycles.name', 'Name')} value={name} onChange={setName} />
      <div className="grid gap-4 sm:grid-cols-2">
        {open ? null : (
          <DayField
            label={t('cycles.effective_from', 'New pay starts on')}
            value={from}
            onChange={setFrom}
            description={t('cycles.effective_from_hint', 'Fixed once the cycle is open.')}
          />
        )}
        <DayField
          label={t('cycles.due_on', 'Proposals due by')}
          value={dueOn}
          onChange={setDueOn}
        />
        <DayField
          label={t('cycles.cutoff', 'For people who started by')}
          value={cutoff}
          onChange={setCutoff}
          description={t('cycles.cutoff_hint', 'Somebody hired after it waits for the next one.')}
        />
      </div>
      <Field>
        <FieldLabel>{t('cycles.departments', 'Departments')}</FieldLabel>
        <FieldControl>
          <Combobox
            label={t('cycles.departments', 'Departments')}
            multiple
            chips
            options={choices.departments.map((d) => ({ value: d, label: d }))}
            value={departments}
            onChange={(v) => {
              setDepartments(many(v));
            }}
          />
        </FieldControl>
        <FieldDescription>
          {t('cycles.departments_hint', 'Empty: every department.')}
        </FieldDescription>
      </Field>
      <Field>
        <FieldLabel>{t('cycles.locations', 'Locations')}</FieldLabel>
        <FieldControl>
          <Combobox
            label={t('cycles.locations', 'Locations')}
            multiple
            chips
            options={choices.locations.map((l) => ({ value: l, label: l }))}
            value={locations}
            onChange={(v) => {
              setLocations(many(v));
            }}
          />
        </FieldControl>
        <FieldDescription>{t('cycles.locations_hint', 'Empty: every location.')}</FieldDescription>
      </Field>
      <Pick
        label={t('cycles.budget', 'Budget')}
        value={kind}
        onChange={setKind}
        options={[
          { value: 'none', label: t('cycles.budget_none', 'None') },
          {
            value: 'percent',
            label: t('cycles.budget_percent', 'A share of the pay of everybody in it'),
          },
          { value: 'amounts', label: t('cycles.budget_amounts', 'An amount a year') },
        ]}
      />
      {kind === 'percent' ? (
        <NumberField
          label={t('cycles.budget_share', 'Share of pay')}
          hint={t(
            'cycles.budget_share_hint',
            'Each manager has this share of their own team’s pay to spend.',
          )}
          value={percent}
          min={0}
          max={100}
          precision={2}
          suffix="%"
          invalid={percent === null}
          onChange={setPercent}
        />
      ) : null}
      {kind === 'amounts'
        ? Object.keys(amounts).map((c) => (
            <AmountField
              key={c}
              label={t('cycles.budget_amount', 'Budget a year, {{currency}}', { currency: c })}
              value={amounts[c] ?? ''}
              currency={c}
              onChange={(v) => {
                setAmounts((x) => ({ ...x, [c]: v }));
              }}
            />
          ))
        : null}
      {kind === 'none' ? null : (
        <Field orientation="horizontal">
          <span className="flex min-w-0 flex-col gap-1">
            <FieldLabel>{t('cycles.hard', 'Nothing over the budget is submitted')}</FieldLabel>
            <FieldDescription>
              {t(
                'cycles.hard_description',
                'Off, a proposal over it is flagged and still goes up for approval.',
              )}
            </FieldDescription>
          </span>
          <FieldControl>
            <Switch checked={hard} onCheckedChange={setHard} />
          </FieldControl>
        </Field>
      )}
    </Ask>
  );
}

const TIERS: readonly (Tier | 'unrated')[] = ['high', 'mid', 'low', 'unrated'];
const CELL = /^\s*(\d{1,3}(?:[.,]\d{1,2})?)\s*(?:[-–]\s*(\d{1,3}(?:[.,]\d{1,2})?))?\s*$/u;

/** "3-5" as a range; one figure is a range of itself. */
function rangeOf(text: string): { min: string; max: string } | null {
  const m = CELL.exec(text);
  if (m?.[1] === undefined) return null;
  const min = m[1].replace(',', '.');
  const max = (m[2] ?? m[1]).replace(',', '.');
  return Number(min) <= Number(max) ? { min, max } : null;
}

/** The guideline: what increase a score and a place in the band suggest. */
function MatrixDialog({
  held,
  acting,
  onClose,
}: {
  readonly held: Held;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const matrix = held.matrix;
  const [cells, setCells] = useState<Readonly<Record<string, string>>>(() =>
    Object.fromEntries(
      TIERS.flatMap((tier) =>
        ZONES.map((zone) => {
          const r = matrix?.[tier][zone];
          return [`${tier}.${zone}`, r === undefined ? '' : `${r.min}-${r.max}`];
        }),
      ),
    ),
  );
  const read = Object.fromEntries(Object.entries(cells).map(([k, v]) => [k, rangeOf(v)]));
  const ok = Object.values(read).every((r) => r !== null);
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={t('cycles.guideline_title', 'The guideline')}
      description={t(
        'cycles.guideline_description',
        'The increase, in percent, suggested for a score and a place in the band: "3-5". A proposal outside it needs a note.',
      )}
      confirm={t('cycles.save', 'Save')}
      pending={acting.pending}
      error={acting.error}
      disabled={!ok}
      onConfirm={() => {
        const next = Object.fromEntries(
          TIERS.map((tier) => {
            const row = Object.fromEntries(ZONES.map((zone) => [zone, read[`${tier}.${zone}`]]));
            // Nobody without a band is left out: they read as the middle of the row.
            return [tier, { ...row, none: row['middle'] }];
          }),
        ) as unknown as Matrix;
        acting.run(
          'SaveCompensationCycle',
          { id: held.id, input: inputOf(held, { matrix: next }) },
          onClose,
        );
      }}
    >
      <div className="grid grid-cols-[minmax(6rem,1fr)_repeat(5,minmax(0,1fr))] items-center gap-2 text-sm">
        <span />
        {ZONES.map((zone) => (
          <span key={zone} className="text-xs text-fg-muted">
            {zoneLabel(zone)}
          </span>
        ))}
        {TIERS.map((tier) => (
          <div key={tier} className="contents">
            <span className="font-medium">{tierLabel(tier)}</span>
            {ZONES.map((zone) => {
              const key = `${tier}.${zone}`;
              return (
                <Input
                  key={key}
                  size="sm"
                  inputMode="decimal"
                  aria-label={`${tierLabel(tier)}, ${zoneLabel(zone)}`}
                  aria-invalid={read[key] === null}
                  value={cells[key] ?? ''}
                  onChange={(e) => {
                    setCells((x) => ({ ...x, [key]: e.target.value }));
                  }}
                />
              );
            })}
          </div>
        ))}
      </div>
    </Ask>
  );
}

function moveWords(act: CycleAct): { label: string; title: string; description: string } {
  switch (act) {
    case 'open':
      return {
        label: t('cycles.act_open', 'Open for proposals'),
        title: t('cycles.act_open_title', 'Open this cycle?'),
        description: t(
          'cycles.act_open_description',
          'Every manager with somebody in it is asked to propose their pay.',
        ),
      };
    case 'close':
      return {
        label: t('cycles.act_close', 'Close proposals'),
        title: t('cycles.act_close_title', 'Close proposals?'),
        description: t(
          'cycles.act_close_description',
          'Managers can no longer propose or change. What is submitted is still approved.',
        ),
      };
    case 'reopen':
      return {
        label: t('cycles.act_reopen', 'Reopen proposals'),
        title: t('cycles.act_reopen_title', 'Reopen proposals?'),
        description: t('cycles.act_reopen_description', 'Managers can propose and change again.'),
      };
    case 'approve':
      return {
        label: t('cycles.act_approve', 'Approve the cycle'),
        title: t('cycles.act_approve_title', 'Approve this cycle?'),
        description: t(
          'cycles.act_approve_description',
          'Possible once nothing is waiting for an approval. Nobody’s pay changes until you apply it.',
        ),
      };
    case 'apply':
      return {
        label: t('cycles.act_apply', 'Apply the changes'),
        title: t('cycles.act_apply_title', 'Apply every approved change?'),
        description: t(
          'cycles.act_apply_description',
          'Each person’s pay changes from the cycle’s day, their award is recorded, and Payroll is told.',
        ),
      };
    case 'cancel':
      return {
        label: t('cycles.act_cancel', 'Cancel the cycle'),
        title: t('cycles.act_cancel_title', 'Cancel this cycle?'),
        description: t(
          'cycles.act_cancel_description',
          'Its proposals are kept to read and nobody’s pay changes.',
        ),
      };
  }
}

/* ------------------------------------------------------------ the list -- */

export function Cycles(props: ScreenProps<CyclesData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('cycles.the_review_cycles', 'the review cycles')}>
      {(data) => <CyclesBody data={data} props={props} />}
    </Loaded>
  );
}

function CyclesBody({
  data,
  props,
}: {
  readonly data: CyclesData;
  readonly props: ScreenProps<CyclesData>;
}): JSX.Element {
  const acting = useAct(props);
  const [adding, setAdding] = useState(false);
  const open = (id: string): void => {
    props.onNavigate?.(path(id));
  };
  const columns: DataColumn<CycleBrief>[] = [
    {
      id: 'name',
      header: t('cycles.name', 'Name'),
      cell: (c) => (
        <To href={path(c.id)} onNavigate={props.onNavigate}>
          {c.name}
        </To>
      ),
    },
    {
      id: 'state',
      header: t('cycles.state', 'State'),
      cardTrailing: true,
      cell: (c) => <CycleBadge state={c.state} />,
    },
    {
      id: 'from',
      header: t('cycles.effective_from', 'New pay starts on'),
      className: 'whitespace-nowrap',
      cell: (c) => day(c.effectiveFrom),
    },
    {
      id: 'due',
      header: t('cycles.due_on', 'Proposals due by'),
      hideOnCard: true,
      className: 'whitespace-nowrap',
      cell: (c) => (c.dueOn === null ? dash : day(c.dueOn)),
    },
    {
      id: 'waiting',
      header: t('cycles.waiting', 'Waiting for approval'),
      numeric: true,
      hideOnCard: true,
      cell: (c) =>
        (c.forMe ?? 0) > 0
          ? t('cycles.waiting_for_you', '{{count}}, {{mine}} for you', {
              count: String(c.waiting),
              mine: String(c.forMe),
            })
          : String(c.waiting),
    },
  ];
  const add = (
    <Button
      variant="primary"
      startIcon={<icons.add aria-hidden />}
      onClick={() => {
        acting.clear();
        setAdding(true);
      }}
    >
      {t('cycles.new', 'New cycle')}
    </Button>
  );
  return (
    <div className="flex flex-col gap-4">
      <Header
        fallback={{
          title: t('cycles.title', 'Review cycles'),
          description: t(
            'cycles.description',
            'Everybody’s pay reviewed together: managers propose, the people above them approve.',
          ),
        }}
        actions={data.canEdit ? add : undefined}
      />
      {adding ? null : <Refusal error={acting.error} />}
      <Card>
        <DataTable
          fill
          label={t('cycles.title', 'Review cycles')}
          rows={data.cycles}
          rowId={(c) => c.id}
          describeRow={(c) => c.name}
          columns={columns}
          onRowClick={(c) => {
            open(c.id);
          }}
          empty={
            <EmptyState
              icon={<icons.calendar aria-hidden />}
              title={t('cycles.none', 'No review cycle yet')}
              description={
                data.canEdit
                  ? t(
                      'cycles.none_description',
                      'A cycle gathers everybody’s proposed pay against one budget, with each person’s performance score beside it.',
                    )
                  : t('cycles.none_for_you', 'When one opens for your team, it appears here.')
              }
              action={data.canEdit ? add : undefined}
            />
          }
        />
      </Card>
      {adding ? (
        <CycleDialog
          held={null}
          choices={data.choices ?? { departments: [], locations: [] }}
          currency={data.currency ?? 'EUR'}
          today={data.today}
          acting={acting}
          onClose={() => {
            setAdding(false);
          }}
          onMade={open}
        />
      ) : null}
    </div>
  );
}

/* ----------------------------------------------------------- one cycle -- */

const VIEWS = ['all', 'todo', 'for_me', 'submitted', 'approved', 'flagged'] as const;

function viewLabel(view: string): string {
  switch (view) {
    case 'todo':
      return t('cycles.view_todo', 'To propose');
    case 'for_me':
      return t('cycles.view_for_me', 'Waiting for me');
    case 'submitted':
      return t('cycles.view_submitted', 'Waiting for approval');
    case 'approved':
      return t('cycles.view_approved', 'Approved');
    case 'flagged':
      return t('cycles.view_flagged', 'Flagged');
    default:
      return t('cycles.view_all', 'Everybody');
  }
}

const sorts = () => [
  { value: 'name:asc', label: t('cycles.sort_name', 'Name') },
  { value: 'department:asc', label: t('cycles.sort_department', 'Department') },
  { value: 'base:desc', label: t('cycles.sort_base_most', 'Pay, highest first') },
  { value: 'compa:asc', label: t('cycles.sort_compa_least', 'Compa-ratio, lowest first') },
  { value: 'rating:desc', label: t('cycles.sort_rating', 'Performance, highest first') },
  { value: 'changed:asc', label: t('cycles.sort_changed', 'Longest since a change') },
];

const GROUPS = ['department', 'location', 'entity', 'manager', 'grade', 'zone', 'tier'] as const;

/** What a currency's budget stands at: spent of it, and what is left. */
function BudgetLine({ use }: { readonly use: BudgetUse }): JSX.Element {
  const spent = use.spentMinor;
  if (use.budgetMinor === null)
    return (
      <p className="text-sm text-fg-muted">
        <Amount minor={spent} currency={use.currency} className="text-fg" />{' '}
        {t('cycles.proposed_a_year', 'a year proposed, with no budget set')}
      </p>
    );
  return (
    <Progress
      value={Math.min(spent, use.budgetMinor)}
      max={Math.max(use.budgetMinor, 1)}
      showValue
      label={t('cycles.budget_in', 'Budget, {{currency}}', { currency: use.currency })}
      valueLabel={
        use.over
          ? t('cycles.over_by', '{{spent}} of {{budget}}, {{over}} over', {
              spent: moneyText(spent, use.currency),
              budget: moneyText(use.budgetMinor, use.currency),
              over: moneyText(spent - use.budgetMinor, use.currency),
            })
          : t('cycles.spent_of', '{{spent}} of {{budget}}, {{left}} left', {
              spent: moneyText(spent, use.currency),
              budget: moneyText(use.budgetMinor, use.currency),
              left: moneyText(use.leftMinor ?? 0, use.currency),
            })
      }
    />
  );
}

/** A proposal's steps, oldest first: who did what, and what they wrote. */
function Trail({ proposal }: { readonly proposal: Proposal }): JSX.Element {
  const word = (act: string): string =>
    act === 'submitted'
      ? t('cycles.trail_submitted', 'Submitted')
      : act === 'approved'
        ? t('cycles.trail_approved', 'Approved')
        : act === 'returned'
          ? t('cycles.trail_returned', 'Sent back')
          : act === 'withdrawn'
            ? t('cycles.trail_withdrawn', 'Withdrawn')
            : act === 'applied'
              ? t('cycles.trail_applied', 'Applied')
              : t('cycles.trail_changed', 'Changed');
  return (
    <Timeline>
      {proposal.trail.map((s, i) => (
        <TimelineItem
          key={`${s.at}-${String(i)}`}
          title={s.name === null ? word(s.act) : `${word(s.act)} · ${s.name}`}
          timestamp={day(s.at.slice(0, 10))}
          tone={s.act === 'returned' ? 'danger' : s.act === 'approved' ? 'success' : 'neutral'}
          last={i === proposal.trail.length - 1 && proposal.state !== 'submitted'}
        >
          {s.note}
        </TimelineItem>
      ))}
      {proposal.state === 'submitted' ? (
        // Who it waits for now: the step that has not happened yet.
        <TimelineItem
          title={
            proposal.awaitingName === null
              ? t('cycles.trail_waiting_office', 'Waiting for the people who run compensation')
              : t('cycles.trail_waiting', 'Waiting for {{name}}', { name: proposal.awaitingName })
          }
          tone="warning"
          status="current"
          last
        />
      ) : null}
    </Timeline>
  );
}

function TrailDialog({
  name,
  proposal,
  onClose,
}: {
  readonly name: string;
  readonly proposal: Proposal;
  readonly onClose: () => void;
}): JSX.Element {
  return (
    <Ask
      open
      onClose={onClose}
      title={t('cycles.trail_title', 'What happened to {{name}}’s proposal', { name })}
    >
      {proposal.note === null ? null : (
        <p className="text-sm">
          {reasonLabel(proposal.reason)}: {proposal.note}
        </p>
      )}
      {proposal.trail.length === 0 && proposal.state !== 'submitted' ? (
        <p className="text-sm text-fg-muted">
          {t('cycles.trail_draft', 'A draft: nobody else has seen it yet.')}
        </p>
      ) : (
        <Trail proposal={proposal} />
      )}
    </Ask>
  );
}

export function Cycle(props: ScreenProps<CycleData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('cycles.this_cycle', 'this review cycle')}>
      {(data) => <CycleBody data={data} props={props} />}
    </Loaded>
  );
}
Cycle.crumbs = (props: ScreenProps<CycleData>) =>
  props.load.status === 'ready' ? [{ label: props.load.data.cycle.name }] : [];

type Open =
  | { readonly kind: 'setup' | 'matrix' | 'add' | 'export' }
  | { readonly kind: 'move'; readonly act: CycleAct }
  | { readonly kind: 'edit' | 'return' | 'trail'; readonly row: SheetRow };

function CycleBody({
  data,
  props,
}: {
  readonly data: CycleData;
  readonly props: ScreenProps<CycleData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<Open | null>(null);
  const [reason, setReason] = useState('');
  const [added, setAdded] = useState<string | null>(null);
  const [told, setTold] = useState<string | null>(null);
  const { cycle } = data;
  const search = props.search;
  const view = search?.['view'] ?? 'all';
  const group = search?.['group'] ?? '';
  const hidden = hiddenOf(search);
  const paged = usePaged(data.groups, data.next, group, props.onLoadMore);
  const show = (next: Open): void => {
    acting.clear();
    setReason('');
    setDialog(next);
  };
  const close = (): void => {
    setDialog(null);
  };
  const bulk = (what: 'fill' | 'submit' | 'approve'): void => {
    setTold(null);
    acting.run('BulkCompensationProposals', { id: cycle.id, input: { what } }, (answer) => {
      const { done = 0, skipped = 0 } = (answer ?? {}) as { done?: number; skipped?: number };
      setTold(
        skipped === 0
          ? t(
              'cycles.bulk_done',
              { one: '{{count}} done', other: '{{count}} done' },
              { count: done },
            )
          : t('cycles.bulk_done_skipped', '{{done}} done, {{skipped}} left as they were', {
              done: String(done),
              skipped: String(skipped),
            }),
      );
    });
  };
  const all: DataColumn<SheetRow>[] = [
    {
      id: 'name',
      header: t('cycles.person', 'Person'),
      width: '16rem',
      sticky: true,
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar size="sm" name={r.name} src={r.photo} aria-hidden />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{r.name}</span>
            <span className="truncate text-xs text-fg-muted">
              {[r.grade, r.department].filter((x) => x !== null && x !== '').join(' · ')}
            </span>
          </span>
        </span>
      ),
    },
    {
      id: 'now',
      header: t('cycles.pay_now', 'Pay now'),
      numeric: true,
      width: '11rem',
      hideOnCard: true,
      cell: (r) =>
        r.amountMinor === null || r.currency === null || r.basis === null ? (
          dash
        ) : (
          <span>
            <Amount minor={r.amountMinor} currency={r.currency} />{' '}
            <span className="text-xs text-fg-muted">{basisLabel(r.basis)}</span>
          </span>
        ),
    },
    {
      id: 'position',
      header: t('cycles.in_band', 'In their band'),
      width: '12rem',
      hideOnCard: true,
      cell: (r) => <Position compa={r.compa} zone={r.zone} />,
    },
    {
      id: 'rating',
      header: t('cycles.performance', 'Performance'),
      width: '9rem',
      hideOnCard: true,
      cell: (r) => <Score rating={r.rating} />,
    },
    {
      id: 'guideline',
      header: t('cycles.guideline', 'Guideline'),
      width: '8rem',
      hideOnCard: true,
      className: 'whitespace-nowrap tabular-nums',
      cell: (r) => (r.range === null ? dash : `${r.range.min}–${r.range.max}%`),
    },
    {
      id: 'proposed',
      header: t('cycles.proposed', 'Proposed'),
      numeric: true,
      width: '12rem',
      cardTrailing: true,
      cell: (r) =>
        r.proposal === null ? (
          dash
        ) : (
          <span className="inline-flex items-baseline gap-1.5">
            <Amount minor={r.proposal.amountMinor} currency={r.proposal.currency} />
            <span className="text-xs text-fg-muted">
              <Pct value={r.proposal.pct} />
            </span>
          </span>
        ),
    },
    {
      id: 'after',
      header: t('cycles.after', 'In band after'),
      width: '12rem',
      hideOnCard: true,
      cell: (r) => (
        <Position compa={r.proposal?.compaAfter ?? null} zone={r.proposal?.zoneAfter ?? null} />
      ),
    },
    {
      id: 'award',
      header: t('cycles.award', 'Award'),
      numeric: true,
      width: '8rem',
      hideOnCard: true,
      cell: (r) =>
        r.proposal?.awardMinor == null ? (
          dash
        ) : (
          <Amount minor={r.proposal.awardMinor} currency={r.proposal.currency} />
        ),
    },
    {
      id: 'state',
      header: t('cycles.state', 'State'),
      width: '16rem',
      cell: (r) =>
        r.proposal === null ? (
          <span className="text-fg-subtle">{t('cycles.nothing_proposed', 'Nothing proposed')}</span>
        ) : (
          <span className="flex flex-wrap gap-1">
            <ProposalBadge state={r.proposal.state} awaiting={r.proposal.awaitingName} />
            <Flags checks={r.proposal.checks} />
          </span>
        ),
    },
  ];
  const columns = all.filter((c) => c.id === 'name' || !hidden.has(c.id));
  const editable = (r: SheetRow): boolean => r.canPropose === true || r.acts.includes('edit');
  const main = data.acts.find((a) => a !== 'cancel' && a !== 'reopen');
  const mine = data.views['for_me'] ?? 0;
  const todo = data.views['todo'] ?? 0;
  const drafts = data.progress.proposed - data.progress.submitted - data.progress.approved;
  const over = data.budget.filter((b) => b.over);
  return (
    <div className="flex flex-col gap-4">
      <Header
        title={cycle.name}
        description={
          cycle.dueOn === null
            ? t('cycles.starts_on', 'New pay starts on {{date}}', {
                date: day(cycle.effectiveFrom),
              })
            : t('cycles.starts_due', 'New pay starts on {{date}} · proposals due by {{due}}', {
                date: day(cycle.effectiveFrom),
                due: day(cycle.dueOn),
              })
        }
        meta={<CycleBadge state={cycle.state} />}
        actions={
          <>
            {main === undefined ? null : (
              <Button
                variant="primary"
                onClick={() => {
                  show({ kind: 'move', act: main });
                }}
              >
                {moveWords(main).label}
              </Button>
            )}
            {main === undefined && data.phase === 'open' && drafts > 0 ? (
              <Button
                variant="primary"
                loading={acting.pending}
                onClick={() => {
                  bulk('submit');
                }}
              >
                {t('cycles.submit_all', 'Submit every draft')}
              </Button>
            ) : null}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  aria-label={t('cycles.more', 'More')}
                  startIcon={<icons.more aria-hidden />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-64">
                {data.phase === 'open' && todo > 0 ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      bulk('fill');
                    }}
                  >
                    {t('cycles.fill', 'Draft everybody at their guideline')}
                  </DropdownMenuItem>
                ) : null}
                {main !== undefined && data.phase === 'open' && drafts > 0 ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      bulk('submit');
                    }}
                  >
                    {t('cycles.submit_all', 'Submit every draft')}
                  </DropdownMenuItem>
                ) : null}
                {mine > 0 ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      bulk('approve');
                    }}
                  >
                    {t('cycles.approve_all', 'Approve everything waiting for me')}
                  </DropdownMenuItem>
                ) : null}
                {data.canEdit && data.phase !== 'closed' ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={() => {
                        show({ kind: 'setup' });
                      }}
                    >
                      {t('cycles.setup', 'Set up')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        show({ kind: 'matrix' });
                      }}
                    >
                      {t('cycles.change_guideline', 'Change the guideline')}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => {
                        setAdded(null);
                        show({ kind: 'add' });
                      }}
                    >
                      {t('cycles.add_person', 'Add somebody')}
                    </DropdownMenuItem>
                  </>
                ) : null}
                <DropdownMenuItem
                  onSelect={() => {
                    show({ kind: 'export' });
                  }}
                >
                  {t('cycles.export', 'Export')}
                </DropdownMenuItem>
                {data.acts
                  .filter((a) => a !== main)
                  .map((a) => (
                    <DropdownMenuItem
                      key={a}
                      {...(a === 'cancel' ? { destructive: true } : {})}
                      onSelect={() => {
                        show({ kind: 'move', act: a });
                      }}
                    >
                      {moveWords(a).label}
                    </DropdownMenuItem>
                  ))}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      {told === null ? null : <Alert tone="success" title={told} />}
      {over.length === 0 ? null : (
        <Alert
          tone={data.hard ? 'danger' : 'warning'}
          title={t('cycles.over_budget', 'What is proposed is over the budget')}
        >
          {data.hard
            ? t('cycles.over_budget_hard', 'Nothing more is submitted until it is back under.')
            : t('cycles.over_budget_soft', 'It can still be submitted and approved.')}
        </Alert>
      )}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('cycles.progress', 'Progress')}</CardTitle>
            <CardDescription>
              {t(
                'cycles.progress_description',
                { one: '{{count}} person in this cycle', other: '{{count}} people in this cycle' },
                { count: data.progress.people },
              )}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Progress
              max={Math.max(data.progress.people, 1)}
              showValue
              label={t('cycles.progress', 'Progress')}
              segments={[
                {
                  value: data.progress.approved,
                  label: t('cycles.n_approved', '{{count}} approved', {
                    count: String(data.progress.approved),
                  }),
                  tone: 'chart-1',
                },
                {
                  value: data.progress.submitted,
                  label: t('cycles.n_waiting', '{{count}} waiting', {
                    count: String(data.progress.submitted),
                  }),
                  tone: 'chart-3',
                },
                {
                  value: Math.max(drafts, 0),
                  label: t('cycles.n_drafts', '{{count}} in draft', {
                    count: String(Math.max(drafts, 0)),
                  }),
                  tone: 'chart-2',
                },
              ]}
            />
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle level={2}>{t('cycles.budget', 'Budget')}</CardTitle>
            <CardDescription>
              {data.canEdit
                ? t('cycles.budget_whole', 'A year of increases, across the cycle.')
                : t('cycles.budget_yours', 'A year of increases, for the people you propose for.')}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {data.budget.length === 0 ? (
              <p className="text-sm text-fg-muted">
                {t('cycles.nothing_yet', 'Nothing proposed yet.')}
              </p>
            ) : (
              data.budget.map((use) => <BudgetLine key={use.currency} use={use} />)
            )}
          </CardContent>
        </Card>
      </div>
      <ChipGroup
        type="single"
        scroll
        aria-label={t('cycles.views', 'Views')}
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
            searchLabel={t('cycles.search', 'Search people')}
            count={data.count}
            sorts={sorts()}
            groups={GROUPS}
            columns={choicesOf(all)}
          />
        </CardToolbar>
        <DataTable
          arrive
          fill
          label={cycle.name}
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
            if (editable(r)) show({ kind: 'edit', row: r });
            else if (r.proposal !== null) show({ kind: 'trail', row: r });
          }}
          rowActions={(r) => [
            ...(r.canPropose === true
              ? [
                  {
                    id: 'propose',
                    label: t('cycles.propose', 'Propose'),
                    onSelect: () => {
                      show({ kind: 'edit', row: r });
                    },
                  },
                ]
              : []),
            ...proposalActions(r, acting, (kind, row) => {
              show({ kind, row });
            }),
            ...(r.proposal === null
              ? []
              : [
                  {
                    id: 'trail',
                    label: t('cycles.see_history', 'See what happened'),
                    onSelect: () => {
                      show({ kind: 'trail', row: r });
                    },
                  },
                ]),
            ...(data.canEdit && data.phase !== 'closed'
              ? [
                  {
                    id: 'remove',
                    label: t('cycles.take_out', 'Take out of this cycle'),
                    destructive: true,
                    onSelect: () => {
                      acting.run('SaveCompensationCycle', {
                        id: cycle.id,
                        input: inputOf(cycle, {
                          added: (cycle.added ?? [])
                            .map((x) => x.personId)
                            .filter((x) => x !== r.personId),
                          removed: [
                            ...new Set([
                              ...(cycle.removed ?? []).map((x) => x.personId),
                              r.personId,
                            ]),
                          ],
                        }),
                      });
                    },
                  },
                ]
              : []),
          ]}
          endLabel={t(
            'cycles.thats_everyone',
            {
              one: 'That’s everyone · {{count}} person',
              other: 'That’s everyone · {{count}} people',
            },
            { count: data.count.shown },
          )}
          empty={
            data.progress.people === 0 ? (
              <EmptyState
                icon={<icons.people aria-hidden />}
                title={t('cycles.nobody_in', 'Nobody is in this cycle')}
                description={t(
                  'cycles.nobody_in_description',
                  'It takes people with base pay who started by its day. Check how it is set up.',
                )}
              />
            ) : (
              <EmptyState
                title={t('cycles.nobody_matches', 'Nobody matches')}
                description={t(
                  'cycles.nobody_matches_description',
                  'Change the view, the search or the filters.',
                )}
                action={
                  <Button
                    onClick={() => {
                      props.onFilter?.({ view: null, q: null, conds: null, match: null });
                    }}
                  >
                    {t('cycles.show_everybody', 'Show everybody')}
                  </Button>
                }
              />
            )
          }
        />
      </Card>
      {dialog?.kind === 'setup' ? (
        <CycleDialog
          held={cycle}
          choices={data.choices ?? { departments: [], locations: [] }}
          currency={data.currency ?? 'EUR'}
          today={data.today}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'matrix' ? (
        <MatrixDialog held={cycle} acting={acting} onClose={close} />
      ) : null}
      {dialog?.kind === 'add' ? (
        <Ask
          open
          onClose={close}
          title={t('cycles.add_person_title', 'Add somebody to this cycle')}
          description={t(
            'cycles.add_person_description',
            'Somebody its dates or departments leave out, who is reviewed all the same.',
          )}
          confirm={t('cycles.add', 'Add')}
          pending={acting.pending}
          error={acting.error}
          disabled={added === null}
          onConfirm={() => {
            acting.run(
              'SaveCompensationCycle',
              {
                id: cycle.id,
                input: inputOf(cycle, {
                  added: [...new Set([...(cycle.added ?? []).map((x) => x.personId), added])],
                  removed: (cycle.removed ?? []).map((x) => x.personId).filter((x) => x !== added),
                }),
              },
              close,
            );
          }}
        >
          <PersonPicker
            label={t('cycles.person', 'Person')}
            value={added}
            acting={acting}
            onChange={(id) => {
              setAdded(id);
            }}
          />
        </Ask>
      ) : null}
      {dialog?.kind === 'export' ? (
        <ExportDialog
          title={t('cycles.export_title', 'Export this cycle')}
          description={t(
            'cycles.export_description',
            'Everybody this list shows, with what is proposed for them.',
          )}
          operation="ExportCompensationCycle"
          variables={{ id: cycle.id, input: narrowed(search) }}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'move' ? (
        <Ask
          open
          {...(dialog.act === 'cancel' ? { destructive: true } : {})}
          onClose={close}
          title={moveWords(dialog.act).title}
          description={moveWords(dialog.act).description}
          confirm={moveWords(dialog.act).label}
          pending={acting.pending}
          error={acting.error}
          onConfirm={() => {
            acting.run(
              'MoveCompensationCycle',
              {
                id: cycle.id,
                input: { act: dialog.act, reason: reason.trim() === '' ? null : reason.trim() },
              },
              close,
            );
          }}
        >
          {dialog.act === 'cancel' || dialog.act === 'reopen' ? (
            <TextField label={t('cycles.reason', 'Why')} value={reason} onChange={setReason} />
          ) : null}
        </Ask>
      ) : null}
      {dialog?.kind === 'edit' ? (
        <ProposalDialog
          row={dialog.row}
          cycleId={cycle.id}
          awards={data.awards}
          grades={data.grades}
          today={data.today}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'return' && dialog.row.proposal !== null ? (
        <ReturnDialog
          id={dialog.row.proposal.id}
          name={dialog.row.name}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'trail' && dialog.row.proposal !== null ? (
        <TrailDialog name={dialog.row.name} proposal={dialog.row.proposal} onClose={close} />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------ requests -- */

export function Requests(props: ScreenProps<RequestsData>): JSX.Element {
  return (
    <Loaded load={props.load} what={t('cycles.the_requests', 'the pay change requests')}>
      {(data) => <RequestsBody data={data} props={props} />}
    </Loaded>
  );
}

type Asked =
  { readonly kind: 'who' } | { readonly kind: 'edit' | 'return' | 'trail'; readonly row: SheetRow };

function RequestsBody({
  data,
  props,
}: {
  readonly data: RequestsData;
  readonly props: ScreenProps<RequestsData>;
}): JSX.Element {
  const acting = useAct(props);
  const [dialog, setDialog] = useState<Asked | null>(null);
  const [who, setWho] = useState(data.reports[0]?.personId ?? '');
  const view = props.search?.['view'] === 'done' ? 'done' : 'open';
  const show = (next: Asked): void => {
    acting.clear();
    setDialog(next);
  };
  const close = (): void => {
    setDialog(null);
  };
  const columns: DataColumn<SheetRow>[] = [
    {
      id: 'name',
      header: t('cycles.person', 'Person'),
      cell: (r) => (
        <span className="flex min-w-0 items-center gap-2.5">
          <Avatar size="sm" name={r.name} src={r.photo} aria-hidden />
          <span className="flex min-w-0 flex-col">
            <span className="truncate font-medium">{r.name}</span>
            <span className="truncate text-xs text-fg-muted">
              {[r.grade, r.department].filter((x) => x !== null && x !== '').join(' · ')}
            </span>
          </span>
        </span>
      ),
    },
    {
      id: 'now',
      header: t('cycles.pay_now', 'Pay now'),
      numeric: true,
      hideOnCard: true,
      cell: (r) =>
        r.amountMinor === null || r.currency === null ? (
          dash
        ) : (
          <Amount minor={r.amountMinor} currency={r.currency} />
        ),
    },
    {
      id: 'proposed',
      header: t('cycles.asked_for', 'Asked for'),
      numeric: true,
      cardTrailing: true,
      cell: (r) =>
        r.proposal === null ? (
          dash
        ) : (
          <span className="inline-flex items-baseline gap-1.5">
            <Amount minor={r.proposal.amountMinor} currency={r.proposal.currency} />
            <span className="text-xs text-fg-muted">
              <Pct value={r.proposal.pct} />
            </span>
          </span>
        ),
    },
    {
      id: 'from',
      header: t('cycles.from', 'From'),
      hideOnCard: true,
      className: 'whitespace-nowrap',
      cell: (r) => day(r.proposal?.effectiveFrom ?? null),
    },
    {
      id: 'reason',
      header: t('cycles.reason_column', 'Reason'),
      hideOnCard: true,
      cell: (r) => (r.proposal === null ? '' : reasonLabel(r.proposal.reason)),
    },
    {
      id: 'by',
      header: t('cycles.asked_by', 'Asked by'),
      hideOnCard: true,
      cell: (r) => r.proposal?.proposerName ?? dash,
    },
    {
      id: 'state',
      header: t('cycles.state', 'State'),
      cell: (r) =>
        r.proposal === null ? null : (
          <span className="flex flex-wrap gap-1">
            <ProposalBadge state={r.proposal.state} awaiting={r.proposal.awaitingName} />
            <Flags checks={r.proposal.checks} />
          </span>
        ),
    },
  ];
  const ask =
    data.canRequest && data.reports.length > 0 ? (
      <Button
        variant="primary"
        startIcon={<icons.add aria-hidden />}
        onClick={() => {
          show({ kind: 'who' });
        }}
      >
        {t('cycles.ask', 'Ask for a pay change')}
      </Button>
    ) : undefined;
  const picked = data.reports.find((r) => r.personId === who);
  return (
    <div className="flex flex-col gap-4">
      <Header
        fallback={{
          title: t('cycles.requests_title', 'Requests'),
          description: t(
            'cycles.requests_description',
            'A change to one person’s pay outside a review: a promotion, a counter-offer, a correction.',
          ),
        }}
        actions={ask}
      />
      {dialog === null ? <Refusal error={acting.error} /> : null}
      <ChipGroup
        type="single"
        aria-label={t('cycles.views', 'Views')}
        value={view}
        onValueChange={(v) => {
          props.onFilter?.({ view: v === 'done' ? 'done' : null });
        }}
        className="min-w-0 gap-1.5"
      >
        <ChipGroupItem value="open" variant="view" count={data.views.open}>
          {t('cycles.requests_open', 'Open')}
        </ChipGroupItem>
        <ChipGroupItem value="done" variant="view" count={data.views.done}>
          {t('cycles.requests_done', 'Decided')}
        </ChipGroupItem>
      </ChipGroup>
      <Card>
        <DataTable
          fill
          label={t('cycles.requests_title', 'Requests')}
          rows={data.rows}
          rowId={(r) => r.proposal?.id ?? r.personId}
          describeRow={(r) => r.name}
          columns={columns}
          onRowClick={(r) => {
            show({ kind: r.acts.includes('edit') ? 'edit' : 'trail', row: r });
          }}
          rowActions={(r) => [
            ...proposalActions(r, acting, (kind, row) => {
              show({ kind, row });
            }),
            {
              id: 'trail',
              label: t('cycles.see_history', 'See what happened'),
              onSelect: () => {
                show({ kind: 'trail', row: r });
              },
            },
          ]}
          empty={
            <EmptyState
              icon={<icons.inbox aria-hidden />}
              title={
                view === 'open'
                  ? t('cycles.no_requests', 'No open requests')
                  : t('cycles.no_requests_done', 'Nothing decided yet')
              }
              description={t(
                'cycles.no_requests_description',
                'A manager asks; it goes up their management chain, then to the people who run compensation.',
              )}
              action={view === 'open' ? ask : undefined}
            />
          }
        />
      </Card>
      {dialog?.kind === 'who' ? (
        <Ask
          open
          onClose={close}
          title={t('cycles.ask_who', 'Whose pay?')}
          confirm={t('cycles.continue', 'Continue')}
          disabled={picked === undefined}
          onConfirm={() => {
            if (picked !== undefined) show({ kind: 'edit', row: picked });
          }}
        >
          <Pick
            label={t('cycles.person', 'Person')}
            value={who}
            onChange={setWho}
            options={data.reports.map((r) => ({ value: r.personId, label: r.name }))}
          />
        </Ask>
      ) : null}
      {dialog?.kind === 'edit' ? (
        <ProposalDialog
          row={dialog.row}
          cycleId={null}
          awards={data.awards}
          grades={data.grades}
          today={data.today}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'return' && dialog.row.proposal !== null ? (
        <ReturnDialog
          id={dialog.row.proposal.id}
          name={dialog.row.name}
          acting={acting}
          onClose={close}
        />
      ) : null}
      {dialog?.kind === 'trail' && dialog.row.proposal !== null ? (
        <TrailDialog name={dialog.row.name} proposal={dialog.row.proposal} onClose={close} />
      ) : null}
    </div>
  );
}
