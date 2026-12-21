import { sql, type SQL } from 'drizzle-orm';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { outboxTable, publish, withTenant } from '@kithena/db-kit';
import { logger, onShutdown } from '@kithena/telemetry';

import type {
  AdjustmentRecord,
  Employee,
  Frozen,
  Label,
  PeriodRecord,
  TimeRecord,
  Tx,
  UnitOfWork,
} from '../application/ports.js';
import { major, type BankAccount } from '../domain/export.js';
import { inForce } from '../domain/pay.js';
import type { Sealer } from './sealer.js';

/**
 * One tenant, one transaction, every store (PAY-028), over
 * `migrations/20261220120010_payroll_core.sql`, in raw SQL as Onboarding's is.
 *
 * A row's facts are its `body`; the columns beside it are what a query reads
 * or a constraint holds. Money in a column is `numeric(19,4)` in the
 * currency's major unit; in a body it is minor units, as it travels. A bank
 * account is never in a body: it is sealed in its own column, and without the
 * key it reads as none.
 */

const outbox = outboxTable('payroll');

type Row = Record<string, unknown>;
const rows = async (tx: PostgresJsDatabase, query: SQL): Promise<Row[]> => [
  ...(await tx.execute<Row>(query)),
];
const one = async (tx: PostgresJsDatabase, query: SQL): Promise<Row | null> =>
  (await rows(tx, query))[0] ?? null;
const J = (value: unknown) => sql`${JSON.stringify(value)}::jsonb`;
/** An amount in the currency's own unit, as the decimal text Postgres reads into `numeric(19,4)`. */
const N = (minor: number, currency: string) => sql`${major(minor, currency)}::numeric`;

function storesIn(tx: PostgresJsDatabase, T: string, sealer: Sealer | null): Tx {
  const employeeOf = (r: Row): Employee => {
    const sealed = r['bank_sealed'];
    const opened =
      typeof sealed === 'string' && sealer !== null
        ? sealer.open(sealed, String(r['person_id']))
        : null;
    return {
      ...(r['body'] as Omit<Employee, 'bank'>),
      bank: opened === null ? null : (JSON.parse(opened) as BankAccount),
    };
  };
  return {
    employees: {
      get: async (id) => {
        const r = await one(tx, sql`SELECT * FROM payroll.employee WHERE person_id = ${id}`);
        return r === null ? null : employeeOf(r);
      },
      byAccount: async (account) => {
        const found = await rows(
          tx,
          sql`SELECT * FROM payroll.employee WHERE account_id = ${account} LIMIT 2`,
        );
        return found.length === 1 && found[0] !== undefined ? employeeOf(found[0]) : null;
      },
      list: async () =>
        (await rows(tx, sql`SELECT * FROM payroll.employee ORDER BY name, person_id`)).map(
          employeeOf,
        ),
      save: async (e) => {
        const { bank, ...body } = e;
        // With no key a bank account cannot be read, so it is not written over either.
        const sealed =
          bank === null ? null : (sealer?.seal(JSON.stringify(bank), e.personId) ?? null);
        const keep = sealer === null;
        const paid = inForce(e.compensation).at(-1) ?? null;
        await tx.execute(sql`INSERT INTO payroll.employee (tenant_id, person_id, account_id, name, number, start_date, end_date, excluded, source, pay_amount, pay_currency, bank_sealed, body)
          VALUES (${T}, ${e.personId}, ${e.accountId}, ${e.name}, ${e.number}, ${e.start}, ${e.end}, ${e.excluded}, ${e.source},
            ${paid === null ? null : N(paid.amountMinor, paid.currency)}, ${paid?.currency ?? null}, ${sealed}, ${J(body)})
          ON CONFLICT (tenant_id, person_id) DO UPDATE SET account_id = EXCLUDED.account_id, name = EXCLUDED.name, number = EXCLUDED.number,
            start_date = EXCLUDED.start_date, end_date = EXCLUDED.end_date, excluded = EXCLUDED.excluded, source = EXCLUDED.source,
            pay_amount = EXCLUDED.pay_amount, pay_currency = EXCLUDED.pay_currency,
            bank_sealed = CASE WHEN ${keep} THEN payroll.employee.bank_sealed ELSE EXCLUDED.bank_sealed END,
            body = EXCLUDED.body, updated_at = now()`);
      },
    },
    labels: {
      list: async () =>
        (await rows(tx, sql`SELECT kind, id, name FROM payroll.label`)).map((r): Label => ({
          kind: r['kind'] as Label['kind'],
          id: String(r['id']),
          name: String(r['name']),
        })),
      save: async (l) => {
        await tx.execute(sql`INSERT INTO payroll.label (tenant_id, kind, id, name) VALUES (${T}, ${l.kind}, ${l.id}, ${l.name})
          ON CONFLICT (tenant_id, kind, id) DO UPDATE SET name = EXCLUDED.name`);
      },
    },
    admins: {
      has: async (a) =>
        (await one(tx, sql`SELECT 1 AS ok FROM payroll.admin WHERE account_id = ${a}`)) !== null,
      add: async (a) => {
        await tx.execute(
          sql`INSERT INTO payroll.admin (tenant_id, account_id) VALUES (${T}, ${a}) ON CONFLICT DO NOTHING`,
        );
      },
      remove: async (a) => {
        await tx.execute(sql`DELETE FROM payroll.admin WHERE account_id = ${a}`);
      },
    },
    periods: {
      get: async (month) =>
        ((await one(tx, sql`SELECT body FROM payroll.period WHERE month = ${month}`))?.['body'] as
          PeriodRecord | undefined) ?? null,
      list: async () =>
        (await rows(tx, sql`SELECT body FROM payroll.period ORDER BY month`)).map(
          (r) => r['body'] as PeriodRecord,
        ),
      save: async (p) => {
        await tx.execute(sql`INSERT INTO payroll.period (tenant_id, id, month, state, pay_date, checksum, body)
          VALUES (${T}, ${p.id}, ${p.month}, ${p.state}, ${p.payDate}, ${p.checksum}, ${J(p)})
          ON CONFLICT (tenant_id, month) DO UPDATE SET state = EXCLUDED.state, pay_date = EXCLUDED.pay_date,
            checksum = EXCLUDED.checksum, body = EXCLUDED.body, updated_at = now()`);
      },
    },
    frozen: {
      between: async (from, to) =>
        (
          await rows(
            tx,
            sql`SELECT body FROM payroll.statement WHERE month >= ${from} AND month <= ${to}`,
          )
        ).map((r) => r['body'] as Frozen),
      forPerson: async (personId) =>
        (await rows(tx, sql`SELECT body FROM payroll.statement WHERE person_id = ${personId}`)).map(
          (r) => r['body'] as Frozen,
        ),
      replace: async (month, frozen) => {
        await tx.execute(sql`DELETE FROM payroll.statement WHERE month = ${month}`);
        for (const f of frozen) {
          const s = f.statement;
          // eslint-disable-next-line no-await-in-loop -- one transaction, in order
          await tx.execute(sql`INSERT INTO payroll.statement (tenant_id, month, person_id, currency, gross, deductions, total, body)
            VALUES (${T}, ${month}, ${s.personId}, ${s.currency}, ${N(s.grossMinor, s.currency)}, ${N(s.deductionsMinor, s.currency)}, ${N(s.totalMinor, s.currency)}, ${J(f)})`);
        }
      },
    },
    adjustments: {
      get: async (id) =>
        ((await one(tx, sql`SELECT body FROM payroll.adjustment WHERE id = ${id}`))?.['body'] as
          AdjustmentRecord | undefined) ?? null,
      forMonth: async (month) =>
        (
          await rows(
            tx,
            sql`SELECT body FROM payroll.adjustment WHERE month = ${month} ORDER BY created_at, id`,
          )
        ).map((r) => r['body'] as AdjustmentRecord),
      save: async (a) => {
        await tx.execute(sql`INSERT INTO payroll.adjustment (tenant_id, id, month, person_id, item_key, body)
          VALUES (${T}, ${a.id}, ${a.month}, ${a.personId}, ${a.itemKey}, ${J(a)})
          ON CONFLICT (tenant_id, id) DO UPDATE SET item_key = EXCLUDED.item_key, body = EXCLUDED.body`);
      },
      remove: async (id) => {
        await tx.execute(sql`DELETE FROM payroll.adjustment WHERE id = ${id}`);
      },
    },
    time: {
      between: async (from, to) =>
        (
          await rows(
            tx,
            sql`SELECT body FROM payroll.time_input WHERE month >= ${from} AND month <= ${to}`,
          )
        ).map((r) => r['body'] as TimeRecord),
      forPerson: async (personId, from, to) =>
        (
          await rows(
            tx,
            sql`SELECT body FROM payroll.time_input WHERE person_id = ${personId} AND month >= ${from} AND month <= ${to}`,
          )
        ).map((r) => r['body'] as TimeRecord),
      save: async (t) => {
        await tx.execute(sql`INSERT INTO payroll.time_input (tenant_id, month, person_id, source, body)
          VALUES (${T}, ${t.month}, ${t.personId}, ${t.source}, ${J(t)})
          ON CONFLICT (tenant_id, month, person_id, source) DO UPDATE SET body = EXCLUDED.body, updated_at = now()`);
      },
      remove: async (month, personId, source) => {
        await tx.execute(
          sql`DELETE FROM payroll.time_input WHERE month = ${month} AND person_id = ${personId} AND source = ${source}`,
        );
      },
    },
    settings: {
      get: async (key) =>
        (await one(tx, sql`SELECT value FROM payroll.settings WHERE key = ${key}`))?.['value'] ??
        null,
      set: async (key, value) => {
        await tx.execute(sql`INSERT INTO payroll.settings (tenant_id, key, value) VALUES (${T}, ${key}, ${J(value)})
          ON CONFLICT (tenant_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`);
      },
    },
    idempotency: {
      get: async (key) => {
        const r = await one(
          tx,
          sql`SELECT request_hash, status, answer FROM payroll.idempotency_key WHERE key = ${key}`,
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
        await tx.execute(sql`INSERT INTO payroll.idempotency_key (tenant_id, key, request_hash, status, answer)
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

export function drizzleUnitOfWork(db: PostgresJsDatabase, sealer: Sealer | null): UnitOfWork {
  return {
    run: (tenantId, fn) =>
      withTenant(db, tenantId, async (tx) => {
        await tx.execute(
          sql`INSERT INTO payroll.tenant (tenant_id) VALUES (${tenantId}) ON CONFLICT DO NOTHING`,
        );
        return fn(storesIn(tx, tenantId, sealer));
      }),
  };
}

/** Payroll's pool, as `svc_payroll`, closed on SIGTERM; null without a URL. */
export function payrollDatabase(env: NodeJS.ProcessEnv = process.env): PostgresJsDatabase | null {
  const url = env['PAYROLL_DATABASE_URL'];
  if (!url) {
    logger.info({ module: 'payroll' }, 'PAYROLL_DATABASE_URL unset; no storage');
    return null;
  }
  const client = postgres(url, { max: 5 });
  onShutdown('payroll database', () => client.end({ timeout: 5 }));
  return drizzle(client);
}
