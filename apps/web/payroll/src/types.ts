import type { Frame } from './frame';
import type { Loadable } from './load';

/**
 * What the shell hands every Payroll screen (PAY-041), and the read models
 * Payroll answers with (`services/payroll/src/application`), as the remote
 * reads them. Plain data: a remote never imports a contract.
 */

export type Done =
  | { readonly ok: true; readonly data: unknown }
  | { readonly ok: false; readonly message: string; readonly code?: string };

export interface ScreenProps<T> {
  readonly load: Loadable<T>;
  readonly onNavigate?: (to: string) => void;
  readonly onFilter?: (patch: Readonly<Record<string, string | null>>) => void;
  readonly onAct?: (name: string, variables: Readonly<Record<string, unknown>>) => Promise<Done>;
  readonly onRefresh?: () => void;
  /** The rows of a list from `after` on, as `{ groups, next }`; null when nothing came. */
  readonly onLoadMore?: (after: string) => Promise<unknown>;
  readonly frame?: Frame;
  readonly path?: string;
  readonly params?: Readonly<Record<string, string>>;
  readonly search?: Readonly<Record<string, string>>;
}

export type PeriodState = 'open' | 'in_review' | 'approved' | 'paid';
export type Act = 'submit' | 'approve' | 'send_back' | 'mark_paid' | 'reopen';
export type Category =
  | 'salary'
  | 'bonus'
  | 'commission'
  | 'overtime'
  | 'allowance'
  | 'reimbursement'
  | 'unpaid_leave'
  | 'retro'
  | 'other';
export type Check =
  | 'no_salary'
  | 'no_hours'
  | 'negative'
  | 'no_bank'
  | 'no_number'
  | 'moved'
  | 'joined'
  | 'left'
  | 'salary_changed'
  | 'unpaid_leave'
  | 'retro';
export type PayType = 'salaried' | 'hourly' | 'none';
export type PayUnit = 'month' | 'year' | 'hour';
export type ItemKind = 'earning' | 'deduction';
export type Field =
  | 'department'
  | 'location'
  | 'entity'
  | 'costCentre'
  | 'manager'
  | 'payType'
  | 'currency'
  | 'check';

export interface Cond {
  readonly field: Field;
  readonly op: 'any' | 'none';
  readonly values: readonly string[];
}

export interface Change {
  readonly deltaMinor: number;
  readonly pct: string | null;
  readonly reasons: readonly { readonly category: Category; readonly deltaMinor: number }[];
}

/**
 * Somebody a screen names. `photo` is the shell's, from People as the reader
 * may see it; Payroll holds none, so without People a face is initials.
 */
export interface Named {
  readonly personId: string;
  readonly name: string;
  readonly photo?: string | undefined;
}

export interface Row extends Named {
  readonly number: string | null;
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly costCentre: string | null;
  readonly managerId: string | null;
  readonly manager: string | null;
  readonly start: string | null;
  readonly end: string | null;
  readonly hasBank: boolean;
  readonly payType: PayType;
  readonly currency: string;
  readonly monthlyMinor: number | null;
  readonly byCategory: Readonly<Partial<Record<Category, number>>>;
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
  /** What the month pays less than a full one for days not worked. */
  readonly lossMinor: number;
  readonly change: Change | null;
  readonly checks: readonly Check[];
  /** What Time Off counted for the month, as decimals; null before it has closed it. */
  readonly time?: TimeFacts | null;
}

export interface TimeFacts {
  readonly workedHours: string | null;
  readonly overtimeHours: string;
  readonly unpaidDays: string;
  /** Working days away, paid or not. */
  readonly leaveDays: string;
  readonly leaveLeftDays: string | null;
  readonly leavePendingDays: string | null;
}

export interface Totals {
  readonly currency: string;
  readonly employees: number;
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
  readonly lossMinor: number;
  readonly deltaMinor: number;
  readonly byCategory: Readonly<Partial<Record<Category, number>>>;
}

export interface Grouped<R = Row> {
  readonly key: string;
  readonly label: string | null;
  /** The rows of this page: the rest arrive as the reader scrolls. */
  readonly rows: readonly R[];
  /** How many rows the group holds in all. */
  readonly count?: number;
  readonly totals: readonly Totals[];
}

export interface Option {
  readonly value: string;
  readonly label: string | null;
  readonly count: number;
}
export type Options = Readonly<Record<Field, readonly Option[]>>;

export interface Period {
  readonly month: string;
  readonly state: PeriodState;
  readonly payDate: string;
  readonly paidOn: string | null;
  readonly reason: string | null;
  readonly checksum: string | null;
  readonly submittedBy: string | null;
  readonly submittedAt: string | null;
  readonly approvedBy: string | null;
  readonly approvedAt: string | null;
  readonly acts: readonly Act[];
  readonly canEdit: boolean;
}

export interface Item {
  readonly key: string;
  readonly name: string;
  readonly kind: ItemKind;
  readonly category: Category;
  readonly code?: string | null;
  readonly active?: boolean;
  readonly system?: boolean;
  readonly recurring?: boolean;
}

export interface Summary {
  readonly currency: string;
  readonly employees: number;
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
}

export interface OverviewData {
  readonly month: string;
  readonly thisMonth: string;
  readonly currency: string;
  readonly period: Period;
  readonly final: boolean;
  readonly totals: readonly Totals[];
  readonly blocking: number;
  readonly employees: number;
  /** The first few of each list, as a widget shows them; `counts` says how many there are. */
  readonly attention: readonly Row[];
  readonly movers: readonly Row[];
  readonly joiners: readonly Row[];
  readonly leavers: readonly Row[];
  readonly counts: Readonly<Record<'attention' | 'movers' | 'joiners' | 'leavers', number>>;
  readonly byDepartment: readonly {
    readonly key: string;
    readonly label: string | null;
    readonly employees: number;
    readonly totalMinor: number;
    readonly deltaMinor: number;
  }[];
  readonly trend: readonly {
    readonly month: string;
    readonly state: PeriodState | null;
    readonly totalMinor: number | null;
    readonly employees: number | null;
  }[];
  readonly empty: boolean;
}

export interface RunsData {
  readonly thisMonth: string;
  readonly rows: readonly {
    readonly month: string;
    readonly state: PeriodState;
    readonly started: boolean;
    readonly payDate: string;
    readonly paidOn: string | null;
    readonly approvedBy: string | null;
    readonly approvedAt: string | null;
    readonly summary: readonly Summary[] | null;
    readonly attention: number | null;
  }[];
}

export interface RunData {
  readonly month: string;
  /** The months a reader can switch to, newest first, this one among them. */
  readonly months?: readonly string[];
  readonly previousMonth: string;
  readonly nextMonth: string;
  readonly thisMonth: string;
  readonly period: Period;
  readonly final: boolean;
  readonly blocking: number;
  readonly views: Readonly<Record<string, number>>;
  /** Time Off has said something of somebody in the month: the table shows what it counted. */
  readonly timed?: boolean;
  readonly groups: readonly Grouped[];
  /** Where the next page of rows begins; null when these are all. */
  readonly next?: string | null;
  readonly totals: readonly Totals[];
  readonly allTotals: readonly Totals[];
  readonly options: Options;
  readonly items: readonly Item[];
  readonly count: { readonly shown: number; readonly all: number };
}

export interface Line {
  readonly itemKey: string;
  readonly name: string;
  readonly kind: ItemKind;
  readonly category: Category;
  readonly code: string | null;
  readonly amountMinor: number;
  readonly quantity: string | null;
  readonly unit: string | null;
  readonly rateMinor: number | null;
  readonly source: 'salary' | 'time' | 'recurring' | 'adjustment' | 'retro';
  readonly note: string | null;
  readonly forMonth: string | null;
  readonly from: string | null;
  readonly to: string | null;
  readonly refId: string | null;
}

export interface Compensation {
  readonly id: string;
  readonly effectiveFrom: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly unit: PayUnit;
  readonly weeklyHours: string;
  readonly source?: 'people' | 'compensation' | 'payroll';
  readonly note?: string | null;
  readonly at?: string;
  readonly current?: boolean;
  readonly replaced?: boolean;
}

export interface LossOfPay {
  readonly rule: 'calendar_days' | 'working_days' | 'thirtieths';
  readonly basisDays: number;
  readonly fullMinor: number;
  readonly notEmployed: { readonly days: number; readonly amountMinor: number } | null;
  readonly unpaid: {
    readonly days: string;
    readonly dayRateMinor: number | null;
    readonly amountMinor: number;
  } | null;
  readonly totalMinor: number;
}

export interface Absence {
  readonly leaveTypeKey: string;
  /** Null for a type Time Off shows teammates only as "Off". */
  readonly name: string | null;
  readonly paid: 'paid' | 'unpaid' | 'statutory';
  readonly from: string;
  readonly to: string;
  readonly days: string;
}

export interface RunEmployeeData {
  readonly month: string;
  readonly period: Period;
  readonly final: boolean;
  readonly row: Row;
  readonly lines: readonly Line[];
  readonly statement: {
    readonly currency: string;
    readonly grossMinor: number;
    readonly deductionsMinor: number;
    readonly totalMinor: number;
    readonly employedFrom: string;
    readonly employedTo: string;
  };
  readonly previous: {
    readonly month: string;
    readonly grossMinor: number;
    readonly totalMinor: number;
  } | null;
  readonly time: {
    readonly unpaidDays: string;
    readonly overtimeHours: string;
    readonly workedHours: string | null;
    readonly source: 'timeoff' | 'payroll';
    /** What Time Off counted, when other days were entered here. */
    readonly sentUnpaidDays?: string | null;
  } | null;
  /** What the month pays less than a full one, and how; null for hourly pay. */
  readonly loss?: LossOfPay | null;
  /** Every absence Time Off counted in the month, paid or not. */
  readonly leave?: readonly Absence[];
  readonly overtimeMultiplier?: string;
  readonly adjustments: readonly {
    readonly id: string;
    readonly itemKey: string;
    readonly name: string;
    readonly kind?: ItemKind;
    readonly amountMinor: number;
    readonly note: string | null;
  }[];
  readonly compensation: Compensation | null;
  readonly history: readonly {
    readonly month: string;
    readonly currency: string;
    readonly grossMinor: number;
    readonly totalMinor: number;
  }[];
  readonly items: readonly Item[];
  readonly before: string | null;
  readonly after: string | null;
}

export interface EmployeeRow extends Row {
  readonly excluded: boolean;
  readonly source: 'people' | 'payroll';
  readonly amountMinor: number | null;
  readonly unit: PayUnit | null;
}

export interface EmployeesData {
  readonly views: Readonly<Record<string, number>>;
  readonly groups: readonly Grouped<EmployeeRow>[];
  readonly next?: string | null;
  readonly totals: readonly Totals[];
  readonly options: Options;
  readonly count: { readonly shown: number; readonly all: number };
  readonly fromPeople: boolean;
  readonly canEdit: boolean;
}

export interface EmployeeData {
  readonly employee: {
    readonly personId: string;
    readonly name: string;
    readonly photo?: string | undefined;
    readonly email: string | null;
    readonly number: string | null;
    readonly department: string | null;
    readonly location: string | null;
    readonly entity: string | null;
    readonly costCentre: string | null;
    readonly managerId: string | null;
    readonly manager: string | null;
    readonly start: string | null;
    readonly end: string | null;
    readonly excluded: boolean;
    readonly source: 'people' | 'payroll';
  };
  readonly row: Row;
  readonly compensation: readonly Compensation[];
  readonly recurring: readonly {
    readonly id: string;
    readonly itemKey: string;
    readonly name: string;
    readonly kind: ItemKind;
    readonly amountMinor: number;
    readonly from: string;
    readonly to: string | null;
    readonly note: string | null;
    readonly ended: boolean;
  }[];
  readonly bank: {
    readonly account: string;
    readonly bic: string | null;
    readonly holder: string | null;
  } | null;
  readonly keepsBank: boolean;
  readonly history: readonly {
    readonly month: string;
    readonly state: PeriodState;
    readonly currency: string;
    readonly grossMinor: number;
    readonly deductionsMinor: number;
    readonly totalMinor: number;
  }[];
  readonly items: readonly Item[];
  readonly currency: string;
  readonly choices: {
    readonly departments: readonly string[];
    readonly locations: readonly string[];
    readonly entities: readonly string[];
    readonly costCentres: readonly string[];
    readonly managers: readonly Named[];
  };
  readonly canEdit: boolean;
}

export interface Settings {
  readonly currency: string;
  readonly proration: 'calendar_days' | 'working_days' | 'thirtieths';
  readonly overtimeMultiplier: string;
  readonly payDay:
    { readonly kind: 'day'; readonly day: number } | { readonly kind: 'last_working_day' };
  readonly thresholdPct: number;
  readonly secondApprover: boolean;
  readonly preparers: readonly string[];
  readonly approvers: readonly string[];
  readonly csv: 'comma' | 'semicolon';
}

export interface SettingsData {
  readonly settings: Settings;
  readonly people: readonly Named[];
  readonly fromPeople: boolean;
  readonly keepsBank: boolean;
  readonly canEdit: boolean;
}

export interface ItemsData {
  readonly items: readonly Item[];
  readonly canEdit: boolean;
}

export interface FileAnswer {
  readonly filename: string;
  readonly base64: string;
  readonly mediaType: string;
}

export interface ImportAnswer {
  readonly rows: number;
  readonly added: number;
  readonly changed: number;
  readonly columns: readonly string[];
  readonly problems: readonly { readonly line: number; readonly message: string }[];
  readonly preview: boolean;
}
