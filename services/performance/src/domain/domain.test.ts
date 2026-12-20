import { describe, expect, it } from 'vitest';
import type { CalendarDate } from '@kithena/contracts';

import {
  admit,
  audienceOf,
  blueprintOf,
  calendarStarts,
  decline,
  eventDates,
  freeze,
  fromBlueprint,
  groups,
  isoWeek,
  repeatTrigger,
  stillRuns,
  weekOf,
  type Audience,
  leftOut,
} from './automation.js';
import {
  blocked,
  checks,
  draftCycle,
  dueDates,
  matches,
  move,
  nextStep,
  remindersFor,
  remindsOn,
  startAction,
  subjectsOf,
  type Cycle,
  type Filterable,
} from './cycle.js';
import {
  audiences,
  checkGive,
  DEFAULT_FEEDBACK,
  readerOf,
  suggestRecipients,
  undo,
  type Feedback,
} from './feedback.js';
import {
  canSeeGoal,
  checkIn,
  checkWeights,
  goalScore,
  krProgress,
  progress,
  visibilityOf,
  type Goal,
} from './goals.js';
import { complete, scan, type Assignment, type LearningItem } from './learning.js';
import {
  access,
  changeScore,
  closeStatus,
  decide,
  decideUnlock,
  detach,
  hold,
  managerIds,
  nominate,
  onManagerChange,
  ratingOf,
  reattach,
  releaseHold,
  requestUnlock,
  save,
  submit,
  type CalibrationSession,
  type Nomination,
  type Review,
} from './review.js';
import { dueNow, dueOn, ownNotesDueOn } from './retention.js';
import { invitation } from './calendar.js';
import { position } from './sentiment.js';
import {
  afterSend,
  liveVersions,
  ready,
  rotated,
  subscribes,
  type WebhookEndpoint,
} from './webhook.js';

/** The element at an index, or the test fails here. */
const must = <T>(v: T | undefined): T => {
  if (v === undefined) throw new Error('missing');
  return v;
};

const day = (s: string) => s as CalendarDate;
const AT = '2026-11-16T09:00:00.000Z';

const cycle = (patch: Partial<Cycle> = {}): Cycle => ({
  ...draftCycle({
    id: 'c1',
    name: 'H2 2026',
    owner: 'ada',
    ownerName: 'Ada',
    start: day('2026-11-16'),
    zone: 'Europe/Madrid',
    at: AT,
    templates: { self: 't-self', manager: 't-mgr', peer: 't-peer' },
  }),
  ...patch,
});

const review = (patch: Partial<Review> = {}): Review => ({
  id: 'r1',
  cycleId: 'c1',
  kind: 'manager',
  subjectId: 'adam',
  authorId: 'marco',
  templateId: 't',
  version: 1,
  status: 'not_started',
  answers: {},
  revision: 0,
  savedAt: null,
  due: day('2026-12-14'),
  submitted: [],
  suggestions: {},
  drafted: [],
  unlock: null,
  released: null,
  acknowledged: null,
  confidential: false,
  shared: true,
  detached: null,
  declined: null,
  handover: null,
  hidden: false,
  calibrated: null,
  goals: [],
  createdAt: AT,
  ...patch,
});

describe('a cycle', () => {
  it('schedules when it starts later and launches when it starts today', () => {
    expect(startAction(cycle(), day('2026-11-01'))).toEqual({ ok: true, value: 'schedule' });
    expect(startAction(cycle(), day('2026-11-16'))).toEqual({ ok: true, value: 'launch' });
    expect(startAction(cycle(), day('2026-11-17')).ok).toBe(false);
  });

  it('moves only along its state machine', () => {
    expect(move(cycle(), 'scheduling').ok).toBe(true);
    expect(move(cycle(), 'closed').ok).toBe(false);
    expect(move(cycle({ state: 'launching' }), 'launch_failed').ok).toBe(true);
    expect(move(cycle({ state: 'launch_failed' }), 'launching').ok).toBe(true);
  });

  it('resolves relative deadlines from the start and from nominations', () => {
    const due = dueDates(cycle());
    expect(due.self).toBe('2026-11-30');
    expect(due.nominations).toBe('2026-11-19');
    expect(due.peer).toBe('2026-12-08');
  });

  it('says what happens next in one step, whatever state it is in', () => {
    expect(nextStep(cycle(), day('2026-11-01'))).toEqual({ kind: 'setup' });
    expect(nextStep(cycle({ state: 'scheduled' }), day('2026-11-01'))).toEqual({
      kind: 'launches',
      date: '2026-11-16',
    });
    expect(nextStep(cycle({ state: 'launch_failed' }), day('2026-11-16'))).toEqual({
      kind: 'failed',
    });
    // Running: the nearest deadline still ahead, nominations among them.
    expect(nextStep(cycle({ state: 'in_progress' }), day('2026-11-17'))).toEqual({
      kind: 'due',
      what: 'nominations',
      date: '2026-11-19',
    });
    expect(nextStep(cycle({ state: 'in_progress' }), day('2026-11-20'))).toEqual({
      kind: 'due',
      what: 'self',
      date: '2026-11-30',
    });
    // Every deadline behind it: what is left is to close.
    expect(nextStep(cycle({ state: 'in_progress' }), day('2027-03-01'))).toEqual({ kind: 'close' });
    expect(
      nextStep(cycle({ state: 'closed', closedAt: '2026-12-20T10:00:00.000Z' }), day('2027-01-01')),
    ).toEqual({ kind: 'closed', date: '2026-12-20' });
  });

  it('blocks a launch with nobody, and only flags people with no manager', () => {
    const templates = {
      't-self': { name: 'Self', published: 3 },
      't-mgr': { name: 'Manager', published: 3 },
      't-peer': { name: 'Peer', published: 2 },
    };
    expect(
      blocked(checks({ cycle: cycle(), today: day('2026-11-01'), subjects: [], templates })),
    ).toBe(true);
    const nora = checks({
      cycle: cycle(),
      today: day('2026-11-01'),
      subjects: [
        { personId: 'nora', name: 'Nora Becker', managerId: null },
        { personId: 'ines', name: 'Ines Alves', managerId: null },
        { personId: 'adam', name: 'Adam', managerId: 'marco' },
      ],
      templates,
    });
    // A founder, a contractor: they take part, with no manager review.
    expect(blocked(nora)).toBe(false);
    expect(nora.filter((i) => i.title.includes('manager') && i.level === 'warn')).toEqual([
      {
        level: 'warn',
        title: '2 people have no manager',
        detail: 'They take part in the cycle; nobody writes their manager review.',
        people: ['nora', 'ines'],
      },
    ]);
    const fine = checks({
      cycle: cycle(),
      today: day('2026-11-01'),
      subjects: [{ personId: 'adam', name: 'Adam', managerId: 'marco' }],
      templates,
    });
    expect(blocked(fine)).toBe(false);
  });

  it('takes the filter, then inclusions, less exclusions', () => {
    const people = [
      {
        personId: 'a',
        status: 'active',
        department: 'Engineering',
        managerPersonId: null,
        title: null,
        hiredOn: null,
        legalEntityId: null,
        locationId: null,
      },
      {
        personId: 'b',
        status: 'active',
        department: 'Sales',
        managerPersonId: null,
        title: null,
        hiredOn: null,
        legalEntityId: null,
        locationId: null,
      },
      {
        personId: 'c',
        status: 'active',
        department: 'Engineering',
        managerPersonId: null,
        title: null,
        hiredOn: null,
        legalEntityId: null,
        locationId: null,
      },
    ];
    const c = cycle({
      participants: {
        filter: [{ field: 'department', value: 'Engineering' }],
        include: [{ personId: 'b', reason: null, by: 'ada', at: AT }],
        exclude: [{ personId: 'c', reason: 'On leave', by: 'ada', at: AT }],
        keepInStep: true,
      },
    });
    expect(subjectsOf(c, people).toSorted()).toEqual(['a', 'b']);
  });
});

describe('reminders, each kind of review its own', () => {
  it('reads a kind’s own reminders, else the cycle’s', () => {
    const base = cycle();
    const c: Cycle = {
      ...base,
      activities: {
        ...base.activities,
        manager: {
          ...base.activities.manager,
          reminders: { rules: ['before:7'], email: true, chat: false },
        },
      },
    };
    expect(remindersFor(c, 'manager')).toEqual({ rules: ['before:7'], email: true, chat: false });
    expect(remindersFor(c, 'self')).toEqual(c.reminders);
  });

  it('reminds before, on and after the deadline, by the rules', () => {
    expect(remindsOn(['before:3'], 3)).toBe(true);
    expect(remindsOn(['before:3'], 2)).toBe(false);
    expect(remindsOn(['on_day'], 0)).toBe(true);
    // Every two days when late, three times at most.
    expect([-1, -2, -4, -6, -8].map((d) => remindsOn(['late:2'], d))).toEqual([
      false,
      true,
      true,
      true,
      false,
    ]);
  });
});

describe('the participant filter, as the directory builds it', () => {
  const ana: Filterable = {
    personId: 'ana',
    status: 'active',
    department: 'Engineering',
    managerPersonId: 'max',
    title: 'Backend engineer',
    hiredOn: '2024-03-01',
    legalEntityId: 'us',
    locationId: 'chicago',
  };
  const bo: Filterable = {
    ...ana,
    personId: 'bo',
    department: 'Sales',
    title: 'Account executive',
    hiredOn: '2026-09-01',
    locationId: 'london',
  };

  it('reads “is any of” as alternatives and different fields as all holding', () => {
    const filter = [
      { field: 'department', value: 'Engineering', op: 'is' },
      { field: 'department', value: 'sales', op: 'is' },
      { field: 'location', value: 'chicago', op: 'is' },
    ] as const;
    expect([ana, bo].filter((m) => matches(m, filter)).map((m) => m.personId)).toEqual(['ana']);
  });

  it('reads “is none of”, “contains”, and a start date before or after', () => {
    expect(matches(bo, [{ field: 'department', value: 'Engineering', op: 'not' }])).toBe(true);
    expect(matches(ana, [{ field: 'department', value: 'Engineering', op: 'not' }])).toBe(false);
    expect(matches(ana, [{ field: 'title', value: 'engineer', op: 'contains' }])).toBe(true);
    expect(matches(bo, [{ field: 'hiredOn', value: '2025-01-01', op: 'after' }])).toBe(true);
    expect(matches(ana, [{ field: 'hiredOn', value: '2025-01-01', op: 'before' }])).toBe(true);
    // A filter saved before operators: `startedBefore`, and a bare value meaning "is".
    expect(matches(ana, [{ field: 'startedBefore', value: '2025-01-01' }])).toBe(true);
    expect(matches(ana, [{ field: 'legalEntity', value: 'us' }])).toBe(true);
  });

  it('holds when any one condition does, with “any”', () => {
    const filter = [
      { field: 'location', value: 'london', op: 'is' },
      { field: 'title', value: 'backend', op: 'contains' },
    ] as const;
    expect([ana, bo].filter((m) => matches(m, filter, 'any')).map((m) => m.personId)).toEqual([
      'ana',
      'bo',
    ]);
    expect([ana, bo].filter((m) => matches(m, filter)).map((m) => m.personId)).toEqual([]);
  });
});

describe('a review', () => {
  it('saves against its revision and refuses a stale one', () => {
    const r = save(review(), { q1: { value: 'Shipped', comment: null } }, 0, AT);
    if (!r.ok) throw new Error(r.error.message);
    expect(r.value).toMatchObject({ status: 'in_progress', revision: 1 });
    const stale = save(r.value, { q1: { value: 'Other', comment: null } }, 0, AT);
    expect(stale.ok ? null : stale.error.code).toBe('STALE_REVISION');
  });

  it('waits for every AI suggestion to be confirmed before it submits', () => {
    const r = review({
      suggestions: { q2: { value: 4, reason: 'Peers said so', confirmed: false } },
    });
    const refused = submit(r, AT, 380);
    expect(refused.ok ? null : refused.error.code).toBe('UNCONFIRMED');
    const edited = save(r, { q2: { value: 3, comment: null } }, 0, AT);
    if (!edited.ok) throw new Error('save');
    expect(submit(edited.value, AT, 300).ok).toBe(true);
  });

  it('unlocks only through a request HR decides, with a reason', () => {
    const locked = review({
      status: 'locked',
      submitted: [{ revision: 3, answers: {}, at: AT, scoreHundredths: 380 }],
    });
    expect(requestUnlock(locked, 'too short', AT).ok).toBe(false);
    const asked = requestUnlock(locked, 'Rated before the last peer review', AT);
    if (!asked.ok) throw new Error('ask');
    expect(asked.value.status).toBe('unlock_requested');
    const declined = decideUnlock(asked.value, { approved: false, by: 'ada', at: AT, note: 'No' });
    expect(declined.ok && declined.value.status).toBe('locked');
    const approved = decideUnlock(asked.value, { approved: true, by: 'ada', at: AT, note: 'Fine' });
    expect(approved.ok && approved.value.status).toBe('unlocked');
  });

  it('maps every status at close, an unlocked review completing on its last submission', () => {
    const submitted = [{ revision: 2, answers: {}, at: AT, scoreHundredths: 380 }];
    expect(closeStatus(review({ status: 'not_started' }))).toBe('abandoned');
    expect(closeStatus(review({ status: 'in_progress' }))).toBe('withdrawn');
    expect(closeStatus(review({ status: 'locked', submitted }))).toBe('completed');
    expect(closeStatus(review({ status: 'unlocked', submitted }))).toBe('completed');
    expect(closeStatus(review({ status: 'in_review', submitted }))).toBe('completed');
    expect(closeStatus(review({ status: 'unlock_requested', submitted }))).toBe('completed');
  });

  it('holds a scored review for calibration and gives it back', () => {
    const r = review({
      status: 'locked',
      submitted: [{ revision: 1, answers: {}, at: AT, scoreHundredths: 380 }],
    });
    const held = hold(r);
    if (!held.ok) throw new Error('hold');
    expect(held.value.status).toBe('in_review');
    expect(requestUnlock(held.value, 'Rated before the last peer review', AT).ok).toBe(false);
    expect(releaseHold(held.value).status).toBe('locked');
    expect(hold(review()).ok).toBe(false);
  });

  it('detaches a submitted review and cancels an unsubmitted one, and reattaches a kept one', () => {
    const submitted = review({
      status: 'locked',
      submitted: [{ revision: 1, answers: {}, at: AT, scoreHundredths: null }],
    });
    const d = detach(submitted, AT);
    expect(d.detached).not.toBeNull();
    expect(detach(review({ status: 'in_progress' }), AT).status).toBe('cancelled');
    expect(reattach(d).detached).toBeNull();
  });

  it('shows the subject nothing before release, and confidential kinds only above the minimum', () => {
    const reader = {
      personId: 'adam',
      hr: false,
      reports: new Set<string>(),
      calibrating: new Set<string>(),
    };
    const peer = review({
      kind: 'peer',
      authorId: 'omar',
      status: 'locked',
      submitted: [{ revision: 1, answers: {}, at: AT, scoreHundredths: null }],
    });
    expect(access(peer, reader, true)).toBeNull();
    const released = { ...peer, released: { at: AT, by: 'marco' } };
    expect(access(released, reader, false)).toBeNull();
    expect(access(released, reader, true)).toBe('subject');
    const manager = { ...reader, personId: 'marco', reports: new Set(['adam']) };
    expect(access(peer, manager, false)).toBe('full');
    expect(access(peer, { ...reader, personId: 'diego' }, true)).toBeNull();
  });
});

describe('nominations', () => {
  const n: Nomination = {
    id: 'n1',
    cycleId: 'c1',
    subjectId: 'adam',
    kind: 'peer',
    by: 'adam',
    approverId: 'marco',
    nominees: [],
    state: 'draft',
    note: null,
    at: AT,
  };

  it('takes anyone but the subject, between the bounds', () => {
    const bounds = { min: 2, max: 4, approval: true };
    expect(nominate(n, ['adam', 'omar'], bounds, null, AT).ok).toBe(false);
    expect(nominate(n, ['omar'], bounds, null, AT).ok).toBe(false);
    const ok = nominate(n, ['omar', 'priya', 'diego'], bounds, null, AT);
    expect(ok.ok && ok.value.state).toBe('waiting');
  });

  it('is approved with a decline, its reason, and a replacement', () => {
    const waiting = nominate(n, ['omar', 'yuki'], { min: 2, max: 4, approval: true }, null, AT);
    if (!waiting.ok) throw new Error('nominate');
    expect(decide(waiting.value, [{ personId: 'yuki', approve: false, reason: '' }], []).ok).toBe(
      false,
    );
    const done = decide(
      waiting.value,
      [{ personId: 'yuki', approve: false, reason: 'Two weeks together' }],
      ['priya'],
    );
    if (!done.ok) throw new Error('decide');
    expect(done.value.nominees.map((x) => `${x.personId}:${x.state}`)).toEqual([
      'omar:approved',
      'yuki:declined',
      'priya:approved',
    ]);
  });
});

describe('calibration', () => {
  it('takes only somebody with a report still here as a calibrator', () => {
    const person = (personId: string, managerId: string | null, status = 'active') => ({
      personId,
      managerId,
      status,
    });
    const led = managerIds([
      person('nora', null),
      person('marco', 'nora'),
      person('adam', 'marco'),
      // Left, so whoever led only them leads nobody; and they lead nobody either.
      person('omar', 'priya', 'terminated'),
      person('priya', 'omar'),
    ]);
    expect([...led].toSorted()).toEqual(['marco', 'nora']);
  });

  it('needs a reason for every change', () => {
    const s: CalibrationSession = {
      id: 's',
      name: 'Eng',
      cycleId: 'c1',
      calibrators: ['nora'],
      subjects: ['adam'],
      meetsOn: null,
      state: 'not_started',
      changes: [],
      potentialQuestionId: null,
      at: AT,
    };
    const change = {
      personId: 'adam',
      reviewId: 'r1',
      was: 380,
      now: 420,
      reason: '',
      by: 'nora',
      at: AT,
    };
    expect(changeScore(s, change).ok).toBe(false);
    expect(changeScore(s, { ...change, reason: 'Impact under-weighted' }).ok).toBe(true);
  });
});

describe('the score other modules read', () => {
  const scored = (patch: Partial<Review> = {}): Review =>
    review({
      kind: 'manager',
      status: 'locked',
      submitted: [{ at: AT, answers: {}, scoreHundredths: 380 }] as never,
      ...patch,
    });

  it('is the manager review’s score, and final once the cycle closes', () => {
    expect(ratingOf([review({ kind: 'self' }), scored()], false)).toMatchObject({
      scoreHundredths: 380,
      final: false,
      calibrated: false,
    });
    expect(ratingOf([scored()], true)?.final).toBe(true);
  });

  it('is calibration’s score when calibration changed it, final when the session let go', () => {
    const calibrated = { hundredths: 420, was: 380, reason: 'r', by: 'hr', at: AT, sessionId: 's' };
    expect(ratingOf([scored({ calibrated })], false)).toMatchObject({
      scoreHundredths: 420,
      final: true,
      calibrated: true,
    });
    expect(ratingOf([scored({ calibrated, status: 'in_review' })], false)?.final).toBe(false);
  });

  it('remembers the event that said so, for the next one to supersede', () => {
    const rated = { eventId: 'e1', hundredths: 380, at: AT };
    expect(ratingOf([scored({ rated })], false)).toMatchObject({ final: true, eventId: 'e1' });
  });

  it('is nobody’s without a submitted, scored manager review still in the cycle', () => {
    expect(ratingOf([review({ kind: 'manager' })], true)).toBeNull();
    expect(ratingOf([scored({ detached: { at: AT, keep: null } })], true)).toBeNull();
    expect(
      ratingOf(
        [scored({ submitted: [{ at: AT, answers: {}, scoreHundredths: null }] as never })],
        true,
      ),
    ).toBeNull();
  });
});

describe('feedback', () => {
  describe('who feedback could be for', () => {
    const members = [
      { personId: 'me', managerId: 'boss', status: 'active' },
      { personId: 'boss', managerId: null, status: 'active' },
      { personId: 'peer', managerId: 'boss', status: 'active' },
      { personId: 'gone', managerId: 'boss', status: 'terminated' },
      { personId: 'report', managerId: 'me', status: 'active' },
      { personId: 'far', managerId: 'other', status: 'active' },
      { personId: 'shy', managerId: 'other', status: 'active' },
      { personId: 'asked', managerId: 'other', status: 'active' },
    ];
    const gave = (from: string, to: string, showName: boolean, at = AT) => ({
      from,
      to,
      showName,
      kind: 'feedback' as const,
      undone: false,
      at,
    });
    const got = suggestRecipients({
      me: 'me',
      members,
      feedback: [gave('far', 'me', true), gave('shy', 'me', false)],
      requests: [{ about: 'asked', to: ['me'], answered: [] }],
    });

    it('leads with who was asked for, then who wrote to you, then your own team', () => {
      expect(got.map((s) => s.personId)).toEqual(['asked', 'far', 'report', 'boss', 'peer']);
      expect(got[0]?.why).toEqual(['asked']);
      expect(got[1]?.why).toEqual(['wrote_to_you']);
      expect(got[2]?.why).toEqual(['report']);
    });

    it('never gives away somebody who wrote without their name, nor offers a leaver or yourself', () => {
      const ids = got.map((s) => s.personId);
      expect(ids).not.toContain('shy');
      expect(ids).not.toContain('gone');
      expect(ids).not.toContain('me');
    });

    it('stops suggesting a writer once you have written back', () => {
      const back = suggestRecipients({
        me: 'me',
        members,
        feedback: [
          gave('far', 'me', true, '2026-11-01T09:00:00.000Z'),
          gave('me', 'far', true, '2026-11-02T09:00:00.000Z'),
        ],
        requests: [],
      });
      expect(back.find((s) => s.personId === 'far')?.why).toEqual(['you_wrote']);
    });
  });

  it('offers the audiences the company allows, and praise is always named', () => {
    expect(audiences(DEFAULT_FEEDBACK, false)).toEqual(['recipient_manager', 'manager_only']);
    const praise = checkGive(DEFAULT_FEEDBACK, {
      from: 'a',
      to: 'b',
      praise: true,
      audience: 'everyone',
      showName: false,
    });
    expect(praise.ok && praise.value.showName).toBe(true);
    expect(
      checkGive(DEFAULT_FEEDBACK, {
        from: 'a',
        to: 'a',
        praise: false,
        audience: 'recipient',
        showName: true,
      }).ok,
    ).toBe(false);
  });

  it('can be undone for ten minutes by its writer only', () => {
    const f = { id: 'f', from: 'a', to: 'b', at: AT, undone: false } as Feedback;
    expect(undo(f, 'a', Date.parse(AT) + 9 * 60_000).ok).toBe(true);
    expect(undo(f, 'a', Date.parse(AT) + 11 * 60_000).ok).toBe(false);
    expect(undo(f, 'b', Date.parse(AT)).ok).toBe(false);
  });

  it('keeps manager-only feedback from its recipient', () => {
    const f = {
      id: 'f',
      from: 'a',
      to: 'b',
      audience: 'manager_only',
      showName: true,
      undone: false,
    } as Feedback;
    expect(readerOf(f, { personId: 'b', hr: false, managerOfRecipient: false }).sees).toBe(false);
    expect(readerOf(f, { personId: 'm', hr: false, managerOfRecipient: true }).sees).toBe(true);
  });
});

describe('goals', () => {
  const g: Goal = {
    id: 'g',
    title: 'Latency',
    description: '',
    ownerId: 'adam',
    ownerKind: 'person',
    periodId: 'h2',
    parentId: null,
    weight: 40,
    commitment: 'committed',
    status: 'active',
    keyResults: [
      {
        id: 'k1',
        title: 'p95',
        measure: 'number',
        start: 780,
        target: 400,
        current: 520,
        unit: 'ms',
        weight: null,
        linked: null,
      },
      {
        id: 'k2',
        title: 'Queue',
        measure: 'percentage',
        start: 0,
        target: 100,
        current: 50,
        unit: '%',
        weight: null,
        linked: null,
      },
    ],
    checkIns: [],
    createdAt: AT,
  };

  it('computes progress either direction and averages key results', () => {
    expect(krProgress(must(g.keyResults[0]))).toBe(68);
    expect(progress(g)).toBe(59);
  });

  it('weights the goal score and wants weights to sum to 100', () => {
    expect(checkWeights([{ weight: 40 }, { weight: 30 }]).ok).toBe(false);
    expect(
      goalScore([
        g,
        { ...g, id: 'h', weight: 60, keyResults: [{ ...must(g.keyResults[1]), current: 100 }] },
      ]),
    ).toBe(420);
  });

  it('takes a check-in that moves a key result', () => {
    const c = checkIn(g, {
      at: AT,
      by: 'adam',
      values: { k1: 400 },
      confidence: 'on_track',
      note: null,
    });
    expect(c.ok && progress(c.value)).toBe(75);
  });

  describe('who sees a goal', () => {
    // Adam reports to Marco; Omar is Adam's peer under Marco; Priya reports to Adam.
    const owner = { managerId: 'marco' };
    const reader = (personId: string, managerId: string | null, org: string[] = []) => ({
      personId,
      managerId,
      hr: false,
      org: new Set(org),
    });
    const adam = reader('adam', 'marco');
    const marco = reader('marco', 'ceo', ['adam', 'omar', 'priya']);
    const omar = reader('omar', 'marco');
    const priya = reader('priya', 'adam');
    const stranger = reader('zoe', 'someone');

    it('is private until made public: the owner, their managers and HR', () => {
      expect(visibilityOf(g)).toBe('owner');
      for (const r of [adam, marco, { ...stranger, hr: true }])
        expect(canSeeGoal(g, r, owner), r.personId).toBe(true);
      for (const r of [omar, priya, stranger])
        expect(canSeeGoal(g, r, owner), r.personId).toBe(false);
    });

    it('shows a team goal to the owner’s peers and reports too', () => {
      const team = { ...g, visibility: 'team' as const };
      expect([omar, priya, stranger].map((r) => canSeeGoal(team, r, owner))).toEqual([
        true,
        true,
        false,
      ]);
    });

    it('shows a public goal to everyone, and a company goal is public unless HR says otherwise', () => {
      expect(canSeeGoal({ ...g, visibility: 'everyone' }, stranger, owner)).toBe(true);
      const company = { ...g, ownerKind: 'company' as const, ownerId: null };
      expect(visibilityOf(company)).toBe('everyone');
      expect(canSeeGoal(company, stranger, null)).toBe(true);
    });
  });
});

describe('learning', () => {
  const item: LearningItem = {
    id: 'i',
    title: 'Incident command',
    kind: 'session',
    provider: 'Acme',
    minutes: 90,
    parts: [],
    acknowledgement: null,
    quiz: null,
    recursMonths: null,
    certificateYears: 3,
    sessions: [{ id: 's', start: AT, end: AT, place: 'Retiro', online: null, qr: 'code-1' }],
    skills: [],
    url: null,
    createdAt: AT,
  };
  const a: Assignment = {
    id: 'a',
    itemId: 'i',
    personId: 'adam',
    by: 'ada',
    why: 'Required',
    due: null,
    cycleId: null,
    done: [],
    acknowledgedAt: null,
    quiz: null,
    attendance: [],
    completedAt: null,
    expiresOn: null,
    at: AT,
  };

  it('completes a session on a scan of its code, with the certificate’s expiry', () => {
    expect(scan(a, item, 'wrong', AT).ok).toBe(false);
    const s = scan(a, item, 'code-1', AT);
    expect(s.ok && s.value.completedAt).toBe(AT);
    expect(s.ok && s.value.expiresOn).toBe('2029-11-16');
    expect(complete(a, item, AT).completedAt).toBeNull();
  });
});

describe('automations', () => {
  it('lists calendar starts from a month', () => {
    expect(
      calendarStarts(
        { kind: 'calendar', every: 'half', startMonth: 1, leadDays: 14 },
        day('2026-10-17'),
        2,
      ),
    ).toEqual(['2027-01-01', '2027-07-01']);
  });

  it('groups probation reviews by week: 3 months after the start, twice', () => {
    const t = {
      kind: 'event',
      event: 'hired',
      offsetDays: 90,
      repeatDays: 90,
      times: 2,
      group: 'week',
      leadDays: 14,
    } as const;
    const g = groups(t, [
      { personId: 'mei', on: day('2026-07-13') },
      { personId: 'yuki', on: day('2026-07-15') },
    ]);
    expect(g.map((x) => [x.start, x.people.length])).toEqual([
      ['2026-10-05', 1],
      ['2026-10-12', 1],
      ['2027-01-04', 1],
      ['2027-01-11', 1],
    ]);
    expect(weekOf(day('2026-10-14'))).toBe('2026-10-12');
    expect(isoWeek(day('2026-10-14'))).toBe(42);
  });

  it('starts every month from a day of its own', () => {
    expect(
      calendarStarts(
        { kind: 'calendar', every: 'month', startMonth: 1, leadDays: 7, anchor: day('2026-11-15') },
        day('2026-12-19'),
        3,
      ),
    ).toEqual(['2027-01-15', '2027-02-15', '2027-03-15']);
  });

  it('repeats for as long as the person is here when no number of times is set', () => {
    const t = {
      kind: 'event',
      event: 'attached',
      offsetDays: 0,
      repeatDays: 90,
      times: 0,
      group: 'person',
      leadDays: 0,
    } as const;
    expect(eventDates(t, day('2026-01-01'), day('2026-08-01'))).toEqual([
      '2026-01-01',
      '2026-04-01',
      '2026-06-30',
    ]);
    // A number of times still ends it.
    expect(eventDates({ ...t, times: 2 }, day('2026-01-01'), day('2030-01-01'))).toHaveLength(2);
  });

  describe('who a rule covers', () => {
    const member = (personId: string, department: string, status = 'active') => ({
      personId,
      status,
      department,
      managerPersonId: null,
      title: null,
      hiredOn: null,
      legalEntityId: null,
      locationId: null,
    });
    const choice = (personId: string) => ({ personId, reason: null, by: 'hr', at: AT });
    const sales: Audience = {
      filter: [{ field: 'department', value: 'Sales' }],
      attached: [],
      excluded: [],
      membership: 'follow',
      roster: [],
      declined: [],
    };
    const before = [member('ana', 'Sales'), member('ben', 'Sales'), member('cho', 'Design')];
    const after = [...before, member('dev', 'Sales')];

    it('follows the filter: whoever matches at each run is in', () => {
      expect(audienceOf(sales, before)).toEqual({ in: ['ana', 'ben'], waiting: [] });
      expect(audienceOf(sales, after).in).toEqual(['ana', 'ben', 'dev']);
    });

    it('keeps to the people matched when it was fixed', () => {
      const fixed = freeze({ ...sales, membership: 'fixed' }, before);
      expect(fixed.roster).toEqual(['ana', 'ben']);
      expect(audienceOf(fixed, after)).toEqual({ in: ['ana', 'ben'], waiting: [] });
    });

    it('asks before a new match joins, once', () => {
      const ask = freeze({ ...sales, membership: 'ask' }, before);
      expect(audienceOf(ask, after)).toEqual({ in: ['ana', 'ben'], waiting: ['dev'] });
      expect(audienceOf(admit(ask, ['dev']), after)).toEqual({
        in: ['ana', 'ben', 'dev'],
        waiting: [],
      });
      expect(audienceOf(decline(ask, ['dev']), after)).toEqual({ in: ['ana', 'ben'], waiting: [] });
    });

    it('attaches anybody by hand, leaves out the excluded, and drops leavers', () => {
      const a = freeze(
        { ...sales, membership: 'fixed', attached: [choice('cho')], excluded: [choice('ben')] },
        before,
      );
      expect(audienceOf(a, before).in).toEqual(['ana', 'cho']);
      const left = before.map((m) => (m.personId === 'ana' ? { ...m, status: 'terminated' } : m));
      expect(audienceOf(a, left).in).toEqual(['cho']);
    });

    it('with no filter covers only the people attached to it', () => {
      expect(audienceOf({ ...sales, filter: [], attached: [choice('cho')] }, before).in).toEqual([
        'cho',
      ]);
    });
  });

  it('repeats a whole cycle: every date becomes days from the start', () => {
    const made = draftCycle({
      id: 'c1',
      name: 'H2 review',
      owner: 'hr',
      ownerName: 'HR',
      start: day('2026-07-01'),
      zone: 'Europe/Madrid',
      at: AT,
      templates: {},
    });
    const first = {
      ...made,
      description: 'Twice a year',
      activities: {
        ...made.activities,
        self: { ...made.activities.self, due: { kind: 'exact' as const, date: day('2026-07-11') } },
      },
      visibility: {
        ...made.visibility,
        release: { mode: 'hr_date' as const, date: day('2026-08-15') },
      },
    };
    const b = blueprintOf(first);
    expect(b.activities.self.due).toEqual({ kind: 'relative', days: 10, from: 'start' });
    expect(b.visibility.release.days).toBe(45);
    const next = fromBlueprint(
      { ...made, id: 'c2', start: { ...made.start, date: day('2027-01-01') } },
      b,
    );
    expect(next.description).toBe('Twice a year');
    expect(next.visibility.release.date).toBe('2027-02-15');
    expect(next.period).toEqual({ from: '2026-07-01', to: '2026-12-31' });
  });

  it('makes a repeating cycle again one step after its own start, never the cycle itself', () => {
    const t = repeatTrigger(day('2026-07-15'), { every: 'half', leadDays: 21 });
    expect(t).toEqual({
      kind: 'calendar',
      every: 'half',
      startMonth: 1,
      leadDays: 21,
      anchor: '2027-01-15',
    });
    // The rule's first cycle is the next one: the cycle it came from is not made twice.
    expect(calendarStarts(t, day('2026-07-15'), 2)).toEqual(['2027-01-15', '2027-07-15']);
    // A day its month lacks falls on the month's last.
    expect(repeatTrigger(day('2026-01-31'), { every: 'month', leadDays: 0 }).anchor).toBe(
      '2026-02-28',
    );
  });

  it('stops after a number of runs or on a date', () => {
    expect(stillRuns(undefined, 9, day('2030-01-01'))).toBe(true);
    expect(stillRuns({ kind: 'after', runs: 2 }, 1, day('2027-01-01'))).toBe(true);
    expect(stillRuns({ kind: 'after', runs: 2 }, 2, day('2027-01-01'))).toBe(false);
    expect(stillRuns({ kind: 'on', date: day('2027-06-30') }, 5, day('2027-06-30'))).toBe(true);
    expect(stillRuns({ kind: 'on', date: day('2027-06-30') }, 5, day('2027-07-01'))).toBe(false);
  });
});

describe('sentiment', () => {
  it('weighs labels by sentence length onto 0–100', () => {
    expect(position([])).toBeNull();
    expect(position([{ sentence: 'Great work on the migration.', label: 2 }])).toBe(100);
    expect(
      position([
        { sentence: 'Good.', label: 1 },
        { sentence: 'Late.', label: -1 },
      ]),
    ).toBe(50);
  });
});

describe('retention', () => {
  const rule = { reviewsYears: 3, feedbackYears: 1, notesYears: 1, learningYears: 2, aiYears: 1 };
  const day = (d: string) => d as CalendarDate;

  it('counts each kind’s years from the last working day, and a leaver’s own notes 30 days', () => {
    expect(dueOn(day('2024-02-29'), 'reviews', rule)).toBe('2027-03-01');
    expect(dueOn(day('2025-03-31'), 'feedback', rule)).toBe('2026-03-31');
    expect(ownNotesDueOn(day('2026-09-15'))).toBe('2026-10-15');
  });

  it('is due once the day comes, never for a leaver on hold or without a date', () => {
    const leavers = [
      { personId: 'gone', leftOn: day('2025-06-30') },
      { personId: 'held', leftOn: day('2020-01-01') },
      { personId: 'undated', leftOn: null },
      { personId: 'recent', leftOn: day('2026-10-01') },
    ];
    expect(dueNow(leavers, new Set(['held']), rule, day('2026-10-17'))).toEqual([
      {
        personId: 'gone',
        leftOn: '2025-06-30',
        kinds: ['feedback', 'notes', 'ai'],
        ownNotes: true,
      },
    ]);
  });
});

describe('a webhook endpoint', () => {
  const T0 = new Date('2026-10-17T10:00:00.000Z');
  const at = (ms: number) => new Date(T0.getTime() + ms);
  const endpoint: WebhookEndpoint = {
    id: 'w',
    url: 'https://hooks.example.com/kithena',
    events: ['performance.review.released'],
    version: 1,
    previous: null,
    createdAt: T0.toISOString(),
    disabled: null,
    cursor: { at: T0.toISOString(), id: '00000000-0000-0000-0000-000000000000' },
    failing: null,
    last: null,
  };
  const sent = (status: number) => ({
    eventId: 'e1',
    writtenAt: '2026-10-17T10:00:05.000Z',
    status,
  });

  it('takes what it subscribes to, or everything for *', () => {
    expect(subscribes(endpoint, 'performance.review.released')).toBe(true);
    expect(subscribes(endpoint, 'performance.goal.checked_in')).toBe(false);
    expect(subscribes({ events: ['*'] }, 'performance.goal.checked_in')).toBe(true);
  });

  it('moves on past a delivered event, and waits out a failed one before anything after it', () => {
    expect(afterSend(endpoint, sent(204), T0).cursor.id).toBe('e1');
    const failed = afterSend(endpoint, sent(500), T0);
    expect(failed.cursor.id).not.toBe('e1');
    expect(failed.failing).toMatchObject({ attempts: 1, retryAt: '2026-10-17T10:00:30.000Z' });
    expect(ready(failed, at(10_000))).toBe(false);
    expect(ready(failed, at(30_000))).toBe(true);
    expect(afterSend(failed, sent(200), at(30_000)).failing).toBeNull();
  });

  it('is turned off after 24 hours of failures, saying why', () => {
    const failing = afterSend(endpoint, sent(503), T0);
    const off = afterSend(failing, sent(0), at(24 * 60 * 60 * 1000));
    expect(off.disabled?.why).toContain('24 hours');
    expect(ready(off, at(25 * 60 * 60 * 1000))).toBe(false);
  });

  it('signs with the old secret too for a day after a rotation', () => {
    const next = rotated(endpoint, T0);
    expect(liveVersions(next, at(60_000))).toEqual([2, 1]);
    expect(liveVersions(next, at(25 * 60 * 60 * 1000))).toEqual([2]);
  });
});

describe('a session’s calendar invitation', () => {
  const base = {
    uid: 's1@performance.kithena.com',
    sequence: 1,
    method: 'REQUEST' as const,
    start: '2026-11-03T09:00:00.000Z',
    end: '2026-11-03T10:30:00.000Z',
    title: 'Giving feedback, well',
    description: 'Bring one example; we practise, in pairs.',
    location: 'Room 4, Madrid',
    url: null,
    organizer: { name: 'Acme', email: 'no-reply@kithena.com' },
    attendee: { name: 'Ada Lovelace', email: 'ada@acme.example' },
    stamp: '2026-10-17T08:00:00.000Z',
  };

  it('is one event a calendar can add, with times in UTC and text escaped', () => {
    const ics = invitation(base);
    expect(ics).toContain('METHOD:REQUEST\r\n');
    expect(ics).toContain('DTSTART:20261103T090000Z');
    expect(ics).toContain('DESCRIPTION:Bring one example\\; we practise\\, in pairs.');
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(ics.split('\r\n').every((l) => new TextEncoder().encode(l).length <= 75)).toBe(true);
  });

  it('cancels the same event, by its UID', () => {
    const ics = invitation({ ...base, method: 'CANCEL', sequence: 2 });
    expect(ics).toContain('UID:s1@performance.kithena.com');
    expect(ics).toContain('STATUS:CANCELLED');
    expect(ics).toContain('SEQUENCE:2');
  });

  it('folds a long line rather than letting a calendar cut it', () => {
    const ics = invitation({ ...base, description: 'x'.repeat(200) });
    expect(ics).toContain('\r\n x');
  });
});

describe('a manager change (§8.8)', () => {
  it('keeps a submitted manager review beside the new manager’s', () => {
    expect(onManagerChange(review({ status: 'locked' }), 'priya')).toBe('keep');
  });

  it('removes one not started', () => {
    expect(onManagerChange(review({ status: 'not_started' }), 'priya')).toBe('remove');
    expect(onManagerChange(review({ status: 'not_started' }), null)).toBe('remove');
  });

  it('leaves one in progress with its writer, never to be submitted', () => {
    expect(onManagerChange(review({ status: 'in_progress' }), 'priya')).toBe('outdate');
  });

  it('touches nothing else: the new manager’s own, another kind, one already gone', () => {
    expect(onManagerChange(review({ authorId: 'priya' }), 'priya')).toBe('keep');
    expect(onManagerChange(review({ kind: 'self', authorId: 'adam' }), 'priya')).toBe('keep');
    expect(onManagerChange(review({ status: 'cancelled' }), 'priya')).toBe('keep');
    expect(
      onManagerChange(
        review({ status: 'in_progress', detached: { at: 'x', keep: null } }),
        'priya',
      ),
    ).toBe('keep');
  });

  it('refuses a submission from someone who is no longer the manager', () => {
    const done = submit(
      review({ status: 'in_progress', formerManager: { at: '2026-11-02T09:00:00Z', to: 'priya' } }),
      '2026-11-03T09:00:00Z',
      null,
    );
    expect(done.ok ? null : done.error.code).toBe('NOT_THE_MANAGER');
  });
});

describe('who a rule leaves out (§16.1)', () => {
  const today = '2026-12-01' as CalendarDate;
  const on = { status: 'active', probationEnd: null, inCycle: false };
  it('leaves out only what the rule names', () => {
    const away = { ...on, status: 'on_leave' };
    const busy = { ...on, inCycle: true };
    const new_ = { ...on, probationEnd: '2027-01-15' as CalendarDate };
    expect(leftOut([], away, today) || leftOut([], busy, today) || leftOut([], new_, today)).toBe(
      false,
    );
    expect(leftOut(['on_leave'], away, today)).toBe(true);
    expect(leftOut(['in_review'], busy, today)).toBe(true);
    expect(leftOut(['probation'], new_, today)).toBe(true);
    expect(leftOut(['on_leave', 'in_review', 'probation'], on, today)).toBe(false);
  });
  it('probation that has ended is no longer probation', () => {
    expect(leftOut(['probation'], { ...on, probationEnd: today }, today)).toBe(false);
  });
});
