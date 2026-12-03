import { AssistantOffer, Badge } from '@reach/ui';
import { useEffect, useRef, useState, type JSX } from 'react';

import { t } from './i18n';

/**
 * What Kithena would do next on this page, in the assistant's own container
 * at the foot of the window (Reach's `AssistantOffer`), where the Inbox offers
 * its invitations and Documents says what it is reading. Never content of the
 * page: the page reads the same with it and without it.
 *
 * One suggestion at a time: a problem to put right or a gain worth taking,
 * one line on why, and the one press that does it. Putting it away brings the
 * next, and what was put away stays away while the browser is open.
 *
 * Every figure and every sentence is Time Off's own, computed from what the
 * page already holds. Nothing here writes: a press opens the screen that asks
 * and confirms.
 */
export interface Suggestion {
  /** Stable for what it is about, so putting it away is remembered. */
  readonly id: string;
  /** What to do, or what is so: "Take Mon 7 Dec: 1 day of leave for 4 days off". */
  readonly title: string;
  /** What it gets you, or what goes wrong otherwise. */
  readonly detail?: string;
  /** The press that does it: its word, and the screen that asks and confirms. Absent, it is only said. */
  readonly action?: string;
  readonly href?: string;
  /** Instead of `href`, where the press opens something on this page: a dialog that asks. */
  readonly onAction?: () => void;
  /** A model wrote some of its words: said so, before them. Time Off's own templates are not tagged. */
  readonly ai?: boolean;
}

const KEY = 'timeoff.suggestions.put-away';

/** The ids put away in this browser session. */
function putAway(): string[] {
  try {
    const kept: unknown = JSON.parse(sessionStorage.getItem(KEY) ?? '[]');
    return Array.isArray(kept) ? kept.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    // No storage, or something else's value under the key: nothing is put away.
    return [];
  }
}

export function Suggestions({
  items,
}: {
  readonly items: readonly Suggestion[];
}): JSX.Element | null {
  // Known once the browser has the page: the server never knows what was put away,
  // and a page drawn inside another (the Inbox's pane) has no window foot of its own.
  const [away, setAway] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (window.self === window.top) setAway(putAway());
  }, []);
  // The suggestion's own link: the button presses it, so the host follows it as it follows any link.
  const link = useRef<HTMLAnchorElement>(null);
  const shown = away === null ? undefined : items.find((s) => !away.includes(s.id));
  if (shown === undefined) return null;
  return (
    <>
      {shown.href === undefined ? null : (
        <a ref={link} href={shown.href} tabIndex={-1} aria-hidden className="sr-only">
          {shown.action}
        </a>
      )}
      <AssistantOffer
        {...(shown.detail === undefined ? {} : { detail: shown.detail })}
        {...(shown.action === undefined ||
        (shown.href === undefined && shown.onAction === undefined)
          ? {}
          : {
              action: shown.action,
              onAction:
                shown.onAction ??
                (() => {
                  link.current?.click();
                }),
            })}
        onDismiss={() => {
          const next = [...putAway().filter((id) => id !== shown.id), shown.id];
          setAway(next);
          try {
            sessionStorage.setItem(KEY, JSON.stringify(next));
          } catch {
            // Private windows and blocked storage: put away until the page is left.
          }
        }}
        // Clear of the tab bar under a finger.
        className="touch:bottom-24"
      >
        {shown.ai === true ? (
          <>
            <Badge tone="assistant" size="sm">
              {t('suggestions.ai', 'AI')}
            </Badge>{' '}
          </>
        ) : null}
        {shown.title}
      </AssistantOffer>
    </>
  );
}
