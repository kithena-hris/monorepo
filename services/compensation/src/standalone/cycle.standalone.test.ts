import { describe, it } from 'vitest';

import { kept, telling } from '../application/kept.js';
import { memoryUnitOfWork } from '../testing/memory.js';
import { aReviewCycle } from '../testing/scenario.js';

/**
 * A review cycle from its set-up to pay that changed (CMP-033), with People,
 * Performance and Payroll absent: every sibling is aliased to a file that
 * throws, and their events arrive as data.
 */
describe('Compensation alone: a review cycle', () => {
  it('proposes inside a budget, approves up the chain, applies and takes a request', async () => {
    const uow = memoryUnitOfWork();
    await aReviewCycle({
      uow,
      events: (tenantId) =>
        Promise.resolve(
          uow
            .events(tenantId as never)
            .map((e) => ({ eventName: e.eventName, payload: e.payload })),
        ),
    });
  });

  it('comes to the same with everybody’s rows kept between reads', async () => {
    const memory = memoryUnitOfWork();
    const answers = kept();
    await aReviewCycle({
      uow: telling(memory, answers.wrote),
      kept: answers,
      events: (tenantId) =>
        Promise.resolve(
          memory
            .events(tenantId as never)
            .map((e) => ({ eventName: e.eventName, payload: e.payload })),
        ),
    });
  });
});
