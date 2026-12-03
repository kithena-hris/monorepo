import { lazy, Suspense, useState, type JSX } from 'react';

import type { Outcome } from '../load';
import type { DecisionData } from '../approvals/decision';
import { shortDate, type Range } from '../approvals/words';
import { t } from '../i18n';
import { Suggestions } from '../suggestions';

/**
 * A clash (T15, §9.6): a request that would take the team below its minimum.
 * Not content of the calendar: it is offered in the assistant's container at
 * the window's foot, with why it matters (Time Off's line, TOF-088), and its
 * button opens the ways to solve it.
 *
 * Those ways are a chunk of their own, fetched on that press: a calendar with
 * no clash, or one nobody opens, never loads them.
 */
const ClashWays = lazy(() => import('./clash-ways').then((m) => ({ default: m.ClashWays })));

export function ClashCard({
  data,
  onSuggest,
  onDecide,
}: {
  readonly data: DecisionData;
  readonly onSuggest?:
    | ((
        requestId: string,
        proposals: readonly { readonly spans: readonly Range[] }[],
      ) => Promise<Outcome>)
    | undefined;
  readonly onDecide?:
    ((requestId: string, decision: 'approve' | 'decline') => Promise<Outcome>) | undefined;
}): JSX.Element | null {
  const [open, setOpen] = useState(false);
  // Kept once opened, so closing it is the dialog's own way out and not an unmount.
  const [asked, setAsked] = useState(false);
  const worst = data.belowMinimum.toSorted((a, b) => a.in - b.in)[0];
  if (worst === undefined || data.alternatives.length === 0) return null;
  const title = t(
    'calendar.clash.is_below_the_team_minimum',
    '{{date}} is below the team minimum',
    { date: shortDate(worst.date) },
  );
  return (
    <>
      <Suggestions
        items={[
          {
            id: `clash:${data.request.requestId}:${worst.date}`,
            title,
            detail:
              data.clash?.text ??
              t(
                'calendar.clash.ways_to_keep_the_team',
                {
                  one: 'There is {{count}} way to keep the team at its minimum.',
                  other: 'There are {{count}} ways to keep the team at its minimum.',
                },
                { count: data.alternatives.length },
              ),
            action: t('calendar.clash.see_the_ways', 'See the ways'),
            onAction: () => {
              setAsked(true);
              setOpen(true);
            },
            ...(data.clash?.ai === true ? { ai: true } : {}),
          },
        ]}
      />
      {asked ? (
        <Suspense fallback={null}>
          <ClashWays
            data={data}
            title={title}
            open={open}
            onOpenChange={setOpen}
            onSuggest={onSuggest}
            onDecide={onDecide}
          />
        </Suspense>
      ) : null}
    </>
  );
}
