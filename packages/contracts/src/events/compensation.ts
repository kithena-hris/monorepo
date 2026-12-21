import * as z from 'zod';

import { asInternal, asPublic, policy } from '../classification.js';
import { defineEvent } from '../event.js';
import { Money, PersonId } from '../primitives.js';
import { activityRecorded } from './activity.js';

/**
 * Compensation's events (Compensation PRD §6).
 *
 * Two carry an amount, because Payroll pays from them: a base pay that
 * changed and a one-time award. Each is `Money` in minor units, classified
 * financial, and effective-dated on the envelope: a raise applied on the 15th
 * from the 1st carries both days, and Payroll owes the difference. A cycle's
 * own events name it by id and say nothing of anybody's pay.
 */

/** What an amount is quoted per. */
export const PAY_BASES = ['year', 'month', 'hour'] as const;
export const PayBasis = z.enum(PAY_BASES).register(policy, asInternal());
export type PayBasis = z.infer<typeof PayBasis>;

/** Why somebody's pay changed: a closed set, because it is filtered and counted. */
export const PAY_CHANGE_REASONS = [
  'hire',
  'merit',
  'promotion',
  'market',
  'correction',
  'other',
] as const;
export const PayChangeReason = z.enum(PAY_CHANGE_REASONS).register(policy, asInternal());
export type PayChangeReason = z.infer<typeof PayChangeReason>;

export const COMPENSATION_CYCLE_STATES = [
  'draft',
  'open',
  'review',
  'approved',
  'applied',
  'cancelled',
] as const;
export const CompensationCycleState = z
  .enum(COMPENSATION_CYCLE_STATES)
  .register(policy, asPublic());
export type CompensationCycleState = z.infer<typeof CompensationCycleState>;

const id = () => z.uuid().register(policy, asPublic());

/**
 * Somebody's base pay from the envelope's `effectiveFrom`. `supersedes` is
 * the event this one corrects: the same day, a different amount.
 */
export const SalaryChanged = defineEvent(
  'compensation.salary.changed',
  1,
  z.object({
    personId: PersonId,
    amount: Money,
    previousAmount: Money.nullable(),
    basis: PayBasis,
    /** Hours a week, as a decimal string; what turns an hourly rate into a year. */
    weeklyHours: z
      .string()
      .regex(/^\d{1,3}(\.\d{1,2})?$/u)
      .nullable()
      .register(policy, asInternal()),
    reason: PayChangeReason,
    /** The review cycle it was decided in; null for a change outside one. */
    cycleId: id().nullable(),
    supersedes: id().nullable(),
  }),
);

/** A one-time payment on the envelope's `effectiveFrom`: a spot bonus, a signing bonus. */
export const AwardGranted = defineEvent(
  'compensation.award.granted',
  1,
  z.object({
    awardId: id(),
    personId: PersonId,
    amount: Money,
    /** The company's name for the component, as a payroll line would say it. */
    label: z.string().min(1).max(120).register(policy, asInternal()),
    cycleId: id().nullable(),
  }),
);

/** An award taken back before it was paid. */
export const AwardRevoked = defineEvent(
  'compensation.award.revoked',
  1,
  z.object({ awardId: id(), personId: PersonId }),
);

export const CompensationCycleStateChanged = defineEvent(
  'compensation.cycle.state_changed',
  1,
  z.object({
    cycleId: id(),
    previous: CompensationCycleState.nullable(),
    next: CompensationCycleState,
    /** How many people the cycle holds. */
    people: z.int().nonnegative().register(policy, asInternal()),
  }),
);

/** Every act in Compensation, in words, for the company's activity log (`docs/audit.md`). */
export const CompensationActivityRecorded = activityRecorded('compensation');

export const compensationEvents = [
  CompensationActivityRecorded,
  SalaryChanged,
  AwardGranted,
  AwardRevoked,
  CompensationCycleStateChanged,
] as const;
