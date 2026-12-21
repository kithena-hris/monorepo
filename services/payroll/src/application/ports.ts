import type { TenantId } from '@kithena/contracts';
import type { Clock, PendingEvent } from '@kithena/domain-kit';

import type { Day, Month } from '../domain/calendar.js';
import type { BankAccount } from '../domain/export.js';
import type { PayItem } from '../domain/items.js';
import type {
  Absence,
  Adjustment,
  Compensation,
  Recurring,
  Statement,
  TimeInput,
} from '../domain/pay.js';
import type { Period } from '../domain/period.js';
import type { Person } from '../domain/table.js';

/**
 * What Payroll's use cases need from the world (PAY-020): one tenant's stores
 * inside one transaction, and the clock and ids beside them. Onboarding's
 * shape.
 */

export interface Caller {
  readonly tenantId: TenantId;
  readonly accountId: string;
  readonly personId: string | null;
  readonly correlationId: string;
}

/** A compensation row as it is kept: who wrote it, and where it came from. */
export interface CompensationRecord extends Compensation {
  /** `people`, `compensation`: sent by that module's event. `payroll`: entered or imported here. */
  readonly source: 'people' | 'compensation' | 'payroll';
  readonly note: string | null;
  readonly by: string;
  readonly at: string;
}

export interface Employee {
  readonly personId: string;
  readonly accountId: string | null;
  readonly name: string;
  readonly email: string | null;
  /** The payroll provider's personnel number. */
  readonly number: string | null;
  /** People's ids, named through `labels`; null where People is not the source. */
  readonly orgUnitId: string | null;
  readonly locationId: string | null;
  readonly entityId: string | null;
  /** The names kept here, for an employee People does not hold. */
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly costCentre: string | null;
  readonly managerId: string | null;
  readonly start: Day | null;
  readonly end: Day | null;
  /** Left out of every run: a contractor, a director paid elsewhere. */
  readonly excluded: boolean;
  /** `people`: People owns who they are; Payroll only adds to it. */
  readonly source: 'people' | 'payroll';
  readonly compensation: readonly CompensationRecord[];
  readonly recurring: readonly Recurring[];
  /** Sealed at rest; null when none is kept. */
  readonly bank: BankAccount | null;
}

export type LabelKind = 'org_unit' | 'location' | 'entity';

/** A department, a location or a legal entity as People names it. */
export interface Label {
  readonly kind: LabelKind;
  readonly id: string;
  readonly name: string;
}

export interface AdjustmentRecord extends Adjustment {
  readonly month: Month;
  readonly personId: string;
  readonly by: string;
  readonly at: string;
}

export interface TimeRecord extends TimeInput {
  readonly month: Month;
  readonly personId: string;
  /** `timeoff`: Time Off's month close. `payroll`: entered here, which wins. */
  readonly source: 'timeoff' | 'payroll';
  /** Time Off's: each absence that began in the month. Absent on rows kept before it was sent. */
  readonly leave?: readonly Absence[];
  /** Time Off's: what is left of their leave at the month's end, and what waits for a decision. */
  readonly leaveLeftDays?: string | null;
  readonly leavePendingDays?: string | null;
}

/** What a month came to in one currency, kept on the period so a list of months reads no rows. */
export interface Summary {
  readonly currency: string;
  readonly employees: number;
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
}

export interface PeriodRecord extends Period {
  /** From approval on; null while the month is still computed live. */
  readonly summary: readonly Summary[] | null;
}

/** One employee's approved month: the statement, who they were then, and the time it was computed from. */
export interface Frozen {
  readonly statement: Statement;
  readonly person: Person;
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
  readonly periods: {
    get(month: Month): Promise<PeriodRecord | null>;
    list(): Promise<readonly PeriodRecord[]>;
    save(period: PeriodRecord): Promise<void>;
  };
  readonly frozen: {
    /** Every frozen row of the months from `from` to `to`, both counted. */
    between(from: Month, to: Month): Promise<readonly Frozen[]>;
    forPerson(personId: string): Promise<readonly Frozen[]>;
    /** A month's rows, replaced whole; none clears it. */
    replace(month: Month, rows: readonly Frozen[]): Promise<void>;
  };
  readonly adjustments: {
    get(id: string): Promise<AdjustmentRecord | null>;
    forMonth(month: Month): Promise<readonly AdjustmentRecord[]>;
    save(adjustment: AdjustmentRecord): Promise<void>;
    remove(id: string): Promise<void>;
  };
  readonly time: {
    between(from: Month, to: Month): Promise<readonly TimeRecord[]>;
    /** One employee's, the months from `from` to `to`, both counted. */
    forPerson(personId: string, from: Month, to: Month): Promise<readonly TimeRecord[]>;
    save(record: TimeRecord): Promise<void>;
    remove(month: Month, personId: string, source: TimeRecord['source']): Promise<void>;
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
  /** Whether bank accounts can be sealed: false with no `PAYROLL_ENCRYPTION_KEY`. */
  readonly keepsBank: boolean;
  /** Answers kept between reads; without it every read works its own out. */
  readonly kept?: Kept;
}

export type { PayItem };
