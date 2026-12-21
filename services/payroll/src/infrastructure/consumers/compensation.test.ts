import { randomUUID } from 'node:crypto';
import { AwardGranted, AwardRevoked, SalaryChanged, type TenantId } from '@kithena/contracts';
import type { Clock } from '@kithena/domain-kit';
import { expect, it } from 'vitest';

import type { Employee } from '../../application/ports.js';
import { memoryUnitOfWork } from '../../testing/memory.js';
import { uuidv7 } from '../ids.js';
import { payrollConsumer } from './handle.js';

/** What Compensation decides, as Payroll pays it (CMP-040): a dated salary and a bonus in its month. */

const tenantId = randomUUID() as TenantId;
const ada = randomUUID();

const envelope = (eventName: string, effectiveFrom: string, payload: unknown) => ({
  eventId: uuidv7(),
  eventName,
  eventVersion: 1,
  tenantId,
  occurredAt: '2027-01-10T08:00:00.000Z',
  recordedAt: '2027-01-10T08:00:00.000Z',
  effectiveFrom,
  aggregate: { type: 'person', id: ada, version: 0 },
  actor: { kind: 'system', process: 'compensation' },
  correlationId: randomUUID(),
  causationId: null,
  payload,
});

it('takes a salary and an award from Compensation, and gives a taken-back award up', async () => {
  const uow = memoryUnitOfWork();
  const consume = payrollConsumer({ uow, clock: {} as Clock, newId: randomUUID, keepsBank: false });
  const employee: Employee = {
    personId: ada,
    accountId: null,
    name: 'Ada',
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
    start: '2024-03-01',
    end: null,
    excluded: false,
    source: 'payroll',
    compensation: [],
    recurring: [],
    bank: null,
  };
  await uow.run(tenantId, (tx) => tx.employees.save(employee));

  const salary = {
    personId: ada,
    amount: { amountMinor: 6_300_000, currency: 'EUR' },
    previousAmount: null,
    basis: 'year',
    weeklyHours: null,
    reason: 'merit',
    cycleId: null,
    supersedes: null,
  };
  const raise = envelope(SalaryChanged.name, '2027-04-01', salary);
  expect(await consume(raise)).toBe('applied');
  expect(await consume(raise)).toBe('unchanged');
  // Somebody Payroll does not pay is nobody's salary to keep.
  expect(
    await consume({
      ...raise,
      eventId: uuidv7(),
      payload: { ...salary, personId: randomUUID() },
    }),
  ).toBe('ignored');
  const held = await uow.run(tenantId, (tx) => tx.employees.get(ada));
  // Whose employee they are does not change with who set the pay.
  expect(held).toMatchObject({
    source: 'payroll',
    compensation: [
      {
        effectiveFrom: '2027-04-01',
        amountMinor: 6_300_000,
        unit: 'year',
        weeklyHours: '40',
        source: 'compensation',
      },
    ],
  });

  // April is already with its approver: the award is paid in May.
  await uow.run(tenantId, (tx) =>
    tx.periods.save({
      id: randomUUID(),
      month: '2027-04',
      state: 'in_review',
      payDate: '2027-04-28',
      submittedBy: null,
      submittedAt: null,
      approvedBy: null,
      approvedAt: null,
      paidOn: null,
      checksum: null,
      reason: null,
      summary: null,
    }),
  );
  const awardId = randomUUID();
  const award = envelope(AwardGranted.name, '2027-04-01', {
    awardId,
    personId: ada,
    amount: { amountMinor: 100_000, currency: 'EUR' },
    label: 'Spot bonus',
    cycleId: null,
  });
  expect(await consume(award)).toBe('applied');
  expect(await consume(award)).toBe('unchanged');
  expect(await uow.run(tenantId, (tx) => tx.adjustments.forMonth('2027-05'))).toEqual([
    expect.objectContaining({
      id: awardId,
      itemKey: 'bonus',
      amountMinor: 100_000,
      note: 'Spot bonus',
    }),
  ]);
  const revoked = envelope(AwardRevoked.name, '2027-04-01', { awardId, personId: ada });
  expect(await consume(revoked)).toBe('applied');
  expect(await consume(revoked)).toBe('ignored');
  expect(await uow.run(tenantId, (tx) => tx.adjustments.forMonth('2027-05'))).toEqual([]);
});
