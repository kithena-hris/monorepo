import { AssistantOffer } from '@reach/ui';
import { useEffect, useRef, useState, type JSX } from 'react';

import { t } from './i18n';
import { checkLabel, categoryLabel, day, moneyText, monthName } from './shared';
import type { OverviewData, Row, RunData, RunEmployeeData } from './types';

/**
 * What Kithena would do next on this page, in the assistant's own container
 * at the foot of the window (Reach's `AssistantOffer`), as Time Off's and
 * Performance's are. Never content of the page: the page reads the same with
 * it and without it.
 *
 * One suggestion at a time: what stops the month, what to check, or what the
 * next step is, one line on why, and the one press that opens it. Putting it
 * away brings the next, and what was put away stays away while the browser is
 * open.
 *
 * Every figure and every sentence is Payroll's own, from what the page
 * already holds. No model reads anybody's pay (PRD §11), and nothing here
 * writes: a press opens the screen that asks and confirms.
 */
export interface Suggestion {
  /** Stable for what it is about, so putting it away is remembered. */
  readonly id: string;
  readonly title: string;
  readonly detail?: string;
  /** The press that does it: its word, and the screen it opens. Absent, it is only said. */
  readonly action?: string;
  readonly href?: string;
  /** Instead of `href`, where the press opens something on this page: a dialog that asks. */
  readonly onAction?: () => void;
}

const runPath = (month: string): string => `/payroll/runs/${month}`;

/** "Ben Okafor: no salary", for the first few of a list, then how many more. */
function named(rows: readonly Row[], count: number): string {
  const said = rows
    .slice(0, 2)
    .map((r) => `${r.name}: ${r.checks.map(checkLabel).join(', ').toLowerCase()}`)
    .join(' · ');
  const rest = count - Math.min(2, rows.length);
  return rest <= 0
    ? said
    : t('suggestions.and_more', '{{said}} · and {{count}} more', { said, count: rest });
}

/** Why somebody is paid differently from last month: the biggest reason, in words. */
function reason(row: Row): string | undefined {
  const top = [...(row.change?.reasons ?? [])].sort(
    (a, b) => Math.abs(b.deltaMinor) - Math.abs(a.deltaMinor),
  )[0];
  return top === undefined
    ? undefined
    : t('suggestions.mostly', 'Mostly {{category}}: {{amount}}', {
        category: categoryLabel(top.category).toLowerCase(),
        amount: moneyText(top.deltaMinor, row.currency),
      });
}

/** P1: the next step of the month somebody has to work on. */
export function overviewSuggestions(data: OverviewData): Suggestion[] {
  if (data.empty) return [];
  const { month, period } = data;
  const name = monthName(month);
  const own = data.totals.find((x) => x.currency === data.currency);
  const out: Suggestion[] = [];
  if (period.state === 'open' && data.blocking > 0)
    out.push({
      id: `blocked:${month}:${String(data.blocking)}`,
      title: t(
        'suggestions.blocked',
        {
          one: '{{count}} employee stops {{month}} from being sent',
          other: '{{count}} employees stop {{month}} from being sent',
        },
        { count: data.blocking, month: name },
      ),
      detail: named(data.attention, data.attention.length),
      action: t('suggestions.fix', 'Review them'),
      href: `${runPath(month)}?view=attention`,
    });
  else if (period.state === 'open' && own !== undefined)
    out.push({
      id: `ready:${month}:${String(own.totalMinor)}`,
      title: t('suggestions.ready', '{{month}} can be sent for approval', { month: name }),
      detail: t(
        'suggestions.ready_detail',
        {
          one: '{{amount}} for {{count}} employee, paid on {{date}}.',
          other: '{{amount}} for {{count}} employees, paid on {{date}}.',
        },
        {
          amount: moneyText(own.totalMinor, own.currency),
          count: own.employees,
          date: day(period.payDate),
        },
      ),
      action: t('suggestions.open_run', 'Open the run'),
      href: runPath(month),
    });
  if (period.state === 'in_review' && period.acts.includes('approve'))
    out.push({
      id: `approve:${month}`,
      title: t('suggestions.approve', '{{month}} waits for your approval', { month: name }),
      ...(period.submittedBy === null
        ? {}
        : {
            detail: t('suggestions.sent_by', 'Sent by {{name}}.', { name: period.submittedBy }),
          }),
      action: t('suggestions.open_run', 'Open the run'),
      href: runPath(month),
    });
  if (period.state === 'approved')
    out.push({
      id: `pay:${month}`,
      title: t('suggestions.export', '{{month}} is approved: export it and pay it', {
        month: name,
      }),
      detail: t('suggestions.export_detail', 'Pay date {{date}}. Mark the run as paid after.', {
        date: day(period.payDate),
      }),
      action: t('suggestions.open_run', 'Open the run'),
      href: runPath(month),
    });
  const mover = data.movers[0];
  if (mover?.change !== null && mover?.change !== undefined && period.state !== 'paid') {
    const why = reason(mover);
    out.push({
      id: `mover:${month}:${mover.personId}:${String(mover.change.deltaMinor)}`,
      title: t('suggestions.mover', '{{name}} moved most on last month: {{amount}}', {
        name: mover.name,
        amount: moneyText(mover.change.deltaMinor, mover.currency),
      }),
      ...(why === undefined ? {} : { detail: why }),
      action: t('suggestions.open_month', 'Open their month'),
      href: `${runPath(month)}/${mover.personId}`,
    });
  }
  return out;
}

/** P3: what to look at in a month before it moves on. */
export function runSuggestions(data: RunData, view: string): Suggestion[] {
  const { month, period } = data;
  if (period.state !== 'open') return [];
  const out: Suggestion[] = [];
  const count = (v: string): number => data.views[v] ?? 0;
  if (view !== 'attention' && count('attention') > 0)
    out.push({
      id: `attention:${month}:${String(count('attention'))}`,
      title: t(
        'suggestions.attention',
        {
          one: '{{count}} employee needs a look before this run is sent',
          other: '{{count}} employees need a look before this run is sent',
        },
        { count: count('attention') },
      ),
      ...(data.blocking > 0
        ? {
            detail: t(
              'suggestions.of_which_stop',
              {
                one: '{{count}} of them stops the run from being sent.',
                other: '{{count}} of them stop the run from being sent.',
              },
              { count: data.blocking },
            ),
          }
        : {}),
      action: t('suggestions.show_them', 'Show them'),
      href: `${runPath(month)}?view=attention`,
    });
  const loss = data.allTotals.find((x) => x.lossMinor > 0);
  if (loss !== undefined)
    out.push({
      id: `loss:${month}:${String(loss.lossMinor)}`,
      title: t('suggestions.loss', '{{amount}} was taken off this month for days not worked', {
        amount: moneyText(loss.lossMinor, loss.currency),
      }),
      detail: t(
        'suggestions.loss_detail',
        'Unpaid leave and part months. Each employee’s month shows the days and what one day is worth.',
      ),
    });
  const moved = count('joiners') + count('leavers');
  if (moved > 0 && view !== 'joiners' && view !== 'leavers')
    out.push({
      id: `part:${month}:${String(moved)}`,
      title: t('suggestions.part_months', '{{joined}} joined and {{left}} left this month', {
        joined: count('joiners'),
        left: count('leavers'),
      }),
      detail: t('suggestions.part_months_detail', 'They are paid for the days they were employed.'),
      action: t('suggestions.show_them', 'Show them'),
      href: `${runPath(month)}?view=${count('joiners') > 0 ? 'joiners' : 'leavers'}`,
    });
  return out;
}

/** P4: what is unusual about one employee's month. */
export function employeeSuggestions(data: RunEmployeeData): Suggestion[] {
  const { row, month, time } = data;
  const out: Suggestion[] = [];
  const pay = `/payroll/employees/${row.personId}`;
  if (row.checks.includes('no_salary'))
    out.push({
      id: `no_salary:${row.personId}`,
      title: t('suggestions.no_salary', '{{name}} has no salary for {{month}}', {
        name: row.name,
        month: monthName(month),
      }),
      detail: t(
        'suggestions.no_salary_detail',
        'The run cannot be sent until they have one or are left out.',
      ),
      action: t('suggestions.set_pay', 'Set their pay'),
      href: pay,
    });
  if (row.checks.includes('no_bank'))
    out.push({
      id: `no_bank:${row.personId}`,
      title: t('suggestions.no_bank', '{{name}} has no bank account on file', { name: row.name }),
      detail: t('suggestions.no_bank_detail', 'They will be missing from the payments file.'),
      action: t('suggestions.add_account', 'Add the account'),
      href: pay,
    });
  if (
    time?.sentUnpaidDays !== undefined &&
    time.sentUnpaidDays !== null &&
    Number(time.sentUnpaidDays) !== Number(time.unpaidDays)
  )
    out.push({
      id: `time:${month}:${row.personId}:${time.unpaidDays}`,
      title: t(
        'suggestions.time_differs',
        'Unpaid days entered here differ from Time Off’s: {{entered}} against {{sent}}',
        { entered: Number(time.unpaidDays), sent: Number(time.sentUnpaidDays) },
      ),
      detail: t('suggestions.time_differs_detail', 'What was entered here is what the month uses.'),
    });
  // The page says by how much the month moved; this says why.
  const top = [...(row.change?.reasons ?? [])].sort(
    (a, b) => Math.abs(b.deltaMinor) - Math.abs(a.deltaMinor),
  )[0];
  if (top !== undefined && top.deltaMinor !== 0)
    out.push({
      id: `change:${month}:${row.personId}:${top.category}:${String(top.deltaMinor)}`,
      title: t(
        'suggestions.changed_why',
        'Paid differently from last month, mostly {{category}}: {{amount}}',
        {
          category: categoryLabel(top.category).toLowerCase(),
          amount: moneyText(top.deltaMinor, row.currency),
        },
      ),
    });
  return out;
}

const KEY = 'payroll.suggestions.put-away';

/** The ids put away in this browser session. */
function putAway(): string[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    // No storage, or something else's value under the key: nothing is put away.
    return [];
  }
}

export function Suggestions({
  items,
}: {
  readonly items: readonly Suggestion[];
}): JSX.Element | null {
  // Known once the browser has the page: the server never knows what was put away,
  // and a page drawn inside another (the Inbox's pane) has no window foot of its own.
  const [away, setAway] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (window.self === window.top) setAway(putAway());
  }, []);
  // The suggestion's own link: the button presses it, so the host follows it as it follows any link.
  const link = useRef<HTMLAnchorElement>(null);
  const shown = away === null ? undefined : items.find((s) => !away.includes(s.id));
  if (shown === undefined) return null;
  return (
    <>
      {shown.href === undefined ? null : (
        <a ref={link} href={shown.href} tabIndex={-1} aria-hidden className="sr-only">
          {shown.action}
        </a>
      )}
      <AssistantOffer
        {...(shown.detail === undefined ? {} : { detail: shown.detail })}
        {...(shown.action === undefined ||
        (shown.href === undefined && shown.onAction === undefined)
          ? {}
          : {
              action: shown.action,
              onAction:
                shown.onAction ??
                (() => {
                  link.current?.click();
                }),
            })}
        onDismiss={() => {
          const next = [...putAway().filter((id) => id !== shown.id), shown.id];
          setAway(next);
          try {
            sessionStorage.setItem(KEY, JSON.stringify(next));
          } catch {
            // Private windows and blocked storage: put away until the page is left.
          }
        }}
        // Clear of the tab bar under a finger.
        className="touch:bottom-24"
      >
        {shown.title}
      </AssistantOffer>
    </>
  );
}
