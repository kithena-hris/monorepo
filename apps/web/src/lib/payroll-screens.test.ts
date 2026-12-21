import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));
const payroll = vi.fn();
vi.mock('./people', () => ({ payroll }));
const { loadPage, loadScreen } = await import('./payroll-screens');

/**
 * Where a list's rows start. The shell's shared area hands every loader the
 * route's path as a third argument; a path is not a place in a list.
 */

beforeEach(() => {
  vi.resetAllMocks();
  payroll.mockResolvedValue({ ok: true, data: {} });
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
