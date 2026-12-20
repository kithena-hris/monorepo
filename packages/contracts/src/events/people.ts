import * as z from 'zod';
import { defineEvent } from '../event.js';
import { CalendarDate, Instant, LegalEntityId, Money, PersonId, Period } from '../primitives.js';
import {
  policy,
  asContact,
  asFreeText,
  asIdentity,
  asInternal,
  asPublic,
} from '../classification.js';
import { AttributeKey, LocalizedString, SectionKey } from '../people/primitives.js';
import { AttributeDataType } from '../people/data-type.js';
import { ClassificationSchema, FieldPolicySchema } from '../people/policy.js';
import { Requiredness } from '../people/requiredness.js';
import { AttributeOrigin, ViewerScope, WriterRole } from '../people/attribute-definition.js';

export const EmploymentStatus = z.enum(['pending', 'active', 'on_leave', 'notice', 'terminated']);

/**
 * The lifecycle as §8.1 defines it, which is longer than `EmploymentStatus`.
 *
 * Both exist because they answer different questions. `EmploymentStatus` is
 * what a consumer of `person.hired` needs — is this person working here. This
 * is the record's own state machine, which starts before employment does:
 * a `provisional` record is an account with nobody's details in it yet, and
 * `discarded` is the only state a hard delete is permitted from.
 */
export const PersonState = z.enum([
  'provisional',
  'pre_hire',
  /** Hired and signed up to their account, not started yet: completing onboarding. */
  'onboarding',
  'active',
  'on_leave',
  'notice',
  'terminated',
  'discarded',
  /** Absorbed into another record as a duplicate (PEO-074): a tombstone. */
  'merged',
]);

const PersonName = z.object({
  given: z.string().min(1).register(policy, asIdentity()),
  family: z.string().min(1).register(policy, asIdentity()),
  /** Display order differs by locale. Store the parts, format at the edge. */
  preferred: z.string().nullable().register(policy, asIdentity()),
});

/** Whether People owns this record or is mirroring somebody else's system. */
const SourceOfRecord = z.enum(['own', 'external']).register(policy, asPublic());

/** Which published version the record was written under. */
const SchemaVersion = z.int().positive().register(policy, asPublic());

/* ------------------------------------------------------- what may travel -- */

/**
 * One attribute that changed, and the rule about whether its value comes too.
 *
 * §10.3 in three lines, enforced at parse time rather than trusted to the
 * caller:
 *
 *   always     the key, its section, its classification, the fact of change
 *   sometimes  the value, when the definition says `includeInEvents`
 *   never      an encrypted attribute, a special-category attribute
 *
 * The refusal is here, on the contract, because a Kafka topic is a durable
 * replayable copy of whatever is put on it. A filter in the publisher is a
 * filter one code path can skip; a payload that cannot be *constructed* with
 * a salary in it is the version that survives somebody wiring up a new
 * producer in a hurry. A consumer that needs a value it was not sent reads it
 * back through the API, where authorization applies per field — one extra
 * round trip, against years of retention on a mistake.
 */
export const ChangedAttribute = z
  .object({
    key: AttributeKey,
    sectionKey: SectionKey,
    /** The label, not the whole policy. A consumer decides how to treat it. */
    classification: ClassificationSchema,
    /** Whether the value lives in `people.person_secret`. */
    encrypted: z.boolean().register(policy, asPublic()),
    /**
     * Present only when the definition opted in.
     *
     * Classified confidential rather than by the attribute's own policy,
     * because the registry is per tenant and this schema is not: the static
     * walk has to assume the most sensitive thing a tenant could put here.
     * That makes it a redaction path and an AI deny-list entry for every
     * tenant, which is the right default for a field whose contents nobody
     * can predict at build time.
     */
    value: z.unknown().optional().register(policy, {
      classification: 'confidential',
      piiKind: 'none',
      exportable: true,
      aiEligible: false,
    }),
  })
  .refine((a) => a.classification !== 'special-category' || a.value === undefined, {
    message: 'special-category values never travel on an event',
    path: ['value'],
  })
  .refine((a) => !a.encrypted || a.value === undefined, {
    message: 'an encrypted value never travels on an event',
    path: ['value'],
  });
export type ChangedAttribute = z.infer<typeof ChangedAttribute>;

/* ---------------------------------------------------------- schema events -- */

/**
 * Schema events carry field **definitions**, never employee values.
 *
 * A consumer wanting the whole shape fetches the published artifact by version
 * — that is what `schema.published` is for. These say a thing changed and what
 * kind of thing it was, at a summary level, which is everything an integrator
 * needs to decide whether to re-read the artifact.
 */
export const SectionCreated = defineEvent(
  'people.schema.section_created',
  1,
  z.object({
    sectionKey: SectionKey,
    label: LocalizedString,
    order: z.int().nonnegative().register(policy, asInternal()),
    /** The default every attribute in the section inherits. */
    /* Arrays are leaves to the codegen walk, which descends into objects and
     * not into element schemas. Classifying the array is therefore the honest
     * place: it is what reaches the redaction paths and the deny list. */
    defaultVisibility: z.array(ViewerScope).register(policy, asPublic()),
    origin: AttributeOrigin,
  }),
);

export const SectionUpdated = defineEvent(
  'people.schema.section_updated',
  1,
  z.object({
    sectionKey: SectionKey,
    /** Field names, never their old or new contents. */
    fieldsChanged: z.array(z.string()).register(policy, asInternal()),
  }),
);

export const SectionArchived = defineEvent(
  'people.schema.section_archived',
  1,
  z.object({ sectionKey: SectionKey }),
);

export const AttributeCreated = defineEvent(
  'people.schema.attribute_created',
  1,
  z.object({
    attributeKey: AttributeKey,
    sectionKey: SectionKey,
    label: LocalizedString,
    dataType: AttributeDataType,
    cardinality: z.enum(['single', 'repeating']).register(policy, asPublic()),
    requiredness: Requiredness,
    ownership: z.array(WriterRole).register(policy, asPublic()),
    visibility: z.array(ViewerScope).register(policy, asPublic()),
    /**
     * The whole policy, because this is the event the runtime registry in
     * PEO-034 builds its redaction paths from. A consumer that learns a field
     * exists and not how it is classified has learned the dangerous half.
     */
    classification: FieldPolicySchema,
    origin: AttributeOrigin,
  }),
);

export const AttributeUpdated = defineEvent(
  'people.schema.attribute_updated',
  1,
  z.object({
    attributeKey: AttributeKey,
    fieldsChanged: z.array(z.string()).register(policy, asInternal()),
    /**
     * Whether the field became required, stopped being, or neither.
     *
     * Called out rather than left inside `fieldsChanged`, because this is the
     * transition that makes four hundred records incomplete and a consumer
     * driving a task list needs to notice it without diffing two artifacts.
     */
    requirednessTransition: z
      .enum(['tightened', 'loosened', 'unchanged'])
      .register(policy, asPublic()),
  }),
);

export const AttributeArchived = defineEvent(
  'people.schema.attribute_archived',
  1,
  z.object({
    attributeKey: AttributeKey,
    /**
     * Whether the values survive the archive.
     *
     * They normally do — a deprecated field is hidden from forms, still
     * exported and still in history, which is the honest alternative to
     * deleting a field somebody's integration reads.
     */
    valuesKept: z.boolean().register(policy, asPublic()),
  }),
);

export const SchemaPublished = defineEvent(
  'people.schema.published',
  1,
  z.object({
    schemaVersion: SchemaVersion,
    /** Of the version document. Two publishes of identical content differ. */
    checksum: z.string().length(64).register(policy, asPublic()),
    counts: z.object({
      sections: z.int().nonnegative().register(policy, asInternal()),
      attributes: z.int().nonnegative().register(policy, asInternal()),
      added: z.int().nonnegative().register(policy, asInternal()),
      tightened: z.int().nonnegative().register(policy, asInternal()),
      archived: z.int().nonnegative().register(policy, asInternal()),
    }),
    /** Where the full artifact is. The event never carries the document. */
    artifactUrl: z.url().register(policy, asInternal()),
    /**
     * Why, when the system published rather than a person: "Duplicate
     * sections merged". Absent or null for a person's publish.
     */
    reason: z.string().max(200).nullable().optional().register(policy, asInternal()),
  }),
);

/* ---------------------------------------------------------- person events -- */

export const PersonProvisioned = defineEvent(
  'people.person.provisioned',
  1,
  z.object({
    personId: PersonId,
    /** The account this record was created from. Nothing else is known yet. */
    identityAccountId: z.uuid().register(policy, asPublic()),
    workEmail: z.email().register(policy, asContact()),
    timeZone: z.string().register(policy, asInternal()),
    employmentStart: CalendarDate,
  }),
);

/**
 * A person and an identity account were connected.
 *
 * `direction` because both happen: People provisions a hire and identity
 * creates the account, or a tenant buys People later and a reconciliation run
 * finds an account with no person. A consumer counting one path needs to know
 * which it is looking at.
 */
export const PersonIdentityLinked = defineEvent(
  'people.person.identity_linked',
  1,
  z.object({
    personId: PersonId,
    identityAccountId: z.uuid().register(policy, asPublic()),
    direction: z.enum(['person_first', 'account_first']).register(policy, asPublic()),
  }),
);

export const PersonHired = defineEvent(
  'people.person.hired',
  1,
  z.object({
    personId: PersonId,
    /** The account this person signs in with, when they have one. */
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
    /**
     * Null when the tenant's published schema has no legal entity attribute.
     * Nothing had ever published this event when it was relaxed (PEO-095), so
     * no consumer had seen it non-null.
     */
    legalEntityId: LegalEntityId.nullable(),
    name: PersonName,
    workEmail: z.email().register(policy, asContact()),
    employment: Period,
    status: EmploymentStatus.register(policy, asPublic()),
    managerId: PersonId.nullable(),
    orgUnitId: z.uuid().nullable().register(policy, asPublic()),
    /**
     * Which published version this record was written under.
     *
     * On the event as well as the row because a DSAR export is generated from
     * the version the record was written under, and a consumer replaying the
     * stream years later has no other way to know which shape it is reading.
     */
    schemaVersion: SchemaVersion,
    sourceOfRecord: SourceOfRecord,
  }),
);

/**
 * A person as People holds them now: the facts every module's member list is
 * made of, in one event, for a module that missed the ones that built them.
 *
 * People writes one for everybody when a company's modules change, so a module
 * switched on later learns everyone already there, whenever they were hired;
 * a consumer upserts its member from it, idempotent by person. Never a value
 * beyond those facts: no pay, no special-category field, no custom field but
 * the job title.
 */
export const PersonSnapshot = defineEvent(
  'people.person.snapshot',
  1,
  z.object({
    personId: PersonId,
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
    name: PersonName,
    workEmail: z.email().register(policy, asContact()),
    status: EmploymentStatus.register(policy, asPublic()),
    hireDate: CalendarDate.nullable(),
    lastWorkingDay: CalendarDate.nullable(),
    managerId: PersonId.nullable(),
    orgUnitId: z.uuid().nullable().register(policy, asPublic()),
    locationId: z.uuid().nullable().register(policy, asPublic()),
    legalEntityId: LegalEntityId.nullable(),
    /** Titles are free text somebody typed, so they are treated as such. */
    title: z.string().max(300).nullable().register(policy, asFreeText()),
  }),
);

export const PersonProfileUpdated = defineEvent(
  'people.person.profile_updated',
  1,
  z.object({
    personId: PersonId,
    /** The account this person signs in with, when they have one. */
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
    /* Confidential as a whole, because what a tenant put in it is unknowable
     * at build time. That makes the array a redaction path and a deny-list
     * entry for every tenant, which is the right default for a field whose
     * contents nobody can predict. */
    changed: z.array(ChangedAttribute).min(1).register(policy, {
      classification: 'confidential',
      piiKind: 'none',
      exportable: true,
      aiEligible: false,
    }),
    schemaVersion: SchemaVersion,
    /**
     * Keys that require approval and were applied without it, because an HR
     * user chose to (PEO-077): the import's "apply sensitive values without
     * approval". Absent when there were none.
     */
    appliedWithoutApproval: z.array(AttributeKey).min(1).optional().register(policy, asInternal()),
  }),
);

/**
 * Values recorded earlier, dated ahead, came into force today on the person's
 * own calendar (PEO-124, PRD §8.5, §10.2).
 *
 * The write that recorded them raised `profile_updated` then, with the future
 * `effectiveFrom` on its envelope — the change is scheduled. This is the day
 * it holds: the projection moved, and the domain's own events (`manager_changed`,
 * `org_changed`, `identity_facts_changed`) are raised beside it, dated the same.
 * The same payload and the same §10.3 rules as `profile_updated`: keys,
 * sections and classifications always, a value only where the attribute opted
 * in.
 */
export const PersonAttributeEffective = defineEvent(
  'people.person.attribute_effective',
  1,
  z.object({
    personId: PersonId,
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
    // Confidential as a whole, for `profile_updated`'s reason.
    changed: z.array(ChangedAttribute).min(1).register(policy, {
      classification: 'confidential',
      piiKind: 'none',
      exportable: true,
      aiEligible: false,
    }),
    schemaVersion: SchemaVersion,
  }),
);

/**
 * A value scheduled ahead was refused on its day (PEO-124, PRD §8.5): the
 * domain would not make the move then — a transfer for somebody who has since
 * given notice. Raised once per scheduled row; HR's grid carries a
 * `scheduled_change_refused` row until the value is corrected or replaced.
 * Which row, which key and the refusal's code, never the value.
 */
export const PersonScheduledChangeRefused = defineEvent(
  'people.person.scheduled_change_refused',
  1,
  z.object({
    personId: PersonId,
    /** The history row that did not come into force. */
    historyId: z.uuid().register(policy, asPublic()),
    attributeKey: AttributeKey,
    /** The domain's refusal code, e.g. `TRANSFER_ON_NOTICE`. */
    reason: z
      .string()
      .regex(/^[A-Z][A-Z0-9_]*$/)
      .register(policy, asPublic()),
  }),
);

/**
 * The facts identity keeps a copy of changed, with their values.
 *
 * §5: People is the source of record for a linked person's name and start
 * date, and identity caches both because the WebAuthn prompt and the
 * enrolment gate cannot wait for a module the tenant may not have bought.
 * `profile_updated` cannot carry them: a name is `confidential`, and §10.3
 * keeps confidential values off that event. This is the one narrow exception,
 * and it is narrow on purpose — two facts, one consumer, and raised only for a
 * person who has an account to correct.
 *
 * Each fact is the whole current value, not a delta, so a consumer can apply
 * the latest one it has seen and ignore the rest. Null means People holds no
 * value yet, and identity keeps its own. When it took effect and when it was
 * recorded are the envelope's `effectiveFrom` and `occurredAt`.
 */
export const PersonIdentityFactsChanged = defineEvent(
  'people.person.identity_facts_changed',
  1,
  z.object({
    personId: PersonId,
    identityAccountId: z.uuid().register(policy, asPublic()),
    name: PersonName.nullable(),
    employmentStart: CalendarDate.nullable(),
  }),
);

/**
 * A correction, which is never an overwrite.
 *
 * `supersedes` names the history row this replaces. A salary typo corrected
 * three months later must not read as a pay cut followed by a raise, and the
 * only way that holds is if a correction is a typed event rather than an
 * UPDATE somebody ran.
 */
export const PersonAttributeCorrected = defineEvent(
  'people.person.attribute_corrected',
  1,
  z.object({
    personId: PersonId,
    attribute: ChangedAttribute,
    supersedes: z.uuid().register(policy, asPublic()),
    reason: z.string().max(500).nullable().register(policy, asFreeText()),
    /** True when a correction that requires approval was applied without it by HR (PEO-077). */
    appliedWithoutApproval: z.literal(true).optional().register(policy, asPublic()),
  }),
);

export const PersonJobChanged = defineEvent(
  'people.person.job_changed',
  1,
  z.object({
    personId: PersonId,
    /** Titles are free text somebody typed, so they are treated as such. */
    title: z.string().nullable().register(policy, asFreeText()),
    level: z.string().nullable().register(policy, asInternal()),
    jobFamily: z.string().nullable().register(policy, asInternal()),
    /** Effective dating lives on the envelope. This is what changed. */
    previousTitle: z.string().nullable().register(policy, asFreeText()),
  }),
);

export const PersonOrgChanged = defineEvent(
  'people.person.org_changed',
  1,
  z.object({
    personId: PersonId,
    orgUnitId: z.uuid().nullable().register(policy, asPublic()),
    costCentre: z.string().nullable().register(policy, asInternal()),
    legalEntityId: LegalEntityId.nullable(),
    locationId: z.uuid().nullable().register(policy, asPublic()),
  }),
);

export const PersonManagerChanged = defineEvent(
  'people.person.manager_changed',
  1,
  z.object({
    personId: PersonId,
    previousManagerId: PersonId.nullable(),
    managerId: PersonId.nullable(),
    /** Effective dating lives on the envelope, not here. */
  }),
);

/**
 * Pay changed, and the amount travels only if somebody opted in.
 *
 * `amount` is nullable rather than absent so the shape stays one thing, and
 * `includeInEvents` on the compensation attribute is what decides which it is.
 * A consumer that is not sent the number reads it back through the API, where
 * the finance relation is checked per field.
 */
export const PersonCompensationChanged = defineEvent(
  'people.person.compensation_changed',
  1,
  z.object({
    personId: PersonId,
    amount: Money.nullable(),
    previousAmount: Money.nullable(),
    /** Why the number is absent, so a consumer does not read it as a removal. */
    amountWithheld: z.boolean().register(policy, asPublic()),
    /**
     * What the amount is quoted per, as the offer states it; `null` when People
     * does not say, and on messages written before it existed. Payroll does
     * not guess: an amount with no basis it cannot infer is not paid from.
     */
    basis: z
      .enum(['year', 'month', 'hour'])
      .nullable()
      .default(null)
      .register(policy, asInternal()),
    changeKind: z
      .enum(['hire', 'promotion', 'merit', 'market', 'correction', 'other'])
      .register(policy, asInternal()),
  }),
);

export const PersonStatusChanged = defineEvent(
  'people.person.status_changed',
  1,
  z.object({
    personId: PersonId,
    previous: PersonState.register(policy, asPublic()),
    next: PersonState.register(policy, asPublic()),
    /** A closed set, not free text: this is filtered on, and typed reasons
     *  are the only ones a report can count. */
    reason: z
      .enum([
        'hired',
        'started',
        'leave_started',
        'leave_ended',
        'resigned',
        'dismissed',
        'end_of_contract',
        'discarded',
        'corrected',
        'rehired',
        'signed_up',
        'notice_withdrawn',
        'merged',
        'unmerged',
      ])
      .register(policy, asInternal()),
  }),
);

export const PersonTerminated = defineEvent(
  'people.person.terminated',
  1,
  z.object({
    personId: PersonId,
    lastWorkingDay: CalendarDate,
    /** Reason is free text entered by HR and can contain anything. Treat as
     *  confidential and keep it out of model prompts. */
    reason: z.string().nullable().register(policy, asFreeText()),
    /** An HR judgement about a person, not a fact about them. Confidential,
     *  exportable on request, and never an input to a model. */
    eligibleForRehire: z.boolean().nullable().register(policy, {
      classification: 'confidential',
      piiKind: 'none',
      exportable: true,
      aiEligible: false,
    }),
  }),
);

/**
 * A leaver's access ended (PEO-109; PRD §5, §8.1). Identity suspends their
 * account on it: no sign-in, every session revoked, enrolment links spent,
 * passkeys kept for a rehire.
 *
 * Raised once per leaving: by People's hourly job at the end of the last
 * working day on the person's own calendar, on notice or terminated, whether
 * or not HR has confirmed the termination — `endedAt` is that midnight, not
 * whenever the job ran — or at once by HR for a dismissal for cause. The
 * envelope's `effectiveFrom` is the first day without access, on their
 * calendar. `identityAccountId` is null for a person with no account, whom
 * identity has nothing to suspend for.
 */
export const PersonAccessEnded = defineEvent(
  'people.person.access_ended',
  1,
  z.object({
    personId: PersonId,
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
    lastWorkingDay: CalendarDate.nullable(),
    endedAt: Instant,
    trigger: z.enum(['last_working_day_ended', 'ended_by_hr']).register(policy, asInternal()),
  }),
);

/**
 * A rehired person's access came back with their new employment (PEO-110;
 * PRD §5, §8.1). Identity reinstates an account it suspended on
 * `access_ended` — to the status it was suspended from — and nothing else.
 *
 * Raised when the new employment starts on the person's own calendar: with
 * the rehire when its start has already come, else by the hourly job that
 * starts pre-hires. The envelope's `effectiveFrom` is the start date.
 *
 * Also raised (reason `last_working_day_corrected`, PEO-111) when a notice's
 * last working day is corrected forward, after its access ended, to a day not
 * yet ended on the person's calendar; effective the day of the correction.
 */
export const PersonAccessRestored = defineEvent(
  'people.person.access_restored',
  1,
  z.object({
    personId: PersonId,
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
    restoredAt: Instant,
    reason: z.enum(['rehired', 'last_working_day_corrected']).register(policy, asInternal()),
  }),
);

/**
 * HR rehired somebody a termination marked not eligible for rehire (PEO-110):
 * the audit record of overriding that judgement. Who did it is the envelope's
 * `actor`; whom, which employment period it opened, and HR's stated reason.
 * Nothing else about the person — the reason is HR's own words, classified as
 * free text, and the new period keeps it too. Effective from the new start.
 */
export const PersonRehireOverride = defineEvent(
  'people.person.rehire_override',
  1,
  z.object({
    personId: PersonId,
    period: z.int().min(1).register(policy, asInternal()),
    reason: z.string().min(1).max(500).register(policy, asFreeText()),
  }),
);

/**
 * HR decided a national identifier our checks doubted (PEO-125; PRD §8.4).
 *
 * The audit record of the decision: who is the envelope's `actor`; whose
 * value, which attribute, what was decided, and the codes of the findings
 * the reviewer saw. **Never the value** — an identifier is sealed in
 * `people.person_secret` and no event carries it — and never the finding
 * messages, which a consumer can look up by code. `accepted` is final: the
 * value is not flagged again. `sent_back` asks the employee to correct it,
 * and always says why. The note is what the reviewer typed, so it is free text.
 */
export const PersonIdentifierReviewed = defineEvent(
  'people.person.identifier_reviewed',
  1,
  z.object({
    personId: PersonId,
    attributeKey: AttributeKey,
    reviewId: z.uuid().register(policy, asPublic()),
    decision: z.enum(['accepted', 'sent_back']).register(policy, asPublic()),
    findingCodes: z.array(z.string().min(1).max(64)).register(policy, asInternal()),
    note: z.string().max(500).nullable().register(policy, asFreeText()),
    /**
     * The change holding the value for approval, when it was reviewed before
     * being written (PEO-077): `sent_back` declines it. Absent for a value
     * already written.
     */
    changeId: z.uuid().optional().register(policy, asPublic()),
  }),
);

/**
 * A reviewer read a doubted national identifier in full, to decide it
 * (PEO-125). The audit record of the reveal: who on the envelope, whose value
 * and which attribute here. Never the value.
 */
export const PersonIdentifierRevealed = defineEvent(
  'people.person.identifier_revealed',
  1,
  z.object({
    personId: PersonId,
    attributeKey: AttributeKey,
    reviewId: z.uuid().register(policy, asPublic()),
  }),
);

/**
 * A record is missing something, with the keys and who owns each.
 *
 * The owners are in the payload because that is what decides what happens
 * next: an employee-owned gap becomes a task and a reminder on a decaying
 * schedule, and an HR-owned gap aggregates into one grid rather than four
 * hundred tasks. A consumer that learned only "incomplete" would have to ask
 * per field to tell those apart.
 */
export const PersonProfileIncomplete = defineEvent(
  'people.person.profile_incomplete',
  1,
  z.object({
    personId: PersonId,
    /* Keys and owners, never values — so `internal` rather than
     * `confidential`: which field is blank is not itself personal data, and a
     * consumer driving a task list has to be able to log what it is doing. */
    missing: z
      .array(
        z.object({
          key: AttributeKey,
          sectionKey: SectionKey,
          owners: z.array(WriterRole).register(policy, asPublic()),
        }),
      )
      .min(1)
      .register(policy, asInternal()),
    schemaVersion: SchemaVersion,
  }),
);

export const PersonProfileCompleted = defineEvent(
  'people.person.profile_completed',
  1,
  z.object({ personId: PersonId, schemaVersion: SchemaVersion }),
);

/**
 * Two records became one.
 *
 * A merge is additive: both histories survive and the absorbed record becomes
 * a tombstone pointing at the survivor. The event carries both ids for that
 * reason — a consumer holding the absorbed id has to be able to follow it
 * rather than discover its rows have vanished.
 *
 * Raised on the absorbed record's aggregate, after its `status_changed` to
 * `merged` (PEO-074), so it arrives behind everything that record ever said.
 * The values themselves travel on the survivor's own `profile_updated`, under
 * §10.3's rules; who decided is the envelope's actor.
 */
export const PersonMerged = defineEvent(
  'people.person.merged',
  1,
  z.object({
    survivingPersonId: PersonId,
    absorbedPersonId: PersonId,
    /** Keys whose value came from the absorbed record. Names, not values. */
    attributesTaken: z.array(AttributeKey).register(policy, asInternal()),
    /**
     * The account the absorbed record signed in with, which now signs in as
     * the survivor; null when it had none. Identity keys nothing by person, so
     * it has nothing to follow; People's own relations do.
     */
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
  }),
);

/**
 * A merge undone: HR decided two records were two people after all (PEO-074
 * follow-up). Raised on the record that had been absorbed, after its
 * `status_changed` back to `provisional` (reason `unmerged`).
 *
 * `supersedes` names the merge decision this reverses, the typed correction
 * of that decision rather than a quiet rewrite of it. The values the merge
 * wrote on the survivor are corrected by the survivor's own
 * `attribute_corrected`, each superseding the merge's row; this event names
 * which keys were reversed and which were kept because they had changed since.
 */
export const PersonUnmerged = defineEvent(
  'people.person.unmerged',
  1,
  z.object({
    survivingPersonId: PersonId,
    absorbedPersonId: PersonId,
    /** The merge decision this undoes. */
    supersedes: z.uuid().register(policy, asPublic()),
    /** HR's words for why the merge was wrong; the envelope's actor says who. */
    reason: z.string().min(1).max(500).register(policy, asFreeText()),
    /** Keys corrected back on the survivor. Names, not values. */
    attributesReversed: z.array(AttributeKey).register(policy, asInternal()),
    /** Keys the merge wrote that changed since and were left as they stand. */
    attributesKept: z.array(AttributeKey).register(policy, asInternal()),
    /** The account given back to this record; null when none moved or the survivor no longer held it. */
    identityAccountId: z.uuid().nullable().register(policy, asPublic()),
  }),
);

/**
 * An upstream system provisioned somebody People already had, and took the
 * existing record instead of creating a second (PEO-072 follow-up): exactly
 * one live record held the work email it sent, linked to no connection. The
 * link's own `synced_from_external` follows, naming what it wrote.
 */
export const PersonAdoptedByExternal = defineEvent(
  'people.person.adopted_by_external',
  1,
  z.object({
    personId: PersonId,
    provider: z.string().register(policy, asPublic()),
    /** Identifies the same person in the upstream system. */
    externalId: z.string().register(policy, asIdentity()),
    /** What matched: the one rule there is, named so a second is a new value. */
    matchedOn: z.enum(['work_email']).register(policy, asPublic()),
  }),
);

/**
 * Retention executed against a terminated record.
 *
 * Which classes were cleared, never what was in them. `anonymised` rather than
 * `deleted` because the row survives: employment records outlive employment,
 * and an aggregate headcount for 2019 must not change because somebody's
 * retention window closed in 2026.
 */
export const PersonAnonymised = defineEvent(
  'people.person.anonymised',
  1,
  z.object({
    personId: PersonId,
    classesCleared: z.array(ClassificationSchema).register(policy, asPublic()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    /** Which policy decided, so an auditor can tell law from configuration. */
    under: z.enum(['tenant_policy', 'statutory_floor']).register(policy, asPublic()),
    /**
     * Present when HR erased by hand rather than a job (PEO-126): their words
     * for why, the actor on the envelope says who. Absent on an automated run.
     */
    manualReason: z.string().min(1).max(500).optional().register(policy, asFreeText()),
    /**
     * Present when the retention job erased (PEO-075): "retention expired
     * (es-labour)", naming the floors or the tenant policy that decided.
     * Written by the job, never by a person.
     */
    automatedReason: z.string().min(1).max(200).optional().register(policy, asInternal()),
    /**
     * Present when this record is a merge's tombstone, erased because the
     * survivor it points at was: one human, one retention clock (PEO-074).
     */
    survivorId: z.uuid().optional().register(policy, asPublic()),
  }),
);

/** Emitted when the source of record is external. Downstream modules cannot
 *  tell the difference, which is the whole point of the People Graph. */
export const PersonSyncedFromExternal = defineEvent(
  'people.person.synced_from_external',
  1,
  z.object({
    personId: PersonId,
    provider: z.string().register(policy, asPublic()),
    /** Identifies the same person in the upstream system. */
    externalId: z.string().register(policy, asIdentity()),
    /** Field names, not values. */
    fieldsChanged: z.array(z.string()).register(policy, asInternal()),
  }),
);

/**
 * A unique value turned out to be held by two people, found while re-keying
 * unique claims under a new key (PEO-082).
 *
 * Which attribute and which two people, never the value: the claim store
 * holds only a keyed hash, and this event must not become the place the value
 * finally appears. The stale claim is left under the retiring key, so the
 * value stays unique there until HR resolves it; the HR grid shows it too.
 */
export const UniqueClaimConflict = defineEvent(
  'people.unique_claim.conflict',
  1,
  z.object({
    attributeKey: AttributeKey,
    /** Holds the value under the current key. */
    heldBy: PersonId,
    /** Holds the same value under the retiring key; not re-keyed. */
    staleClaimBy: PersonId,
  }),
);

/* ---------------------------------------------------------- import events -- */

/**
 * An import, as counts and attribute keys.
 *
 * Never a value and never the file. A spreadsheet of four hundred people is
 * the single most sensitive artifact this module handles, and an event
 * carrying it — or a link to it — is that artifact in every consumer's
 * retention window.
 */
export const ImportStarted = defineEvent(
  'people.import.started',
  1,
  z.object({
    importId: z.uuid().register(policy, asPublic()),
    rowCount: z.int().nonnegative().register(policy, asInternal()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    /**
     * SHA-256 of the file as uploaded, hex: the import key (§14.5). Says which
     * file without holding it, and a hash of a spreadsheet is not a way back
     * to one.
     */
    checksum: z
      .string()
      .regex(/^[0-9a-f]{64}$/)
      .register(policy, asInternal()),
  }),
);

const ImportCounts = z.object({
  created: z.int().nonnegative().register(policy, asInternal()),
  updated: z.int().nonnegative().register(policy, asInternal()),
  unchanged: z.int().nonnegative().register(policy, asInternal()),
  blocked: z.int().nonnegative().register(policy, asInternal()),
  duplicate: z.int().nonnegative().register(policy, asInternal()),
  incomplete: z.int().nonnegative().register(policy, asInternal()),
});

export const ImportCompleted = defineEvent(
  'people.import.completed',
  1,
  z.object({
    importId: z.uuid().register(policy, asPublic()),
    counts: ImportCounts,
    completedAt: Instant,
  }),
);

/**
 * An approved import that stopped before the end. The people its finished
 * chunks wrote stay, and are counted; nothing else of it is kept.
 */
export const ImportFailed = defineEvent(
  'people.import.failed',
  1,
  z.object({
    importId: z.uuid().register(policy, asPublic()),
    counts: ImportCounts,
    /** Why, in People's words, with what was done and what to do: never a value. */
    reason: z.string().max(2000).register(policy, asInternal()),
    failedAt: Instant,
  }),
);

/**
 * Somebody exported people, and what they exported.
 *
 * The actor, the field keys, the row count and the format — which is the audit
 * trail an export needs and the reason §15.1 requires a stated reason for a
 * financial or special-category export. No values, and no link to the file:
 * the file lands in object storage behind a signed link, never in an event and
 * never as an email attachment.
 */
export const ExportCompleted = defineEvent(
  'people.export.completed',
  1,
  z.object({
    exportId: z.uuid().register(policy, asPublic()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    rowCount: z.int().nonnegative().register(policy, asInternal()),
    format: z.enum(['csv', 'xlsx', 'pdf', 'json']).register(policy, asPublic()),
    /** Required when a financial or special-category field was included. */
    reason: z.string().max(500).nullable().register(policy, asFreeText()),
  }),
);

/* ----------------------------------------------------- calendar events -- */

/*
 * Legal entities, locations and tenant settings (PEO-099): the calendars
 * every "today" in People is read on. Organisation configuration rather than
 * anybody's personal data — a company's legal name and an office's time zone
 * are on its letterhead — but classified all the same, because the codegen
 * walk refuses anything that is not.
 */

const PlaceName = z.string().min(1).max(200).register(policy, asInternal());
/** ISO 3166-1 alpha-2, upper case. */
const CountryOf = z
  .string()
  .regex(/^[A-Z]{2}$/u)
  .register(policy, asPublic());
/** An IANA zone, validated against the runtime's database where it is written. */
const ZoneName = z.string().min(1).register(policy, asPublic());
const LocationId = z.uuid().register(policy, asPublic());

export const LegalEntityCreated = defineEvent(
  'people.legal_entity.created',
  1,
  z.object({
    legalEntityId: LegalEntityId,
    name: PlaceName,
    country: CountryOf,
    /** The entity's default zone: whose day its aggregates are counted on. */
    timeZone: ZoneName,
  }),
);

/** A rename, a new default zone, or archiving. The country never changes. */
export const LegalEntityUpdated = defineEvent(
  'people.legal_entity.updated',
  1,
  z.object({
    legalEntityId: LegalEntityId,
    name: PlaceName,
    timeZone: ZoneName,
    archived: z.boolean().register(policy, asPublic()),
    fieldsChanged: z.array(z.string()).register(policy, asInternal()),
  }),
);

export const LocationCreated = defineEvent(
  'people.location.created',
  1,
  z.object({
    locationId: LocationId,
    legalEntityId: LegalEntityId,
    name: PlaceName,
    country: CountryOf,
    timeZone: ZoneName,
    /** From when the first zone is in force. Also the envelope's `effectiveFrom`. */
    effectiveFrom: CalendarDate,
  }),
);

export const LocationUpdated = defineEvent(
  'people.location.updated',
  1,
  z.object({
    locationId: LocationId,
    name: PlaceName,
    archived: z.boolean().register(policy, asPublic()),
    fieldsChanged: z.array(z.string()).register(policy, asInternal()),
  }),
);

/**
 * A location's zone changed from a date, or a mistaken zone was corrected.
 *
 * Effective-dated like any fact: `effectiveFrom` is the calendar day it takes
 * effect on, in the new zone; a correction names the row it `supersedes`.
 */
export const LocationZoneChanged = defineEvent(
  'people.location.zone_changed',
  1,
  z.object({
    locationId: LocationId,
    zoneId: z.uuid().register(policy, asPublic()),
    timeZone: ZoneName,
    effectiveFrom: CalendarDate,
    supersedes: z.uuid().nullable().register(policy, asPublic()),
  }),
);

/*
 * Org units: the company's departments and teams, a tree by `parentId`. What
 * a person's `orgUnitId` points at. Organisation configuration, like a
 * location: a team's name is not anybody's personal data.
 */
const OrgUnitId = z.uuid().register(policy, asPublic());

export const OrgUnitCreated = defineEvent(
  'people.org_unit.created',
  1,
  z.object({
    orgUnitId: OrgUnitId,
    name: PlaceName,
    /** The unit it sits under; null at the top. */
    parentId: z.uuid().nullable().register(policy, asPublic()),
  }),
);

/** A rename, a move under another unit, archiving or restoring: `fieldsChanged` says which. */
export const OrgUnitUpdated = defineEvent(
  'people.org_unit.updated',
  1,
  z.object({
    orgUnitId: OrgUnitId,
    name: PlaceName,
    parentId: z.uuid().nullable().register(policy, asPublic()),
    archived: z.boolean().register(policy, asPublic()),
    fieldsChanged: z.array(z.string()).register(policy, asInternal()),
  }),
);

/** The tenant's default zone or cohort minimum changed. The minimum only ever rises. */
export const TenantSettingsChanged = defineEvent(
  'people.settings.changed',
  1,
  z.object({
    defaultTimeZone: ZoneName,
    cohortMinimum: z.int().min(10).register(policy, asInternal()),
    /** Whether signing up asks for a photo. Absent from events before it existed. */
    photoAtSignup: z.enum(['off', 'optional', 'required']).optional().register(policy, asPublic()),
    fieldsChanged: z.array(z.string()).register(policy, asInternal()),
  }),
);

/**
 * A legal entity's employee numbering, set or changed (PEO-101; §9.4). The
 * next number is internal: it says how many people an entity has hired.
 */
export const EmployeeNumberingSet = defineEvent(
  'people.employee_numbering.set',
  1,
  z.object({
    legalEntityId: LegalEntityId,
    prefix: z.string().max(10).register(policy, asPublic()),
    digits: z.int().min(1).max(12).register(policy, asPublic()),
    nextValue: z.int().min(1).register(policy, asInternal()),
  }),
);

/**
 * Full values for finance: asked for, decided, issued once, downloaded once
 * (PEO-088; §15.2). Finance never downloads a sensitive value directly — HR
 * approves a named request, and the approval issues one file behind a link
 * that works once. Every step carries the actor (on the envelope), the reason
 * and the field keys; never a value, never a link.
 */
export const FullValuesRequested = defineEvent(
  'people.export.full_values_requested',
  1,
  z.object({
    requestId: z.uuid().register(policy, asPublic()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    reason: z.string().max(500).register(policy, asFreeText()),
    /** Undecided by then, it expires. */
    expiresAt: Instant,
  }),
);

export const FullValuesDecided = defineEvent(
  'people.export.full_values_decided',
  1,
  z.object({
    requestId: z.uuid().register(policy, asPublic()),
    decision: z.enum(['approved', 'rejected']).register(policy, asPublic()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    reason: z.string().max(500).register(policy, asFreeText()),
    note: z.string().max(500).nullable().register(policy, asFreeText()),
  }),
);

export const FullValuesExpired = defineEvent(
  'people.export.full_values_expired',
  1,
  z.object({
    requestId: z.uuid().register(policy, asPublic()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
  }),
);

export const FullValuesIssued = defineEvent(
  'people.export.full_values_issued',
  1,
  z.object({
    requestId: z.uuid().register(policy, asPublic()),
    exportId: z.uuid().register(policy, asPublic()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    rowCount: z.int().nonnegative().register(policy, asInternal()),
    linkExpiresAt: Instant,
  }),
);

export const FullValuesDownloaded = defineEvent(
  'people.export.full_values_downloaded',
  1,
  z.object({
    requestId: z.uuid().register(policy, asPublic()),
    exportId: z.uuid().register(policy, asPublic()),
    /** The link is a bearer link: who it was issued to, not who clicked. */
    issuedTo: z.uuid().register(policy, asInternal()),
  }),
);

/**
 * An export sent to somebody else (design AI13). Sent at once when the
 * recipient could read everything in it themselves; otherwise a request
 * waits for a People administrator who is neither asking nor receiving, and
 * the file is built only once it is approved. Field keys, accounts and the
 * stated reason — never a value, never a link.
 */
export const ExportShareRequested = defineEvent(
  'people.export.share_requested',
  1,
  z.object({
    requestId: z.uuid().register(policy, asPublic()),
    recipientAccountId: z.uuid().register(policy, asInternal()),
    /** The fields the recipient could not read themselves. */
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    reason: z.string().max(500).register(policy, asFreeText()),
    expiresAt: Instant,
  }),
);

export const ExportShareDecided = defineEvent(
  'people.export.share_decided',
  1,
  z.object({
    requestId: z.uuid().register(policy, asPublic()),
    decision: z.enum(['approved', 'rejected']).register(policy, asPublic()),
    recipientAccountId: z.uuid().register(policy, asInternal()),
    attributeKeys: z.array(AttributeKey).register(policy, asInternal()),
    note: z.string().max(500).nullable().register(policy, asFreeText()),
  }),
);

/** The file went to its recipient: `people.export.completed` names what is in it. */
export const ExportShared = defineEvent(
  'people.export.shared',
  1,
  z.object({
    exportId: z.uuid().register(policy, asPublic()),
    recipientAccountId: z.uuid().register(policy, asInternal()),
    /** The approved request it was sent under; null when none was needed. */
    requestId: z.uuid().nullable().register(policy, asPublic()),
    linkExpiresAt: Instant,
  }),
);

/**
 * A change held for approval (PEO-077): a value, or a correction carrying
 * `supersedes`, to a field that requires approval, recorded and **not
 * applied**. HR decides within seven days or it expires; the requester may
 * withdraw it while it waits. On approval the change is applied through the
 * ordinary write path — `profile_updated` or `attribute_corrected`, caused by
 * `change_decided` — from the `effectiveFrom` this envelope carries.
 *
 * Every step names the change, the person and the key; never a value, not
 * even a masked one. Who asked and who decided are the envelope's actor.
 */
const ChangeKind = z.enum(['value', 'correction']).register(policy, asPublic());

export const PersonChangeRequested = defineEvent(
  'people.person.change_requested',
  1,
  z.object({
    changeId: z.uuid().register(policy, asPublic()),
    personId: PersonId,
    attributeKey: AttributeKey,
    kind: ChangeKind,
    /** The history row a correction replaces. */
    supersedes: z.uuid().nullable().register(policy, asPublic()),
    /** A correction's stated reason; null for a plain change. */
    reason: z.string().max(500).nullable().register(policy, asFreeText()),
    /** Undecided by then, it expires. */
    expiresAt: Instant,
    /**
     * A national identifier our checks doubt (PEO-125): the review opened on
     * the held value, which is decided before the change may be approved.
     * Absent when nothing was doubted.
     */
    reviewId: z.uuid().optional().register(policy, asPublic()),
    /**
     * The review that sent the previous value back, which this one answers
     * and closes. Absent when none was waiting on the employee.
     */
    supersedesReview: z.uuid().optional().register(policy, asPublic()),
  }),
);

/**
 * `decidedAs` says how, when it was not another HR member's approval or
 * rejection: `sole_hr`, the requester approving alone after confirming it,
 * no other HR member being able to (they are the only one, or the only other
 * is the change's subject); `identifier_review`, declined because the
 * review of the doubted identifier it held found errors (the note is the
 * reviewer's reason). Absent for an ordinary decision.
 */
export const PersonChangeDecided = defineEvent(
  'people.person.change_decided',
  1,
  z.object({
    changeId: z.uuid().register(policy, asPublic()),
    personId: PersonId,
    attributeKey: AttributeKey,
    decision: z.enum(['approved', 'rejected']).register(policy, asPublic()),
    note: z.string().max(500).nullable().register(policy, asFreeText()),
    decidedAs: z.enum(['sole_hr', 'identifier_review']).optional().register(policy, asPublic()),
  }),
);

const ChangeClosed = z.object({
  changeId: z.uuid().register(policy, asPublic()),
  personId: PersonId,
  attributeKey: AttributeKey,
});

export const PersonChangeWithdrawn = defineEvent('people.person.change_withdrawn', 1, ChangeClosed);
export const PersonChangeExpired = defineEvent('people.person.change_expired', 1, ChangeClosed);

/**
 * A webhook endpoint was disabled because nothing reached it for 24 hours
 * (§13.3, PEO-093).
 *
 * Raised in the transaction that disabled it, once however many deliveries hit
 * the ceiling together. The tenant's own record that an integration stopped;
 * the alert email beside it is best effort. No URL — a receiver's token can
 * sit in its query — and no address.
 */
export const WebhookEndpointDisabled = defineEvent(
  'people.webhook.endpoint_disabled',
  1,
  z.object({
    endpointId: z.uuid().register(policy, asPublic()),
    reason: z.enum(['delivery_ceiling']).register(policy, asPublic()),
    /** The last HTTP status, or null when nothing answered at all. */
    lastResponse: z.int().min(100).max(599).nullable().register(policy, asInternal()),
    disabledAt: Instant,
  }),
);

/**
 * A tenant role, granted or revoked (PEO-112): `hr`, `finance`,
 * `people_admin` (§6.6). Every change to who holds one is an event, and the
 * OpenFGA tuple is written from it — never beside it.
 *
 * `by` is the account that decided, or null when the back office named the
 * first administrator (`via: back_office`) or People revoked a leaver's roles
 * when their access ended (`via: system`, reason `access_ended`); the
 * envelope's actor says the same. `reason` is what they typed, so it is free text.
 */
export const TenantRole = z.enum(['hr', 'finance', 'people_admin']);
export type TenantRole = z.infer<typeof TenantRole>;

const RoleChange = z.object({
  accountId: z.uuid().register(policy, asPublic()),
  role: TenantRole.register(policy, asPublic()),
  by: z.uuid().nullable().register(policy, asPublic()),
  via: z.enum(['people', 'back_office', 'system']).register(policy, asPublic()),
  reason: z.string().min(1).max(500).register(policy, asFreeText()),
});

export const RoleGranted = defineEvent('people.role.granted', 1, RoleChange);
export const RoleRevoked = defineEvent('people.role.revoked', 1, RoleChange);

/**
 * A pay band set or corrected (PEO-078): minimum, midpoint and maximum for one
 * grade in one currency, from a day. People maintains them until a
 * Compensation module takes them over, and this is what it would replay to do
 * so. A band is company policy, not a person's pay, and names nobody.
 *
 * `set` is a band from a new day; `corrected` replaces what was recorded for
 * the same grade, currency and day, and names the row it `supersedes`. The
 * envelope's `effectiveFrom` is the band's day, its actor who changed it.
 */
const PayBandPayload = z.object({
  bandId: z.uuid().register(policy, asPublic()),
  grade: z.string().min(1).max(64).register(policy, asInternal()),
  minimum: Money,
  midpoint: Money,
  maximum: Money,
  effectiveFrom: CalendarDate,
});

export const PayBandSet = defineEvent('people.pay_band.set', 1, PayBandPayload);
export const PayBandCorrected = defineEvent(
  'people.pay_band.corrected',
  1,
  PayBandPayload.extend({ supersedes: z.uuid().register(policy, asPublic()) }),
);

/**
 * A SCIM connection changed (PEO-072, PEO-073; PRD §13.5, §13.6): created,
 * its token rotated, revoked, or its approved mapping set. The audit record
 * of who let which system provision people and own which attributes — the
 * envelope's actor is the People administrator who did it.
 *
 * Never the token, nor its hash. `ownedKeys` is every attribute the system
 * is the source of record for after the change: empty once revoked.
 */
export const ScimConnectionChanged = defineEvent(
  'people.scim.connection_changed',
  1,
  z.object({
    connectionId: z.uuid().register(policy, asPublic()),
    change: z
      .enum(['created', 'token_rotated', 'revoked', 'mapping_set'])
      .register(policy, asPublic()),
    /** What the tenant calls the system, as refusals name it. */
    system: z.string().min(1).max(80).register(policy, asInternal()),
    ownedKeys: z.array(AttributeKey).register(policy, asInternal()),
  }),
);

/**
 * A change to People's settings, as the Settings activity log words it
 * (`people.settings_activity`): which settings page, what was done in one
 * plain sentence, what it was done to, and what it did. The central activity
 * log (`platform/audit`, `docs/audit.md`) is built from this.
 *
 * Raised in the transaction that appends the log's row, only when the row is
 * new, and the event's id is the row's, so a retried command is one entry.
 * Words only, the log's own rule: a field's label, a location's name, "Seen by:
 * HR → HR and their manager." — never a value somebody entered on a record,
 * never a secret. Who did it is the envelope's actor (`onBehalfOf` when it was
 * Kithena support).
 */
export const SettingsActivityRecorded = defineEvent(
  'people.settings.activity_recorded',
  1,
  z.object({
    area: z.enum(['fields', 'organisation', 'roles', 'integrations']).register(policy, asPublic()),
    /** "Added a field". One of the log's fixed sentences. */
    action: z.string().min(1).max(200).register(policy, asInternal()),
    /** A field's label, a location's name: typed by an administrator. */
    subject: z.string().max(300).nullable().register(policy, asInternal()),
    /** What it did, in one sentence: settings in words, never a record's value. */
    detail: z.string().max(500).nullable().register(policy, asInternal()),
    /** Why, when Kithena support said so. What they typed, so free text. */
    reason: z.string().max(500).nullable().register(policy, asFreeText()),
  }),
);

export const peopleEvents = [
  PersonSnapshot,
  SectionCreated,
  SectionUpdated,
  SectionArchived,
  AttributeCreated,
  AttributeUpdated,
  AttributeArchived,
  SchemaPublished,
  PersonProvisioned,
  PersonIdentityLinked,
  PersonHired,
  PersonProfileUpdated,
  PersonAttributeEffective,
  PersonScheduledChangeRefused,
  PersonIdentityFactsChanged,
  PersonAttributeCorrected,
  PersonJobChanged,
  PersonOrgChanged,
  PersonManagerChanged,
  PersonCompensationChanged,
  PersonStatusChanged,
  PersonTerminated,
  PersonAccessEnded,
  PersonAccessRestored,
  PersonRehireOverride,
  PersonIdentifierReviewed,
  PersonIdentifierRevealed,
  PersonProfileIncomplete,
  PersonProfileCompleted,
  PersonMerged,
  PersonUnmerged,
  PersonAdoptedByExternal,
  PersonAnonymised,
  PersonSyncedFromExternal,
  UniqueClaimConflict,
  ImportStarted,
  ImportCompleted,
  ImportFailed,
  ExportCompleted,
  LegalEntityCreated,
  LegalEntityUpdated,
  LocationCreated,
  LocationUpdated,
  LocationZoneChanged,
  OrgUnitCreated,
  OrgUnitUpdated,
  TenantSettingsChanged,
  EmployeeNumberingSet,
  FullValuesRequested,
  FullValuesDecided,
  FullValuesExpired,
  FullValuesIssued,
  FullValuesDownloaded,
  ExportShareRequested,
  ExportShareDecided,
  ExportShared,
  PersonChangeRequested,
  PersonChangeDecided,
  PersonChangeWithdrawn,
  PersonChangeExpired,
  WebhookEndpointDisabled,
  RoleGranted,
  RoleRevoked,
  PayBandSet,
  PayBandCorrected,
  ScimConnectionChanged,
  SettingsActivityRecorded,
] as const;
