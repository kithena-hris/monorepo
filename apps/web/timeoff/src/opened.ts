import { useEffect, useRef, useState } from 'react';

/**
 * What a list's rows open onto, kept: a row's detail is read once, when the
 * row is first opened or, for the first few, ahead of that once the browser
 * is idle, so opening a row shows what is already here.
 *
 * The details that came with the page are here from the start (`seed`). All
 * of it is forgotten when the page is drawn again (`version`): a decision
 * taken changes the balances and the cover the next one is read against.
 *
 * Read ahead one at a time, each after the one before has answered: the host
 * runs what it is asked in turn, and a press on Approve must never wait
 * behind a row of reads nobody asked for yet.
 */

/** How many rows are read before anybody opens them. */
const AHEAD = 5;

export function useOpened<T>({
  version,
  seed,
  ids,
  onRead,
}: {
  /** Changes when the page was drawn again: the server's own instant, or its answer. */
  readonly version: unknown;
  /** The details the page came with, by id. */
  readonly seed: readonly (readonly [string, T])[];
  /** The rows, in the order they are listed. */
  readonly ids: readonly string[];
  /** One row's detail from the host, or `null` when it has none to give. */
  readonly onRead: ((id: string) => Promise<unknown>) | undefined;
}): {
  /** A row's detail, when it is here. */
  readonly get: (id: string) => T | undefined;
  /** A row was opened: its detail is asked for unless it is here or on its way. */
  readonly want: (id: string) => void;
} {
  const store = useRef<{ version: unknown; read: Map<string, T>; asked: Set<string> }>({
    version,
    read: new Map(),
    asked: new Set(),
  });
  if (store.current.version !== version)
    store.current = { version, read: new Map(), asked: new Set() };
  for (const [id, detail] of seed) store.current.read.set(id, detail);
  const [, redraw] = useState(0);
  const read = useRef(onRead);
  read.current = onRead;

  const want = (id: string): Promise<void> => {
    const { read: here, asked } = store.current;
    const ask = read.current;
    if (here.has(id) || asked.has(id) || ask === undefined) return Promise.resolve();
    asked.add(id);
    const mine = store.current;
    return ask(id).then(
      (detail) => {
        // An answer to a page that has since been drawn again says nothing about this one.
        if (store.current !== mine || detail === null || detail === undefined) return;
        mine.read.set(id, detail as T);
        redraw((n) => n + 1);
      },
      () => {
        mine.asked.delete(id);
      },
    );
  };

  const first = ids.slice(0, AHEAD).join('|');
  useEffect(() => {
    let gone = false;
    const ahead = async (): Promise<void> => {
      for (const id of first === '' ? [] : first.split('|')) {
        if (gone) return;
        await want(id);
      }
    };
    if (typeof window.requestIdleCallback === 'function') {
      const idle = window.requestIdleCallback(() => void ahead(), { timeout: 3000 });
      return () => {
        gone = true;
        window.cancelIdleCallback(idle);
      };
    }
    const timer = window.setTimeout(() => void ahead(), 1500);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
    // `want` reads through refs: the rows and the page's version are what it depends on.
  }, [first, version]);

  return {
    get: (id) => store.current.read.get(id),
    want: (id) => {
      void want(id);
    },
  };
}
