import { randomUUID } from 'node:crypto';
import {
  OrgUnitCreated,
  PayPeriodApproved,
  PeriodClosed,
  PersonSnapshot,
  TenantAdministratorNamed,
  TenantId,
  type CalendarDate,
} from '@kithena/contracts';
import { ok, type Clock } from '@kithena/domain-kit';
import { expect } from 'vitest';

import type { Deps, Kept, UnitOfWork } from '../application/ports.js';
import { capabilitiesHandler } from '../http/capabilities.js';
import { restHandler } from '../http/rest.js';
import { payrollConsumer } from '../infrastructure/consumers/handle.js';
import { uuidv7 } from '../infrastructure/ids.js';

/**
 * One company's December, from People's and Time Off's events to an approved
 * run and its files, and the raise that January then pays back (PAY-031), with
 * People and Time Off absent: their events arrive as data and nothing of
 * theirs is imported. Shared by the standalone suite (memory) and the
 * integration suite (Postgres), every step through REST as a screen would.
 */

export interface Harness {
  readonly uow: UnitOfWork;
  readonly events: (
    tenantId: string,
  ) => Promise<readonly { eventName: string; payload: unknown }[]>;
  /** False where no key seals a bank account. */
  readonly keepsBank?: boolean;
  /** Answers kept between reads, when the unit of work tells it of writes (`telling`). */
  readonly kept?: Kept;
}

const fixedClock = (today: string): Clock =>
  ({
    date: () => today as CalendarDate,
    instant: () => `${today}T09:00:00.000Z` as never,
  }) as unknown as Clock;

interface Row {
  readonly personId: string;
  readonly totalMinor: number;
  readonly lossMinor: number;
  readonly checks: readonly string[];
  readonly time: unknown;
}

/** What the scenario reads of an answer's JSON, whichever screen it is. */
interface Body {
  readonly error: { readonly code: string };
  readonly bank: { readonly account: string };
  readonly problems: unknown;
  readonly count: { readonly all: number };
  readonly groups: readonly { readonly label: string; readonly rows: readonly Row[] }[];
  readonly period: { readonly checksum: string };
  readonly blocking: number;
  readonly views: unknown;
  readonly months: readonly string[];
  readonly totals: readonly unknown[];
  readonly allTotals: readonly unknown[];
  readonly lines: readonly { readonly itemKey: string; readonly amountMinor: number }[];
  readonly adjustments: readonly unknown[];
  readonly loss: unknown;
  readonly leave: readonly {
    readonly name: string | null;
    readonly paid: string;
    readonly days: string;
  }[];
  readonly next: string | null;
  readonly month: string;
  readonly filename: string;
  readonly base64: string;
  readonly rows: readonly {
    readonly month: string;
    readonly state: string;
    readonly summary: readonly unknown[];
  }[];
  readonly trend: readonly unknown[];
  readonly row: Row;
  readonly counts: Readonly<Record<string, number>>;
  readonly attention: readonly Row[];
  readonly timed: boolean;
}

interface Answer {
  readonly status: number;
  readonly body: Body;
}

export async function decemberToJanuary(h: Harness): Promise<void> {
  const tenantId = TenantId.parse(randomUUID());
  const accounts = { admin: randomUUID(), bob: randomUUID(), nobody: randomUUID() };
  const ada = randomUUID();
  const bob = randomUUID();
  const cy = randomUUID();
  const engineering = randomUUID();
  let today = '2026-12-20';
  const deps: Deps = {
    uow: h.uow,
    get clock() {
      return fixedClock(today);
    },
    newId: randomUUID,
    keepsBank: h.keepsBank ?? true,
    ...(h.kept === undefined ? {} : { kept: h.kept }),
  };
  const rest = restHandler({
    deps,
    callerFrom: (request) =>
      ok({
        tenantId,
        accountId: String(request.headers['x-account']),
        personId: request.headers['x-account'] === accounts.bob ? bob : null,
        correlationId: randomUUID(),
      }),
  });
  const call = async (
    who: keyof typeof accounts,
    method: string,
    path: string,
    body?: unknown,
    key: string = randomUUID(),
  ): Promise<Answer> => {
    const answer = await rest({
      method,
      url: `/v1/payroll${path}`,
      headers: {
        'x-account': accounts[who],
        ...(method === 'GET' ? {} : { 'idempotency-key': key }),
      },
      body: body === undefined ? '' : JSON.stringify(body),
    });
    if (answer === null) throw new Error(`no route for ${path}`);
    return answer as Answer;
  };
  const good = async (...args: Parameters<typeof call>): Promise<Body> => {
    const answer = await call(...args);
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    return answer.body;
  };

  /* ------------------------------------------- what the siblings send -- */
  const consume = payrollConsumer(deps);
  const envelope = (
    eventName: string,
    topicModule: string,
    payload: unknown,
    effectiveFrom = today,
  ) => ({
    eventId: uuidv7(),
    eventName,
    eventVersion: 1,
    tenantId,
    occurredAt: `${today}T08:00:00.000Z`,
    recordedAt: `${today}T08:00:00.000Z`,
    effectiveFrom,
    aggregate: { type: topicModule, id: randomUUID(), version: 0 },
    actor: { kind: 'system', process: topicModule },
    correlationId: randomUUID(),
    causationId: null,
    payload,
  });
  expect(
    await consume(
      envelope(TenantAdministratorNamed.name, 'identity', {
        entitlement: 'module.payroll',
        accountId: accounts.admin,
        namedBy: null,
      }),
    ),
  ).toBe('applied');
  await consume(
    envelope(OrgUnitCreated.name, 'people', {
      orgUnitId: engineering,
      name: 'Engineering',
      parentId: null,
    }),
  );
  const snapshot = (personId: string, given: string, account: string | null, hireDate: string) =>
    consume(
      envelope(PersonSnapshot.name, 'people', {
        personId,
        identityAccountId: account,
        name: { given, family: 'Example', preferred: null },
        workEmail: `${given.toLowerCase()}@example.com`,
        status: 'active',
        hireDate,
        lastWorkingDay: null,
        managerId: null,
        orgUnitId: engineering,
        locationId: null,
        legalEntityId: null,
        title: null,
      }),
    );
  expect(await snapshot(ada, 'Ada', null, '2020-01-01')).toBe('applied');
  expect(await snapshot(ada, 'Ada', null, '2020-01-01')).toBe('unchanged');
  await snapshot(bob, 'Bob', accounts.bob, '2026-12-16');
  await snapshot(cy, 'Cy', null, '2021-03-01');

  /* ------------------------------------ nobody without a part sees it -- */
  expect((await call('nobody', 'GET', '/runs/2026-12')).status).toBe(403);
  expect(await good('nobody', 'GET', '/viewer')).toEqual({ payroll: false, payrollAdmin: false });
  expect(await good('admin', 'GET', '/viewer')).toEqual({ payroll: true, payrollAdmin: true });
  expect((await call('bob', 'GET', '/overview')).status).toBe(403);

  /* --------------------------------------------------- who is paid what -- */
  const pay = (personId: string, amountMinor: number, unit: string, effectiveFrom: string) =>
    good('admin', 'POST', `/employees/${personId}/compensation`, {
      amountMinor,
      currency: 'EUR',
      unit,
      effectiveFrom,
    });
  await pay(ada, 300_000, 'month', '2020-01-01');
  await pay(bob, 2_500, 'hour', '2026-12-16');
  // People owns who Ada is: only her number is Payroll's to set.
  expect(
    (
      await call('admin', 'PUT', `/employees/${ada}`, {
        name: 'Someone Else',
        email: null,
        number: null,
        department: null,
        location: null,
        entity: null,
        costCentre: null,
        managerId: null,
        start: null,
        end: null,
      })
    ).body.error.code,
  ).toBe('OWNED_BY_PEOPLE');
  await good('admin', 'PUT', `/employees/${ada}/number`, { number: '1001' });
  expect((await call('admin', 'PUT', `/employees/${bob}/number`, { number: '1001' })).status).toBe(
    422,
  );
  if (deps.keepsBank) {
    expect(
      (
        await call('admin', 'PUT', `/employees/${ada}/bank`, {
          account: { iban: 'DE00', bic: null, holder: null },
        })
      ).status,
    ).toBe(422);
    await good('admin', 'PUT', `/employees/${ada}/bank`, {
      account: { iban: 'DE89 3704 0044 0532 0130 00', bic: 'COBADEFFXXX', holder: null },
    });
    const page = await good('admin', 'GET', `/employees/${ada}`);
    expect(page.bank.account).toBe('•••• 3000');
    expect(JSON.stringify(page)).not.toContain('DE8937');
  }

  /* An import adds somebody People does not hold, and reads twice as once. */
  const csv =
    'Personnel number;Name;Department;Start date;Pay;Pay per;Currency;IBAN\r\n' +
    '1004;Dee Imported;Sales;01.06.2024;"2.400,00";month;EUR;GB82 WEST 1234 5698 7654 32\r\n' +
    ';;Sales;;;;;\r\n';
  const preview = await good('admin', 'POST', '/employees/import', { csv, preview: true });
  expect(preview).toMatchObject({ added: 1, changed: 0, preview: true });
  expect(preview.problems).toEqual([{ line: 3, message: 'A new employee needs a name' }]);
  expect((await good('admin', 'GET', '/employees')).count.all).toBe(3);
  expect(await good('admin', 'POST', '/employees/import', { csv })).toMatchObject({ added: 1 });
  expect(await good('admin', 'POST', '/employees/import', { csv })).toMatchObject({
    added: 0,
    changed: 0,
  });
  const directory = await good('admin', 'GET', '/employees?group=department&sort=base&dir=desc');
  expect(directory.groups.map((g) => [g.label, g.rows.length])).toEqual([
    ['Engineering', 3],
    ['Sales', 1],
  ]);
  const dee = directory.groups[1]?.rows[0]?.personId ?? '';

  /* ------------------------------------------- Time Off closes December -- */
  const closed = await consume(
    envelope(PeriodClosed.name, 'timeoff', {
      periodId: randomUUID(),
      from: '2026-12-01',
      to: '2026-12-31',
      members: [
        {
          personId: ada,
          workedHours: '160.000',
          overtimeHours: '0.000',
          compHours: '0.000',
          unpaidDays: '2.000',
          negativeBalanceDays: '0.000',
          leaveLeftDays: '12.500',
          leavePendingDays: '3.000',
          leave: [
            {
              leaveTypeKey: 'unpaid',
              name: 'Unpaid leave',
              paid: 'unpaid',
              from: '2026-12-03',
              to: '2026-12-04',
              days: '2.000',
            },
            // A type Time Off keeps to itself comes without its name.
            {
              leaveTypeKey: 'sick',
              name: null,
              paid: 'paid',
              from: '2026-12-10',
              to: '2026-12-10',
              days: '1.000',
            },
          ],
        },
        {
          personId: bob,
          workedHours: '80.000',
          overtimeHours: '0.000',
          compHours: '0.000',
          unpaidDays: '0.000',
          negativeBalanceDays: '0.000',
        },
      ],
    }),
  );
  expect(closed).toBe('applied');

  /* --------------------------------------------------------- the month -- */
  let run = await good('admin', 'GET', '/runs/2026-12');
  expect(run.count.all).toBe(4);
  expect(run.period).toMatchObject({ state: 'open', payDate: '2026-12-31', canEdit: true });
  const rowOf = (r: Body, personId: string): Row => {
    const row = r.groups.flatMap((g) => g.rows).find((x) => x.personId === personId);
    if (row === undefined) throw new Error(`${personId} is not in the run`);
    return row;
  };
  // 3,000.00 less 2 of 31 days.
  expect(rowOf(run, ada)).toMatchObject({ totalMinor: 280_645, department: 'Engineering' });
  expect(rowOf(run, ada).checks).toContain('unpaid_leave');
  // What Time Off counted stands beside the pay: hours, days away, leave left and asked for.
  expect(rowOf(run, ada).time).toEqual({
    workedHours: '160.000',
    overtimeHours: '0.000',
    unpaidDays: '2.000',
    leaveDays: '3',
    leaveLeftDays: '12.500',
    leavePendingDays: '3.000',
  });
  // A close written before it said what is left says nothing of it; nobody it left out has any.
  expect(rowOf(run, bob).time).toMatchObject({ workedHours: '80.000', leaveLeftDays: null });
  expect(rowOf(run, cy).time).toBeNull();
  expect(run.timed).toBe(true);
  expect(rowOf(run, bob)).toMatchObject({ totalMinor: 200_000, payType: 'hourly' });
  expect(rowOf(run, bob).checks).toContain('joined');
  expect(rowOf(run, cy).checks).toContain('no_salary');
  expect(run.blocking).toBe(1);
  // Bob has no number or account yet, and Cy no salary.
  expect(run.views).toMatchObject({ all: 4, attention: deps.keepsBank ? 2 : 4, joiners: 1 });
  // The months a reader can switch to: the last twelve, newest first.
  expect(run.months).toHaveLength(12);
  expect(run.months.slice(0, 2)).toEqual(['2026-12', '2026-11']);

  // Narrowed and grouped as the screen asks, with subtotals a currency.
  const sales = await good(
    'admin',
    'GET',
    `/runs/2026-12?group=department&conds=${encodeURIComponent(
      JSON.stringify([{ field: 'department', op: 'any', values: ['Sales'] }]),
    )}`,
  );
  expect(sales.count).toEqual({ shown: 1, all: 4 });
  expect(sales.groups[0]).toMatchObject({ key: 'Sales' });
  expect(sales.totals[0]).toMatchObject({ currency: 'EUR', employees: 1, totalMinor: 240_000 });
  expect((await call('admin', 'GET', '/runs/2026-12?conds=nonsense')).status).toBe(400);

  // Somebody with no salary stops the month being sent, until they are left out.
  expect(
    (await call('admin', 'POST', '/runs/2026-12/move', { act: 'submit' })).body.error.code,
  ).toBe('BLOCKED');
  await good('admin', 'PUT', `/employees/${cy}/excluded`, { excluded: true });

  // A bonus for a selection; a write replayed by its key is the same answer, once.
  const key = randomUUID();
  const bonus = { personIds: [ada, dee], itemKey: 'bonus', amountMinor: 50_000, note: 'Year end' };
  const first = await good('admin', 'POST', '/runs/2026-12/adjustments', bonus, key);
  expect(await good('admin', 'POST', '/runs/2026-12/adjustments', bonus, key)).toEqual(first);
  expect(
    (await call('admin', 'POST', '/runs/2026-12/adjustments', { ...bonus, itemKey: 'base_salary' }))
      .status,
  ).toBe(422);
  // Hours entered here win over what Time Off sent.
  await good('admin', 'PUT', `/runs/2026-12/employees/${bob}/time`, {
    entry: { unpaidDays: '0', overtimeHours: '0', workedHours: '90' },
  });
  const adasMonth = await good('admin', 'GET', `/runs/2026-12/employees/${ada}`);
  expect(adasMonth.lines.map((l) => [l.itemKey, l.amountMinor])).toEqual([
    ['base_salary', 300_000],
    ['unpaid_leave', -19_355],
    ['bonus', 50_000],
  ]);
  expect(adasMonth.adjustments).toHaveLength(1);
  // Read for her alone, her row is the one the month's list holds.
  expect(adasMonth.row).toEqual(rowOf(await good('admin', 'GET', '/runs/2026-12'), ada));
  // What the month pays less than a full one, and every absence it counted.
  expect(adasMonth.loss).toMatchObject({
    fullMinor: 300_000,
    basisDays: 31,
    unpaid: { days: '2', dayRateMinor: 9_677, amountMinor: 19_355 },
    notEmployed: null,
    totalMinor: 19_355,
  });
  expect(adasMonth.leave.map((l) => [l.name, l.paid, l.days])).toEqual([
    ['Unpaid leave', 'unpaid', '2.000'],
    [null, 'paid', '1.000'],
  ]);
  expect(rowOf(await good('admin', 'GET', '/runs/2026-12'), ada).lossMinor).toBe(19_355);

  // A list answers a page at a time: a later page is its rows and where the next begins.
  expect((await good('admin', 'GET', '/runs/2026-12')).next).toBeNull();
  const beyond = await good('admin', 'GET', '/runs/2026-12?after=100');
  expect(Object.keys(beyond).sort()).toEqual(['groups', 'next']);
  expect(beyond.groups.flatMap((g) => g.rows)).toEqual([]);
  expect((await call('admin', 'GET', '/employees?after=x')).status).toBe(400);

  /* ------------------------------------------------- asked in words -- */
  // The assistant's door: where the month stands and who needs a look, never an amount.
  const capabilities = capabilitiesHandler({
    deps,
    callerFrom: (request) =>
      ok({
        tenantId,
        accountId: String(request.headers['x-account']),
        personId: null,
        correlationId: randomUUID(),
      }),
  });
  const ask = async (who: keyof typeof accounts, name: string) =>
    capabilities({
      method: 'POST',
      url: `/internal/capabilities/${name}`,
      headers: { 'x-account': accounts[who] },
      body: JSON.stringify({ limit: 10 }),
    });
  const runs = await ask('admin', 'payroll.runs');
  expect(runs.body).toMatchObject({
    kind: 'items',
    items: [
      {
        name: 'December 2026',
        label: expect.stringMatching(/^Open · pay date 2026-12-31/u) as unknown,
      },
    ],
  });
  const changes = await ask('admin', 'payroll.changes');
  expect(JSON.stringify(changes.body)).toContain('Joined this month');
  for (const said of [runs, changes, await ask('admin', 'payroll.attention')])
    expect(JSON.stringify(said.body)).not.toMatch(/\d{3,}[.,]\d{2}|EUR|€/u);
  // Somebody with no part in payroll is told nothing.
  expect((await ask('nobody', 'payroll.runs')).status).toBe(403);
  expect((await ask('admin', 'payroll.salaries')).status).toBe(404);

  /* ------------------------------------------- two people to approve it -- */
  await good('admin', 'PUT', '/settings', {
    currency: 'EUR',
    proration: 'calendar_days',
    overtimeMultiplier: '1.5',
    payDay: { kind: 'day', day: 28 },
    thresholdPct: 10,
    secondApprover: true,
    preparers: [],
    approvers: [bob],
    csv: 'semicolon',
  });
  expect((await good('bob', 'GET', '/overview')).month).toBe('2026-12');
  await good('admin', 'POST', '/runs/2026-12/move', { act: 'submit' });
  // In review: its inputs are closed, and whoever sent it does not approve it.
  expect((await call('admin', 'POST', '/runs/2026-12/adjustments', bonus)).body.error.code).toBe(
    'NOT_OPEN',
  );
  expect(
    (await call('admin', 'POST', '/runs/2026-12/move', { act: 'approve' })).body.error.code,
  ).toBe('SECOND_PERSON');
  expect(
    (await call('bob', 'POST', '/runs/2026-12/move', { act: 'send_back' })).body.error.code,
  ).toBe('REASON_REQUIRED');
  // A file of a month nobody approved says so.
  const early = await good('bob', 'POST', '/runs/2026-12/export', {
    format: 'csv',
    layout: 'lines',
  });
  expect(early.filename).toBe('payroll-2026-12-preliminary-lines.csv');
  await good('bob', 'POST', '/runs/2026-12/move', { act: 'approve' });

  run = await good('admin', 'GET', '/runs/2026-12');
  expect(run.period).toMatchObject({
    state: 'approved',
    approvedBy: 'Bob Example',
    canEdit: false,
  });
  expect(run.period.checksum).toMatch(/^[0-9a-f]{64}$/u);
  expect(run.count.all).toBe(3);
  // 3,000.00 − 193.55 + 500.00; 90 h × 25.00; 2,400.00 + 500.00.
  expect(run.allTotals[0]).toMatchObject({
    currency: 'EUR',
    employees: 3,
    totalMinor: 330_645 + 225_000 + 290_000,
  });

  // What left the module says a month was approved, and nothing about anybody's pay.
  const published = await h.events(tenantId);
  const approved = published.find((e) => e.eventName === PayPeriodApproved.name);
  expect(approved?.payload).toMatchObject({
    month: '2026-12',
    employees: 3,
    checksum: run.period.checksum,
  });
  expect(
    JSON.stringify(published.filter((e) => e.eventName.startsWith('payroll.period.'))),
  ).not.toMatch(/amount|total|gross|iban/iu);
  expect(
    published.filter((e) => e.eventName === 'payroll.activity.recorded').length,
  ).toBeGreaterThan(8);

  /* --------------------------------------------------------- the files -- */
  const book = await good('admin', 'POST', '/runs/2026-12/export', { format: 'xlsx' });
  expect(book.filename).toBe('payroll-2026-12.xlsx');
  expect(Buffer.from(book.base64, 'base64').subarray(0, 2).toString()).toBe('PK');
  const payments = await good('admin', 'POST', '/runs/2026-12/export', {
    format: 'csv',
    layout: 'payments',
  });
  const lines = Buffer.from(payments.base64, 'base64').toString('utf8').split('\r\n');
  expect(lines[0]).toContain('"IBAN";"BIC";"Amount";"Currency"');
  // The company writes its CSVs with semicolons and a decimal comma.
  expect(lines.find((l) => l.startsWith('"1001"'))).toContain(
    deps.keepsBank ? '"DE89370400440532013000";"COBADEFFXXX";3306,45;"EUR"' : ';3306,45;"EUR"',
  );
  const onlySales = await good('admin', 'POST', '/runs/2026-12/export', {
    format: 'csv',
    layout: 'summary',
    csv: 'comma',
    everybody: false,
    conds: JSON.stringify([{ field: 'department', op: 'any', values: ['Sales'] }]),
  });
  const summary = Buffer.from(onlySales.base64, 'base64').toString('utf8').trim().split('\r\n');
  expect(summary).toHaveLength(3);
  expect(summary[1]).toContain('"Dee Imported"');
  expect(summary[2]).toContain('2900.00');
  const master = await good('admin', 'POST', '/employees/export', { format: 'csv' });
  expect(Buffer.from(master.base64, 'base64').toString('utf8')).toContain('"Dee Imported"');

  /* ----------------------------- a raise that reaches back into December -- */
  today = '2027-01-12';
  await pay(ada, 330_000, 'month', '2026-12-01');
  const january = await good('admin', 'GET', `/runs/2027-01/employees/${ada}`);
  // December was approved at 3,000.00 less two unpaid days; at 3,300.00 it is 280.65 more.
  expect(january.lines.find((l) => l.itemKey === 'retro_pay')).toMatchObject({
    amountMinor: 28_065,
    forMonth: '2026-12',
  });
  // A change made after its month was approved: its own view, counted on the overview.
  const retro = await good('admin', 'GET', '/runs/2027-01?view=retro');
  expect(retro.count).toMatchObject({ shown: 1 });
  expect(rowOf(retro, ada).checks).toContain('retro');
  expect(january.row).toEqual(rowOf(retro, ada));
  // Yellow in a workbook (a filled money cell is style 10), a column of its own in a CSV.
  const januaryBook = await good('admin', 'POST', '/runs/2027-01/export', { format: 'xlsx' });
  expect(Buffer.from(januaryBook.base64, 'base64').toString('latin1')).toContain(
    's="10"><v>280.65',
  );
  const januaryLines = await good('admin', 'POST', '/runs/2027-01/export', {
    format: 'csv',
    layout: 'lines',
  });
  expect(
    Buffer.from(januaryLines.base64, 'base64')
      .toString('utf8')
      .split('\r\n')
      .filter((l) => l.endsWith('"Yes"')),
  ).toHaveLength(1);
  // December itself still reads as it was approved.
  expect(rowOf(await good('admin', 'GET', '/runs/2026-12'), ada).totalMinor).toBe(330_645);
  expect(
    (await call('admin', 'POST', '/runs/2026-12/move', { act: 'reopen' })).body.error.code,
  ).toBe('REASON_REQUIRED');
  await good('admin', 'POST', '/runs/2026-12/move', { act: 'mark_paid', paidOn: '2026-12-28' });
  const months = await good('admin', 'GET', '/runs');
  expect(months.rows.slice(0, 2).map((r) => [r.month, r.state])).toEqual([
    ['2027-01', 'open'],
    ['2026-12', 'paid'],
  ]);
  expect(months.rows[1]?.summary[0]).toMatchObject({ employees: 3, totalMinor: 845_645 });
  const overview = await good('admin', 'GET', '/overview');
  expect(overview).toMatchObject({ month: '2027-01', currency: 'EUR', empty: false });
  // The lists are cut to what a widget shows, and counted whole.
  expect(overview.counts).toMatchObject({ movers: 3, joiners: 0 });
  expect(overview.attention.length).toBe(Math.min(5, overview.counts['attention'] ?? 0));
  expect(overview.trend.at(-2)).toMatchObject({
    month: '2026-12',
    state: 'paid',
    totalMinor: 845_645,
  });
}
