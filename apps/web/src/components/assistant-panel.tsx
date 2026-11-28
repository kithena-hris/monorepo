'use client';

import {
  AssistantComposer,
  AssistantMessage,
  AssistantPanel,
  Avatar,
  Badge,
  Button,
  Checkbox,
  Chip,
  ChipRow,
  formatList,
  icons,
  List,
  ListItem,
} from '@reach/ui';
import type { Route } from 'next';
import { useEffect, useRef, useState, type JSX } from 'react';

import { nudgeItem } from '../app/(app)/inbox/actions';
import { saveOwnSection } from '../app/(app)/people/actions';
import type { FoundDetail } from '../lib/ask-event';
import type { AssistantReply } from '../lib/assistant';
import type { InboxReply } from '../lib/inbox/ask';
import { Link } from '../lib/link';
import { t as tr } from '../lib/t';

/**
 * Ask Kithena's window (`assistant.tsx`), in a chunk of its own: the shell
 * keeps only the launcher, and this is fetched once the page's own code is in
 * (`kithena:warm`) or a pointer rests on the launcher, so it is here by the
 * time anybody opens it, and no page's first load carries it.
 */

export interface Turn {
  readonly id: number;
  readonly from: 'user' | 'assistant';
  readonly text: string;
  readonly people?: AssistantReply['people'];
  /** An answer about the Inbox: what to open, and a nudge where one is open (Z4). */
  readonly inbox?: InboxReply;
  /** What Kithena found by itself in their documents, to tick and save to their record. */
  readonly found?: FoundDetail;
}

/** Ask about your people: the two questions a chip offers above the box, every time. */
const suggestions = (): readonly string[] => [
  tr('components.assistant-panel.who_reports_to_me', 'Who reports to me?'),
  tr('components.assistant-panel.whats_waiting_for_me', 'What’s waiting for me?'),
];
/** On the Inbox, the questions about it (Z4). */
const inboxSuggestions = (): readonly string[] => [
  tr(
    'components.assistant-panel.what_do_i_need_to_do_this_week',
    'What do I need to do this week?',
  ),
  tr('components.assistant-panel.whats_waiting_on_others', 'What’s waiting on others?'),
];

export interface AssistantWindowProps {
  readonly turns: readonly Turn[];
  readonly draft: string;
  readonly busy: boolean;
  readonly onInbox: boolean;
  readonly setDraft: (draft: string) => void;
  readonly ask: (question: string) => void;
  readonly stop: () => void;
  readonly newChat: () => void;
  readonly minimise: () => void;
  readonly close: () => void;
}

export default function AssistantWindow({
  turns,
  draft,
  busy,
  onInbox,
  setDraft,
  ask,
  stop,
  newChat,
  minimise,
  close,
}: AssistantWindowProps): JSX.Element {
  const panel = useRef<HTMLDivElement>(null);
  // Straight into the question box on opening, and back to it after each answer.
  useEffect(() => {
    if (!busy) panel.current?.querySelector('textarea')?.focus();
  }, [busy]);

  return (
    <div
      ref={panel}
      // A window from the launcher at a desk; a compact card above the tab bar on a phone.
      className="fixed end-6 bottom-6 z-40 flex h-[min(36.25rem,calc(100dvh-3rem))] w-[25rem] max-w-[calc(100vw-3rem)] touch:inset-x-2.5 touch:end-2.5 touch:bottom-24 touch:h-[min(25rem,calc(100dvh-8rem))] touch:w-auto touch:max-w-none"
      onKeyDown={(event) => {
        // Escape folds it away, as minimise does: the conversation stays.
        if (event.key === 'Escape') minimise();
      }}
    >
      <AssistantPanel
        title={tr('components.assistant-panel.ask_kithena', 'Ask Kithena')}
        subtitle={tr(
          'components.assistant-panel.answers_with_only_what_you_can',
          'Answers with only what you can see',
        )}
        busy={busy}
        {...(turns.length === 0 ? {} : { onNewChat: newChat })}
        onMinimize={minimise}
        onClose={close}
        composer={
          <>
            <ChipRow
              aria-label={tr('components.assistant-panel.try_asking', 'Try asking')}
              className="px-4 pt-2"
            >
              {(onInbox ? inboxSuggestions() : suggestions()).map((text) => (
                <Chip
                  key={text}
                  disabled={busy}
                  onClick={() => {
                    ask(text);
                  }}
                >
                  {text}
                </Chip>
              ))}
            </ChipRow>
            <AssistantComposer
              value={draft}
              onValueChange={setDraft}
              onSubmit={ask}
              streaming={busy}
              onStop={stop}
              placeholder={
                onInbox
                  ? tr('components.assistant-panel.ask_about_your_inbox', 'Ask about your inbox…')
                  : tr('components.assistant-panel.ask_about_your_people', 'Ask about your people…')
              }
              disclaimer={
                <span className="inline-flex items-center gap-1.5 [&_svg]:size-3">
                  <icons.assistant aria-hidden />
                  {onInbox
                    ? tr(
                        'components.assistant-panel.opens_tasks_for_you_never_finishes_one',
                        'Opens tasks for you; never finishes one on its own.',
                      )
                    : tr(
                        'components.assistant-panel.read_only_sees_your_question_and',
                        'Read-only. Sees your question and field names, never values.',
                      )}
                </span>
              }
            />
          </>
        }
      >
        <AssistantMessage from="assistant">
          <p>
            {tr(
              'components.assistant-panel.hi_ask_me_about_the_people',
              'Hi! Ask me about the people in your company: who is in a team, who reports to whom, how many people work where, or what is waiting for you.',
            )}
          </p>
        </AssistantMessage>
        {turns.map((t) => (
          <AssistantMessage key={t.id} from={t.from}>
            {t.from === 'user' ? t.text : <p>{t.text}</p>}
            {t.inbox === undefined ? null : <InboxAnswer reply={t.inbox} onOpen={minimise} />}
            {t.found === undefined ? null : <FoundAnswer detail={t.found} />}
            {t.people !== undefined && t.people.length > 0 ? (
              <Mentioned people={t.people} onOpen={minimise} />
            ) : null}
          </AssistantMessage>
        ))}
        {busy ? <AssistantMessage from="assistant" streaming /> : null}
      </AssistantPanel>
    </div>
  );
}

/** What an Inbox answer offers: its items to open, and a nudge where one is open (Z4). */
function InboxAnswer({
  reply,
  onOpen,
}: {
  readonly reply: InboxReply;
  readonly onOpen: () => void;
}): JSX.Element | null {
  const [nudged, setNudged] = useState<string | null>(null);
  if (reply.items.length === 0 && reply.nudge === null) return null;
  const nudge = reply.nudge;
  return (
    <ChipRow aria-label={tr('components.assistant-panel.from_your_inbox', 'From your Inbox')}>
      {reply.items.map((i) => (
        <Button key={i.id} asChild size="xs" variant="secondary">
          <Link
            href={`/inbox/${i.lane}?item=${encodeURIComponent(i.id)}` as Route}
            onClick={onOpen}
          >
            {i.hint === null
              ? i.title
              : tr('components.assistant-panel.text', '{{title}} · {{hint}}', {
                  title: i.title,
                  hint: i.hint,
                })}
          </Link>
        </Button>
      ))}
      {nudge === null ? null : (
        <Chip
          disabled={nudged !== null}
          onClick={() => {
            void nudgeItem(nudge.itemId).then((done) => {
              setNudged(done.ok ? tr('components.assistant-panel.nudged', 'Nudged') : done.message);
            });
          }}
        >
          {nudged ?? nudge.label}
        </Chip>
      )}
    </ChipRow>
  );
}

/** How many details not found are named before the rest are counted. */
const NAMED = 6;

/**
 * What Kithena found in their own documents for what their record lacks: each
 * value with where it was read, ticked to begin with. Nothing reaches the
 * record until Save, and saving what HR asked for closes the ask.
 */
function FoundAnswer({ detail }: { readonly detail: FoundDetail }): JSX.Element {
  const [ticked, setTicked] = useState<ReadonlySet<string>>(
    () => new Set(detail.found.map((f) => f.key)),
  );
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const missing = detail.missing;
  return (
    <div className="flex flex-col gap-2.5">
      <List aria-label={tr('components.assistant-panel.what_kithena_found', 'What Kithena found')}>
        {detail.found.map((f) => (
          <ListItem
            key={f.key}
            description={
              f.title === null
                ? tr('components.assistant-panel.found_value', '{{value}} · p. {{page}}', {
                    value: f.value,
                    page: String(f.page),
                  })
                : tr(
                    'components.assistant-panel.found_value_in',
                    '{{value}} · {{title}}, p. {{page}}',
                    { value: f.value, title: f.title, page: String(f.page) },
                  )
            }
            leading={
              <Checkbox
                aria-label={tr('components.assistant-panel.save_label', 'Save {{label}}', {
                  label: f.label,
                })}
                checked={ticked.has(f.key)}
                disabled={saved !== null}
                onCheckedChange={(v) => {
                  const next = new Set(ticked);
                  if (v === true) next.add(f.key);
                  else next.delete(f.key);
                  setTicked(next);
                }}
              />
            }
            trailing={
              f.asked ? (
                <Badge size="sm" tone="accent">
                  {tr('components.assistant-panel.hr_asked', 'HR asked')}
                </Badge>
              ) : null
            }
          >
            {f.label}
          </ListItem>
        ))}
      </List>
      {saved === null ? (
        <Button
          variant="primary"
          size="sm"
          className="self-start"
          loading={busy}
          disabled={ticked.size === 0}
          onClick={() => {
            setBusy(true);
            const changed = Object.fromEntries(
              detail.found.filter((f) => ticked.has(f.key)).map((f) => [f.key, f.value]),
            );
            void saveOwnSection('', changed)
              .catch(() => ({
                ok: false as const,
                message: tr(
                  'components.assistant-panel.could_not_save',
                  'That could not be saved just now. Try again in a moment.',
                ),
              }))
              .then((r) => {
                setBusy(false);
                if (!r.ok) {
                  setSaved(r.message);
                  return;
                }
                const held =
                  r.held === undefined ? 0 : typeof r.held === 'number' ? r.held : r.held.length;
                setSaved(
                  held === 0
                    ? tr('components.assistant-panel.saved_to_your_record', 'Saved to your record.')
                    : tr(
                        'components.assistant-panel.saved_wait_for_hr',
                        'Saved. {{held}} wait for HR to approve.',
                        { held: String(held) },
                      ),
                );
              });
          }}
        >
          {tr('components.assistant-panel.save_to_your_record', 'Save {{count}} to your record', {
            count: String(ticked.size),
          })}
        </Button>
      ) : (
        <p role="status">{saved}</p>
      )}
      {missing.length === 0 ? null : (
        <p className="text-sm text-fg-muted">
          {missing.length <= NAMED
            ? tr(
                'components.assistant-panel.not_in_your_documents',
                'Not in your documents: {{list}}.',
                { list: formatList(missing) },
              )
            : tr(
                'components.assistant-panel.not_in_your_documents_more',
                'Not in your documents: {{list}}, and {{count}} more.',
                { list: missing.slice(0, NAMED).join(', '), count: String(missing.length - NAMED) },
              )}
        </p>
      )}
    </div>
  );
}

/** The people an answer names, each a way to their profile. */
function Mentioned({
  people,
  onOpen,
}: {
  readonly people: AssistantReply['people'];
  readonly onOpen: () => void;
}): JSX.Element {
  const shown = people.slice(0, 8);
  return (
    <ul
      className="flex flex-wrap gap-1.5"
      aria-label={tr('components.assistant-panel.people_in_this_answer', 'People in this answer')}
    >
      {shown.map((p) => (
        <li key={p.id}>
          <Button asChild size="sm" variant="ghost">
            <Link href={`/people/${p.id}` as Route} onClick={onOpen}>
              <Avatar size="xs" name={p.name} />
              {p.name}
            </Link>
          </Button>
        </li>
      ))}
    </ul>
  );
}
