import type { Kept, Tx, UnitOfWork } from './ports.js';

/**
 * What a read worked out, kept until the company's data is next written
 * (PAY-020): a month's rows are computed from every employee, and a reader
 * scrolling a list asks for them a page at a time.
 *
 * A company has a revision, moved on by every transaction that wrote
 * (`telling`, around the unit of work). An answer is kept under the revision its
 * read began at, so one worked out while a write landed is never served
 * again: at worst it is made twice.
 *
 * ponytail: the revision lives in this process, which is the only one that
 * writes Payroll's tables. A second copy of the service needs it in the
 * database, moved on by a trigger on those tables.
 */

/** `room` answers at most, the least recently read dropped first: a month's rows are megabytes. */
export function kept(room = 2): Kept {
  const revision = new Map<string, number>();
  const held = new Map<string, { readonly at: number; readonly value: unknown }>();
  return {
    async of<T>(tenantId: string, key: string, make: () => Promise<T>): Promise<T> {
      const at = revision.get(tenantId) ?? 0;
      const place = `${tenantId}:${key}`;
      const hit = held.get(place);
      held.delete(place);
      const entry = hit?.at === at ? hit : { at, value: await make() };
      // Put back last: a map keeps the order things were put in, so the first is the oldest.
      held.set(place, entry);
      for (const oldest of held.keys()) {
        if (held.size <= room) break;
        held.delete(oldest);
      }
      return entry.value as T;
    },
    wrote(tenantId) {
      revision.set(tenantId, (revision.get(tenantId) ?? 0) + 1);
    },
  };
}

/** A store's reads by their names; anything else is taken for a write, a new method included. */
const READS = /^(?:get|list|has|by|between|for)/u;

/** The stores again, telling `wrote` the first time and every time one of them writes. */
export function noting(tx: Tx, wrote: () => void): Tx {
  const stores = Object.entries(tx).map(([store, methods]) => [
    store,
    Object.fromEntries(
      Object.entries(methods as Record<string, (...args: unknown[]) => unknown>).map(
        ([name, method]) => [
          name,
          READS.test(name)
            ? method
            : (...args: unknown[]) => {
                wrote();
                return method(...args);
              },
        ],
      ),
    ),
  ]);
  const noted: unknown = Object.fromEntries(stores);
  return noted as Tx;
}

/**
 * The unit of work again, telling `wrote` of a company once a transaction
 * that wrote to it has committed. One that failed is undone and tells nothing.
 */
export function telling(uow: UnitOfWork, wrote: (tenantId: string) => void): UnitOfWork {
  return {
    ...uow,
    run: async (tenantId, fn) => {
      const seen = { written: false };
      const result = await uow.run(tenantId, (tx) =>
        fn(
          noting(tx, () => {
            seen.written = true;
          }),
        ),
      );
      if (seen.written) wrote(tenantId);
      return result;
    },
  };
}
