import { Alert, AssistantCard, Badge, Button, Checkbox, List, ListItem, Spinner } from '@reach/ui';
import { useEffect, useState, type JSX } from 'react';

import type { Read } from './types';
import { t } from './i18n';

/**
 * Documents that answer HR (J1, J2, J6): what the record is waiting for from
 * you — asked for by HR, or missing — looked for in your own documents, for
 * you alone. Each value shows where it was read; nothing reaches the record
 * until you tick it and save, and saving it closes HR's ask.
 *
 * On a document it reads when asked (`Answers`). The library reads by itself
 * (`useLibraryRead`) and hands what it found to its host, which says it where
 * the reader talks to Kithena: every detail found, where, and which ones the
 * documents do not say.
 */

/** How many found details are listed before the rest are a press away. */
const TOP = 5;

/**
 * What was read this page load, by the documents it was read from: a tab left
 * and come back to does not have the model read the same documents again.
 * `asked` is what was looked for, so a record with less missing than before
 * is answered from the same read. A read that failed is not kept.
 * ponytail: memory only, so a reload reads again; it holds values from the
 * reader's own documents, which is why it is not written to browser storage.
 */
const reads = new Map<
  string,
  {
    readonly asked: ReadonlySet<string>;
    readonly result: Promise<Read<readonly Found[]>>;
    /** Its findings were handed to the host: said once, not on every visit. */
    told?: boolean;
  }
>();

/** For tests: a page load's reads, forgotten. */
export function forgetReads(): void {
  reads.clear();
}

export interface Waiting {
  readonly key: string;
  readonly label: string;
  readonly asked: boolean;
}

export interface Found extends Waiting {
  readonly value: string;
  readonly page: number;
  readonly documentId: string;
}

export interface AnswersProps {
  readonly onWaitingFor?: (() => Promise<readonly Waiting[]>) | undefined;
  readonly onLookFor?:
    ((documentIds: readonly string[]) => Promise<Read<readonly Found[]>>) | undefined;
  readonly onAnswer?:
    | ((
        changed: Readonly<Record<string, string>>,
      ) => Promise<
        | { readonly ok: true; readonly held?: readonly string[] | number }
        | { readonly ok: false; readonly message: string }
      >)
    | undefined;
}

/** What the library's own read found, for its host to say. */
export interface FoundInsight {
  /** Every detail found, with the name of the document it was read from. */
  readonly found: readonly (Found & { readonly title: string | null })[];
  /** What the record waits for and the documents do not say, by label. */
  readonly missing: readonly string[];
  /** How many of them HR asked for. */
  readonly asked: number;
}

/** What the record is waiting for from this person, once asked. */
function useWaiting(onWaitingFor: AnswersProps['onWaitingFor']): readonly Waiting[] | null {
  const [waiting, setWaiting] = useState<readonly Waiting[] | null>(null);
  useEffect(() => {
    if (onWaitingFor === undefined) return;
    let live = true;
    void onWaitingFor().then((w) => {
      if (live) setWaiting(w);
    });
    return () => {
      live = false;
    };
  }, [onWaitingFor]);
  return waiting;
}

/**
 * The library's read, by itself: once what the record waits for is known,
 * their own documents are read for it, and what was found is handed to
 * `onFound` once. While Kithena reads, what it reads for; null otherwise.
 * Nothing found, or a read that failed, says nothing; with nobody to hand it
 * to, nothing is read.
 */
export function useLibraryRead({
  documents,
  onWaitingFor,
  onLookFor,
  onFound,
}: {
  /** Where to look: their own newest documents, each with what changes when it does. */
  readonly documents: readonly {
    readonly id: string;
    readonly title: string;
    readonly updatedAt: string;
  }[];
  readonly onWaitingFor: AnswersProps['onWaitingFor'];
  readonly onLookFor: AnswersProps['onLookFor'];
  readonly onFound: ((insight: FoundInsight) => void) | undefined;
}): readonly Waiting[] | null {
  const waiting = useWaiting(onWaitingFor);
  const [reading, setReading] = useState(false);
  // A new version of a document here is read again: its date is part of where.
  const where = documents.map((d) => `${d.id}@${d.updatedAt}`).join();

  useEffect(() => {
    if (onLookFor === undefined || onFound === undefined) return;
    if (waiting === null || waiting.length === 0 || documents.length === 0) return;
    let live = true;
    const kept = reads.get(where);
    const read =
      kept !== undefined && waiting.every((w) => kept.asked.has(w.key))
        ? kept
        : {
            asked: new Set(waiting.map((w) => w.key)),
            result: onLookFor(documents.map((d) => d.id)),
          };
    if (read !== kept) reads.set(where, read);
    if (read.told !== true) setReading(true);
    void read.result.then((r) => {
      if (!r.ok && reads.get(where) === read) reads.delete(where);
      if (live) setReading(false);
      if (!r.ok || read.told === true) return;
      read.told = true;
      // What is no longer waited for is no longer offered.
      const found = r.data.filter((f) => waiting.some((w) => w.key === f.key));
      if (found.length === 0) return;
      onFound({
        found: found.map((f) => ({
          ...f,
          title: documents.find((d) => d.id === f.documentId)?.title ?? null,
        })),
        missing: waiting.filter((w) => !found.some((f) => f.key === w.key)).map((w) => w.label),
        asked: waiting.filter((w) => w.asked).length,
      });
    });
    return () => {
      live = false;
      setReading(false);
    };
    // `documents` is named by `where`; `onLookFor` and `onFound` are the host's and hold still.
  }, [waiting, where]);

  return reading ? waiting : null;
}

export function Answers({
  documentIds,
  titles,
  onWaitingFor,
  onLookFor,
  onAnswer,
}: {
  /** Where to look: this document. */
  readonly documentIds: readonly string[];
  readonly titles?: Readonly<Record<string, string>>;
} & AnswersProps): JSX.Element | null {
  const waiting = useWaiting(onWaitingFor);
  const [found, setFound] = useState<Read<readonly Found[]> | 'looking' | null>(null);
  const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
  const [saved, setSaved] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [all, setAll] = useState(false);

  if (onLookFor === undefined || onAnswer === undefined) return null;
  if (waiting === null || waiting.length === 0 || documentIds.length === 0) return null;
  const asked = waiting.filter((w) => w.asked).length;
  const look = (): void => {
    setFound('looking');
    void onLookFor(documentIds).then((r) => {
      setFound(r);
      if (r.ok) setTicked(new Set(r.data.map((f) => f.key)));
    });
  };
  const rows = found !== null && found !== 'looking' && found.ok ? found.data : [];
  const shown = all ? rows : rows.slice(0, TOP);

  return (
    <AssistantCard
      title={
        asked > 0
          ? t(
              'answers.hr_is_waiting_for_detail_from',
              {
                one: 'HR is waiting for {{count}} detail from you',
                other: 'HR is waiting for {{count}} details from you',
              },
              { count: asked },
            )
          : t(
              'answers.your_record_is_missing_detail',
              {
                one: 'Your record is missing {{count}} detail',
                other: 'Your record is missing {{count}} details',
              },
              { count: waiting.length },
            )
      }
      level={2}
      note={t(
        'answers.read_for_you_alone_nothing_is',
        'Read for you alone. Nothing is sent until you save it.',
      )}
    >
      {found === null ? (
        <Button variant="secondary" size="sm" className="self-start" onClick={look}>
          {documentIds.length === 1
            ? t('answers.look_in_this_document', 'Look in this document')
            : t('answers.look_in_your_documents', 'Look in your documents')}
        </Button>
      ) : found === 'looking' ? (
        <Spinner
          size="sm"
          label={t(
            'answers.kithena_is_reading_your_documents',
            'Kithena is reading your documents',
          )}
        />
      ) : !found.ok ? (
        <Alert tone="danger">{found.message}</Alert>
      ) : rows.length === 0 ? (
        <p className="text-sm text-fg-muted">
          {documentIds.length === 1
            ? t('answers.this_document_does_not_say_any', 'This document does not say any of them.')
            : t('answers.your_documents_do_not_say_any', 'Your documents do not say any of them.')}
        </p>
      ) : (
        <>
          <List aria-label={t('answers.what_kithena_found', 'What Kithena found')}>
            {shown.map((f) => (
              <ListItem
                key={f.key}
                description={t('answers.p', '{{value}} · {{value2}}, p. {{page}}', {
                  value: f.value,
                  value2: titles?.[f.documentId] ?? t('answers.this_document', 'this document'),
                  page: String(f.page),
                })}
                leading={
                  <Checkbox
                    aria-label={t('answers.save', 'Save {{label}}', { label: f.label })}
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
                      {t('answers.hr_asked', 'HR asked')}
                    </Badge>
                  ) : null
                }
              >
                {f.label}
              </ListItem>
            ))}
          </List>
          {rows.length <= TOP ? null : (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              aria-expanded={all}
              onClick={() => {
                setAll(!all);
              }}
            >
              {all
                ? t('answers.show_fewer', 'Show fewer')
                : t('answers.show_all', 'Show all {{count}}', { count: String(rows.length) })}
            </Button>
          )}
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
                  rows.filter((f) => ticked.has(f.key)).map((f) => [f.key, f.value]),
                );
                void onAnswer(changed).then((r) => {
                  setBusy(false);
                  if (!r.ok) {
                    setSaved(r.message);
                    return;
                  }
                  const held = typeof r.held === 'number' ? r.held : (r.held?.length ?? 0);
                  setSaved(
                    held === 0
                      ? t('answers.saved_to_your_record', 'Saved to your record.')
                      : t(
                          'answers.saved_wait_for_hr_to_approve',
                          'Saved. {{held}} wait for HR to approve.',
                          { held: String(held) },
                        ),
                  );
                });
              }}
            >
              {t('answers.save_to_your_record', 'Save {{size}} to your record', {
                size: String(ticked.size),
              })}
            </Button>
          ) : (
            <p className="text-sm">{saved}</p>
          )}
        </>
      )}
    </AssistantCard>
  );
}
