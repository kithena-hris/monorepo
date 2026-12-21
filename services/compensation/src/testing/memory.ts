import type { TenantId } from '@kithena/contracts';
import type { PendingEvent } from '@kithena/domain-kit';

import type { Employee, Label, Tx, UnitOfWork } from '../application/ports.js';
import type { Cycle, Proposal } from '../domain/cycle.js';
import type { Band } from '../domain/pay.js';

/**
 * Compensation's stores in memory, for the unit and standalone suites: one
 * tenant's state, copied per transaction so a thrown use case leaves nothing
 * behind. Payroll's shape.
 */

interface TenantState {
  employees: Map<string, Employee>;
  labels: Map<string, Label>;
  admins: Set<string>;
  bands: Map<string, Band>;
  cycles: Map<string, Cycle>;
  proposals: Map<string, Proposal>;
  settings: Map<string, unknown>;
  idempotency: Map<string, { requestHash: string; status: number; answer: unknown }>;
  outbox: PendingEvent[];
}

const fresh = (): TenantState => ({
  employees: new Map(),
  labels: new Map(),
  admins: new Set(),
  bands: new Map(),
  cycles: new Map(),
  proposals: new Map(),
  settings: new Map(),
  idempotency: new Map(),
  outbox: [],
});

const clone = <T>(v: T): T => structuredClone(v);
const done = (): Promise<void> => Promise.resolve();

function txOf(s: TenantState): Tx {
  const proposals = (keep: (p: Proposal) => boolean) =>
    Promise.resolve(
      [...s.proposals.values()]
        .filter(keep)
        .map(clone)
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)),
    );
  return {
    employees: {
      get: (id) => Promise.resolve(clone(s.employees.get(id) ?? null)),
      byAccount: (account) => {
        const found = [...s.employees.values()].filter((e) => e.accountId === account);
        return Promise.resolve(clone(found.length === 1 ? (found[0] ?? null) : null));
      },
      list: () =>
        Promise.resolve(
          [...s.employees.values()].map(clone).sort((a, b) => a.name.localeCompare(b.name)),
        ),
      save: (e) => {
        s.employees.set(e.personId, clone(e));
        return done();
      },
    },
    labels: {
      list: () => Promise.resolve([...s.labels.values()].map(clone)),
      save: (l) => {
        s.labels.set(`${l.kind}:${l.id}`, clone(l));
        return done();
      },
    },
    admins: {
      has: (a) => Promise.resolve(s.admins.has(a)),
      add: (a) => {
        s.admins.add(a);
        return done();
      },
      remove: (a) => {
        s.admins.delete(a);
        return done();
      },
    },
    bands: {
      list: () => Promise.resolve([...s.bands.values()].map(clone)),
      save: (b) => {
        s.bands.set(b.id, clone(b));
        return done();
      },
      remove: (id) => {
        s.bands.delete(id);
        return done();
      },
    },
    cycles: {
      get: (id) => Promise.resolve(clone(s.cycles.get(id) ?? null)),
      list: () =>
        Promise.resolve(
          [...s.cycles.values()].map(clone).sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
        ),
      save: (c) => {
        s.cycles.set(c.id, clone(c));
        return done();
      },
    },
    proposals: {
      get: (id) => Promise.resolve(clone(s.proposals.get(id) ?? null)),
      forCycle: (cycleId) => proposals((p) => p.cycleId === cycleId),
      forPerson: (personId) => proposals((p) => p.personId === personId),
      requests: () => proposals((p) => p.cycleId === null),
      waiting: () => proposals((p) => p.state === 'submitted'),
      save: (p) => {
        s.proposals.set(p.id, clone(p));
        return done();
      },
    },
    settings: {
      get: (key) => Promise.resolve(clone(s.settings.get(key) ?? null)),
      set: (key, value) => {
        s.settings.set(key, clone(value));
        return done();
      },
    },
    idempotency: {
      get: (key) => Promise.resolve(clone(s.idempotency.get(key) ?? null)),
      put: (key, requestHash, status, answer) => {
        s.idempotency.set(key, { requestHash, status, answer: clone(answer) });
        return done();
      },
    },
    outbox: {
      publish: (events) => {
        s.outbox.push(...events.map(clone));
        return done();
      },
    },
  };
}

export interface MemoryUnitOfWork extends UnitOfWork {
  events(tenantId: TenantId): readonly PendingEvent[];
}

export function memoryUnitOfWork(): MemoryUnitOfWork {
  const tenants = new Map<string, TenantState>();
  const stateOf = (tenantId: string): TenantState => {
    let found = tenants.get(tenantId);
    if (found === undefined) {
      found = fresh();
      tenants.set(tenantId, found);
    }
    return found;
  };
  return {
    async run(tenantId, fn) {
      const copy = structuredClone(stateOf(tenantId));
      const result = await fn(txOf(copy));
      tenants.set(tenantId, copy);
      return result;
    },
    events: (tenantId) => [...stateOf(tenantId).outbox],
  };
}
