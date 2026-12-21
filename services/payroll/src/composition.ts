import type { IncomingMessage, ServerResponse } from 'node:http';
import { createYoga } from 'graphql-yoga';
import { TenantId } from '@kithena/contracts';
import { logger } from '@kithena/telemetry';

import { kept, telling } from './application/kept.js';
import type { Deps, UnitOfWork } from './application/ports.js';
import { yogaOptions } from './graphql/schema.js';
import { callerFromHeaders, withMember, type RecordedEntitlements } from './http/caller.js';
import { payrollListener, payrollServer } from './http/server.js';
import { uuidv7 } from './infrastructure/ids.js';
import { sealerFrom } from './infrastructure/sealer.js';
import { drizzleUnitOfWork, payrollDatabase } from './infrastructure/unit-of-work.js';

/**
 * Payroll's composition root (PAY-030), Onboarding's shape. With
 * `PAYROLL_DATABASE_URL`: the unit of work and the router's caller resolved to
 * its employee. Without it, `/healthz` and the schema only. Without
 * `PAYROLL_ENCRYPTION_KEY`, everything but keeping a bank account.
 */

type Listener = (request: IncomingMessage, response: ServerResponse) => void;

export interface Composed {
  readonly listener: Listener;
  readonly storage: { readonly uow: UnitOfWork; readonly deps: Deps } | null;
}

export function composePayroll(env: NodeJS.ProcessEnv = process.env): Composed {
  const db = payrollDatabase(env);
  if (db === null) {
    logger.warn({ module: 'payroll' }, 'PAYROLL_DATABASE_URL is not set; serving the schema only');
    const yoga = createYoga(yogaOptions);
    return {
      listener: payrollListener((request, response) => {
        void yoga(request, response);
      }),
      storage: null,
    };
  }
  const sealer = sealerFrom(env);
  if (sealer === null)
    logger.warn(
      { module: 'payroll' },
      'PAYROLL_ENCRYPTION_KEY is not set; bank accounts cannot be kept',
    );
  const answers = kept();
  const uow = telling(drizzleUnitOfWork(db, sealer), answers.wrote);
  const internalToken = env['PAYROLL_API_TOKEN'] ?? env['INTERNAL_API_TOKEN'] ?? '';
  const recorded: RecordedEntitlements = async (tenantId) => {
    const kept = (await uow.run(TenantId.parse(tenantId), (tx) =>
      tx.settings.get('entitlements'),
    )) as {
      entitlements: string[];
    } | null;
    return kept?.entitlements ?? null;
  };
  const { listener, deps } = payrollServer(
    {
      uow,
      kept: answers,
      keepsBank: sealer !== null,
      callerFrom: withMember(callerFromHeaders(internalToken, recorded), uow),
      // The assistant's secret for its pair (assistant PRD §15.3); empty refuses it.
      assistantCallerFrom: withMember(
        callerFromHeaders(env['ASSISTANT_PAYROLL_TOKEN'] ?? '', recorded),
        uow,
      ),
    },
    uuidv7,
  );
  return { listener, storage: { uow, deps } };
}
