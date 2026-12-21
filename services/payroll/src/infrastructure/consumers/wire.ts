import { Kafka } from 'kafkajs';
import {
  PeriodClosed,
  PersonHired,
  SalaryChanged,
  TenantAdministratorNamed,
} from '@kithena/contracts';
import { kafkaConfigFrom } from '@kithena/db-kit';
import { logger, onShutdown } from '@kithena/telemetry';

import type { Deps } from '../../application/ports.js';
import { payrollConsumer } from './handle.js';

/**
 * People's, Time Off's and identity's topics, each its own group, from the
 * beginning the first time: every handler is idempotent, and somebody hired
 * before Payroll was bought is an employee all the same. Onboarding's wiring.
 */
export function wireConsumers(env: NodeJS.ProcessEnv, deps: Deps | null): void {
  const started = startConsumers(env, deps);
  started.catch((error: unknown) => {
    logger.error({ err: error }, 'payroll consumers failed');
    process.exit(1);
  });
  onShutdown('payroll consumer', async () => (await started)?.stop());
}

async function startConsumers(
  env: NodeJS.ProcessEnv,
  deps: Deps | null,
): Promise<{ stop(): Promise<void> } | null> {
  const kafka = kafkaConfigFrom(env, 'payroll');
  if (deps === null || kafka === null) {
    logger.info(
      { module: 'payroll' },
      'PAYROLL_DATABASE_URL or KAFKA_BROKERS unset; not consuming',
    );
    return null;
  }
  const handle = payrollConsumer(deps);
  const consumers = await Promise.all([
    consume(new Kafka(kafka), 'payroll', PersonHired.topic, handle),
    consume(new Kafka(kafka), 'payroll-timeoff', PeriodClosed.topic, handle),
    consume(new Kafka(kafka), 'payroll-compensation', SalaryChanged.topic, handle),
    consume(new Kafka(kafka), 'payroll-identity', TenantAdministratorNamed.topic, handle),
  ]);
  return {
    stop: async () => {
      await Promise.all(consumers.map((c) => c.disconnect()));
    },
  };
}

async function consume(
  kafka: Kafka,
  groupId: string,
  topic: string,
  handle: (envelope: unknown) => Promise<unknown>,
) {
  const consumer = kafka.consumer({ groupId });
  await consumer.connect();
  await consumer.subscribe({ topics: [topic], fromBeginning: true });
  await consumer.run({
    eachMessage: async ({ message }) => {
      if (message.value === null) return;
      let envelope: unknown;
      try {
        envelope = JSON.parse(message.value.toString('utf8'));
      } catch {
        logger.warn('message was not JSON; skipped');
        return;
      }
      await handle(envelope);
    },
  });
  return consumer;
}
