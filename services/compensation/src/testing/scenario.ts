import { randomUUID } from 'node:crypto';
import {
  OrgUnitCreated,
  PayBandSet,
  PersonJobChanged,
  PersonSnapshot,
  RatingFinalized,
  TenantAdministratorNamed,
  TenantId,
  type CalendarDate,
} from '@kithena/contracts';
import { ok, type Clock } from '@kithena/domain-kit';
import { expect } from 'vitest';

import type { Deps, Kept, UnitOfWork } from '../application/ports.js';
import { capabilitiesHandler } from '../http/capabilities.js';
import { restHandler } from '../http/rest.js';
import { compensationConsumer } from '../infrastructure/consumers/handle.js';
import { uuidv7 } from '../infrastructure/ids.js';

/**
 * One company's review, from People's and Performance's events to pay that
 * changed (CMP-033), with every sibling absent: their events arrive as data
 * and nothing of theirs is imported. A manager proposes inside a hard budget,
 * the chain above approves, the office applies, and a request outside the
 * cycle follows. Shared by the standalone suite (memory) and the integration
 * suite (Postgres), every step through REST as a screen would.
 */

export interface Harness {
  readonly uow: UnitOfWork;
  readonly events: (
    tenantId: string,
  ) => Promise<readonly { eventName: string; payload: unknown }[]>;
  /** Answers kept between reads, when the unit of work tells it of writes (`telling`). */
  readonly kept?: Kept;
}

const fixedClock = (today: string): Clock =>
  ({
    date: () => today as CalendarDate,
    instant: () => `${today}T09:00:00.000Z` as never,
  }) as unknown as Clock;

/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-return --
   an answer's JSON, whichever screen it is: the scenario reads it by name, as Documents' does */
interface Answer {
  readonly status: number;
  readonly body: any;
}

export async function aReviewCycle(h: Harness): Promise<void> {
  const tenantId = TenantId.parse(randomUUID());
  const people = {
    dana: randomUUID(),
    bob: randomUUID(),
    ada: randomUUID(),
    cy: randomUUID(),
    eve: randomUUID(),
    fay: randomUUID(),
  };
  const accounts: Record<string, string> = {
    admin: randomUUID(),
    dana: randomUUID(),
    bob: randomUUID(),
    ada: randomUUID(),
  };
  const personOf: Record<string, string | null> = {
    admin: null,
    dana: people.dana,
    bob: people.bob,
    ada: people.ada,
  };
  const engineering = randomUUID();
  const today = '2027-01-10';
  const deps: Deps = {
    uow: h.uow,
    clock: fixedClock(today),
    newId: randomUUID,
    ...(h.kept === undefined ? {} : { kept: h.kept }),
  };
  const callerFrom = (request: { headers: Record<string, unknown> }) => {
    const who = String(request.headers['x-who']);
    return ok({
      tenantId,
      accountId: accounts[who] ?? randomUUID(),
      personId: personOf[who] ?? null,
      correlationId: randomUUID(),
    });
  };
  const rest = restHandler({ deps, callerFrom });
  const call = async (
    who: string,
    method: string,
    path: string,
    body?: unknown,
    key: string = randomUUID(),
  ): Promise<Answer> => {
    const answer = await rest({
      method,
      url: `/v1/compensation${path}`,
      headers: { 'x-who': who, ...(method === 'GET' ? {} : { 'idempotency-key': key }) },
      body: body === undefined ? '' : JSON.stringify(body),
    });
    if (answer === null) throw new Error(`no route for ${path}`);
    return answer;
  };
  const good = async (...args: Parameters<typeof call>): Promise<any> => {
    const answer = await call(...args);
    expect(answer.status, `${args[2]} ${JSON.stringify(answer.body)}`).toBe(200);
    return answer.body;
  };
  const code = async (...args: Parameters<typeof call>): Promise<string> =>
    (await call(...args)).body?.error?.code as string;

  /* ------------------------------------------- what the siblings send -- */
  const consume = compensationConsumer(deps);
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
        entitlement: 'module.compensation',
        accountId: accounts['admin'],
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
  const snapshot = (
    who: keyof typeof people,
    given: string,
    managerId: string | null,
    hireDate: string,
  ) =>
    consume(
      envelope(PersonSnapshot.name, 'people', {
        personId: people[who],
        identityAccountId: accounts[who] ?? null,
        name: { given, family: 'Example', preferred: null },
        workEmail: `${given.toLowerCase()}@example.com`,
        status: 'active',
        hireDate,
        lastWorkingDay: null,
        managerId,
        orgUnitId: engineering,
        locationId: null,
        legalEntityId: null,
        title: null,
      }),
    );
  expect(await snapshot('dana', 'Dana', null, '2019-01-01')).toBe('applied');
  expect(await snapshot('dana', 'Dana', null, '2019-01-01')).toBe('unchanged');
  await snapshot('bob', 'Bob', people.dana, '2020-01-01');
  await snapshot('ada', 'Ada', people.bob, '2024-03-01');
  await snapshot('cy', 'Cy', people.bob, '2021-03-01');
  await snapshot('eve', 'Eve', people.dana, '2027-01-05');
  await snapshot('fay', 'Fay', people.bob, '2022-01-01');
  // People's level is the grade; its band is taken over; Performance's score counts.
  await consume(
    envelope(PersonJobChanged.name, 'people', {
      personId: people.ada,
      title: 'Engineer',
      level: 'L3',
      jobFamily: null,
      previousTitle: null,
    }),
  );
  const band = envelope(PayBandSet.name, 'people', {
    bandId: randomUUID(),
    grade: 'L3',
    minimum: { amountMinor: 5_000_000, currency: 'EUR' },
    midpoint: { amountMinor: 6_000_000, currency: 'EUR' },
    maximum: { amountMinor: 7_000_000, currency: 'EUR' },
    effectiveFrom: '2026-01-01',
  });
  expect(await consume(band)).toBe('applied');
  expect(await consume(band)).toBe('unchanged');
  expect(
    await consume(
      envelope(RatingFinalized.name, 'performance', {
        cycleId: randomUUID(),
        sessionId: null,
        personId: people.ada,
        scoreHundredths: 420,
        scaleMin: 1,
        scaleMax: 5,
        periodTo: '2026-12-31',
        supersedes: null,
      }),
    ),
  ).toBe('applied');

  /* --------------------------------------------- who sees what at all -- */
  expect(await good('admin', 'GET', '/viewer')).toMatchObject({
    compensation: true,
    compensationPeople: true,
  });
  expect(await good('bob', 'GET', '/viewer')).toMatchObject({
    compensation: false,
    compensationManager: true,
    compensationPeople: false,
    compensationOwn: true,
  });
  expect(await good('nobody', 'GET', '/viewer')).toMatchObject({
    compensation: false,
    compensationOwn: false,
  });
  expect((await call('bob', 'GET', '/people')).status).toBe(403);
  expect((await call('ada', 'GET', '/cycles')).status).toBe(403);
  expect((await call('bob', 'GET', `/people/${people.ada}`)).status).toBe(403);

  /* ------------------------------------------------------ pay, by hand -- */
  const pay = (who: keyof typeof people, amountMinor: number, basis: string, from: string) =>
    good('admin', 'POST', `/people/${people[who]}/pay`, {
      amountMinor,
      currency: 'EUR',
      basis,
      weeklyHours: '40',
      effectiveFrom: from,
      reason: 'hire',
      note: null,
    });
  await pay('dana', 9_000_000, 'year', '2019-01-01');
  await pay('bob', 7_200_000, 'year', '2020-01-01');
  await pay('ada', 6_000_000, 'year', '2024-03-01');
  await pay('cy', 500_000, 'month', '2021-03-01');
  await pay('eve', 5_000_000, 'year', '2027-01-05');
  // The same day again is a correction, not a second change.
  expect(
    await code('admin', 'POST', `/people/${people.ada}/pay`, {
      amountMinor: 6_100_000,
      currency: 'EUR',
      basis: 'year',
      weeklyHours: '40',
      effectiveFrom: '2024-03-01',
      reason: 'other',
      note: null,
    }),
  ).toBe('CONFLICT');
  // People owns who Ada is.
  expect(
    await code('admin', 'PUT', `/people/${people.ada}`, {
      name: 'Someone Else',
      email: null,
      department: null,
      location: null,
      entity: null,
      managerId: null,
      start: null,
      end: null,
      grade: null,
    }),
  ).toBe('OWNED_BY_PEOPLE');
  await good('admin', 'PUT', `/people/${people.cy}/grade`, { grade: 'L3' });
  await good('admin', 'POST', `/people/${people.cy}/ratings`, {
    score: '2',
    scaleMin: 1,
    scaleMax: 5,
    periodTo: '2026-12-31',
  });
  await good('admin', 'POST', `/people/${people.ada}/recurring`, {
    typeKey: 'target_bonus',
    amountMinor: null,
    percent: '10',
    per: 'year',
    from: '2026-01-01',
    to: null,
    note: null,
  });

  const list = await good('admin', 'GET', '/people');
  expect(list.count).toEqual({ shown: 6, all: 6 });
  expect(list.views).toMatchObject({ all: 6, no_pay: 1 });
  expect(list.allTotals).toEqual([
    {
      currency: 'EUR',
      people: 5,
      yearMinor: 33_200_000,
      targetMinor: 33_800_000,
      compa: '1.00',
    },
  ]);
  const rowOf = (screen: any, personId: string) =>
    (screen.groups as { rows: any[] }[])
      .flatMap((g) => g.rows)
      .find((r) => r.personId === personId);
  expect(rowOf(list, people.ada)).toMatchObject({
    grade: 'L3',
    department: 'Engineering',
    manager: 'Bob Example',
    yearMinor: 6_000_000,
    targetMinor: 6_600_000,
    compa: '1.00',
    zone: 'middle',
    rating: { score: '4.20', tier: 'high' },
    checks: [],
  });
  expect(rowOf(list, people.fay).checks).toEqual(['no_pay']);
  expect(rowOf(list, people.bob).checks).toEqual(['no_grade']);
  const sales = encodeURIComponent(
    JSON.stringify([{ field: 'check', op: 'any', values: ['no_grade'] }]),
  );
  expect((await good('admin', 'GET', `/people?conds=${sales}`)).count.shown).toBe(3);
  expect((await good('ada', 'GET', '/me')).row).toMatchObject({ amountMinor: 6_000_000 });

  /* ------------------------------------------------------------ bands -- */
  const bands = await good('admin', 'GET', '/bands');
  expect(bands.bands).toHaveLength(1);
  expect(bands.bands[0]).toMatchObject({ grade: 'L3', people: 2, source: 'people' });
  expect(bands.bands[0].zones).toMatchObject({ middle: 2 });
  const l4 = {
    grade: 'L4',
    currency: 'EUR',
    location: null,
    minMinor: 6_500_000,
    midMinor: 7_500_000,
    maxMinor: 8_500_000,
    effectiveFrom: '2026-01-01',
  };
  await good('admin', 'POST', '/bands', l4);
  expect(await code('admin', 'POST', '/bands', l4)).toBe('CONFLICT');
  expect(await code('admin', 'POST', '/bands', { ...l4, grade: 'L5', midMinor: 1 })).toBe(
    'INVALID',
  );
  expect(await code('admin', 'DELETE', `/bands/${bands.bands[0].id as string}`)).toBe(
    'OWNED_BY_PEOPLE',
  );
  expect((await call('bob', 'GET', '/bands')).status).toBe(403);

  /* ------------------------------------------------------- the cycle -- */
  const setUp = {
    name: '2027 review',
    effectiveFrom: '2027-04-01',
    cutoff: '2026-12-31',
    dueOn: '2027-02-15',
    departments: [],
    locations: [],
    added: [],
    removed: [],
    budget: { kind: 'percent', percent: '3', hard: true },
  };
  expect((await call('bob', 'POST', '/cycles', setUp)).status).toBe(403);
  const key = randomUUID();
  const made = await good('admin', 'POST', '/cycles', setUp, key);
  // The same key again is the same answer, not a second cycle.
  expect(await good('admin', 'POST', '/cycles', setUp, key)).toEqual(made);
  const cycle = made.id as string;
  // A manager has no part in a cycle that is still being set up.
  expect((await call('bob', 'GET', `/cycles/${cycle}`)).status).toBe(403);
  await good('admin', 'POST', `/cycles/${cycle}/move`, { act: 'open' });

  const whole = await good('admin', 'GET', `/cycles/${cycle}`);
  // Eve joined after the cutoff and Fay has no pay: four are in.
  expect(whole.progress).toMatchObject({ people: 4, proposed: 0 });
  expect(whole.budget).toEqual([
    expect.objectContaining({
      currency: 'EUR',
      baseMinor: 28_200_000,
      budgetMinor: 846_000,
      spentMinor: 0,
      over: false,
    }),
  ]);
  const bobs = await good('bob', 'GET', `/cycles/${cycle}`);
  expect(bobs.progress.people).toBe(2);
  // A manager's budget is their people's share, and how the cycle was set up is not theirs to read.
  expect(bobs.budget[0]).toMatchObject({ baseMinor: 12_000_000, budgetMinor: 360_000 });
  expect(bobs.cycle.matrix).toBeUndefined();
  expect(rowOf(bobs, people.ada)).toMatchObject({
    range: { min: '4', max: '6' },
    canPropose: true,
    proposal: null,
  });
  expect(rowOf(bobs, people.cy).range).toEqual({ min: '0', max: '1' });
  expect((await good('bob', 'GET', '/tasks')).tasks).toEqual([
    expect.objectContaining({ kind: 'propose', count: 2, due: '2027-02-15' }),
  ]);
  // The same, as the Inbox reads every module.
  expect((await good('bob', 'GET', '/inbox')).items).toEqual([
    expect.objectContaining({
      id: `compensation:propose:${cycle}`,
      lane: 'task',
      title: expect.stringContaining('Propose pay for 2 people') as unknown,
      link: `/compensation/cycles/${cycle}?view=todo`,
      count: 2,
    }),
  ]);

  const propose = (who: string, body: Record<string, unknown>) =>
    call(who, 'POST', `/cycles/${cycle}/proposals`, {
      grade: null,
      awardMinor: null,
      awardTypeKey: null,
      note: null,
      ...body,
    });
  // Only a person's manager proposes for them.
  expect(
    (await propose('ada', { personId: people.cy, amountMinor: 510_000, submit: false })).status,
  ).toBe(403);
  expect(
    (await propose('bob', { personId: people.ada, amountMinor: 6_300_000, submit: true })).body,
  ).toMatchObject({ state: 'submitted' });
  // Two per cent for a low score is outside the guideline: it says why, and then it is over the budget.
  expect(
    (await propose('bob', { personId: people.cy, amountMinor: 510_000, submit: true })).body.error,
  ).toMatchObject({ code: 'INVALID', path: ['note'] });
  expect(
    (
      await propose('bob', {
        personId: people.cy,
        amountMinor: 510_000,
        note: 'Took on the on-call rota',
        submit: true,
      })
    ).body.error.code,
  ).toBe('OVER_BUDGET');
  expect(
    (await propose('bob', { personId: people.cy, amountMinor: 505_000, submit: true })).body,
  ).toMatchObject({ state: 'submitted' });
  // Dana proposes for Bob: a promotion and a one-time award beside the raise.
  expect(
    (
      await propose('dana', {
        personId: people.bob,
        amountMinor: 7_400_000,
        grade: 'L4',
        awardMinor: 100_000,
        awardTypeKey: 'spot_bonus',
        reason: 'promotion',
        submit: true,
      })
    ).body,
  ).toMatchObject({ state: 'submitted' });

  const after = await good('bob', 'GET', `/cycles/${cycle}`);
  expect(after.budget[0]).toMatchObject({ spentMinor: 360_000, leftMinor: 0, over: false });
  expect(rowOf(after, people.ada).proposal).toMatchObject({
    pct: '5.00',
    state: 'submitted',
    awaitingName: 'Dana Example',
    checks: [],
  });
  // Submitted, it is for whoever is above to change: its author can only take it back.
  expect(rowOf(after, people.ada).acts).toEqual(['withdraw']);
  expect((await good('dana', 'GET', '/tasks')).tasks).toEqual([
    expect.objectContaining({ kind: 'approve_cycle', count: 2 }),
  ]);
  expect(await good('dana', 'POST', `/cycles/${cycle}/bulk`, { what: 'approve' })).toEqual({
    done: 2,
    skipped: 0,
  });
  // Above Dana is the office, and a cycle with proposals waiting is not approved.
  await good('admin', 'POST', `/cycles/${cycle}/move`, { act: 'close' });
  expect(await code('admin', 'POST', `/cycles/${cycle}/move`, { act: 'approve' })).toBe('INVALID');
  expect(
    (await propose('bob', { personId: people.ada, amountMinor: 6_400_000, submit: false })).status,
  ).not.toBe(200);
  expect(await good('admin', 'POST', `/cycles/${cycle}/bulk`, { what: 'approve' })).toEqual({
    done: 3,
    skipped: 0,
  });
  await good('admin', 'POST', `/cycles/${cycle}/move`, { act: 'approve' });
  const sheet = await good('admin', 'POST', `/cycles/${cycle}/export`, { format: 'csv' });
  expect(sheet.filename).toBe('compensation-2027-review.csv');
  expect(Buffer.from(sheet.base64 as string, 'base64').toString('utf8')).toContain(
    '"Ada Example","Engineering","","","Bob Example","L3","EUR",60000.00,"4.20","4","6",63000.00,"5.00"',
  );
  await good('admin', 'POST', `/cycles/${cycle}/move`, { act: 'apply' });
  expect(await code('admin', 'POST', `/cycles/${cycle}/move`, { act: 'cancel' })).toBe('INVALID');

  /* -------------------------------------------- what the cycle changed -- */
  const events = await h.events(tenantId);
  const named = (name: string) => events.filter((e) => e.eventName === name);
  const raises = named('compensation.salary.changed').filter(
    (e) => (e.payload as { cycleId: string | null }).cycleId === cycle,
  );
  expect(raises).toHaveLength(3);
  expect(raises.map((e) => e.payload)).toContainEqual({
    personId: people.ada,
    amount: { amountMinor: 6_300_000, currency: 'EUR' },
    previousAmount: { amountMinor: 6_000_000, currency: 'EUR' },
    basis: 'year',
    weeklyHours: '40',
    reason: 'merit',
    cycleId: cycle,
    supersedes: null,
  });
  expect(named('compensation.award.granted').map((e) => e.payload)).toEqual([
    expect.objectContaining({
      personId: people.bob,
      amount: { amountMinor: 100_000, currency: 'EUR' },
      label: 'Spot bonus',
      cycleId: cycle,
    }),
  ]);
  expect(
    named('compensation.cycle.state_changed').map((e) => (e.payload as { next: string }).next),
  ).toEqual(['open', 'review', 'approved', 'applied']);
  const ada = await good('admin', 'GET', `/people/${people.ada}`);
  expect(ada.history.map((s: any) => [s.pay.effectiveFrom, s.pay.amountMinor, s.pct])).toEqual([
    ['2027-04-01', 6_300_000, '5.00'],
    ['2024-03-01', 6_000_000, null],
  ]);
  // Today is January: the raise is recorded and not yet in force.
  expect(ada.row).toMatchObject({
    amountMinor: 6_000_000,
    upcoming: { on: '2027-04-01', amountMinor: 6_300_000, pct: '5.00' },
  });
  const bob = await good('admin', 'GET', `/people/${people.bob}`);
  expect(bob.employee.grade).toBe('L4');
  expect(bob.awards).toEqual([expect.objectContaining({ amountMinor: 100_000, on: '2027-04-01' })]);
  // Her own page shows the amounts and never why.
  const own = await good('ada', 'GET', '/me');
  expect(own.history).toHaveLength(2);
  expect(own.history.every((s: any) => s.pay.note === null)).toBe(true);

  /* --------------------------------------------- a request outside it -- */
  const request = (who: string, body: Record<string, unknown>) =>
    call(who, 'POST', '/requests', {
      grade: null,
      awardMinor: null,
      awardTypeKey: null,
      reason: 'market',
      ...body,
    });
  expect(
    (
      await request('bob', {
        personId: people.ada,
        amountMinor: 6_500_000,
        effectiveFrom: '2027-06-01',
        note: null,
        submit: true,
      })
    ).body.error,
  ).toMatchObject({ code: 'INVALID', path: ['note'] });
  const asked = await request('bob', {
    personId: people.ada,
    amountMinor: 6_500_000,
    effectiveFrom: '2027-06-01',
    note: 'A competing offer',
    submit: true,
  });
  expect(asked.body).toMatchObject({ state: 'submitted' });
  const id = asked.body.id as string;
  // Dana sends it back, Bob sends it again, and it climbs to the office.
  expect((await call('dana', 'POST', `/proposals/${id}/act`, { act: 'return' })).status).toBe(422);
  await good('dana', 'POST', `/proposals/${id}/act`, {
    act: 'return',
    note: 'From July, not June',
  });
  expect((await good('bob', 'GET', '/tasks')).tasks).toEqual([
    expect.objectContaining({ kind: 'returned', person: 'Ada Example' }),
  ]);
  expect(
    (
      await request('bob', {
        personId: people.ada,
        amountMinor: 6_500_000,
        effectiveFrom: '2027-07-01',
        note: 'A competing offer',
        submit: true,
      })
    ).body,
  ).toEqual({ id, state: 'submitted' });
  expect((await call('bob', 'POST', `/proposals/${id}/act`, { act: 'approve' })).status).toBe(403);
  await good('dana', 'POST', `/proposals/${id}/act`, { act: 'approve' });
  expect(await good('admin', 'POST', `/proposals/${id}/act`, { act: 'approve' })).toEqual({
    state: 'applied',
  });
  expect(
    (await good('admin', 'GET', `/people/${people.ada}`)).history.map((s: any) => [
      s.pay.effectiveFrom,
      s.pay.amountMinor,
      s.pay.reason,
    ]),
  ).toEqual([
    ['2027-07-01', 6_500_000, 'market'],
    ['2027-04-01', 6_300_000, 'merit'],
    ['2024-03-01', 6_000_000, 'hire'],
  ]);
  const done = await good('admin', 'GET', '/requests?view=done');
  expect(done.views).toEqual({ open: 0, done: 1 });
  expect(done.rows[0].proposal.trail.map((s: any) => s.act)).toEqual([
    'submitted',
    'returned',
    'submitted',
    'approved',
    'approved',
    'applied',
  ]);

  /* --------------------------------------------------- files in and out -- */
  const file = 'Email,Pay,Pay per,Effective from\nfay@example.com,"48,000.00",year,2022-01-01\n';
  expect(await good('admin', 'POST', '/imports/pay', { csv: file, preview: true })).toMatchObject({
    rows: 1,
    written: 1,
    problems: [],
    preview: true,
  });
  expect((await good('admin', 'GET', '/people')).views.no_pay).toBe(1);
  // One row that cannot be read stops the whole file.
  expect(
    await good('admin', 'POST', '/imports/pay', {
      csv: `${file}nobody@example.com,1,year,2022-01-01\n`,
    }),
  ).toMatchObject({ written: 0, problems: [{ line: 3 }] });
  expect((await good('admin', 'GET', '/people')).views.no_pay).toBe(1);
  expect(await good('admin', 'POST', '/imports/pay', { csv: file })).toMatchObject({
    written: 1,
    preview: false,
  });
  expect((await good('admin', 'GET', '/people')).views.no_pay).toBe(0);
  expect((await call('bob', 'POST', '/imports/pay', { csv: file })).status).toBe(403);
  const book = await good('admin', 'POST', '/people/export', { format: 'xlsx' });
  expect(book.filename).toBe(`compensation-people-${today}.xlsx`);
  expect((book.base64 as string).length).toBeGreaterThan(1000);

  /* ---------------------------------------------------------- settings -- */
  const settings = (await good('admin', 'GET', '/settings')).settings;
  expect((await call('bob', 'PUT', '/settings', settings)).status).toBe(403);
  await good('admin', 'PUT', '/settings', { ...settings, managersSeeTeam: true });
  // Now Bob reads his people's pay, and nobody else's.
  expect((await good('bob', 'GET', '/people')).count.all).toBe(3);
  expect((await call('bob', 'GET', `/people/${people.dana}`)).status).toBe(403);
  const overview = await good('admin', 'GET', '/overview');
  expect(overview).toMatchObject({ people: 6, counts: { no_pay: 0, upcoming: 3 } });
  expect(overview.attention.length).toBeLessThanOrEqual(5);

  /* ------------------------------------------- the assistant's answers -- */
  const capabilities = capabilitiesHandler({ deps, callerFrom });
  const ask = async (who: string, name: string) =>
    capabilities({
      method: 'POST',
      url: `/internal/capabilities/${name}`,
      headers: { 'x-who': who },
      body: '{"limit":10}',
    });
  const cycles = await ask('admin', 'compensation.cycles');
  expect(cycles.body).toMatchObject({
    kind: 'items',
    total: 1,
    items: [{ name: '2027 review', label: 'Applied · takes effect 2027-04-01' }],
  });
  const attention = await ask('admin', 'compensation.attention');
  // Words, never an amount: an answer may be read in a chat app.
  expect(JSON.stringify(attention.body)).not.toMatch(/\d{4,}|EUR/u);
  expect((await ask('ada', 'compensation.cycles')).status).toBe(403);
}
