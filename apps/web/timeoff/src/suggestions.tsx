import { AssistantCard, AssistantOffer, Badge, Button, List, ListItem } from '@reach/ui';
import { useEffect, useRef, useState, type JSX, type ReactNode } from 'react';

import { t } from './i18n';

/**
 * What Kithena would do next on this page, at the page's foot: a problem to
 * put right or a gain worth taking, each with the one press that does it.
 *
 * The page's own content comes first and reads without it; the suggestions
 * are the last thing on the page, and the first of them is also offered at
 * the foot of the window (Reach's `AssistantOffer`, as the Inbox offers its
 * invitations), so it is seen without scrolling and put away with one press.
 *
 * Every figure and every sentence is Time Off's own, computed from what the
 * page already holds. Nothing here writes: an action opens the screen that
 * asks and confirms.
 */
export interface Suggestion {
  /** Stable for what it is about, so putting the offer away is remembered. */
  readonly id: string;
  /** The gain or the size of the problem, as a figure: "1 → 4", "−1.5", "18". */
  readonly figure?: string;
  /** A gain reads in the accent; a problem as a warning. */
  readonly kind: 'gain' | 'problem';
  /** What to do, as the row's name: "Take Fri 12 Nov". */
  readonly title: string;
  /** What it gets you, or what goes wrong otherwise. */
  readonly detail: ReactNode;
  /** The press that does it: its word, and the screen that asks and confirms. */
  readonly action: string;
  readonly href: string;
  /** The offer's one line, where the title alone would not say enough. */
  readonly offer?: string;
}

const KEY = 'timeoff.suggestion.put-away';

export function Suggestions({
  id,
  title,
  items,
  lead,
  note,
  ai = false,
  className,
}: {
  /** Its place in a grid of widgets: `widgetSpan(4)`. */
  readonly className?: string;
  /** The card's id, for an address that names it (`#suggestions`). */
  readonly id?: string;
  readonly title?: string;
  readonly items: readonly Suggestion[];
  /** One line over the rows: today in a sentence. */
  readonly lead?: ReactNode;
  /** Where the suggestions come from, under the rows. */
  readonly note?: ReactNode;
  /** A model wrote some of the words. */
  readonly ai?: boolean;
}): JSX.Element | null {
  const first = items[0];
  // The first row's own button: the offer presses it, so the host follows it as it follows any link.
  const link = useRef<HTMLAnchorElement>(null);
  // Offered once the browser has the page: the server never knows what was put away.
  const [offered, setOffered] = useState<string | null>(null);
  useEffect(() => {
    if (first === undefined) return;
    // A page drawn inside another (the Inbox's pane) has no window foot of its own.
    if (window.self !== window.top) return;
    let away: string | null = null;
    try {
      away = sessionStorage.getItem(KEY);
    } catch {
      // No storage: offered on each visit.
    }
    setOffered(away === first.id ? null : first.id);
  }, [first]);
  if (first === undefined && lead === undefined) return null;
  return (
    <>
      <AssistantCard
        level={2}
        {...(id === undefined ? {} : { id })}
        // Clear of the sticky header when an address scrolls to it.
        className={`scroll-mt-(--reach-sticky-top,6rem) ${className ?? ''}`}
        title={title ?? t('suggestions.kithena_suggests', 'Kithena suggests')}
        action={
          ai ? (
            <Badge tone="assistant" size="sm">
              {t('suggestions.ai', 'AI')}
            </Badge>
          ) : undefined
        }
        note={
          note ??
          t(
            'suggestions.note',
            'Worked out from your own time off and attendance. Nothing happens until you confirm it.',
          )
        }
      >
        {lead === undefined ? null : <p className="text-sm text-fg-muted">{lead}</p>}
        {items.length === 0 ? null : (
          <List aria-label={t('suggestions.suggestions', 'Suggestions')}>
            {items.map((s, index) => (
              <ListItem
                key={s.id}
                leading={
                  s.figure === undefined ? undefined : (
                    <Badge tone={s.kind === 'gain' ? 'accent' : 'warning'} size="lg">
                      {s.figure}
                    </Badge>
                  )
                }
                supporting={s.detail}
                // One press does it, named for the row it is on.
                trailing={
                  <Button size="sm" asChild>
                    <a
                      href={s.href}
                      ref={index === 0 ? link : undefined}
                      aria-label={`${s.action}: ${s.title}`}
                    >
                      {s.action}
                    </a>
                  </Button>
                }
              >
                {s.title}
              </ListItem>
            ))}
          </List>
        )}
      </AssistantCard>
      {first === undefined || offered !== first.id ? null : (
        <AssistantOffer
          action={first.action}
          onAction={() => {
            link.current?.click();
          }}
          onDismiss={() => {
            setOffered(null);
            try {
              sessionStorage.setItem(KEY, first.id);
            } catch {
              // Private windows and blocked storage: put away until the page is left.
            }
          }}
          // Clear of the tab bar under a finger.
          className="touch:bottom-24"
        >
          {first.offer ?? first.title}
        </AssistantOffer>
      )}
    </>
  );
}
