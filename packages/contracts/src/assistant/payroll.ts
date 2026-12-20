import { capability } from './capability.js';

/**
 * Payroll's capabilities (Payroll PRD §11; assistant PRD §8.6): where a pay
 * run stands and who needs a look before it is sent, read as the asker in
 * Payroll's own access rules, so only the people who run payroll are answered.
 * Never an amount: not what anybody is paid, nor what a month comes to. The
 * assistant can say a month is waiting for approval, not what is in it.
 */

/** The recent pay runs: each month's state, its pay date and how many it pays. */
export const PayrollRuns = capability({
  name: 'payroll.runs',
  version: 1,
  module: 'payroll',
  about: 'Recent pay runs: whether each is open, in review, approved or paid, and its pay date.',
  accepts: {},
  output: 'items',
});

/** Who needs a look before the month in hand is sent, and why. */
export const PayrollAttention = capability({
  name: 'payroll.attention',
  version: 1,
  module: 'payroll',
  about:
    'Employees who need a look before the current pay run is sent, and why: no salary, no bank account, no personnel number.',
  accepts: {},
  output: 'items',
});

/** Who joined, left or is paid differently in the month in hand, and the kind of pay that moved. */
export const PayrollChanges = capability({
  name: 'payroll.changes',
  version: 1,
  module: 'payroll',
  about:
    'Who joined, left or is paid differently from last month in the current pay run, and which kind of pay changed.',
  accepts: {},
  output: 'items',
});

export const payrollCapabilities = [PayrollRuns, PayrollAttention, PayrollChanges] as const;
