import { AssistantActivity, AssistantOffer, Badge } from '@reach/ui';
import { useEffect, useState, type JSX } from 'react';

import { t } from './i18n';

/**
 * What Kithena would do next on this page, in the assistant's own container
 * at the foot of the window (Reach's `AssistantOffer`), where the Inbox, Time
 * Off and Documents put theirs. Never content of the page: the page reads the
 * same with it and without it.
 *
 * One suggestion at a time: what waits, one line on why, and the one press
 * that opens it. Putting it away brings the next, and what was put away stays
 * away while the browser is open.
 *
 * Every figure and every sentence is Performance's own, computed from what
 * the page already holds. Nothing here writes: a press opens the screen or
 * the dialog that asks and confirms. A remote cannot import another, so this
 * is Time Off's `suggestions.tsx` again, with Performance's key and its own
 * way of following a link.
 */
export interface Suggestion {
  /** Stable for what it is about, so putting it away is remembered. */
  readonly id: string;
  readonly title: string;
  readonly detail?: string | undefined;
  /** The press: its word, and where it goes or what it opens on this page. */
  readonly action?: string | undefined;
  readonly href?: string | undefined;
  readonly onAction?: (() => void) | undefined;
  /** A model wrote some of its words: said so, before them. */
  readonly ai?: boolean | undefined;
}

const KEY = 'performance.suggestions.put-away';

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
  onNavigate,
  working,
}: {
  readonly items: readonly Suggestion[];
  readonly onNavigate?: ((to: string) => void) | undefined;
  /**
   * Kithena is at work on something for this page: said in the same place,
   * over its waves, in place of an offer for as long as the work takes.
   */
  readonly working?: { readonly label: string; readonly detail?: string | undefined } | undefined;
}): JSX.Element | null {
  // Known once the browser has the page: the server never knows what was put away,
  // and a page drawn inside another (the Inbox's pane) has no window foot of its own.
  const [away, setAway] = useState<readonly string[] | null>(null);
  useEffect(() => {
    if (window.self === window.top) setAway(putAway());
  }, []);
  if (working !== undefined)
    return (
      <AssistantActivity
        label={working.label}
        {...(working.detail === undefined ? {} : { detail: working.detail })}
        className="touch:bottom-24"
      />
    );
  const shown = away === null ? undefined : items.find((s) => !away.includes(s.id));
  if (shown === undefined) return null;
  const { href } = shown;
  const press =
    shown.onAction ??
    (href === undefined
      ? undefined
      : () => {
          if (onNavigate === undefined) window.location.assign(href);
          else onNavigate(href);
        });
  return (
    <AssistantOffer
      {...(shown.detail === undefined ? {} : { detail: shown.detail })}
      {...(shown.action === undefined || press === undefined
        ? {}
        : { action: shown.action, onAction: press })}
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
  );
}

/**
 * Kithena at work for a page with nothing else at its foot: mounted only
 * while the work runs. A page with `Suggestions` hands it `working` instead,
 * so the two never sit on each other.
 */
export function Working({
  label,
  detail,
}: {
  readonly label: string;
  readonly detail?: string | undefined;
}): JSX.Element {
  return <Suggestions items={[]} working={{ label, detail }} />;
}
