import { ok, type Result } from '@kithena/domain-kit';
import {
  ASSISTANT_LIMITS,
  PayrollAttention,
  PayrollChanges,
  PayrollRuns,
  payrollCapabilities,
  type CapabilityInput,
  type ItemsResult,
  type RuntimeCatalogue,
} from '@kithena/contracts';

import type { Month } from '../domain/calendar.js';
import { ATTENTION, type Check } from '../domain/checks.js';
import type { ItemCategory } from '../domain/items.js';
import type { PeriodState } from '../domain/period.js';
import { inView, sortRows, type Row } from '../domain/table.js';
import { staff, type Ctx } from './context.js';
import { runsScreen, workingMonth } from './runs.js';
import { monthList } from './world.js';

/**
 * Payroll's capabilities for the assistant (PRD §11), each a read of what the
 * asker's own Payroll screens show them, and only for the people who run
 * payroll. Where a month stands and who needs a look, in words; never an
 * amount, a rate or a bank account, since an answer may be read in a chat app.
 */

export const capabilityCatalogue = (): RuntimeCatalogue => ({
  module: 'payroll',
  serves: payrollCapabilities.map((c) => ({ name: c.name, version: c.version })),
  fields: {},
  metrics: [],
  leaveTypes: [],
  chatNamesPrivateLeave: false,
  denied: [],
});

const STATE: Readonly<Record<PeriodState, string>> = {
  open: 'open',
  in_review: 'waiting for approval',
  approved: 'approved, not paid yet',
  paid: 'paid',
};

const CHECK: Readonly<Record<Check, string>> = {
  no_salary: 'no salary',
  no_hours: 'no hours entered',
  negative: 'the total is below zero',
  no_bank: 'no bank account',
  no_number: 'no personnel number',
  moved: 'moved a lot on last month',
  joined: 'joined this month',
  left: 'left this month',
  salary_changed: 'salary changed',
  unpaid_leave: 'unpaid leave',
  retro: 'back pay for an earlier month',
};

const CATEGORY: Readonly<Record<ItemCategory, string>> = {
  salary: 'salary',
  bonus: 'bonus',
  commission: 'commission',
  overtime: 'overtime',
  allowance: 'allowances',
  reimbursement: 'reimbursements',
  unpaid_leave: 'unpaid leave',
  retro: 'back pay',
  other: 'other pay',
};

const MONTH = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthName = (month: Month): string => MONTH.format(new Date(`${month}-01T00:00:00Z`));

type Item = ItemsResult['items'][number];
const line = (text: string): string => text.slice(0, 200);
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Why a row is in "what changed": that they joined or left, or the kinds of pay that moved. */
export function changeOf(row: Row): string | null {
  const said: string[] = [];
  if (row.checks.includes('joined')) said.push(CHECK.joined);
  if (row.checks.includes('left')) said.push(CHECK.left);
  const moved = (row.change?.reasons ?? [])
    .filter((r) => r.deltaMinor !== 0)
    .slice(0, 3)
    .map((r) => CATEGORY[r.category]);
  if (moved.length > 0) said.push(`paid differently: ${moved.join(', ')}`);
  return said.length === 0 ? null : sentence(said.join(' · '));
}

/** One capability, as the asker: items and how many there are in all. */
export async function answer(
  ctx: Ctx,
  name: string,
  input: CapabilityInput,
): Promise<Result<ItemsResult>> {
  const may = staff(ctx);
  if (!may.ok) return may;
  const limit = input.limit ?? ASSISTANT_LIMITS.listed;
  let items: Item[] = [];
  if (name === PayrollRuns.name) {
    const runs = await runsScreen(ctx);
    if (!runs.ok) return runs;
    const { rows } = runs.value as {
      rows: readonly {
        month: Month;
        state: PeriodState;
        started: boolean;
        payDate: string;
        summary: readonly { employees: number }[] | null;
        attention: number | null;
      }[];
    };
    items = rows
      .filter((r) => r.started || r.month === ctx.month)
      .slice(0, 6)
      .map((r) => {
        const employees = (r.summary ?? []).reduce((n, s) => n + s.employees, 0);
        return {
          name: monthName(r.month),
          label: line(
            [
              sentence(STATE[r.state]),
              `pay date ${r.payDate}`,
              ...(r.summary === null ? [] : [`${String(employees)} employees`]),
              ...(r.attention === null || r.attention === 0
                ? []
                : [`${String(r.attention)} need a look`]),
            ].join(' · '),
          ),
        };
      });
  } else {
    const view = await monthList(ctx, await workingMonth(ctx));
    const rows = sortRows(view.rows, 'name', 'asc');
    if (name === PayrollAttention.name)
      items = rows
        .filter((r) => inView(r, 'attention'))
        .map((r) => ({
          name: r.name,
          label: line(
            sentence(
              r.checks
                .filter((c) => ATTENTION.includes(c))
                .map((c) => CHECK[c])
                .join(', '),
            ),
          ),
        }));
    else if (name === PayrollChanges.name)
      items = rows.flatMap((r) => {
        const label = changeOf(r);
        return label === null ? [] : [{ name: r.name, label: line(label) }];
      });
  }
  return ok({ kind: 'items', items: items.slice(0, limit), total: items.length });
}
