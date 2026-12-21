import { createHash } from 'node:crypto';
import * as z from 'zod';
import { err, failure, ok, type DomainFailure, type Result } from '@kithena/domain-kit';
import {
  CalendarDate,
  CompensationActivityRecorded,
  routeActivity,
  type ModuleActivity,
} from '@kithena/contracts';

import { contextOf, event, type Ctx } from '../application/context.js';
import {
  actOnProposal,
  BULK,
  bulk,
  cycleScreen,
  cyclesScreen,
  moveCycleTo,
  REQUEST_VIEWS,
  requestsScreen,
  saveCycle,
  saveProposal,
  SHEET_VIEWS,
  inboxScreen,
  tasksScreen,
} from '../application/cycles.js';
import {
  exportBands,
  exportCycle,
  exportPeople,
  importFile,
  IMPORTS,
  importTemplate,
} from '../application/files.js';
import { overviewScreen } from '../application/overview.js';
import {
  giveAward,
  meScreen,
  peopleNamed,
  peopleScreen,
  personScreen,
  removeRecurring,
  revokeAward,
  savePerson,
  saveRating,
  saveRecurring,
  setExcluded,
  setGrade,
  setPay,
} from '../application/people.js';
import type { Caller, Deps, UnitOfWork } from '../application/ports.js';
import {
  bandsScreen,
  componentsScreen,
  removeBand,
  saveBand,
  saveComponent,
  saveSettings,
  settingsScreen,
} from '../application/settings.js';
import { worldOf } from '../application/world.js';
import { ZONES, BASES, COMPONENT_CATEGORIES, REASONS, TIERS } from '../domain/pay.js';
import { FIELDS, GROUPS, SORTS, VIEWS, type Cond } from '../domain/table.js';
import type { CallerFrom } from './caller.js';

/**
 * REST v1 for Compensation (CMP-032): `/v1/compensation/...`. Onboarding's design: one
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

const V1 = '/v1/compensation';
const Id = z.uuid();
const text = (max: number) => z.string().trim().max(max);
const optional = (max: number) =>
  text(max)
    .nullable()
    .transform((v) => (v === '' ? null : v));
/** Hours, a percentage or a score: a decimal, never a float. */
const Decimal = z.string().regex(/^\d{1,4}(\.\d{1,2})?$/u);
const Minor = z.int().min(0).max(1_000_000_000_000);
const Currency = z.string().regex(/^[A-Z]{3}$/u);
const Csv = z.enum(['comma', 'semicolon']);
const quiet = true as const;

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
  return err(failure('BAD_REQUEST', 'The conditions are not ones Compensation reads', ['conds']));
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

const Export = { format: z.enum(['csv', 'xlsx']), csv: Csv.nullable().default(null) };

const PersonBody = z.object({
  name: text(200).min(1),
  email: z.email().max(320).nullable(),
  department: optional(200),
  location: optional(200),
  entity: optional(200),
  managerId: Id.nullable(),
  start: CalendarDate.nullable(),
  end: CalendarDate.nullable(),
  grade: optional(80),
});

const Range = z.object({ min: Decimal, max: Decimal });
const MatrixRow = z.object({
  ...Object.fromEntries(ZONES.map((zone) => [zone, Range])),
  none: Range,
} as Record<(typeof ZONES)[number] | 'none', typeof Range>);
const Matrix = z.object({
  ...Object.fromEntries(TIERS.map((tier) => [tier, MatrixRow])),
  unrated: MatrixRow,
} as Record<(typeof TIERS)[number] | 'unrated', typeof MatrixRow>);

const Budget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('none') }),
  z.object({ kind: z.literal('percent'), percent: Decimal, hard: z.boolean() }),
  z.object({
    kind: z.literal('amounts'),
    amounts: z.array(z.object({ currency: Currency, amountMinor: Minor })).max(20),
    hard: z.boolean(),
  }),
]);

const CycleBody = z.object({
  name: text(120).min(1),
  effectiveFrom: CalendarDate,
  cutoff: CalendarDate,
  dueOn: CalendarDate.nullable(),
  departments: z.array(text(200)).max(500),
  locations: z.array(text(200)).max(500),
  added: z.array(Id).max(5000),
  removed: z.array(Id).max(5000),
  budget: Budget,
  matrix: Matrix.optional(),
});

const ProposalBody = z.object({
  personId: Id,
  amountMinor: Minor,
  grade: optional(80),
  awardMinor: Minor.nullable(),
  awardTypeKey: optional(80),
  reason: z.enum(REASONS).default('merit'),
  note: optional(2000),
  effectiveFrom: CalendarDate.nullable().default(null),
  submit: z.boolean().default(false),
});

export const ROUTES: readonly Route[] = [
  /* -------------------------------------------------------------- shell -- */
  route({
    name: 'compensationViewer',
    method: 'GET',
    path: `${V1}/viewer`,
    summary: 'Who the viewer is to Compensation, for the shell',
    // Nobody is refused: somebody with no part in compensation is told so,
    // and the shell then shows them none of it.
    run: async (ctx) => {
      const w = await worldOf(ctx);
      const manager = ctx.actor.personId !== null && w.manages(ctx.actor.personId);
      // Named for the module: the shell holds every module's roles in one record.
      return ok({
        compensation: ctx.actor.office,
        compensationAdmin: ctx.actor.admin,
        compensationManager: manager,
        /** The list of people's pay: the office, and managers where the company says so. */
        compensationPeople: ctx.actor.office || (manager && ctx.settings.managersSeeTeam),
        compensationOwn: ctx.me !== null && ctx.settings.employeesSeeOwn,
      });
    },
  }),
  route({
    name: 'compensationTasks',
    method: 'GET',
    path: `${V1}/tasks`,
    summary: 'What waits for the viewer, for their Inbox',
    run: (ctx) => tasksScreen(ctx),
  }),
  route({
    name: 'compensationInbox',
    method: 'GET',
    path: `${V1}/inbox`,
    summary: 'The Inbox: Compensation’s items for me',
    run: (ctx) => inboxScreen(ctx),
  }),
  route({
    name: 'compensationOverview',
    method: 'GET',
    path: `${V1}/overview`,
    summary: 'C1: where compensation stands',
    run: (ctx) => overviewScreen(ctx),
  }),
  /* ------------------------------------------------------------- people -- */
  route({
    name: 'compensationPeople',
    method: 'GET',
    path: `${V1}/people`,
    summary: 'C2: everybody’s pay',
    params: z.object({ view: z.enum(VIEWS).default('all'), ...table, after }),
    run: async (ctx, { params }) => {
      const query = laidOut(params);
      return query.ok ? peopleScreen(ctx, query.value, Number(params.after)) : query;
    },
  }),
  route({
    name: 'compensationPeopleNamed',
    method: 'GET',
    path: `${V1}/people-named`,
    summary: 'People by name, for a picker',
    params: z.object({ q: z.string().max(200).default('') }),
    run: (ctx, { params }) => peopleNamed(ctx, params.q),
  }),
  route({
    name: 'exportCompensationPeople',
    method: 'POST',
    path: `${V1}/people/export`,
    summary: 'C2: exported everybody’s pay',
    body: z.object({
      ...Export,
      layout: z.enum(['people', 'history']).default('people'),
      view: z.enum(VIEWS).default('all'),
      ...table,
    }),
    quiet,
    run: async (ctx, { body }) => {
      const query = laidOut(body);
      return query.ok
        ? exportPeople(ctx, {
            ...query.value,
            format: body.format,
            csv: body.csv,
            layout: body.layout,
          })
        : query;
    },
  }),
  route({
    name: 'addCompensationPerson',
    method: 'POST',
    path: `${V1}/people`,
    summary: 'C2: added a person',
    body: PersonBody,
    quiet,
    run: (ctx, { body }) => savePerson(ctx, null, body),
  }),
  route({
    name: 'compensationPerson',
    method: 'GET',
    path: `${V1}/people/{personId}`,
    summary: 'C3: one person’s pay and its history',
    params: z.object({ personId: Id }),
    run: (ctx, { params }) => personScreen(ctx, params.personId),
  }),
  route({
    name: 'saveCompensationPerson',
    method: 'PUT',
    path: `${V1}/people/{personId}`,
    summary: 'C3: changed a person',
    params: z.object({ personId: Id }),
    body: PersonBody,
    quiet,
    run: (ctx, { params, body }) => savePerson(ctx, params.personId, body),
  }),
  route({
    name: 'setCompensationGrade',
    method: 'PUT',
    path: `${V1}/people/{personId}/grade`,
    summary: 'C3: set a grade',
    params: z.object({ personId: Id }),
    body: z.object({ grade: optional(80) }),
    quiet,
    run: (ctx, { params, body }) => setGrade(ctx, params.personId, body.grade),
  }),
  route({
    name: 'setCompensationExcluded',
    method: 'PUT',
    path: `${V1}/people/{personId}/excluded`,
    summary: 'C3: left a person out, or put them back',
    params: z.object({ personId: Id }),
    body: z.object({ excluded: z.boolean() }),
    quiet,
    run: (ctx, { params, body }) => setExcluded(ctx, params.personId, body.excluded),
  }),
  route({
    name: 'setCompensationPay',
    method: 'POST',
    path: `${V1}/people/{personId}/pay`,
    summary: 'C3: changed or corrected base pay',
    params: z.object({ personId: Id }),
    body: z.object({
      amountMinor: Minor,
      currency: Currency,
      basis: z.enum(BASES),
      weeklyHours: Decimal.nullable(),
      effectiveFrom: CalendarDate,
      reason: z.enum(REASONS),
      note: optional(2000),
      supersedes: Id.nullable().default(null),
    }),
    quiet,
    run: (ctx, { params, body }) => setPay(ctx, params.personId, body),
  }),
  route({
    name: 'saveCompensationRecurring',
    method: 'POST',
    path: `${V1}/people/{personId}/recurring`,
    summary: 'C3: added or changed a recurring component',
    params: z.object({ personId: Id }),
    body: z.object({
      id: Id.nullable().default(null),
      typeKey: text(80).min(1),
      amountMinor: Minor.nullable(),
      percent: Decimal.nullable(),
      per: z.enum(['year', 'month']),
      from: CalendarDate,
      to: CalendarDate.nullable(),
      note: optional(2000),
    }),
    quiet,
    run: (ctx, { params, body }) => saveRecurring(ctx, params.personId, body),
  }),
  route({
    name: 'removeCompensationRecurring',
    method: 'DELETE',
    path: `${V1}/people/{personId}/recurring/{id}`,
    summary: 'C3: removed a recurring component',
    params: z.object({ personId: Id, id: Id }),
    quiet,
    run: (ctx, { params }) => removeRecurring(ctx, params.personId, params.id),
  }),
  route({
    name: 'giveCompensationAward',
    method: 'POST',
    path: `${V1}/people/{personId}/awards`,
    summary: 'C3: gave a one-time award',
    params: z.object({ personId: Id }),
    body: z.object({
      typeKey: text(80).min(1),
      amountMinor: Minor,
      currency: Currency,
      on: CalendarDate,
      note: optional(2000),
    }),
    quiet,
    run: (ctx, { params, body }) => giveAward(ctx, params.personId, body),
  }),
  route({
    name: 'revokeCompensationAward',
    method: 'DELETE',
    path: `${V1}/people/{personId}/awards/{id}`,
    summary: 'C3: took back a one-time award',
    params: z.object({ personId: Id, id: Id }),
    quiet,
    run: (ctx, { params }) => revokeAward(ctx, params.personId, params.id),
  }),
  route({
    name: 'saveCompensationRating',
    method: 'POST',
    path: `${V1}/people/{personId}/ratings`,
    summary: 'C3: entered a performance score',
    params: z.object({ personId: Id }),
    body: z.object({
      score: Decimal,
      scaleMin: z.int().min(0).max(100),
      scaleMax: z.int().min(1).max(1000),
      periodTo: CalendarDate,
    }),
    quiet,
    run: (ctx, { params, body }) => saveRating(ctx, params.personId, body),
  }),
  route({
    name: 'myCompensation',
    method: 'GET',
    path: `${V1}/me`,
    summary: 'C8: my pay',
    run: (ctx) => meScreen(ctx),
  }),
  /* ------------------------------------------------------------- cycles -- */
  route({
    name: 'compensationCycles',
    method: 'GET',
    path: `${V1}/cycles`,
    summary: 'C4: every review cycle',
    run: (ctx) => cyclesScreen(ctx),
  }),
  route({
    name: 'addCompensationCycle',
    method: 'POST',
    path: `${V1}/cycles`,
    summary: 'C4: created a cycle',
    body: CycleBody,
    quiet,
    run: (ctx, { body }) => saveCycle(ctx, null, body),
  }),
  route({
    name: 'compensationCycle',
    method: 'GET',
    path: `${V1}/cycles/{id}`,
    summary: 'C5: a cycle’s worksheet',
    params: z.object({ id: Id, view: z.enum(SHEET_VIEWS).default('all'), ...table, after }),
    run: async (ctx, { params }) => {
      const query = laidOut(params);
      return query.ok ? cycleScreen(ctx, params.id, query.value, Number(params.after)) : query;
    },
  }),
  route({
    name: 'saveCompensationCycle',
    method: 'PUT',
    path: `${V1}/cycles/{id}`,
    summary: 'C5: changed a cycle',
    params: z.object({ id: Id }),
    body: CycleBody,
    quiet,
    run: (ctx, { params, body }) => saveCycle(ctx, params.id, body),
  }),
  route({
    name: 'moveCompensationCycle',
    method: 'POST',
    path: `${V1}/cycles/{id}/move`,
    summary: 'C5: opened, closed, approved, applied or cancelled a cycle',
    params: z.object({ id: Id }),
    body: z.object({
      act: z.enum(['open', 'close', 'reopen', 'approve', 'apply', 'cancel']),
      reason: optional(2000).default(null),
    }),
    quiet,
    run: (ctx, { params, body }) => moveCycleTo(ctx, params.id, body.act, body.reason),
  }),
  route({
    name: 'proposeCompensation',
    method: 'POST',
    path: `${V1}/cycles/{id}/proposals`,
    summary: 'C5: proposed somebody’s pay',
    params: z.object({ id: Id }),
    body: ProposalBody,
    quiet,
    run: (ctx, { params, body }) => saveProposal(ctx, params.id, body, body.submit),
  }),
  route({
    name: 'bulkCompensationProposals',
    method: 'POST',
    path: `${V1}/cycles/{id}/bulk`,
    summary: 'C5: filled, submitted or approved a cycle’s proposals in one go',
    params: z.object({ id: Id }),
    body: z.object({ what: z.enum(BULK) }),
    quiet,
    run: (ctx, { params, body }) => bulk(ctx, params.id, body.what),
  }),
  route({
    name: 'exportCompensationCycle',
    method: 'POST',
    path: `${V1}/cycles/{id}/export`,
    summary: 'C5: exported a cycle’s worksheet',
    params: z.object({ id: Id }),
    body: z.object({ ...Export, view: z.enum(SHEET_VIEWS).default('all'), ...table }),
    quiet,
    run: async (ctx, { params, body }) => {
      const query = laidOut(body);
      return query.ok
        ? exportCycle(ctx, params.id, { ...query.value, format: body.format, csv: body.csv })
        : query;
    },
  }),
  route({
    name: 'actOnCompensationProposal',
    method: 'POST',
    path: `${V1}/proposals/{id}/act`,
    summary: 'C5: submitted, approved, sent back or withdrew a proposal',
    params: z.object({ id: Id }),
    body: z.object({
      act: z.enum(['submit', 'approve', 'return', 'withdraw']),
      note: optional(2000).default(null),
    }),
    quiet,
    run: (ctx, { params, body }) => actOnProposal(ctx, params.id, body.act, body.note),
  }),
  /* ----------------------------------------------------------- requests -- */
  route({
    name: 'compensationRequests',
    method: 'GET',
    path: `${V1}/requests`,
    summary: 'C6: pay changes asked for outside a cycle',
    params: z.object({ view: z.enum(REQUEST_VIEWS).default('open') }),
    run: (ctx, { params }) => requestsScreen(ctx, params.view),
  }),
  route({
    name: 'requestCompensationChange',
    method: 'POST',
    path: `${V1}/requests`,
    summary: 'C6: asked for a pay change',
    body: ProposalBody,
    quiet,
    run: (ctx, { body }) => saveProposal(ctx, null, body, body.submit),
  }),
  /* -------------------------------------------------------------- bands -- */
  route({
    name: 'compensationBands',
    method: 'GET',
    path: `${V1}/bands`,
    summary: 'C7: the pay bands',
    run: (ctx) => bandsScreen(ctx),
  }),
  route({
    name: 'saveCompensationBand',
    method: 'POST',
    path: `${V1}/bands`,
    summary: 'C7: set or corrected a pay band',
    body: z.object({
      supersedes: Id.nullable().default(null),
      grade: text(80).min(1),
      currency: Currency,
      location: optional(200),
      minMinor: Minor,
      midMinor: Minor,
      maxMinor: Minor,
      effectiveFrom: CalendarDate,
    }),
    quiet,
    run: (ctx, { body }) => saveBand(ctx, body),
  }),
  route({
    name: 'removeCompensationBand',
    method: 'DELETE',
    path: `${V1}/bands/{id}`,
    summary: 'C7: removed a pay band',
    params: z.object({ id: Id }),
    quiet,
    run: (ctx, { params }) => removeBand(ctx, params.id),
  }),
  route({
    name: 'exportCompensationBands',
    method: 'POST',
    path: `${V1}/bands/export`,
    summary: 'C7: exported the pay bands',
    body: z.object(Export),
    quiet,
    run: (ctx, { body }) => exportBands(ctx, body),
  }),
  /* ------------------------------------------------------------ imports -- */
  route({
    name: 'importCompensation',
    method: 'POST',
    path: `${V1}/imports/{kind}`,
    summary: 'Imported pay, bands or scores from a CSV',
    params: z.object({ kind: z.enum(IMPORTS) }),
    body: z.object({ csv: z.string().max(5_000_000), preview: z.boolean().default(false) }),
    quiet,
    run: (ctx, { params, body }) => importFile(ctx, params.kind, body),
  }),
  route({
    name: 'compensationImportTemplate',
    method: 'GET',
    path: `${V1}/imports/{kind}/template`,
    summary: 'An empty file with an import’s columns',
    params: z.object({ kind: z.enum(IMPORTS) }),
    run: (ctx, { params }) =>
      Promise.resolve(
        ctx.actor.office
          ? ok(importTemplate(params.kind))
          : err(failure('FORBIDDEN', 'Only the people who run compensation import files')),
      ),
  }),
  /* ----------------------------------------------------------- settings -- */
  route({
    name: 'compensationSettings',
    method: 'GET',
    path: `${V1}/settings`,
    summary: 'CS1: how compensation is run',
    run: (ctx) => settingsScreen(ctx),
  }),
  route({
    name: 'saveCompensationSettings',
    method: 'PUT',
    path: `${V1}/settings`,
    summary: 'CS1: changed how compensation is run',
    body: z.object({
      currency: Currency,
      weeklyHours: Decimal,
      partners: z.array(Id).max(50),
      managersSeeTeam: z.boolean(),
      employeesSeeOwn: z.boolean(),
      cuts: z.tuple([z.number().min(1).max(99), z.number().min(1).max(99)]),
      csv: Csv,
    }),
    quiet,
    run: (ctx, { body }) => saveSettings(ctx, body),
  }),
  route({
    name: 'compensationComponents',
    method: 'GET',
    path: `${V1}/settings/components`,
    summary: 'CS2: what pay is made of',
    run: (ctx) => componentsScreen(ctx),
  }),
  route({
    name: 'saveCompensationComponent',
    method: 'POST',
    path: `${V1}/settings/components`,
    summary: 'CS2: added or changed a pay component',
    body: z.object({
      key: text(80).nullable().default(null),
      name: text(120).min(1),
      frequency: z.enum(['recurring', 'one_time']),
      category: z.enum(COMPONENT_CATEGORIES),
      unit: z.enum(['amount', 'percent']),
      active: z.boolean(),
    }),
    quiet,
    run: (ctx, { body }) => saveComponent(ctx, body),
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
  OVER_BUDGET: 409,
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
          event(
            ctx,
            CompensationActivityRecorded.name,
            { type: 'activity', id: deps.newId() },
            act,
          ),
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
    const url = new URL(request.url, 'http://compensation.internal');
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
