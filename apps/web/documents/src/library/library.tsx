import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  CardToolbar,
  type DataColumn,
  DataTable,
  type DataTableSort,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Field,
  FieldControl,
  FieldLabel,
  formatList,
  icons,
  Input,
  List,
  ListItem,
  PageHeader,
  tallyFigures,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
  Skeleton,
  useArrival,
  usePages,
  VirtualList,
  type VirtualListProps,
  Widget,
  WidgetGrid,
  dateFormat,
  formatNumber,
  ViewMenu,
  ViewMenuSection,
} from '@reach/ui';
import { useCallback, useEffect, useMemo, useRef, useState, type JSX } from 'react';

import { useTyped } from '../held';
import { Loaded, type Loadable } from '../load';
import { ShareDialog } from '../share';
import { AccessBadge, DocIcon, StatusBadge, meta, shortDate, useWrite } from '../shared';
import { useLibraryRead, type AnswersProps, type FoundInsight } from '../answers';
import { AcrossAnswer } from '../document/reading';
import type {
  Answer,
  Created,
  FilingSuggestion,
  GrantInput,
  LibraryData,
  Outcome,
  QueueKey,
  Read,
  Row,
  StartUpload,
} from '../types';
import { ShareQuestion, UploadDialog, type UploadInput, type UploadPreset } from '../upload';
import { AskBar, useRecentQuestions } from './ask-bar';
import { DraftDialog, type DraftProps } from './draft';
import { FiltersDialog, readFilter } from './filters';
import { LettersDialog, type LettersProps } from './letters';
import { SplitDialog, type SplitProps } from './split';
import { t as tr } from '../i18n';

/**
 * Documents, on one page, from one read (B1, B2, B6, H1, H3; MD1, MH1, MH6).
 *
 * The header starts everything; under it, what needs this person, then the
 * list, with everything that shapes it on one line at its head: what it shows,
 * the field that searches it or asks Kithena, its conditions, its order and
 * its grouping. It loads as it scrolls, a hundred at a time, narrowed and
 * ordered where the rows are. While Kithena reads their own documents for what
 * their record lacks, the host is told, and what it found is the host's to say.
 * At a queue's address it is that queue. Every filter is the address.
 */

export interface LibraryProps {
  readonly load: Loadable<LibraryData>;
  readonly onFilter?: ((patch: Readonly<Record<string, string | null>>) => void) | undefined;
  readonly onNavigate?: ((href: string) => void) | undefined;
  readonly onStartUpload?: StartUpload | undefined;
  readonly onUpload?: ((input: UploadInput) => Promise<Created>) | undefined;
  readonly onShare?:
    ((documentId: string, grants: readonly GrantInput[]) => Promise<Outcome>) | undefined;
  readonly onAskAfterUpload?: ((ask: boolean) => Promise<Outcome>) | undefined;
  readonly onCreateSection?:
    | ((input: {
        name: string;
        kind: 'personal' | 'company';
        documentIds: readonly string[];
      }) => Promise<Created>)
    | undefined;
  readonly onChangeSection?:
    | ((
        sectionId: string,
        input: { add?: readonly string[]; remove?: readonly string[]; delete?: boolean },
      ) => Promise<Outcome>)
    | undefined;
  readonly onDecideAccess?: ((requestId: string, grant: boolean) => Promise<Outcome>) | undefined;
  readonly onAsk?:
    | ((input: {
        personId: string;
        typeKey: string;
        dueOn: string | null;
        message: string;
      }) => Promise<Outcome>)
    | undefined;
  readonly onRemind?: ((requestId: string) => Promise<Outcome>) | undefined;
  /** K8: an email to whoever a signature request waits on now, and nobody else. */
  readonly onRemindSigners?: ((envelopeId: string) => Promise<Outcome>) | undefined;
  readonly onRestore?: ((documentId: string) => Promise<Outcome>) | undefined;
  readonly onConfirmDeletion?: ((documentIds: readonly string[]) => Promise<Outcome>) | undefined;
  /**
   * H1, H3: the page of a queue after `after`, for a list that loads as it
   * scrolls: `{ rows, next }`, or null when it could not be read.
   */
  readonly onLoadMoreQueue?: ((queue: string, after: string) => Promise<unknown>) | undefined;
  /**
   * B1: the page of the list after `after`, read with what the first was read
   * with: `{ rows, next }`, or null when it could not be read.
   */
  readonly onLoadMoreRows?:
    | ((list: Readonly<Record<string, string | boolean | null>>, after: string) => Promise<unknown>)
    | undefined;
  /** B4: a question across what this person may open. */
  readonly onAskAcross?: ((question: string) => Promise<Read<Answer>>) | undefined;
  /** C1: what an upload looks like it is. */
  readonly onSuggest?:
    ((uploadId: string, name: string) => Promise<Read<FilingSuggestion>>) | undefined;
  /** J2: what the record is waiting for, looked for in your own documents. */
  readonly onWaitingFor?: AnswersProps['onWaitingFor'];
  readonly onLookFor?: AnswersProps['onLookFor'];
  /** J2: what Kithena found by itself in their documents, for the host to say and save. */
  readonly onFound?: ((insight: FoundInsight) => void) | undefined;
  /**
   * Kithena is working on something for this page by itself, said in words,
   * or null when it has stopped: the host shows it, wherever it shows work.
   */
  readonly onWorking?: ((what: string | null, why?: string) => void) | undefined;
  /** G3: letters from a template, one per person (HR). */
  readonly onPreviewLetters?: LettersProps['onPreviewLetters'];
  readonly onGenerateLetters?: LettersProps['onGenerateLetters'];
  /** §14.2: a document drafted with Kithena, filed and sent to sign (HR). */
  readonly onDraftDocument?: DraftProps['onDraftDocument'];
  readonly onPreviewDraft?: DraftProps['onPreviewDraft'];
  readonly onFileDraft?: DraftProps['onFileDraft'];
  /** C2: a scanned stack split into its documents (HR). */
  readonly onProposeSplit?: SplitProps['onProposeSplit'];
  readonly onFileSplit?: SplitProps['onFileSplit'];
}

export function Library(props: LibraryProps): JSX.Element {
  const { load } = props;
  if (load.status === 'loading') {
    return (
      <Skeleton
        shape="page"
        label={tr('library.library.loading_your_documents', 'Loading your documents')}
      />
    );
  }
  return (
    <div className="flex flex-col gap-6">
      {load.status === 'error' ? (
        <PageHeader title={tr('library.library.documents', 'Documents')} />
      ) : null}
      <Loaded load={load} what={tr('library.library.your_documents', 'your documents')}>
        {(data) => <Ready data={data} {...props} />}
      </Loaded>
    </div>
  );
}

const href = (id: string) => `/documents/d/${id}`;

/** Questions to start from, offered when the field is focused and empty. */
const STARTERS = (): readonly string[] => [
  tr('library.library.starter_expiring', 'What expires in the next three months?'),
  tr('library.library.starter_notice', 'What is my notice period?'),
  tr('library.library.starter_unsigned', 'Which documents are still waiting for a signature?'),
];

/** What was typed reads as a question, not as words to find. */
const asksKithena = (typed: string): boolean =>
  typed.trim().endsWith('?') || typed.trim().split(/\s+/u).length >= 4;

function Ready({
  data,
  ...props
}: { readonly data: LibraryData } & Omit<LibraryProps, 'load'>): JSX.Element {
  const [uploading, setUploading] = useState<UploadPreset | null>(null);
  const [asking, setAsking] = useState<{ id: string; title: string } | null>(null);
  const [sharing, setSharing] = useState<{ id: string; title: string } | null>(null);
  const [newSection, setNewSection] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const [lettering, setLettering] = useState(false);
  const [drafting, setDrafting] = useState(false);
  // Kithena answers across what they may open; nothing deleted is read.
  const asks = props.onAskAcross !== undefined && !data.deleted;
  // One field: a word or two narrows the list, a question is Kithena's to answer on Enter.
  const [query, type] = useTyped(data.q, (q) =>
    props.onFilter?.({ q: q === '' || (asks && asksKithena(q)) ? null : q }),
  );
  const [answer, setAnswer] = useState<{ q: string; a: Answer | null; error?: string } | null>(
    null,
  );
  const [recent, remember] = useRecentQuestions();
  // The front of Documents: the whole list, unfiltered.
  const front =
    data.queue === null &&
    !data.deleted &&
    data.q === '' &&
    data.show === 'all' &&
    (data.filter ?? '') === '';
  // HR's follow-up, at a queue's address; anywhere else, the list.
  const queued = data.queue !== null && !data.deleted;
  const askAcross = (asked: string = query): void => {
    const q = asked.trim();
    if (props.onAskAcross === undefined || q === '') return;
    setAnswer({ q, a: null });
    remember(q);
    void props.onAskAcross(q).then((r) => {
      setAnswer(r.ok ? { q, a: r.data } : { q, a: null, error: r.message });
    });
  };
  // Their own documents are read for what their record still lacks, at the front only.
  const reading = useLibraryRead({
    documents: front ? (data.own ?? NO_DOCUMENTS) : NO_DOCUMENTS,
    onWaitingFor: props.onWaitingFor,
    onLookFor: props.onLookFor,
    onFound: props.onFound,
  });
  // The host says so while it reads, and stops saying so when this page is left.
  const working = useRef(props.onWorking);
  useEffect(() => {
    working.current = props.onWorking;
  });
  const own = data.own?.length ?? 0;
  useEffect(() => {
    if (reading === null) return;
    // What it is doing, and why: how many documents, and what the record lacks.
    working.current?.(
      tr(
        'library.library.reading_your_documents',
        { one: 'Reading your document', other: 'Reading your {{count}} documents' },
        { count: own },
      ),
      tr('library.library.your_record_is_missing', 'Your record is missing {{details}}', {
        details: formatList(reading.map((w) => w.label)),
      }),
    );
    return () => {
      working.current?.(null);
    };
  }, [reading, own]);
  const [filtering, setFiltering] = useState(false);
  const filter = useMemo(() => readFilter(data.filter), [data.filter]);
  // Held while what they close over holds, so opening a dialog redraws no row.
  const { onNavigate, onRestore, onChangeSection, onRemindSigners } = props;
  const columns = useMemo(
    () =>
      documentColumns({
        deleted: data.deleted,
        sections: data.sections,
        onNavigate,
        onShare: setSharing,
        onRestore,
        onChangeSection,
        onRemindSigners,
      }),
    [data.deleted, data.sections, onNavigate, onRestore, onChangeSection, onRemindSigners],
  );
  const upload = (preset: Partial<UploadPreset> = {}): void => {
    setUploading({
      typeKey: null,
      subjectPersonId: null,
      requestId: null,
      sectionId: data.show.startsWith('section:') ? data.show.slice(8) : null,
      ...preset,
    });
  };

  const asking_ = answer !== null && answer.a === null && answer.error === undefined;
  const ask = (
    <AskBar
      value={query}
      onValueChange={type}
      // While Kithena reads, for a question or by itself, the field says so.
      loading={asking_ || reading !== null}
      suggestions={STARTERS()}
      recent={recent}
      {...(queued ? {} : { className: 'min-w-56 flex-1' })}
      {...(asks
        ? {
            onAsk: (asked: string) => {
              // Cleared, the answer goes with the question; words stay a search.
              if (asked.trim() === '') setAnswer(null);
              else if (asksKithena(asked)) askAcross(asked);
            },
          }
        : {})}
    />
  );
  const heard =
    answer === null ? null : answer.a === null ? (
      answer.error === undefined ? null : (
        <Alert tone="danger">{answer.error}</Alert>
      )
    ) : (
      <div className="motion-safe:animate-enter">
        <AcrossAnswer question={answer.q} answer={answer.a} onNavigate={props.onNavigate} />
      </div>
    );

  return (
    <>
      <PageHeader
        title={tr('library.library.documents', 'Documents')}
        figures={tallyFigures(
          {
            label: tr('library.library.figure_documents', 'documents'),
            value: data.total,
          },
          [
            {
              label: tr('library.library.figure_need_you', 'need you'),
              value: data.needsYou.length,
              tone: 'warning',
            },
          ],
        ).map((f) => ({ label: f.label, value: f.value, ...(f.tone ? { tone: f.tone } : {}) }))}
        // One line under the title on every tab, so the page holds still between them.
        description={
          data.deleted
            ? tr(
                'library.library.deleted_documents_wait_30_days_then',
                'Deleted documents wait 30 days, then are gone. A legal hold keeps them.',
              )
            : data.queue !== null
              ? tr(
                  'library.library.compliance_description',
                  'What is missing from people’s files, expiring soon or due for deletion.',
                )
              : tr('library.library.every_document_you_can_open', 'Every document you can open.')
        }
        actions={
          <>
            {data.viewer.hr && props.onDraftDocument !== undefined ? (
              <Button
                variant="secondary"
                startIcon={<icons.assistant aria-hidden />}
                onClick={() => {
                  setDrafting(true);
                }}
              >
                {tr('library.library.draft_with_kithena', 'Draft with Kithena')}
              </Button>
            ) : null}
            <Button
              variant="primary"
              startIcon={<icons.upload aria-hidden />}
              onClick={() => {
                upload();
              }}
            >
              {tr('library.library.add', 'Add')}
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="secondary"
                  aria-label={tr('library.library.more', 'More')}
                  startIcon={<icons.more aria-hidden />}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem
                  onSelect={() => {
                    setNewSection(true);
                  }}
                >
                  {tr('library.library.new_section', 'New section')}
                </DropdownMenuItem>
                {data.viewer.hr && props.onGenerateLetters !== undefined ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      setLettering(true);
                    }}
                  >
                    {tr('library.library.generate_letters', 'Generate letters')}
                  </DropdownMenuItem>
                ) : null}
                {data.viewer.hr && props.onProposeSplit !== undefined ? (
                  <DropdownMenuItem
                    onSelect={() => {
                      setSplitting(true);
                    }}
                  >
                    {tr('library.library.split_a_scan', 'Split a scan')}
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {queued ? ask : null}
      {queued ? heard : null}

      {/* What waits on them, above the list. */}
      {front && data.needsYou.length > 0 ? (
        <WidgetGrid>
          <NeedsYou data={data} props={props} onUpload={upload} />
        </WidgetGrid>
      ) : null}

      {data.queue !== null && !data.deleted ? (
        <>
          <Select value={data.queue} onValueChange={(queue) => props.onFilter?.({ queue })}>
            <SelectTrigger
              aria-label={tr('library.library.show', 'Show')}
              className="w-80 max-w-full"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(['missing', 'expiring', 'to_delete'] as const).map((key) => (
                <SelectItem key={key} value={key}>
                  {QUEUE_TITLES[key]} (
                  {formatNumber(data.tiles.find((tile) => tile.key === key)?.count ?? 0)})
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {/* A queue of its own each: the rows arrive again, and none is carried over. */}
          <QueueList key={data.queue} data={data} {...props} />
        </>
      ) : (
        <section
          className="flex flex-col gap-3"
          aria-label={tr('library.library.every_document', 'Every document')}
        >
          {heard}
          {/* One surface: what shapes the list is the head of the list, on one line. */}
          <Card>
            <CardToolbar className="flex-row flex-wrap items-center gap-2">
              <ShowPicker
                data={data}
                onShow={(show) =>
                  props.onFilter?.(
                    show === 'deleted'
                      ? { show: null, deleted: 'true' }
                      : { show: show === 'all' ? null : show, deleted: null },
                  )
                }
                onNew={() => {
                  setNewSection(true);
                }}
              />
              {ask}
              <Button
                variant="secondary"
                startIcon={<icons.filter aria-hidden />}
                onClick={() => {
                  setFiltering(true);
                }}
              >
                {tr('library.library.filters', 'Filters')}
                {filter.conditions.length === 0 ? null : (
                  <Badge tone="accent" size="sm">
                    {filter.conditions.length}
                  </Badge>
                )}
              </Button>
              {/* How the library is laid out, not which documents: one menu, at the row's end. */}
              <span className="ms-auto">
                <ViewMenu>
                  <ViewMenuSection label={tr('library.library.sort_by', 'Sort by')}>
                    <Select
                      value={data.sort ?? SORTS[0]}
                      onValueChange={(sort) =>
                        props.onFilter?.({ sort: sort === SORTS[0] ? null : sort })
                      }
                    >
                      <SelectTrigger
                        aria-label={tr('library.library.sort_by', 'Sort by')}
                        size="sm"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {SORTS.map((key) => (
                          <SelectItem key={key} value={key}>
                            {SORT_LABELS[key]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </ViewMenuSection>
                  <ViewMenuSection label={tr('library.library.group_by', 'Group by')}>
                    <Select
                      value={data.group ?? UNGROUPED}
                      onValueChange={(group) =>
                        props.onFilter?.({ group: group === UNGROUPED ? null : group })
                      }
                    >
                      <SelectTrigger
                        aria-label={tr('library.library.group_by', 'Group by')}
                        size="sm"
                      >
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNGROUPED}>
                          {tr('library.library.no_grouping', 'No grouping')}
                        </SelectItem>
                        {GROUPS.map((key) => (
                          <SelectItem key={key} value={key}>
                            {GROUP_LABELS[key]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </ViewMenuSection>
                </ViewMenu>
              </span>
            </CardToolbar>
            {data.rows.length === 0 ? (
              <EmptyState
                icon={<icons.folder />}
                title={
                  data.q !== ''
                    ? tr('library.library.nothing_matches', 'Nothing matches “{{q}}”', {
                        q: data.q,
                      })
                    : filter.conditions.length > 0
                      ? tr(
                          'library.library.nothing_matches_filters',
                          'Nothing matches these filters',
                        )
                      : tr('library.library.nothing_here_yet', 'Nothing here yet')
                }
                description={
                  data.deleted
                    ? tr(
                        'library.library.nothing_has_been_deleted_in_the',
                        'Nothing has been deleted in the last 30 days.',
                      )
                    : filter.conditions.length > 0
                      ? tr(
                          'library.library.change_or_clear_the_filters',
                          'Change the conditions, or clear them to see every document.',
                        )
                      : tr(
                          'library.library.add_a_document_or_choose_another',
                          'Add a document, or choose another section.',
                        )
                }
                {...(filter.conditions.length === 0
                  ? {}
                  : {
                      action: (
                        <Button
                          variant="secondary"
                          onClick={() => {
                            props.onFilter?.({ filter: null });
                          }}
                        >
                          {tr('library.library.clear_filters', 'Clear filters')}
                        </Button>
                      ),
                    })}
              />
            ) : (
              // A list of its own for each way it is asked for: the rows arrive again.
              <DocumentList
                key={`${data.show}|${data.q}|${data.filter ?? ''}|${data.sort ?? ''}|${data.group ?? ''}|${String(data.deleted)}`}
                data={data}
                columns={columns}
                onFilter={props.onFilter}
                onLoadMoreRows={props.onLoadMoreRows}
              />
            )}
          </Card>
          <FiltersDialog
            open={filtering}
            onOpenChange={setFiltering}
            types={data.types}
            filter={filter}
            onApply={(next) =>
              props.onFilter?.({
                filter: next.conditions.length === 0 ? null : JSON.stringify(next),
              })
            }
          />
        </section>
      )}

      {uploading === null ? null : (
        <UploadDialog
          open
          onOpenChange={(open) => {
            if (!open) setUploading(null);
          }}
          hr={data.viewer.hr}
          types={data.types}
          people={data.people}
          preset={uploading}
          onStartUpload={props.onStartUpload}
          onUpload={props.onUpload}
          onSuggest={props.onSuggest}
          onDone={(id, title, typed) => {
            // A typed document follows its type's access; only one's own gets the question.
            if (!typed && data.viewer.askAfterUpload) setAsking({ id, title });
          }}
        />
      )}
      <ShareQuestion
        open={asking !== null}
        title={asking?.title ?? ''}
        onKeep={() => {
          setAsking(null);
        }}
        onShare={() => {
          setSharing(asking);
          setAsking(null);
        }}
        onStopAsking={
          props.onAskAfterUpload === undefined
            ? undefined
            : () => {
                void props.onAskAfterUpload?.(false);
              }
        }
      />
      {sharing === null ? null : (
        <ShareDialog
          open
          onOpenChange={(open) => {
            if (!open) setSharing(null);
          }}
          title={sharing.title}
          documentId={sharing.id}
          grants={[]}
          people={data.people}
          me={data.viewer.personId}
          hr={data.viewer.hr}
          onShare={props.onShare}
        />
      )}
      {drafting ? (
        <DraftDialog
          open
          onOpenChange={setDrafting}
          onDraftDocument={props.onDraftDocument}
          onPreviewDraft={props.onPreviewDraft}
          onFileDraft={props.onFileDraft}
          onDone={(to) => {
            setDrafting(false);
            props.onNavigate?.(to);
          }}
        />
      ) : null}
      {lettering ? (
        <LettersDialog
          open
          onOpenChange={setLettering}
          templates={data.templates ?? []}
          people={data.people}
          onPreviewLetters={props.onPreviewLetters}
          onGenerateLetters={props.onGenerateLetters}
          onDone={() => {
            props.onFilter?.({ q: null });
          }}
        />
      ) : null}
      {splitting ? (
        <SplitDialog
          open
          onOpenChange={setSplitting}
          types={data.types}
          people={data.people}
          onStartUpload={props.onStartUpload}
          onProposeSplit={props.onProposeSplit}
          onFileSplit={props.onFileSplit}
        />
      ) : null}
      <NewSection
        open={newSection}
        onOpenChange={setNewSection}
        hr={data.viewer.hr}
        onCreate={props.onCreateSection}
        onCreated={(id) => props.onFilter?.({ show: `section:${id}` })}
      />
    </>
  );
}

const NO_DOCUMENTS: NonNullable<LibraryData['own']> = [];

/** The orders Documents answers, the first its own: newest first. */
const SORTS = ['updated:desc', 'updated:asc', 'name:asc', 'name:desc'] as const;
const SORT_LABELS: Record<(typeof SORTS)[number], string> = {
  get 'updated:desc'(): string {
    return tr('library.library.newest_first', 'Newest first');
  },
  get 'updated:asc'(): string {
    return tr('library.library.oldest_first', 'Oldest first');
  },
  get 'name:asc'(): string {
    return tr('library.library.name_a_to_z', 'Name, A to Z');
  },
  get 'name:desc'(): string {
    return tr('library.library.name_z_to_a', 'Name, Z to A');
  },
};

/** What the list can be grouped by; Documents sends each group's rows together. */
const GROUPS = ['type', 'person', 'access', 'month'] as const;
const UNGROUPED = 'none';
const GROUP_LABELS: Record<(typeof GROUPS)[number], string> = {
  get type(): string {
    return tr('library.library.group_by_type', 'By document type');
  },
  get person(): string {
    return tr('library.library.group_by_person', 'By person');
  },
  get access(): string {
    return tr('library.library.group_by_access', 'By access');
  },
  get month(): string {
    return tr('library.library.group_by_month', 'By month updated');
  },
};

const MONTH = dateFormat({ month: 'long', year: 'numeric', timeZone: 'UTC' });

/** The heading a row sits under, for each grouping: the same cut Documents ordered them by. */
const HEADING: Record<(typeof GROUPS)[number], (row: Row) => string> = {
  type: (row) => row.typeName ?? tr('library.library.no_type', 'No type'),
  person: (row) =>
    row.subject?.name ?? tr('library.library.not_about_a_person', 'Not about one person'),
  access: (row) =>
    row.confidential
      ? tr('library.library.confidential', 'Confidential')
      : row.level === 'shared'
        ? tr('library.library.shared', 'Shared')
        : tr('library.library.private', 'Private'),
  // The month as Documents cut it: the instant's own, not this browser's.
  month: (row) => MONTH.format(new Date(`${row.updatedAt.slice(0, 7)}-01T00:00:00Z`)),
};

/**
 * The list (B1): its first page as the host drew it, each page after as the
 * reader nears the end, and only the rows near the view drawn. The window
 * scrolls it, so the count of what is loaded and the way back to the top are
 * the table's own. A header orders it where the rows are, as the picker does.
 */
function DocumentList({
  data,
  columns,
  onFilter,
  onLoadMoreRows,
}: {
  readonly data: LibraryData;
  readonly columns: readonly DataColumn<Row>[];
  readonly onFilter: LibraryProps['onFilter'];
  readonly onLoadMoreRows: LibraryProps['onLoadMoreRows'];
}): JSX.Element {
  const { show, q, deleted, filter = '', sort = '', group = null } = data;
  const more = useCallback(
    async (after: string) => {
      const page = (await onLoadMoreRows?.({ show, q, deleted, filter, sort, group }, after)) as {
        readonly rows: readonly Row[];
        readonly next: string | null;
      } | null;
      return page == null ? null : { items: page.rows, next: page.next };
    },
    [onLoadMoreRows, show, q, deleted, filter, sort, group],
  );
  const pages = usePages(
    data.rows,
    data.rowsNext ?? null,
    onLoadMoreRows === undefined ? undefined : more,
  );
  const [by = 'updated', direction = 'desc'] = (data.sort ?? SORTS[0]).split(':');
  const heading = (GROUPS as readonly string[]).includes(group ?? '')
    ? HEADING[group as (typeof GROUPS)[number]]
    : undefined;
  return (
    <DataTable<Row>
      label={tr('library.library.documents', 'Documents')}
      rows={pages.items}
      rowId={rowId}
      describeRow={rowTitle}
      fill
      arrive
      columns={columns}
      {...(heading === undefined ? {} : { groupBy: heading })}
      {...(pages.loadMore === undefined ? {} : { onEndReached: pages.loadMore })}
      loadingMore={pages.loading}
      total={Math.max(data.rowsTotal ?? 0, pages.items.length)}
      sort={{ columnId: by, direction: direction === 'asc' ? 'ascending' : 'descending' }}
      onSortChange={(next: DataTableSort | null) => {
        const asked =
          next === null
            ? SORTS[0]
            : `${next.columnId}:${next.direction === 'ascending' ? 'asc' : 'desc'}`;
        onFilter?.({ sort: asked === SORTS[0] ? null : asked });
      }}
    />
  );
}

/** How many rows a widget names before it offers the rest. */
const TOP = 5;

/** What waits on this person: a document asked of them, one to sign or read, or access to decide. */
function NeedsYou({
  data,
  props,
  onUpload,
}: {
  readonly data: LibraryData;
  readonly props: Omit<LibraryProps, 'load'>;
  readonly onUpload: (preset?: Partial<UploadPreset>) => void;
}): JSX.Element {
  const [allNeeds, setAllNeeds] = useState(false);
  const needs = allNeeds ? data.needsYou : data.needsYou.slice(0, TOP);
  return (
    <Widget
      flush
      // The row's whole width: nothing sits beside it now.
      span={4}
      className="motion-safe:animate-arrive"
      icon={<icons.inbox aria-hidden />}
      title={tr('library.library.needs_you', 'Needs you')}
      {...(data.needsYou.length === 0
        ? {}
        : {
            meta: (
              <Badge tone="accent" size="sm">
                {data.needsYou.length}
              </Badge>
            ),
          })}
      {...(data.needsYou.length <= TOP
        ? {}
        : {
            footer: (
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={allNeeds}
                onClick={() => {
                  setAllNeeds(!allNeeds);
                }}
              >
                {allNeeds
                  ? tr('library.library.show_fewer', 'Show fewer')
                  : tr('library.library.show_all_count', 'Show all {{count}}', {
                      count: String(data.needsYou.length),
                    })}
              </Button>
            ),
          })}
    >
      {data.needsYou.length === 0 ? (
        <EmptyState
          icon={<icons.approve />}
          title={tr('library.library.nothing_needs_you', 'Nothing needs you')}
          description={tr(
            'library.library.requests_and_signatures_show_here',
            'A document asked of you, or one to sign or read, shows here.',
          )}
        />
      ) : (
        <List>
          {needs.map((n) => (
            <ListItem
              key={n.id}
              icon={
                n.kind === 'request' ? (
                  <icons.upload />
                ) : n.kind === 'sign' ? (
                  <icons.edit />
                ) : n.kind === 'acknowledge' ? (
                  <icons.document />
                ) : (
                  <icons.locked />
                )
              }
              iconTone="accent"
              description={[
                n.detail,
                n.dueOn === null
                  ? null
                  : tr('library.library.due', 'Due {{dueOn}}', { dueOn: shortDate(n.dueOn) }),
              ]
                .filter(Boolean)
                .join(' · ')}
              trailing={
                n.kind === 'request' ? (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      onUpload({
                        typeKey: n.typeKey,
                        subjectPersonId: data.viewer.personId,
                        requestId: n.id,
                      });
                    }}
                  >
                    {tr('library.library.add_it', 'Add it')}
                  </Button>
                ) : n.kind === 'sign' || n.kind === 'acknowledge' ? (
                  <Button size="sm" variant="primary" asChild>
                    <a
                      href={
                        n.kind === 'sign'
                          ? `/documents/envelopes/${n.id}`
                          : href(n.documentId ?? '')
                      }
                    >
                      {n.kind === 'sign'
                        ? tr('library.library.review_and_sign', 'Review and sign')
                        : tr('library.library.read_it', 'Read it')}
                    </a>
                  </Button>
                ) : (
                  <AccessDecision id={n.id} onDecide={props.onDecideAccess} />
                )
              }
            >
              {n.title}
            </ListItem>
          ))}
        </List>
      )}
    </Widget>
  );
}

function AccessDecision({
  id,
  onDecide,
}: {
  readonly id: string;
  readonly onDecide: LibraryProps['onDecideAccess'];
}): JSX.Element {
  const write = useWrite();
  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        variant="secondary"
        disabled={write.pending}
        onClick={() => {
          write.run(() => onDecide?.(id, false) ?? Promise.resolve({ ok: true }));
        }}
      >
        {tr('library.library.refuse', 'Refuse')}
      </Button>
      <Button
        size="sm"
        variant="primary"
        disabled={write.pending}
        onClick={() => {
          write.run(() => onDecide?.(id, true) ?? Promise.resolve({ ok: true }));
        }}
      >
        {tr('library.library.grant', 'Grant')}
      </Button>
    </div>
  );
}

const QUEUE_TITLES: Record<QueueKey, string> = {
  get to_sign(): string {
    return tr('library.library.waiting_for_a_signature', 'Waiting for a signature');
  },
  get expiring(): string {
    return tr('library.library.expiring_in_60_days', 'Expiring in 60 days');
  },
  get missing(): string {
    return tr('library.library.missing_from_peoples_files', 'Missing from people’s files');
  },
  get to_delete(): string {
    return tr('library.library.retention_ended', 'Retention ended');
  },
};

type QueueRow = LibraryData['queueRows'][number];

/**
 * One of HR's queues (H1, H3): its first page as the host drew it, each page
 * after as the reader nears the end, and only the rows near the view drawn.
 * The window scrolls it, so the count of what is loaded and the way back to
 * the top are the list's own.
 */
function QueueList({
  data,
  ...props
}: { readonly data: LibraryData } & Omit<LibraryProps, 'load'>): JSX.Element {
  const queue = data.queue ?? 'expiring';
  const [asking, setAsking] = useState<{ personId: string; typeKey: string; name: string } | null>(
    null,
  );
  const write = useWrite();
  const { onLoadMoreQueue, onRemind } = props;
  const more = useCallback(
    async (after: string) => {
      const page = (await onLoadMoreQueue?.(queue, after)) as {
        readonly rows: readonly QueueRow[];
        readonly next: string | null;
      } | null;
      return page == null ? null : { items: page.rows, next: page.next };
    },
    [onLoadMoreQueue, queue],
  );
  const pages = usePages(
    data.queueRows,
    data.queueNext ?? null,
    onLoadMoreQueue === undefined ? undefined : more,
  );
  const arrival = useArrival();
  // Of the rows loaded: what is not on screen yet is not deleted unseen.
  const deletable = pages.items
    .filter((r) => r.action === 'confirm_delete')
    .map((r) => r.documentId ?? '');
  const renderItem = useCallback<VirtualListProps<QueueRow>['renderItem']>(
    (r, index, row) => {
      const { className, style } = arrival(index);
      return (
        <ListItem
          key={r.id}
          {...row}
          {...(className === undefined ? {} : { className })}
          {...(style === undefined ? {} : { style })}
          leading={
            r.person === null ? (
              <DocIconFor kind={r.kind} />
            ) : (
              <Avatar name={r.person.name} size="lg" />
            )
          }
          description={r.detail}
          trailing={
            (r.action === 'sign' || r.action === 'view') &&
            r.requestId !== null &&
            queue === 'to_sign' ? (
              <Button size="sm" variant={r.action === 'sign' ? 'primary' : 'secondary'} asChild>
                <a href={`/documents/envelopes/${r.requestId}`}>
                  {r.action === 'sign'
                    ? tr('library.library.sign', 'Sign')
                    : tr('library.library.open', 'Open')}
                </a>
              </Button>
            ) : r.action === 'view' && r.documentId !== null ? (
              <Button size="sm" variant="secondary" asChild>
                <a href={href(r.documentId)}>{tr('library.library.open', 'Open')}</a>
              </Button>
            ) : r.action === 'remind' && r.requestId !== null ? (
              <Remind id={r.requestId} onRemind={onRemind} />
            ) : r.action === 'ask' && r.person !== null && r.typeKey !== null ? (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  if (r.person !== null && r.typeKey !== null) {
                    setAsking({
                      personId: r.person.personId,
                      typeKey: r.typeKey,
                      name: r.person.name,
                    });
                  }
                }}
              >
                {tr('library.library.ask', 'Ask')}
              </Button>
            ) : r.documentId === null ? null : (
              <Badge tone={r.tone} size="sm">
                {r.dueOn === null ? tr('library.library.due_2', 'Due') : shortDate(r.dueOn)}
              </Badge>
            )
          }
        >
          {r.title}
        </ListItem>
      );
    },
    [arrival, onRemind, queue],
  );
  return (
    <section className="flex flex-col gap-3" aria-label={QUEUE_TITLES[queue]}>
      {queue === 'to_delete' && deletable.length > 0 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            variant="danger"
            loading={write.pending}
            onClick={() => {
              write.run(
                () => props.onConfirmDeletion?.(deletable) ?? Promise.resolve({ ok: true }),
              );
            }}
          >
            {tr('library.library.delete', 'Delete')} {deletable.length}
          </Button>
        </div>
      ) : null}
      {write.error === null ? null : (
        <Alert tone="danger" title={tr('library.library.not_deleted', 'Not deleted')}>
          {write.error}
        </Alert>
      )}
      <VirtualList
        label={QUEUE_TITLES[queue]}
        items={pages.items}
        itemKey={queueRowId}
        scroll="page"
        listItems
        estimateItemHeight={64}
        {...(pages.loadMore === undefined ? {} : { onEndReached: pages.loadMore })}
        loadingMore={pages.loading}
        total={Math.max(data.queueTotal ?? 0, pages.items.length)}
        renderItem={renderItem}
        empty={
          <EmptyState
            icon={<icons.success />}
            title={tr('library.library.nothing_in_this_queue', 'Nothing in this queue')}
          />
        }
      />
      {asking === null ? null : (
        <AskDialog
          open
          onOpenChange={(open) => {
            if (!open) setAsking(null);
          }}
          personId={asking.personId}
          name={asking.name}
          typeKey={asking.typeKey}
          types={data.types}
          onAsk={props.onAsk}
        />
      )}
    </section>
  );
}

const queueRowId = (row: QueueRow): string => row.id;

const DocIconFor = ({ kind }: { readonly kind: Row['kind'] }): JSX.Element => (
  <DocIcon kind={kind} />
);

export function Remind({
  id,
  onRemind,
}: {
  readonly id: string;
  readonly onRemind: ((id: string) => Promise<Outcome>) | undefined;
}): JSX.Element {
  const write = useWrite();
  const [sent, setSent] = useState(false);
  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={write.pending || sent}
      onClick={() => {
        write.run(
          () => onRemind?.(id) ?? Promise.resolve({ ok: true }),
          () => {
            setSent(true);
          },
        );
      }}
    >
      {sent ? tr('library.library.reminded', 'Reminded') : tr('library.library.remind', 'Remind')}
    </Button>
  );
}

/** Asking somebody for a document (H2, MH3): a task in their Inbox. */
export function AskDialog({
  open,
  onOpenChange,
  personId,
  name,
  typeKey,
  types,
  onAsk,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly personId: string;
  readonly name: string;
  readonly typeKey: string;
  readonly types: LibraryData['types'];
  readonly onAsk: LibraryProps['onAsk'];
}): JSX.Element {
  const first = name.split(' ')[0] ?? name;
  const [key, setKey] = useState(typeKey);
  const typeName = types.find((t) => t.key === key)?.name ?? 'document';
  const [message, setMessage] = useState(
    tr(
      'library.library.hi_we_need_your_a_photo',
      'Hi {{first}}, we need your {{toLowerCase}}. A photo is fine.',
      { first, toLowerCase: typeName.toLowerCase() },
    ),
  );
  const write = useWrite();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {tr('library.library.ask_for_a_document', 'Ask {{first}} for a document', { first })}
          </DialogTitle>
          <DialogDescription>
            {first}{' '}
            {tr(
              'library.library.gets_a_task_in_their_inbox',
              'gets a task in their Inbox; their upload is filed and ticked off here.',
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <Field required>
            <FieldLabel>{tr('library.library.document', 'Document')}</FieldLabel>
            <Select value={key} onValueChange={setKey}>
              <FieldControl>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
              </FieldControl>
              <SelectContent>
                {types
                  .filter((t) => t.filedTo === 'person')
                  .map((t) => (
                    <SelectItem key={t.key} value={t.key}>
                      {t.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>{tr('library.library.message', 'Message')}</FieldLabel>
            <FieldControl>
              <Input
                value={message}
                maxLength={2000}
                onChange={(e) => {
                  setMessage(e.target.value);
                }}
              />
            </FieldControl>
          </Field>
          {write.error === null ? null : (
            <Alert tone="danger" title={tr('library.library.not_sent', 'Not sent')}>
              {write.error}
            </Alert>
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {tr('library.library.cancel', 'Cancel')}
          </Button>
          <Button
            variant="primary"
            loading={write.pending}
            onClick={() => {
              write.run(
                () =>
                  onAsk?.({ personId, typeKey: key, dueOn: null, message }) ??
                  Promise.resolve({ ok: true }),
                () => {
                  onOpenChange(false);
                },
              );
            }}
          >
            {tr('library.library.send', 'Send')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** One dropdown for what the list shows (B6): views, company sections, then your own. */
function ShowPicker({
  data,
  onShow,
  onNew,
}: {
  readonly data: LibraryData;
  readonly onShow: (show: string) => void;
  readonly onNew: () => void;
}): JSX.Element {
  const company = data.sections.filter((s) => s.kind === 'company');
  const mine = data.sections.filter((s) => s.kind === 'personal');
  return (
    <Select
      value={data.deleted ? 'deleted' : data.show}
      onValueChange={(v) => {
        if (v === '__new') onNew();
        else onShow(v);
      }}
    >
      <SelectTrigger aria-label={tr('library.library.show', 'Show')} className="w-52 max-w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          <SelectItem value="all">
            {tr('library.library.all_documents', 'All documents')}
          </SelectItem>
          <SelectItem value="about-me">{tr('library.library.about_me', 'About me')}</SelectItem>
          <SelectItem value="shared">
            {tr('library.library.shared_with_me', 'Shared with me')}
          </SelectItem>
          <SelectItem value="mine">{tr('library.library.my_own', 'My own')}</SelectItem>
          <SelectItem value="company">{tr('library.library.company', 'Company')}</SelectItem>
          {data.viewer.hr ? (
            <SelectItem value="people">
              {tr('library.library.people_files', 'People files')}
            </SelectItem>
          ) : null}
        </SelectGroup>
        {company.length === 0 ? null : (
          <>
            <SelectSeparator />
            <SelectGroup>
              <SelectLabel>
                {tr('library.library.company_set_up_by_hr', 'Company · set up by HR')}
              </SelectLabel>
              {company.map((s) => (
                <SelectItem key={s.id} value={`section:${s.id}`}>
                  {s.name} ({s.count})
                </SelectItem>
              ))}
            </SelectGroup>
          </>
        )}
        <SelectSeparator />
        <SelectGroup>
          <SelectLabel>
            {tr('library.library.yours_only_you_see_these', 'Yours · only you see these')}
          </SelectLabel>
          {mine.map((s) => (
            <SelectItem key={s.id} value={`section:${s.id}`}>
              {s.name} ({s.count})
            </SelectItem>
          ))}
          <SelectItem value="__new">
            {tr('library.library.new_section_2', 'New section…')}
          </SelectItem>
        </SelectGroup>
        <SelectSeparator />
        <SelectGroup>
          <SelectItem value="deleted">
            {tr('library.library.recently_deleted', 'Recently deleted')}
          </SelectItem>
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}

const rowId = (row: Row): string => row.id;
const rowTitle = (row: Row): string => row.title;

interface RowContext {
  readonly deleted: boolean;
  readonly sections: LibraryData['sections'];
  readonly onNavigate: LibraryProps['onNavigate'];
  readonly onShare: (doc: { id: string; title: string }) => void;
  readonly onRestore: LibraryProps['onRestore'];
  readonly onChangeSection: LibraryProps['onChangeSection'];
  readonly onRemindSigners: LibraryProps['onRemindSigners'];
}

/**
 * Every document this person can open, one row each. Name and Updated order
 * the list, and Documents does the ordering: a header's `sortBy` only marks it.
 */
function documentColumns(ctx: RowContext): readonly DataColumn<Row>[] {
  const open = (id: string) => (event: { preventDefault: () => void }) => {
    if (ctx.onNavigate === undefined) return;
    event.preventDefault();
    ctx.onNavigate(href(id));
  };
  return [
    {
      id: 'name',
      header: tr('library.library.name', 'Name'),
      sortBy: (row) => row.title,
      cell: (row) => (
        <div className="flex min-w-0 items-center gap-3">
          <DocIcon kind={row.kind} />
          <div className="min-w-0">
            {ctx.deleted ? (
              <span className="font-semibold">{row.title}</span>
            ) : (
              <a
                href={href(row.id)}
                onClick={open(row.id)}
                className="font-semibold hover:underline"
              >
                {row.title}
              </a>
            )}
            <p className="truncate text-sm text-fg-muted">{meta(row)}</p>
          </div>
        </div>
      ),
    },
    {
      id: 'access',
      header: tr('library.library.access', 'Access'),
      hideOnCard: true,
      cell: (row) => <AccessBadge row={row} />,
    },
    {
      id: 'who',
      header: tr('library.library.who_can_see_it', 'Who can see it'),
      hideOnCard: true,
      cell: (row) => <span className="text-sm text-fg-muted">{row.who.label}</span>,
    },
    {
      id: 'updated',
      header: tr('library.library.updated', 'Updated'),
      sortBy: (row) => row.updatedAt,
      cell: (row) => <span className="text-sm text-fg-muted">{shortDate(row.updatedAt)}</span>,
    },
    {
      id: 'status',
      header: tr('library.library.status', 'Status'),
      cardTrailing: true,
      cell: (row) => <RowStatus row={row} />,
    },
    {
      id: 'actions',
      header: <span className="sr-only">{tr('library.library.actions', 'Actions')}</span>,
      width: '3rem',
      cell: (row) => <RowActions row={row} ctx={ctx} open={open(row.id)} />,
    },
  ];
}

function RowStatus({ row }: { readonly row: Row }): JSX.Element {
  const signing = row.signing ?? null;
  return (
    <div className="flex flex-col items-start gap-1">
      <StatusBadge status={row.status} />
      {signing === null ? null : <SigningBadge signing={signing} />}
    </div>
  );
}

/** Restore, or the row's menu: open, share, remind the signers, file in a section of mine. */
function RowActions({
  row,
  ctx,
  open,
}: {
  readonly row: Row;
  readonly ctx: RowContext;
  readonly open: (event: { preventDefault: () => void }) => void;
}): JSX.Element {
  const write = useWrite();
  const [reminded, setReminded] = useState(false);
  const signing = row.signing ?? null;
  const mine = ctx.sections.filter((s) => s.kind === 'personal');
  if (ctx.deleted) {
    return (
      <Button
        size="sm"
        variant="secondary"
        loading={write.pending}
        onClick={() => {
          write.run(() => ctx.onRestore?.(row.id) ?? Promise.resolve({ ok: true }));
        }}
      >
        {tr('library.library.restore', 'Restore')}
      </Button>
    );
  }
  const { onRemindSigners, onChangeSection } = ctx;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-label={tr('library.library.more_for', 'More for {{title}}', { title: row.title })}
          startIcon={<icons.more aria-hidden />}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem asChild>
          <a href={href(row.id)} onClick={open}>
            {tr('library.library.open', 'Open')}
          </a>
        </DropdownMenuItem>
        {row.mine && !row.aboutMe ? (
          <DropdownMenuItem
            onSelect={() => {
              ctx.onShare({ id: row.id, title: row.title });
            }}
          >
            {tr('library.library.share', 'Share…')}
          </DropdownMenuItem>
        ) : null}
        {signing?.canRemind === true && onRemindSigners !== undefined ? (
          <DropdownMenuItem
            disabled={reminded}
            onSelect={() => {
              write.run(
                () => onRemindSigners(signing.envelopeId),
                () => {
                  setReminded(true);
                },
              );
            }}
          >
            {reminded
              ? tr('library.library.reminder_sent_to', 'Reminder sent to {{join}}', {
                  join: signing.waitingOn.join(', '),
                })
              : signing.waitingOn.length === 0
                ? tr(
                    'library.library.send_reminder_to_next_signer',
                    'Send reminder email to the next signer',
                  )
                : tr('library.library.send_reminder_email_to', 'Send reminder email to {{value}}', {
                    value: formatList(signing.waitingOn),
                  })}
          </DropdownMenuItem>
        ) : null}
        {mine.length === 0 ? null : <DropdownMenuSeparator />}
        {mine.map((s) => {
          const inIt = row.sectionIds.includes(s.id);
          return (
            <DropdownMenuItem
              key={s.id}
              onSelect={() => {
                write.run(
                  () =>
                    onChangeSection?.(s.id, inIt ? { remove: [row.id] } : { add: [row.id] }) ??
                    Promise.resolve({ ok: true }),
                );
              }}
            >
              {inIt
                ? tr('library.library.remove_from', 'Remove from {{name}}', { name: s.name })
                : tr('library.library.add_to', 'Add to {{name}}', { name: s.name })}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * A row's signatures at a glance (K10): "2 of 5 signed · 3 pending" while it
 * is out, "All 5 signed" once sealed.
 */
function SigningBadge({ signing }: { readonly signing: NonNullable<Row['signing']> }): JSX.Element {
  const pending = signing.of - signing.signed;
  if (signing.status === 'completed') {
    return (
      <Badge tone="success" size="sm">
        {tr('library.library.all_signed', 'All {{of}} signed', { of: String(signing.of) })}
      </Badge>
    );
  }
  if (signing.status !== 'sent') {
    return (
      <Badge tone="neutral" size="sm">
        {signing.status === 'voided'
          ? tr('library.library.signing_cancelled', 'Signing cancelled')
          : tr('library.library.signing_declined', 'Signing declined')}
      </Badge>
    );
  }
  return (
    <Badge tone="warning" size="sm">
      {tr(
        'library.library.of_signed_pending',
        '{{signed}} of {{of}} signed · {{pending}} pending',
        { signed: String(signing.signed), of: String(signing.of), pending: String(pending) },
      )}
    </Badge>
  );
}

/** A personal section (B5, MD5): one field; sections organise, they never share. */
function NewSection({
  open,
  onOpenChange,
  hr,
  onCreate,
  onCreated,
}: {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly hr: boolean;
  readonly onCreate: LibraryProps['onCreateSection'];
  readonly onCreated: (id: string) => void;
}): JSX.Element {
  const [name, setName] = useState('');
  const [kind, setKind] = useState<'personal' | 'company'>('personal');
  const write = useWrite();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{tr('library.library.new_section', 'New section')}</DialogTitle>
          <DialogDescription>
            {kind === 'personal'
              ? tr(
                  'library.library.only_you_see_it_documents_keep',
                  'Only you see it. Documents keep their own access.',
                )
              : tr(
                  'library.library.everyone_sees_it_with_only_the',
                  'Everyone sees it, with only the documents each of them can open.',
                )}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <Field required>
            <FieldLabel>{tr('library.library.name', 'Name')}</FieldLabel>
            <FieldControl>
              <Input
                value={name}
                maxLength={60}
                onChange={(e) => {
                  setName(e.target.value);
                }}
              />
            </FieldControl>
          </Field>
          {hr ? (
            <Field>
              <FieldLabel>{tr('library.library.for', 'For')}</FieldLabel>
              <Select
                value={kind}
                onValueChange={(v) => {
                  setKind(v === 'company' ? 'company' : 'personal');
                }}
              >
                <FieldControl>
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                </FieldControl>
                <SelectContent>
                  <SelectItem value="personal">
                    {tr('library.library.only_me', 'Only me')}
                  </SelectItem>
                  <SelectItem value="company">
                    {tr('library.library.the_company', 'The company')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </Field>
          ) : null}
          {write.error === null ? null : (
            <Alert tone="danger" title={tr('library.library.not_created', 'Not created')}>
              {write.error}
            </Alert>
          )}
        </DialogBody>
        <DialogFooter>
          <Button
            variant="secondary"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {tr('library.library.cancel', 'Cancel')}
          </Button>
          <Button
            variant="primary"
            loading={write.pending}
            disabled={name.trim() === ''}
            onClick={() => {
              write.run(async () => {
                const made = await (onCreate?.({ name, kind, documentIds: [] }) ??
                  Promise.resolve({
                    ok: false as const,
                    message: tr('library.library.not_available_here', 'Not available here'),
                  }));
                if (!made.ok) return made;
                setName('');
                onOpenChange(false);
                onCreated(made.id);
                return { ok: true };
              });
            }}
          >
            {tr('library.library.create', 'Create')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
