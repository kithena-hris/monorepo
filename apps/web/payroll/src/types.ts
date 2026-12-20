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

export interface Row {
  readonly personId: string;
  readonly name: string;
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
  readonly change: Change | null;
  readonly checks: readonly Check[];
}

export interface Totals {
  readonly currency: string;
  readonly employees: number;
  readonly grossMinor: number;
  readonly deductionsMinor: number;
  readonly totalMinor: number;
  readonly deltaMinor: number;
  readonly byCategory: Readonly<Partial<Record<Category, number>>>;
}

export interface Grouped<R = Row> {
  readonly key: string;
  readonly label: string | null;
  readonly rows: readonly R[];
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
  readonly attention: readonly Row[];
  readonly movers: readonly Row[];
  readonly joiners: readonly Row[];
  readonly leavers: readonly Row[];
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
  readonly previousMonth: string;
  readonly nextMonth: string;
  readonly thisMonth: string;
  readonly period: Period;
  readonly final: boolean;
  readonly blocking: number;
  readonly views: Readonly<Record<string, number>>;
  readonly groups: readonly Grouped[];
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
  readonly source?: 'people' | 'payroll';
  readonly note?: string | null;
  readonly at?: string;
  readonly current?: boolean;
  readonly replaced?: boolean;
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
  } | null;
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
    readonly managers: readonly { readonly personId: string; readonly name: string }[];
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
  readonly people: readonly { readonly personId: string; readonly name: string }[];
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
