import { CompensationActivityRecorded, type CalendarDate, type Instant } from '@kithena/contracts';
import {
  err,
  failure,
  ok,
  type DomainFailure,
  type PendingEvent,
  type Result,
} from '@kithena/domain-kit';

import type { Who } from '../domain/cycle.js';
import { STARTER_COMPONENTS, THIRDS, type ComponentType, type Cuts } from '../domain/pay.js';
import type { Caller, Deps, Employee, Tx } from './ports.js';

/**
 * What every use case starts from (CMP-020): who is asking, today, the
 * company's settings and the envelope its events share. Payroll's shape.
 *
 * Roles (PRD §2): an administrator of `module.compensation`; a partner the
 * settings name; a manager, who is whoever has people under them; and an
 * employee, for their own pay. The first two are the **office**.
 */

export interface Settings {
  /** The currency a new amount starts in. */
  readonly currency: string;
  /** The hours a week an hourly rate is a year of, unless the person's own are given. */
  readonly weeklyHours: string;
  /** Person ids. */
  readonly partners: readonly string[];
  /** Managers see the pay of the people under them outside a cycle too. */
  readonly managersSeeTeam: boolean;
  readonly employeesSeeOwn: boolean;
  /** Where the score scale is cut into low, middle and high, in percent of its width. */
  readonly cuts: Cuts;
  /** How a CSV is written: `comma` with a decimal point, `semicolon` with a decimal comma. */
  readonly csv: 'comma' | 'semicolon';
}

export const DEFAULTS: Settings = {
  currency: 'EUR',
  weeklyHours: '40',
  partners: [],
  managersSeeTeam: false,
  employeesSeeOwn: true,
  cuts: THIRDS,
  csv: 'comma',
};

export async function settingsOf(tx: Tx): Promise<Settings> {
  return { ...DEFAULTS, ...((await tx.settings.get('settings')) as Partial<Settings> | null) };
}

export async function componentsOf(tx: Tx): Promise<ComponentType[]> {
  return [
    ...(((await tx.settings.get('components')) as ComponentType[] | null) ?? STARTER_COMPONENTS),
  ];
}

export interface Actor extends Who {
  readonly admin: boolean;
  readonly partner: boolean;
}

export interface Ctx {
  readonly deps: Deps;
  readonly tx: Tx;
  readonly caller: Caller;
  readonly actor: Actor;
  readonly me: Employee | null;
  readonly settings: Settings;
  readonly today: CalendarDate;
  readonly at: Instant;
}

export async function contextOf(deps: Deps, tx: Tx, caller: Caller): Promise<Ctx> {
  const settings = await settingsOf(tx);
  const me = caller.personId === null ? null : await tx.employees.get(caller.personId);
  const admin = caller.accountId !== 'system' && (await tx.admins.has(caller.accountId));
  const partner = caller.personId !== null && settings.partners.includes(caller.personId);
  return {
    deps,
    tx,
    caller,
    me,
    settings,
    actor: {
      accountId: caller.accountId,
      personId: caller.personId,
      admin,
      partner,
      office: admin || partner,
    },
    today: deps.clock.date('UTC'),
    at: deps.clock.instant(),
  };
}

export function event(
  ctx: Pick<Ctx, 'deps' | 'caller' | 'at' | 'today'>,
  name: string,
  aggregate: { type: string; id: string },
  payload: unknown,
  effectiveFrom?: string,
  eventId?: string,
): PendingEvent {
  return {
    eventId: eventId ?? ctx.deps.newId(),
    eventName: name,
    eventVersion: 1,
    tenantId: ctx.caller.tenantId,
    occurredAt: ctx.at,
    effectiveFrom: (effectiveFrom ?? ctx.today) as CalendarDate,
    aggregate: { ...aggregate, version: 0 },
    actor:
      ctx.caller.accountId === 'system'
        ? { kind: 'system', process: 'compensation' }
        : { kind: 'user', userId: ctx.caller.accountId },
    correlationId: ctx.caller.correlationId,
    causationId: null,
    payload,
  };
}

/** A line of the activity log: what was done, to whom, and why. Words and ids, never an amount. */
export function activity(
  ctx: Ctx,
  entry: {
    readonly action: string;
    readonly subjectKind: string;
    readonly subjectId: string;
    readonly subjectLabel: string | null;
    readonly area?: 'records' | 'settings';
    readonly reason?: string | null;
    readonly detail?: string | null;
  },
): Promise<void> {
  return ctx.tx.outbox.publish([
    event(
      ctx,
      CompensationActivityRecorded.name,
      { type: 'activity', id: ctx.deps.newId() },
      {
        area: entry.area ?? 'records',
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

/** An administrator or a partner: everybody's pay, every cycle. */
export const office = (ctx: Ctx): Result<true> =>
  ctx.actor.office ? ok(true) : err(forbidden('Only the people who run compensation can do this'));

export const adminOnly = (ctx: Ctx): Result<true> =>
  ctx.actor.admin ? ok(true) : err(forbidden('Only a compensation administrator can do this'));
