import { createHash } from 'node:crypto';
import * as z from 'zod';
import { err, failure, ok, type DomainFailure, type Result } from '@kithena/domain-kit';
import {
  CalendarDate,
  PayrollActivityRecorded,
  PayrollMonth,
  routeActivity,
  type ModuleActivity,
} from '@kithena/contracts';

import { contextOf, event, type Ctx } from '../application/context.js';
import {
  EMPLOYEE_VIEWS,
  employeeScreen,
  employeesScreen,
  removeRecurring,
  saveEmployee,
  saveRecurring,
  setBank,
  setCompensation,
  setExcluded,
  setNumber,
  voidCompensation,
} from '../application/employees.js';
import { exportEmployees, exportRun, importTemplate, LAYOUTS } from '../application/export.js';
import { importEmployees } from '../application/imports.js';
import type { Caller, Deps, UnitOfWork } from '../application/ports.js';
import {
  addAdjustments,
  movePeriod,
  overviewScreen,
  removeAdjustment,
  runEmployeeScreen,
  runScreen,
  runsScreen,
  setPayDate,
  setTime,
} from '../application/runs.js';
import { itemsScreen, saveItem, saveSettings, settingsScreen } from '../application/settings.js';
import { ITEM_CATEGORIES } from '../domain/items.js';
import { FIELDS, GROUPS, SORTS, VIEWS, type Cond } from '../domain/table.js';
import type { CallerFrom } from './caller.js';

/**
 * REST v1 for Payroll (PAY-030): `/v1/payroll/...`. Onboarding's design: one
 * route table serves REST, the OpenAPI document and the subgraph; every write
 * carries `Idempotency-Key`; no route decides who may do anything.
 */

export interface RestRequest {
  readonly method: string;
  readonly url: string;
  readonly headers: Record<string, string | string[] | undefined>;
  readonly body: string;
}

export interface RestResponse {
  readonly status: number;
  readonly body: unknown;
  readonly headers?: Record<string, string>;
}

export interface RestDeps {
  readonly deps: Deps;
  readonly callerFrom: CallerFrom;
}

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

export interface Route {
  readonly name: string;
  readonly method: Method;
  readonly path: string;
  readonly summary: string;
  readonly params: z.ZodObject;
  readonly body: z.ZodType | null;
  readonly answer: z.ZodType;
  readonly status: number;
  readonly graphql: boolean;
  /** The use case writes its own line of the activity log, with who and why. */
  readonly quiet: boolean;
  readonly run: (
    ctx: Ctx,
    input: { readonly params: unknown; readonly body: unknown },
  ) => Promise<Result<unknown>>;
}

const NoParams = z.object({});
const Json = z.unknown();

function route<P extends z.ZodObject, B extends z.ZodType | null>(def: {
  readonly name: string;
  readonly method: Method;
  readonly path: string;
  readonly summary: string;
  readonly params?: P;
  readonly body?: B;
  readonly quiet?: true;
  readonly run: (
    ctx: Ctx,
    input: {
      readonly params: z.output<P>;
      readonly body: B extends z.ZodType ? z.output<B> : undefined;
    },
  ) => Promise<Result<unknown>>;
}): Route {
  return {
    name: def.name,
    method: def.method,
    path: def.path,
    summary: def.summary,
    params: def.params ?? NoParams,
    body: def.body ?? null,
    answer: Json,
    status: 200,
    graphql: true,
    quiet: def.quiet === true,
    run: def.run as Route['run'],
  };
}

const V1 = '/v1/payroll';
const Id = z.uuid();
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) =>
  text(max)
    .nullable()
    .transform((v) => (v === '' ? null : v));
/** A count of days or hours: a decimal, never a float. */
const Amount = z.string().regex(/^\d{1,4}(\.\d{1,2})?$/u);
const Minor = z.int().min(-1_000_000_000_000).max(1_000_000_000_000);
const Currency = z.string().regex(/^[A-Z]{3}$/u);
const Csv = z.enum(['comma', 'semicolon']);

const Conds = z
  .array(
    z.object({
      field: z.enum(FIELDS),
      op: z.enum(['any', 'none']),
      values: z.array(z.string().max(200)).max(500),
    }),
  )
  .max(20);

/** How a list is narrowed and laid out: the query string of a list, and the body of its export. */
const table = {
  q: z.string().max(200).default(''),
  /** The conditions, as JSON: `[{"field":"department","op":"any","values":["Sales"]}]`. */
  conds: z.string().max(20_000).default('[]'),
  match: z.enum(['all', 'any']).default('all'),
  group: z.enum(GROUPS).optional(),
  sort: z.enum(SORTS).default('name'),
  dir: z.enum(['asc', 'desc']).default('asc'),
};
/** Where a list's rows start: the `next` the read before answered with. Absent, the start. */
const after = z
  .string()
  .regex(/^\d{1,7}$/u)
  .default('0');

function condsOf(raw: string): Result<readonly Cond[]> {
  try {
    const parsed = Conds.safeParse(JSON.parse(raw));
    if (parsed.success) return ok(parsed.data);
  } catch {
    // Not JSON: refused below.
  }
  return err(failure('BAD_REQUEST', 'The conditions are not ones Payroll reads', ['conds']));
}

const laidOut = <V>(p: {
  view: V;
  q: string;
  conds: string;
  match: 'all' | 'any';
  group?: (typeof GROUPS)[number] | undefined;
  sort: (typeof SORTS)[number];
  dir: 'asc' | 'desc';
}) => {
  const conds = condsOf(p.conds);
  return conds.ok
    ? ok({
        view: p.view,
        q: p.q,
        conds: conds.value,
        match: p.match,
        group: p.group ?? null,
        sort: p.sort,
        dir: p.dir,
      })
    : conds;
};

const EmployeeBody = z.object({
  name: text(200).min(1),
  email: z.email().max(320).nullable(),
  number: optional(40),
  department: optional(200),
  location: optional(200),
  entity: optional(200),
  costCentre: optional(80),
  managerId: Id.nullable(),
  start: CalendarDate.nullable(),
  end: CalendarDate.nullable(),
});

export const ROUTES: readonly Route[] = [
  /* -------------------------------------------------------------- shell -- */
  route({
    name: 'payrollViewer',
    method: 'GET',
    path: `${V1}/viewer`,
    summary: 'Who the viewer is to Payroll, for the shell',
    // Nobody is refused: somebody with no part in payroll is told so, and the
    // shell then shows them none of it.
    run: (ctx) =>
      Promise.resolve(
        ok({
          payroll: ctx.actor.admin || ctx.actor.preparer || ctx.actor.approver,
          payrollAdmin: ctx.actor.admin,
        }),
      ),
  }),
  /* --------------------------------------------------------------- runs -- */
  route({
    name: 'payrollOverview',
    method: 'GET',
    path: `${V1}/overview`,
    summary: 'P1: where payroll stands',
    run: (ctx) => overviewScreen(ctx),
  }),
  route({
    name: 'payrollRuns',
    method: 'GET',
    path: `${V1}/runs`,
    summary: 'P2: every month',
    run: (ctx) => runsScreen(ctx),
  }),
  route({
    name: 'payrollRun',
    method: 'GET',
    path: `${V1}/runs/{month}`,
    summary: 'P3: a month, one row an employee',
    params: z.object({
      month: PayrollMonth,
      view: z.enum(VIEWS).default('all'),
      ...table,
      after,
    }),
    run: async (ctx, { params }) => {
      const query = laidOut(params);
      return query.ok ? runScreen(ctx, params.month, query.value, Number(params.after)) : query;
    },
  }),
  route({
    name: 'payrollRunEmployee',
    method: 'GET',
    path: `${V1}/runs/{month}/employees/{personId}`,
    summary: 'P4: one employee’s month',
    params: z.object({ month: PayrollMonth, personId: Id }),
    run: (ctx, { params }) => runEmployeeScreen(ctx, params.month, params.personId),
  }),
  route({
    name: 'movePayrollRun',
    method: 'POST',
    path: `${V1}/runs/{month}/move`,
    summary: 'P3: send, approve, send back, mark paid or reopen a pay run',
    params: z.object({ month: PayrollMonth }),
    body: z.object({
      act: z.enum(['submit', 'approve', 'send_back', 'mark_paid', 'reopen']),
      reason: text(500).optional(),
      paidOn: CalendarDate.optional(),
    }),
    quiet: true,
    run: (ctx, { params, body }) => movePeriod(ctx, params.month, body),
  }),
  route({
    name: 'setPayrollPayDate',
    method: 'PUT',
    path: `${V1}/runs/{month}/pay-date`,
    summary: 'P3: changed a pay run’s pay date',
    params: z.object({ month: PayrollMonth }),
    body: z.object({ payDate: CalendarDate }),
    run: (ctx, { params, body }) => setPayDate(ctx, params.month, body.payDate),
  }),
  route({
    name: 'addPayrollAdjustments',
    method: 'POST',
    path: `${V1}/runs/{month}/adjustments`,
    summary: 'P3: an adjustment for one employee or a selection',
    params: z.object({ month: PayrollMonth }),
    body: z.object({
      personIds: z.array(Id).min(1).max(5000),
      itemKey: z.string().max(40),
      amountMinor: Minor,
      quantity: Amount.nullable().default(null),
      rateMinor: Minor.nullable().default(null),
      note: optional(500).default(null),
    }),
    quiet: true,
    run: (ctx, { params, body }) => addAdjustments(ctx, params.month, body),
  }),
  route({
    name: 'removePayrollAdjustment',
    method: 'DELETE',
    path: `${V1}/runs/{month}/adjustments/{id}`,
    summary: 'P4: removed an adjustment',
    params: z.object({ month: PayrollMonth, id: Id }),
    quiet: true,
    run: (ctx, { params }) => removeAdjustment(ctx, params.month, params.id),
  }),
  route({
    name: 'setPayrollTime',
    method: 'PUT',
    path: `${V1}/runs/{month}/employees/{personId}/time`,
    summary: 'P4: entered unpaid days, overtime or hours for a pay run',
    params: z.object({ month: PayrollMonth, personId: Id }),
    body: z.object({
      /** Null goes back to what Time Off sent. */
      entry: z
        .object({ unpaidDays: Amount, overtimeHours: Amount, workedHours: Amount.nullable() })
        .nullable(),
    }),
    run: (ctx, { params, body }) => setTime(ctx, params.month, params.personId, body.entry),
  }),
  route({
    name: 'exportPayrollRun',
    method: 'POST',
    path: `${V1}/runs/{month}/export`,
    summary: 'P7: a pay run as a workbook or a CSV',
    params: z.object({ month: PayrollMonth }),
    body: z.object({
      format: z.enum(['xlsx', 'csv']),
      layout: z.enum(LAYOUTS).default('summary'),
      csv: Csv.nullable().default(null),
      everybody: z.boolean().default(true),
      view: z.enum(VIEWS).default('all'),
      ...table,
    }),
    quiet: true,
    run: async (ctx, { params, body }) => {
      const query = laidOut(body);
      return query.ok
        ? exportRun(ctx, params.month, {
            ...query.value,
            format: body.format,
            layout: body.layout,
            csv: body.csv,
            everybody: body.everybody,
          })
        : query;
    },
  }),

  /* ---------------------------------------------------------- employees -- */
  route({
    name: 'payrollEmployees',
    method: 'GET',
    path: `${V1}/employees`,
    summary: 'P5: everybody payroll knows',
    params: z.object({ view: z.enum(EMPLOYEE_VIEWS).default('active'), ...table, after }),
    run: async (ctx, { params }) => {
      const query = laidOut(params);
      return query.ok ? employeesScreen(ctx, query.value, Number(params.after)) : query;
    },
  }),
  route({
    name: 'payrollImportTemplate',
    method: 'GET',
    path: `${V1}/employees/import-template`,
    summary: 'P5: an empty file with the import’s columns',
    run: () => Promise.resolve(ok(importTemplate())),
  }),
  route({
    name: 'importPayrollEmployees',
    method: 'POST',
    path: `${V1}/employees/import`,
    summary: 'P5: employees from a CSV',
    body: z.object({ csv: z.string().max(4_000_000), preview: z.boolean().default(false) }),
    quiet: true,
    run: (ctx, { body }) => importEmployees(ctx, body),
  }),
  route({
    name: 'exportPayrollEmployees',
    method: 'POST',
    path: `${V1}/employees/export`,
    summary: 'P5: the employees as a workbook or a CSV',
    body: z.object({ format: z.enum(['xlsx', 'csv']), csv: Csv.nullable().default(null) }),
    quiet: true,
    run: (ctx, { body }) => exportEmployees(ctx, body),
  }),
  route({
    name: 'addPayrollEmployee',
    method: 'POST',
    path: `${V1}/employees`,
    summary: 'P5: added an employee',
    body: EmployeeBody,
    quiet: true,
    run: (ctx, { body }) => saveEmployee(ctx, null, body),
  }),
  route({
    name: 'payrollEmployee',
    method: 'GET',
    path: `${V1}/employees/{personId}`,
    summary: 'P6: one employee',
    params: z.object({ personId: Id }),
    run: (ctx, { params }) => employeeScreen(ctx, params.personId),
  }),
  route({
    name: 'savePayrollEmployee',
    method: 'PUT',
    path: `${V1}/employees/{personId}`,
    summary: 'P6: changed an employee',
    params: z.object({ personId: Id }),
    body: EmployeeBody,
    quiet: true,
    run: (ctx, { params, body }) => saveEmployee(ctx, params.personId, body),
  }),
  route({
    name: 'setPayrollNumber',
    method: 'PUT',
    path: `${V1}/employees/{personId}/number`,
    summary: 'P6: set a personnel number',
    params: z.object({ personId: Id }),
    body: z.object({ number: optional(40) }),
    quiet: true,
    run: (ctx, { params, body }) => setNumber(ctx, params.personId, body.number),
  }),
  route({
    name: 'setPayrollExcluded',
    method: 'PUT',
    path: `${V1}/employees/{personId}/excluded`,
    summary: 'P6: left an employee out of payroll, or put them back',
    params: z.object({ personId: Id }),
    body: z.object({ excluded: z.boolean() }),
    quiet: true,
    run: (ctx, { params, body }) => setExcluded(ctx, params.personId, body.excluded),
  }),
  route({
    name: 'setPayrollCompensation',
    method: 'POST',
    path: `${V1}/employees/{personId}/compensation`,
    summary: 'P6: what an employee is paid, from a day on',
    params: z.object({ personId: Id }),
    body: z.object({
      amountMinor: z.int().positive().max(1_000_000_000_000),
      currency: Currency,
      unit: z.enum(['month', 'year', 'hour']),
      weeklyHours: z
        .string()
        .regex(/^\d{1,3}(\.\d{1,2})?$/u)
        .default('40'),
      effectiveFrom: CalendarDate,
      note: optional(500).default(null),
    }),
    quiet: true,
    run: (ctx, { params, body }) => setCompensation(ctx, params.personId, body),
  }),
  route({
    name: 'voidPayrollCompensation',
    method: 'DELETE',
    path: `${V1}/employees/{personId}/compensation/{id}`,
    summary: 'P6: removed a salary entered by mistake',
    params: z.object({ personId: Id, id: Id }),
    quiet: true,
    run: (ctx, { params }) => voidCompensation(ctx, params.personId, params.id),
  }),
  route({
    name: 'setPayrollBank',
    method: 'PUT',
    path: `${V1}/employees/{personId}/bank`,
    summary: 'P6: a bank account',
    params: z.object({ personId: Id }),
    body: z.object({
      /** Null removes it. */
      account: z
        .object({ iban: text(42).min(4), bic: optional(14), holder: optional(140) })
        .nullable(),
    }),
    quiet: true,
    run: (ctx, { params, body }) => setBank(ctx, params.personId, body.account),
  }),
  route({
    name: 'savePayrollRecurring',
    method: 'POST',
    path: `${V1}/employees/{personId}/recurring`,
    summary: 'P6: a pay item every month',
    params: z.object({ personId: Id }),
    body: z.object({
      id: Id.nullable().default(null),
      itemKey: z.string().max(40),
      amountMinor: Minor,
      from: CalendarDate,
      to: CalendarDate.nullable().default(null),
      note: optional(500).default(null),
    }),
    quiet: true,
    run: (ctx, { params, body }) => saveRecurring(ctx, params.personId, body),
  }),
  route({
    name: 'removePayrollRecurring',
    method: 'DELETE',
    path: `${V1}/employees/{personId}/recurring/{id}`,
    summary: 'P6: removed a recurring pay item',
    params: z.object({ personId: Id, id: Id }),
    quiet: true,
    run: (ctx, { params }) => removeRecurring(ctx, params.personId, params.id),
  }),

  /* ----------------------------------------------------------- settings -- */
  route({
    name: 'payrollSettings',
    method: 'GET',
    path: `${V1}/settings`,
    summary: 'S1: how payroll is run',
    run: (ctx) => settingsScreen(ctx),
  }),
  route({
    name: 'savePayrollSettings',
    method: 'PUT',
    path: `${V1}/settings`,
    summary: 'S1: changed how payroll is run',
    body: z.object({
      currency: Currency,
      proration: z.enum(['calendar_days', 'working_days', 'thirtieths']),
      overtimeMultiplier: z.string().regex(/^\d(\.\d{1,2})?$/u),
      payDay: z.discriminatedUnion('kind', [
        z.object({ kind: z.literal('day'), day: z.int().min(1).max(31) }),
        z.object({ kind: z.literal('last_working_day') }),
      ]),
      thresholdPct: z.int().min(1).max(100),
      secondApprover: z.boolean(),
      preparers: z.array(Id).max(200),
      approvers: z.array(Id).max(200),
      csv: Csv,
    }),
    run: (ctx, { body }) => saveSettings(ctx, body),
  }),
  route({
    name: 'payrollItems',
    method: 'GET',
    path: `${V1}/settings/items`,
    summary: 'S2: the pay items',
    run: (ctx) => itemsScreen(ctx),
  }),
  route({
    name: 'savePayrollItem',
    method: 'PUT',
    path: `${V1}/settings/items`,
    summary: 'S2: added or changed a pay item',
    body: z.object({
      key: z.string().max(40).nullable(),
      name: text(80).min(1),
      kind: z.enum(['earning', 'deduction']),
      category: z.enum(ITEM_CATEGORIES),
      code: optional(20),
      active: z.boolean(),
    }),
    run: (ctx, { body }) => saveItem(ctx, body),
  }),
];

const STATUS: Readonly<Record<string, number>> = {
  BAD_REQUEST: 400,
  UNAUTHENTICATED: 401,
  NOT_ENTITLED: 403,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_KEY_REUSED: 409,
  NOT_OPEN: 409,
  LATER_APPROVED: 409,
  OWNED_BY_PEOPLE: 409,
  IDEMPOTENCY_KEY_REQUIRED: 428,
  UNAVAILABLE: 503,
};

function refused(why: DomainFailure): RestResponse {
  return {
    status: STATUS[why.code] ?? 422,
    body: {
      error: {
        code: why.code,
        message: why.message,
        ...(why.path === undefined ? {} : { path: why.path }),
      },
    },
  };
}

function parse<T>(schema: z.ZodType<T>, value: unknown): Result<T> {
  const parsed = schema.safeParse(value);
  if (parsed.success) return ok(parsed.data);
  const issue = parsed.error.issues[0];
  return err(failure('BAD_REQUEST', issue?.message ?? 'invalid request', issue?.path.map(String)));
}

const escape = (s: string) => s.replaceAll(/[.*+?^$()|[\]\\]/gu, '\\$&');

interface Compiled {
  readonly route: Route;
  readonly pattern: RegExp;
  readonly names: readonly string[];
}

function compile(r: Route): Compiled {
  const names: string[] = [];
  const source = r.path
    .split(/(\{[a-zA-Z]+\})/u)
    .map((part) => {
      const name = /^\{([a-zA-Z]+)\}$/u.exec(part)?.[1];
      if (name === undefined) return escape(part);
      names.push(name);
      return '([^/]+)';
    })
    .join('');
  return { route: r, pattern: new RegExp(`^${source}$`, 'u'), names };
}

/** One transaction per request: the use case, its events, its key and its answer commit together. */
async function inTransaction(
  deps: Deps,
  caller: Caller,
  run: (ctx: Ctx) => Promise<Result<unknown>>,
  key: { readonly key: string; readonly hash: string; readonly status: number } | null,
  /** The write as the activity log words it (`docs/audit.md`), raised once it stands. */
  act: ModuleActivity | null = null,
): Promise<RestResponse | Result<unknown>> {
  const held: { replay: RestResponse | null } = { replay: null };
  const result = await deps.uow
    .run(caller.tenantId, async (tx) => {
      if (key !== null) {
        const prior = await tx.idempotency.get(key.key);
        if (prior !== null) {
          held.replay =
            prior.requestHash === key.hash
              ? { status: prior.status, body: prior.answer }
              : refused(
                  failure('IDEMPOTENCY_KEY_REUSED', 'This key was used for a different request'),
                );
          return ok(null);
        }
      }
      const ctx = await contextOf(deps, tx, caller);
      const answer = await run(ctx);
      // A refusal writes nothing: what a use case did before it refused is undone with it.
      if (!answer.ok) throw new Refused(answer.error);
      if (act !== null)
        await tx.outbox.publish([
          event(ctx, PayrollActivityRecorded.name, { type: 'activity', id: deps.newId() }, act),
        ]);
      if (key !== null)
        await tx.idempotency.put(
          key.key,
          key.hash,
          key.status,
          JSON.parse(JSON.stringify(answer.value ?? null)) as unknown,
        );
      return answer;
    })
    .catch((error: unknown) => {
      if (error instanceof Refused) return err(error.why);
      throw error;
    });
  return held.replay ?? result;
}

class Refused extends Error {
  readonly why: DomainFailure;
  constructor(why: DomainFailure) {
    super(why.message);
    this.why = why;
  }
}

export function restHandler(
  rest: RestDeps,
): (request: RestRequest) => Promise<RestResponse | null> {
  const compiled = ROUTES.map(compile);
  const { deps } = rest;
  return async (request) => {
    const url = new URL(request.url, 'http://payroll.internal');
    if (!url.pathname.startsWith(`${V1}/`)) return null;
    const matching = compiled.filter((c) => c.pattern.test(url.pathname));
    if (matching.length === 0) return refused(failure('NOT_FOUND', 'No such route'));
    const found = matching.find((c) => c.route.method === request.method);
    if (found === undefined)
      return {
        status: 405,
        body: { error: { code: 'METHOD_NOT_ALLOWED', message: request.method } },
      };
    const r = found.route;
    const values = found.pattern.exec(url.pathname) ?? [];
    const raw: Record<string, string> = {};
    found.names.forEach((name, i) => {
      raw[name] = decodeURIComponent(values[i + 1] ?? '');
    });
    if (r.method === 'GET') for (const [k, v] of url.searchParams) raw[k] ??= v;
    const params = parse(r.params, raw);
    if (!params.ok) return refused(params.error);
    let body: unknown;
    if (r.body !== null) {
      let json: unknown;
      try {
        json = request.body === '' ? {} : JSON.parse(request.body);
      } catch {
        return refused(failure('BAD_REQUEST', 'The body is not JSON'));
      }
      const parsed = parse(r.body, json);
      if (!parsed.ok) return refused(parsed.error);
      body = parsed.value;
    }
    const input = { params: params.value, body };

    const asked = await rest.callerFrom(request);
    if (!asked.ok) return refused(asked.error);
    const caller = asked.value;
    let key: { key: string; hash: string; status: number } | null = null;
    if (r.method !== 'GET') {
      const given = request.headers['idempotency-key'];
      if (typeof given !== 'string' || given.length === 0 || given.length > 255)
        return refused(
          failure('IDEMPOTENCY_KEY_REQUIRED', 'Every write carries an Idempotency-Key header'),
        );
      const hash = createHash('sha256')
        .update(
          `${caller.accountId}\n${request.method} ${url.pathname}${url.search}\n${request.body}`,
        )
        .digest('hex');
      key = { key: given, hash, status: r.status };
    }
    const answer = await inTransaction(
      deps,
      caller,
      (ctx) => r.run(ctx, input),
      key,
      key === null || r.quiet ? null : routeActivity(r, params.value),
    );
    if ('status' in answer) return answer;
    return answer.ok ? { status: r.status, body: answer.value } : refused(answer.error);
  };
}

export type { UnitOfWork };
