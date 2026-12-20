import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardContent,
  Chip,
  ChipRow,
  DatePicker,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FieldDescription,
  FieldLabel,
  formatList,
  icons,
  Input,
  List,
  ListItem,
  NumberField,
  PageHeader,
  RadioCard,
  RadioGroup,
  Reveal,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  Textarea,
  useArrival,
  Widget,
  WidgetGrid,
  WIDGET_LIMIT,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { FilterChips, filterFields, type Cond, type Fields, type Places } from './filters';
import { Loaded } from './load';
import {
  Choose,
  CycleBadge,
  Modal,
  PersonPicker,
  Refusal,
  StepDialog,
  SwitchRow,
  To,
  day,
  kindLabel,
  useAct,
  type Act,
  type Found,
} from './shared';
import { Suggestions } from './suggestions';
import type { ScreenProps } from './types';
import { t as tr } from './i18n';

/**
 * Automations (PRD §16; design PF16 v2): rules that make cycles on their own.
 * A rule says when (a calendar, or a time after something happens to a
 * person), who (a filter, people added by name, and what happens to somebody
 * who starts matching later), what (the reviews, or a whole cycle repeated)
 * and when it stops. Each cycle is created ahead of its start as a scheduled
 * cycle HR can still change.
 */

type Trigger =
  | {
      readonly kind: 'calendar';
      readonly every: 'month' | 'quarter' | 'half' | 'year';
      readonly startMonth: number;
      readonly leadDays: number;
      /** The first start: every one after falls on its day of the month. */
      readonly anchor?: string | undefined;
    }
  | {
      readonly kind: 'event';
      readonly event: 'hired' | 'probation_end' | 'anniversary' | 'attached';
      readonly offsetDays: number;
      readonly repeatDays: number;
      /** 0 repeats for as long as the person is here. */
      readonly times: number;
      readonly group: 'week' | 'person';
      readonly leadDays: number;
    };

type Membership = 'follow' | 'ask' | 'fixed';

type Ends =
  | { readonly kind: 'never' }
  | { readonly kind: 'after'; readonly runs: number }
  | { readonly kind: 'on'; readonly date: string };

/** Who a rule covers, as it is sent: people by id. */
interface AudienceBody {
  readonly filter: readonly Cond[];
  readonly match: 'all' | 'any';
  readonly attached: readonly string[];
  readonly excluded: readonly string[];
  readonly membership: Membership;
}

interface AutomationBody {
  readonly name: string;
  readonly trigger: Trigger;
  readonly activities: readonly string[];
  readonly templates: Readonly<Record<string, string>>;
  readonly dueDays: Readonly<Record<string, number>>;
  readonly skip: readonly string[];
  readonly paused: boolean;
  readonly audience: AudienceBody;
  readonly ends: Ends;
}

type Templates = readonly {
  readonly id: string;
  readonly name: string;
  readonly purpose: readonly string[];
}[];

export interface AutomationsData {
  readonly rows: readonly {
    readonly id: string;
    readonly name: string;
    readonly trigger: Trigger;
    readonly paused: boolean;
    readonly activities: readonly string[];
    readonly next: readonly {
      readonly key: string;
      readonly start: string;
      readonly createOn: string;
      readonly people: readonly string[] | null;
    }[];
    readonly created: number;
    readonly membership?: Membership;
    /** How many people it covers today, and how many started matching and wait for a yes. */
    readonly covered?: number;
    readonly waiting?: number;
    readonly ends?: Ends;
    /** It repeats a whole cycle: its forms, deadlines and settings. */
    readonly whole?: boolean;
  }[];
  readonly overlaps: readonly {
    readonly automationId: string;
    readonly automation: string;
    readonly cycle: string;
    readonly people: number;
    readonly from: string;
  }[];
  readonly templates: Templates;
  readonly fields?: Fields;
  readonly places?: Places;
}

const KINDS = ['self', 'manager', 'peer', 'upward', 'goals'] as const;
const SKIP = () =>
  [
    ['on_leave', tr('automations.on_long_leave', 'On long leave')],
    ['in_review', tr('automations.already_in_a_cycle', 'Already in a cycle')],
    ['probation', tr('automations.on_probation', 'On probation')],
  ] as const;

const NO_FIELDS: Fields = { departments: [], statuses: [] };

const people = (count: number): string =>
  tr('automations.count_people', { one: '{{count}} person', other: '{{count}} people' }, { count });

/* -------------------------------------------------------------- in words -- */

const EVERY = (every: string): string =>
  every === 'month'
    ? tr('automations.every_month', 'Every month')
    : every === 'quarter'
      ? tr('automations.every_quarter', 'Every quarter')
      : every === 'half'
        ? tr('automations.every_half_year', 'Every half year')
        : tr('automations.every_year', 'Every year');

/** When a rule runs, as a sentence's start: "Every quarter, from 1 Jan 2027". */
function whenWords(t: Trigger): string {
  if (t.kind === 'calendar')
    return t.anchor === undefined
      ? EVERY(t.every)
      : tr('automations.every_from', '{{every}}, from {{date}}', {
          every: EVERY(t.every),
          date: day(t.anchor),
        });
  const count = t.offsetDays;
  const first =
    t.event === 'hired'
      ? tr(
          'automations.days_after_someone_starts',
          {
            one: '{{count}} day after someone starts',
            other: '{{count}} days after someone starts',
          },
          { count },
        )
      : t.event === 'probation_end'
        ? tr(
            'automations.days_after_probation_ends',
            {
              one: '{{count}} day after probation ends',
              other: '{{count}} days after probation ends',
            },
            { count },
          )
        : t.event === 'anniversary'
          ? tr(
              'automations.days_after_their_anniversary',
              {
                one: '{{count}} day after their anniversary',
                other: '{{count}} days after their anniversary',
              },
              { count },
            )
          : tr(
              'automations.days_after_they_are_added',
              {
                one: '{{count}} day after somebody is added',
                other: '{{count}} days after somebody is added',
              },
              { count },
            );
  return [
    first,
    ...(t.times === 0
      ? [
          tr(
            'automations.then_every_days_for_good',
            {
              one: 'then every {{count}} day while they are here',
              other: 'then every {{count}} days while they are here',
            },
            { count: t.repeatDays },
          ),
        ]
      : t.times > 1
        ? [
            tr(
              'automations.then_every_days_times_in_all',
              {
                one: 'then every {{count}} day, {{times}} times in all',
                other: 'then every {{count}} days, {{times}} times in all',
              },
              { count: t.repeatDays, times: t.times },
            ),
          ]
        : []),
    ...(t.group === 'week' ? [tr('automations.one_cycle_per_week', 'one cycle per week')] : []),
  ].join(', ');
}

const membershipWords = (m: Membership): string =>
  m === 'follow'
    ? tr('automations.membership_follow', 'New matches join on their own')
    : m === 'ask'
      ? tr('automations.membership_ask', 'New matches wait for your yes')
      : tr('automations.membership_fixed', 'Nobody new joins');

const endsWords = (e: Ends): string | null =>
  e.kind === 'after'
    ? tr(
        'automations.stops_after',
        { one: 'Stops after {{count}} cycle', other: 'Stops after {{count}} cycles' },
        { count: e.runs },
      )
    : e.kind === 'on'
      ? tr('automations.stops_on', 'Stops on {{date}}', { date: day(e.date) })
      : null;

/** What a rule makes, in words: "self and manager reviews". */
const whatWords = (a: Pick<AutomationBody, 'activities'>): string =>
  formatList(
    a.activities.map((k) => kindLabel(k).toLowerCase()),
    'unit',
  );

const sentence = (a: AutomationBody, whole: boolean): string =>
  [
    tr('automations.text', '{{when}}: {{join}}.', {
      when: whenWords(a.trigger),
      join: whole ? tr('automations.the_whole_cycle', 'the whole cycle again') : whatWords(a),
    }),
    `${membershipWords(a.audience.membership)}.`,
    ...(a.skip.length === 0
      ? []
      : [
          tr('automations.leaves_out', 'Leaves out people {{skip}}.', {
            skip: formatList(
              a.skip.map(
                (s) =>
                  SKIP()
                    .find(([v]) => v === s)?.[1]
                    .toLowerCase() ?? s,
              ),
              'unit',
            ),
          }),
        ]),
    ...(endsWords(a.ends) === null ? [] : [`${endsWords(a.ends) ?? ''}.`]),
  ].join(' ');

/* ------------------------------------------------------------------ list -- */

export function Automations(props: ScreenProps<AutomationsData>): JSX.Element {
  const act = useAct(props);
  const [creating, setCreating] = useState(props.search?.['new'] === '1');
  const arrive = useArrival();
  return (
    <Loaded load={props.load} what="automations">
      {(data) => {
        const on = data.rows.filter((a) => !a.paused).length;
        const waiting = data.rows.reduce((n, a) => n + (a.waiting ?? 0), 0);
        return (
          <div className="flex flex-col gap-4">
            <PageHeader
              title={tr('automations.automations', 'Automations')}
              description={tr(
                'automations.rules_that_make_cycles',
                'Rules that make cycles on their own: on a calendar, or a set time after something happens to a person. Each cycle is created ahead of its start, and you can still change it.',
              )}
              figures={[
                { label: tr('automations.figure_on', 'on'), value: on.toLocaleString() },
                {
                  label: tr('automations.figure_paused', 'paused'),
                  value: (data.rows.length - on).toLocaleString(),
                },
                {
                  label: tr('automations.figure_waiting', 'waiting for a yes'),
                  value: waiting.toLocaleString(),
                },
              ]}
              actions={
                <Button
                  variant="primary"
                  startIcon={<icons.add aria-hidden />}
                  onClick={() => {
                    setCreating(true);
                  }}
                >
                  {tr('automations.new_automation', 'New automation')}
                </Button>
              }
            />
            <Refusal error={act.error} />
            {data.overlaps.length === 0 ? null : (
              <Alert
                tone="warning"
                title={tr(
                  'automations.some_people_would_be_in_two',
                  'Some people would be in two cycles at once',
                )}
              >
                {data.overlaps
                  .map((o) =>
                    tr(
                      'automations.from_overlaps_for',
                      '{{automation}} from {{from}} overlaps {{cycle}} for {{people}}',
                      {
                        automation: o.automation,
                        from: day(o.from),
                        cycle: o.cycle,
                        people: people(o.people),
                      },
                    ),
                  )
                  .join(' · ')}
              </Alert>
            )}
            <Card>
              <CardContent className="overflow-x-auto">
                {data.rows.length === 0 ? (
                  <EmptyState
                    icon={<icons.system aria-hidden />}
                    title={tr('automations.no_automations', 'No automations')}
                    description={tr(
                      'automations.probation_reviews_quarterly_check_ins_and',
                      'Probation reviews, quarterly check-ins and half-yearly cycles can run on their own.',
                    )}
                  />
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tr('automations.automation', 'Automation')}</TableHead>
                        <TableHead>{tr('automations.when', 'When')}</TableHead>
                        <TableHead>{tr('automations.who', 'Who')}</TableHead>
                        <TableHead>{tr('automations.next', 'Next')}</TableHead>
                        <TableHead>{tr('automations.state', 'State')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rows.map((a, i) => (
                        <TableRow key={a.id} {...arrive(i)}>
                          <TableCell>
                            <To
                              href={`/performance/automations/${a.id}`}
                              onNavigate={props.onNavigate}
                            >
                              {a.name}
                            </To>
                            <span className="block text-xs text-fg-muted">
                              {a.whole === true
                                ? tr('automations.repeats_a_whole_cycle', 'Repeats a whole cycle')
                                : a.activities.map(kindLabel).join(', ')}
                            </span>
                          </TableCell>
                          <TableCell className="text-sm">
                            {whenWords(a.trigger)}
                            {endsWords(a.ends ?? { kind: 'never' }) === null ? null : (
                              <span className="block text-xs text-fg-muted">
                                {endsWords(a.ends ?? { kind: 'never' })}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm">
                            <span className="flex flex-wrap items-center gap-2">
                              {people(a.covered ?? 0)}
                              {(a.waiting ?? 0) > 0 ? (
                                <Badge size="sm" tone="warning">
                                  {tr('automations.count_waiting', '{{count}} waiting', {
                                    count: a.waiting ?? 0,
                                  })}
                                </Badge>
                              ) : null}
                            </span>
                            <span className="block text-xs text-fg-muted">
                              {membershipWords(a.membership ?? 'follow')}
                            </span>
                          </TableCell>
                          <TableCell className="text-sm">
                            {a.next[0] === undefined
                              ? '—'
                              : `${day(a.next[0].start)}${a.next[0].people === null ? '' : ` · ${people(a.next[0].people.length)}`}`}
                            <span className="block text-xs text-fg-muted">
                              {tr(
                                'automations.count_cycles_made',
                                { one: '{{count}} cycle made', other: '{{count}} cycles made' },
                                { count: a.created },
                              )}
                            </span>
                          </TableCell>
                          <TableCell>
                            <Badge size="sm" tone={a.paused ? 'neutral' : 'success'}>
                              {a.paused
                                ? tr('automations.paused', 'Paused')
                                : tr('automations.on', 'On')}
                            </Badge>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
            {creating ? (
              <AutomationDialog
                act={act}
                templates={data.templates}
                fields={data.fields ?? NO_FIELDS}
                places={data.places}
                onClose={() => {
                  setCreating(false);
                  props.onFilter?.({ new: null });
                }}
              />
            ) : (
              <Suggestions
                onNavigate={props.onNavigate}
                items={data.rows
                  .filter((a) => (a.waiting ?? 0) > 0)
                  .map((a) => ({
                    id: `waiting:${a.id}:${String(a.waiting)}`,
                    title: tr(
                      'automations.offer_waiting',
                      {
                        one: '{{count}} person now matches {{name}}',
                        other: '{{count}} people now match {{name}}',
                      },
                      { count: a.waiting ?? 0, name: a.name },
                    ),
                    detail: tr(
                      'automations.offer_waiting_detail',
                      'They join its next cycle only when you add them.',
                    ),
                    action: tr('automations.review', 'Review'),
                    href: `/performance/automations/${a.id}`,
                  }))}
              />
            )}
          </div>
        );
      }}
    </Loaded>
  );
}

/* ---------------------------------------------------------------- editor -- */

const today = (): string => new Date().toISOString().slice(0, 10);

const EVENT: Extract<Trigger, { kind: 'event' }> = {
  kind: 'event',
  event: 'hired',
  offsetDays: 90,
  repeatDays: 90,
  times: 1,
  group: 'week',
  leadDays: 7,
};

const CALENDAR: Extract<Trigger, { kind: 'calendar' }> = {
  kind: 'calendar',
  every: 'half',
  startMonth: 1,
  leadDays: 14,
};

/** When, on a calendar: how often, the first start, and how far ahead the cycle is made. */
function CalendarFields({
  t,
  set,
}: {
  readonly t: Extract<Trigger, { kind: 'calendar' }>;
  readonly set: (t: Trigger) => void;
}): JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <Choose
        label={tr('automations.every', 'Every')}
        value={t.every}
        options={[
          ['month', tr('automations.month', 'Month')],
          ['quarter', tr('automations.quarter', 'Quarter')],
          ['half', tr('automations.half_year', 'Half year')],
          ['year', tr('automations.year', 'Year')],
        ]}
        onChange={(v) => {
          set({ ...t, every: v as typeof t.every });
        }}
      />
      <Field>
        <DatePicker
          label={tr('automations.first_start', 'First start')}
          value={t.anchor ?? null}
          onChange={(date) => {
            if (date === null) {
              set({
                kind: 'calendar',
                every: t.every,
                startMonth: t.startMonth,
                leadDays: t.leadDays,
              });
              return;
            }
            set({ ...t, anchor: date, startMonth: Number(date.slice(5, 7)) });
          }}
        />
        <FieldDescription>
          {tr(
            'automations.every_cycle_after_starts_on_the_same_day',
            'Every cycle after it starts on the same day of the month.',
          )}
        </FieldDescription>
      </Field>
      <NumberField
        label={tr('automations.create_it_ahead_by', 'Create it ahead by')}
        suffix={tr('automations.days', 'days')}
        value={t.leadDays}
        min={0}
        max={90}
        onChange={(v) => {
          set({ ...t, leadDays: v ?? 0 });
        }}
      />
    </div>
  );
}

/** How often a rule comes back to a person: once, a set number of times, or for good. */
const repeats = (t: Extract<Trigger, { kind: 'event' }>): 'once' | 'times' | 'always' =>
  t.times === 0 ? 'always' : t.times === 1 ? 'once' : 'times';

function EventFields({
  t,
  set,
}: {
  readonly t: Extract<Trigger, { kind: 'event' }>;
  readonly set: (t: Trigger) => void;
}): JSX.Element {
  const how = repeats(t);
  return (
    <div className="flex flex-col gap-4">
      <Choose
        label={tr('automations.after', 'After')}
        value={t.event}
        options={[
          ['hired', tr('automations.someone_starts', 'Someone starts')],
          ['probation_end', tr('automations.probation_ends', 'Probation ends')],
          ['anniversary', tr('automations.their_anniversary', 'Their anniversary')],
          ['attached', tr('automations.they_are_added', 'They are added to this rule')],
        ]}
        onChange={(v) => {
          set({ ...t, event: v as typeof t.event });
        }}
      />
      <NumberField
        label={tr('automations.days_after_2', 'Days after')}
        value={t.offsetDays}
        min={0}
        max={730}
        onChange={(v) => {
          set({ ...t, offsetDays: v ?? 0 });
        }}
      />
      <Choose
        label={tr('automations.repeats', 'Repeats')}
        value={how}
        options={[
          ['once', tr('automations.repeats_once', 'Once')],
          ['times', tr('automations.repeats_times', 'A set number of times')],
          ['always', tr('automations.repeats_always', 'For as long as they are here')],
        ]}
        onChange={(v) => {
          set({
            ...t,
            times: v === 'always' ? 0 : v === 'once' ? 1 : Math.max(2, t.times),
            repeatDays: t.repeatDays === 0 ? 90 : t.repeatDays,
          });
        }}
      />
      {how === 'times' ? (
        <NumberField
          label={tr('automations.times_in_all', 'Times in all')}
          value={t.times}
          min={2}
          max={24}
          onChange={(v) => {
            set({ ...t, times: Math.max(2, v ?? 2) });
          }}
        />
      ) : null}
      {how === 'once' ? null : (
        <NumberField
          label={tr('automations.then_every', 'Then every')}
          suffix={tr('automations.days', 'days')}
          value={t.repeatDays}
          min={1}
          max={730}
          onChange={(v) => {
            set({ ...t, repeatDays: v ?? 90 });
          }}
        />
      )}
      <Choose
        label={tr('automations.group', 'Group')}
        value={t.group}
        options={[
          ['week', tr('automations.one_cycle_per_week_2', 'One cycle per week')],
          ['person', tr('automations.one_cycle_per_person', 'One cycle per person')],
        ]}
        onChange={(v) => {
          set({ ...t, group: v === 'person' ? 'person' : 'week' });
        }}
      />
      <NumberField
        label={tr('automations.create_it_ahead_by', 'Create it ahead by')}
        suffix={tr('automations.days', 'days')}
        value={t.leadDays}
        min={0}
        max={90}
        onChange={(v) => {
          set({ ...t, leadDays: v ?? 0 });
        }}
      />
    </div>
  );
}

/** What happens to somebody who starts matching after the rule is on. */
export function MembershipChoice({
  value,
  onChange,
}: {
  readonly value: Membership;
  readonly onChange: (m: Membership) => void;
}): JSX.Element {
  return (
    <RadioGroup
      aria-label={tr('automations.when_somebody_new_matches', 'When somebody new matches')}
      className="flex flex-col gap-2"
      value={value}
      onValueChange={(v) => {
        onChange(v === 'ask' ? 'ask' : v === 'fixed' ? 'fixed' : 'follow');
      }}
    >
      <RadioCard
        value="follow"
        description={tr(
          'automations.follow_description',
          'Whoever matches on the day a cycle is made is in it. A leaver, or somebody who stops matching, drops out.',
        )}
      >
        {tr('automations.follow_title', 'Include them automatically')}
      </RadioCard>
      <RadioCard
        value="ask"
        description={tr(
          'automations.ask_description',
          'New matches wait, and Kithena asks you. They join once you add them.',
        )}
      >
        {tr('automations.ask_title', 'Ask me first')}
      </RadioCard>
      <RadioCard
        value="fixed"
        description={tr(
          'automations.fixed_description',
          'Only the people who match today, and anybody you add by name. Nobody new joins.',
        )}
      >
        {tr('automations.fixed_title', 'Keep to the people it has now')}
      </RadioCard>
    </RadioGroup>
  );
}

/** When a rule stops making cycles. */
export function EndsFields({
  value,
  onChange,
}: {
  readonly value: Ends;
  readonly onChange: (e: Ends) => void;
}): JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <Choose
        label={tr('automations.stops', 'Stops')}
        value={value.kind}
        options={[
          ['never', tr('automations.stops_never', 'Never')],
          ['after', tr('automations.stops_after_a_number', 'After a number of cycles')],
          ['on', tr('automations.stops_on_a_date', 'On a date')],
        ]}
        onChange={(v) => {
          onChange(
            v === 'after'
              ? { kind: 'after', runs: 4 }
              : v === 'on'
                ? { kind: 'on', date: today() }
                : { kind: 'never' },
          );
        }}
      />
      {value.kind === 'after' ? (
        <NumberField
          label={tr('automations.cycles_in_all', 'Cycles in all')}
          value={value.runs}
          min={1}
          max={200}
          onChange={(v) => {
            onChange({ kind: 'after', runs: v ?? 1 });
          }}
        />
      ) : null}
      {value.kind === 'on' ? (
        <DatePicker
          label={tr('automations.last_day', 'Last day a cycle may start')}
          value={value.date}
          onChange={(date) => {
            if (date !== null) onChange({ kind: 'on', date });
          }}
        />
      ) : null}
    </div>
  );
}

/** PF16b v2: When · Who · What · Review. */
function AutomationDialog({
  act,
  templates,
  fields,
  places,
  onClose,
  start,
  id,
  whole,
  attached,
}: {
  readonly act: Act;
  readonly templates: Templates;
  readonly fields: Fields;
  readonly places?: Places | undefined;
  readonly onClose: () => void;
  readonly start?: AutomationBody;
  readonly id?: string;
  /** It repeats a whole cycle: what it makes is that cycle's, and not edited here. */
  readonly whole?: boolean;
  /** The people already added by name, for the picker to show chosen. */
  readonly attached?: readonly Found[];
}): JSX.Element {
  const [step, setStep] = useState(0);
  const [a, setA] = useState<AutomationBody>(
    start ?? {
      name: tr('automations.probation_reviews', 'Probation reviews'),
      trigger: EVENT,
      activities: ['self', 'manager'],
      templates: {},
      dueDays: { self: 7, manager: 14 },
      skip: [],
      paused: false,
      audience: {
        filter: [{ field: 'status', value: 'active' }],
        match: 'all',
        attached: [],
        excluded: [],
        membership: 'follow',
      },
      ends: { kind: 'never' },
    },
  );
  const [words, setWords] = useState('');
  const set = (patch: Partial<AutomationBody>): void => {
    setA({ ...a, ...patch });
  };
  const audience = (patch: Partial<AudienceBody>): void => {
    set({ audience: { ...a.audience, ...patch } });
  };
  const t = a.trigger;
  const byName = t.kind === 'event' && t.event === 'attached';
  return (
    <StepDialog
      open
      wide
      onClose={onClose}
      title={
        id === undefined
          ? tr('automations.new_automation', 'New automation')
          : tr('automations.edit', 'Edit {{name}}', { name: a.name })
      }
      steps={[
        tr('automations.when', 'When'),
        tr('automations.who', 'Who'),
        tr('automations.what', 'What'),
        tr('automations.review', 'Review'),
      ]}
      step={step}
      onStep={setStep}
      pending={act.pending}
      canNext={
        a.name.trim() !== '' &&
        a.activities.length > 0 &&
        // A rule for people added by name needs somebody, by the time it is saved.
        (step < 1 || !byName || a.audience.attached.length > 0)
      }
      finishLabel={
        id === undefined ? tr('automations.turn_on', 'Turn on') : tr('automations.save', 'Save')
      }
      finish={() => {
        if (id === undefined) act.run('CreatePerformanceAutomation', { input: a }, onClose);
        else act.run('SavePerformanceAutomation', { id, input: a }, onClose);
      }}
    >
      <Refusal error={act.error} />
      {step === 0 ? (
        <div className="flex flex-col gap-4">
          <Field required>
            <FieldLabel>{tr('automations.name', 'Name')}</FieldLabel>
            <Input
              value={a.name}
              onChange={(e) => {
                set({ name: e.target.value });
              }}
            />
          </Field>
          {id === undefined ? (
            <>
              <Field>
                <FieldLabel>
                  {tr('automations.or_say_it_in_words', 'Or say it in words')}
                </FieldLabel>
                <Textarea
                  autoResize
                  value={words}
                  onChange={(e) => {
                    setWords(e.target.value);
                  }}
                  placeholder={tr(
                    'automations.a_self_and_manager_review_90',
                    'A self and manager review 90 days after someone starts',
                  )}
                />
              </Field>
              <Button
                size="sm"
                variant="secondary"
                className="self-start"
                disabled={words.trim().length < 5}
                loading={act.pending}
                onClick={() => {
                  void act
                    .call('PerformanceAutomationInWords', { input: { text: words } })
                    .then((d) => {
                      if (d.ok)
                        setA({ ...a, ...(d.data as { draft: Partial<AutomationBody> }).draft });
                    });
                }}
              >
                {tr('automations.fill_in_from_words', 'Fill in from words')}
              </Button>
            </>
          ) : null}
          <RadioGroup
            aria-label={tr('automations.when', 'When')}
            className="flex flex-col gap-2"
            value={t.kind}
            onValueChange={(v) => {
              set({ trigger: v === 'calendar' ? CALENDAR : EVENT });
            }}
          >
            <RadioCard
              value="event"
              description={tr(
                'automations.for_each_person_description',
                'A set time after somebody starts, passes probation, has an anniversary, or is added to this rule. Each person runs on their own dates.',
              )}
            >
              {tr('automations.for_each_person', 'For each person')}
            </RadioCard>
            <RadioCard
              value="calendar"
              description={tr(
                'automations.on_a_calendar_description',
                'Every month, quarter, half or year, for everybody it covers at once.',
              )}
            >
              {tr('automations.on_a_calendar', 'On a calendar')}
            </RadioCard>
          </RadioGroup>
          {t.kind === 'event' ? (
            <EventFields
              t={t}
              set={(trigger) => {
                set({ trigger });
              }}
            />
          ) : (
            <CalendarFields
              t={t}
              set={(trigger) => {
                set({ trigger });
              }}
            />
          )}
          <EndsFields
            value={a.ends}
            onChange={(ends) => {
              set({ ends });
            }}
          />
        </div>
      ) : null}
      {step === 1 ? (
        <div className="flex flex-col gap-4">
          {byName ? (
            <p className="text-sm text-fg-muted">
              {tr(
                'automations.only_people_added_by_name',
                'This rule runs for the people you add by name, each from the day they are added.',
              )}
            </p>
          ) : (
            <Field>
              <FieldLabel>
                {tr('automations.everyone_who_matches', 'Everyone who matches')}
              </FieldLabel>
              <FilterChips
                fields={filterFields({ fields, places })}
                value={a.audience.filter}
                match={a.audience.match}
                title={tr('automations.who_it_covers', 'Who it covers')}
                description={tr(
                  'automations.everyone_these_match',
                  'Everyone these match is covered, with whoever you add by name. Nothing changes until you press Apply.',
                )}
                onApply={(filter, match) => {
                  audience({ filter, match });
                }}
              />
              <FieldDescription>
                {a.audience.filter.length === 0
                  ? tr(
                      'automations.no_filter_nobody_matches',
                      'With no filter, only the people you add by name are covered.',
                    )
                  : tr(
                      'automations.filter_is_checked_each_time',
                      'Checked again each time a cycle is made.',
                    )}
              </FieldDescription>
            </Field>
          )}
          <PersonPicker
            act={act}
            label={tr('automations.add_people_by_name', 'Add people by name')}
            value={a.audience.attached}
            first={attached ?? []}
            many
            onChange={(ids) => {
              audience({ attached: ids });
            }}
          />
          {byName ? null : (
            <>
              <MembershipChoice
                value={a.audience.membership}
                onChange={(membership) => {
                  audience({ membership });
                }}
              />
              <Field>
                <FieldLabel>
                  {tr('automations.leave_out_people_who_are', 'Leave out people who are')}
                </FieldLabel>
                <ChipRow aria-label={tr('automations.leave_out', 'Leave out')}>
                  {SKIP().map(([v, l]) => (
                    <Chip
                      key={v}
                      selected={a.skip.includes(v)}
                      onClick={() => {
                        set({
                          skip: a.skip.includes(v) ? a.skip.filter((x) => x !== v) : [...a.skip, v],
                        });
                      }}
                    >
                      {l}
                    </Chip>
                  ))}
                </ChipRow>
              </Field>
            </>
          )}
        </div>
      ) : null}
      {step === 2 ? (
        whole === true ? (
          <p className="text-sm">
            {tr(
              'automations.this_rule_repeats_a_whole_cycle',
              'This rule repeats a whole cycle: its reviews, forms, deadlines, reminders and release, with the dates moved on. To change what it makes, repeat a different cycle.',
            )}
          </p>
        ) : (
          <div className="flex flex-col gap-3">
            {KINDS.map((k) => {
              const on = a.activities.includes(k);
              const forms = templates.filter((x) => x.purpose.includes(k));
              return (
                <Card key={k}>
                  <CardContent className="flex flex-col gap-2">
                    <SwitchRow
                      label={kindLabel(k)}
                      checked={on}
                      onChange={(v) => {
                        set({
                          activities: v
                            ? [...a.activities, k]
                            : a.activities.filter((x) => x !== k),
                        });
                      }}
                    />
                    {on && k !== 'goals' ? (
                      <div className="flex flex-col gap-4">
                        <Choose
                          label={tr('automations.form', 'Form')}
                          value={a.templates[k] ?? 'default'}
                          options={[
                            [
                              'default',
                              tr('automations.the_company_default', 'The company default'),
                            ],
                            ...forms.map((f) => [f.id, f.name] as const),
                          ]}
                          onChange={(v) => {
                            set({
                              templates:
                                v === 'default'
                                  ? Object.fromEntries(
                                      Object.entries(a.templates).filter(([x]) => x !== k),
                                    )
                                  : { ...a.templates, [k]: v },
                            });
                          }}
                        />
                        <NumberField
                          label={tr('automations.due_after_the_start', 'Due after the start')}
                          suffix={tr('automations.days', 'days')}
                          value={a.dueDays[k] ?? 14}
                          min={0}
                          max={365}
                          onChange={(v) => {
                            set({ dueDays: { ...a.dueDays, [k]: v ?? 14 } });
                          }}
                        />
                      </div>
                    ) : null}
                  </CardContent>
                </Card>
              );
            })}
            <p className="text-sm text-fg-muted">
              {tr(
                'automations.each_cycle_is_released_the_way',
                'Each cycle is released the way Settings › Performance › Release says, and HR can change any one of them before it launches.',
              )}
            </p>
          </div>
        )
      ) : null}
      {step === 3 ? (
        <div className="flex flex-col gap-3">
          <p className="font-semibold">{a.name}</p>
          <p className="text-sm">{sentence(a, whole === true)}</p>
          <SwitchRow
            label={tr('automations.start_paused', 'Start paused')}
            checked={a.paused}
            onChange={(v) => {
              set({ paused: v });
            }}
          />
        </div>
      ) : null}
    </StepDialog>
  );
}

/* ------------------------------------------------------- repeat a cycle -- */

/**
 * PF16e: "Repeat this cycle", from a cycle's own menu. The cycle becomes a
 * rule's blueprint: its reviews, forms, deadlines and settings, made again on
 * a calendar with the dates moved on. Three questions: how often, what
 * happens to somebody new who matches, and when it stops.
 */
export function RepeatDialog({
  act,
  cycle,
  onClose,
  onDone,
}: {
  readonly act: Act;
  readonly cycle: { readonly id: string; readonly name: string };
  readonly onClose: () => void;
  readonly onDone: (automationId: string) => void;
}): JSX.Element {
  const [name, setName] = useState(
    tr('automations.repeating_name', '{{name}}, repeating', { name: cycle.name }),
  );
  const [trigger, setTrigger] = useState<Trigger>(CALENDAR);
  const [membership, setMembership] = useState<Membership>('ask');
  const [ends, setEnds] = useState<Ends>({ kind: 'never' });
  return (
    <Modal
      open
      onClose={onClose}
      title={tr('automations.repeat_this_cycle', 'Repeat this cycle')}
      description={tr(
        'automations.repeat_description',
        'Kithena makes this cycle again on a calendar: the same reviews, forms, deadlines and settings, with the dates moved on. Each one is a scheduled cycle you can still change.',
      )}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {tr('automations.cancel', 'Cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={name.trim() === ''}
            loading={act.pending}
            onClick={() => {
              act.run(
                'RepeatPerformanceCycle',
                { id: cycle.id, input: { name, trigger, membership, ends, paused: false } },
                (data) => {
                  onDone((data as { id: string }).id);
                },
              );
            }}
          >
            {tr('automations.repeat', 'Repeat')}
          </Button>
        </>
      }
    >
      <Refusal error={act.error} />
      <Field required>
        <FieldLabel>{tr('automations.name', 'Name')}</FieldLabel>
        <Input
          value={name}
          onChange={(e) => {
            setName(e.target.value);
          }}
        />
      </Field>
      {trigger.kind === 'calendar' ? <CalendarFields t={trigger} set={setTrigger} /> : null}
      <MembershipChoice value={membership} onChange={setMembership} />
      <EndsFields value={ends} onChange={setEnds} />
    </Modal>
  );
}

/* ------------------------------------------------------------- one rule -- */

interface Covered {
  readonly personId: string;
  readonly name: string;
  readonly subtitle: string;
  readonly attached?: boolean;
}

export interface AutomationData {
  readonly automation: Omit<AutomationBody, 'audience' | 'ends'> & {
    readonly id: string;
    readonly by: string;
    readonly at: string;
    readonly whole?: boolean;
    readonly ends?: Ends;
    readonly audience?: {
      readonly filter: readonly Cond[];
      readonly match?: 'all' | 'any';
      readonly attached: readonly { readonly personId: string }[];
      readonly excluded: readonly { readonly personId: string }[];
      readonly membership: Membership;
    };
  };
  readonly people?: readonly Covered[];
  readonly waiting?: readonly Covered[];
  readonly excluded?: readonly (Covered & { readonly reason: string | null })[];
  readonly fields?: Fields;
  readonly places?: Places;
  readonly templates?: Templates;
  readonly rows: readonly {
    readonly key: string;
    readonly start: string;
    readonly cycle: string | null;
    readonly cycleId: string | null;
    readonly state: string | null;
    readonly createOn?: string;
    readonly people: readonly string[];
  }[];
}

/** The rule as the editor holds it: people by id, and what a rule saved before audiences meant. */
const bodyOf = (a: AutomationData['automation']): AutomationBody => ({
  name: a.name,
  trigger: a.trigger,
  activities: a.activities,
  templates: a.templates,
  dueDays: a.dueDays,
  skip: a.skip,
  paused: a.paused,
  audience: {
    filter: a.audience?.filter ?? [{ field: 'status', value: 'active' }],
    match: a.audience?.match ?? 'all',
    attached: a.audience?.attached.map((p) => p.personId) ?? [],
    excluded: a.audience?.excluded.map((p) => p.personId) ?? [],
    membership: a.audience?.membership ?? 'follow',
  },
  ends: a.ends ?? { kind: 'never' },
});

export function Automation(props: ScreenProps<AutomationData>): JSX.Element {
  const act = useAct(props);
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [add, setAdd] = useState<readonly string[]>([]);
  const all = props.search?.['people'] === 'all';
  const arrive = useArrival();
  return (
    <Loaded load={props.load} what={tr('automations.the_automation', 'the automation')}>
      {(data) => {
        const a = data.automation;
        const body = bodyOf(a);
        const covered = data.people ?? [];
        const waiting = data.waiting ?? [];
        const decide = (personIds: readonly string[], include: boolean): void => {
          act.run('DecidePerformanceAutomationMatches', {
            id: a.id,
            input: { personIds, include },
          });
        };
        const person = (p: Covered, i: number, trailing: JSX.Element | null): JSX.Element => (
          <ListItem
            key={p.personId}
            leading={<Avatar name={p.name} size="sm" />}
            description={p.subtitle}
            trailing={trailing}
            {...arrive(i)}
          >
            {p.name}
          </ListItem>
        );
        return (
          <div className="flex flex-col gap-4">
            <PageHeader
              title={a.name}
              description={sentence(body, a.whole === true)}
              meta={
                <Badge size="sm" tone={a.paused ? 'neutral' : 'success'}>
                  {a.paused ? tr('automations.paused', 'Paused') : tr('automations.on', 'On')}
                </Badge>
              }
              actions={
                <>
                  <Button
                    variant="primary"
                    onClick={() => {
                      setEditing(true);
                    }}
                  >
                    {tr('automations.edit_2', 'Edit')}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button
                        variant="secondary"
                        aria-label={tr('automations.more_actions', 'More actions')}
                        startIcon={<icons.more aria-hidden />}
                      />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => {
                          act.run('PausePerformanceAutomation', {
                            id: a.id,
                            input: { paused: !a.paused },
                          });
                        }}
                      >
                        {a.paused
                          ? tr('automations.turn_on', 'Turn on')
                          : tr('automations.pause', 'Pause')}
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() => {
                          act.run('DeletePerformanceAutomation', { id: a.id }, () => {
                            props.onNavigate?.('/performance/automations');
                          });
                        }}
                      >
                        {tr('automations.delete', 'Delete')}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              }
            />
            <Refusal error={act.error} />
            <Reveal open={waiting.length > 0}>
              <Widget
                flush
                icon={<icons.people aria-hidden />}
                tone="warning"
                title={tr('automations.started_matching', 'Started matching')}
                meta={waiting.length}
                description={tr(
                  'automations.started_matching_description',
                  'They match the filter now and were not covered before. Add them, or leave them out for good.',
                )}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={act.pending}
                    onClick={() => {
                      decide(
                        waiting.map((p) => p.personId),
                        true,
                      );
                    }}
                  >
                    {tr('automations.add_all', 'Add all')}
                  </Button>
                }
              >
                <List>
                  {waiting.map((p, i) =>
                    person(
                      p,
                      i,
                      <span className="flex gap-2">
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={act.pending}
                          onClick={() => {
                            decide([p.personId], true);
                          }}
                        >
                          {tr('automations.add', 'Add')}
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          loading={act.pending}
                          onClick={() => {
                            decide([p.personId], false);
                          }}
                        >
                          {tr('automations.leave_out_one', 'Leave out')}
                        </Button>
                      </span>,
                    ),
                  )}
                </List>
              </Widget>
            </Reveal>
            <WidgetGrid>
              <Widget
                span={2}
                flush
                icon={<icons.people aria-hidden />}
                title={tr('automations.who_it_covers', 'Who it covers')}
                meta={covered.length}
                description={membershipWords(body.audience.membership)}
                action={
                  <Button
                    size="sm"
                    variant="secondary"
                    startIcon={<icons.add aria-hidden />}
                    onClick={() => {
                      setAdd([]);
                      setAdding(true);
                    }}
                  >
                    {tr('automations.add_people', 'Add people')}
                  </Button>
                }
                footer={
                  covered.length > WIDGET_LIMIT ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        props.onFilter?.({ people: all ? null : 'all' });
                      }}
                    >
                      {all
                        ? tr('automations.show_fewer', 'Show fewer')
                        : tr('automations.see_all', 'See all {{count}}', {
                            count: covered.length,
                          })}
                    </Button>
                  ) : undefined
                }
              >
                {covered.length === 0 ? (
                  <EmptyState
                    icon={<icons.people aria-hidden />}
                    title={tr('automations.nobody_yet', 'Nobody yet')}
                    description={tr(
                      'automations.nobody_matches_today',
                      'Nobody matches today. Add people by name, or change the filter.',
                    )}
                  />
                ) : (
                  <List>
                    {(all ? covered : covered.slice(0, WIDGET_LIMIT)).map((p, i) =>
                      person(
                        p,
                        i,
                        <span className="flex items-center gap-2">
                          {p.attached === true ? (
                            <Badge size="sm">{tr('automations.by_name', 'By name')}</Badge>
                          ) : null}
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={act.pending}
                            aria-label={tr('automations.take_out_name', 'Take {{name}} out', {
                              name: p.name,
                            })}
                            onClick={() => {
                              act.run('DetachPerformanceAutomationPerson', {
                                id: a.id,
                                personId: p.personId,
                                input: { reason: null },
                              });
                            }}
                          >
                            {tr('automations.take_out', 'Take out')}
                          </Button>
                        </span>,
                      ),
                    )}
                  </List>
                )}
                {(data.excluded ?? []).length === 0 ? null : (
                  <p className="px-4 py-3 text-sm text-fg-muted">
                    {tr('automations.left_out', 'Left out: {{names}}', {
                      names: formatList(
                        (data.excluded ?? []).map((p) => p.name),
                        'and',
                      ),
                    })}
                  </p>
                )}
              </Widget>
              <Widget
                span={2}
                flush
                icon={<icons.calendar aria-hidden />}
                title={tr('automations.cycles', 'Cycles')}
                meta={data.rows.length}
                description={tr(
                  'automations.made_and_coming',
                  'Made so far, and coming in the next six months.',
                )}
              >
                {data.rows.length === 0 ? (
                  <p className="px-4 py-3 text-sm text-fg-muted">
                    {tr(
                      'automations.nothing_due_in_the_next_six',
                      'Nothing due in the next six months.',
                    )}
                  </p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>{tr('automations.starts', 'Starts')}</TableHead>
                        <TableHead>{tr('automations.cycle', 'Cycle')}</TableHead>
                        <TableHead>{tr('automations.people', 'People')}</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {data.rows.map((r, i) => (
                        <TableRow key={r.key} {...arrive(i)}>
                          <TableCell className="text-sm">{day(r.start)}</TableCell>
                          <TableCell>
                            {r.cycleId === null ? (
                              <span className="text-sm text-fg-muted">
                                {tr('automations.created_on', 'Created on {{createOn}}', {
                                  createOn: day(r.createOn),
                                })}
                              </span>
                            ) : (
                              <span className="flex items-center gap-2">
                                <To
                                  href={`/performance/cycles/${r.cycleId}`}
                                  onNavigate={props.onNavigate}
                                >
                                  {r.cycle ?? tr('automations.cycle', 'Cycle')}
                                </To>
                                {r.state === null ? null : <CycleBadge state={r.state} />}
                              </span>
                            )}
                          </TableCell>
                          <TableCell className="text-sm">
                            {r.people.length === 0 ? '—' : people(r.people.length)}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </Widget>
            </WidgetGrid>
            {editing ? (
              <AutomationDialog
                act={act}
                templates={data.templates ?? []}
                fields={data.fields ?? NO_FIELDS}
                places={data.places}
                id={a.id}
                start={body}
                whole={a.whole === true}
                attached={covered
                  .filter((p) => p.attached === true)
                  .map((p) => ({ personId: p.personId, name: p.name, title: p.subtitle }))}
                onClose={() => {
                  setEditing(false);
                }}
              />
            ) : null}
            {adding ? (
              <Modal
                open
                onClose={() => {
                  setAdding(false);
                }}
                title={tr('automations.add_people', 'Add people')}
                description={tr(
                  'automations.add_people_description',
                  'They are covered from now on, whatever the filter says.',
                )}
                footer={
                  <>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setAdding(false);
                      }}
                    >
                      {tr('automations.cancel', 'Cancel')}
                    </Button>
                    <Button
                      variant="primary"
                      disabled={add.length === 0}
                      loading={act.pending}
                      onClick={() => {
                        act.run(
                          'AttachPerformanceAutomationPeople',
                          { id: a.id, input: { personIds: add, reason: null } },
                          () => {
                            setAdding(false);
                          },
                        );
                      }}
                    >
                      {tr('automations.add', 'Add')}
                    </Button>
                  </>
                }
              >
                <PersonPicker
                  act={act}
                  label={tr('automations.who_to_add', 'Who to add')}
                  value={add}
                  onChange={setAdd}
                  many
                />
              </Modal>
            ) : null}
          </div>
        );
      }}
    </Loaded>
  );
}
