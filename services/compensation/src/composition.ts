import type { IncomingMessage, ServerResponse } from 'node:http';
import { createYoga } from 'graphql-yoga';
import { TenantId } from '@kithena/contracts';
import { logger } from '@kithena/telemetry';

import { contextOf } from './application/context.js';
import { kept, telling } from './application/kept.js';
import type { Deps, UnitOfWork } from './application/ports.js';
import { worldOf } from './application/world.js';
import { yogaOptions } from './graphql/schema.js';
import { callerFromHeaders, withMember, type RecordedEntitlements } from './http/caller.js';
import { compensationListener, compensationServer } from './http/server.js';
import { uuidv7 } from './infrastructure/ids.js';
import { drizzleUnitOfWork, compensationDatabase } from './infrastructure/unit-of-work.js';

/**
 * Compensation's composition root (CMP-032), Payroll's shape. With
 * `COMPENSATION_DATABASE_URL`: the unit of work and the router's caller resolved to
 * its employee. Without it, `/healthz` and the schema only.
 */

type Listener = (request: IncomingMessage, response: ServerResponse) => void;

export interface Composed {
  readonly listener: Listener;
  readonly storage: { readonly uow: UnitOfWork; readonly deps: Deps } | null;
}

/**
 * `run` for a company once nothing has asked for it for `wait` ms: People
 * sending five thousand employees is one run, after the last of them.
 * A timer started by the write itself, never a sweep.
 */
function afterQuiet(
  run: (tenantId: string) => Promise<unknown>,
  wait = 200,
): (tenantId: string) => void {
  const timers = new Map<string, NodeJS.Timeout>();
  return (tenantId) => {
    clearTimeout(timers.get(tenantId));
    const timer = setTimeout(() => {
      timers.delete(tenantId);
      run(tenantId).catch((error: unknown) => {
        logger.warn({ module: 'compensation', err: error }, 'could not work a company out ahead');
      });
    }, wait);
    // Never what keeps the process alive.
    timer.unref();
    timers.set(tenantId, timer);
  };
}

export function composeCompensation(env: NodeJS.ProcessEnv = process.env): Composed {
  const db = compensationDatabase(env);
  if (db === null) {
    logger.warn(
      { module: 'compensation' },
      'COMPENSATION_DATABASE_URL is not set; serving the schema only',
    );
    const yoga = createYoga(yogaOptions);
    return {
      listener: compensationListener((request, response) => {
        void yoga(request, response);
      }),
      storage: null,
    };
  }
  const answers = kept();
  const stored = drizzleUnitOfWork(db);
  /** The server's dependencies, once it is built below: a write cannot land before then. */
  const warmed: { deps: Deps | null } = { deps: null };
  // A write drops what was kept for the company; a moment later it is worked
  // out again, so the next page somebody opens does not wait for it.
  const warm = afterQuiet((tenantId) =>
    stored.run(TenantId.parse(tenantId), async (tx) => {
      if (warmed.deps === null) return;
      const ctx = await contextOf(warmed.deps, tx, {
        tenantId: TenantId.parse(tenantId),
        accountId: 'system',
        personId: null,
        correlationId: uuidv7(),
      });
      await worldOf(ctx);
    }),
  );
  const uow = telling(stored, (tenantId) => {
    answers.wrote(tenantId);
    warm(tenantId);
  });
  const internalToken = env['COMPENSATION_API_TOKEN'] ?? env['INTERNAL_API_TOKEN'] ?? '';
  const recorded: RecordedEntitlements = async (tenantId) => {
    const kept = (await uow.run(TenantId.parse(tenantId), (tx) =>
      tx.settings.get('entitlements'),
    )) as {
      entitlements: string[];
    } | null;
    return kept?.entitlements ?? null;
  };
  const { listener, deps } = compensationServer(
    {
      uow,
      kept: answers,
      callerFrom: withMember(callerFromHeaders(internalToken, recorded), uow),
      // The assistant's secret for its pair (assistant PRD §15.3); empty refuses it.
      assistantCallerFrom: withMember(
        callerFromHeaders(env['ASSISTANT_COMPENSATION_TOKEN'] ?? '', recorded),
        uow,
      ),
    },
    uuidv7,
  );
  warmed.deps = deps;
  return { listener, storage: { uow, deps } };
}
