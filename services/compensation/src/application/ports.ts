import type { TenantId } from '@kithena/contracts';
import type { Clock, PendingEvent } from '@kithena/domain-kit';

import type { Day } from '../domain/calendar.js';
import type { Cycle, Proposal } from '../domain/cycle.js';
import type { Award, Band, BasePay, ComponentType, Rating, Recurring } from '../domain/pay.js';

/**
 * What Compensation's use cases need from the world (CMP-020): one tenant's
 * stores inside one transaction, and the clock and ids beside them. Payroll's
 * shape.
 */

export interface Caller {
  readonly tenantId: TenantId;
  readonly accountId: string;
  readonly personId: string | null;
  readonly correlationId: string;
}

export interface Employee {
  readonly personId: string;
  readonly accountId: string | null;
  readonly name: string;
  readonly email: string | null;
  /** People's ids, named through `labels`; null where People is not the source. */
  readonly orgUnitId: string | null;
  readonly locationId: string | null;
  readonly entityId: string | null;
  /** The names kept here, for somebody People does not hold. */
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly managerId: string | null;
  readonly start: Day | null;
  readonly end: Day | null;
  /** Left out of every cycle and total: a contractor, a director paid elsewhere. */
  readonly excluded: boolean;
  /** `people`: People owns who they are; Compensation only adds to it. */
  readonly source: 'people' | 'compensation';
  /** The level a band is matched by (PRD §10.12). */
  readonly grade: string | null;
  readonly pay: readonly BasePay[];
  readonly recurring: readonly Recurring[];
  readonly awards: readonly Award[];
  readonly ratings: readonly Rating[];
}

export type LabelKind = 'org_unit' | 'location' | 'entity';

/** A department, a location or a legal entity as People names it. */
export interface Label {
  readonly kind: LabelKind;
  readonly id: string;
  readonly name: string;
}

export interface Tx {
  readonly employees: {
    get(personId: string): Promise<Employee | null>;
    byAccount(accountId: string): Promise<Employee | null>;
    list(): Promise<readonly Employee[]>;
    save(employee: Employee): Promise<void>;
  };
  readonly labels: {
    list(): Promise<readonly Label[]>;
    save(label: Label): Promise<void>;
  };
  readonly admins: {
    has(accountId: string): Promise<boolean>;
    add(accountId: string): Promise<void>;
    remove(accountId: string): Promise<void>;
  };
  readonly bands: {
    list(): Promise<readonly Band[]>;
    save(band: Band): Promise<void>;
    remove(id: string): Promise<void>;
  };
  readonly cycles: {
    get(id: string): Promise<Cycle | null>;
    list(): Promise<readonly Cycle[]>;
    save(cycle: Cycle): Promise<void>;
  };
  readonly proposals: {
    get(id: string): Promise<Proposal | null>;
    forCycle(cycleId: string): Promise<readonly Proposal[]>;
    forPerson(personId: string): Promise<readonly Proposal[]>;
    /** The ones outside any cycle. */
    requests(): Promise<readonly Proposal[]>;
    /** Every one waiting for somebody, in a cycle or out of one. */
    waiting(): Promise<readonly Proposal[]>;
    save(proposal: Proposal): Promise<void>;
  };
  readonly settings: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
  };
  readonly idempotency: {
    get(key: string): Promise<{ requestHash: string; status: number; answer: unknown } | null>;
    put(key: string, requestHash: string, status: number, answer: unknown): Promise<void>;
  };
  readonly outbox: { publish(events: readonly PendingEvent[]): Promise<void> };
}

export interface UnitOfWork {
  run<T>(tenantId: TenantId, fn: (tx: Tx) => Promise<T>): Promise<T>;
}

/** Answers kept between reads until the company's data is next written (`kept.ts`). */
export interface Kept {
  /** `make`'s answer for the key: made once, then the same one until the company is written to. */
  readonly of: <T>(tenantId: string, key: string, make: () => Promise<T>) => Promise<T>;
  /** The company's data changed: nothing kept for it is served again. */
  readonly wrote: (tenantId: string) => void;
}

export interface Deps {
  readonly uow: UnitOfWork;
  readonly clock: Clock;
  readonly newId: () => string;
  /** Answers kept between reads; without it every read works its own out. */
  readonly kept?: Kept;
}

export type { ComponentType };
