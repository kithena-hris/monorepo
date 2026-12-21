import { sql, type SQL } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { outboxTable, publish, withTenant } from '@kithena/db-kit';
import { logger, onShutdown } from '@kithena/telemetry';

import type { Employee, Label, Tx, UnitOfWork } from '../application/ports.js';
import type { Cycle, Proposal } from '../domain/cycle.js';
import { major } from '../domain/export.js';
import { inForce, type Band } from '../domain/pay.js';

/**
 * One tenant, one transaction, every store (CMP-030), over
 * `migrations/20261221120010_compensation_core.sql`, in raw SQL as Payroll's is.
 *
 * A row's facts are its `body`; the columns beside it are what a query reads
 * or a constraint holds. Money in a column is `numeric(19,4)` in the
 * currency's major unit; in a body it is minor units, as it travels.
 */

const outbox = outboxTable('compensation');

type Row = Record<string, unknown>;
const rows = async (tx: PostgresJsDatabase, query: SQL): Promise<Row[]> => [
  ...(await tx.execute<Row>(query)),
];
const one = async (tx: PostgresJsDatabase, query: SQL): Promise<Row | null> =>
  (await rows(tx, query))[0] ?? null;
const J = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
/** An amount in the currency's own unit, as the decimal text Postgres reads into `numeric(19,4)`. */
const N = (minor: number, currency: string) => sql`${major(minor, currency)}::numeric`;

function storesIn(tx: PostgresJsDatabase, T: string): Tx {
  const employeeOf = (r: Row): Employee => r['body'] as Employee;
  const proposals = async (where: SQL): Promise<Proposal[]> =>
    (
      await rows(
        tx,
        sql`SELECT body FROM compensation.proposal WHERE ${where} ORDER BY created_at, id`,
      )
    ).map((r) => r['body'] as Proposal);
  return {
    employees: {
      get: async (id) => {
        const r = await one(
          tx,
          sql`SELECT body FROM compensation.employee WHERE person_id = ${id}`,
        );
        return r === null ? null : employeeOf(r);
      },
      byAccount: async (account) => {
        const found = await rows(
          tx,
          sql`SELECT body FROM compensation.employee WHERE account_id = ${account} LIMIT 2`,
        );
        return found.length === 1 && found[0] !== undefined ? employeeOf(found[0]) : null;
      },
      list: async () =>
        (await rows(tx, sql`SELECT body FROM compensation.employee ORDER BY name, person_id`)).map(
          employeeOf,
        ),
      save: async (e) => {
        const paid = inForce(e.pay).at(-1) ?? null;
        await tx.execute(sql`INSERT INTO compensation.employee (tenant_id, person_id, account_id, name, start_date, end_date, excluded, source, grade, pay_amount, pay_currency, body)
          VALUES (${T}, ${e.personId}, ${e.accountId}, ${e.name}, ${e.start}, ${e.end}, ${e.excluded}, ${e.source}, ${e.grade},
            ${paid === null ? null : N(paid.amountMinor, paid.currency)}, ${paid?.currency ?? null}, ${J(e)})
          ON CONFLICT (tenant_id, person_id) DO UPDATE SET account_id = EXCLUDED.account_id, name = EXCLUDED.name,
            start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date, excluded = EXCLUDED.excluded, source = EXCLUDED.source,
            grade = EXCLUDED.grade, pay_amount = EXCLUDED.pay_amount, pay_currency = EXCLUDED.pay_currency,
            body = EXCLUDED.body, updated_at = now()`);
      },
    },
    labels: {
      list: async () =>
        (await rows(tx, sql`SELECT kind, id, name FROM compensation.label`)).map((r): Label => ({
          kind: r['kind'] as Label['kind'],
          id: String(r['id']),
          name: String(r['name']),
        })),
      save: async (l) => {
        await tx.execute(sql`INSERT INTO compensation.label (tenant_id, kind, id, name) VALUES (${T}, ${l.kind}, ${l.id}, ${l.name})
          ON CONFLICT (tenant_id, kind, id) DO UPDATE SET name = EXCLUDED.name`);
      },
    },
    admins: {
      has: async (a) =>
        (await one(tx, sql`SELECT 1 AS ok FROM compensation.admin WHERE account_id = ${a}`)) !==
        null,
      add: async (a) => {
        await tx.execute(
          sql`INSERT INTO compensation.admin (tenant_id, account_id) VALUES (${T}, ${a}) ON CONFLICT DO NOTHING`,
        );
      },
      remove: async (a) => {
        await tx.execute(sql`DELETE FROM compensation.admin WHERE account_id = ${a}`);
      },
    },
    bands: {
      list: async () =>
        (await rows(tx, sql`SELECT body FROM compensation.band ORDER BY effective_from, id`)).map(
          (r) => r['body'] as Band,
        ),
      save: async (b) => {
        // A band is never changed: the same id again is the same band again.
        await tx.execute(sql`INSERT INTO compensation.band (tenant_id, id, grade, currency, location, effective_from, supersedes, source, minimum, midpoint, maximum, body)
          VALUES (${T}, ${b.id}, ${b.grade}, ${b.currency}, ${b.location}, ${b.effectiveFrom}, ${b.supersedes}, ${b.source},
            ${N(b.minMinor, b.currency)}, ${N(b.midMinor, b.currency)}, ${N(b.maxMinor, b.currency)}, ${J(b)})
          ON CONFLICT (tenant_id, id) DO NOTHING`);
      },
      remove: async (id) => {
        await tx.execute(sql`DELETE FROM compensation.band WHERE id = ${id}`);
      },
    },
    cycles: {
      get: async (id) =>
        ((await one(tx, sql`SELECT body FROM compensation.cycle WHERE id = ${id}`))?.['body'] as
          Cycle | undefined) ?? null,
      list: async () =>
        (await rows(tx, sql`SELECT body FROM compensation.cycle ORDER BY created_at DESC, id`)).map(
          (r) => r['body'] as Cycle,
        ),
      save: async (c) => {
        await tx.execute(sql`INSERT INTO compensation.cycle (tenant_id, id, name, state, effective_from, body, created_at)
          VALUES (${T}, ${c.id}, ${c.name}, ${c.state}, ${c.effectiveFrom}, ${J(c)}, ${c.createdAt})
          ON CONFLICT (tenant_id, id) DO UPDATE SET name = EXCLUDED.name, state = EXCLUDED.state,
            effective_from = EXCLUDED.effective_from, body = EXCLUDED.body, updated_at = now()`);
      },
    },
    proposals: {
      get: async (id) =>
        ((await one(tx, sql`SELECT body FROM compensation.proposal WHERE id = ${id}`))?.['body'] as
          Proposal | undefined) ?? null,
      forCycle: (cycleId) => proposals(sql`cycle_id = ${cycleId}`),
      forPerson: (personId) => proposals(sql`person_id = ${personId}`),
      requests: () => proposals(sql`cycle_id IS NULL`),
      waiting: () => proposals(sql`state = 'submitted'`),
      save: async (p) => {
        await tx.execute(sql`INSERT INTO compensation.proposal (tenant_id, id, cycle_id, person_id, state, awaiting, body, created_at, updated_at)
          VALUES (${T}, ${p.id}, ${p.cycleId}, ${p.personId}, ${p.state}, ${p.awaiting}, ${J(p)}, ${p.createdAt}, ${p.updatedAt})
          ON CONFLICT (tenant_id, id) DO UPDATE SET state = EXCLUDED.state, awaiting = EXCLUDED.awaiting,
            body = EXCLUDED.body, updated_at = EXCLUDED.updated_at`);
      },
    },
    settings: {
      get: async (key) =>
        (await one(tx, sql`SELECT value FROM compensation.settings WHERE key = ${key}`))?.[
          'value'
        ] ?? null,
      set: async (key, value) => {
        await tx.execute(sql`INSERT INTO compensation.settings (tenant_id, key, value) VALUES (${T}, ${key}, ${J(value)})
          ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
      },
    },
    idempotency: {
      get: async (key) => {
        const r = await one(
          tx,
          sql`SELECT request_hash, status, answer FROM compensation.idempotency_key WHERE key = ${key}`,
        );
        return r === null
          ? null
          : {
              requestHash: String(r['request_hash']),
              status: Number(r['status']),
              answer: r['answer'],
            };
      },
      put: async (key, requestHash, status, answer) => {
        await tx.execute(sql`INSERT INTO compensation.idempotency_key (tenant_id, key, request_hash, status, answer)
          VALUES (${T}, ${key}, ${requestHash}, ${status}, ${J(answer)})`);
      },
    },
    outbox: {
      publish: async (events) => {
        if (events.length > 0) await publish(tx, outbox, events);
      },
    },
  };
}

export function drizzleUnitOfWork(db: PostgresJsDatabase): UnitOfWork {
  return {
    run: (tenantId, fn) =>
      withTenant(db, tenantId, async (tx) => {
        await tx.execute(
          sql`INSERT INTO compensation.tenant (tenant_id) VALUES (${tenantId}) ON CONFLICT DO NOTHING`,
        );
        return fn(storesIn(tx, tenantId));
      }),
  };
}

/** Compensation's pool, as `svc_compensation`, closed on SIGTERM; null without a URL. */
export function compensationDatabase(
  env: NodeJS.ProcessEnv = process.env,
): PostgresJsDatabase | null {
  const url = env['COMPENSATION_DATABASE_URL'];
  if (!url) {
    logger.info({ module: 'compensation' }, 'COMPENSATION_DATABASE_URL unset; no storage');
    return null;
  }
  const client = postgres(url, { max: 5 });
  onShutdown('compensation database', () => client.end({ timeout: 5 }));
  return drizzle(client);
}
