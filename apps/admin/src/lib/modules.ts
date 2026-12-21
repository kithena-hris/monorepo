import { ADMINISTERED_MODULES, OFFERED_MODULES, type ModuleEntitlement } from '@kithena/contracts';

/**
 * What an operator reads beside each module they can switch on (PEO-114).
 * The list itself is the contract's; only the words are the back office's.
 */
const WORDS: Record<string, { label: string; description: string }> = {
  'module.people': {
    label: 'People',
    description: 'Employee records, the directory, onboarding and imports.',
  },
  'module.timeoff': {
    label: 'Time off',
    description: 'Leave requests, approvals and balances.',
  },
  'module.documents': {
    label: 'Documents',
    description: 'Contracts, policies and payslips, with signatures and retention.',
  },
  'module.recruiting': {
    label: 'Recruiting',
    description: 'Job ads, the public job site, candidates, interviews and offers.',
  },
  'module.onboarding': {
    label: 'Onboarding',
    description: 'New hires’ plans, tasks for HR and IT, buddies, check-ins and probation.',
  },
  'module.performance': {
    label: 'Performance',
    description: 'Review cycles, feedback, goals, learning and calibration.',
  },
  'module.payroll': {
    label: 'Payroll',
    description: 'Each month’s preliminary pay for every employee, approved and exported.',
  },
  'module.compensation': {
    label: 'Compensation',
    description: 'Everybody’s pay and its history, pay bands, and review cycles with budgets.',
  },
};

export const MODULE_CHOICES: readonly {
  readonly key: ModuleEntitlement;
  readonly label: string;
  readonly description: string;
  /** Switching it on names who administers it (PEO-112). */
  readonly administered: boolean;
}[] = OFFERED_MODULES.map((key) => ({
  key,
  label: WORDS[key]?.label ?? key,
  description: WORDS[key]?.description ?? '',
  administered: ADMINISTERED_MODULES.includes(key),
}));

/** The name an operator knows a module by. */
export function moduleLabel(key: string): string {
  return WORDS[key]?.label ?? key;
}

/** A module's administrator role, as an operator reads it; the key when unknown. */
const ROLE_WORDS: Record<string, string> = {
  people_admin: 'People administrator',
  hr: 'HR',
};

export function roleLabel(role: string): string {
  return ROLE_WORDS[role] ?? role;
}

/** The role in a sentence: "without a People administrator", "without HR". */
export function rolePhrase(role: string): string {
  return role === 'people_admin' ? 'a People administrator' : roleLabel(role);
}

/** Who holds a module's administrator roles, as the module last reported it. */
export interface ModuleRoles {
  readonly asOf: string;
  readonly administratorRoles: readonly string[];
  readonly holders: readonly { readonly accountId: string; readonly roles: readonly string[] }[];
}
