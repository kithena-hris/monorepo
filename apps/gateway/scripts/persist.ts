import { createHash } from 'node:crypto';
import { mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildASTSchema, parse, validate } from 'graphql';

import { OPERATIONS as PEOPLE } from '../../web/src/lib/people-operations.ts';
import { OPERATIONS as TIMEOFF } from '../../web/src/lib/timeoff-operations.ts';
import { OPERATIONS as DOCUMENTS } from '../../web/src/lib/documents-operations.ts';
import { OPERATIONS as RECRUITING } from '../../web/src/lib/recruiting-operations.ts';
import { OPERATIONS as ONBOARDING } from '../../web/src/lib/onboarding-operations.ts';
import { OPERATIONS as PERFORMANCE } from '../../web/src/lib/performance-operations.ts';
import { OPERATIONS as PAYROLL } from '../../web/src/lib/payroll-operations.ts';
import { OPERATIONS as COMPENSATION } from '../../web/src/lib/compensation-operations.ts';

/**
 * The router's safelist, generated from the tenant app's operations (PEO-113):
 * People's and Time Off's (TOF-060).
 *
 * One `persisted/operations/<sha256>.json` per operation, `{ version: 1, body }`,
 * which is what the router's file-system storage provider reads (`config.yaml`,
 * `persisted_operations.storage`). The hash is of the document exactly as the
 * shell sends it. Every operation is validated against People's schema first,
 * so a stale one fails here rather than as a refusal in production.
 *
 * `--check` writes nothing and fails when the files are not what this would
 * write: `pnpm test` runs it, so an operation added without regenerating fails
 * the build rather than the router.
 */

const HERE = fileURLToPath(new URL('..', import.meta.url));
const OUT = join(HERE, 'persisted/operations');
// Every subgraph the tenant app reads: an operation is valid when one of them
// answers it (none spans two yet): People's, Time Off's, Documents' or the activity log's.
const SDLS = [
  join(HERE, '../../services/people/schemas/people.graphql'),
  join(HERE, '../../services/timeoff/schemas/timeoff.graphql'),
  join(HERE, '../../services/documents/schemas/documents.graphql'),
  join(HERE, '../../services/recruiting/schemas/recruiting.graphql'),
  join(HERE, '../../services/onboarding/schemas/onboarding.graphql'),
  join(HERE, '../../services/performance/schemas/performance.graphql'),
  join(HERE, '../../services/payroll/schemas/payroll.graphql'),
  join(HERE, '../../services/compensation/schemas/compensation.graphql'),
  join(HERE, '../../platform/audit/schemas/audit.graphql'),
];

const schemas = await Promise.all(
  SDLS.map(async (sdl) =>
    buildASTSchema(parse(await readFile(sdl, 'utf8')), { assumeValidSDL: true }),
  ),
);

const wanted = new Map<string, string>();
const problems: string[] = [];
for (const [name, body] of [
  ...Object.entries(PEOPLE),
  ...Object.entries(TIMEOFF),
  ...Object.entries(DOCUMENTS),
  ...Object.entries(RECRUITING),
  ...Object.entries(ONBOARDING),
  ...Object.entries(PERFORMANCE),
  ...Object.entries(PAYROLL),
  ...Object.entries(COMPENSATION),
]) {
  const each = schemas.map((schema) => validate(schema, parse(body)));
  const errors = each.find((e) => e.length === 0) ?? each[0] ?? [];
  if (errors.length > 0) problems.push(`${name}: ${errors.map((e) => e.message).join('; ')}`);
  const hash = createHash('sha256').update(body).digest('hex');
  wanted.set(`${hash}.json`, `${JSON.stringify({ version: 1, body })}\n`);
}
if (problems.length > 0) {
  console.error(`Operations no subgraph's schema accepts:\n${problems.join('\n')}`);
  process.exit(1);
}

await mkdir(OUT, { recursive: true });
const present = new Set((await readdir(OUT)).filter((f) => f.endsWith('.json')));

if (process.argv.includes('--check')) {
  const stale: string[] = [];
  for (const [file, content] of wanted) {
    const on = present.has(file) ? await readFile(join(OUT, file), 'utf8') : null;
    if (on !== content) stale.push(`missing or changed: ${file}`);
  }
  for (const file of present) if (!wanted.has(file)) stale.push(`not an operation: ${file}`);
  if (stale.length > 0) {
    console.error(
      `apps/gateway/persisted is out of date; run pnpm --filter @kithena/gateway persist\n${stale.join('\n')}`,
    );
    process.exit(1);
  }
  console.log(`${String(wanted.size)} persisted operations, up to date`);
} else {
  for (const file of present) if (!wanted.has(file)) await rm(join(OUT, file));
  for (const [file, content] of wanted) await writeFile(join(OUT, file), content);
  console.log(`${String(wanted.size)} persisted operations written`);
}
