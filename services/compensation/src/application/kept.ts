import type { Kept, Tx, UnitOfWork } from './ports.js';

/**
 * What a read worked out, kept until the company's data is next written
 * (CMP-028): everybody's rows are computed from every employee, and a reader
 * scrolling a list asks for them a page at a time.
 *
 * A company has a revision, moved on by every transaction that wrote
 * (`telling`, around the unit of work). An answer is kept under the revision its
 * read began at, so one worked out while a write landed is never served
 * again: at worst it is made twice.
 *
 * ponytail: the revision lives in this process, which is the only one that
 * writes Compensation's tables. A second copy of the service needs it in the
 * database, moved on by a trigger on those tables.
 */

/**
 * `room` answers at most, the least recently read dropped first: a company's
 * rows are megabytes. An answer is kept from the moment it is asked for, so
 * two readers asking at once wait on one making of it.
 */
export function kept(room = 4): Kept {
  const revision = new Map<string, number>();
  const held = new Map<string, { readonly at: number; readonly value: Promise<unknown> }>();
  return {
    async of<T>(tenantId: string, key: string, make: () => Promise<T>): Promise<T> {
      const at = revision.get(tenantId) ?? 0;
      const place = `${tenantId}:${key}`;
      const hit = held.get(place);
      held.delete(place);
      const entry = hit?.at === at ? hit : { at, value: make() };
      // Put back last: a map keeps the order things were put in, so the first is the oldest.
      held.set(place, entry);
      for (const oldest of held.keys()) {
        if (held.size <= room) break;
        held.delete(oldest);
      }
      try {
        return (await entry.value) as T;
      } catch (error) {
        // What could not be made is asked for again by the next reader.
        if (held.get(place) === entry) held.delete(place);
        throw error;
      }
    },
    wrote(tenantId) {
      revision.set(tenantId, (revision.get(tenantId) ?? 0) + 1);
    },
  };
}

/** A store's reads by their names; anything else is taken for a write, a new method included. */
const READS = /^(?:get|list|has|by|between|for)/u;

const dirty = new WeakSet<Tx>();

/**
 * Whether this transaction has written. What it reads from then on is its
 * own, not yet anybody else's and gone if it fails: never kept.
 */
export const wroteIn = (tx: Tx): boolean => dirty.has(tx);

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
                dirty.add(noted);
                wrote();
                return method(...args);
              },
        ],
      ),
    ),
  ]);
  const made: unknown = Object.fromEntries(stores);
  const noted = made as Tx;
  return noted;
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
