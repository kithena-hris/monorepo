import { err, failure, ok, type Result } from '@kithena/domain-kit';

import { addDays, daysIn, lastDay, type Day, type Month } from './calendar.js';
import type { Statement } from './pay.js';

/**
 * A month's life (PRD §6): open, in review, approved, paid; and who may move
 * it. Pure: the caller says who is acting and when.
 */

export type PeriodState = 'open' | 'in_review' | 'approved' | 'paid';

export interface Period {
  readonly id: string;
  readonly month: Month;
  readonly state: PeriodState;
  readonly payDate: Day;
  readonly submittedBy: string | null;
  readonly submittedAt: string | null;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  readonly paidOn: Day | null;
  /** SHA-256 of the frozen rows, from approval on. */
  readonly checksum: string | null;
  /** Why it was last sent back or reopened. */
  readonly reason: string | null;
}

export type Act = 'submit' | 'approve' | 'send_back' | 'mark_paid' | 'reopen';

export interface Actor {
  readonly accountId: string;
  readonly admin: boolean;
  readonly preparer: boolean;
  readonly approver: boolean;
}

const FROM: Readonly<Record<Act, PeriodState>> = {
  submit: 'open',
  approve: 'in_review',
  send_back: 'in_review',
  mark_paid: 'approved',
  reopen: 'approved',
};

const may = (act: Act, actor: Actor): boolean =>
  actor.admin ||
  (act === 'submit' && actor.preparer) ||
  ((act === 'approve' || act === 'send_back') && actor.approver) ||
  (act === 'mark_paid' && (actor.preparer || actor.approver));

/** What this person can do to the month as it stands: the buttons a screen shows. */
export function acts(period: Period, actor: Actor, secondApprover: boolean): Act[] {
  return (Object.keys(FROM) as Act[]).filter(
    (act) =>
      FROM[act] === period.state &&
      may(act, actor) &&
      !(act === 'approve' && secondApprover && period.submittedBy === actor.accountId),
  );
}

export function move(
  period: Period,
  act: Act,
  actor: Actor,
  input: {
    /** Rows with a check that stops a month being sent. */
    readonly blocking: number;
    readonly secondApprover: boolean;
    readonly at: string;
    readonly reason?: string | undefined;
    readonly paidOn?: Day | undefined;
  },
): Result<Period> {
  if (!may(act, actor)) return err(failure('FORBIDDEN', 'You cannot do this to a pay run'));
  if (FROM[act] !== period.state)
    return err(
      failure(
        'CONFLICT',
        `A pay run that is ${period.state.replace('_', ' ')} cannot take that step`,
      ),
    );
  const reason = input.reason?.trim() ?? '';
  switch (act) {
    case 'submit':
    case 'approve':
      if (input.blocking > 0)
        return err(
          failure(
            'BLOCKED',
            'Some people cannot be paid as the run stands: give them a salary or hours, or leave them out',
          ),
        );
      if (act === 'submit')
        return ok({
          ...period,
          state: 'in_review',
          submittedBy: actor.accountId,
          submittedAt: input.at,
          reason: null,
        });
      if (input.secondApprover && period.submittedBy === actor.accountId)
        return err(
          failure('SECOND_PERSON', 'Somebody other than the person who sent it approves it'),
        );
      return ok({
        ...period,
        state: 'approved',
        approvedBy: actor.accountId,
        approvedAt: input.at,
      });
    case 'send_back':
      if (reason === '') return err(failure('REASON_REQUIRED', 'Say why it is going back'));
      return ok({ ...period, state: 'open', submittedBy: null, submittedAt: null, reason });
    case 'mark_paid':
      return ok({ ...period, state: 'paid', paidOn: input.paidOn ?? period.payDate });
    case 'reopen':
      if (reason === '') return err(failure('REASON_REQUIRED', 'Say why it is being reopened'));
      return ok({
        ...period,
        state: 'open',
        submittedBy: null,
        submittedAt: null,
        approvedBy: null,
        approvedAt: null,
        checksum: null,
        reason,
      });
  }
}

export type PayDayRule =
  { readonly kind: 'day'; readonly day: number } | { readonly kind: 'last_working_day' };

const weekday = (day: Day): number => new Date(`${day}T00:00:00Z`).getUTCDay();

/** Pay day in a month: the day asked for, or the working day before a weekend. */
export function payDay(month: Month, rule: PayDayRule): Day {
  let day =
    rule.kind === 'last_working_day'
      ? lastDay(month)
      : `${month}-${String(Math.min(Math.max(1, rule.day), daysIn(month))).padStart(2, '0')}`;
  while (weekday(day) === 0 || weekday(day) === 6) day = addDays(day, -1);
  return day;
}

const stable = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(stable)
    : value !== null && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value as Record<string, unknown>)
            .sort(([a], [b]) => a.localeCompare(b))
            .map(([k, v]) => [k, stable(v)]),
        )
      : value;

/** The frozen rows as one text, the same whatever order they were read in: what the checksum is of. */
export const canonical = (statements: readonly Statement[]): string =>
  JSON.stringify(stable([...statements].sort((a, b) => a.personId.localeCompare(b.personId))));
