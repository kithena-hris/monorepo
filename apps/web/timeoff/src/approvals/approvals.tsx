import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  List,
  ListItem,
  SegmentedControl,
  SegmentedControlItem,
  Skeleton,
  VirtualList,
  EmptyState,
  icons,
  usePages,
  tallyFigures,
} from '@reach/ui';
import { useCallback, useEffect, useState, useTransition, type JSX } from 'react';

import { Loaded, type Loadable, type Outcome } from '../load';
import { DecideBar, Decision, type DecisionData } from './decision';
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
import { Header } from '../frame';
import { useOpened } from '../opened';

/** One centred column, as wide as a row of a request reads well: every tab of Requests. */
export const COLUMN = 'mx-auto w-full max-w-4xl';

/**
 * Requests, for an approver (T16–T18, MT15, MT16): what waits for them,
 * what is coming up, what they decided, and one request at a time.
 *
 * Waiting for me is split as the domain splits it (§9.2): Clear to approve,
 * which Approve all covers and nothing else, and Look closer, each row with
 * its one line. A row opens where it is: the balance, the team around the
 * dates and the three buttons are under it, so deciding the next request is
 * never a page away. Which row is open is in the address (`?open=`), and a
 * request's own address (`/time-off/approvals/waiting/:id`, what a link from
 * the Inbox or the calendar names) is the list with that row open.
 * Suggesting other dates is a dialog over it at `…/suggest`.
 *
 * What a row opens onto is read once (`useOpened`): the one the address
 * names came with the page, the first few are read ahead when the browser is
 * idle, and the rest when they are opened. Until then an opened row has its
 * buttons and nothing else, since deciding needs only which request.
 *
 * One component at two widths: under 40rem of its own width the rows lose
 * their checkboxes and quick buttons (MT15) and open the same way (MT16).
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
  /** The query as it is now: `open` is the row opened. */
  readonly query?: Readonly<Record<string, string>>;
  /** What the screen applies itself: the row open. */
  readonly onFilter?: (patch: Readonly<Record<string, string | null>>) => void;
  /** One waiting request with its team around the dates, or `null`: what a row opens onto. */
  readonly onRead?: (requestId: string) => Promise<unknown>;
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
  t('approvals.approvals.description', 'Time off asked for, and where each request stands');

export function Approvals(props: ApprovalsProps): JSX.Element {
  const { load, path, onLoadMore } = props;
  if (load.status === 'loading') return <ApprovalsSkeleton tab={tabOf(path)} />;
  return (
    <div className="@container/approvals flex flex-col gap-6">
      <Header
        fallback={{
          title: t('approvals.approvals.requests', 'Requests'),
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
            <Decided data={data} onLoadMore={onLoadMore} onNavigate={props.onNavigate} />
          ) : (
            <Waiting {...props} data={data} />
          )
        }
      </Loaded>
    </div>
  );
}

/* ------------------------------------------------------------ waiting -- */

/** A row's own inset (Reach's accordion): what sits over or under a list starts and ends where its rows do. */
const INSET = 'px-5 touch:px-4';
/** Under 40rem of the screen's width: MT15's rows, no checkboxes, no buttons. */
const deskOnly = '@max-[40rem]/approvals:hidden';

function Waiting({
  data,
  path,
  query,
  onApprove,
  onDecide,
  onSuggest,
  onNavigate,
  onFilter,
  onRead,
}: Omit<ApprovalsProps, 'load'> & { readonly data: ApprovalsData }): JSX.Element {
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
  // The row open: the address's, shown at the press and told to the address after.
  const { id: atPath, suggesting } = openedAt(path);
  const asked = query?.['open'] ?? atPath;
  const [open, setOpen] = useState(asked);
  useEffect(() => {
    setOpen(asked);
  }, [asked]);
  // Arrived at one request's address (a link from the Inbox, the calendar, an email): its row
  // is brought into view once, wherever in the queue it stands.
  useEffect(() => {
    if (atPath !== null)
      document.getElementById(`request-${atPath}`)?.scrollIntoView({ block: 'nearest' });
  }, [atPath]);
  const toggle = (next: string | null): void => {
    setOpen(next);
    // At a request's own address another row, or none, is the list's address.
    if (atPath !== null) onNavigate?.(next === null ? WAITING : `${WAITING}?open=${next}`);
    else onFilter?.({ open: next });
  };
  const rows = [
    ...data.clear.map((item) => ({ item, clear: true })),
    ...data.lookCloser.map(({ item }) => ({ item, clear: false })),
  ];
  const decisions = useOpened<DecisionData>({
    version: data.now,
    seed: data.decision === null ? [] : [[data.decision.request.requestId, data.decision]],
    ids: rows.map((r) => r.item.requestId),
    onRead,
  });
  useEffect(() => {
    if (open !== null) decisions.want(open);
    // `decisions.want` reads through refs: the row open is what this follows.
  }, [open]);
  const chosen = data.clear.filter((item) => !unchecked.has(item.requestId));
  if (rows.length === 0) {
    return (
      <Card className={COLUMN}>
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
  const decide = (requestId: string, decision: 'approve' | 'decline'): void => {
    if (onDecide === undefined) return;
    run(async () => {
      const outcome = await onDecide(requestId, decision);
      // Decided, it leaves the list: nothing stays open on a row that is gone.
      if (outcome.ok && open === requestId) toggle(null);
      return outcome;
    });
  };
  const row = (item: RequestItem, clear: boolean): JSX.Element => {
    const look = lookOf(data.types, item.leaveTypeKey);
    const line = data.why.find((w) => w.requestId === item.requestId)?.text;
    const who = item.displayName;
    const opened = open === item.requestId;
    const decision = decisions.get(item.requestId);
    const suggestHref = `${WAITING}/${item.requestId}/suggest`;
    return (
      <AccordionItem
        key={item.requestId}
        value={item.requestId}
        id={`request-${item.requestId}`}
        className="scroll-mt-24"
      >
        <AccordionTrigger
          leading={<Avatar name={who} />}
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
          before={
            <span className={`flex items-center ${deskOnly}`}>
              {clear ? (
                <Checkbox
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
                <span aria-hidden className="size-[1.125rem] shrink-0" />
              )}
            </span>
          }
          // Open, the row's own buttons are the ones under it, with their names.
          {...(opened
            ? {}
            : {
                actions: (
                  <span className={`flex gap-1.5 ${deskOnly}`}>
                    <Button
                      size="xs"
                      aria-label={t(
                        'approvals.approvals.decline_s_request',
                        'Decline {{who}}’s request',
                        { who },
                      )}
                      startIcon={<icons.close aria-hidden />}
                      disabled={onDecide === undefined || pending}
                      onClick={() => {
                        decide(item.requestId, 'decline');
                      }}
                    />
                    <Button
                      size="xs"
                      variant="primary"
                      aria-label={t(
                        'approvals.approvals.approve_s_request',
                        'Approve {{who}}’s request',
                        { who },
                      )}
                      startIcon={<icons.confirm aria-hidden />}
                      disabled={onDecide === undefined || pending}
                      onClick={() => {
                        decide(item.requestId, 'approve');
                      }}
                    />
                  </span>
                ),
              })}
        >
          {who}
        </AccordionTrigger>
        <AccordionContent className="pt-1 text-fg">
          {decision === undefined ? (
            // Not read yet: deciding needs only which request, so the buttons are here already.
            <DecideBar
              suggestHref={suggestHref}
              disabled={onDecide === undefined || pending}
              loading={pending}
              onDecide={(d) => {
                decide(item.requestId, d);
              }}
            />
          ) : (
            <Decision
              bare
              data={decision}
              types={data.types}
              now={data.now}
              suggestHref={suggestHref}
              onDecide={
                onDecide === undefined
                  ? undefined
                  : async (decided) => {
                      const outcome = await onDecide(item.requestId, decided);
                      if (outcome.ok) toggle(null);
                      return outcome;
                    }
              }
            />
          )}
        </AccordionContent>
      </AccordionItem>
    );
  };
  /** One group's rows: the open row is the page's one, so opening a row in one group closes the other's. */
  const group = (items: readonly RequestItem[], clear: boolean): JSX.Element => (
    <Accordion
      type="single"
      collapsible
      value={items.some((i) => i.requestId === open) ? (open ?? '') : ''}
      onValueChange={(next) => {
        toggle(next === '' ? null : next);
      }}
    >
      {items.map((item) => row(item, clear))}
    </Accordion>
  );
  const suggested = suggesting && atPath !== null ? decisions.get(atPath) : undefined;
  return (
    <div className={`flex flex-col gap-7 ${COLUMN}`}>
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
              <icons.success aria-hidden className="size-3.5 text-success-fg" />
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
          {group(data.clear, true)}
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
          {group(
            data.lookCloser.map((l) => l.item),
            false,
          )}
        </section>
      )}
      <p className={`-mt-3 flex items-center gap-1.5 text-xs text-fg-subtle ${INSET}`}>
        <icons.info aria-hidden className="size-3.5" />
        {t(
          'approvals.approvals.sorted_by_kithena_using_coverage_balances',
          'Sorted by Kithena using coverage, balances and deadlines. The order never decides for you.',
        )}
      </p>
      {atPath !== null && !rows.some((r) => r.item.requestId === atPath) ? (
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
      ) : null}
      {suggested === undefined || atPath === null ? null : (
        <SuggestDates
          data={suggested}
          onClose={() => onNavigate?.(`${WAITING}/${atPath}`)}
          onSend={
            onSuggest === undefined
              ? undefined
              : async (proposals, message) => {
                  const outcome = await onSuggest(atPath, proposals, message);
                  if (outcome.ok) onNavigate?.(WAITING);
                  return outcome;
                }
          }
        />
      )}
    </div>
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
  onNavigate,
}: {
  readonly data: ApprovalsData;
  readonly onLoadMore: ApprovalsProps['onLoadMore'];
  readonly onNavigate: ApprovalsProps['onNavigate'];
}): JSX.Element {
  // The team's time off is one tab with two views, each its own address, as Mine has three.
  const views = (
    <SegmentedControl
      className="self-start"
      aria-label={t('approvals.approvals.which_of_the_teams', 'Which of the team’s time off')}
      value={data.tab}
      onValueChange={(next) => {
        onNavigate?.(
          next === 'decided' ? '/time-off/approvals/decided' : '/time-off/approvals/coming-up',
        );
      }}
    >
      <SegmentedControlItem value="coming_up">
        {t('approvals.approvals.upcoming', 'Upcoming')}
      </SegmentedControlItem>
      <SegmentedControlItem value="decided">
        {t('approvals.approvals.history', 'History')}
      </SegmentedControlItem>
    </SegmentedControl>
  );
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
      <div className={`flex flex-col gap-4 ${COLUMN}`}>
        {views}
        <Card padded className="text-center">
          <p className="text-md font-semibold">
            {data.tab === 'coming_up'
              ? t(
                  'approvals.approvals.nothing_approved_is_coming_up',
                  'Nothing approved is coming up',
                )
              : t('approvals.approvals.nothing_decided_yet', 'Nothing decided yet')}
          </p>
        </Card>
      </div>
    );
  }
  return (
    <div className={`flex flex-col gap-4 ${COLUMN}`}>
      {views}
      <VirtualList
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
              description={t(
                'approvals.approvals.text',
                '{{name}} · {{spanLabel}} · {{dayCount}}',
                {
                  name: look.name,
                  spanLabel: spanLabel(item.span.from, item.span.to),
                  dayCount: dayCount(item.workingDays),
                },
              )}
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
    </div>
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
 * of rows, or one list.
 */
export function ApprovalsSkeleton({ tab }: { readonly tab: ApprovalsTab }): JSX.Element {
  return (
    <div className="@container/approvals flex flex-col gap-6">
      <Header
        fallback={{
          title: t('approvals.approvals.requests', 'Requests'),
          description: DESCRIPTION(),
        }}
      />
      <div role="status" className={`flex flex-col gap-4 ${COLUMN}`}>
        <span className="sr-only">
          {t('approvals.approvals.loading_requests', 'Loading requests')}
        </span>
        {tab !== 'waiting' ? (
          rows(5)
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
