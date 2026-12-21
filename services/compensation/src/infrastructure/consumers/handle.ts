import type * as z from 'zod';
import {
  LegalEntityCreated,
  LegalEntityUpdated,
  LocationCreated,
  LocationUpdated,
  OrgUnitCreated,
  OrgUnitUpdated,
  PayBandCorrected,
  PayBandSet,
  PersonCompensationChanged,
  PersonHired,
  PersonIdentityLinked,
  PersonJobChanged,
  PersonManagerChanged,
  PersonOrgChanged,
  PersonSnapshot,
  PersonTerminated,
  RatingFinalized,
  TenantAdministratorNamed,
  TenantAdministratorRemoved,
  TenantEntitlementsChanged,
  type EventDefinition,
  type EventEnvelope,
} from '@kithena/contracts';
import { logger } from '@kithena/telemetry';

import { blank } from '../../application/people.js';
import type { Deps, Employee, LabelKind, Tx } from '../../application/ports.js';
import { payOn } from '../../domain/pay.js';

/**
 * What Compensation learns from its siblings (PRD §3, CMP-031): who is
 * employed, where and at what level, the pay People recorded and the bands it
 * kept, from People; final scores, from Performance; its administrators and
 * whether it was bought, from identity. Payroll's consumer: idempotent, one
 * transaction per event, a malformed message logged and skipped.
 *
 * People owns who somebody is; Compensation never writes over what it added
 * itself: pay entered here, a component, an award.
 */

export type Outcome = 'applied' | 'unchanged' | 'ignored' | 'rejected';

function parse<P extends z.ZodType>(
  definition: EventDefinition<string, P>,
  raw: unknown,
): (EventEnvelope & { payload: z.infer<P> }) | null {
  const parsed = definition.schema.safeParse(raw);
  if (parsed.success) return parsed.data as EventEnvelope & { payload: z.infer<P> };
  logger.warn(
    { eventName: definition.name, paths: parsed.error.issues.map((i) => i.path.join('.')) },
    'event did not match its contract; skipped',
  );
  return null;
}

const nameOf = (n: { given: string; family: string; preferred: string | null }): string =>
  `${n.preferred ?? n.given} ${n.family}`;

/** Change somebody People holds, making them the first time; unchanged when nothing differs. */
async function person(
  tx: Tx,
  personId: string,
  change: (e: Employee) => Employee,
  /** A fact about somebody Compensation has not met yet waits for their snapshot. */
  create = false,
  /** People's own facts make somebody People's; anybody else's leave whose they are. */
  source: Employee['source'] | null = create ? 'people' : null,
): Promise<Outcome> {
  const held = await tx.employees.get(personId);
  if (held === null && !create) return 'ignored';
  const next = { ...change(held ?? blank(personId)), source: source ?? held?.source ?? 'people' };
  if (held !== null && JSON.stringify(held) === JSON.stringify(next)) return 'unchanged';
  await tx.employees.save(next);
  return 'applied';
}

async function label(tx: Tx, kind: LabelKind, id: string, name: string): Promise<Outcome> {
  await tx.labels.save({ kind, id, name });
  return 'applied';
}

export function compensationConsumer(deps: Deps): (raw: unknown) => Promise<Outcome> {
  return async (raw) => {
    const name: unknown =
      typeof raw === 'object' && raw !== null ? Reflect.get(raw, 'eventName') : undefined;
    switch (name) {
      case PersonHired.name: {
        const event = parse(PersonHired, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        return deps.uow.run(event.tenantId, (tx) =>
          person(
            tx,
            p.personId,
            (e) => ({
              ...e,
              accountId: p.identityAccountId ?? e.accountId,
              name: nameOf(p.name),
              email: p.workEmail,
              entityId: p.legalEntityId,
              orgUnitId: p.orgUnitId,
              managerId: p.managerId,
              start: p.employment.from,
              end: p.employment.to,
            }),
            true,
          ),
        );
      }
      case PersonSnapshot.name: {
        const event = parse(PersonSnapshot, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        return deps.uow.run(event.tenantId, (tx) =>
          person(
            tx,
            p.personId,
            (e) => ({
              ...e,
              accountId: p.identityAccountId ?? e.accountId,
              name: nameOf(p.name),
              email: p.workEmail,
              entityId: p.legalEntityId,
              orgUnitId: p.orgUnitId,
              locationId: p.locationId,
              managerId: p.managerId,
              start: p.hireDate ?? e.start,
              end: p.lastWorkingDay,
            }),
            true,
          ),
        );
      }
      case PersonIdentityLinked.name: {
        const event = parse(PersonIdentityLinked, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, (tx) =>
          person(tx, event.payload.personId, (e) => ({
            ...e,
            accountId: event.payload.identityAccountId,
          })),
        );
      }
      case PersonOrgChanged.name: {
        const event = parse(PersonOrgChanged, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        return deps.uow.run(event.tenantId, (tx) =>
          person(tx, p.personId, (e) => ({
            ...e,
            orgUnitId: p.orgUnitId,
            locationId: p.locationId,
            entityId: p.legalEntityId,
            costCentre: p.costCentre,
          })),
        );
      }
      case PersonManagerChanged.name: {
        const event = parse(PersonManagerChanged, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, (tx) =>
          person(tx, event.payload.personId, (e) => ({ ...e, managerId: event.payload.managerId })),
        );
      }
      case PersonTerminated.name: {
        const event = parse(PersonTerminated, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, (tx) =>
          person(tx, event.payload.personId, (e) => ({ ...e, end: event.payload.lastWorkingDay })),
        );
      }
      case PersonJobChanged.name: {
        const event = parse(PersonJobChanged, raw);
        if (!event) return 'rejected';
        const { level } = event.payload;
        // A job change that names no level leaves the grade set here.
        if (level === null) return 'ignored';
        return deps.uow.run(event.tenantId, (tx) =>
          person(tx, event.payload.personId, (e) => ({ ...e, grade: level })),
        );
      }
      case PersonCompensationChanged.name: {
        const event = parse(PersonCompensationChanged, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        // An event that carries no amount changes nothing: what was entered here stands.
        if (p.amount === null) return 'ignored';
        const amount = p.amount;
        const from = event.effectiveFrom ?? event.occurredAt.slice(0, 10);
        return deps.uow.run(event.tenantId, (tx) =>
          person(tx, p.personId, (e) => {
            if (e.pay.some((c) => c.id === event.eventId)) return e;
            const before = payOn(e.pay, from);
            // What the amount is per: People's word, else what they were paid per before.
            const basis = p.basis ?? before?.basis ?? null;
            if (basis === null) return e;
            return {
              ...e,
              pay: [
                ...e.pay,
                {
                  id: event.eventId,
                  amountMinor: amount.amountMinor,
                  currency: amount.currency,
                  basis,
                  weeklyHours: before?.weeklyHours ?? '40',
                  effectiveFrom: from,
                  reason: p.changeKind,
                  note: null,
                  supersedes: null,
                  cycleId: null,
                  proposalId: null,
                  source: 'people',
                  by: 'people',
                  at: event.occurredAt,
                },
              ],
            };
          }),
        );
      }
      // A final score (Performance PRD §25): the event's id is the rating's, so a correction finds it.
      case RatingFinalized.name: {
        const event = parse(RatingFinalized, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        return deps.uow.run(event.tenantId, (tx) =>
          person(tx, p.personId, (e) =>
            e.ratings.some((r) => r.id === event.eventId)
              ? e
              : {
                  ...e,
                  ratings: [
                    ...e.ratings,
                    {
                      id: event.eventId,
                      scoreHundredths: p.scoreHundredths,
                      scaleMin: p.scaleMin,
                      scaleMax: p.scaleMax,
                      periodTo: p.periodTo,
                      cycleId: p.cycleId,
                      source: 'performance',
                      supersedes: p.supersedes,
                      at: event.occurredAt,
                    },
                  ],
                },
          ),
        );
      }
      // The bands People kept (PEO-078), taken over: one here supersedes them from then on.
      case PayBandSet.name:
      case PayBandCorrected.name: {
        const fixed = name === PayBandCorrected.name ? parse(PayBandCorrected, raw) : null;
        const event = fixed ?? (name === PayBandSet.name ? parse(PayBandSet, raw) : null);
        if (!event) return 'rejected';
        const p = event.payload;
        return deps.uow.run(event.tenantId, async (tx) => {
          if ((await tx.bands.list()).some((b) => b.id === p.bandId)) return 'unchanged';
          await tx.bands.save({
            id: p.bandId,
            grade: p.grade,
            currency: p.midpoint.currency,
            location: null,
            minMinor: p.minimum.amountMinor,
            midMinor: p.midpoint.amountMinor,
            maxMinor: p.maximum.amountMinor,
            effectiveFrom: p.effectiveFrom,
            supersedes: fixed?.payload.supersedes ?? null,
            source: 'people',
            by: 'people',
            at: event.occurredAt,
          });
          return 'applied';
        });
      }
      case OrgUnitCreated.name:
      case OrgUnitUpdated.name: {
        const event =
          name === OrgUnitCreated.name ? parse(OrgUnitCreated, raw) : parse(OrgUnitUpdated, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, (tx) =>
          label(tx, 'org_unit', event.payload.orgUnitId, event.payload.name),
        );
      }
      case LocationCreated.name:
      case LocationUpdated.name: {
        const event =
          name === LocationCreated.name ? parse(LocationCreated, raw) : parse(LocationUpdated, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, (tx) =>
          label(tx, 'location', event.payload.locationId, event.payload.name),
        );
      }
      case LegalEntityCreated.name:
      case LegalEntityUpdated.name: {
        const event =
          name === LegalEntityCreated.name
            ? parse(LegalEntityCreated, raw)
            : parse(LegalEntityUpdated, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, (tx) =>
          label(tx, 'entity', event.payload.legalEntityId, event.payload.name),
        );
      }
      case TenantAdministratorNamed.name:
      case TenantAdministratorRemoved.name: {
        const named = name === TenantAdministratorNamed.name;
        const event = named
          ? parse(TenantAdministratorNamed, raw)
          : parse(TenantAdministratorRemoved, raw);
        if (!event) return 'rejected';
        if (event.payload.entitlement !== 'module.compensation') return 'ignored';
        await deps.uow.run(event.tenantId, (tx) =>
          named
            ? tx.admins.add(event.payload.accountId)
            : tx.admins.remove(event.payload.accountId),
        );
        return 'applied';
      }
      case TenantEntitlementsChanged.name: {
        const event = parse(TenantEntitlementsChanged, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, async (tx) => {
          const kept = (await tx.settings.get('entitlements')) as { asOf: string } | null;
          if (kept !== null && Date.parse(kept.asOf) >= Date.parse(event.occurredAt))
            return 'unchanged';
          await tx.settings.set('entitlements', {
            entitlements: [...event.payload.entitlements],
            asOf: event.occurredAt,
          });
          return 'applied';
        });
      }
      default:
        return 'ignored';
    }
  };
}
