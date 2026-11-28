// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FOUND_EVENT, WORKING_EVENT } from '../lib/ask-event';

/*
 * Ask Kithena, shut until somebody opens it: what arrives meanwhile is counted
 * on the launcher, and Kithena working on the page is said at the window's foot.
 */

const { saveOwnSection } = vi.hoisted(() => ({
  saveOwnSection: vi.fn(() => Promise.resolve({ ok: true as const, findings: [] })),
}));
vi.mock('next/navigation', () => ({ usePathname: () => '/documents/all' }));
vi.mock('../app/assistant/actions', () => ({ askAssistant: vi.fn() }));
vi.mock('../app/(app)/inbox/actions', () => ({ askInbox: vi.fn(), nudgeItem: vi.fn() }));
vi.mock('../app/(app)/people/actions', () => ({ saveOwnSection }));

const { Assistant } = await import('./assistant');

beforeEach(() => {
  // The window's code is fetched once the page is warm: not this test's business.
  vi.stubGlobal(
    'PerformanceObserver',
    class {
      observe(): void {}
      disconnect(): void {}
    },
  );
  vi.spyOn(performance, 'getEntriesByName').mockReturnValue([]);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const tell = (name: string, detail: unknown): void => {
  act(() => {
    window.dispatchEvent(new CustomEvent(name, { detail }));
  });
};

const FOUND = {
  found: [
    {
      key: 'national_id',
      label: 'National ID',
      value: 'X1234567',
      page: 1,
      title: 'Passport',
      asked: true,
    },
  ],
  missing: ['Date of birth'],
};

describe('Ask Kithena', () => {
  it('says what Kithena is doing for the page and why, as it moves on, and stops when it does', () => {
    render(<Assistant />);
    expect(screen.queryByRole('status')).toBeNull();
    tell(WORKING_EVENT, {
      id: 'documents',
      what: 'Reading your 4 documents',
      why: 'Your record is missing National ID',
    });
    const status = screen.getByRole('status');
    expect(status.textContent).toBe('Reading your 4 documentsYour record is missing National ID');
    // The next step replaces the last; one line, whoever is working.
    tell(WORKING_EVENT, { id: 'documents', what: 'Checking what it found' });
    expect(screen.getByRole('status').textContent).toBe('Checking what it found');
    tell(WORKING_EVENT, { id: 'documents', what: null });
    expect(screen.queryByRole('status')).toBeNull();
  });

  it('stays shut when Kithena finds something, counts it, and clears the count once opened', async () => {
    render(<Assistant />);
    expect(screen.getByRole('button', { name: 'Ask Kithena' })).toBeTruthy();
    tell(FOUND_EVENT, FOUND);
    // Shut still: the answer waits behind the count.
    expect(screen.queryByRole('textbox')).toBeNull();
    const launcher = screen.getByRole('button', { name: 'Ask Kithena, 1 new answer' });
    expect(launcher.textContent).toBe('1');

    fireEvent.click(launcher);
    expect(await screen.findByText('National ID')).toBeTruthy();
    expect(screen.getByText('X1234567 · Passport, p. 1')).toBeTruthy();
    expect(screen.getByText('Not in your documents: Date of birth.')).toBeTruthy();

    // Saved from here, what is ticked.
    fireEvent.click(screen.getByRole('button', { name: 'Save 1 to your record' }));
    expect(saveOwnSection).toHaveBeenCalledWith('', { national_id: 'X1234567' });
    expect(await screen.findByText('Saved to your record.')).toBeTruthy();

    // Read: folded away again, the launcher counts nothing.
    fireEvent.keyDown(screen.getByRole('textbox'), { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Ask Kithena' }).textContent).toBe('');
  });
});
