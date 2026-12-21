import type * as z from 'zod';
import type {
  Actor,
  ModuleActivity,
  ExportCompleted,
  FullValuesDecided,
  FullValuesIssued,
  FullValuesRequested,
  ImportCompleted,
  ImportFailed,
  PersonIdentifierRevealed,
  SettingsActivityRecorded,
  SupportSessionStarted,
  TenantAdministratorNamed,
  ViewAsEnded,
  ViewAsStarted,
} from '@kithena/contracts';

/**
 * One line of the activity log: who did what, when, to what, in words.
 *
 * It never holds a value. Every field below is a word the log chose, an id, a
 * label somebody gave a setting, or a reason somebody typed to justify what
 * they did — never a salary, an identifier, or what a record says. The events
 * it is made from were built not to carry one, and this takes only words from
 * them, so the log cannot show a viewer what the record would not.
 */

/** Filterable. A module a company lacks contributes none of its areas. */
export const AREAS = [
  'fields',
  'organisation',
  'roles',
  'integrations',
  'imports_exports',
  'sensitive_access',
  'sign_in',
  // Every module's own activity (`<module>.activity.recorded`).
  'settings',
  'records',
  'access',
  'ai',
] as const;
export type Area = (typeof AREAS)[number];

export const ACTOR_KINDS = ['person', 'support', 'system', 'integration'] as const;
export type ActorKind = (typeof ACTOR_KINDS)[number];

export interface EntryActor {
  readonly kind: ActorKind;
  /** The account that acted; for support, the one whose rights it used. Null for system and integrations. */
  readonly accountId: string | null;
  /** The back-office operator, when Kithena support acted. */
  readonly onBehalfOf: string | null;
  /**
   * How the company's log names that operator — their work address, from the
   * sign-in — so support reads "Kithena support (jane@kithena.com)". Null
   * for everybody else, and on an action whose sign-in names them instead.
   */
  readonly operatorLabel: string | null;
}

export interface EntrySubject {
  /** `person`, `account`, `setting` … or a module's own: `cycle`, `document`, `job`. */
  readonly kind: string;
  readonly id: string | null;
  /** Its name at the time, in words. Never a person's value. */
  readonly label: string | null;
}

export interface Entry {
  readonly tenantId: string;
  /** Unique per tenant: a redelivered event is not a second entry. */
  readonly sourceEventId: string;
  readonly occurredAt: string;
  readonly recordedAt: string;
  readonly module: Module;
  readonly area: Area;
  readonly action: string;
  readonly detail: string | null;
  readonly actor: EntryActor;
  readonly subject: EntrySubject | null;
  readonly reason: string | null;
  /** A refused attempt is a line of the log too. */
  readonly outcome: 'done' | 'refused';
  /** The surface a module's act came from ("Web", "Slack", "Ask Kithena"); null for People's and identity's. */
  readonly via: string | null;
  /** Proposed by AI, and confirmed by the person. */
  readonly ai: boolean;
}

/** Who the log hears from: identity, and every module that keeps an activity log. */
export const MODULES = [
  'people',
  'identity',
  'timeoff',
  'documents',
  'recruiting',
  'onboarding',
  'performance',
  'payroll',
  'compensation',
] as const;
export type Module = (typeof MODULES)[number];

/** The modules that raise `<module>.activity.recorded`. */
const ACTIVITY_MODULES = [
  'timeoff',
  'documents',
  'recruiting',
  'onboarding',
  'performance',
  'payroll',
  'compensation',
] as const;

/** An envelope, already parsed against its contract. */
export interface SourceEvent {
  readonly eventId: string;
  readonly eventName: string;
  readonly tenantId: string;
  readonly occurredAt: string;
  readonly recordedAt: string;
  readonly actor: Actor;
  readonly payload: unknown;
}

type Payload<T extends { payload: z.ZodType }> = z.infer<T['payload']>;

/** The envelope's actor, as the log names it: support is never the account it signed in as. */
export function actorOf(actor: Actor): EntryActor {
  switch (actor.kind) {
    case 'user':
      return actor.onBehalfOf === undefined
        ? { kind: 'person', accountId: actor.userId, onBehalfOf: null, operatorLabel: null }
        : {
            kind: 'support',
            accountId: actor.userId,
            onBehalfOf: actor.onBehalfOf,
            operatorLabel: null,
          };
    case 'integration':
      return { kind: 'integration', accountId: null, onBehalfOf: null, operatorLabel: null };
    case 'system':
      return { kind: 'system', accountId: null, onBehalfOf: null, operatorLabel: null };
  }
}

const plural = (n: number, one: string, many = `${one}s`): string =>
  `${String(n)} ${n === 1 ? one : many}`;

/** What an event says, before the envelope's facts are put around it. */
type Said = Pick<Entry, 'module' | 'area' | 'action'> &
  Partial<Pick<Entry, 'detail' | 'subject' | 'reason' | 'actor' | 'outcome' | 'via' | 'ai'>>;

/** A module's own act, in its own words: the payload is already the log's shape. */
const activity =
  (module: Module) =>
  (p: ModuleActivity): Said => ({
    module,
    area: p.area,
    action: p.action,
    detail: p.detail,
    subject:
      p.subjectKind === null
        ? null
        : { kind: p.subjectKind, id: p.subjectId, label: p.subjectLabel },
    reason: p.reason,
    outcome: p.outcome,
    via: p.via,
    ai: p.ai,
  });

/** Each event the log keeps, and how it reads. Anything not here is not the log's. */
const SAYS: Readonly<Record<string, (payload: never) => Said>> = {
  'people.settings.activity_recorded': (p: Payload<typeof SettingsActivityRecorded>) => ({
    module: 'people',
    area: p.area,
    action: p.action,
    detail: p.detail,
    subject: p.subject === null ? null : { kind: 'setting', id: null, label: p.subject },
    reason: p.reason,
  }),

  'people.import.completed': (p: Payload<typeof ImportCompleted>) => {
    const parts = [
      p.counts.created > 0 ? `${String(p.counts.created)} added` : null,
      p.counts.updated > 0 ? `${String(p.counts.updated)} changed` : null,
      p.counts.blocked > 0 ? `${String(p.counts.blocked)} blocked` : null,
    ].filter((x) => x !== null);
    return {
      module: 'people',
      area: 'imports_exports',
      action: 'Imported people',
      detail: parts.length === 0 ? 'Nothing changed.' : `${parts.join(', ')}.`,
      subject: { kind: 'import', id: p.importId, label: null },
    };
  },

  'people.import.failed': (p: Payload<typeof ImportFailed>) => ({
    module: 'people',
    area: 'imports_exports',
    action: 'Import failed',
    detail: p.reason,
    subject: { kind: 'import', id: p.importId, label: null },
  }),

  'people.export.completed': (p: Payload<typeof ExportCompleted>) => ({
    module: 'people',
    area: 'imports_exports',
    action: 'Exported people',
    detail: `${plural(p.rowCount, 'person', 'people')}, ${plural(p.attributeKeys.length, 'field')}, as ${p.format.toUpperCase()}.`,
    subject: { kind: 'export', id: p.exportId, label: null },
    reason: p.reason,
  }),

  'people.export.full_values_requested': (p: Payload<typeof FullValuesRequested>) => ({
    module: 'people',
    area: 'sensitive_access',
    action: 'Asked for full values',
    detail: `${plural(p.attributeKeys.length, 'field')}.`,
    subject: { kind: 'request', id: p.requestId, label: null },
    reason: p.reason,
  }),

  'people.export.full_values_decided': (p: Payload<typeof FullValuesDecided>) => ({
    module: 'people',
    area: 'sensitive_access',
    action:
      p.decision === 'approved'
        ? 'Approved a full-values request'
        : 'Turned down a full-values request',
    subject: { kind: 'request', id: p.requestId, label: null },
    reason: p.note,
  }),

  'people.export.full_values_issued': (p: Payload<typeof FullValuesIssued>) => ({
    module: 'people',
    area: 'sensitive_access',
    action: 'Issued a full-values file',
    detail: `${plural(p.rowCount, 'person', 'people')}, ${plural(p.attributeKeys.length, 'field')}.`,
    subject: { kind: 'request', id: p.requestId, label: null },
  }),

  'people.export.full_values_downloaded': (p: { requestId: string }) => ({
    module: 'people',
    area: 'sensitive_access',
    action: 'Downloaded a full-values file',
    subject: { kind: 'request', id: p.requestId, label: null },
  }),

  'people.export.full_values_expired': (p: { requestId: string }) => ({
    module: 'people',
    area: 'sensitive_access',
    action: 'A full-values request lapsed undecided',
    subject: { kind: 'request', id: p.requestId, label: null },
  }),

  'people.person.identifier_revealed': (p: Payload<typeof PersonIdentifierRevealed>) => ({
    module: 'people',
    area: 'sensitive_access',
    action: 'Read an identifier in full',
    // The field's key, which names the field and holds nothing of anybody's.
    detail: `Field: ${p.attributeKey}.`,
    subject: { kind: 'person', id: p.personId, label: null },
  }),

  'identity.support.session_started': (p: Payload<typeof SupportSessionStarted>) => ({
    module: 'identity',
    area: 'sign_in',
    action: 'Kithena support signed in',
    subject: { kind: 'session', id: p.sessionId, label: null },
    reason: p.reason,
    actor: {
      kind: 'support',
      accountId: p.accountId,
      onBehalfOf: p.operatorId,
      operatorLabel: p.operatorEmail,
    },
  }),

  // A People administrator viewing the app as an employee, read-only: the one
  // path by which an administrator reads what only the employee may, so the
  // log says whether special-category data was visible.
  'identity.view_as.started': (p: Payload<typeof ViewAsStarted>) => ({
    module: 'identity',
    area: 'sensitive_access',
    action: 'Started viewing as',
    detail: viewedSpecial(p.specialCategory),
    subject: { kind: 'account', id: p.subjectAccountId, label: null },
    reason: p.reason,
    actor: { kind: 'person', accountId: p.adminAccountId, onBehalfOf: null, operatorLabel: null },
  }),

  'identity.view_as.ended': (p: Payload<typeof ViewAsEnded>) => ({
    module: 'identity',
    area: 'sensitive_access',
    action: 'Stopped viewing as',
    detail: `${p.endedBy === 'admin' ? 'Ended by them.' : 'Ended at the 30-minute limit.'} ${viewedSpecial(p.specialCategory)}`,
    subject: { kind: 'account', id: p.subjectAccountId, label: null },
    reason: p.reason,
    // Whose view it was, whichever ended it.
    actor: { kind: 'person', accountId: p.adminAccountId, onBehalfOf: null, operatorLabel: null },
  }),

  'identity.tenant.administrator_named': (p: Payload<typeof TenantAdministratorNamed>) =>
    administrator('Named', p.entitlement, p.accountId, p.namedBy),

  'identity.tenant.administrator_removed': (p: {
    entitlement: string;
    accountId: string;
    removedBy: string | null;
  }) => administrator('Removed', p.entitlement, p.accountId, p.removedBy),

  ...Object.fromEntries(ACTIVITY_MODULES.map((m) => [`${m}.activity.recorded`, activity(m)])),
};

const viewedSpecial = (visible: boolean): string =>
  visible
    ? 'Special-category data was visible: the employee’s view shows it.'
    : 'No special-category data was visible.';

/** A module as a sentence names it, where its key alone would read wrong. */
const MODULE_NAMES: Readonly<Record<string, string>> = { people: 'People', timeoff: 'Time Off' };

/** The administrators of a module the back office names: `module.performance` → `performance`. */
export const moduleOf = (entitlement: string): string => entitlement.replace(/^module\./, '');

/** The back office naming or removing a module's administrator: Kithena support, when it says who. */
function administrator(
  verb: 'Named' | 'Removed',
  entitlement: string,
  accountId: string,
  operator: string | null,
): Said {
  const key = moduleOf(entitlement);
  const name = MODULE_NAMES[key] ?? `${key.charAt(0).toUpperCase()}${key.slice(1)}`;
  return {
    module: 'identity',
    area: 'roles',
    action: `${verb} an administrator of ${name}`,
    subject: { kind: 'account', id: accountId, label: null },
    ...(operator === null
      ? {}
      : {
          actor: {
            kind: 'support' as const,
            accountId: null,
            onBehalfOf: operator,
            operatorLabel: null,
          },
        }),
  };
}

/** Whether the log keeps this event at all. */
export const kept = (eventName: string): boolean => eventName in SAYS;

/** The entry an event becomes, or null for one the log does not keep. */
export function entryFrom(event: SourceEvent): Entry | null {
  const say = SAYS[event.eventName];
  if (say === undefined) return null;
  const said = say(event.payload as never);
  return {
    tenantId: event.tenantId,
    sourceEventId: event.eventId,
    occurredAt: event.occurredAt,
    recordedAt: event.recordedAt,
    module: said.module,
    area: said.area,
    action: said.action,
    detail: said.detail ?? null,
    actor: said.actor ?? actorOf(event.actor),
    subject: said.subject ?? null,
    reason: said.reason ?? null,
    outcome: said.outcome ?? 'done',
    via: said.via ?? null,
    ai: said.ai ?? false,
  };
}
