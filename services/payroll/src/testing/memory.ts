import type { TenantId } from '@kithena/contracts';
import type { PendingEvent } from '@kithena/domain-kit';

import type {
  AdjustmentRecord,
  Employee,
  Frozen,
  Label,
  PeriodRecord,
  TimeRecord,
  Tx,
  UnitOfWork,
} from '../application/ports.js';

/**
 * Payroll's stores in memory, for the unit and standalone suites: one
 * tenant's state, copied per transaction so a thrown use case leaves nothing
 * behind. Onboarding's shape.
 */

interface TenantState {
  employees: Map<string, Employee>;
  labels: Map<string, Label>;
  admins: Set<string>;
  periods: Map<string, PeriodRecord>;
  frozen: Map<string, Frozen[]>;
  adjustments: Map<string, AdjustmentRecord>;
  time: Map<string, TimeRecord>;
  settings: Map<string, unknown>;
  idempotency: Map<string, { requestHash: string; status: number; answer: unknown }>;
  outbox: PendingEvent[];
}

const fresh = (): TenantState => ({
  employees: new Map(),
  labels: new Map(),
  admins: new Set(),
  periods: new Map(),
  frozen: new Map(),
  adjustments: new Map(),
  time: new Map(),
  settings: new Map(),
  idempotency: new Map(),
  outbox: [],
});

const clone = <T>(v: T): T => structuredClone(v);
const done = (): Promise<void> => Promise.resolve();

function txOf(s: TenantState): Tx {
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
    periods: {
      get: (month) => Promise.resolve(clone(s.periods.get(month) ?? null)),
      list: () => Promise.resolve([...s.periods.values()].map(clone)),
      save: (p) => {
        s.periods.set(p.month, clone(p));
        return done();
      },
    },
    frozen: {
      between: (from, to) =>
        Promise.resolve(
          [...s.frozen.entries()]
            .filter(([month]) => month >= from && month <= to)
            .flatMap(([, rows]) => rows.map(clone)),
        ),
      forPerson: (personId) =>
        Promise.resolve(
          [...s.frozen.values()]
            .flat()
            .filter((f) => f.statement.personId === personId)
            .map(clone),
        ),
      replace: (month, rows) => {
        if (rows.length === 0) s.frozen.delete(month);
        else s.frozen.set(month, rows.map(clone));
        return done();
      },
    },
    adjustments: {
      get: (id) => Promise.resolve(clone(s.adjustments.get(id) ?? null)),
      forMonth: (month) =>
        Promise.resolve([...s.adjustments.values()].filter((a) => a.month === month).map(clone)),
      save: (a) => {
        s.adjustments.set(a.id, clone(a));
        return done();
      },
      remove: (id) => {
        s.adjustments.delete(id);
        return done();
      },
    },
    time: {
      between: (from, to) =>
        Promise.resolve(
          [...s.time.values()].filter((t) => t.month >= from && t.month <= to).map(clone),
        ),
      forPerson: (personId, from, to) =>
        Promise.resolve(
          [...s.time.values()]
            .filter((t) => t.personId === personId && t.month >= from && t.month <= to)
            .map(clone),
        ),
      save: (t) => {
        s.time.set(`${t.month}:${t.personId}:${t.source}`, clone(t));
        return done();
      },
      remove: (month, personId, source) => {
        s.time.delete(`${month}:${personId}:${source}`);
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
