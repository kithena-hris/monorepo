import * as z from 'zod';

import { asInternal, asPublic, policy } from '../classification.js';
import { defineEvent } from '../event.js';
import { activityRecorded } from './activity.js';

/**
 * Payroll's events (Payroll PRD §6). No payload carries an amount, a name or
 * an account: a month is named by its id and its `YYYY-MM`, and what it holds
 * stays in the module, read through its API by whoever may. The checksum says
 * whether two readers hold the same frozen month, and nothing about it.
 */

/** A calendar month, `2026-12`. */
export const PayrollMonth = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])$/u)
  .register(policy, asPublic());
export type PayrollMonth = z.infer<typeof PayrollMonth>;

export const PAY_PERIOD_STATES = ['open', 'in_review', 'approved', 'paid'] as const;
export const PayPeriodState = z.enum(PAY_PERIOD_STATES).register(policy, asPublic());
export type PayPeriodState = z.infer<typeof PayPeriodState>;

const periodId = () => z.uuid().register(policy, asPublic());

export const PayPeriodStateChanged = defineEvent(
  'payroll.period.state_changed',
  1,
  z.object({
    periodId: periodId(),
    month: PayrollMonth,
    previous: PayPeriodState,
    next: PayPeriodState,
  }),
);

/** A month frozen: every row is final from here, and a provider may read it. */
export const PayPeriodApproved = defineEvent(
  'payroll.period.approved',
  1,
  z.object({
    periodId: periodId(),
    month: PayrollMonth,
    employees: z.int().nonnegative().register(policy, asInternal()),
    /** SHA-256 of the frozen rows. */
    checksum: z
      .string()
      .regex(/^[0-9a-f]{64}$/u)
      .register(policy, asPublic()),
  }),
);

/** Every act in Payroll, in words, for the company's activity log (`docs/audit.md`). */
export const PayrollActivityRecorded = activityRecorded('payroll');

export const payrollEvents = [
  PayrollActivityRecorded,
  PayPeriodStateChanged,
  PayPeriodApproved,
] as const;
