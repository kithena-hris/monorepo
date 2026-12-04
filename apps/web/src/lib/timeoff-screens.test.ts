import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const timeOff = vi.fn();
vi.mock('./people', () => ({ timeOff }));
const { loadScreen } = await import('./timeoff-screens');

/**
 * The employee's screens' reads (TOF-062 to TOF-067): what each asks Time
 * Off for, from the address, and what it does with a refusal.
 */

type Answer = { ok: true; data: unknown } | { ok: false; code: string; message: string };
/** Time Off as a table of answers by operation; anything else answers nothing useful. */
function answering(answers: Record<string, (variables: Record<string, unknown>) => Answer>): void {
  timeOff.mockImplementation((name: string, variables: Record<string, unknown> = {}) =>
    Promise.resolve(
      answers[name]?.(variables) ?? { ok: false, code: 'UNAVAILABLE', message: 'not here' },
    ),
  );
}
const asked = (name: string): Record<string, unknown>[] =>
  timeOff.mock.calls.filter(([n]) => n === name).map(([, v]) => v as Record<string, unknown>);

beforeEach(() => {
  timeOff.mockReset();
  vi.useFakeTimers({ now: Date.parse('2026-10-01T10:33:00.000Z'), toFake: ['Date'] });
});

describe('describe it', () => {
  it('asks Time Off to read the sentence, with what the person changed and nothing it cannot read', async () => {
    answering({ TimeOffDescribe: () => ({ ok: true, data: { options: [] } }) });
    const load = await loadScreen('DescribeRequest', {
      params: {},
      search: {
        q: 'a week in October',
        days: '10',
        month: 'none',
        holiday: '0',
        team: 'x',
        type: '',
      },
    });
    expect(asked('TimeOffDescribe')).toEqual([
      { sentence: 'a week in October', days: 10, month: '', nextToHoliday: false },
    ]);
    expect(load).toMatchObject({
      status: 'ready',
      data: { options: [], overview: null, today: '2026-10-01' },
    });
  });
});

describe('a policy in plain words', () => {
  it('asks Time Off to read the text with what HR answered or changed, leaving out what it cannot take', async () => {
    answering({ TimeOffPolicyRead: () => ({ ok: true, data: { rules: [] } }) });
    await loadScreen('DescribePolicy', {
      params: {},
      search: {
        text: 'Everyone gets 28 days a year.',
        type: 'vacation',
        days: 'calendar',
        earning: 'sometimes',
        carry: '5',
        negative: 'lots',
        probation: '3',
      },
    });
    expect(asked('TimeOffPolicyRead')).toEqual([
      {
        text: 'Everyone gets 28 days a year.',
        leaveTypeKey: 'vacation',
        dayKind: 'calendar',
        carryOver: '5',
        probationMonths: 3,
      },
    ]);
  });
});

describe('the request panel', () => {
  it('asks the preview for what the address says, and the team’s month on show', async () => {
    answering({ TimeOffRequestPanel: () => ({ ok: true, data: { leaveTypes: [], preview: {} } }) });
    const load = await loadScreen('RequestTimeOff', {
      params: {},
      search: { type: 'vacation', from: '2026-10-19', to: '2026-10-23', half: '1' },
    });
    expect(asked('TimeOffRequestPanel')).toEqual([
      { leaveTypeKey: 'vacation', from: '2026-10-19', to: '2026-10-23', endsHalfDay: true },
    ]);
    expect(asked('TimeOffCalendarMonth')).toEqual([{ month: '2026-10', scope: 'team' }]);
    expect(load).toMatchObject({
      status: 'ready',
      data: {
        asked: {
          type: 'vacation',
          from: '2026-10-19',
          to: '2026-10-23',
          half: true,
          step: null,
          month: '2026-10',
        },
        overview: null,
        team: null,
        problem: null,
      },
    });
  });

  it('draws the panel without dates Time Off refuses, and says why', async () => {
    answering({
      TimeOffRequestPanel: (v) =>
        'from' in v
          ? { ok: false, code: 'INVALID_PERIOD', message: 'Leave cannot end before it starts' }
          : { ok: true, data: { leaveTypes: [{ key: 'vacation' }], preview: null } },
    });
    const load = await loadScreen('RequestTimeOff', {
      params: {},
      search: { type: 'vacation', from: '2026-10-23', to: '2026-10-19', month: 'nonsense' },
    });
    expect(load).toMatchObject({
      status: 'ready',
      data: {
        preview: null,
        problem: 'Leave cannot end before it starts',
        asked: { month: '2026-10' },
      },
    });
  });
});

describe('my requests', () => {
  it('reads the view the address names, and the first request in full', async () => {
    answering({
      TimeOffMyRequests: () => ({
        ok: true,
        data: { items: [{ requestId: 'r1' }, { requestId: 'r2' }] },
      }),
      TimeOffRequest: (v) => ({ ok: true, data: { request: { requestId: v['requestId'] } } }),
    });
    const load = await loadScreen('MyRequests', { params: {}, search: { show: 'past' } });
    expect(asked('TimeOffMyRequests')).toEqual([{ tab: 'past' }]);
    expect(load).toMatchObject({
      status: 'ready',
      data: { tab: 'past', selected: { request: { requestId: 'r1' } }, single: false },
    });
  });

  it('puts a request at its own address beside the tab it belongs to; someone else’s alone', async () => {
    const request = { requestId: 'r9', status: 'approved', span: { to: '2026-11-12' } };
    answering({
      TimeOffRequest: () => ({ ok: true, data: { mine: true, request } }),
      TimeOffMyRequests: () => ({ ok: true, data: { items: [request] } }),
    });
    expect(await loadScreen('RequestDetail', { params: { id: 'r9' }, search: {} })).toMatchObject({
      status: 'ready',
      data: { tab: 'upcoming', items: [request], single: true },
    });
    answering({ TimeOffRequest: () => ({ ok: true, data: { mine: false, request } }) });
    expect(await loadScreen('RequestDetail', { params: { id: 'r9' }, search: {} })).toMatchObject({
      data: { items: [], single: true },
    });
  });
});

describe('holidays', () => {
  it('reads the year in the address, this year for one it cannot read, with the years beside it', async () => {
    const bridges = [{ from: '2026-12-07', to: '2026-12-07', used: 1 }];
    answering({
      TimeOffHolidays: (variables) => ({
        ok: true,
        data: {
          year: (variables as { year: number }).year,
          holidays: [{ date: '2026-12-08', name: 'Inmaculada Concepción', layer: 'national' }],
          bridges,
        },
      }),
    });
    const load = await loadScreen('Holidays', { params: { year: 'soon' }, search: {} });
    // Last year, this one and the next in one answer: the screen moves between them itself.
    expect(asked('TimeOffHolidays')).toEqual([{ year: 2025 }, { year: 2026 }, { year: 2027 }]);
    expect(load).toMatchObject({
      status: 'ready',
      data: { year: 2026, bridges, years: [{ year: 2025 }, { year: 2026 }, { year: 2027 }] },
    });
  });
});

describe('HR’s attendance pages (TOF-095 onwards)', () => {
  it('asks for the month in the address, this month without one, and says when it was not one', async () => {
    answering({ TimeOffAttendanceExceptions: () => ({ ok: true, data: { items: [] } }) });
    await loadScreen('Exceptions', {
      params: {},
      search: { month: '2026-02', kind: 'short_rest' },
    });
    const odd = await loadScreen('Exceptions', { params: {}, search: { month: 'soon' } });
    expect(asked('TimeOffAttendanceExceptions')).toEqual([
      { from: '2026-02-01', to: '2026-02-28' },
      { from: '2026-10-01', to: '2026-10-31' },
    ]);
    expect(odd).toMatchObject({
      status: 'ready',
      data: { month: '2026-10', kind: null },
      notice: '“soon” is not a month',
    });
  });

  it('counts every kind of exception, and sends a page of the open kind’s people', async () => {
    const item = (kind: string, personId: string, minutes: number | null = null) => ({
      kind,
      personId,
      minutes,
    });
    const many = Array.from({ length: 60 }, (_, i) => item('short_rest', `p${String(i)}`, 600));
    answering({
      TimeOffAttendanceExceptions: () => ({
        ok: true,
        data: {
          items: [...many, item('overtime_waiting', 'p1', 30), item('overtime_waiting', 'p1', 45)],
        },
      }),
    });
    const first = await loadScreen('Exceptions', { params: {}, search: {} });
    expect(first).toMatchObject({
      status: 'ready',
      data: {
        kind: 'short_rest',
        kinds: [
          { kind: 'missed_clock_out', count: 0, people: 0, minutes: 0 },
          { kind: 'short_rest', count: 60, people: 60, minutes: 36000 },
          { kind: 'overtime_waiting', count: 2, people: 1, minutes: 75 },
          { kind: 'worked_on_holiday', count: 0, people: 0, minutes: 0 },
        ],
      },
    });
    expect((first as { data: { items: unknown[] } }).data.items).toHaveLength(50);
    const more = await loadScreen('Exceptions', { params: {}, search: { shown: '100' } });
    expect((more as { data: { items: unknown[] } }).data.items).toHaveLength(60);
    const asked = await loadScreen('Exceptions', {
      params: {},
      search: { kind: 'overtime_waiting' },
    });
    expect(asked).toMatchObject({ data: { kind: 'overtime_waiting', items: [{}, {}] } });
  });

  it('sends the insights’ people counted, and a page of those who would lose days', async () => {
    const person = (n: number, loses: string) => ({
      personId: `p${String(n)}`,
      left: '2.000',
      losesAtYearEnd: loses,
    });
    answering({
      TimeOffInsights: () => ({
        ok: true,
        data: {
          points: [{ kind: 'no_break', personIds: ['p1', 'p2'] }],
          people: [
            person(1, '1.000'),
            person(2, '0.000'),
            ...Array.from({ length: 60 }, (_, i) => person(i + 3, '3.000')),
          ],
        },
      }),
    });
    const load = await loadScreen('Insights', { params: {}, search: { point: 'no_break' } });
    const data = (load as { data: Record<string, unknown> }).data;
    expect(data).toMatchObject({
      headcount: 62,
      unbooked: '124.000',
      losingCount: 61,
      points: [{ kind: 'no_break', people: 2 }],
      behind: [{ personId: 'p1' }, { personId: 'p2' }],
    });
    expect(data['people']).toBeUndefined();
    expect(data['losing']).toHaveLength(50);
    expect((data['losing'] as { personId: string }[]).at(-1)?.personId).toBe('p52');
  });

  it('reads the insights and the point from the address, and the nudge only when open', async () => {
    answering({
      TimeOffInsights: () => ({ ok: true, data: { points: [], people: [] } }),
      TimeOffNudge: () => ({ ok: true, data: { recipients: [] } }),
    });
    const load = await loadScreen(
      'Insights',
      { params: {}, search: { point: 'no_break' } },
      '/time-off/insights',
    );
    expect(load).toMatchObject({ status: 'ready', data: { point: 'no_break', nudge: null } });
    const open = await loadScreen(
      'Insights',
      { params: {}, search: { point: 'no_break', nudge: 'no_break', bridge: '0', losing: '1' } },
      '/time-off/insights',
    );
    expect(asked('TimeOffNudge')).toEqual([{ balance: true, bridge: false, losing: true }]);
    expect(open).toMatchObject({
      status: 'ready',
      data: {
        point: 'no_break',
        nudge: { recipients: [], include: { balance: true, bridge: false, losing: true } },
      },
    });
  });

  it('opens the pay period on last month, the one month end closes', async () => {
    answering({ TimeOffPayPeriod: () => ({ ok: true, data: { teams: [] } }) });
    const load = await loadScreen('PayPeriod', { params: {}, search: {} });
    expect(asked('TimeOffPayPeriod')).toEqual([{ month: '2026-09' }]);
    expect(load).toMatchObject({
      status: 'ready',
      data: { month: '2026-09', today: '2026-10-01' },
    });
  });
});
