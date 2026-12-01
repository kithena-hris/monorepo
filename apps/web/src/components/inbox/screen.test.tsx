// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { InboxItem } from '@kithena/contracts';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { WORKING_EVENT, type WorkingDetail } from '../../lib/ask-event';
import { countsOf, EMPTY_STATE, shape } from '../../lib/inbox/model';

/*
 * The Inbox as a work queue: like work under one heading, a long pile folded,
 * and a pile of hires cleared with Kithena, which says how far along it is at
 * the window's foot.
 */

const actions = vi.hoisted(() => ({
  markRead: vi.fn(() => Promise.resolve({ ok: true })),
  markAllRead: vi.fn(() => Promise.resolve({ ok: true })),
  moveToDone: vi.fn(() => Promise.resolve({ ok: true })),
  decideTimeOffMany: vi.fn(),
  delegation: vi.fn(),
  handOver: vi.fn(),
  planInvitations: vi.fn(),
  sendInvitations: vi.fn(),
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn(), replace: vi.fn() }) }));
vi.mock('../../app/(app)/inbox/actions', () => actions);
vi.mock('../../app/(app)/inbox/pane-actions', () => ({
  openTaskScreen: vi.fn(() => Promise.resolve(null)),
  recordGaps: vi.fn(() => Promise.resolve({ ok: true, sections: [] })),
  recordGapsOf: vi.fn(() => Promise.resolve({})),
}));
// A window with no layout draws no virtual row: the list, plainly.
vi.mock('@reach/ui/virtual-list', () => ({
  VirtualList: ({
    items,
    renderItem,
    label,
  }: {
    items: readonly unknown[];
    renderItem: (item: unknown, index: number, place: object) => ReactNode;
    label: string;
  }) => <ul aria-label={label}>{items.map((line, i) => renderItem(line, i, {}))}</ul>,
}));
// What a task opens to is read ahead from the server: not here.
vi.mock('./task-screen', () => ({}));
vi.mock('./task-screen-cache', () => ({
  forgetTaskScreens: vi.fn(),
  prefetchTaskScreen: vi.fn(() => Promise.resolve()),
}));
// The open item's pane is every module's detail: not this test's business.
vi.mock('./detail', () => ({ InboxDetail: () => null }));

const { InboxScreen } = await import('./screen');

const NOW = '2026-10-07T10:00:00.000Z';

type Over = Omit<Partial<InboxItem>, 'at' | 'due'> &
  Pick<InboxItem, 'id' | 'lane'> & { at?: string; due?: string | null };
const item = (over: Over): InboxItem =>
  ({
    kind: 'people.details',
    module: 'people',
    area: null,
    icon: 'user-round',
    tone: null,
    title: over.id,
    summary: null,
    from: null,
    at: '2026-10-06T09:00:00.000Z',
    due: null,
    dueVerb: 'due',
    status: null,
    outcome: null,
    count: null,
    team: null,
    replies: 0,
    link: '/people/me',
    openIn: 'People',
    message: null,
    detail: null,
    ...over,
  }) as InboxItem;

const HIRES = Array.from({ length: 12 }, (_, n) => `Hire ${String(n + 1).padStart(2, '0')}`);
const ITEMS = shape(
  [
    ...HIRES.map((name) =>
      item({
        id: `people:setup:${name}`,
        lane: 'task',
        kind: 'people.setup',
        area: 'New hires',
        title: `Set up ${name}`,
        from: { name, personId: name },
        due: '2026-11-02',
      }),
    ),
    item({
      id: 'recruiting:scorecard:1',
      lane: 'task',
      module: 'recruiting',
      area: 'Sales Director',
      title: 'Submit your scorecard',
      due: '2026-10-01',
    }),
  ],
  EMPTY_STATE,
  NOW,
);

const draw = (approves = false): void => {
  render(
    <InboxScreen
      read={{
        items: ITEMS,
        counts: countsOf(ITEMS),
        modules: ['people', 'recruiting'],
        unanswered: [],
        waking: false,
        now: NOW,
        zone: 'Europe/Madrid',
      }}
      view="todo"
      item={null}
      filter={null}
      sort={null}
      group={null}
      q={null}
      approves={approves}
    />,
  );
};

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.clearAllMocks();
});

describe('The Inbox', () => {
  it('keeps like work under one heading, a long pile folded until it is opened', async () => {
    draw();
    // The overdue scorecard's group first; the hires as one line with their count.
    expect(await screen.findByRole('link', { name: /Submit your scorecard/ })).toBeTruthy();
    // By area, the module is named once, over its areas.
    expect(screen.getByRole('heading', { level: 2, name: 'People' })).toBeTruthy();
    const pile = screen.getByRole('button', { name: 'New hires' });
    expect(pile.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('link', { name: /Set up Hire 01/ })).toBeNull();
    fireEvent.click(pile);
    expect(screen.getByRole('link', { name: /Set up Hire 01/ })).toBeTruthy();
  });

  it('clears a pile of hires with Kithena, saying how far along it is', async () => {
    actions.planInvitations.mockResolvedValue({
      ok: true,
      plan: {
        readBy: 'model',
        rules: [
          { who: 'everyone', withinDays: null, when: 'before_start', daysBefore: 7, date: null },
        ],
        hires: HIRES.map((name, n) => ({
          personId: name,
          name,
          startsOn: '2026-11-02',
          missing: n === 0 ? 2 : 0,
          send: n === 0 ? 'skip' : n < 7 ? 'now' : 'on',
          sendOn: n < 7 ? null : '2026-10-26',
          why: n === 0 ? 'missing_details' : 'rule',
        })),
      },
    });
    actions.sendInvitations.mockImplementation((invites: readonly { personId: string }[]) =>
      Promise.resolve({ done: invites.map((i) => i.personId), failed: [] }),
    );
    const said: WorkingDetail[] = [];
    const hear = (event: Event): void => {
      said.push((event as CustomEvent<WorkingDetail>).detail);
    };
    window.addEventListener(WORKING_EVENT, hear);

    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Invite with Kithena' }));
    const dialog = await screen.findByRole('dialog', { name: 'Invite new hires' });
    // On opening: the plain plan, for every hire waiting.
    await waitFor(() => {
      expect(actions.planInvitations).toHaveBeenCalledWith('', null);
    });
    expect(await within(dialog).findByText('Everyone: 7 days before their first day')).toBeTruthy();
    expect(within(dialog).getByText('2 details missing')).toBeTruthy();
    expect(within(dialog).getByText('6 now · 5 scheduled · 1 not sent')).toBeTruthy();

    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: 'Send 6 and schedule 5' }));
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(said.at(-1)).toEqual({ id: 'inbox', what: null, why: undefined });
    });
    window.removeEventListener(WORKING_EVENT, hear);
    // Eleven invitations, five at a time: now for six, a day for five, nobody twice.
    expect(actions.sendInvitations).toHaveBeenCalledTimes(3);
    const sent = actions.sendInvitations.mock.calls.flatMap(
      ([invites]) => invites as readonly { personId: string; sendOn: string | null }[],
    );
    expect(sent).toHaveLength(11);
    expect(sent.filter((s) => s.sendOn === null)).toHaveLength(6);
    expect(sent.some((s) => s.personId === 'Hire 01')).toBe(false);
    expect(said[0]).toMatchObject({ id: 'inbox', what: 'Sending invitations: 0 of 11' });
    expect(said.map((s) => s.what)).toContain('Sending invitations: 10 of 11');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens Hand over at the press, and who can cover arrives into it', async () => {
    let answer: (cover: unknown) => void = () => undefined;
    actions.delegation.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    draw(true);
    fireEvent.click(screen.getByRole('button', { name: 'Hand over' }));
    // Time Off has not answered: the dialog is up all the same, its dates ready.
    const dialog = await screen.findByRole('dialog', { name: 'Hand over while you’re away' });
    const who = within(dialog).getByRole('button', { name: /^Hand to/ });
    expect(who).toHaveProperty('disabled', true);
    await act(async () => {
      answer({
        approverId: 'me',
        // A company's worth of names, the one wanted last.
        candidates: [
          ...Array.from({ length: 5000 }, (_, n) => ({
            personId: `p${String(n)}`,
            displayName: `Person ${String(n)}`,
          })),
          { personId: 'cleo', displayName: 'Cleo Park' },
        ],
        current: null,
      });
      await Promise.resolve();
    });
    // Who can cover is searched by name, not listed whole.
    expect(who).toHaveProperty('disabled', false);
    fireEvent.click(who);
    await screen.findByRole('option', { name: 'Person 0' });
    expect(screen.getAllByRole('option')).toHaveLength(50);
    fireEvent.change(screen.getByRole('combobox', { name: 'Hand to search' }), {
      target: { value: 'cleo' },
    });
    expect(await screen.findByRole('option', { name: 'Cleo Park' })).toBeTruthy();
    expect(screen.getAllByRole('option')).toHaveLength(1);
    // Asked once: the press and the read ahead share one answer.
    expect(actions.delegation).toHaveBeenCalledTimes(1);
  });

  it('offers the pile at the window’s foot until it is put away, and again when it grows', () => {
    draw();
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(screen.queryByRole('button', { name: 'Invite with Kithena' })).toBeNull();
    // Put away for this browser, not for this visit; the pile's heading still offers it.
    cleanup();
    draw();
    expect(screen.queryByRole('button', { name: 'Invite with Kithena' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Invite 12' })).toBeTruthy();
    // Fewer waited when it was put away than do now: offered again.
    localStorage.setItem('kithena.inbox.offer', '11');
    cleanup();
    draw();
    expect(screen.getByRole('button', { name: 'Invite with Kithena' })).toBeTruthy();
  });
});
