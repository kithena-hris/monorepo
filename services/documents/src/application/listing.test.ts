import { describe, expect, it } from 'vitest';

import { arrange, groupOf, parseFilter, sortOf, type Listed } from './listing.js';

const doc = (id: string, over: Partial<Listed> = {}): Listed => ({
  id,
  title: id,
  typeKey: null,
  typeName: null,
  subjectName: null,
  level: 'private',
  confidential: false,
  updatedAt: '2026-11-01T10:00:00Z',
  expiresOn: null,
  ...over,
});

const DOCS = [
  doc('contract', {
    typeKey: 'contract',
    typeName: 'Contract',
    subjectName: 'Ana Ruiz',
    updatedAt: '2026-11-20T10:00:00Z',
    expiresOn: '2027-01-31',
  }),
  doc('payslip', {
    typeKey: 'payslip',
    typeName: 'Payslip',
    subjectName: 'Ben Okoro',
    updatedAt: '2026-10-03T10:00:00Z',
    confidential: true,
  }),
  doc('notes', { title: 'My notes', updatedAt: '2026-11-05T10:00:00Z', level: 'shared' }),
  doc('visa', {
    typeKey: 'visa',
    typeName: 'Visa',
    subjectName: 'Ana Ruiz',
    updatedAt: '2026-09-12T10:00:00Z',
    expiresOn: '2026-12-15',
  }),
];

const ids = (docs: readonly Listed[]) => docs.map((d) => d.id);
const ask = (over: Partial<Parameters<typeof arrange>[1]> = {}) => ({
  filter: parseFilter(''),
  sort: sortOf(undefined),
  group: groupOf(null),
  ...over,
});
const filter = (conditions: unknown, match = 'all') =>
  parseFilter(JSON.stringify({ match, conditions }));

describe('the library list', () => {
  it('is newest first when nothing is asked', () => {
    expect(ids(arrange(DOCS, ask()))).toEqual(['contract', 'notes', 'payslip', 'visa']);
  });

  it('orders by name either way', () => {
    expect(ids(arrange(DOCS, ask({ sort: 'name:asc' })))).toEqual([
      'contract',
      'notes',
      'payslip',
      'visa',
    ]);
    expect(ids(arrange(DOCS, ask({ sort: 'name:desc' })))[0]).toBe('visa');
  });

  it('keeps documents of the types picked, or without one', () => {
    const picked = filter([{ key: 'type', op: 'in', values: ['visa', 'contract'] }]);
    expect(ids(arrange(DOCS, ask({ filter: picked })))).toEqual(['contract', 'visa']);
    const untyped = filter([{ key: 'type', op: 'empty', values: [] }]);
    expect(ids(arrange(DOCS, ask({ filter: untyped })))).toEqual(['notes']);
  });

  it('reads all of the conditions, or any of them', () => {
    const conditions = [
      { key: 'about', op: 'contains', values: ['ana'] },
      { key: 'expires', op: 'before', values: ['2027-01-01'] },
    ];
    expect(ids(arrange(DOCS, ask({ filter: filter(conditions) })))).toEqual(['visa']);
    expect(ids(arrange(DOCS, ask({ filter: filter(conditions, 'any') })))).toEqual([
      'contract',
      'visa',
    ]);
  });

  it('filters on access and on the day it was updated', () => {
    const confidential = filter([{ key: 'access', op: 'in', values: ['confidential'] }]);
    expect(ids(arrange(DOCS, ask({ filter: confidential })))).toEqual(['payslip']);
    const november = filter([
      { key: 'updated', op: 'between', values: ['2026-11-01', '2026-11-30'] },
    ]);
    expect(ids(arrange(DOCS, ask({ filter: november })))).toEqual(['contract', 'notes']);
  });

  it('keeps a group together, the ungrouped last, each in the order asked', () => {
    expect(ids(arrange(DOCS, ask({ group: 'person' })))).toEqual([
      'contract',
      'visa',
      'payslip',
      'notes',
    ]);
    expect(ids(arrange(DOCS, ask({ group: 'month' })))).toEqual([
      'contract',
      'notes',
      'payslip',
      'visa',
    ]);
    expect(ids(arrange(DOCS, ask({ group: 'access' })))).toEqual([
      'notes',
      'contract',
      'visa',
      'payslip',
    ]);
  });

  it('takes anything that is not a filter, an order or a grouping as none', () => {
    expect(
      parseFilter('{"conditions":[{"key":"salary","op":"in","values":[]}]}').conditions,
    ).toEqual([]);
    expect(parseFilter('not json').conditions).toEqual([]);
    expect(sortOf('salary:desc')).toBe('updated:desc');
    expect(groupOf('salary')).toBeNull();
  });
});
