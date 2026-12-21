import { describe, it } from 'vitest';

import { kept, telling } from '../application/kept.js';
import { memoryUnitOfWork } from '../testing/memory.js';
import { decemberToJanuary } from '../testing/scenario.js';

/**
 * A month from its inputs to its files (PAY-031), with People and Time Off
 * absent: every sibling is aliased to a file that throws, and their events
 * arrive as data.
 */
describe('Payroll alone: December to January', () => {
  it('computes, approves, exports and pays back a raise', async () => {
    const uow = memoryUnitOfWork();
    await decemberToJanuary({
      uow,
      events: (tenantId) =>
        Promise.resolve(
          uow
            .events(tenantId as never)
            .map((e) => ({ eventName: e.eventName, payload: e.payload })),
        ),
    });
  });

  it('comes to the same with a month’s rows kept between reads', async () => {
    const memory = memoryUnitOfWork();
    const answers = kept();
    await decemberToJanuary({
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
