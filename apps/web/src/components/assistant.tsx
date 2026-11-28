'use client';

import { AssistantActivity, AssistantLauncher } from '@reach/ui';
import { usePathname } from 'next/navigation';
import { lazy, Suspense, useEffect, useRef, useState, type JSX } from 'react';

import { askAssistant } from '../app/assistant/actions';
import { askInbox } from '../app/(app)/inbox/actions';
import {
  ASK_EVENT,
  FOUND_EVENT,
  WORKING_EVENT,
  type FoundDetail,
  type WorkingDetail,
} from '../lib/ask-event';
import { aboutInbox } from '../lib/inbox/ask';
import type { Turn } from './assistant-panel';
import { t as tr } from '../lib/t';

/**
 * Ask Kithena (design B4, MA A4): a small window grown out of the launcher in
 * the bottom corner of every page, or ⌘J from anywhere. About 400 by 580 on a
 * desk; a compact card above the tab bar on a phone. Never full height, never
 * full screen, and no dimming: the page behind keeps working, so a person
 * chip, a scroll or a profile is still a click away while the chat stays put.
 * Minimise folds it back into the launcher and keeps the conversation; Close
 * ends it. It opens when somebody opens it: an answer that arrives while it is
 * shut (one Kithena found by itself, or one asked for and minimised) is
 * counted on the launcher until it is opened and read. While Kithena works on
 * something for the page, waves of light at the window's foot say what and why.
 *
 * It asks every module the company has (`lib/assistant.ts`) and answers as the
 * person asking, with only what they could see themselves. The conversation
 * lives in the panel and nowhere else: closed and opened again it is still
 * there, and a reload starts afresh. Follow-ups work because each question is
 * sent with the ones before it — never with their answers.
 */

const loadWindow = () => import('./assistant-panel');
const AssistantWindow = lazy(loadWindow);

export function Assistant(): JSX.Element {
  // Open, or folded into the launcher; the conversation outlives either.
  const [open, setOpen] = useState(false);
  const [turns, setTurns] = useState<readonly Turn[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  // Answers that arrived while it was shut: counted on the launcher until it is opened.
  const [unread, setUnread] = useState(0);
  const shut = useRef(true);
  useEffect(() => {
    shut.current = !open;
    if (open) setUnread(0);
  }, [open]);
  const arrived = (): void => {
    if (shut.current) setUnread((n) => n + 1);
  };
  // What Kithena is working on for the page by itself, by who said so.
  const [working, setWorking] = useState<
    Readonly<Record<string, { readonly what: string; readonly why?: string | undefined }>>
  >({});
  const next = useRef(0);
  // A stopped question's answer is dropped when it arrives: a server action
  // cannot be called back, only ignored.
  const asked = useRef(0);

  // ⌘J (Ctrl+J elsewhere) opens it from anywhere, and closes it again.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        setOpen((was) => !was);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
    };
  }, []);

  // A screen hands over a question (a quick look on Home): open, with it in
  // the box to read, change and send.
  useEffect(() => {
    const onAsk = (event: Event): void => {
      if (!(event instanceof CustomEvent) || typeof event.detail !== 'string') return;
      setDraft(event.detail);
      setOpen(true);
    };
    window.addEventListener(ASK_EVENT, onAsk);
    return () => {
      window.removeEventListener(ASK_EVENT, onAsk);
    };
  }, []);

  // A screen hands over what Kithena found by itself (Documents, for what a
  // record lacks): an answer to save from, waiting behind the launcher's count.
  useEffect(() => {
    const onFound = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return;
      const detail = event.detail as FoundDetail | null;
      if (detail === null || !Array.isArray(detail.found) || detail.found.length === 0) return;
      setTurns((all) => [
        ...all,
        {
          id: next.current++,
          from: 'assistant',
          text: tr(
            'components.assistant.found_in_your_documents',
            {
              one: 'I read your documents and found {{count}} detail your record is missing. Tick what to save.',
              other:
                'I read your documents and found {{count}} details your record is missing. Tick what to save.',
            },
            { count: detail.found.length },
          ),
          found: detail,
        },
      ]);
      arrived();
    };
    window.addEventListener(FOUND_EVENT, onFound);
    return () => {
      window.removeEventListener(FOUND_EVENT, onFound);
    };
  }, []);

  // A screen says Kithena is working on something for it, and when it stops.
  useEffect(() => {
    const onWorking = (event: Event): void => {
      if (!(event instanceof CustomEvent)) return;
      const { id, what, why } = event.detail as WorkingDetail;
      setWorking((all) => {
        const rest = Object.fromEntries(Object.entries(all).filter(([who]) => who !== id));
        return what === null ? rest : { ...rest, [id]: { what, why } };
      });
    };
    window.addEventListener(WORKING_EVENT, onWorking);
    return () => {
      window.removeEventListener(WORKING_EVENT, onWorking);
    };
  }, []);

  // The window's code, once the page's own is in: never part of a first load.
  useEffect(() => {
    if (performance.getEntriesByName('kithena:warm').length > 0) {
      void loadWindow();
      return;
    }
    const watch = new PerformanceObserver((list) => {
      if (list.getEntriesByName('kithena:warm').length === 0) return;
      watch.disconnect();
      void loadWindow();
    });
    watch.observe({ type: 'mark', buffered: true });
    return () => {
      watch.disconnect();
    };
  }, []);

  const pathname = usePathname();
  const onInbox = pathname.startsWith('/inbox');
  const ask = (question: string): void => {
    const earlier = turns.filter((t) => t.from === 'user').map((t) => t.text);
    const mine = ++asked.current;
    setTurns((all) => [...all, { id: next.current++, from: 'user', text: question }]);
    setDraft('');
    setBusy(true);
    // About the Inbox: answered from it, here (Z4); anything else goes to the assistant.
    if (onInbox || aboutInbox(question)) {
      void askInbox(question)
        .catch(() => ({
          text: tr(
            'components.assistant.sorry_i_couldnt_read_your_inbox',
            'Sorry, I couldn’t read your Inbox just now.',
          ),
          items: [],
          nudge: null,
        }))
        .then((reply) => {
          if (mine !== asked.current) return;
          setTurns((all) => [
            ...all,
            { id: next.current++, from: 'assistant', text: reply.text, inbox: reply },
          ]);
          setBusy(false);
          arrived();
        });
      return;
    }
    void askAssistant(question, earlier)
      .catch(() => ({
        text: tr(
          'components.assistant.sorry_i_couldnt_reach_kithena_just',
          'Sorry, I couldn’t reach Kithena just now. Could you try again in a moment?',
        ),
        people: [],
        from: [],
      }))
      .then((reply) => {
        if (mine !== asked.current) return;
        setTurns((all) => [
          ...all,
          { id: next.current++, from: 'assistant', text: reply.text, people: reply.people },
        ]);
        setBusy(false);
        arrived();
      });
  };

  // The page's own work first; an answer on its way counts while nobody watches it arrive.
  const doing =
    Object.values(working)[0] ??
    (busy && !open
      ? {
          what: tr('components.assistant.kithena_is_answering', 'Kithena is answering'),
          // The question it is answering, as it was asked.
          why: turns.findLast((t) => t.from === 'user')?.text,
        }
      : undefined);
  const activity =
    doing === undefined ? null : (
      // Clear of the tab bar under a finger, as the launcher is.
      <AssistantActivity label={doing.what} detail={doing.why} className="touch:bottom-24" />
    );

  if (!open) {
    return (
      <>
        {activity}
        <AssistantLauncher
          label={tr('components.assistant.ask_kithena', 'Ask Kithena')}
          shortcut="assistant"
          count={unread}
          onOpen={() => {
            setOpen(true);
          }}
          onPointerEnter={() => {
            void loadWindow();
          }}
          // The corner on a desk; clear of the tab bar under a finger.
          className="fixed end-6 bottom-6 z-40 touch:end-4 touch:bottom-24"
        />
      </>
    );
  }

  return (
    <>
      {activity}
      <Suspense fallback={null}>
        <AssistantWindow
          turns={turns}
          draft={draft}
          busy={busy}
          onInbox={onInbox}
          setDraft={setDraft}
          ask={ask}
          stop={() => {
            asked.current += 1;
            setBusy(false);
          }}
          newChat={() => {
            asked.current += 1;
            setTurns([]);
            setBusy(false);
          }}
          minimise={() => {
            setOpen(false);
          }}
          close={() => {
            // Ends the conversation: a stopped answer's reply is dropped when it comes.
            asked.current += 1;
            setTurns([]);
            setBusy(false);
            setDraft('');
            setOpen(false);
          }}
        />
      </Suspense>
    </>
  );
}
