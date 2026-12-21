import { readdir, readFile } from 'node:fs/promises';
import { randomBytes, randomUUID } from 'node:crypto';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { TenantId } from '@kithena/contracts';
import { startPostgres } from '@kithena/testing';

import { kept, telling } from '../application/kept.js';
import type { Employee } from '../application/ports.js';
import { decemberToJanuary } from '../testing/scenario.js';
import { aesSealer } from './sealer.js';
import { drizzleUnitOfWork } from './unit-of-work.js';

/**
 * Payroll's storage (PAY-028), against every Payroll migration and nothing
 * else, as `svc_payroll`: the scenario the standalone suite runs in memory,
 * over Postgres; one company seeing nothing of another's; and a bank account
 * that is sealed where it rests.
 */

const MIGRATIONS = new URL('../../../../migrations/', import.meta.url);
let stopPg: (() => Promise<void>) | undefined;
const clients: ReturnType<typeof postgres>[] = [];
let admin: ReturnType<typeof postgres>;
let service: ReturnType<typeof postgres>;
const sealer = aesSealer(randomBytes(32));

beforeAll(async () => {
  const pg = await startPostgres();
  stopPg = pg.stop;
  admin = postgres(pg.url, { max: 1, onnotice: () => {} });
  clients.push(admin);
  const files = (await readdir(MIGRATIONS)).filter((f) => f.includes('_payroll_')).toSorted();
  for (const f of files) {
    // oxlint-disable-next-line no-await-in-loop -- in order, each builds on the last
    await admin.unsafe(await readFile(new URL(f, MIGRATIONS), 'utf8'));
  }
  await admin.unsafe(`ALTER ROLE svc_payroll LOGIN PASSWORD 'svc_payroll'`);
  const url = new URL(pg.url);
  url.username = 'svc_payroll';
  url.password = 'svc_payroll';
  service = postgres(url.toString(), { max: 4 });
  clients.push(service);
}, 180_000);

afterAll(async () => {
  for (const c of clients) await c.end({ timeout: 5 });
  await stopPg?.();
});

const employee = (name: string): Employee => ({
  personId: randomUUID(),
  accountId: null,
  name,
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
  start: '2024-01-01',
  end: null,
  excluded: false,
  source: 'payroll',
  compensation: [],
  recurring: [],
  bank: { iban: 'DE89370400440532013000', bic: null, holder: null },
});

describe('Payroll over Postgres', () => {
  it('runs December to January, with a month’s rows kept between reads', async () => {
    const answers = kept();
    const uow = telling(drizzleUnitOfWork(drizzle(service), sealer), answers.wrote);
    await decemberToJanuary({
      uow,
      kept: answers,
      events: async (tenantId) =>
        (
          await admin`SELECT envelope FROM payroll.outbox WHERE tenant_id = ${tenantId} ORDER BY created_at, event_id`
        ).map((r) => {
          const e = r['envelope'] as { eventName: string; payload: unknown };
          return { eventName: e.eventName, payload: e.payload };
        }),
    });
  });

  it('shows one company nothing of another’s', async () => {
    const uow = drizzleUnitOfWork(drizzle(service), sealer);
    const mine = randomUUID() as TenantId;
    const theirs = randomUUID() as TenantId;
    await uow.run(mine, (tx) => tx.employees.save(employee('Ada')));
    expect(await uow.run(theirs, (tx) => tx.employees.list())).toEqual([]);
    expect((await uow.run(mine, (tx) => tx.employees.list())).map((e) => e.name)).toEqual(['Ada']);
    expect(await service`SELECT * FROM payroll.employee`).toHaveLength(0);
  });

  it('says a company was written to once the write stands, and never for a read', async () => {
    const written: string[] = [];
    const uow = telling(drizzleUnitOfWork(drizzle(service), sealer), (tenantId) =>
      written.push(tenantId),
    );
    const tenant = randomUUID() as TenantId;
    await uow.run(tenant, (tx) => tx.employees.list());
    expect(written).toEqual([]);
    await uow.run(tenant, (tx) => tx.employees.save(employee('Ada')));
    expect(written).toEqual([tenant]);
    // A transaction undone wrote nothing.
    await expect(
      uow.run(tenant, async (tx) => {
        await tx.employees.save(employee('Ben'));
        throw new Error('undone');
      }),
    ).rejects.toThrow('undone');
    expect(written).toEqual([tenant]);
  });

  it('keeps a bank account sealed, and unreadable with no key or another row’s', async () => {
    const tenant = randomUUID() as TenantId;
    const ada = employee('Ada');
    await drizzleUnitOfWork(drizzle(service), sealer).run(tenant, (tx) => tx.employees.save(ada));
    const [row] =
      await admin`SELECT bank_sealed, body::text AS body FROM payroll.employee WHERE person_id = ${ada.personId}`;
    expect(String(row?.['bank_sealed'])).not.toContain('DE89');
    expect(String(row?.['body'])).not.toContain('DE89');
    expect(sealer.open(String(row?.['bank_sealed']), randomUUID())).toBeNull();

    // With no key the account reads as none, and a save does not wipe it.
    const keyless = drizzleUnitOfWork(drizzle(service), null);
    const read = await keyless.run(tenant, (tx) => tx.employees.get(ada.personId));
    expect(read?.bank).toBeNull();
    await keyless.run(tenant, (tx) => tx.employees.save({ ...ada, bank: null, number: '7' }));
    const again = await drizzleUnitOfWork(drizzle(service), sealer).run(tenant, (tx) =>
      tx.employees.get(ada.personId),
    );
    expect(again).toMatchObject({ number: '7', bank: { iban: 'DE89370400440532013000' } });
  });
});
