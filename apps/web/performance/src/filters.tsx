import {
  Button,
  Chip,
  ChipRow,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  FilterBuilder,
  icons,
  isConditionComplete,
  type FilterCondition,
  type FilterField,
  type FilterGroup,
} from '@reach/ui';
import { useState, type JSX } from 'react';

import { t as tr } from './i18n';

/**
 * Who is in, as conditions on what Performance knows of each person: the
 * filter a cycle's People step, the cycle overview and a rule's audience all
 * build the same way, with Reach's `FilterBuilder` behind chips.
 */

/** What the builder offers, as the members hold it; ids the shell names from People. */
export interface Fields {
  readonly departments: readonly string[];
  readonly statuses: readonly string[];
  readonly locations?: readonly string[];
  readonly legalEntities?: readonly string[];
  readonly managers?: readonly { readonly value: string; readonly label: string }[];
}

/** Work location and legal entity names, from People when the company has it (the shell). */
export interface Places {
  readonly locations: Readonly<Record<string, string>>;
  readonly entities: Readonly<Record<string, string>>;
}

/** One condition of who is in, as Performance stores it. */
export interface Cond {
  readonly field: string;
  readonly value: string;
  readonly op?: string;
}

export const IS = [
  {
    id: 'is',
    get label(): string {
      return tr('cycles.is_any_of', 'is any of');
    },
    value: 'options',
  },
  {
    id: 'not',
    get label(): string {
      return tr('cycles.is_none_of', 'is none of');
    },
    value: 'options',
  },
] as const;
const STATUS_LABEL: Readonly<Record<string, string>> = {
  get active(): string {
    return tr('cycles.active', 'Active');
  },
  get on_leave(): string {
    return tr('cycles.on_leave', 'On leave');
  },
  get notice(): string {
    return tr('cycles.on_notice', 'On notice');
  },
  get pre_hire(): string {
    return tr('cycles.starting_soon', 'Starting soon');
  },
};

/** What the People step filters on: what Performance knows of each person. */
export function filterFields(data: {
  readonly fields: Fields;
  readonly places?: Places | undefined;
}): FilterField[] {
  const f = data.fields;
  const named = (
    ids: readonly string[] | undefined,
    names: Readonly<Record<string, string>> | undefined,
  ) =>
    (ids ?? [])
      .map((id) => ({ value: id, label: names?.[id] ?? id }))
      .toSorted((a, b) => a.label.localeCompare(b.label));
  return [
    {
      id: 'department',
      label: tr('cycles.department', 'Department'),
      operators: IS,
      options: f.departments.map((d) => ({ value: d, label: d })),
    },
    {
      id: 'location',
      label: tr('cycles.work_location', 'Work location'),
      operators: IS,
      options: named(f.locations, data.places?.locations),
    },
    {
      id: 'legalEntity',
      label: tr('cycles.legal_entity', 'Legal entity'),
      operators: IS,
      options: named(f.legalEntities, data.places?.entities),
    },
    {
      id: 'manager',
      label: tr('cycles.manager', 'Manager'),
      operators: IS,
      options: f.managers ?? [],
    },
    {
      id: 'status',
      label: tr('cycles.status', 'Status'),
      operators: IS,
      options: f.statuses.map((x) => ({ value: x, label: STATUS_LABEL[x] ?? x })),
    },
    {
      id: 'title',
      label: tr('cycles.job_title', 'Job title'),
      operators: [{ id: 'contains', label: tr('cycles.contains', 'contains'), value: 'text' }],
    },
    {
      id: 'hiredOn',
      label: tr('cycles.start_date', 'Start date'),
      operators: [
        { id: 'before', label: tr('cycles.is_before', 'is before'), value: 'date' },
        { id: 'after', label: tr('cycles.is_after', 'is after'), value: 'date' },
        { id: 'between', label: tr('cycles.is_between', 'is between'), value: 'date-range' },
      ],
    },
  ];
}

/** Stored conditions as the builder shows them: one row per field and operator. */
function groupOf(filter: readonly Cond[], match: 'all' | 'any'): FilterGroup {
  const conditions: FilterCondition[] = [];
  for (const x of filter) {
    const field = x.field === 'startedBefore' ? 'hiredOn' : x.field;
    const op =
      x.op ?? (x.field === 'startedBefore' ? 'before' : x.field === 'title' ? 'contains' : 'is');
    const same = conditions.findIndex(
      (c) => c.field === field && c.operator === op && (op === 'is' || op === 'not'),
    );
    const at = conditions[same];
    if (at !== undefined) conditions[same] = { ...at, values: [...at.values, x.value] };
    else
      conditions.push({
        id: `${field}-${op}-${String(conditions.length)}`,
        field,
        operator: op,
        values: [x.value],
      });
  }
  return { match, conditions };
}

/** The builder's rows as Performance stores them: a start date "between" is an after and a before. */
function conditionsOf(group: FilterGroup): Cond[] {
  return group.conditions.flatMap((c): Cond[] => {
    if (c.operator === 'between') {
      const [from = '', to = ''] = c.values;
      return [
        ...(from === '' ? [] : [{ field: 'hiredOn', op: 'after', value: from }]),
        ...(to === '' ? [] : [{ field: 'hiredOn', op: 'before', value: to }]),
      ];
    }
    return c.values
      .filter((v) => v !== '')
      .map((value) => ({ field: c.field, op: c.operator, value }));
  });
}

/**
 * The filters in force as chips, and Add filter, which opens the builder in a
 * dialog applied on Apply. The cycle overview's toolbar and the setup's People
 * step share it: one holds a view in the address, the other who is in.
 */
export function FilterChips({
  fields,
  value,
  match,
  onApply,
  title,
  description,
}: {
  readonly fields: readonly FilterField[];
  readonly value: readonly Cond[];
  readonly match: 'all' | 'any';
  readonly onApply: (filter: Cond[], match: 'all' | 'any') => void;
  readonly title: string;
  readonly description: string;
}): JSX.Element {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<FilterGroup>(() => groupOf(value, match));
  const chips = chipsOf(fields, value);
  return (
    <>
      <ChipRow role="group" aria-label={tr('cycles.filters_in_force', 'Filters in force')}>
        {match === 'any' && chips.length > 1 ? (
          <span className="text-xs text-fg-muted">{tr('cycles.any_of', 'Any of:')}</span>
        ) : null}
        {chips.map((chip) => (
          <Chip
            key={chip.key}
            field={chip.field}
            onRemove={() => {
              onApply(
                value.filter((_, i) => !chip.at.includes(i)),
                match,
              );
            }}
            removeLabel={tr('cycles.remove', 'Remove {{field}} {{text}}', {
              field: chip.field,
              text: chip.text,
            })}
          >
            {chip.text}
          </Chip>
        ))}
        <Chip
          variant="dashed"
          startIcon={<icons.add aria-hidden />}
          onClick={() => {
            setDraft(groupOf(value, match));
            setOpen(true);
          }}
        >
          {tr('cycles.add_filter', 'Add filter')}
        </Chip>
        {chips.length === 0 ? null : (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onApply([], 'all');
            }}
          >
            {tr('cycles.clear_all', 'Clear all')}
          </Button>
        )}
      </ChipRow>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-170">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>{description}</DialogDescription>
          </DialogHeader>
          <DialogBody>
            <FilterBuilder
              label={tr('cycles.conditions', 'Conditions')}
              fields={[...fields]}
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
              {tr('cycles.clear', 'Clear')}
            </Button>
            <Button
              variant="secondary"
              onClick={() => {
                setOpen(false);
              }}
            >
              {tr('cycles.cancel', 'Cancel')}
            </Button>
            <Button
              onClick={() => {
                onApply(
                  conditionsOf({
                    ...draft,
                    conditions: draft.conditions.filter((x) => isConditionComplete(fields, x)),
                  }),
                  draft.match,
                );
                setOpen(false);
              }}
            >
              {tr('cycles.apply', 'Apply')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** What a filter's chip says: "Department: Engineering, Sales". */
function chipsOf(
  fields: readonly FilterField[],
  conds: readonly Cond[],
): {
  readonly key: string;
  readonly field: string;
  readonly text: string;
  readonly at: number[];
}[] {
  const groups = groupOf(conds, 'all').conditions;
  let at = 0;
  return groups.map((g) => {
    const f = fields.find((x) => x.id === g.field);
    const op = f?.operators.find((o) => o.id === g.operator);
    const named = g.values.map((v) => f?.options?.find((o) => o.value === v)?.label ?? v);
    const taken = g.values.map(() => at++);
    return {
      key: g.id,
      field: f?.label ?? g.field,
      text: `${op !== undefined && op.id !== 'is' ? `${op.label} ` : ''}${named.join(', ')}`,
      at: taken,
    };
  });
}
