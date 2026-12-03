import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Carousel,
  type IconName,
  icons,
  List,
  ListItem,
  Widget,
  WidgetGrid,
  WIDGET_LIMIT,
  widgetSpan,
  Progress,
  RangeBar,
  type RangeBarSegment,
  Skeleton,
  Stat,
  Timeline,
  TimelineItem,
  useCoarsePointerAt,
} from '@reach/ui';
import {
  createElement,
  useEffect,
  useRef,
  useState,
  useTransition,
  type JSX,
  type ReactNode,
  type RefObject,
} from 'react';

import { ClockIn, ClockOutSheet } from '../clock/clock';
import { Header } from '../frame';
import { insideFor, type Office } from '../clock/location';
import { Loaded, type Loadable, type Outcome } from '../load';
import {
  amount,
  bridgeDays,
  chartTone,
  daysBetween,
  leaveIcon,
  longDate,
  nextWorkingDay,
  pad,
  shortDate,
  spanLabel,
  statusOf,
} from '../words';
import { t } from '../i18n';
import { Suggestions, type Suggestion } from '../suggestions';

/**
 * The overview (T1, MT1): the day and the year on one page. The live clock,
 * every balance, what is coming up, who on the team is away, and the days
 * that turn one day off into four.
 *
 * Drawn from what the shell hands it and nothing else: Time Off's overview,
 * the holidays where the person works and the bridge days the shell found in
 * them, and when the server asked (`now`). The clock's buttons are the
 * shell's (`onPunch`); a punch that goes through comes back as the page
 * drawn again.
 *
 * The balances lead: they are what a person comes to read. Under them four
 * widgets, two to a row, each about one thing with one way on: the clock,
 * your requests, who on the team is away (the first five) and the holidays
 * ahead. What Kithena suggests is not content of the page: it is offered in
 * the assistant's container at the window's foot (`Suggestions`), one at a
 * time: a request still waiting close to its start, a balance that went
 * negative, the days that turn one day off into four, days still unbooked
 * as the year ends. Under 40rem of its own width it is MT1: the balances to
 * swipe, the clock and two rows of each list; the team is the desk's.
 */

type ClockState = 'out' | 'in' | 'on_break';
type WorkModel = 'office' | 'remote' | 'client';
type PunchKind = 'in' | 'out' | 'break_start' | 'break_end';

interface Span {
  readonly from: string;
  readonly to: string;
  readonly startsHalfDay: boolean;
  readonly endsHalfDay: boolean;
}

export interface OverviewData {
  /** `null` for an HR account that is not itself a member. */
  readonly member: {
    readonly personId: string;
    readonly displayName: string;
    readonly firstName: string;
    readonly teamName: string | null;
    readonly timeZone: string;
  } | null;
  readonly clock: {
    readonly state: ClockState;
    /** S16: where a clock-in counts, when the company asks. */
    readonly offices?: readonly Office[];
    readonly onlyInOfficeArea?: boolean;
    readonly workModel: WorkModel | null;
    readonly today: {
      readonly date: string;
      readonly workedMinutes: number | null;
      readonly breakMinutes: number;
      readonly plannedMinutes: number;
      /** Minutes after the day's local midnight. */
      readonly segments: readonly {
        readonly kind: string;
        readonly from: number;
        readonly to: number;
      }[];
    };
  } | null;
  readonly balances: readonly {
    readonly leaveTypeKey: string;
    readonly name: string;
    readonly unit: 'day' | 'hour';
    readonly colorToken: string;
    readonly icon: string;
    /** Decimal strings, as Time Off sends them: "11.500". */
    readonly left: string;
    readonly used: string;
    readonly booked: string;
    readonly allowance: string;
    readonly yearly: string | null;
  }[];
  readonly comingUp: readonly {
    readonly requestId: string;
    readonly leaveTypeKey: string;
    readonly leaveTypeName: string;
    readonly status: string;
    readonly span: Span;
    readonly workingDays: string;
    readonly waitingOn: 'manager' | 'hr' | null;
  }[];
  readonly teamToday: readonly {
    readonly personId: string;
    readonly displayName: string;
    /** `null` when the viewer sees "Away" and nothing more. */
    readonly leaveTypeKey: string | null;
    readonly span: Span;
  }[];
  readonly holidays: readonly {
    readonly date: string;
    readonly name: string;
    readonly layer: string;
  }[];
  /** Time Off's best bridge days ahead (TOF-085), each with its line. */
  readonly bridges: readonly Bridge[];
  /** When the server asked, ISO: the clock's timer starts from it. */
  readonly now: string;
}

/** Working days that join a holiday to the days off around it, as Time Off found them. */
export interface Bridge {
  /** The days to ask for. */
  readonly from: string;
  readonly to: string;
  readonly used: number;
  readonly away: { readonly from: string; readonly to: string; readonly days: number };
  readonly holidays: readonly { readonly date: string; readonly name: string }[];
  /** `ai` when a model wrote it; a template otherwise. */
  readonly text: { readonly text: string; readonly ai: boolean };
}

export interface OverviewProps {
  readonly load: Loadable<OverviewData>;
  /**
   * Clock in, start or end a break, clock out; `mobile` when under a finger
   * (TOF-076). Absent, the clock has no buttons.
   */
  readonly onPunch?: (
    kind: PunchKind,
    workModel: WorkModel,
    source?: 'web' | 'mobile',
    insideOfficeArea?: boolean | null,
  ) => Promise<Outcome>;
}

export function Overview({ load, onPunch }: OverviewProps): JSX.Element {
  if (load.status === 'loading') return <OverviewSkeleton />;
  return (
    <div className="@container/overview flex flex-col gap-6">
      {load.status === 'error' ? (
        <Header title={t('overview.overview.time_off', 'Time off')} />
      ) : null}
      <Loaded load={load} what={t('overview.overview.your_time_off', 'your time off')}>
        {(data) => <Ready data={data} onPunch={onPunch} />}
      </Loaded>
    </div>
  );
}

/* ------------------------------------------------------------- layout -- */

/** The two columns, from the width a desk gives them; one below it. */
const body =
  'flex flex-col gap-5 @min-[64rem]/overview:grid @min-[64rem]/overview:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] @min-[64rem]/overview:items-start';
/** A column at a desk; under 40rem its parts join the page's one column, in MT1's order. */
const column = `flex min-w-0 flex-col gap-5 @max-[40rem]/overview:contents`;

function Ready({
  data,
  onPunch,
}: {
  readonly data: OverviewData;
  readonly onPunch: OverviewProps['onPunch'];
}): JSX.Element {
  const zone = data.member?.timeZone ?? 'UTC';
  const today = localDate(data.now, zone);
  // The planned day is done at an instant that can be worked out: said then, with no asking again.
  const out = useRef<(() => void) | null>(null);
  const untilDone = msUntilDone(data.clock);
  const [done, setDone] = useState(untilDone !== null && untilDone <= 0);
  useEffect(() => {
    setDone(untilDone !== null && untilDone <= 0);
    if (untilDone === null || untilDone <= 0) return;
    const timer = setTimeout(
      () => {
        setDone(true);
      },
      untilDone - (Date.now() - Date.parse(data.now)),
    );
    return () => {
      clearTimeout(timer);
    };
  }, [untilDone, data.now]);
  const suggestions = [
    ...(done && data.clock !== null
      ? [
          {
            id: `done:${today}`,
            title: t(
              'overview.overview.suggest_done',
              'You have worked your {{planned}} for today',
              { planned: duration(data.clock.today.plannedMinutes) },
            ),
            detail: t(
              'overview.overview.suggest_done_detail',
              'Your planned day is done. Clock out when you are ready; anything more counts as overtime.',
            ),
            action: t('overview.overview.clock_out', 'Clock out'),
            onAction: () => out.current?.(),
          } satisfies Suggestion,
        ]
      : []),
    ...overviewSuggestions(data, today),
  ];
  return (
    <>
      <Header
        title={
          data.member === null
            ? t('overview.overview.time_off', 'Time off')
            : t('overview.overview.good', 'Good {{partOfDay}}, {{firstName}}', {
                partOfDay: partOfDay(data.now, zone),
                firstName: data.member.firstName,
              })
        }
        description={[longDate(today), data.member?.teamName].filter(Boolean).join(' · ')}
      />
      {data.member === null ? (
        // An account Time Off holds no member for: somebody People has not hired.
        <Alert
          tone="info"
          title={t('overview.overview.nothing_here_for_you_yet', 'Nothing here for you yet')}
        >
          {t(
            'overview.overview.time_off_does_not_have_you',
            'Time Off does not have you as an employee yet, so there are no balances to show or time off to request. There will be once HR hires you in People.',
          )}
        </Alert>
      ) : null}
      <Balances balances={data.balances} />
      {/* Two to a row, each about one thing: the day, your requests, the team, the holidays.
          The page's whole width: a wide window has no empty band down its side. */}
      <WidgetGrid className="max-w-none">
        {data.clock === null ? null : (
          <ClockCard clock={data.clock} now={data.now} zone={zone} onPunch={onPunch} out={out} />
        )}
        <Requests data={data} />
        <TeamToday data={data} today={today} />
        <Holidays data={data} today={today} />
      </WidgetGrid>
      {/* Not content of the page: the assistant's container at the window's foot. */}
      <Suggestions items={suggestions} />
    </>
  );
}

/* -------------------------------------------------------------- clock -- */

const STATE: Record<ClockState, { label: string; tone: 'success' | 'warning' | 'neutral' }> = {
  in: {
    get label(): string {
      return t('overview.overview.clocked_in', 'Clocked in');
    },
    tone: 'success',
  },
  on_break: {
    get label(): string {
      return t('overview.overview.on_a_break', 'On a break');
    },
    tone: 'warning',
  },
  out: {
    get label(): string {
      return t('overview.overview.not_clocked_in', 'Not clocked in');
    },
    tone: 'neutral',
  },
};

/** The state a punch leads to. */
const AFTER: Record<PunchKind, ClockState> = {
  in: 'in',
  out: 'out',
  break_start: 'on_break',
  break_end: 'in',
};

const WHERE: Record<WorkModel, string> = {
  get office(): string {
    return t('overview.overview.office', 'Office');
  },
  get remote(): string {
    return t('overview.overview.remote', 'Remote');
  },
  get client(): string {
    return t('overview.overview.at_a_client', 'At a client');
  },
};

const SEGMENT: Record<string, Pick<RangeBarSegment, 'label' | 'tone' | 'pattern' | 'size'>> = {
  worked: {
    get label(): string {
      return t('overview.overview.worked', 'Worked');
    },
    tone: 'success',
  },
  live: {
    get label(): string {
      return t('overview.overview.working_now', 'Working now');
    },
    tone: 'success',
    pattern: 'hatched',
  },
  break: {
    get label(): string {
      return t('overview.overview.break', 'Break');
    },
    tone: 'warning',
    size: 'thin',
  },
  overtime: {
    get label(): string {
      return t('overview.overview.overtime', 'Overtime');
    },
    tone: 'chart-4',
  },
  missing: {
    get label(): string {
      return t('overview.overview.missing', 'Missing');
    },
    tone: 'danger',
    pattern: 'hatched',
  },
  planned: {
    get label(): string {
      return t('overview.overview.planned', 'Planned');
    },
    tone: 'neutral',
  },
};

/** 07:00 to 19:00, in minutes after midnight, as the design's day bar. */
const DAY: readonly [number, number] = [420, 1140];

function ClockCard({
  clock,
  now,
  zone,
  onPunch,
  out,
}: {
  readonly clock: NonNullable<OverviewData['clock']>;
  readonly now: string;
  readonly zone: string;
  readonly onPunch: OverviewProps['onPunch'];
  /** Set to this card's clock-out, for a suggestion that offers it. */
  readonly out?: RefObject<(() => void) | null>;
}): JSX.Element {
  const { today } = clock;
  const workModel = clock.workModel ?? 'office';
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  // A press shows at once: the state it leads to, and the seconds worked and rested at that
  // instant, until the page is drawn again with the day as Time Off has it, or the clock refuses.
  const [pressed, setPressed] = useState<{
    readonly kind: PunchKind;
    readonly state: ClockState;
    readonly at: number;
    /** Seconds worked today at `at`. */
    readonly seconds: number;
  } | null>(null);
  useEffect(() => {
    setPressed(null);
  }, [clock, now]);
  const state = pressed?.state ?? clock.state;
  // Under a finger (TOF-076, MT3, MT4): clocking in is a slide, from where
  // you say you are, and clocking out shows the day first.
  const card = useRef<HTMLDivElement>(null);
  const coarse = useCoarsePointerAt(card);
  const [where, setWhere] = useState<WorkModel>(workModel);
  const [closing, setClosing] = useState(false);
  const asked = Date.parse(now);
  const askedMinute = minuteOfDay(now, zone);
  // The minute it is, moved on while a stretch runs: the log's open row and the day bar follow it.
  const [passed, setPassed] = useState(0);
  useEffect(() => {
    setPassed(0);
    if (state === 'out') return;
    const timer = setInterval(() => {
      setPassed(Math.max(0, Math.floor((Date.now() - asked) / 60_000)));
    }, 15_000);
    return () => {
      clearInterval(timer);
    };
  }, [asked, state]);
  const minute = askedMinute + passed;
  const pressedMinute =
    pressed === null ? null : askedMinute + Math.max(0, Math.floor((pressed.at - asked) / 60_000));
  const log = dayLog(
    today.segments,
    clock.state,
    askedMinute,
    minute,
    pressed === null || pressedMinute === null
      ? undefined
      : { kind: pressed.kind, minute: pressedMinute },
  );
  const open = log.find((row) => row.open);
  // Seconds worked today, and the instant they were true: Time Off's, or the press's.
  const work =
    pressed === null
      ? { seconds: (today.workedMinutes ?? 0) * 60, from: asked, running: clock.state === 'in' }
      : { seconds: pressed.seconds, from: pressed.at, running: pressed.state === 'in' };
  // On a break the clock counts the break: from its first minute, or from the press that began it.
  const timer =
    state !== 'on_break'
      ? work
      : pressed === null
        ? {
            seconds: Math.max(0, askedMinute - (open?.from ?? askedMinute)) * 60,
            from: asked,
            running: true,
          }
        : { seconds: 0, from: pressed.at, running: true };
  const press = (kind: PunchKind, model: WorkModel = workModel, mobile = false): void => {
    if (onPunch === undefined) return;
    setFailed(null);
    const at = Date.now();
    setPressed({
      kind,
      state: AFTER[kind],
      at,
      // What was worked at this instant, kept so a stop does not step back.
      seconds: work.seconds + (work.running ? Math.max(0, Math.floor((at - work.from) / 1000)) : 0),
    });
    start(async () => {
      const outcome = await onPunch(
        kind,
        model,
        mobile ? 'mobile' : 'web',
        await insideFor(kind, clock),
      );
      if (!outcome.ok) {
        setPressed(null);
        setFailed(outcome.message);
      }
    });
  };
  // What the foot's "you have done your day" presses: the same clock-out as the button.
  useEffect(() => {
    if (out === undefined) return;
    out.current = () => {
      if (coarse) setClosing(true);
      else press('out');
    };
    return () => {
      out.current = null;
    };
  });
  const action = (kind: PunchKind, label: string, icon: IconName, primary: boolean): ReactNode => (
    <Button
      key={kind}
      variant={primary ? 'primary' : 'secondary'}
      startIcon={createElement(icons[icon], { 'aria-hidden': true })}
      disabled={onPunch === undefined || pending}
      // Under a finger the slide below clocks in.
      className={kind === 'in' ? 'touch:hidden' : undefined}
      onClick={() => {
        if (kind === 'out' && coarse) setClosing(true);
        else press(kind);
      }}
    >
      {label}
    </Button>
  );
  const first = today.segments.find((s) => s.kind !== 'planned' && s.kind !== 'missing');
  const worked = Math.floor(work.seconds / 60);
  const left = Math.max(0, today.plannedMinutes - worked);
  const totals = {
    work: log.filter((r) => r.kind === 'work').reduce((sum, r) => sum + r.to - r.from, 0),
    rest: log.filter((r) => r.kind === 'break').reduce((sum, r) => sum + r.to - r.from, 0),
  };
  const sub =
    state === 'in'
      ? t(
          'overview.overview.since_left_of_your_day',
          'Since {{clockTime}} · {{left}} left of your {{plannedMinutes}} day',
          {
            // Clocked in a moment ago by a press: since that minute, until Time Off says.
            clockTime: clockTime(
              first?.from ??
                (pressed === null ? 0 : minuteOfDay(new Date(pressed.at).toISOString(), zone)),
            ),
            left: duration(left),
            plannedMinutes: duration(today.plannedMinutes),
          },
        )
      : state === 'on_break'
        ? t('overview.overview.worked_of', '{{worked}} worked of {{plannedMinutes}}', {
            worked: duration(worked),
            plannedMinutes: duration(today.plannedMinutes),
          })
        : worked > 0
          ? t('overview.overview.worked_today', '{{worked}} worked today', {
              worked: duration(worked),
            })
          : today.plannedMinutes > 0
            ? t('overview.overview.your_day_is', 'Your day is {{plannedMinutes}}', {
                plannedMinutes: duration(today.plannedMinutes),
              })
            : t('overview.overview.not_a_working_day', 'Not a working day');
  return (
    <Card padded className={`flex flex-col gap-4 ${widgetSpan(2)}`}>
      <div className="flex items-center gap-3">
        <Badge tone={STATE[state].tone} pulse={state !== 'out'} dot={state === 'out'}>
          {STATE[state].label}
        </Badge>
        {clock.workModel === null ? null : (
          <span className="ms-auto inline-flex items-center gap-1.5 text-xs font-medium text-fg-muted [&_svg]:size-3.5">
            <icons.location aria-hidden />
            {WHERE[clock.workModel]}
          </span>
        )}
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="min-w-44 flex-1">
          <LiveTimer
            seconds={timer.seconds}
            running={timer.running}
            from={timer.from}
            rest={state === 'on_break'}
          />
          <p className="mt-2 text-sm text-fg-muted">{sub}</p>
        </div>
        <div ref={card} className="flex gap-2">
          {state === 'in'
            ? [
                action(
                  'break_start',
                  t('overview.overview.start_break', 'Start break'),
                  'break',
                  false,
                ),
                action('out', t('overview.overview.clock_out', 'Clock out'), 'stop', true),
              ]
            : state === 'on_break'
              ? action('break_end', t('overview.overview.end_break', 'End break'), 'play', true)
              : action('in', t('overview.overview.clock_in', 'Clock in'), 'play', true)}
        </div>
      </div>
      <RangeBar
        label={t('overview.overview.today', 'Today')}
        domain={DAY}
        ticks={[420, 600, 780, 960, 1140]}
        format={clockTime}
        now={minute}
        segments={today.segments.map((s) => ({
          start: s.from,
          end: s.to,
          ...(SEGMENT[s.kind] ?? { label: s.kind }),
        }))}
      />
      {log.length === 0 ? null : (
        // The day as it went: each stretch of work and each break, when it began, when it
        // ended and how long it was, and what they come to.
        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <Timeline aria-label={t('overview.overview.todays_log', 'Today, stretch by stretch')}>
            {log.map((row, index) => (
              <TimelineItem
                key={`${row.kind}${String(row.from)}`}
                title={
                  row.kind === 'break'
                    ? t('overview.overview.break', 'Break')
                    : t('overview.overview.work', 'Work')
                }
                tone={row.kind === 'break' ? 'warning' : 'success'}
                status={row.open ? 'current' : 'past'}
                timestamp={duration(row.to - row.from)}
                last={index === log.length - 1}
              >
                {row.open
                  ? t('overview.overview.from_until_now', '{{from}} – now', {
                      from: clockTime(row.from),
                    })
                  : t('overview.overview.from_to', '{{from}} – {{to}}', {
                      from: clockTime(row.from),
                      to: clockTime(row.to),
                    })}
              </TimelineItem>
            ))}
          </Timeline>
          <p className="flex items-baseline justify-between gap-3 border-t border-border pt-3 text-sm font-semibold text-fg">
            <span>
              {totals.rest > 0
                ? t('overview.overview.total_with_breaks', 'Total worked · {{rest}} of breaks', {
                    rest: duration(totals.rest),
                  })
                : t('overview.overview.total_worked', 'Total worked')}
            </span>
            <span className="tabular-nums">{duration(totals.work)}</span>
          </p>
        </div>
      )}
      {state === 'out' ? (
        <ClockIn
          className="hidden touch:flex"
          workModel={where}
          onWorkModel={setWhere}
          offices={clock.offices ?? []}
          disabled={onPunch === undefined || pending}
          onClockIn={(model) => {
            press('in', model, true);
          }}
        />
      ) : null}
      {/* Kept while Time Off still has the person in, so a press that clocks out lets it close
          as a sheet does rather than vanish with the state it changed. */}
      {clock.state === 'in' ? (
        <ClockOutSheet
          open={closing}
          onOpenChange={setClosing}
          day={today}
          minute={minute}
          disabled={onPunch === undefined || pending}
          onClockOut={() => {
            setClosing(false);
            press('out', workModel, true);
          }}
        />
      ) : null}
      {failed === null ? null : (
        <Alert
          tone="danger"
          title={t('overview.overview.the_clock_did_not_change', 'The clock did not change')}
        >
          {failed}
        </Alert>
      )}
    </Card>
  );
}

/** One stretch of the day: work or a break, in minutes after midnight; `open` while it runs. */
export interface LogRow {
  readonly kind: 'work' | 'break';
  readonly from: number;
  readonly to: number;
  readonly open: boolean;
}

/**
 * The day as a list of stretches, from Time Off's segments: work and breaks in
 * the order they happened, the one still running open and reaching `minute`.
 * A press not yet answered closes the open stretch at its minute and begins
 * the next, so the log says what was pressed before Time Off does.
 */
export function dayLog(
  segments: readonly { readonly kind: string; readonly from: number; readonly to: number }[],
  state: ClockState,
  /** The minute Time Off answered at. */
  asked: number,
  /** The minute it is. */
  minute: number,
  press?: { readonly kind: PunchKind; readonly minute: number },
): LogRow[] {
  const rows: LogRow[] = [];
  for (const s of segments) {
    if (!['worked', 'live', 'overtime', 'break'].includes(s.kind)) continue;
    const kind = s.kind === 'break' ? 'break' : 'work';
    const last = rows.at(-1);
    // Overtime is the same stretch of work, split where the planned day ended.
    if (last?.kind === kind && last.to === s.from) rows.splice(-1, 1, { ...last, to: s.to });
    else rows.push({ kind, from: s.from, to: s.to, open: false });
  }
  const running = (kind: LogRow['kind'], from: number): void => {
    const last = rows.at(-1);
    // A stretch under a minute old is in no segment yet.
    if (last?.kind === kind && last.to >= from)
      rows.splice(-1, 1, { ...last, to: Math.max(last.to, minute), open: true });
    else rows.push({ kind, from, to: Math.max(from, minute), open: true });
  };
  if (state !== 'out') running(state === 'on_break' ? 'break' : 'work', asked);
  if (press !== undefined) {
    const last = rows.at(-1);
    if (last?.open === true) {
      rows.pop();
      if (press.minute > last.from) rows.push({ ...last, to: press.minute, open: false });
    }
    const next = AFTER[press.kind];
    if (next !== 'out') {
      rows.push({
        kind: next === 'on_break' ? 'break' : 'work',
        from: press.minute,
        to: Math.max(press.minute, minute),
        open: true,
      });
    }
  }
  return rows;
}

/**
 * Time worked today, or on the break being taken, ticking each second: its own state, so
 * a tick redraws these digits and nothing else. It starts from the server's
 * `since`, so the server's HTML and the first browser render agree.
 */
function LiveTimer({
  seconds: base,
  running,
  from,
  rest = false,
}: {
  /** Seconds worked, or rested, at `from`. */
  readonly seconds: number;
  readonly running: boolean;
  /** The instant `seconds` was true, in ms: the server's, or a press's. */
  readonly from: number;
  /** Counting a break rather than the day's work. */
  readonly rest?: boolean;
}): JSX.Element {
  const [at, setAt] = useState(from);
  useEffect(() => {
    if (!running) return;
    setAt(Date.now());
    const timer = setInterval(() => {
      setAt(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [running, from]);
  const seconds = base + (running ? Math.max(0, Math.floor((at - from) / 1000)) : 0);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return (
    <p
      role="timer"
      aria-label={
        rest
          ? t(
              'overview.overview.hours_minutes_on_this_break',
              '{{h}} hours {{m}} minutes on this break',
              { h: String(h), m: String(m) },
            )
          : t(
              'overview.overview.hours_minutes_worked_today',
              '{{h}} hours {{m}} minutes worked today',
              { h: String(h), m: String(m) },
            )
      }
      className="font-display text-4xl leading-none font-bold tracking-[-0.04em] tabular-nums text-fg"
    >
      {`${String(h)}:${pad(m)}:${pad(s)}`}
    </p>
  );
}

/* ----------------------------------------------------------- balances -- */

function Balances({
  balances,
}: {
  readonly balances: OverviewData['balances'];
}): JSX.Element | null {
  if (balances.length === 0) return null;
  return (
    <Carousel
      label={t('overview.overview.your_balances', 'Your balances')}
      controls="none"
      // Under a finger, tiles of one size to swipe; at a desk they share the row between them.
      itemClassName="w-60 shrink-0 @min-[40rem]/overview:w-auto @min-[40rem]/overview:min-w-56 @min-[40rem]/overview:flex-1"
    >
      {balances.map((b) => {
        const hours = b.unit === 'hour';
        const used = Number(b.used);
        const booked = Number(b.booked);
        return (
          <Stat
            key={b.leaveTypeKey}
            className="h-full"
            label={b.name}
            icon={leaveIcon(b.icon)}
            value={hours ? `${amount(b.left)}h` : amount(b.left)}
            unit={hours ? 'banked' : t('overview.overview.days_left', 'days left')}
            description={
              <Button variant="link" size="xs" asChild>
                <a
                  href={`/time-off/balances/${b.leaveTypeKey}`}
                  aria-label={t(
                    'overview.overview.where_the_days_went_2',
                    '{{name}}: where the days went',
                    { name: b.name },
                  )}
                >
                  {t('overview.overview.where_the_days_went', 'Where the days went')}
                </a>
              </Button>
            }
          >
            {b.yearly === null ? null : (
              <Progress
                label={b.name}
                max={Number(b.yearly)}
                showValue
                valueLabel={t('overview.overview.a_year', '{{yearly}} a year', {
                  yearly: amount(b.yearly),
                })}
                segments={[
                  {
                    value: used,
                    label: t('overview.overview.used', '{{used}} used', { used: amount(b.used) }),
                    tone: chartTone(b.colorToken),
                  },
                  ...(booked > 0
                    ? [
                        {
                          value: booked,
                          label: t('overview.overview.booked', '{{booked}} booked', {
                            booked: amount(b.booked),
                          }),
                          tone: chartTone(b.colorToken),
                          pattern: 'hatched' as const,
                        },
                      ]
                    : []),
                ]}
              />
            )}
          </Stat>
        );
      })}
    </Carousel>
  );
}

/* ----------------------------------------------------------- requests -- */

/** Under 40rem a list shows its first two rows; the rest are a press away. */
const late = (index: number): string | undefined =>
  index >= 2 ? '@max-[40rem]/overview:hidden' : undefined;

function Requests({ data }: { readonly data: OverviewData }): JSX.Element {
  const rows = data.comingUp
    .toSorted((a, b) => a.span.from.localeCompare(b.span.from))
    .slice(0, WIDGET_LIMIT);
  return (
    <Widget
      title={t('overview.overview.your_requests', 'Your requests')}
      icon={<icons.list aria-hidden />}
      tone="chart-1"
      span={2}
      {...(data.comingUp.length === 0 ? {} : { meta: data.comingUp.length })}
      flush={rows.length > 0}
      footer={
        <SeeAll
          href="/time-off/requests"
          label={t('overview.overview.all_requests', 'All requests')}
          shown={rows.length}
          total={data.comingUp.length}
        />
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t(
            'overview.overview.nothing_booked',
            'Nothing booked ahead. Request time off and it shows here with where it stands.',
          )}
        </p>
      ) : (
        <List>
          {rows.map((request, index) => {
            const type = data.balances.find((b) => b.leaveTypeKey === request.leaveTypeKey);
            const status = statusOf(request.status);
            const days = amount(request.workingDays);
            return (
              <ListItem
                key={request.requestId}
                asChild
                className={late(index)}
                icon={leaveIcon(type?.icon)}
                iconTone={chartTone(type?.colorToken)}
                description={t(
                  'overview.overview.count_days',
                  { one: '{{count}} day', other: '{{count}} days' },
                  { count: Number(days) },
                )}
                trailing={
                  <Badge size="sm" tone={status.tone} dot>
                    {status.label}
                  </Badge>
                }
              >
                <a href={`/time-off/requests/${request.requestId}`}>
                  {t('overview.overview.text_2', '{{leaveTypeName}} · {{spanLabel}}', {
                    leaveTypeName: request.leaveTypeName,
                    spanLabel: spanLabel(request.span.from, request.span.to),
                  })}
                </a>
              </ListItem>
            );
          })}
        </List>
      )}
    </Widget>
  );
}

/**
 * A widget's foot: how much of the list is shown when it is not all of it, and
 * the one way on to the rest, at the end of the line.
 */
function SeeAll({
  href,
  label,
  shown,
  total,
}: {
  readonly href: string;
  readonly label: string;
  readonly shown: number;
  readonly total: number;
}): JSX.Element {
  return (
    <>
      {total > shown ? (
        <span className="text-fg-muted">
          {t('overview.overview.showing_of', 'Showing {{shown}} of {{total}}', {
            shown: String(shown),
            total: String(total),
          })}
        </span>
      ) : null}
      <Button
        variant="ghost"
        size="sm"
        asChild
        className="ms-auto -me-2"
        endIcon={<icons.forward aria-hidden />}
      >
        <a href={href}>{label}</a>
      </Button>
    </>
  );
}

/* ----------------------------------------------------------- holidays -- */

function Holidays({
  data,
  today,
}: {
  readonly data: OverviewData;
  readonly today: string;
}): JSX.Element {
  const ahead = data.holidays
    .filter((h) => h.date >= today)
    .toSorted((a, b) => a.date.localeCompare(b.date));
  const rows = ahead.slice(0, WIDGET_LIMIT);
  return (
    <Widget
      title={t('overview.overview.holidays', 'Holidays')}
      icon={<icons.flagged aria-hidden />}
      tone="chart-2"
      span={2}
      flush={rows.length > 0}
      footer={
        <SeeAll
          href={`/time-off/holidays/${today.slice(0, 4)}`}
          label={t('overview.overview.all_holidays', 'All holidays')}
          shown={rows.length}
          total={ahead.length}
        />
      }
    >
      {rows.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t('overview.overview.no_holidays_ahead', 'No public holidays ahead this year.')}
        </p>
      ) : (
        <List>
          {rows.map((holiday, index) => {
            const days = daysBetween(today, holiday.date);
            return (
              <ListItem
                key={`h${holiday.date}`}
                className={late(index)}
                icon={<icons.flagged />}
                iconTone="neutral"
                description={t('overview.overview.public_holiday', '{{date}} · public holiday', {
                  date: shortDate(holiday.date),
                })}
                trailing={
                  <span className="text-sm text-fg-muted">
                    {days === 0
                      ? t('overview.overview.today', 'Today')
                      : days === 1
                        ? t('overview.overview.tomorrow', 'Tomorrow')
                        : t('overview.overview.in_days', 'In {{days}} days', {
                            days: String(days),
                          })}
                  </span>
                }
              >
                {holiday.name}
              </ListItem>
            );
          })}
        </List>
      )}
    </Widget>
  );
}

/* -------------------------------------------------------- suggestions -- */

/**
 * How long after Time Off answered the planned day is worked, in ms: nothing or less when
 * it already is, `null` when it will not be said (not clocked in, on a break,
 * or a day with nothing planned).
 */
export function msUntilDone(clock: OverviewData['clock']): number | null {
  if (clock === null || clock.state !== 'in' || clock.today.plannedMinutes <= 0) return null;
  return (clock.today.plannedMinutes - (clock.today.workedMinutes ?? 0)) * 60_000;
}

/** How close to its first day a request still waiting is worth saying. */
const WAITING_WITHIN_DAYS = 7;
/** The month from which days still unbooked are worth saying: October. */
const YEAR_END_FROM_MONTH = 10;

/**
 * What the overview suggests, problems before gains, four at most:
 *
 * - a request that starts within a week and nobody has decided;
 * - a balance that went below nothing;
 * - Time Off's bridge days, the ones the balance still covers;
 * - from October, days of the year's allowance still unbooked.
 *
 * The days are asked of the person's main allowance.
 * ponytail: the day-counted type with the largest yearly allowance stands for
 * "main"; Time Off naming the vacation type would replace the guess.
 */
export function overviewSuggestions(data: OverviewData, today: string): Suggestion[] {
  const out: Suggestion[] = [];
  const waiting = data.comingUp
    .filter((r) => r.status === 'pending' && r.waitingOn !== null)
    .map((r) => ({ r, days: daysBetween(today, r.span.from) }))
    .filter(({ days }) => days >= 0 && days <= WAITING_WITHIN_DAYS)
    .toSorted((a, b) => a.days - b.days)[0];
  if (waiting !== undefined) {
    const { r } = waiting;
    out.push({
      id: `waiting:${r.requestId}`,
      title: t(
        'overview.overview.suggest_waiting',
        '{{leaveTypeName}} from {{date}} is not approved yet',
        { leaveTypeName: r.leaveTypeName, date: shortDate(r.span.from) },
      ),
      detail:
        r.waitingOn === 'hr'
          ? t(
              'overview.overview.suggest_waiting_hr',
              'It starts soon and HR has not decided. Open it to remind them or change the dates.',
            )
          : t(
              'overview.overview.suggest_waiting_manager',
              'It starts soon and your manager has not decided. Open it to remind them or change the dates.',
            ),
      action: t('overview.overview.open_request', 'Open request'),
      href: `/time-off/requests/${r.requestId}`,
    });
  }
  for (const b of data.balances.filter((own) => Number(own.left) < 0)) {
    const over = amount(b.left.replace('-', ''));
    out.push({
      id: `negative:${b.leaveTypeKey}`,
      title:
        b.unit === 'hour'
          ? t('overview.overview.suggest_negative_hours', '{{name}} is {{over}} hours over', {
              name: b.name,
              over,
            })
          : t(
              'overview.overview.suggest_negative_days',
              { one: '{{name}} is {{over}} day over', other: '{{name}} is {{over}} days over' },
              { name: b.name, over, count: Number(b.left.replace('-', '')) },
            ),
      detail: t(
        'overview.overview.suggest_negative_detail',
        'More is booked than you have earned so far. See where the days went before you book more.',
      ),
      action: t('overview.overview.see_the_days', 'See the days'),
      href: `/time-off/balances/${b.leaveTypeKey}`,
    });
  }
  const main = data.balances
    .filter((b) => b.unit === 'day' && b.yearly !== null)
    .toSorted((a, b) => Number(b.yearly) - Number(a.yearly))[0];
  if (main !== undefined) {
    const left = Number(main.left);
    for (const b of data.bridges.filter((bridge) => bridge.used <= left).slice(0, 2)) {
      out.push({
        id: `bridge:${b.from}`,
        title: t(
          'overview.overview.suggest_bridge_offer',
          {
            one: 'Take {{bridgeDays}}: {{count}} day of leave for {{days}} days off',
            other: 'Take {{bridgeDays}}: {{count}} days of leave for {{days}} days off',
          },
          { bridgeDays: bridgeDays(b), count: b.used, days: String(b.away.days) },
        ),
        detail: b.text.text,
        ...(b.text.ai ? { ai: true } : {}),
        action: t('overview.overview.request', 'Request'),
        href: `/time-off/request?type=${main.leaveTypeKey}&from=${b.from}&to=${b.to}`,
      });
    }
    const remaining = daysBetween(today, `${today.slice(0, 4)}-12-31`);
    if (left >= 1 && Number(today.slice(5, 7)) >= YEAR_END_FROM_MONTH) {
      out.push({
        id: `unbooked:${main.leaveTypeKey}:${today.slice(0, 4)}`,
        title: t(
          'overview.overview.suggest_unbooked',
          {
            one: '{{left}} day of {{name}} is still unbooked',
            other: '{{left}} days of {{name}} are still unbooked',
          },
          { left: amount(main.left), name: main.name, count: left },
        ),
        detail: t(
          'overview.overview.suggest_unbooked_detail',
          {
            one: 'The year ends in {{count}} day. Book them, or check what carries over.',
            other: 'The year ends in {{count}} days. Book them, or check what carries over.',
          },
          { count: remaining },
        ),
        action: t('overview.overview.request', 'Request'),
        href: `/time-off/request?type=${main.leaveTypeKey}`,
      });
    }
  }
  return out.slice(0, 4);
}

/* --------------------------------------------------------- team today -- */

function TeamToday({
  data,
  today,
}: {
  readonly data: OverviewData;
  readonly today: string;
}): JSX.Element {
  // The first five, soonest back first: the whole team is the calendar's.
  const rows = data.teamToday
    .toSorted((a, b) => a.span.to.localeCompare(b.span.to))
    .slice(0, WIDGET_LIMIT);
  return (
    <Widget
      title={t('overview.overview.team_today', 'Team today')}
      icon={<icons.team aria-hidden />}
      tone="chart-3"
      span={2}
      {...(data.teamToday.length === 0 ? {} : { meta: data.teamToday.length })}
      flush={data.teamToday.length > 0}
      className={'@max-[40rem]/overview:hidden'}
      footer={
        <SeeAll
          href="/time-off/calendar/month"
          label={
            data.teamToday.length > rows.length
              ? t('overview.overview.see_all', 'See all {{count}}', {
                  count: data.teamToday.length,
                })
              : t('overview.overview.calendar', 'Calendar')
          }
          shown={rows.length}
          total={data.teamToday.length}
        />
      }
    >
      {data.teamToday.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {t('overview.overview.everybody_is_in_today', 'Everybody is in today.')}
        </p>
      ) : (
        <List>
          {rows.map((p) => {
            const type = data.balances.find((b) => b.leaveTypeKey === p.leaveTypeKey);
            return (
              <ListItem
                key={p.personId}
                leading={<Avatar name={p.displayName} />}
                description={t('overview.overview.back', 'Back {{nextWorkingDay}}', {
                  nextWorkingDay: shortDate(nextWorkingDay(p.span.to < today ? today : p.span.to)),
                })}
                trailing={
                  <Badge size="sm">{type?.name ?? t('overview.overview.away', 'Away')}</Badge>
                }
              >
                {p.displayName}
              </ListItem>
            );
          })}
        </List>
      )}
    </Widget>
  );
}

/* ----------------------------------------------------------- skeleton -- */

/**
 * The overview while it loads, in its exact shape: the header's two lines,
 * the clock card, the balances row and the lists, in the same columns, so
 * nothing moves when the answer lands.
 */
export function OverviewSkeleton(): JSX.Element {
  const block = (className: string): JSX.Element => <Skeleton className={className} />;
  return (
    <div className="@container/overview flex flex-col gap-6">
      {/* The header keeps a line for the date until it is known. */}
      <Header title={t('overview.overview.time_off', 'Time off')} />
      <div role="status" className="flex flex-col gap-6">
        <span className="sr-only">
          {t('overview.overview.loading_your_time_off', 'Loading your time off')}
        </span>
        <div className="flex gap-3 overflow-hidden">
          {[0, 1, 2, 3].map((n) => (
            <Skeleton
              key={n}
              className="h-36 w-56 shrink-0 rounded-lg @min-[40rem]/overview:w-auto @min-[40rem]/overview:flex-1"
            />
          ))}
        </div>
        <div className={body}>
          <div className={column}>
            {block(`h-72 rounded-lg @max-[40rem]/overview:order-4`)}
            {block(`h-48 rounded-lg @max-[40rem]/overview:hidden`)}
          </div>
          <div className={column}>
            {block(`h-60 rounded-lg @max-[40rem]/overview:order-1`)}
            {block(`h-56 rounded-lg @max-[40rem]/overview:order-3`)}
          </div>
        </div>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------- words -- */

// The settings screens draw leave types the way the overview does.
export { amount, chartTone, leaveIcon };
const clockTime = (minutes: number): string =>
  `${pad(Math.floor(minutes / 60) % 24)}:${pad(minutes % 60)}`;
function duration(minutes: number): string {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0
    ? t('overview.overview.h', '{{h}}h', { h: String(h) })
    : h === 0
      ? t('overview.overview.m', '{{m}}m', { m: String(m) })
      : t('overview.overview.h_m', '{{h}}h {{m}}m', { h: String(h), m: String(m) });
}

function parts(at: string, zone: string): Record<string, string> {
  // Numbers to compute with, not words to show: always the same digits and clock.
  return Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: zone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(new Date(at))
      .map((p) => [p.type, p.value]),
  );
}
const localDate = (at: string, zone: string): string => {
  const p = parts(at, zone);
  return `${p['year'] ?? ''}-${p['month'] ?? ''}-${p['day'] ?? ''}`;
};
const minuteOfDay = (at: string, zone: string): number => {
  const p = parts(at, zone);
  return Number(p['hour']) * 60 + Number(p['minute']);
};
function partOfDay(at: string, zone: string): string {
  const hour = Math.floor(minuteOfDay(at, zone) / 60);
  return hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : 'evening';
}
