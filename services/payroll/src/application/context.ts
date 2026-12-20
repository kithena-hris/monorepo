import { PayrollActivityRecorded, type CalendarDate, type Instant } from '@kithena/contracts';
import {
  err,
  failure,
  ok,
  type DomainFailure,
  type PendingEvent,
  type Result,
} from '@kithena/domain-kit';

import { monthOf, type Month } from '../domain/calendar.js';
import { catalogue, STARTER_ITEMS, type PayItem } from '../domain/items.js';
import type { ProrationRule } from '../domain/pay.js';
import type { Actor, PayDayRule } from '../domain/period.js';
import type { Caller, Deps, Employee, Tx } from './ports.js';

/**
 * What every use case starts from (PAY-020): who is asking, today, the
 * company's settings and the envelope its events share. Onboarding's shape.
 *
 * Roles (PRD §2): an administrator of `module.payroll`; and the people the
 * settings name as preparers and approvers. Nobody else sees anything.
 */

export interface Settings {
  /** The currency a row with no compensation is shown in. */
  readonly currency: string;
  readonly proration: ProrationRule;
  readonly overtimeMultiplier: string;
  readonly payDay: PayDayRule;
  /** A row whose total moved more than this against last month is flagged. */
  readonly thresholdPct: number;
  readonly secondApprover: boolean;
  /** Person ids. */
  readonly preparers: readonly string[];
  readonly approvers: readonly string[];
  /** How a CSV is written: `comma` with a decimal point, `semicolon` with a decimal comma. */
  readonly csv: 'comma' | 'semicolon';
}

export const DEFAULTS: Settings = {
  currency: 'EUR',
  proration: 'calendar_days',
  overtimeMultiplier: '1',
  payDay: { kind: 'last_working_day' },
  thresholdPct: 10,
  secondApprover: false,
  preparers: [],
  approvers: [],
  csv: 'comma',
};

export async function settingsOf(tx: Tx): Promise<Settings> {
  return { ...DEFAULTS, ...((await tx.settings.get('settings')) as Partial<Settings> | null) };
}

export async function itemsOf(tx: Tx): Promise<PayItem[]> {
  return catalogue(((await tx.settings.get('items')) as PayItem[] | null) ?? STARTER_ITEMS);
}

export interface Ctx {
  readonly deps: Deps;
  readonly tx: Tx;
  readonly caller: Caller;
  readonly actor: Actor;
  readonly me: Employee | null;
  readonly settings: Settings;
  readonly today: CalendarDate;
  readonly month: Month;
  readonly at: Instant;
}

export async function contextOf(deps: Deps, tx: Tx, caller: Caller): Promise<Ctx> {
  const settings = await settingsOf(tx);
  const me = caller.personId === null ? null : await tx.employees.get(caller.personId);
  const admin = caller.accountId !== 'system' && (await tx.admins.has(caller.accountId));
  const person = caller.personId ?? '';
  const today = deps.clock.date('UTC');
  return {
    deps,
    tx,
    caller,
    me,
    settings,
    actor: {
      accountId: caller.accountId,
      admin,
      preparer: settings.preparers.includes(person),
      approver: settings.approvers.includes(person),
    },
    today,
    month: monthOf(today),
    at: deps.clock.instant(),
  };
}

export function event(
  ctx: Pick<Ctx, 'deps' | 'caller' | 'at' | 'today'>,
  name: string,
  aggregate: { type: string; id: string },
  payload: unknown,
  effectiveFrom?: CalendarDate,
): PendingEvent {
  return {
    eventId: ctx.deps.newId(),
    eventName: name,
    eventVersion: 1,
    tenantId: ctx.caller.tenantId,
    occurredAt: ctx.at,
    effectiveFrom: effectiveFrom ?? ctx.today,
    aggregate: { ...aggregate, version: 0 },
    actor:
      ctx.caller.accountId === 'system'
        ? { kind: 'system', process: 'payroll' }
        : { kind: 'user', userId: ctx.caller.accountId },
    correlationId: ctx.caller.correlationId,
    causationId: null,
    payload,
  };
}

/** A line of the activity log beyond the route's own: who a write was about, and why. */
export function activity(
  ctx: Ctx,
  entry: {
    readonly action: string;
    readonly subjectKind: string;
    readonly subjectId: string;
    readonly subjectLabel: string | null;
    readonly reason?: string | null;
    readonly detail?: string | null;
  },
): Promise<void> {
  return ctx.tx.outbox.publish([
    event(
      ctx,
      PayrollActivityRecorded.name,
      { type: 'activity', id: ctx.deps.newId() },
      {
        area: 'records',
        action: entry.action,
        detail: entry.detail ?? null,
        subjectKind: entry.subjectKind,
        subjectId: entry.subjectId,
        subjectLabel: entry.subjectLabel,
        reason: entry.reason ?? null,
        outcome: 'done',
        via: 'App',
        ai: false,
      },
    ),
  ]);
}

export const notFound = (what = 'that'): DomainFailure => failure('NOT_FOUND', `No such ${what}`);
export const forbidden = (message = 'You cannot do this'): DomainFailure =>
  failure('FORBIDDEN', message);
export const invalid = (message: string, path?: readonly string[]): DomainFailure =>
  failure('INVALID', message, path);

const inPayroll = (a: Actor): boolean => a.admin || a.preparer || a.approver;

/** Anybody with a part in payroll: every screen. */
export const staff = (ctx: Ctx): Result<true> =>
  inPayroll(ctx.actor) ? ok(true) : err(forbidden('Payroll is open to the people who run it'));

/** Who prepares a run: its inputs and its employees. */
export const preparer = (ctx: Ctx): Result<true> =>
  ctx.actor.admin || ctx.actor.preparer
    ? ok(true)
    : err(forbidden('Only somebody who prepares payroll can change this'));

export const adminOnly = (ctx: Ctx): Result<true> =>
  ctx.actor.admin ? ok(true) : err(forbidden('Only a payroll administrator can do this'));
