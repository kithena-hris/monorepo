import type * as z from 'zod';
import {
  AwardGranted,
  AwardRevoked,
  LegalEntityCreated,
  LegalEntityUpdated,
  LocationCreated,
  LocationUpdated,
  OrgUnitCreated,
  OrgUnitUpdated,
  PeriodClosed,
  PersonCompensationChanged,
  PersonHired,
  PersonIdentityLinked,
  PersonManagerChanged,
  PersonOrgChanged,
  PersonSnapshot,
  PersonTerminated,
  SalaryChanged,
  TenantAdministratorNamed,
  TenantAdministratorRemoved,
  TenantEntitlementsChanged,
  type EventDefinition,
  type EventEnvelope,
} from '@kithena/contracts';
import { logger } from '@kithena/telemetry';

import { withCompensation } from '../../application/employees.js';
import type { Deps, Employee, LabelKind, Tx } from '../../application/ports.js';
import { monthOf, shift, type Month } from '../../domain/calendar.js';
import { onDay } from '../../domain/pay.js';

/**
 * What Payroll learns from its siblings (PRD §3, PAY-029): who is employed
 * and where, from People; unpaid days and overtime, from Time Off's month
 * close; base pay and one-time awards decided in Compensation; its
 * administrators and whether it was bought, from identity.
 * Onboarding's consumer: idempotent, one transaction per event, a malformed
 * message logged and skipped.
 *
 * People owns who somebody is; Payroll never writes over what it added
 * itself: a personnel number, a bank account, a salary entered here.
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

const blank = (personId: string): Employee => ({
  personId,
  accountId: null,
  name: '',
  email: null,
  number: null,
  orgUnitId: null,
  locationId: null,
  entityId: null,
  department: null,
  location: null,
  entity: null,
  costCentre: null,
  managerId: null,
  start: null,
  end: null,
  excluded: false,
  source: 'people',
  compensation: [],
  recurring: [],
  bank: null,
});

const nameOf = (n: { given: string; family: string; preferred: string | null }): string =>
  `${n.preferred ?? n.given} ${n.family}`;

/** Change somebody People holds, making them the first time; unchanged when nothing differs. */
async function person(
  tx: Tx,
  personId: string,
  change: (e: Employee) => Employee,
  /** A fact about somebody Payroll has not met yet waits for their snapshot. */
  create = false,
): Promise<Outcome> {
  const held = await tx.employees.get(personId);
  if (held === null && !create) return 'ignored';
  const next = { ...change(held ?? blank(personId)), source: 'people' as const };
  if (held !== null && JSON.stringify(held) === JSON.stringify(next)) return 'unchanged';
  await tx.employees.save(next);
  return 'applied';
}

/**
 * The month a one-time payment is paid in: its own, or the first after it
 * still open when that run is already with its approver or approved.
 */
async function payableMonth(tx: Tx, from: Month): Promise<Month> {
  let month = from;
  // ponytail: one read a month; a company is never more than a few runs ahead of an award's day.
  for (let i = 0; i < 24; i += 1) {
    // eslint-disable-next-line no-await-in-loop -- each month depends on the one before being closed
    const period = await tx.periods.get(month);
    if (period === null || period.state === 'open') return month;
    month = shift(month, 1);
  }
  return month;
}

async function label(tx: Tx, kind: LabelKind, id: string, name: string): Promise<Outcome> {
  await tx.labels.save({ kind, id, name });
  return 'applied';
}

export function payrollConsumer(deps: Deps): (raw: unknown) => Promise<Outcome> {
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
            if (e.compensation.some((c) => c.id === event.eventId)) return e;
            const before = onDay(e.compensation, from);
            // What the amount is per: People's word, else what they were paid per before.
            const unit = p.basis ?? before?.unit ?? null;
            if (unit === null) return e;
            return withCompensation(e, {
              id: event.eventId,
              effectiveFrom: from,
              amountMinor: amount.amountMinor,
              currency: amount.currency,
              unit,
              weeklyHours: before?.weeklyHours ?? '40',
              source: 'people',
              note: null,
              by: 'people',
              at: event.occurredAt,
            });
          }),
        );
      }
      case SalaryChanged.name: {
        // Compensation's word on somebody's base pay (CMP-040), kept as People's is:
        // a dated row, so a change behind an approved month is paid as retroactive pay.
        const event = parse(SalaryChanged, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        const from = event.effectiveFrom ?? event.occurredAt.slice(0, 10);
        return deps.uow.run(event.tenantId, async (tx) => {
          const e = await tx.employees.get(p.personId);
          if (e === null) return 'ignored';
          if (e.compensation.some((c) => c.id === event.eventId)) return 'unchanged';
          await tx.employees.save(
            withCompensation(e, {
              id: event.eventId,
              effectiveFrom: from,
              amountMinor: p.amount.amountMinor,
              currency: p.amount.currency,
              unit: p.basis,
              weeklyHours: p.weeklyHours ?? onDay(e.compensation, from)?.weeklyHours ?? '40',
              source: 'compensation',
              note: null,
              by: 'compensation',
              at: event.occurredAt,
            }),
          );
          return 'applied';
        });
      }
      case AwardGranted.name: {
        // A one-time award is a bonus in the month of its day.
        const event = parse(AwardGranted, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        const on = event.effectiveFrom ?? event.occurredAt.slice(0, 10);
        return deps.uow.run(event.tenantId, async (tx) => {
          if ((await tx.employees.get(p.personId)) === null) return 'ignored';
          if ((await tx.adjustments.get(p.awardId)) !== null) return 'unchanged';
          await tx.adjustments.save({
            id: p.awardId,
            month: await payableMonth(tx, monthOf(on)),
            personId: p.personId,
            itemKey: 'bonus',
            amountMinor: p.amount.amountMinor,
            quantity: null,
            rateMinor: null,
            note: p.label,
            by: 'compensation',
            at: event.occurredAt,
          });
          return 'applied';
        });
      }
      case AwardRevoked.name: {
        const event = parse(AwardRevoked, raw);
        if (!event) return 'rejected';
        return deps.uow.run(event.tenantId, async (tx) => {
          const held = await tx.adjustments.get(event.payload.awardId);
          if (held === null) return 'ignored';
          // Taken back once its run is with an approver or approved, it stays: that run says what was paid.
          const period = await tx.periods.get(held.month);
          if (period !== null && period.state !== 'open') return 'ignored';
          await tx.adjustments.remove(held.id);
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
      // Time Off closed a month: one line a member (Time Off PRD §11.8).
      case PeriodClosed.name: {
        const event = parse(PeriodClosed, raw);
        if (!event) return 'rejected';
        const p = event.payload;
        // ponytail: a close is taken as the month it ends in; one spanning two months when Time Off closes other than by month.
        const month = monthOf(p.to);
        return deps.uow.run(event.tenantId, async (tx) => {
          for (const m of p.members)
            // eslint-disable-next-line no-await-in-loop -- one transaction, in order
            await tx.time.save({
              month,
              personId: m.personId,
              source: 'timeoff',
              unpaidDays: m.unpaidDays,
              overtimeHours: m.overtimeHours,
              workedHours: m.workedHours,
              overtimeAmountMinor: m.overtimeAmount?.amountMinor ?? null,
              leave: m.leave,
              leaveLeftDays: m.leaveLeftDays,
              leavePendingDays: m.leavePendingDays,
            });
          return 'applied' as const;
        });
      }
      case TenantAdministratorNamed.name:
      case TenantAdministratorRemoved.name: {
        const named = name === TenantAdministratorNamed.name;
        const event = named
          ? parse(TenantAdministratorNamed, raw)
          : parse(TenantAdministratorRemoved, raw);
        if (!event) return 'rejected';
        if (event.payload.entitlement !== 'module.payroll') return 'ignored';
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
