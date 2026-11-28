import {
  Button,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FilterBuilder,
  isConditionComplete,
  type FilterField,
  type FilterGroup,
  type FilterOperator,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { t } from '../i18n';
import type { LibraryData } from '../types';

/**
 * The library's conditions (B1): of a type, about somebody, named, shared a
 * certain way, updated or expiring in a span of days. The directory's Filters
 * dialog, for documents: nothing applies until Apply, and it opens on what is
 * in force. The address holds them as JSON; Documents applies them where the
 * rows are, so a list that loads as it scrolls is narrowed whole.
 */

export interface Condition {
  readonly key: string;
  readonly op: string;
  readonly values: readonly string[];
}

export interface ListFilter {
  readonly match: 'all' | 'any';
  readonly conditions: readonly Condition[];
}

const NONE: ListFilter = { match: 'all', conditions: [] };

/** The address's `filter`, as Documents echoes it: anything else is no filter. */
export function readFilter(text: string | undefined): ListFilter {
  if (text === undefined || text === '') return NONE;
  try {
    const read = JSON.parse(text) as Partial<ListFilter> | null;
    return read !== null && Array.isArray(read.conditions)
      ? { match: read.match === 'any' ? 'any' : 'all', conditions: read.conditions }
      : NONE;
  } catch {
    return NONE;
  }
}

const op = (id: string, label: () => string, value: FilterOperator['value']): FilterOperator => ({
  id,
  get label(): string {
    return label();
  },
  value,
});

const EMPTY = [
  op('empty', () => t('library.filters.is_empty', 'is empty'), 'none'),
  op('not_empty', () => t('library.filters.is_not_empty', 'is not empty'), 'none'),
];
const CHOICE = [
  op('in', () => t('library.filters.is_any_of', 'is any of'), 'options'),
  op('not_in', () => t('library.filters.is_none_of', 'is none of'), 'options'),
];
const TEXT = [
  op('contains', () => t('library.filters.contains', 'contains'), 'text'),
  op('is', () => t('library.filters.is_exactly', 'is exactly'), 'text'),
];
const DATE = [
  op('between', () => t('library.filters.is_between', 'is between'), 'date-range'),
  op('before', () => t('library.filters.is_before', 'is before'), 'date'),
  op('after', () => t('library.filters.is_after', 'is after'), 'date'),
];

/** What a document can be narrowed on, the type first: it is what is asked for most. */
export function filterFields(types: LibraryData['types']): FilterField[] {
  return [
    {
      id: 'type',
      label: t('library.filters.document_type', 'Document type'),
      operators: [...CHOICE, ...EMPTY],
      options: types.map((type) => ({ value: type.key, label: type.name })),
    },
    {
      id: 'about',
      label: t('library.filters.about', 'About'),
      operators: [...TEXT, ...EMPTY],
    },
    { id: 'title', label: t('library.filters.name', 'Name'), operators: TEXT },
    {
      id: 'access',
      label: t('library.filters.access', 'Access'),
      operators: CHOICE,
      options: [
        { value: 'private', label: t('library.filters.private', 'Private') },
        { value: 'shared', label: t('library.filters.shared', 'Shared') },
        { value: 'confidential', label: t('library.filters.confidential', 'Confidential') },
      ],
    },
    { id: 'updated', label: t('library.filters.updated', 'Updated'), operators: DATE },
    {
      id: 'expires',
      label: t('library.filters.expires', 'Expires'),
      operators: [...DATE, ...EMPTY],
    },
  ];
}

export function FiltersDialog({
  open,
  onOpenChange,
  types,
  filter,
  onApply,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly types: LibraryData['types'];
  readonly filter: ListFilter;
  /** The conditions to apply; none clears them. */
  readonly onApply: (filter: ListFilter) => void;
}): JSX.Element {
  const fields = filterFields(types);
  // Each opening starts from what is in force; with nothing yet, one empty row on the type.
  const fromState = (): FilterGroup =>
    filter.conditions.length > 0
      ? {
          match: filter.match,
          conditions: filter.conditions.map((c, i) => ({
            id: `c${String(i)}`,
            field: c.key,
            operator: c.op,
            values: c.values,
          })),
        }
      : {
          match: 'all',
          conditions: [
            {
              id: 'first',
              field: fields[0]?.id ?? '',
              operator: fields[0]?.operators[0]?.id ?? '',
              values: [],
            },
          ],
        };
  const [draft, setDraft] = useState<FilterGroup>(fromState);
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setDraft(fromState());
  }
  const complete = draft.conditions.filter((c) => isConditionComplete(fields, c));

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-170">
        <DialogHeader>
          <DialogTitle>{t('library.filters.filter_documents', 'Filter documents')}</DialogTitle>
          <DialogDescription>
            {t(
              'library.filters.combine_conditions',
              'Combine conditions on type, person, name, access and dates. Nothing applies until you press Apply.',
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <FilterBuilder
            label={t('library.filters.conditions', 'Conditions')}
            fields={fields}
            value={draft}
            onChange={setDraft}
            maxConditions={20}
          />
        </DialogBody>
        <DialogFooter>
          <Button
            variant="ghost"
            className="me-auto"
            onClick={() => {
              setDraft({ match: 'all', conditions: [] });
            }}
          >
            {t('library.filters.clear', 'Clear')}
          </Button>
          <Button
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('library.filters.cancel', 'Cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onApply({
                match: draft.match,
                conditions: complete.map((c) => ({
                  key: c.field,
                  op: c.operator,
                  values: c.values,
                })),
              });
              onOpenChange(false);
            }}
          >
            {complete.length === 0
              ? t('library.filters.show_every_document', 'Show every document')
              : t(
                  'library.filters.apply',
                  { one: 'Apply {{count}} condition', other: 'Apply {{count}} conditions' },
                  { count: complete.length },
                )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
