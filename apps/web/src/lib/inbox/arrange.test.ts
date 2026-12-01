import { describe, expect, it } from 'vitest';
import type { InboxItem } from '@kithena/contracts';

import {
  arrange,
  groupingOf,
  hiresOf,
  NO_FILTER,
  parseFilter,
  sortOf,
  type Condition,
} from './arrange';
import { EMPTY_STATE, shape } from './model';

const NOW = '2026-10-07T10:00:00.000Z';
const ZONE = 'Europe/Madrid';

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

const hire = (name: string, due: string): InboxItem =>
  item({
    id: `people:setup:${name}`,
    lane: 'task',
    kind: 'people.setup',
    area: 'New hires',
    title: `Set up ${name}`,
    from: { name, personId: name },
    due,
  });

const ITEMS = shape(
  [
    hire('Ana', '2026-10-20'),
    hire('Ben', '2026-10-09'),
    item({
      id: 'recruiting:scorecard:1',
      lane: 'task',
      module: 'recruiting',
      area: 'Sales Director',
      title: 'Submit your scorecard',
      due: '2026-10-01',
    }),
    item({ id: 'people:details:me', lane: 'task', title: 'Finish your profile' }),
    item({ id: 'timeoff:request:1', lane: 'request', module: 'timeoff', title: 'Your leave' }),
    item({
      id: 'people:news:1',
      lane: 'update',
      title: 'Cleo joined your team',
      at: '2026-10-07T08:00:00.000Z',
    }),
    item({
      id: 'timeoff:decided:1',
      lane: 'done',
      module: 'timeoff',
      title: 'Leave approved',
      outcome: { label: 'Approved', tone: 'success' },
    }),
  ],
  EMPTY_STATE,
  NOW,
);

const ask = (over: Partial<Parameters<typeof arrange>[1]> = {}) => ({
  view: 'todo' as const,
  filter: NO_FILTER,
  q: '',
  sort: 'smart' as const,
  grouping: 'type' as const,
  ...over,
});
const shown = (over: Partial<Parameters<typeof arrange>[1]> = {}) =>
  arrange(ITEMS, ask(over), NOW, ZONE).map((g) => [g.key, g.items.map((i) => i.id)]);
const filter = (conditions: Condition[], match: 'all' | 'any' = 'all') => ({ match, conditions });

describe('the Inbox, arranged', () => {
  it('keeps like work together, the group with the most pressing item first', () => {
    expect(shown()).toEqual([
      ['Recruiting › Sales Director', ['recruiting:scorecard:1']],
      ['People › New hires', ['people:setup:Ben', 'people:setup:Ana']],
      ['People', ['people:details:me']],
      ['Time off', ['timeoff:request:1']],
    ]);
  });

  it('keeps a module’s areas together, under the module', () => {
    // People's two areas, with Recruiting's item between them by how pressing each is.
    const mixed = shape(
      [
        hire('Ana', '2026-10-02'),
        item({
          id: 'recruiting:scorecard:1',
          lane: 'task',
          module: 'recruiting',
          area: 'Sales Director',
          due: '2026-10-03',
        }),
        item({ id: 'people:details:me', lane: 'task', due: '2026-10-04' }),
      ],
      EMPTY_STATE,
      NOW,
    );
    expect(arrange(mixed, ask(), NOW, ZONE).map((g) => [g.section, g.key])).toEqual([
      ['people', 'People › New hires'],
      ['people', 'People'],
      ['recruiting', 'Recruiting › Sales Director'],
    ]);
    expect(arrange(mixed, ask({ grouping: 'module' }), NOW, ZONE)[0]?.section).toBeNull();
  });

  it('groups by when it is due, in that order', () => {
    expect(shown({ grouping: 'due' }).map(([key]) => key)).toEqual([
      'overdue',
      'this_week',
      'later',
      'no_due',
    ]);
  });

  it('groups by what it needs, by person with nobody last, or not at all', () => {
    expect(shown({ grouping: 'needs' }).map(([key]) => key)).toEqual(['todo', 'waiting']);
    expect(shown({ grouping: 'person' }).map(([key]) => key)).toEqual(['Ben', 'Ana', '']);
    expect(shown({ grouping: 'none' })).toEqual([
      [
        null,
        [
          'recruiting:scorecard:1',
          'people:setup:Ben',
          'people:setup:Ana',
          'people:details:me',
          'timeoff:request:1',
        ],
      ],
    ]);
  });

  it('shows one view at a time', () => {
    expect(shown({ view: 'updates', grouping: 'received' })).toEqual([
      ['today', ['people:news:1']],
    ]);
    expect(shown({ view: 'done', grouping: 'none' })).toEqual([[null, ['timeoff:decided:1']]]);
    expect(shown({ view: 'snoozed' })).toEqual([]);
  });

  it('narrows by conditions, all of them or any, and by words', () => {
    const hires = filter([{ key: 'type', op: 'in', values: ['People › New hires'] }]);
    expect(shown({ filter: hires })).toEqual([
      ['People › New hires', ['people:setup:Ben', 'people:setup:Ana']],
    ]);
    const soon = filter([
      { key: 'type', op: 'in', values: ['People › New hires'] },
      { key: 'due', op: 'before', values: ['2026-10-10'] },
    ]);
    expect(shown({ filter: soon })).toEqual([['People › New hires', ['people:setup:Ben']]]);
    const either = filter(
      [
        { key: 'module', op: 'in', values: ['recruiting'] },
        { key: 'from', op: 'contains', values: ['ana'] },
      ],
      'any',
    );
    expect(shown({ filter: either, grouping: 'none' })).toEqual([
      [null, ['recruiting:scorecard:1', 'people:setup:Ana']],
    ]);
    expect(shown({ q: 'scorecard', grouping: 'none' })).toEqual([
      [null, ['recruiting:scorecard:1']],
    ]);
    const approved = filter([{ key: 'outcome', op: 'in', values: ['Approved'] }]);
    expect(shown({ view: 'done', filter: approved, grouping: 'none' })).toEqual([
      [null, ['timeoff:decided:1']],
    ]);
  });

  it('orders as asked', () => {
    expect(shown({ sort: 'name', grouping: 'none' })[0]?.[1]).toEqual(
      [
        'Finish your profile',
        'Set up Ana',
        'Set up Ben',
        'Submit your scorecard',
        'Your leave',
      ].map((title) => ITEMS.find((i) => i.title === title)?.id),
    );
  });

  it('names the hires in a pile', () => {
    expect(hiresOf(ITEMS)).toEqual(['Ana', 'Ben']);
  });

  it('takes anything that is not a filter, an order or a grouping as the default', () => {
    expect(parseFilter('not json')).toEqual(NO_FILTER);
    expect(parseFilter('{"conditions":[{"key":"salary","op":"in","values":[]}]}')).toEqual(
      NO_FILTER,
    );
    expect(sortOf('salary')).toBe('smart');
    expect(groupingOf('salary', 'todo')).toBe('type');
    expect(groupingOf(null, 'done')).toBe('received');
  });
});
