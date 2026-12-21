import type { IncomingMessage, ServerResponse } from 'node:http';
import { createYoga } from 'graphql-yoga';
import { err, failure, systemClock } from '@kithena/domain-kit';

import type { Deps } from '../application/ports.js';
import { configureGraphQL, yogaOptions } from '../graphql/schema.js';
import type { CallerFrom } from './caller.js';
import { CAPABILITIES_PREFIX, capabilitiesHandler } from './capabilities.js';
import { openApiDocument } from './openapi.js';
import { restHandler, type RestRequest, type RestResponse } from './rest.js';

type Listener = (request: IncomingMessage, response: ServerResponse) => void;
type RestDispatch = (request: RestRequest) => Promise<RestResponse | null>;

const OPENAPI = '/v1/payroll/openapi.json';
/** An import's CSV rides in a body: a few thousand employees fit. */
const MAX_BODY = 6 * 1024 * 1024;

async function bodyOf(request: IncomingMessage): Promise<string | null> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of request) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) return null;
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks).toString('utf8');
}

/**
 * The one listener on Payroll's port: `/healthz`, the OpenAPI document, the
 * assistant's capabilities, REST v1, then GraphQL.
 */
export function payrollListener(
  graphql: Listener,
  rest?: RestDispatch,
  capabilities?: RestDispatch,
): Listener {
  const document = JSON.stringify(openApiDocument());
  return (request, response) => {
    if (request.method === 'GET' && request.url === '/healthz') {
      response.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
      return;
    }
    if (request.method === 'GET' && request.url === OPENAPI) {
      response.writeHead(200, { 'content-type': 'application/json' }).end(document);
      return;
    }
    // The assistant's capabilities: its own token, never the router's (`capabilities.ts`).
    const url = request.url ?? '';
    const dispatch = url.startsWith(CAPABILITIES_PREFIX)
      ? capabilities
      : url.startsWith('/v1/')
        ? rest
        : undefined;
    if (dispatch === undefined) {
      graphql(request, response);
      return;
    }
    void (async () => {
      const body = await bodyOf(request);
      if (body === null) {
        response
          .writeHead(413, { 'content-type': 'application/json' })
          .end('{"error":{"code":"TOO_LARGE","message":"Too large"}}');
        return;
      }
      const answer = await dispatch({
        method: request.method ?? 'GET',
        url: request.url ?? '/',
        headers: request.headers,
        body,
      });
      if (answer === null) {
        graphql(request, response);
        return;
      }
      response
        .writeHead(answer.status, { 'content-type': 'application/json', ...answer.headers })
        .end(JSON.stringify(answer.body));
    })().catch(() => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json' });
      response.end('{"error":{"code":"INTERNAL","message":"Something went wrong"}}');
    });
  };
}

export interface PayrollServerOptions extends Pick<Deps, 'uow' | 'keepsBank' | 'kept'> {
  readonly callerFrom: CallerFrom;
  /** The assistant's, over `ASSISTANT_PAYROLL_TOKEN`; without it its capabilities refuse everybody. */
  readonly assistantCallerFrom?: CallerFrom;
  readonly clock?: Deps['clock'];
  readonly newId?: Deps['newId'];
}

/** Payroll's transports over a unit of work. */
export function payrollServer(
  options: PayrollServerOptions,
  newId: () => string,
): { readonly listener: Listener; readonly rest: RestDispatch; readonly deps: Deps } {
  const deps: Deps = {
    uow: options.uow,
    clock: options.clock ?? systemClock,
    newId: options.newId ?? newId,
    keepsBank: options.keepsBank,
    ...(options.kept === undefined ? {} : { kept: options.kept }),
  };
  const rest = restHandler({ deps, callerFrom: options.callerFrom });
  const capabilities = capabilitiesHandler({
    deps,
    callerFrom:
      options.assistantCallerFrom ??
      (() => Promise.resolve(err(failure('UNAUTHENTICATED', 'The assistant is not set up here')))),
  });
  configureGraphQL({ rest });
  const graphql = createYoga(yogaOptions);
  return {
    rest,
    deps,
    listener: payrollListener(
      (request, response) => {
        void graphql(request, response);
      },
      rest,
      capabilities,
    ),
  };
}
