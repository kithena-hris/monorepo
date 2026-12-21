import type { Frame } from './frame';
import type { Loadable } from './load';

/**
 * Compensation's screens, as the service answers them (`services/compensation`
 * REST, read through the router). Written here, not imported: a remote knows
 * its module by what crosses the wire, never by its code.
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

export type Basis = 'year' | 'month' | 'hour';
export type Reason = 'hire' | 'merit' | 'promotion' | 'market' | 'correction' | 'other';
export type Zone = 'below' | 'low' | 'middle' | 'high' | 'above';
export type Tier = 'low' | 'mid' | 'high';
export type Check =
  | 'no_pay'
  | 'no_hours'
  | 'no_grade'
  | 'no_band'
  | 'below_band'
  | 'above_band'
  | 'outside_guideline'
  | 'decrease'
  | 'needs_note';
export type CycleState = 'draft' | 'open' | 'review' | 'approved' | 'applied' | 'cancelled';
export type CycleAct = 'open' | 'close' | 'reopen' | 'approve' | 'apply' | 'cancel';
export type ProposalState =
  'draft' | 'submitted' | 'approved' | 'returned' | 'withdrawn' | 'applied';
export type ProposalAct = 'edit' | 'submit' | 'approve' | 'return' | 'withdraw';

export type Field =
  | 'department'
  | 'location'
  | 'entity'
  | 'manager'
  | 'grade'
  | 'currency'
  | 'zone'
  | 'tier'
  | 'check';

export interface Cond {
  readonly field: Field;
  readonly op: 'any' | 'none';
  readonly values: readonly string[];
}

export interface Option {
  readonly value: string;
  readonly label: string | null;
  readonly count: number;
}
export type Options = Readonly<Record<Field, readonly Option[]>>;

export interface Named {
  readonly personId: string;
  readonly name: string;
  /** Put on by the shell where People lets the reader see it. */
  readonly photo?: string;
}

export interface Totals {
  readonly currency: string;
  readonly people: number;
  readonly yearMinor: number;
  readonly targetMinor: number;
  readonly compa: string | null;
}

export interface Grouped<R> {
  readonly key: string;
  readonly label: string | null;
  readonly rows: readonly R[];
  readonly totals: readonly Totals[];
  /** How many rows the group holds, loaded or not. */
  readonly count?: number;
}

/** One person's pay today. */
export interface Row extends Named {
  readonly department: string | null;
  readonly location: string | null;
  readonly entity: string | null;
  readonly managerId: string | null;
  readonly manager: string | null;
  readonly start: string | null;
  readonly end: string | null;
  readonly grade: string | null;
  readonly excluded: boolean;
  readonly currency: string | null;
  readonly basis: Basis | null;
  readonly amountMinor: number | null;
  readonly yearMinor: number | null;
  readonly since: string | null;
  readonly band: {
    readonly minMinor: number;
    readonly midMinor: number;
    readonly maxMinor: number;
  } | null;
  readonly compa: string | null;
  readonly rangePct: string | null;
  readonly zone: Zone | null;
  readonly rating: {
    readonly score: string;
    readonly tier: Tier;
    readonly periodTo: string;
  } | null;
  readonly targetMinor: number | null;
  readonly lastChange: {
    readonly on: string;
    readonly pct: string | null;
    readonly reason: Reason;
  } | null;
  readonly upcoming: {
    readonly on: string;
    readonly amountMinor: number;
    readonly pct: string | null;
  } | null;
  readonly checks: readonly Check[];
  readonly source?: 'people' | 'compensation';
}

export interface PeopleData {
  readonly views: Readonly<Record<string, number>>;
  readonly groups: readonly Grouped<Row>[];
  readonly next: string | null;
  readonly totals: readonly Totals[];
  readonly allTotals: readonly Totals[];
  readonly options: Options;
  readonly count: { readonly shown: number; readonly all: number };
  readonly canEdit: boolean;
  readonly fromPeople: boolean;
  readonly currency: string;
}

export interface Component {
  readonly key: string;
  readonly name: string;
  readonly frequency: 'recurring' | 'one_time';
  readonly category: string;
  readonly unit: 'amount' | 'percent';
  readonly active: boolean;
  readonly people?: number;
}

export interface Pay {
  readonly id: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly basis: Basis;
  readonly weeklyHours: string | null;
  readonly effectiveFrom: string;
  readonly reason: Reason;
  readonly note: string | null;
  readonly cycleId: string | null;
  readonly source: 'people' | 'compensation';
  readonly byName: string | null;
  readonly at: string;
}

export interface Step {
  readonly pay: Pay;
  readonly superseded: boolean;
  readonly deltaMinor: number | null;
  readonly pct: string | null;
  readonly yearMinor: number | null;
}

export interface Recurring {
  readonly id: string;
  readonly typeKey: string;
  readonly name: string;
  readonly amountMinor: number | null;
  readonly percent: string | null;
  readonly per: 'year' | 'month';
  readonly from: string;
  readonly to: string | null;
  readonly note: string | null;
  readonly running: boolean;
  readonly yearMinor: number | null;
}

export interface Award {
  readonly id: string;
  readonly typeKey: string;
  readonly name: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly on: string;
  readonly note: string | null;
  readonly cycleId: string | null;
}

export interface Rating {
  readonly id: string;
  readonly score: string;
  readonly scaleMin: number;
  readonly scaleMax: number;
  readonly tier: Tier;
  readonly periodTo: string;
  readonly source: 'performance' | 'compensation';
  readonly superseded: boolean;
}

/** One person's page, and an employee's own. */
export interface PersonData {
  /** Absent for somebody with nothing recorded yet. */
  readonly row?: Row;
  readonly employee: Named & {
    readonly email: string | null;
    readonly department: string | null;
    readonly location: string | null;
    readonly entity: string | null;
    readonly managerId: string | null;
    readonly manager: string | null;
    readonly start: string | null;
    readonly end: string | null;
    readonly grade: string | null;
    readonly excluded: boolean;
    readonly source: 'people' | 'compensation';
  };
  readonly history: readonly Step[];
  readonly recurring: readonly Recurring[];
  readonly awards: readonly Award[];
  readonly ratings: readonly Rating[];
  readonly currency: string;
  readonly weeklyHours: string;
  /** The office's page only. */
  readonly components?: readonly Component[];
  readonly pending?: readonly {
    readonly id: string;
    readonly cycleId: string | null;
    readonly state: ProposalState;
  }[];
  readonly choices?: {
    readonly grades: readonly string[];
    readonly departments: readonly string[];
    readonly locations: readonly string[];
    readonly entities: readonly string[];
  };
  readonly canEdit?: boolean;
  readonly canRequest?: boolean;
}

export interface Range {
  readonly min: string;
  readonly max: string;
}

export interface Proposal {
  readonly id: string;
  readonly cycleId: string | null;
  readonly personId: string;
  readonly amountMinor: number;
  readonly currency: string;
  readonly yearMinor: number | null;
  readonly pct: string | null;
  readonly compaAfter: string | null;
  readonly zoneAfter: Zone | null;
  readonly grade: string | null;
  readonly awardMinor: number | null;
  readonly awardTypeKey: string | null;
  readonly reason: Reason;
  readonly note: string | null;
  readonly state: ProposalState;
  readonly awaiting: string | null;
  readonly awaitingName: string | null;
  readonly proposerId: string | null;
  readonly proposerName: string | null;
  readonly effectiveFrom: string | null;
  readonly checks: readonly Check[];
  readonly trail: readonly {
    readonly act: 'submitted' | 'approved' | 'returned' | 'withdrawn' | 'changed' | 'applied';
    readonly at: string;
    readonly note: string | null;
    readonly name: string | null;
  }[];
  readonly updatedAt: string;
}

/** A person in a cycle or a request: as they stood on its day, and what is proposed. */
export interface SheetRow extends Row {
  readonly range: Range | null;
  readonly proposal: Proposal | null;
  readonly acts: readonly ProposalAct[];
  readonly canPropose?: boolean;
  readonly forMe?: boolean;
}

export type Budget =
  | { readonly kind: 'none' }
  | { readonly kind: 'percent'; readonly percent: string; readonly hard: boolean }
  | {
      readonly kind: 'amounts';
      readonly amounts: readonly { readonly currency: string; readonly amountMinor: number }[];
      readonly hard: boolean;
    };

export type Matrix = Readonly<Record<Tier | 'unrated', Readonly<Record<Zone | 'none', Range>>>>;

export interface BudgetUse {
  readonly currency: string;
  readonly people: number;
  readonly proposed: number;
  readonly baseMinor: number;
  readonly budgetMinor: number | null;
  readonly spentMinor: number;
  readonly awardsMinor: number;
  readonly leftMinor: number | null;
  readonly over: boolean;
}

export interface CycleBrief {
  readonly id: string;
  readonly name: string;
  readonly state: CycleState;
  readonly effectiveFrom: string;
  readonly dueOn: string | null;
  readonly waiting: number;
  readonly forMe?: number;
}

/** What a cycle's eligibility is picked from. The office's to read. */
export interface CycleChoices {
  readonly departments: readonly string[];
  readonly locations: readonly string[];
}

export interface CyclesData {
  readonly cycles: readonly CycleBrief[];
  readonly canEdit: boolean;
  readonly choices?: CycleChoices;
  readonly currency?: string;
  readonly today: string;
}

export interface CycleData {
  readonly cycle: {
    readonly id: string;
    readonly name: string;
    readonly state: CycleState;
    readonly effectiveFrom: string;
    readonly cutoff: string;
    readonly dueOn: string | null;
    /** The office's to read. */
    readonly departments?: readonly string[];
    readonly locations?: readonly string[];
    readonly added?: readonly { readonly personId: string; readonly name: string | null }[];
    readonly removed?: readonly { readonly personId: string; readonly name: string | null }[];
    readonly budget?: Budget;
    readonly matrix?: Matrix;
    readonly trail?: readonly {
      readonly from: CycleState | null;
      readonly to: CycleState;
      readonly at: string;
      readonly reason: string | null;
      readonly name: string | null;
    }[];
  };
  readonly acts: readonly CycleAct[];
  readonly phase: 'open' | 'review' | 'closed';
  readonly views: Readonly<Record<string, number>>;
  readonly groups: readonly Grouped<SheetRow>[];
  readonly next: string | null;
  readonly totals: readonly Totals[];
  readonly options: Options;
  readonly count: { readonly shown: number; readonly all: number };
  readonly progress: {
    readonly people: number;
    readonly proposed: number;
    readonly submitted: number;
    readonly approved: number;
  };
  readonly budget: readonly BudgetUse[];
  readonly hard: boolean;
  readonly awards: readonly Component[];
  readonly grades: readonly string[];
  readonly canEdit: boolean;
  readonly choices?: CycleChoices;
  readonly currency?: string;
  readonly today: string;
}

export interface RequestsData {
  readonly rows: readonly SheetRow[];
  readonly views: { readonly open: number; readonly done: number };
  /** Who the reader manages directly: who a new request can be for. */
  readonly reports: readonly SheetRow[];
  readonly awards: readonly Component[];
  readonly grades: readonly string[];
  readonly canRequest: boolean;
  readonly today: string;
}

export interface Band {
  readonly id: string;
  readonly grade: string;
  readonly currency: string;
  readonly location: string | null;
  readonly minMinor: number;
  readonly midMinor: number;
  readonly maxMinor: number;
  readonly effectiveFrom: string;
  readonly source: 'people' | 'compensation';
  readonly people?: number;
  readonly zones?: Readonly<Record<Zone, number>>;
  readonly earlier?: readonly Band[];
}

export interface BandsData {
  readonly bands: readonly Band[];
  readonly upcoming: readonly Band[];
  readonly unbanded: readonly string[];
  readonly choices: {
    readonly grades: readonly string[];
    readonly locations: readonly string[];
    readonly currencies: readonly string[];
  };
  readonly currency: string;
  readonly today: string;
  readonly canEdit?: boolean;
}

export interface Brief extends Named {
  readonly department: string | null;
  readonly currency: string | null;
  readonly amountMinor: number | null;
  readonly basis: Basis | null;
  readonly lastChange: Row['lastChange'];
  readonly upcoming: Row['upcoming'];
  readonly checks: readonly Check[];
}

export interface OverviewData {
  readonly people: number;
  readonly totals: readonly Totals[];
  readonly counts: Readonly<Record<string, number>>;
  readonly zones: Readonly<Record<Zone, number>>;
  readonly currency: string;
  readonly departments: readonly {
    readonly name: string | null;
    readonly people: number;
    readonly yearMinor: number;
  }[];
  readonly attention: readonly Brief[];
  readonly changed: readonly Brief[];
  readonly upcoming: readonly Brief[];
  readonly cycles: readonly CycleBrief[];
  readonly requests: number;
  readonly canEdit: boolean;
  readonly today: string;
}

export interface Settings {
  readonly currency: string;
  readonly weeklyHours: string;
  readonly partners: readonly string[];
  readonly managersSeeTeam: boolean;
  readonly employeesSeeOwn: boolean;
  readonly cuts: readonly [number, number];
  readonly csv: 'comma' | 'semicolon';
}

export interface SettingsData {
  readonly settings: Settings;
  readonly partners: readonly {
    readonly personId: string;
    readonly name: string | null;
    readonly photo?: string;
  }[];
  readonly canEdit: boolean;
}

export interface ComponentsData {
  readonly components: readonly Component[];
  readonly categories: readonly string[];
  readonly canEdit: boolean;
}

export interface FileAnswer {
  readonly filename: string;
  readonly mediaType: string;
  readonly base64: string;
}

export interface ImportAnswer {
  readonly rows: number;
  readonly written: number;
  readonly columns: readonly string[];
  readonly problems: readonly { readonly line: number; readonly message: string }[];
  readonly preview: boolean;
}
