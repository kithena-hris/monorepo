import { createServer } from 'node:http';
import { inReaderLanguage } from '@kithena/auth-kit';
import { drain, logger, onShutdown, startTelemetry } from '@kithena/telemetry';

import manifest from '../module.manifest.js';
import { composeCompensation } from './composition.js';
import { wireConsumers } from './infrastructure/consumers/wire.js';

startTelemetry(`kithena-${manifest.key}`);
const { listener, storage } = composeCompensation(process.env);
wireConsumers(process.env, storage?.deps ?? null);

// Each request in its reader's language: the words the module writes for them.
const server = createServer((request, response) => {
  inReaderLanguage(request.headers, () => {
    listener(request, response);
  });
});
onShutdown('http server', () => drain(server));
// 4009 by convention (modules on 40xx); `COMPENSATION_PORT` for a second copy.
const port = Number(process.env['COMPENSATION_PORT'] ?? 4009);
server.listen(port, () => {
  logger.info({ module: manifest.key, port }, 'subgraph listening');
});
