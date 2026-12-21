import { ok, type Result } from '@kithena/domain-kit';
import {
  ASSISTANT_LIMITS,
  CompensationAttention,
  CompensationCycles,
  CompensationWaiting,
  compensationCapabilities,
  type CapabilityInput,
  type ItemsResult,
  type RuntimeCatalogue,
} from '@kithena/contracts';

import type { CycleState } from '../domain/cycle.js';
import type { Check } from '../domain/table.js';
import type { Ctx } from './context.js';
import { cyclesScreen, tasksScreen, type Task } from './cycles.js';
import { visible } from './people.js';
import { worldOf } from './world.js';

/**
 * Compensation's capabilities for the assistant (PRD §10), each a read of
 * what the asker's own Compensation screens show them. Where a cycle stands,
 * who needs a look and what waits, in words; never an amount, a band's
 * figures, a raise or a budget, since an answer may be read in a chat app.
 */

export const capabilityCatalogue = (): RuntimeCatalogue => ({
  module: 'compensation',
  serves: compensationCapabilities.map((c) => ({ name: c.name, version: c.version })),
  fields: {},
  metrics: [],
  leaveTypes: [],
  chatNamesPrivateLeave: false,
  denied: [],
});

const STATE: Readonly<Record<CycleState, string>> = {
  draft: 'being set up',
  open: 'open to proposals',
  review: 'in review',
  approved: 'approved, not applied yet',
  applied: 'applied',
  cancelled: 'cancelled',
};

const CHECK: Readonly<Record<Check, string>> = {
  no_pay: 'no pay recorded',
  no_hours: 'an hourly rate with no hours a week',
  no_grade: 'no grade',
  no_band: 'no pay band for their grade',
  below_band: 'paid below their band',
  above_band: 'paid above their band',
};

type Item = ItemsResult['items'][number];
const line = (text: string): string => text.slice(0, 200);
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const people = (n: number): string => `${String(n)} ${n === 1 ? 'person' : 'people'}`;

function taskOf(t: Task): Item {
  const due = t.due === null ? [] : [`due ${t.due}`];
  switch (t.kind) {
    case 'approve_cycle':
      return {
        name: t.cycle ?? 'A cycle',
        label: line([`Proposals to approve for ${people(t.count)}`, ...due].join(' · ')),
      };
    case 'approve_request':
      return { name: t.person ?? 'Somebody', label: 'A pay change request to approve' };
    case 'propose':
      return {
        name: t.cycle ?? 'A cycle',
        label: line([`Proposals to write for ${people(t.count)}`, ...due].join(' · ')),
      };
    case 'returned':
      return {
        name: t.cycle ?? t.person ?? 'A proposal',
        label: line(
          t.cycle === null
            ? 'Your request was sent back'
            : `Proposals sent back to you for ${people(t.count)}`,
        ),
      };
  }
}

/** One capability, as the asker: items and how many there are in all. */
export async function answer(
  ctx: Ctx,
  name: string,
  input: CapabilityInput,
): Promise<Result<ItemsResult>> {
  const limit = input.limit ?? ASSISTANT_LIMITS.listed;
  let items: Item[] = [];
  if (name === CompensationCycles.name) {
    const seen = await cyclesScreen(ctx);
    if (!seen.ok) return seen;
    const { cycles } = seen.value as {
      cycles: readonly {
        name: string;
        state: CycleState;
        effectiveFrom: string;
        dueOn: string | null;
        waiting: number;
      }[];
    };
    items = cycles
      .filter((c) => c.state !== 'cancelled')
      .map((c) => ({
        name: c.name,
        label: line(
          [
            sentence(STATE[c.state]),
            `takes effect ${c.effectiveFrom}`,
            ...(c.dueOn === null || c.state !== 'open' ? [] : [`proposals due ${c.dueOn}`]),
            ...(c.waiting === 0 ? [] : [`${String(c.waiting)} waiting for a decision`]),
          ].join(' · '),
        ),
      }));
  } else if (name === CompensationAttention.name) {
    const w = await worldOf(ctx);
    items = visible(ctx, w)
      .filter((r) => !r.excluded && r.checks.length > 0)
      .map((r) => ({
        name: r.name,
        label: line(sentence(r.checks.map((c) => CHECK[c]).join(', '))),
      }));
  } else if (name === CompensationWaiting.name) {
    const tasks = await tasksScreen(ctx);
    if (!tasks.ok) return tasks;
    items = tasks.value.tasks.map(taskOf);
  }
  return ok({ kind: 'items', items: items.slice(0, limit), total: items.length });
}
