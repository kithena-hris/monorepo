import { readdir, readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TenantId } from '@kithena/contracts';
import { startPostgres } from '@kithena/testing';

import { kept, telling } from '../application/kept.js';
import { blank } from '../application/people.js';
import type { Proposal } from '../domain/cycle.js';
import { aReviewCycle } from '../testing/scenario.js';
import { drizzleUnitOfWork } from './unit-of-work.js';

/**
 * Compensation's storage (CMP-030), against every Compensation migration and
 * nothing else, as `svc_compensation`: the scenario the standalone suite runs
 * in memory, over Postgres; one company seeing nothing of another's; and the
 * one race the application cannot see, held by a constraint.
 */

const MIGRATIONS = new URL('../../../../migrations/', import.meta.url);
let stopPg: (() => Promise<void>) | undefined;
const clients: ReturnType<typeof postgres>[] = [];
let admin: ReturnType<typeof postgres>;
let service: ReturnType<typeof postgres>;

beforeAll(async () => {
  const pg = await startPostgres();
  stopPg = pg.stop;
  admin = postgres(pg.url, { max: 1, onnotice: () => {} });
  clients.push(admin);
  const files = (await readdir(MIGRATIONS)).filter((f) => f.includes('_compensation_')).toSorted();
  for (const f of files) {
    // oxlint-disable-next-line no-await-in-loop -- in order, each builds on the last
    await admin.unsafe(await readFile(new URL(f, MIGRATIONS), 'utf8'));
  }
  await admin.unsafe(`ALTER ROLE svc_compensation LOGIN PASSWORD 'svc_compensation'`);
  const url = new URL(pg.url);
  url.username = 'svc_compensation';
  url.password = 'svc_compensation';
  service = postgres(url.toString(), { max: 4 });
  clients.push(service);
}, 180_000);

afterAll(async () => {
  for (const c of clients) await c.end({ timeout: 5 });
  await stopPg?.();
});

const person = (name: string) => ({ ...blank(randomUUID()), name });

const proposal = (cycleId: string, personId: string): Proposal => ({
  id: randomUUID(),
  cycleId,
  personId,
  proposerId: null,
  amountMinor: 100,
  currency: 'EUR',
  basis: 'year',
  weeklyHours: null,
  grade: null,
  awardMinor: null,
  awardTypeKey: null,
  reason: 'merit',
  note: null,
  state: 'draft',
  awaiting: null,
  effectiveFrom: null,
  trail: [],
  createdAt: '2027-01-10T09:00:00.000Z',
  updatedAt: '2027-01-10T09:00:00.000Z',
});

describe('Compensation over Postgres', () => {
  it('runs a review cycle, with everybody’s rows kept between reads', async () => {
    const answers = kept();
    const uow = telling(drizzleUnitOfWork(drizzle(service)), answers.wrote);
    await aReviewCycle({
      uow,
      kept: answers,
      events: async (tenantId) =>
        (
          await admin`SELECT envelope FROM compensation.outbox WHERE tenant_id = ${tenantId} ORDER BY created_at, event_id`
        ).map((r) => {
          const e = r['envelope'] as { eventName: string; payload: unknown };
          return { eventName: e.eventName, payload: e.payload };
        }),
    });
  });

  it('shows one company nothing of another’s', async () => {
    const uow = drizzleUnitOfWork(drizzle(service));
    const mine = randomUUID() as TenantId;
    const theirs = randomUUID() as TenantId;
    await uow.run(mine, (tx) => tx.employees.save(person('Ada')));
    expect(await uow.run(theirs, (tx) => tx.employees.list())).toEqual([]);
    expect((await uow.run(mine, (tx) => tx.employees.list())).map((e) => e.name)).toEqual(['Ada']);
    expect(await service`SELECT * FROM compensation.employee`).toHaveLength(0);
  });

  it('holds one proposal a person in a cycle, and lets a withdrawn one be followed', async () => {
    const uow = drizzleUnitOfWork(drizzle(service));
    const tenant = randomUUID() as TenantId;
    const cycleId = randomUUID();
    const personId = randomUUID();
    const first = proposal(cycleId, personId);
    await uow.run(tenant, (tx) => tx.proposals.save(first));
    await expect(
      uow.run(tenant, (tx) => tx.proposals.save(proposal(cycleId, personId))),
    ).rejects.toThrow();
    await uow.run(tenant, (tx) => tx.proposals.save({ ...first, state: 'withdrawn' }));
    await uow.run(tenant, (tx) => tx.proposals.save(proposal(cycleId, personId)));
    expect(await uow.run(tenant, (tx) => tx.proposals.forCycle(cycleId))).toHaveLength(2);
    // Outside a cycle a person may have had any number of requests.
    await uow.run(tenant, (tx) =>
      tx.proposals.save({ ...proposal(cycleId, personId), cycleId: null }),
    );
    expect(await uow.run(tenant, (tx) => tx.proposals.requests())).toHaveLength(1);
  });
});
