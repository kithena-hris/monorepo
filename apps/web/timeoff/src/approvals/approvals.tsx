import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  List,
  ListDetail,
  ListItem,
  Skeleton,
  VirtualList,
  EmptyState,
  icons,
  usePages,
  tallyFigures,
} from '@reach/ui';
import { useCallback, useState, useTransition, type JSX } from 'react';

import { Loaded, type Loadable, type Outcome } from '../load';
import { Decision, DecisionSkeleton, type DecisionData } from './decision';
import { SuggestDates } from './suggest';
import {
  dayCount,
  lookOf,
  sentLabel,
  spanLabel,
  type LeaveTypeLook,
  type LookCloser,
  type RequestItem,
  type Written,
} from './words';
import { t } from '../i18n';
import { Header, READ } from '../frame';

/**
 * Requests, for an approver (T16–T18, MT15, MT16): what waits for them,
 * what is coming up, what they decided, and one request at a time.
 *
 * Waiting for me is split as the domain splits it (§9.2): Clear to approve,
 * which Approve all covers and nothing else, and Look closer, each row with
 * its one line. A row opens the request beside the list
 * (`/time-off/approvals/waiting/:id`), and suggesting other dates is a
 * dialog over it at `…/suggest`, so each is an address of its own.
 *
 * One component at two widths: under 40rem of its own width the list is
 * MT15's, one tap per clear row and the rest open one at a time, and a
 * request replaces the list (MT16) with Back to it.
 */

export type ApprovalsTab = 'waiting' | 'coming_up' | 'decided';

export interface ApprovalsData {
  readonly tab: ApprovalsTab;
  readonly clear: readonly RequestItem[];
  readonly lookCloser: readonly { readonly item: RequestItem; readonly reason: LookCloser }[];
  /** Coming up and Decided: the first page. */
  readonly items: readonly RequestItem[];
  /** Coming up and Decided: the next page's place, null on the last. Absent from an older Time Off. */
  readonly next?: string | null;
  /** Coming up and Decided: how many over every page. Absent from an older Time Off. */
  readonly total?: number | null;
  /** Waiting for me: each request's one line, the model's or Time Off's template (TOF-086). */
  readonly why: readonly { readonly requestId: string; readonly text: Written }[];
  /** How each leave type looks. */
  readonly types: readonly LeaveTypeLook[];
  /** When the server asked, ISO. */
  readonly now: string;
  /** The request open beside the list, with its team around the dates. */
  readonly decision: DecisionData | null;
}

export interface ApprovalsProps {
  readonly load: Loadable<ApprovalsData>;
  /** The address it is drawn at, for which request is open and whether to suggest. */
  readonly path?: string;
  /** Approve several; Time Off approves only the clear ones and says why not for the rest. */
  readonly onApprove?: (requestIds: readonly string[]) => Promise<Outcome>;
  readonly onDecide?: (requestId: string, decision: 'approve' | 'decline') => Promise<Outcome>;
  readonly onSuggest?: (
    requestId: string,
    proposals: readonly { readonly spans: readonly { from: string; to: string }[] }[],
    /** What the approver wrote with the dates (TOF-099b). */
    message?: string | null,
  ) => Promise<Outcome>;
  /** Go to an address of this screen; a plain link does the same. */
  readonly onNavigate?: (href: string) => void;
  /** Coming up and Decided: the page after `after`, as Time Off answers the tab, or null. */
  readonly onLoadMore?: (after: string) => Promise<unknown>;
}

const WAITING = '/time-off/approvals/waiting';

/** Which request is open, and whether to suggest dates for it, from the address. */
export function openedAt(path: string | undefined): {
  readonly id: string | null;
  readonly suggesting: boolean;
} {
  const match = /^\/time-off\/approvals\/waiting\/([^/]+)(\/suggest)?$/.exec(path ?? '');
  return { id: match?.[1] ?? null, suggesting: match?.[2] !== undefined };
}

const tabOf = (path: string | undefined): ApprovalsTab =>
  path?.startsWith('/time-off/approvals/coming-up') === true
    ? 'coming_up'
    : path?.startsWith('/time-off/approvals/decided') === true
      ? 'decided'
      : 'waiting';

const DESCRIPTION = (): string =>
  t(
    'approvals.approvals.waiting_for_your_decision',
    'Time off waiting for your decision, coming up and decided',
  );

export function Approvals({
  load,
  path,
  onApprove,
  onDecide,
  onSuggest,
  onNavigate,
  onLoadMore,
}: ApprovalsProps): JSX.Element {
  const { id } = openedAt(path);
  if (load.status === 'loading')
    return <ApprovalsSkeleton tab={tabOf(path)} opened={id !== null} />;
  return (
    <div className="@container/approvals flex flex-col gap-6">
      <Header
        fallback={{
          title: t('approvals.approvals.approvals', 'Approvals'),
          description: DESCRIPTION(),
        }}
        {...(load.status === 'ready' && load.data.tab === 'waiting'
          ? {
              figures: tallyFigures(
                {
                  label: t('approvals.approvals.figure_waiting', 'waiting for you'),
                  value: load.data.clear.length + load.data.lookCloser.length,
                },
                [
                  {
                    label: t('approvals.approvals.figure_clear', 'clear to approve'),
                    value: load.data.clear.length,
                    tone: 'success',
                  },
                  {
                    label: t('approvals.approvals.figure_look_closer', 'to look at closer'),
                    value: load.data.lookCloser.length,
                    tone: 'warning',
                  },
                ],
              ),
            }
          : {})}
      />
      <Loaded load={load} what="requests">
        {(data) =>
          data.tab !== 'waiting' ? (
            <Decided data={data} onLoadMore={onLoadMore} />
          ) : id === null ? (
            <Waiting data={data} onApprove={onApprove} onDecide={onDecide} />
          ) : (
            <Opened
              data={data}
              path={path}
              onDecide={onDecide}
              onSuggest={onSuggest}
              onNavigate={onNavigate}
            />
          )
        }
      </Loaded>
    </div>
  );
}

/* ------------------------------------------------------------ waiting -- */

/** A row's own inset (Reach's `ListItem`): what sits over or under a list starts and ends where its rows do. */
const INSET = 'px-4.5 touch:px-4';
/** Under 40rem of the screen's width: MT15's rows, no checkboxes, no buttons. */
const deskOnly = '@max-[40rem]/approvals:hidden';
/** The title's link stretched over its row, where the row holds nothing else to press. */
const rowLink = '@max-[40rem]/approvals:before:absolute @max-[40rem]/approvals:before:inset-0';

function Waiting({
  data,
  onApprove,
  onDecide,
}: {
  readonly data: ApprovalsData;
  readonly onApprove: ApprovalsProps['onApprove'];
  readonly onDecide: ApprovalsProps['onDecide'];
}): JSX.Element {
  const [unchecked, setUnchecked] = useState<ReadonlySet<string>>(new Set());
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState<string | null>(null);
  const run = (action: () => Promise<Outcome>): void => {
    setFailed(null);
    start(async () => {
      const outcome = await action();
      if (!outcome.ok) setFailed(outcome.message);
    });
  };
  const chosen = data.clear.filter((item) => !unchecked.has(item.requestId));
  if (data.clear.length === 0 && data.lookCloser.length === 0) {
    return (
      <Card className={READ}>
        <EmptyState
          icon={<icons.success aria-hidden />}
          title={t('approvals.approvals.nothing_is_waiting_for_you', 'Nothing is waiting for you')}
          description={t(
            'approvals.approvals.new_requests_from_your_team_come',
            'New requests from your team come here, sorted into what is clear and what needs a look.',
          )}
        />
      </Card>
    );
  }
  const row = (item: RequestItem, clear: boolean): JSX.Element => {
    const look = lookOf(data.types, item.leaveTypeKey);
    const line = data.why.find((w) => w.requestId === item.requestId)?.text;
    const who = item.displayName;
    return (
      <ListItem
        key={item.requestId}
        className="relative"
        leading={
          <span className="flex items-center gap-3">
            {clear ? (
              <Checkbox
                className={deskOnly}
                checked={!unchecked.has(item.requestId)}
                aria-label={t(
                  'approvals.approvals.include_s_request_in_approve_all',
                  'Include {{who}}’s request in Approve all',
                  { who },
                )}
                onCheckedChange={(on) => {
                  setUnchecked((was) => {
                    const next = new Set(was);
                    if (on === true) next.delete(item.requestId);
                    else next.add(item.requestId);
                    return next;
                  });
                }}
              />
            ) : (
              <span aria-hidden className={`size-[1.125rem] shrink-0 ${deskOnly}`} />
            )}
            <Avatar name={who} />
          </span>
        }
        description={t('approvals.approvals.text', '{{name}} · {{spanLabel}} · {{dayCount}}', {
          name: look.name,
          spanLabel: spanLabel(item.span.from, item.span.to),
          dayCount: dayCount(item.workingDays),
        })}
        supporting={
          <span className="inline-flex items-start gap-1.5">
            {clear ? (
              <icons.success aria-hidden className="mt-0.5 size-3.5 shrink-0 text-success-fg" />
            ) : (
              <icons.warning aria-hidden className="mt-0.5 size-3.5 shrink-0 text-warning-fg" />
            )}
            <span>{line?.text}</span>
            {line?.ai === true ? (
              <Badge tone="assistant" size="sm">
                {t('approvals.approvals.ai', 'AI')}
              </Badge>
            ) : null}
          </span>
        }
        meta={<span className={deskOnly}>{sentLabel(item.requestedAt, data.now)}</span>}
        trailing={
          <span className={`flex gap-1.5 ${deskOnly}`}>
            <Button
              size="xs"
              aria-label={t('approvals.approvals.decline_s_request', 'Decline {{who}}’s request', {
                who,
              })}
              startIcon={<icons.close aria-hidden />}
              disabled={onDecide === undefined || pending}
              onClick={() => {
                if (onDecide !== undefined) run(() => onDecide(item.requestId, 'decline'));
              }}
            />
            <Button
              size="xs"
              variant="primary"
              aria-label={t('approvals.approvals.approve_s_request', 'Approve {{who}}’s request', {
                who,
              })}
              startIcon={<icons.confirm aria-hidden />}
              disabled={onDecide === undefined || pending}
              onClick={() => {
                if (onDecide !== undefined) run(() => onDecide(item.requestId, 'approve'));
              }}
            />
          </span>
        }
      >
        {/* Under a thumb the row has no buttons, and the whole of it opens the request (MT15). */}
        <a href={`${WAITING}/${item.requestId}`} className={rowLink}>
          {who}
        </a>
      </ListItem>
    );
  };
  return (
    <div className={`flex flex-col gap-7 ${READ}`}>
      {failed === null ? null : (
        <Alert tone="danger" title={t('approvals.approvals.nothing_changed', 'Nothing changed')}>
          {failed}
        </Alert>
      )}
      {data.clear.length === 0 ? null : (
        <section aria-labelledby="clear-heading" className="flex flex-col gap-2.5">
          <div className={`flex min-h-8 items-center gap-2 ${INSET}`}>
            <h2
              id="clear-heading"
              className="flex flex-1 items-center gap-2 text-sm font-semibold text-fg-muted"
            >
              <icons.assistant aria-hidden className="size-3.5 text-accent-fg" />
              {t('approvals.approvals.clear_to_approve', 'Clear to approve')}
              <span className="text-fg-subtle">{data.clear.length}</span>
            </h2>
            <Button
              size="sm"
              variant="primary"
              startIcon={<icons.approve aria-hidden />}
              disabled={onApprove === undefined || pending || chosen.length === 0}
              loading={pending}
              onClick={() => {
                if (onApprove !== undefined) run(() => onApprove(chosen.map((i) => i.requestId)));
              }}
            >
              {chosen.length === data.clear.length
                ? t('approvals.approvals.approve_all', 'Approve all {{length}}', {
                    length: String(chosen.length),
                  })
                : t('approvals.approvals.approve', 'Approve {{length}}', {
                    length: String(chosen.length),
                  })}
            </Button>
          </div>
          <List>{data.clear.map((item) => row(item, true))}</List>
        </section>
      )}
      {data.lookCloser.length === 0 ? null : (
        <section aria-labelledby="closer-heading" className="flex flex-col gap-2.5">
          <h2
            id="closer-heading"
            className={`flex min-h-8 items-center gap-2 text-sm font-semibold text-fg-muted ${INSET}`}
          >
            <icons.visible aria-hidden className="size-3.5 text-warning-fg" />
            {t('approvals.approvals.look_closer', 'Look closer')}
            <span className="text-fg-subtle">{data.lookCloser.length}</span>
          </h2>
          <List>{data.lookCloser.map(({ item }) => row(item, false))}</List>
        </section>
      )}
      <p className={`-mt-3 flex items-center gap-1.5 text-xs text-fg-subtle ${INSET}`}>
        <icons.info aria-hidden className="size-3.5" />
        {t(
          'approvals.approvals.sorted_by_kithena_using_coverage_balances',
          'Sorted by Kithena using coverage, balances and deadlines. The order never decides for you.',
        )}
      </p>
    </div>
  );
}

/* ------------------------------------------------------------- opened -- */

function Opened({
  data,
  path,
  onDecide,
  onSuggest,
  onNavigate,
}: {
  readonly data: ApprovalsData;
  readonly path: string | undefined;
  readonly onDecide: ApprovalsProps['onDecide'];
  readonly onSuggest: ApprovalsProps['onSuggest'];
  readonly onNavigate: ApprovalsProps['onNavigate'];
}): JSX.Element {
  const { id, suggesting } = openedAt(path);
  const waiting = [
    ...data.lookCloser.map((l) => ({ item: l.item, closer: true })),
    ...data.clear.map((item) => ({ item, closer: false })),
  ];
  const decision = data.decision;
  const here = `${WAITING}/${id ?? ''}`;
  return (
    <>
      <ListDetail
        selected
        onBack={() => onNavigate?.(WAITING)}
        backLabel={t('approvals.approvals.waiting_for_me', 'Waiting for me')}
        listLabel={t('approvals.approvals.waiting_for_you', 'Waiting for you')}
        detailLabel={decision?.request.displayName ?? t('approvals.approvals.request', 'Request')}
        listWidth="23.75rem"
        splitFrom="lg"
        list={
          <List navigable>
            {waiting.map(({ item, closer }) => {
              const look = lookOf(data.types, item.leaveTypeKey);
              const current = item.requestId === id;
              return (
                <ListItem
                  key={item.requestId}
                  asChild
                  selected={current}
                  leading={<Avatar name={item.displayName} />}
                  description={t('approvals.approvals.text_2', '{{name}} · {{spanLabel}}', {
                    name: look.name,
                    spanLabel: spanLabel(item.span.from, item.span.to),
                  })}
                  trailing={
                    closer ? (
                      <icons.visible
                        aria-label={t('approvals.approvals.look_closer', 'Look closer')}
                        className="size-4 text-warning-fg"
                      />
                    ) : (
                      <icons.success
                        aria-label={t('approvals.approvals.clear_to_approve', 'Clear to approve')}
                        className="size-4 text-success-fg"
                      />
                    )
                  }
                >
                  <a
                    href={`${WAITING}/${item.requestId}`}
                    aria-current={current ? 'page' : undefined}
                  >
                    {item.displayName}
                  </a>
                </ListItem>
              );
            })}
          </List>
        }
        detail={
          decision === null ? (
            <Alert
              tone="warning"
              title={t(
                'approvals.approvals.this_request_is_not_waiting_for',
                'This request is not waiting for you',
              )}
            >
              {t(
                'approvals.approvals.it_may_have_been_decided_already',
                'It may have been decided already, or it is not one you decide.',
              )}
            </Alert>
          ) : (
            <Decision
              data={decision}
              types={data.types}
              now={data.now}
              suggestHref={`${here}/suggest`}
              onDecide={
                onDecide === undefined
                  ? undefined
                  : async (decided) => {
                      const outcome = await onDecide(decision.request.requestId, decided);
                      if (outcome.ok) onNavigate?.(WAITING);
                      return outcome;
                    }
              }
            />
          )
        }
      />
      {decision !== null && suggesting ? (
        <SuggestDates
          data={decision}
          onClose={() => onNavigate?.(here)}
          onSend={
            onSuggest === undefined
              ? undefined
              : async (proposals, message) => {
                  const outcome = await onSuggest(decision.request.requestId, proposals, message);
                  if (outcome.ok) onNavigate?.(WAITING);
                  return outcome;
                }
          }
        />
      ) : null}
    </>
  );
}

/* ------------------------------------------------- coming up, decided -- */

const STATUS: Record<
  string,
  { label: string; tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info' }
> = {
  approved: {
    get label(): string {
      return t('approvals.approvals.approved', 'Approved');
    },
    tone: 'success',
  },
  taken: {
    get label(): string {
      return t('approvals.approvals.taken', 'Taken');
    },
    tone: 'neutral',
  },
  declined: {
    get label(): string {
      return t('approvals.approvals.declined', 'Declined');
    },
    tone: 'danger',
  },
  cancelled: {
    get label(): string {
      return t('approvals.approvals.cancelled', 'Cancelled');
    },
    tone: 'neutral',
  },
  pending: {
    get label(): string {
      return t('approvals.approvals.waiting', 'Waiting');
    },
    tone: 'warning',
  },
  counter_proposed: {
    get label(): string {
      return t('approvals.approvals.new_dates_suggested', 'New dates suggested');
    },
    tone: 'info',
  },
};

/**
 * Coming up and Decided: the first page as the server drew it, each one after
 * as the reader nears the end, and only the rows near the view drawn.
 */
function Decided({
  data,
  onLoadMore,
}: {
  readonly data: ApprovalsData;
  readonly onLoadMore: ApprovalsProps['onLoadMore'];
}): JSX.Element {
  const more = useCallback(
    async (after: string) => {
      const page = (await onLoadMore?.(after)) as Pick<ApprovalsData, 'items' | 'next'> | null;
      return page === null ? null : { items: page.items, next: page.next ?? null };
    },
    [onLoadMore],
  );
  const pages = usePages(
    data.items,
    data.next ?? null,
    onLoadMore === undefined ? undefined : more,
  );
  if (data.items.length === 0) {
    return (
      <Card padded className={`text-center ${READ}`}>
        <p className="text-md font-semibold">
          {data.tab === 'coming_up'
            ? t(
                'approvals.approvals.nothing_approved_is_coming_up',
                'Nothing approved is coming up',
              )
            : t('approvals.approvals.nothing_decided_yet', 'Nothing decided yet')}
        </p>
      </Card>
    );
  }
  return (
    <VirtualList
      className={READ}
      label={
        data.tab === 'coming_up'
          ? t('approvals.approvals.coming_up', 'Coming up')
          : t('approvals.approvals.decided', 'Decided')
      }
      items={pages.items}
      itemKey={(item) => item.requestId}
      scroll="page"
      listItems
      navigable
      estimateItemHeight={72}
      {...(pages.loadMore === undefined ? {} : { onEndReached: pages.loadMore })}
      loadingMore={pages.loading}
      {...(data.total == null ? {} : { total: data.total })}
      renderItem={(item, _i, row) => {
        const look = lookOf(data.types, item.leaveTypeKey);
        const status = STATUS[item.status] ?? { label: item.status, tone: 'neutral' as const };
        return (
          <ListItem
            key={item.requestId}
            {...row}
            asChild
            // A person first, as on Pending: the list is of people's time off. The row's
            // link already says the name, so the face is not read a second time.
            leading={<Avatar name={item.displayName} aria-hidden />}
            description={t('approvals.approvals.text', '{{name}} · {{spanLabel}} · {{dayCount}}', {
              name: look.name,
              spanLabel: spanLabel(item.span.from, item.span.to),
              dayCount: dayCount(item.workingDays),
            })}
            trailing={
              <Badge size="sm" tone={status.tone} dot>
                {status.label}
              </Badge>
            }
          >
            <a href={`/time-off/requests/${item.requestId}`}>{item.displayName}</a>
          </ListItem>
        );
      }}
    />
  );
}

/* ----------------------------------------------------------- skeleton -- */

/** Rows of a list while it loads. */
const rows = (n: number): JSX.Element => (
  <List>
    {Array.from({ length: n }, (_, i) => (
      <ListItem
        key={i}
        leading={<Skeleton className="size-8 rounded-full" />}
        description={<Skeleton className="h-3 w-56" />}
      >
        <Skeleton className="h-3.5 w-36" />
      </ListItem>
    ))}
  </List>
);

/**
 * Requests while they load, in the exact shape of the tab: the two groups
 * of rows, the list beside a request, or one list.
 */
export function ApprovalsSkeleton({
  tab,
  opened,
}: {
  readonly tab: ApprovalsTab;
  readonly opened: boolean;
}): JSX.Element {
  return (
    <div className="@container/approvals flex flex-col gap-6">
      <Header
        fallback={{
          title: t('approvals.approvals.approvals', 'Approvals'),
          description: DESCRIPTION(),
        }}
      />
      <div role="status" className="flex flex-col gap-4">
        <span className="sr-only">
          {t('approvals.approvals.loading_requests', 'Loading requests')}
        </span>
        {tab !== 'waiting' ? (
          rows(5)
        ) : opened ? (
          <DecisionSkeleton />
        ) : (
          <>
            <Skeleton className="h-8 w-48" />
            {rows(3)}
            <Skeleton className="h-5 w-32" />
            {rows(2)}
          </>
        )}
      </div>
    </div>
  );
}
