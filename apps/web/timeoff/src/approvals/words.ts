import { Badge, dateFormat, formatList, type IconName, icons } from '@reach/ui';
import { createElement, type ReactNode } from 'react';
import { t as tr } from '../i18n';

/**
 * The words and looks the manager's screens share (approvals, delegation,
 * the calendar): dates as people say them and a leave type's colour and
 * icon. The sentences themselves are Time Off's (`Written`), the model's or
 * its template's (§14.1).
 */

/* --------------------------------------------------------------- types -- */

export interface Span {
  readonly from: string;
  readonly to: string;
  readonly startsHalfDay: boolean;
  readonly endsHalfDay: boolean;
}

export interface Range {
  readonly from: string;
  readonly to: string;
}

/** A request as a list shows it (`TimeOffRequestItem`). */
export interface RequestItem {
  readonly requestId: string;
  readonly personId: string;
  readonly displayName: string;
  readonly leaveTypeKey: string;
  readonly leaveTypeName: string;
  readonly category: string;
  readonly status: string;
  readonly span: Span;
  readonly spans: readonly Range[];
  /** Decimal string: "5.000". */
  readonly workingDays: string;
  readonly requestedAt: string;
  readonly waitingOn: 'manager' | 'hr' | null;
}

/** A line Time Off sends: `ai` only when a model wrote it (`TimeOffWritten`). */
export interface Written {
  readonly text: string;
  readonly ai: boolean;
}

/** "4 of 7 in" on one day (`TimeOffCoverageDay`). */
export interface CoverageDay {
  readonly date: string;
  readonly in: number;
  readonly of: number;
  readonly required: number;
  readonly checked: boolean;
  readonly below: boolean;
}

/** Why a request is in Look closer: the rule that fired and its numbers. */
export interface LookCloser {
  readonly rule:
    'below_zero' | 'over_banked' | 'below_minimum' | 'protected_period' | 'sick_over_threshold';
  /** Days below zero, hours short, or sick days, by rule. */
  readonly amount: string | null;
  readonly days: readonly string[];
}

/** The calendar over a range, as the viewer may see it (`TimeOffCalendar`). */
export interface CalendarView {
  readonly from: string;
  readonly to: string;
  readonly people: readonly {
    readonly personId: string;
    readonly displayName: string;
    readonly teamKey: string | null;
    readonly teamName: string | null;
  }[];
  readonly entries: readonly {
    readonly requestId: string;
    readonly personId: string;
    readonly span: Span;
    readonly status: string;
    /** `null`: the viewer sees "Off" and nothing else. */
    readonly leaveTypeKey: string | null;
  }[];
  readonly holidays: readonly {
    readonly date: string;
    readonly name: string;
    readonly locationKey: string;
    /** The location as people call it; `null` or absent when Time Off holds no name for the key. */
    readonly locationName?: string | null;
  }[];
  /** Every day of a team with a minimum; empty otherwise. */
  readonly coverage: readonly CoverageDay[];
}

/** Waiting on somebody: drawn outlined and hatched. */
export const tentative = (status: string): boolean =>
  status === 'pending' || status === 'change_pending' || status === 'counter_proposed';

/** A leave type as the screens colour it: the request panel's list. */
export interface LeaveTypeLook {
  readonly key: string;
  readonly name: string;
  readonly colorToken: string;
  readonly icon: string;
}

/* ---------------------------------------------------------------- look -- */

export type Tone =
  'chart-1' | 'chart-2' | 'chart-3' | 'chart-4' | 'chart-5' | 'chart-6' | 'neutral';

/** A leave type's colour as a series tone; anything else is neutral. */
export function chartTone(token: string | undefined): Tone {
  return token !== undefined && /^chart-[1-6]$/.test(token) ? (token as Tone) : 'neutral';
}

/** Time Off's icon names for leave types, as Reach's words for them. */
const LEAVE_ICONS: Record<string, IconName> = {
  sun: 'vacation',
  coffee: 'break',
  thermometer: 'sick',
  baby: 'parental',
  timer: 'overtime',
  'circle-slash': 'unpaid',
  plane: 'travel',
  flag: 'flagged',
};

export function leaveIcon(name: string | undefined): ReactNode {
  return createElement(icons[LEAVE_ICONS[name ?? ''] ?? 'leave'], { 'aria-hidden': true });
}

/** How a leave type looks, or "Off" in grey when the viewer may not see which. */
export function lookOf(
  types: readonly LeaveTypeLook[],
  key: string | null,
): { readonly name: string; readonly tone: Tone; readonly icon: ReactNode } {
  const type = key === null ? undefined : types.find((t) => t.key === key);
  return {
    name: type?.name ?? 'Off',
    tone: chartTone(type?.colorToken),
    icon: leaveIcon(type?.icon),
  };
}

/* --------------------------------------------------------------- dates -- */

/** "11.500" as "11.5": a decimal string, through a float for nothing. */
export const amount = (value: string): string =>
  value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');

/** "5 days", "1 day", "0.5 days". */
export function dayCount(value: string): string {
  const n = amount(value);
  return tr(
    'approvals.words.count_days',
    { one: '{{count}} day', other: '{{count}} days' },
    { count: Number(n) },
  );
}

/** Calendar dates are dates: read and written in UTC, so no zone moves them a day. */
const format = (options: Intl.DateTimeFormatOptions) => dateFormat({ ...options, timeZone: 'UTC' });
export const asDate = (date: string): Date => new Date(`${date}T00:00:00Z`);
export const isoOf = (at: Date): string => at.toISOString().slice(0, 10);

export function addDays(date: string, n: number): string {
  const at = asDate(date);
  at.setUTCDate(at.getUTCDate() + n);
  return isoOf(at);
}

/** Monday is 0. */
export const weekdayOf = (date: string): number => (asDate(date).getUTCDay() + 6) % 7;
export const isWeekend = (date: string): boolean => weekdayOf(date) >= 5;
export const mondayOf = (date: string): string => addDays(date, -weekdayOf(date));
export const daysBetween = (from: string, to: string): number =>
  Math.round((asDate(to).getTime() - asDate(from).getTime()) / 86_400_000);

/** Every date from `from` to `to`, inclusive. */
export function datesIn(from: string, to: string): string[] {
  const out: string[] = [];
  for (let day = from; day <= to; day = addDays(day, 1)) out.push(day);
  return out;
}

/** "Wed 21 Oct". */
export const shortDate = (date: string): string =>
  format({ weekday: 'short', day: 'numeric', month: 'short' }).format(asDate(date));
/** "Wed 21". */
export const dayName = (date: string): string =>
  format({ weekday: 'short', day: 'numeric' }).format(asDate(date));
/** "Wednesday 21 October". */
export const longDate = (date: string): string =>
  format({ weekday: 'long', day: 'numeric', month: 'long' }).format(asDate(date));
/** "21 Oct". */
export const dayMonth = (date: string): string =>
  format({ day: 'numeric', month: 'short' }).format(asDate(date));
/** "October 2026", from "2026-10". */
export const monthName = (month: string): string =>
  format({ month: 'long', year: 'numeric' }).format(asDate(`${month}-01`));

/** "19–23 Oct", "28 Sep – 2 Oct", "9 Oct". */
export function spanLabel(from: string, to: string): string {
  if (from === to) return dayMonth(from);
  return from.slice(0, 7) === to.slice(0, 7)
    ? `${format({ day: 'numeric' }).format(asDate(from))}–${dayMonth(to)}`
    : tr('approvals.words.text_2', '{{dayMonth}} – {{dayMonth2}}', {
        dayMonth: dayMonth(from),
        dayMonth2: dayMonth(to),
      });
}

/** "19, 20, 22, 23 and 26 Oct": days in one list, the month said once where it can be. */
export function daysLabel(dates: readonly string[]): string {
  if (dates.length === 0) return '';
  const sameMonth = dates.every((d) => d.slice(0, 7) === dates[0]?.slice(0, 7));
  const each = dates.map((d) =>
    sameMonth ? format({ day: 'numeric' }).format(asDate(d)) : dayMonth(d),
  );
  const list = each.length === 1 ? (each[0] ?? '') : formatList(each);
  return sameMonth
    ? tr('approvals.words.days_in_month', '{{list}} {{format}}', {
        list,
        format: format({ month: 'short' }).format(asDate(dates[0] ?? '')),
      })
    : list;
}

/** When something was sent, from where the server stood: "Today 08:10", "Sent yesterday". */
export function sentLabel(at: string, now: string, zone = 'Europe/Madrid'): string {
  const local = (iso: string) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: zone, dateStyle: 'short' }).format(new Date(iso));
  const days = daysBetween(local(at), local(now));
  if (days <= 0) {
    const time = dateFormat({
      timeZone: zone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    }).format(new Date(at));
    return tr('approvals.words.today', 'Today {{time}}', { time });
  }
  return days === 1
    ? tr('approvals.words.sent_yesterday', 'Sent yesterday')
    : tr('approvals.words.days_ago', '{{days}} days ago', { days: String(days) });
}

/** The weekday `n` working days after `date`. ponytail: Monday to Friday, until the member's pattern crosses. */
export function workingDaysAfter(date: string, n: number): string {
  let day = date;
  for (let left = n; left > 0;) {
    day = addDays(day, 1);
    if (!isWeekend(day)) left -= 1;
  }
  return day;
}

/* ------------------------------------------------------------ sentences -- */

/** The first name, for a sentence about someone. */
export const firstName = (displayName: string): string => displayName.split(' ')[0] ?? displayName;

export function listOf(parts: readonly string[]): string {
  return parts.length <= 1 ? (parts[0] ?? '') : formatList(parts);
}

/** "Keeps 5 of 7 in every day", from the coverage the domain worked out. */
export function impactOf(coverage: readonly CoverageDay[]): string {
  const counted = coverage.filter((c) => c.checked);
  const worst = counted.toSorted((a, b) => a.in - b.in)[0];
  if (worst === undefined)
    return tr('approvals.suggest.no_team_minimum_on_these_days', 'No team minimum on these days');
  const short = counted.filter((c) => c.below).length;
  return short === 0
    ? tr('approvals.suggest.keeps_of_in_every_day', 'Keeps {{in}} of {{of}} in every day', {
        in: String(worst.in),
        of: String(worst.of),
      })
    : tr(
        'approvals.suggest.of_in_on',
        {
          one: '{{in}} of {{of}} in on {{count}} day',
          other: '{{in}} of {{of}} in on {{count}} days',
        },
        { count: short, in: String(worst.in), of: String(worst.of) },
      );
}

/** "AI", on a line a model wrote and nowhere else. */
export function AiTag(): ReactNode {
  return createElement(Badge, { tone: 'assistant', size: 'sm' }, tr('approvals.decision.ai', 'AI'));
}

/** "Wed 21 for Mon 26": the days a swap gives up, for the days it takes. */
export const swapWords = (swapped: {
  readonly out: readonly string[];
  readonly in: readonly string[];
}): string =>
  tr('approvals.decision.for', '{{listOf}} for {{listOf2}}', {
    listOf: listOf(swapped.out.map(dayName)),
    listOf2: listOf(swapped.in.map(dayName)),
  });

/**
 * A work location as a person would say it. Its name where Time Off holds
 * one; else its key, tidied ("madrid" as "Madrid") when the key is a word,
 * and never shown when it is an identifier nobody could read.
 */
export function placeName(key: string, name?: string | null): string {
  if (name != null && name.trim() !== '') return name;
  if (/^[0-9a-f-]{16,}$/iu.test(key)) return tr('approvals.words.a_location', 'A location');
  return key
    .split(/[-_]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}
