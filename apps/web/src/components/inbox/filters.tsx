'use client';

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

import type { Filter } from '../../lib/inbox/arrange';
import { moduleName } from '../../lib/inbox/plain';
import { t } from '../../lib/t';

/**
 * The Inbox's conditions: from a module, in an area, from somebody, named, due
 * or received in a span of days, read or not, and how it ended. The
 * directory's Filters dialog, for the Inbox: nothing applies until Apply, and
 * it opens on what is in force. The address holds them; they are applied here,
 * over the whole Inbox, which the page already has.
 */

const op = (id: string, label: () => string, value: FilterOperator['value']): FilterOperator => ({
  id,
  get label(): string {
    return label();
  },
  value,
});

const EMPTY = [
  op('empty', () => t('components.inbox.filters.is_empty', 'is empty'), 'none'),
  op('not_empty', () => t('components.inbox.filters.is_not_empty', 'is not empty'), 'none'),
];
const CHOICE = [
  op('in', () => t('components.inbox.filters.is_any_of', 'is any of'), 'options'),
  op('not_in', () => t('components.inbox.filters.is_none_of', 'is none of'), 'options'),
];
const TEXT = [
  op('contains', () => t('components.inbox.filters.contains', 'contains'), 'text'),
  op('is', () => t('components.inbox.filters.is_exactly', 'is exactly'), 'text'),
];
const DATE = [
  op('between', () => t('components.inbox.filters.is_between', 'is between'), 'date-range'),
  op('before', () => t('components.inbox.filters.is_before', 'is before'), 'date'),
  op('after', () => t('components.inbox.filters.is_after', 'is after'), 'date'),
];

/** What the conditions can choose from: what the Inbox holds now. */
export interface FilterChoices {
  readonly modules: readonly string[];
  readonly types: readonly string[];
  readonly outcomes: readonly string[];
}

/** What an item can be narrowed on, the area first: it is how work is told apart. */
function filterFields(choices: FilterChoices): FilterField[] {
  return [
    {
      id: 'type',
      label: t('components.inbox.filters.area', 'Area'),
      operators: CHOICE,
      options: choices.types.map((type) => ({ value: type, label: type })),
    },
    {
      id: 'module',
      label: t('components.inbox.filters.module', 'Module'),
      operators: CHOICE,
      options: choices.modules.map((m) => ({ value: m, label: moduleName(m) })),
    },
    {
      id: 'from',
      label: t('components.inbox.filters.from', 'From'),
      operators: [...TEXT, ...EMPTY],
    },
    { id: 'title', label: t('components.inbox.filters.title', 'Title'), operators: TEXT },
    {
      id: 'due',
      label: t('components.inbox.filters.due', 'Due'),
      operators: [...DATE, ...EMPTY],
    },
    { id: 'received', label: t('components.inbox.filters.received', 'Received'), operators: DATE },
    {
      id: 'read',
      label: t('components.inbox.filters.read_or_not', 'Read or not'),
      operators: CHOICE,
      options: [
        { value: 'unread', label: t('components.inbox.filters.unread', 'New') },
        { value: 'read', label: t('components.inbox.filters.read', 'Opened') },
      ],
    },
    ...(choices.outcomes.length === 0
      ? []
      : [
          {
            id: 'outcome',
            label: t('components.inbox.filters.outcome', 'Outcome'),
            operators: [...CHOICE, ...EMPTY],
            options: choices.outcomes.map((o) => ({ value: o, label: o })),
          },
        ]),
  ];
}

export function FiltersDialog({
  open,
  onOpenChange,
  choices,
  filter,
  onApply,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly choices: FilterChoices;
  readonly filter: Filter;
  /** The conditions to apply; none clears them. */
  readonly onApply: (filter: Filter) => void;
}): JSX.Element {
  const fields = filterFields(choices);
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
          <DialogTitle>
            {t('components.inbox.filters.filter_your_inbox', 'Filter your Inbox')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'components.inbox.filters.combine_conditions',
              'Combine conditions on area, module, person, title and dates. Nothing applies until you press Apply.',
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <FilterBuilder
            label={t('components.inbox.filters.conditions', 'Conditions')}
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
            {t('components.inbox.filters.clear', 'Clear')}
          </Button>
          <Button
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('components.inbox.filters.cancel', 'Cancel')}
          </Button>
          <Button
            variant="primary"
            onClick={() => {
              onApply({
                match: draft.match,
                conditions: complete.map((c) => ({
                  key: c.field,
                  op: c.operator,
                  values: [...c.values],
                })) as Filter['conditions'],
              });
              onOpenChange(false);
            }}
          >
            {complete.length === 0
              ? t('components.inbox.filters.show_everything', 'Show everything')
              : t(
                  'components.inbox.filters.apply',
                  { one: 'Apply {{count}} condition', other: 'Apply {{count}} conditions' },
                  { count: complete.length },
                )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
