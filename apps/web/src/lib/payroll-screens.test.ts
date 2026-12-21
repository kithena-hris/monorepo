import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const payroll = vi.fn();
const people = vi.fn();
vi.mock('./people', () => ({ payroll, people }));
const { loadPage, loadScreen } = await import('./payroll-screens');

/**
 * Where a list's rows start. The shell's shared area hands every loader the
 * route's path as a third argument; a path is not a place in a list.
 */

beforeEach(() => {
  vi.resetAllMocks();
  payroll.mockResolvedValue({ ok: true, data: {} });
  people.mockResolvedValue({ ok: false, code: 'NOT_ENTITLED', message: '' });
});

describe('a pay run', () => {
  it('starts at the first row however the shell calls its loader', async () => {
    const load = loadScreen as (...args: unknown[]) => Promise<unknown>;
    await load('Run', { params: { month: '2026-12' }, search: {} }, '/payroll/runs/2026-12');
    expect(payroll).toHaveBeenCalledWith(
      'PayrollRun',
      expect.objectContaining({ month: '2026-12', after: null }),
    );
  });

  it('asks for the rows after a place when a reader scrolls', async () => {
    await loadPage('Employees', { params: {}, search: { group: 'department' } }, '100');
    expect(payroll).toHaveBeenCalledWith(
      'PayrollEmployees',
      expect.objectContaining({ group: 'department', after: '100' }),
    );
  });
});

describe('the faces of the people a screen names', () => {
  const rows = {
    groups: [
      {
        rows: [
          { personId: 'a', name: 'Ada' },
          { personId: 'b', name: 'Ben' },
        ],
      },
    ],
    next: null,
  };

  it('are People’s, on everybody it has one for', async () => {
    payroll.mockResolvedValue({ ok: true, data: rows });
    people.mockResolvedValue({
      ok: true,
      data: {
        people: [
          { personId: 'a', avatarUrl: '/people/photos/a?v=1' },
          { personId: 'b', avatarUrl: null },
        ],
      },
    });
    const load = await loadPage('Employees', { params: {}, search: {} }, null);
    expect(people).toHaveBeenCalledWith('Names', { personIds: ['a', 'b'] });
    expect(load).toEqual({
      status: 'ready',
      data: {
        groups: [
          {
            rows: [
              { personId: 'a', name: 'Ada', photo: '/people/photos/a?v=1' },
              { personId: 'b', name: 'Ben' },
            ],
          },
        ],
        next: null,
      },
    });
  });

  it('are left out where People does not answer: the screen is Payroll’s own', async () => {
    payroll.mockResolvedValue({ ok: true, data: rows });
    const load = await loadPage('Employees', { params: {}, search: {} }, null);
    expect(load).toEqual({ status: 'ready', data: rows });
  });

  it('name the people the overview lists before the many it only counts', async () => {
    const row = (i: number, deltaMinor = 0) => ({
      personId: `p${String(i)}`,
      name: `Person ${String(i)}`,
      change: { deltaMinor },
    });
    const many = Array.from({ length: 150 }, (_, i) => row(i));
    payroll.mockResolvedValue({
      ok: true,
      // The biggest mover is the last of them, and a joiner comes after 300 others.
      data: {
        attention: many,
        movers: [...many, row(200, -900)],
        joiners: [row(300)],
        leavers: [],
      },
    });
    await loadPage('Overview', { params: {}, search: {} }, null);
    const asked = (people.mock.calls[0]?.[1] as { personIds: string[] } | undefined)?.personIds;
    expect(asked).toHaveLength(100);
    expect(asked).toContain('p200');
    expect(asked).toContain('p300');
  });

  it('name the settings’ preparers and approvers before a list too long for one ask', async () => {
    const everybody = Array.from({ length: 150 }, (_, i) => ({
      personId: `p${String(i)}`,
      name: `Person ${String(i)}`,
    }));
    payroll.mockResolvedValue({
      ok: true,
      data: { settings: { preparers: ['p149'], approvers: ['p140'] }, people: everybody },
    });
    await loadPage('Settings', { params: {}, search: {} }, null);
    const asked = (people.mock.calls[0]?.[1] as { personIds: string[] } | undefined)?.personIds;
    expect(asked).toHaveLength(100);
    expect(asked?.slice(0, 3)).toEqual(['p149', 'p140', 'p0']);
  });
});
