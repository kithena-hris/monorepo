import { Avatar, Badge, Button, List, ListItem, icons } from '@reach/ui';
import type { JSX } from 'react';

import {
  firstName,
  longDate,
  lookOf,
  spanLabel,
  tentative,
  type CalendarView,
  type LeaveTypeLook,
} from '../approvals/words';
import { t as tr } from '../i18n';

/** "madrid" as "Madrid": a location's key is all Time Off sends. ponytail: its name, when the view carries one. */
const placeName = (key: string): string =>
  key
    .split(/[-_]/)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');

const STATUS: Record<string, { label: string; tone: 'success' | 'warning' | 'neutral' | 'info' }> =
  {
    approved: {
      get label(): string {
        return tr('calendar.calendar.approved', 'Approved');
      },
      tone: 'success',
    },
    taken: {
      get label(): string {
        return tr('calendar.calendar.taken', 'Taken');
      },
      tone: 'neutral',
    },
    pending: {
      get label(): string {
        return tr('calendar.calendar.waiting', 'Waiting');
      },
      tone: 'warning',
    },
    change_pending: {
      get label(): string {
        return tr('calendar.calendar.change_waiting', 'Change waiting');
      },
      tone: 'warning',
    },
    counter_proposed: {
      get label(): string {
        return tr('calendar.calendar.new_dates_suggested', 'New dates suggested');
      },
      tone: 'info',
    },
  };

/** Who is off on one day (T14, MT14): the type as the viewer may see it, and whether approved. */
export function DayDetail({
  view,
  types,
  date,
}: {
  readonly view: CalendarView;
  readonly types: readonly LeaveTypeLook[];
  readonly date: string;
}): JSX.Element {
  const off = view.entries.filter((e) => e.span.from <= date && date <= e.span.to);
  const cover = view.coverage.find((c) => c.date === date);
  const holidays = view.holidays.filter((h) => h.date === date);
  const name = (personId: string): string =>
    view.people.find((p) => p.personId === personId)?.displayName ?? '';
  const review = off.find((e) => tentative(e.status));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2.5">
        <p className="flex-1 font-display text-lg font-bold">{longDate(date)}</p>
        {cover === undefined || !cover.checked ? null : (
          <Badge size="sm" tone={cover.below ? 'danger' : 'neutral'}>
            {cover.below ? <icons.warning aria-hidden /> : null}
            {tr('calendar.calendar.of_in', '{{in}} of {{of}} in', {
              in: String(cover.in),
              of: String(cover.of),
            })}
          </Badge>
        )}
      </div>
      {off.length === 0 && holidays.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {tr('calendar.calendar.nobody_is_off', 'Nobody is off.')}
        </p>
      ) : (
        <List>
          {holidays.map((h) => (
            <ListItem
              key={`${h.locationKey}:${h.name}`}
              icon={<icons.flagged />}
              iconTone="neutral"
              description={tr(
                'calendar.calendar.public_holiday',
                'Public holiday · {{placeName}}',
                { placeName: placeName(h.locationKey) },
              )}
            >
              {h.name}
            </ListItem>
          ))}
          {off.map((e) => {
            const look = lookOf(types, e.leaveTypeKey);
            const status = STATUS[e.status] ?? { label: e.status, tone: 'neutral' as const };
            return (
              <ListItem
                key={e.requestId}
                leading={<Avatar name={name(e.personId)} />}
                description={tr('calendar.calendar.text', '{{name}} · {{spanLabel}}', {
                  name: look.name,
                  spanLabel: spanLabel(e.span.from, e.span.to),
                })}
                trailing={
                  <Badge size="sm" tone={status.tone} dot>
                    {status.label}
                  </Badge>
                }
              >
                {name(e.personId)}
              </ListItem>
            );
          })}
        </List>
      )}
      {off.some((e) => e.leaveTypeKey === null) ? (
        <p className="text-xs text-fg-subtle">
          {tr(
            'calendar.calendar.some_time_off_shows_as_off',
            'Some time off shows as “Off”: its type stays with the person’s manager and HR.',
          )}
        </p>
      ) : null}
      {review === undefined ? null : (
        <Button variant="primary" size="sm" asChild>
          <a href={`/time-off/approvals/waiting/${review.requestId}`}>
            {tr('calendar.calendar.review_s_request', 'Review {{firstName}}’s request', {
              firstName: firstName(name(review.personId)),
            })}
          </a>
        </Button>
      )}
    </div>
  );
}
