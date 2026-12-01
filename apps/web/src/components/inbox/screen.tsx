'use client';

/*
 * THESIS: the Inbox is a work queue. Like work sits together under one
 * heading, so a pile is seen as a pile and done as one; every task is still
 * done where it sits. It refuses the feed where sixty of one thing bury the
 * three that are different.
 * OWN-WORLD: Reach, restrained. Canvas neutrals; the accent only for what is
 * new, the conditions in force, the primary action and Kithena's own line.
 * STORY: open it, read the headings and their counts, clear a pile with
 * Kithena or one by one in the pane, and narrow or regroup from the one line
 * above the list.
 * FIRST VIEWPORT: the header with what is new and what needs you; one line
 * (the view, search, Filters, order, grouping, Select); then the list under
 * its headings (by area, a module named once over its areas) and the open
 * item beside it. Kithena's offer for a pile floats at the window's foot,
 * where its wave runs while it works, and can be put away.
 * FORM: one list in groups that fold, over a 30rem column; the item beside it.
 */

import {
  AssistantOffer,
  Badge,
  BulkBar,
  Button,
  Checkbox,
  EmptyState,
  formatList,
  icons,
  List,
  ListDetail,
  PageHeader,
  SearchField,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  ToastProvider,
  useToast,
  type VirtualList as VirtualListOf,
  type VirtualRowProps,
} from '@reach/ui';
import { TimeOffApprovalDetail } from '@kithena/contracts';
import { useRouter } from 'next/navigation';
import {
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type JSX,
  type ReactNode,
} from 'react';

import {
  areaOf,
  arrange,
  GROUPS,
  groupingOf,
  hiresOf,
  parseFilter,
  SORTS,
  sortOf,
  typeOf,
  type Arranged,
  type Filter,
  type Grouping,
  type Sort,
} from '../../lib/inbox/arrange';
import { moduleName, snoozedOf, type Shown, type View } from '../../lib/inbox/model';
import type { InboxRead } from '../../lib/inbox/sources';
import type { TaskScreen } from '../../lib/inbox/task-screen';
import { WORKING_EVENT, type WorkingDetail } from '../../lib/ask-event';
import {
  decideTimeOffMany,
  delegation,
  handOver,
  markAllRead,
  markRead,
  moveToDone,
  sendInvitations,
} from '../../app/(app)/inbox/actions';
import { Waking } from '../waking';
import { forgetGaps, prefetchGaps } from './gaps-cache';
import { forgetTaskScreens, prefetchTaskScreen } from './task-screen-cache';
import { opensScreen } from '../../lib/inbox/opens-screen';
import type { InboxDetail as InboxDetailOf } from './detail';
import type { FilterChoices } from './filters';
import type { Invite } from './invite-dialog';
import { InboxRow } from './rows';
import { t } from '../../lib/t';

// The list, virtualized: its own chunk, asked for when this screen first draws.
// A route's prefetch fetches the route's chunks on every page with a link to
// it, and `next/dynamic`'s are among them; this one is not
// (`acceptance/perf.acceptance.test.ts`, the budgets). Until it lands the
// first rows are drawn as a plain list, so nothing on screen changes.
const virtualList = (): Promise<{ default: typeof VirtualListOf }> =>
  import('@reach/ui/virtual-list').then((m) => ({ default: m.VirtualList }));
const VirtualList = lazy(virtualList) as unknown as typeof VirtualListOf;

// The open item, with every module's detail: its own chunk, asked for when
// this screen first draws, so the route's prefetch on every page leaves it out.
const detail = (): Promise<{ default: typeof InboxDetailOf }> =>
  import('./detail').then((m) => ({ default: m.InboxDetail }));
const InboxDetail = lazy(detail);

const BulkDecideDialog = lazy(() =>
  import('./dialogs').then((m) => ({ default: m.BulkDecideDialog })),
);

// Picks a date or time: its own chunk, fetched when it opens (`dated-dialogs.tsx`).
const HandOverDialog = lazy(() =>
  import('./dated-dialogs').then((m) => ({ default: m.HandOverDialog })),
);

// Opened by a press, never part of the first load.
const FiltersDialog = lazy(() => import('./filters').then((m) => ({ default: m.FiltersDialog })));
const InviteDialog = lazy(() =>
  import('./invite-dialog').then((m) => ({ default: m.InviteDialog })),
);

/**
 * The Inbox: what needs you, notifications, everything, snoozed and
 * completed, each its own address, with the open item, the conditions, the
 * order and the grouping in it (`?item=`, `filter`, `sort`, `group`, `q`), so
 * Back and a shared link land on the same thing. The list on the left, the
 * item on the right; on a phone the item is pushed over the list.
 *
 * Moving between items, views and groupings is the browser's alone (the
 * address is replaced, not fetched): the whole Inbox came with the page.
 * Acting runs the module's write and the page is drawn again from the
 * modules' answer.
 */

export interface InboxScreenProps {
  readonly read: InboxRead & { readonly zone: string };
  readonly view: View;
  readonly item: string | null;
  /** The conditions, as the address holds them (JSON). */
  readonly filter: string | null;
  readonly sort: string | null;
  readonly group: string | null;
  readonly q: string | null;
  /** Whether they approve time off: Hand over is offered (G4). */
  readonly approves: boolean;
  /** The open item's module screen, read with the page, when the pane draws one. */
  readonly screen?: TaskScreen | null;
}

/** The views, in the order the picker lists them. What waits on others needs you too. */
const VIEWS_SHOWN = ['todo', 'updates', 'all', 'snoozed', 'done'] as const;

const VIEW_LABEL: Readonly<Record<View, () => string>> = {
  all: () => t('components.inbox.screen.view_everything', 'Everything'),
  todo: () => t('components.inbox.screen.view_needs_you', 'Needs you'),
  requests: () => t('components.inbox.screen.view_needs_you', 'Needs you'),
  updates: () => t('components.inbox.screen.view_notifications', 'Notifications'),
  snoozed: () => t('components.inbox.screen.view_snoozed', 'Snoozed'),
  done: () => t('components.inbox.screen.view_completed', 'Completed'),
};

const SORT_LABEL: Readonly<Record<Sort, () => string>> = {
  smart: () => t('components.inbox.screen.sort_most_pressing', 'Most pressing'),
  newest: () => t('components.inbox.screen.sort_newest', 'Newest first'),
  oldest: () => t('components.inbox.screen.sort_oldest', 'Oldest first'),
  due: () => t('components.inbox.screen.sort_due', 'Due date'),
  name: () => t('components.inbox.screen.sort_name', 'Name'),
};

const GROUP_LABEL: Readonly<Record<Grouping, () => string>> = {
  type: () => t('components.inbox.screen.group_area', 'By area'),
  needs: () => t('components.inbox.screen.group_needs', 'By what it needs'),
  due: () => t('components.inbox.screen.group_due', 'By due date'),
  module: () => t('components.inbox.screen.group_module', 'By module'),
  person: () => t('components.inbox.screen.group_person', 'By person'),
  received: () => t('components.inbox.screen.group_received', 'By date received'),
  none: () => t('components.inbox.screen.group_none', 'No grouping'),
};

/** The headings a grouping has of its own (`arrange.ts`), in words. */
const HEADING: Readonly<Record<string, () => string>> = {
  overdue: () => t('components.inbox.screen.heading_overdue', 'Overdue'),
  this_week: () => t('components.inbox.screen.heading_due_this_week', 'Due this week'),
  later: () => t('components.inbox.screen.heading_later', 'Later'),
  no_due: () => t('components.inbox.screen.heading_no_due_date', 'No due date'),
  todo: () => t('components.inbox.screen.heading_to_do', 'To do'),
  waiting: () => t('components.inbox.screen.heading_waiting_on_others', 'Waiting on others'),
  fyi: () => t('components.inbox.screen.heading_for_your_information', 'For your information'),
  done: () => t('components.inbox.screen.heading_completed', 'Completed'),
  today: () => t('components.inbox.screen.heading_today', 'Today'),
  yesterday: () => t('components.inbox.screen.heading_yesterday', 'Yesterday'),
  earlier: () => t('components.inbox.screen.heading_earlier', 'Earlier'),
};

const headingOf = (grouping: Grouping, key: string): string =>
  grouping === 'module'
    ? moduleName(key)
    : grouping === 'type'
      ? key
      : grouping === 'person'
        ? key === ''
          ? t('components.inbox.screen.heading_nobody', 'Nobody in particular')
          : key
        : (HEADING[key]?.() ?? key);

/** Rows drawn at first, and added each time the reader nears the end. */
const PAGE = 50;
/** A row's height before it is measured: two lines of text and a badge. */
const ROW_HEIGHT = 76;
/** A group longer than this starts folded, where there is more than one: its heading and count say it. */
const FOLD_FROM = 8;
/** Invitations sent between two words on how far along it is. */
const INVITES_A_STEP = 5;

/** Where the browser notes how many hires waited when Kithena's offer was put away. */
const OFFER_KEY = 'kithena.inbox.offer';

/** One row of the list: a module's name over its areas, a group's heading, or an item. */
type Line =
  | {
      readonly kind: 'section';
      readonly key: string;
      readonly name: string;
      readonly count: number;
      readonly first: boolean;
    }
  | {
      readonly kind: 'head';
      readonly key: string;
      readonly name: string;
      readonly group: Arranged;
      readonly open: boolean;
      /** Under its module's name: an area's heading, a step down. */
      readonly under: boolean;
    }
  | { readonly kind: 'item'; readonly key: string; readonly item: Shown };

/** What needs you is the Inbox itself; each other view its own address. */
const path = (view: View): string =>
  view === 'todo' || view === 'requests' ? '/inbox' : `/inbox/${view}`;

const query = (params: Record<string, string | null>): string => {
  const search = new URLSearchParams(
    Object.entries(params).flatMap(([k, v]) => (v === null || v === '' ? [] : [[k, v]])),
  ).toString();
  return search === '' ? '' : `?${search}`;
};

/** Whom approvals can be handed to, and who has them now (G4). */
type Cover = NonNullable<Awaited<ReturnType<typeof delegation>>>;

/** Kithena working on something for the Inbox, or stopping (null): said at the window's foot. */
const tellWorking = (what: string | null, why?: string): void => {
  const detail: WorkingDetail = { id: 'inbox', what, why };
  window.dispatchEvent(new CustomEvent(WORKING_EVENT, { detail }));
};

export function InboxScreen(props: InboxScreenProps): JSX.Element {
  return (
    <ToastProvider>
      <Screen {...props} />
    </ToastProvider>
  );
}

function Screen({
  read,
  view: viewAsked,
  item,
  filter: filterAsked,
  sort: sortAsked,
  group: groupAsked,
  q,
  approves,
  screen,
}: InboxScreenProps): JSX.Element {
  const router = useRouter();
  const { toast } = useToast();
  const [view, setView] = useState<View>(viewAsked);
  const [selectedId, setSelectedId] = useState<string | null>(item);
  const [search, setSearch] = useState(q ?? '');
  const [filter, setFilter] = useState<Filter>(() => parseFilter(filterAsked));
  const [sort, setSort] = useState<Sort>(() => sortOf(sortAsked));
  // Null is the view's own grouping: work by type, a list by date.
  const [group, setGroup] = useState<Grouping | null>(
    () => GROUPS.find((g) => g === groupAsked) ?? null,
  );
  const grouping = group ?? groupingOf(null, view);
  // A link from elsewhere (the bell, Home) to another view or item, while this
  // one is up: the page asks for it, and the list follows. What the reader
  // chose here is already in the address, so a redraw after a write asks for
  // the same and changes nothing.
  const [asked, setAsked] = useState({ view: viewAsked, item });
  if (asked.view !== viewAsked || asked.item !== item) {
    setAsked({ view: viewAsked, item });
    setView(viewAsked);
    setSelectedId(item);
  }
  const [selecting, setSelecting] = useState(false);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [readHere, setReadHere] = useState<ReadonlySet<string>>(new Set());
  // Groups the reader opened or folded themselves, by heading.
  const [folded, setFolded] = useState<Readonly<Record<string, boolean>>>({});
  const [dialog, setDialog] = useState<
    | { readonly kind: 'bulk'; readonly decision: 'approve' | 'decline' }
    /** Open at the press; who can cover arrives into it (null until then). */
    | { readonly kind: 'handover'; readonly cover: Cover | null }
    | { readonly kind: 'filters' }
    /** The hires to plan for; null for every hire waiting. */
    | { readonly kind: 'invite'; readonly personIds: readonly string[] | null }
    | null
  >(null);
  const [, start] = useTransition();
  // Invitations are going: Kithena says so at the window's foot, where its offer sat.
  const [sending, setSending] = useState(false);
  // How many hires waited when the offer was put away; null until the browser's
  // note is read, which the server has no copy of.
  const [putAway, setPutAway] = useState<number | null>(null);
  const { now, zone } = read;

  // What was opened here shows as seen at once; the account catches up behind.
  const items = useMemo(
    () => read.items.map((i) => (readHere.has(i.id) ? { ...i, unread: false } : i)),
    [read.items, readHere],
  );
  const fresh = items.filter((i) => i.unread);
  const counts: Readonly<Record<View, number>> = {
    all: 0,
    todo: read.counts.todo,
    requests: read.counts.todo,
    updates: items.filter((i) => i.lane === 'update' && i.unread).length,
    snoozed: snoozedOf(items).length,
    done: 0,
  };
  // The hires waiting for their invitation, wherever the list stands: Kithena's offer.
  const waiting = useMemo(
    () => hiresOf(items.filter((i) => i.snoozedUntil === null && !i.dim)),
    [items],
  );

  const notePutAway = (count: number): void => {
    setPutAway(count);
    try {
      localStorage.setItem(OFFER_KEY, String(count));
    } catch {
      // Private windows and blocked storage: put away until the page is left.
    }
  };
  useEffect(() => {
    let was = 0;
    try {
      was = Number(localStorage.getItem(OFFER_KEY)) || 0;
    } catch {
      // No storage: offered on each visit.
    }
    setPutAway(was);
  }, []);
  // Put away, the offer comes back when more wait than did then: as the pile
  // is cleared the note follows it down, so the next pile is offered again.
  useEffect(() => {
    if (putAway !== null && waiting.length < putAway) notePutAway(waiting.length);
  }, [waiting.length, putAway]);

  const groups = useMemo(
    () => arrange(items, { view, filter, q: search, sort, grouping }, now, zone),
    [items, view, filter, search, sort, grouping, now, zone],
  );
  const shown = groups.flatMap((g) => g.items);
  const isOpen = (g: Arranged): boolean =>
    g.key === null ||
    (folded[g.key] ??
      (groups.length === 1 ||
        g.items.length <= FOLD_FROM ||
        g.items.some((i) => i.id === selectedId)));
  // What is on show: the items of the groups that are open.
  const visible = groups.flatMap((g) => (isOpen(g) ? g.items : []));
  const selected = items.find((i) => i.id === selectedId) ?? null;

  /*
   * What an item opens to is fetched before it is opened: as a pointer rests
   * on its row, and every task the list shows while the browser is idle.
   * A write reads the Inbox again, and with it every kept screen.
   */
  const ahead = useMemo(() => {
    const byId = new Map(read.items.map((i) => [i.id, i]));
    return (id: string): Promise<unknown> => {
      const i = byId.get(id);
      if (i === undefined) return Promise.resolve();
      if (opensScreen(i)) {
        // And the pane's own code, fetched now rather than on the press.
        void import('./task-screen');
        return prefetchTaskScreen(i.link);
      }
      if (i.kind === 'people.setup') return prefetchGaps(i.id.replace(/^people:setup:/u, ''));
      return Promise.resolve();
    };
  }, [read.items]);
  // Before the pane reads again (its effects run before this list's): a read
  // that is new forgets what was kept from the last.
  const keptFor = useRef(read);
  // Who can cover, asked once a read and kept: ahead of the press, so Hand
  // over opens with it. Not answered, it is asked again at the next press.
  const cover = useRef<{ readonly asked: Promise<Cover | null>; had: Cover | null } | null>(null);
  if (keptFor.current !== read) {
    keptFor.current = read;
    forgetTaskScreens();
    forgetGaps();
    cover.current = null;
  }
  const readCover = (): { readonly asked: Promise<Cover | null>; had: Cover | null } => {
    if (cover.current !== null) return cover.current;
    const kept = { asked: delegation().catch(() => null), had: null as Cover | null };
    cover.current = kept;
    void kept.asked.then((answer) => {
      kept.had = answer;
      if (answer === null && cover.current === kept) cover.current = null;
    });
    return kept;
  };
  useEffect(() => {
    // The first page of what is on show: a folded pile is read when it is opened.
    const tasks = visible
      .filter((i) => i.lane === 'task')
      .slice(0, PAGE)
      .map((i) => i.id);
    let live = true;
    // ponytail: one read at a time, in the list's order. The browser sends
    // these reads one after another anyway, so a row that is pressed waits
    // for one read at most, not for the whole list; a read for many rows in
    // one answer if a long list is still slow to come in.
    const run = async (): Promise<void> => {
      void detail();
      // First, so a press on Hand over does not wait behind the tasks' reads.
      if (approves) {
        void import('./dated-dialogs');
        await readCover().asked;
      }
      for (const id of tasks) {
        if (!live) return;
        await ahead(id).catch(() => undefined);
      }
    };
    const begin = (): void => {
      void run();
    };
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(begin, { timeout: 2000 });
      return () => {
        live = false;
        window.cancelIdleCallback(handle);
      };
    }
    const timer = setTimeout(begin, 500);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // The rows of this read; not again as the selection moves.
  }, [ahead]);

  // The address follows what is open and how the list stands, without a fetch.
  const address = (itemId: string | null): string =>
    `${path(view)}${query({
      item: itemId,
      q: search,
      filter: filter.conditions.length === 0 ? null : JSON.stringify(filter),
      sort: sort === 'smart' ? null : sort,
      group,
    })}`;
  useEffect(() => {
    const next = address(selectedId);
    if (`${window.location.pathname}${window.location.search}` !== next) {
      window.history.replaceState(window.history.state, '', next);
    }
  }, [view, selectedId, search, filter, sort, group]);

  const openItem = (i: Shown): void => {
    setSelectedId(i.id);
    if (i.unread) {
      setReadHere((was) => new Set([...was, i.id]));
      start(async () => {
        await markRead([i.id]);
      });
    }
  };
  const next = (): void => {
    const at = shown.findIndex((i) => i.id === selectedId);
    const after =
      shown.slice(at + 1).find((i) => i.id !== selectedId) ??
      shown.find((i) => i.id !== selectedId);
    setSelectedId(after?.id ?? null);
  };
  const markSeen = (ids: readonly string[]): void => {
    setReadHere((was) => new Set([...was, ...ids]));
    start(async () => {
      await markRead(ids);
    });
  };
  const stopSelecting = (): void => {
    setChecked(new Set());
    setSelecting(false);
  };
  const check = (ids: readonly string[], on: boolean): void => {
    setChecked((was) => {
      const n = new Set(was);
      for (const id of ids) {
        if (on) n.add(id);
        else n.delete(id);
      }
      return n;
    });
  };

  /*
   * The invitations confirmed in the dialog, sent a few at a time: Kithena
   * says how far along it is at the window's foot, the list loses each hire
   * as theirs goes, and one that People refuses does not hold back the rest.
   */
  const invite = (invites: readonly Invite[]): void => {
    setDialog(null);
    stopSelecting();
    setSending(true);
    void (async () => {
      let done = 0;
      const failed: string[] = [];
      try {
        for (let at = 0; at < invites.length; at += INVITES_A_STEP) {
          const step = invites.slice(at, at + INVITES_A_STEP);
          const names = step.flatMap((s) => (s.name === null ? [] : [s.name]));
          tellWorking(
            t(
              'components.inbox.screen.sending_invitations',
              'Sending invitations: {{done}} of {{total}}',
              { done: String(at), total: String(invites.length) },
            ),
            names.length === 0
              ? undefined
              : t('components.inbox.screen.now_to', 'Now: {{names}}', {
                  names: formatList(names),
                }),
          );
          const answer = await sendInvitations(
            step.map(({ personId, sendOn }) => ({ personId, sendOn })),
          ).catch(() => ({
            done: [] as readonly string[],
            failed: step.map((s) => ({ personId: s.personId, message: '' })),
          }));
          done += answer.done.length;
          for (const f of answer.failed) {
            const who = step.find((s) => s.personId === f.personId)?.name;
            if (who != null) failed.push(who);
          }
        }
      } finally {
        tellWorking(null);
        setSending(false);
      }
      const kept = invites.filter((i) => i.sendOn !== null).length;
      toast({
        title:
          failed.length === 0
            ? t(
                'components.inbox.screen.invitations_done',
                { one: '{{count}} invitation done', other: '{{count}} invitations done' },
                { count: done },
              )
            : t(
                'components.inbox.screen.invitations_done_some_failed',
                '{{done}} of {{total}} invitations done',
                { done: String(done), total: String(invites.length) },
              ),
        description:
          failed.length > 0
            ? t(
                'components.inbox.screen.could_not_invite',
                'Not done for {{names}}. Open their task to see why.',
                {
                  names: formatList(failed),
                },
              )
            : kept === 0
              ? t('components.inbox.screen.all_sent_now', 'All sent now.')
              : t(
                  'components.inbox.screen.sent_and_kept',
                  '{{now}} sent now, {{kept}} kept for their day.',
                  { now: String(done - kept < 0 ? 0 : done - kept), kept: String(kept) },
                ),
        tone: failed.length === 0 ? 'success' : 'warning',
        duration: 8000,
      });
      router.refresh();
    })();
  };

  // Bulk: updates are read or tidied, hires invited, time-off approvals decided together (G3).
  const picked = shown.filter((i) => checked.has(i.id));
  const allUpdates = picked.length > 0 && picked.every((i) => i.lane === 'update');
  const allHires = picked.length > 0 && picked.every((i) => i.kind === 'people.setup');
  const sameKind = picked.length > 0 && picked.every((i) => i.kind === 'timeoff.approval');
  const bulkWarning = (): string | null => {
    let worst: { out: number; of: number; team: string } | null = null;
    for (const p of picked) {
      const d = TimeOffApprovalDetail.safeParse(p.detail);
      if (!d.success || d.data.alreadyOut === null) continue;
      const out = d.data.alreadyOut.out + picked.length;
      if (worst === null || out > worst.out) {
        worst = {
          out,
          of: d.data.alreadyOut.of,
          team: d.data.teamName ?? t('components.inbox.screen.the_team', 'the team'),
        };
      }
    }
    return worst === null
      ? null
      : t(
          'components.inbox.screen.up_to_of_people_in_would',
          'Up to {{out}} of {{of}} people in {{team}} would be out at once.',
          { out: String(worst.out), of: String(worst.of), team: worst.team },
        );
  };

  const viewLabel = VIEW_LABEL[view]();
  const narrowed = search !== '' || filter.conditions.length > 0;

  // One line: what is shown, the words, the conditions, the order, the grouping.
  const toolbar = (
    <div className="flex flex-wrap items-center gap-2 p-3">
      <Select
        value={view === 'requests' ? 'todo' : view}
        onValueChange={(v) => {
          setView(v as View);
          setSelectedId(null);
          stopSelecting();
        }}
      >
        <SelectTrigger aria-label={t('components.inbox.screen.show', 'Show')} className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {VIEWS_SHOWN.map((v) => (
            <SelectItem key={v} value={v}>
              {counts[v] > 0 ? `${VIEW_LABEL[v]()} · ${String(counts[v])}` : VIEW_LABEL[v]()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {/* The field fills its box: the box takes what the line has left. */}
      <div className="min-w-48 flex-1">
        <SearchField
          label={t('components.inbox.screen.search', 'Search')}
          value={search}
          onValueChange={setSearch}
          variant="field"
          placeholder={t('components.inbox.screen.search_your_inbox', 'Search your Inbox')}
        />
      </div>
      <Button
        variant={filter.conditions.length === 0 ? 'secondary' : 'primary'}
        startIcon={<icons.filter aria-hidden />}
        onClick={() => {
          setDialog({ kind: 'filters' });
        }}
      >
        {t('components.inbox.screen.filters', 'Filters')}
        {filter.conditions.length === 0 ? null : (
          <Badge size="sm" className="ms-1.5">
            {String(filter.conditions.length)}
          </Badge>
        )}
      </Button>
      <Select
        value={sort}
        onValueChange={(v) => {
          setSort(sortOf(v));
        }}
      >
        <SelectTrigger aria-label={t('components.inbox.screen.order', 'Order')} className="w-40">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {SORTS.map((s) => (
            <SelectItem key={s} value={s}>
              {SORT_LABEL[s]()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Select
        value={grouping}
        onValueChange={(v) => {
          setGroup(GROUPS.find((g) => g === v) ?? null);
          setFolded({});
        }}
      >
        <SelectTrigger aria-label={t('components.inbox.screen.group', 'Group')} className="w-48">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {GROUPS.map((g) => (
            <SelectItem key={g} value={g}>
              {GROUP_LABEL[g]()}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {view === 'done' || view === 'snoozed' ? null : (
        <Button
          variant="ghost"
          // Under a finger a row is swiped, not ticked.
          className="touch:hidden"
          onClick={() => {
            setSelecting((s) => !s);
            setChecked(new Set());
          }}
        >
          {selecting
            ? t('components.inbox.screen.done_selecting', 'Done selecting')
            : t('components.inbox.screen.select', 'Select')}
        </Button>
      )}
    </div>
  );

  // Kithena's offer: a pile of hires is cleared from one sentence, not sixty
  // presses. Afloat at the window's foot, out of the list's way; put away, the
  // pile's own heading still offers it.
  const offer =
    putAway === null ||
    waiting.length < 2 ||
    waiting.length <= putAway ||
    sending ||
    selecting ||
    dialog !== null ? null : (
      <AssistantOffer
        action={t('components.inbox.screen.invite_with_kithena', 'Invite with Kithena')}
        onAction={() => {
          setDialog({ kind: 'invite', personIds: null });
        }}
        onDismiss={() => {
          notePutAway(waiting.length);
        }}
        // Clear of the tab bar under a finger; and of an open item where it covers the list.
        className={selected === null ? 'touch:bottom-24' : 'touch:bottom-24 max-lg:hidden'}
      >
        {t(
          'components.inbox.screen.hires_waiting',
          {
            one: '{{count}} new hire is waiting for their invitation',
            other: '{{count}} new hires are waiting for their invitation',
          },
          { count: waiting.length },
        )}
      </AssistantOffer>
    );

  const bulkBar = selecting ? (
    <BulkBar count={picked.length} onClear={stopSelecting} className="mx-3 mb-3">
      {allUpdates ? (
        <>
          <Button
            size="sm"
            onClick={() => {
              markSeen(picked.map((p) => p.id));
              setChecked(new Set());
            }}
          >
            {t('components.inbox.screen.mark_read', 'Mark read')}
          </Button>
          <Button
            size="sm"
            startIcon={<icons.archive aria-hidden />}
            onClick={() => {
              start(async () => {
                await moveToDone(picked.map((p) => p.id));
              });
              stopSelecting();
            }}
          >
            {t('components.inbox.screen.move_to_done', 'Move to Done')}
          </Button>
        </>
      ) : allHires ? (
        <Button
          size="sm"
          startIcon={<icons.assistant aria-hidden />}
          onClick={() => {
            setDialog({ kind: 'invite', personIds: hiresOf(picked) });
          }}
        >
          {t(
            'components.inbox.screen.invite_count',
            { one: 'Invite {{count}}', other: 'Invite {{count}}' },
            { count: picked.length },
          )}
        </Button>
      ) : sameKind ? (
        <>
          <Button
            size="sm"
            startIcon={<icons.approve aria-hidden />}
            onClick={() => {
              setDialog({ kind: 'bulk', decision: 'approve' });
            }}
          >
            {t('components.inbox.screen.approve', 'Approve {{length}}', {
              length: String(picked.length),
            })}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setDialog({ kind: 'bulk', decision: 'decline' });
            }}
          >
            {t('components.inbox.screen.decline', 'Decline')}
          </Button>
        </>
      ) : (
        <span className="text-sm">
          {t(
            'components.inbox.screen.pick_one_kind',
            'Pick items of one kind: new hires, time-off approvals or notifications',
          )}
        </span>
      )}
    </BulkBar>
  ) : null;

  const empty: ReactNode = narrowed ? (
    <EmptyState
      icon={<icons.search />}
      title={t('components.inbox.screen.nothing_matches', 'Nothing matches')}
      description={t(
        'components.inbox.screen.try_other_words_or_fewer_conditions',
        'Try other words or fewer conditions.',
      )}
      action={
        <Button
          size="sm"
          onClick={() => {
            setSearch('');
            setFilter({ match: 'all', conditions: [] });
          }}
        >
          {t('components.inbox.screen.clear_filters', 'Clear filters')}
        </Button>
      }
    />
  ) : view === 'done' ? (
    <EmptyState
      icon={<icons.archive />}
      title={t('components.inbox.screen.nothing_done_yet', 'Nothing done yet')}
      description={t(
        'components.inbox.screen.finished_tasks_decided_requests_and_older',
        'Finished tasks, decided requests and older updates stay here, for as long as your record does.',
      )}
    />
  ) : view === 'updates' ? (
    <EmptyState
      icon={<icons.notifications />}
      title={t('components.inbox.screen.no_notifications', 'No notifications')}
      description={t(
        'components.inbox.screen.what_is_only_for_you_to_know',
        'What is only for you to know arrives here: a change decided, someone joining your team.',
      )}
    />
  ) : view === 'snoozed' ? (
    <EmptyState
      icon={<icons.scheduled />}
      title={t('components.inbox.screen.nothing_snoozed', 'Nothing snoozed')}
      description={t(
        'components.inbox.screen.snooze_puts_a_task_away',
        'Snooze puts a task away until the day you pick; it comes back as new.',
      )}
    />
  ) : (
    <EmptyState
      icon={<icons.success />}
      title={t('components.inbox.screen.all_caught_up', 'You are all caught up')}
      description={t(
        'components.inbox.screen.new_work_arrives_here',
        'New work arrives here first, and on your phone and desktop if you turn on push notifications.',
      )}
      action={
        <Button asChild size="sm">
          <a href="/settings/notifications">
            {t('components.inbox.screen.notification_settings', 'Notification settings')}
          </a>
        </Button>
      }
    />
  );

  const row = (i: Shown, place: VirtualRowProps): JSX.Element => (
    <InboxRow
      key={`item:${i.id}`}
      row={place}
      item={i}
      now={now}
      zone={zone}
      href={address(i.id)}
      selected={i.id === selectedId}
      selecting={selecting}
      checked={checked.has(i.id)}
      // Said by the heading it sits under.
      where={grouping !== 'type' && grouping !== 'module'}
      onCheck={(on) => {
        check([i.id], on);
      }}
      onOpen={() => {
        openItem(i);
      }}
      {...(i.lane === 'update'
        ? {
            swipe: [
              {
                label: i.unread
                  ? t('components.inbox.screen.read', 'Read')
                  : t('components.inbox.screen.unread', 'Unread'),
                tone: 'accent' as const,
                onSelect: () => {
                  if (i.unread) setReadHere((was) => new Set([...was, i.id]));
                  start(async () => {
                    await markRead([i.id], i.unread);
                  });
                },
              },
              {
                label: t('components.inbox.screen.done', 'Done'),
                onSelect: () => {
                  start(async () => {
                    await moveToDone([i.id]);
                  });
                },
              },
            ],
          }
        : {})}
    />
  );

  // A group's heading: its name and count, what is new in it, a way to fold it,
  // and, for a pile Kithena can clear, the way to clear it.
  const heading = (line: Extract<Line, { kind: 'head' }>, place: VirtualRowProps): JSX.Element => {
    const ids = line.group.items.map((i) => i.id);
    const news = line.group.items.filter((i) => i.unread).length;
    const hires = hiresOf(line.group.items.filter((i) => !i.dim));
    const allChecked = ids.every((id) => checked.has(id));
    const Heading = line.under ? 'h3' : 'h2';
    return (
      <li key={line.key} {...place} className="flex items-center gap-1.5 px-2.5 pt-3 pb-1">
        {selecting ? (
          <Checkbox
            className="ms-2 me-1"
            aria-label={t('components.inbox.screen.select_all_in', 'Select all in {{group}}', {
              group: line.name,
            })}
            checked={allChecked}
            onCheckedChange={(on) => {
              check(ids, on === true);
            }}
          />
        ) : null}
        <Heading className="min-w-0">
          <Button
            variant="ghost"
            size="sm"
            aria-expanded={line.open}
            startIcon={line.open ? <icons.expand aria-hidden /> : <icons.next aria-hidden />}
            onClick={() => {
              setFolded((was) => ({ ...was, [line.group.key ?? '']: !line.open }));
            }}
          >
            <span className={`truncate text-fg ${line.under ? 'font-medium' : 'font-semibold'}`}>
              {line.name}
            </span>
          </Button>
        </Heading>
        <Badge size="sm" tone="neutral">
          {String(ids.length)}
        </Badge>
        {news === 0 ? null : (
          <Badge size="sm" tone="accent" variant="solid">
            {t(
              'components.inbox.screen.count_new',
              { one: '{{count}} new', other: '{{count}} new' },
              { count: news },
            )}
          </Badge>
        )}
        <span className="flex-1" />
        {hires.length < 2 || selecting ? null : (
          <Button
            size="sm"
            startIcon={<icons.assistant aria-hidden />}
            onClick={() => {
              setDialog({ kind: 'invite', personIds: hires });
            }}
          >
            {t(
              'components.inbox.screen.invite_count',
              { one: 'Invite {{count}}', other: 'Invite {{count}}' },
              { count: hires.length },
            )}
          </Button>
        )}
      </li>
    );
  };

  // A module's name, once, over its areas: said by area, where "People › New
  // hires" and "People › Changes" would each repeat it.
  const section = (
    line: Extract<Line, { kind: 'section' }>,
    place: VirtualRowProps,
  ): JSX.Element => (
    // Padding, not a margin: a row is measured by its own box.
    <li key={line.key} {...place} className={line.first ? 'px-5 pt-3' : 'px-5 pt-4'}>
      <div
        className={`flex items-baseline gap-2 ${line.first ? '' : 'border-t border-border pt-4'}`}
      >
        <h2 className="text-base font-semibold text-fg">{line.name}</h2>
        <span className="text-sm text-fg-muted tabular-nums">{String(line.count)}</span>
      </div>
    </li>
  );

  // The list as one column of rows, headings among them, so only what is on
  // screen is drawn and the rest arrives a page at a time.
  const lines: readonly Line[] = groups.flatMap((g, at): Line[] => {
    const items = g.items.map((i): Line => ({ kind: 'item', key: `item:${i.id}`, item: i }));
    if (g.key === null) return items;
    const open = isOpen(g);
    const area = g.items[0] === undefined ? null : areaOf(g.items[0]);
    const among = g.section === null ? [] : groups.filter((o) => o.section === g.section);
    // A module whose work has no area of its own is its own heading.
    const under = g.section !== null && (among.length > 1 || area !== null);
    return [
      ...(under && among[0] === g
        ? [
            {
              kind: 'section' as const,
              key: `section:${g.section}`,
              name: moduleName(g.section),
              count: among.reduce((n, o) => n + o.items.length, 0),
              first: at === 0,
            },
          ]
        : []),
      {
        kind: 'head',
        key: `head:${g.key}`,
        name: under
          ? (area ?? t('components.inbox.screen.heading_general', 'General'))
          : headingOf(grouping, g.key),
        group: g,
        open,
        under,
      },
      ...(open ? items : []),
    ];
  });
  const listFor = `${view}|${search}|${JSON.stringify(filter)}|${sort}|${grouping}`;
  const [paged, setPaged] = useState({ for: listFor, limit: PAGE });
  if (paged.for !== listFor) setPaged({ for: listFor, limit: PAGE });
  const limit = paged.for === listFor ? paged.limit : PAGE;
  const drawn = lines.slice(0, limit);
  const current = new Map(items.map((i) => [i.id, i]));
  const drawLine = (line: Line, _index: number, place: VirtualRowProps): ReactNode =>
    line.kind === 'item'
      ? row(current.get(line.item.id) ?? line.item, place)
      : line.kind === 'section'
        ? section(line, place)
        : heading(line, place);

  const body: ReactNode =
    lines.length === 0 ? (
      <div className="p-6">{empty}</div>
    ) : (
      <Suspense
        fallback={
          <List navigable aria-label={viewLabel}>
            {drawn.map((line, i) =>
              drawLine(line, i, {
                'data-index': i,
                'aria-setsize': drawn.length,
                'aria-posinset': i + 1,
              }),
            )}
          </List>
        }
      >
        <VirtualList
          label={viewLabel}
          items={drawn}
          itemKey={(line) => line.key}
          scroll="page"
          listItems
          navigable
          estimateItemHeight={ROW_HEIGHT}
          {...(limit < lines.length
            ? {
                onEndReached: () => {
                  setPaged({ for: listFor, limit: limit + PAGE });
                },
              }
            : {})}
          // Items, not lines: a heading is none, and a folded group's are not on show.
          total={visible.length}
          loaded={drawn.filter((l) => l.kind === 'item').length}
          renderItem={drawLine}
        />
      </Suspense>
    );

  const list = (
    // `clip`, not `hidden`: rounded without becoming a scroll box, so the
    // window scrolls the list.
    <div className="flex flex-col overflow-clip rounded-2xl bg-surface shadow-sm">
      {read.unanswered.length === 0 ? null : (
        <p className="border-b border-border px-4 py-2 text-sm text-fg-muted">
          {t(
            'components.inbox.screen.modules_did_not_answer',
            {
              one: '{{modules}} did not answer just now; its items will be back.',
              other: '{{modules}} did not answer just now; their items will be back.',
            },
            { count: read.unanswered.length, modules: formatList(read.unanswered.map(moduleName)) },
          )}
        </p>
      )}
      <div
        className="pb-2"
        onPointerOver={(event) => {
          const href = (event.target as HTMLElement).closest('a')?.getAttribute('href');
          const id = href == null ? null : new URL(href, 'http://inbox').searchParams.get('item');
          if (id !== null) void ahead(id);
        }}
        onKeyDown={(event) => {
          // D5: X selects the row in focus, as in Review.
          if (event.key !== 'x' || event.metaKey || event.ctrlKey || event.altKey) return;
          if (view === 'done' || view === 'snoozed') return;
          const href = (event.target as HTMLElement).closest('a')?.getAttribute('href') ?? '';
          const id = new URL(href, 'http://inbox').searchParams.get('item');
          if (id === null) return;
          event.preventDefault();
          setSelecting(true);
          check([id], !checked.has(id));
        }}
      >
        {body}
      </div>
      {bulkBar}
    </div>
  );

  const summary =
    fresh.length === 0 && counts.todo === 0
      ? t('components.inbox.screen.nothing_new', 'Nothing new, nothing waiting on you')
      : [
          fresh.length === 0
            ? null
            : t(
                'components.inbox.screen.count_new',
                { one: '{{count}} new', other: '{{count}} new' },
                { count: fresh.length },
              ),
          counts.todo === 0
            ? null
            : t(
                'components.inbox.screen.count_need_you',
                { one: '{{count}} needs you', other: '{{count}} need you' },
                { count: counts.todo },
              ),
        ]
          .filter((x) => x !== null)
          .join(' · ');

  // What the conditions can be on: every type and outcome the Inbox holds now.
  const choices = useMemo(
    (): FilterChoices => ({
      modules: read.modules,
      types: [...new Set(read.items.map(typeOf))].toSorted((a, b) => a.localeCompare(b)),
      outcomes: [
        ...new Set(read.items.flatMap((i) => (i.outcome === null ? [] : [i.outcome.label]))),
      ],
    }),
    [read.items, read.modules],
  );

  return (
    <div className="flex flex-col gap-4">
      <PageHeader
        title={t('components.inbox.screen.inbox', 'Inbox')}
        description={summary}
        figures={[
          {
            label: t('components.inbox.screen.figure_new', 'new'),
            value: fresh.length.toLocaleString(),
          },
          {
            label: t('components.inbox.screen.figure_need_you', 'need you'),
            value: counts.todo.toLocaleString(),
          },
        ]}
        actions={
          <>
            {fresh.length === 0 ? null : (
              <Button
                variant="ghost"
                onClick={() => {
                  setReadHere((was) => new Set([...was, ...fresh.map((i) => i.id)]));
                  start(async () => {
                    await markRead(fresh.map((i) => i.id));
                    await markAllRead();
                  });
                }}
              >
                {t('components.inbox.screen.mark_all_read', 'Mark all read')}
              </Button>
            )}
            {approves ? (
              <Button
                startIcon={<icons.transfer aria-hidden />}
                onClick={() => {
                  // Open at the press; who can cover is usually here already.
                  const kept = readCover();
                  setDialog({ kind: 'handover', cover: kept.had });
                  if (kept.had !== null) return;
                  void kept.asked.then((answer) => {
                    setDialog((was) =>
                      was?.kind !== 'handover'
                        ? was
                        : answer === null
                          ? null
                          : { kind: 'handover', cover: answer },
                    );
                    if (answer === null) {
                      toast({
                        title: t(
                          'components.inbox.screen.could_not_read_who_can_cover',
                          'Could not read who can take your approvals. Try again in a moment.',
                        ),
                        tone: 'warning',
                      });
                    }
                  });
                }}
              >
                {t('components.inbox.screen.hand_over', 'Hand over')}
              </Button>
            ) : null}
            <Button asChild variant="ghost" startIcon={<icons.settings aria-hidden />}>
              <a href="/settings/notifications">
                {t('components.inbox.screen.notifications', 'Notifications')}
              </a>
            </Button>
          </>
        }
      />
      <Waking
        area={
          formatList(read.unanswered.map(moduleName)) || t('components.inbox.screen.inbox', 'Inbox')
        }
        waking={read.waking && read.items.length === 0}
      >
        <div className="flex flex-col gap-4">
          {/* Over the list and the item both: it is what both are shown by. Not
              pinned: the open item pins under the page's header, where this would sit. */}
          <div className="rounded-2xl bg-surface shadow-sm">{toolbar}</div>
          <ListDetail
            listWidth="30rem"
            splitFrom="lg"
            listLabel={viewLabel}
            detailLabel={t('components.inbox.screen.item', 'Item')}
            selected={selected !== null}
            onBack={() => {
              setSelectedId(null);
            }}
            backLabel={t('components.inbox.screen.back_to', 'Back to {{LABEL}}', {
              LABEL: viewLabel,
            })}
            list={list}
            detail={
              selected === null ? null : (
                <div className="rounded-2xl bg-surface shadow-sm">
                  <Suspense fallback={null}>
                    <InboxDetail
                      key={selected.id}
                      item={selected}
                      now={now}
                      zone={zone}
                      onNext={next}
                      {...(selected.id === item && screen !== undefined ? { screen } : {})}
                    />
                  </Suspense>
                </div>
              )
            }
            emptyDetail={
              <div className="grid min-h-[min(32rem,60dvh)] place-items-center rounded-2xl bg-surface shadow-sm">
                <EmptyState
                  icon={<icons.inbox />}
                  title={t(
                    'components.inbox.screen.choose_something_from_the_list',
                    'Choose something from the list',
                  )}
                  description={t(
                    'components.inbox.screen.it_opens_here_to_act_on',
                    'It opens here, and what it asks of you is done here too.',
                  )}
                />
              </div>
            }
          />
        </div>
      </Waking>
      {offer}
      {dialog?.kind === 'filters' ? (
        <Suspense fallback={null}>
          <FiltersDialog
            open
            onOpenChange={(open) => {
              if (!open) setDialog(null);
            }}
            choices={choices}
            filter={filter}
            onApply={setFilter}
          />
        </Suspense>
      ) : null}
      {dialog?.kind === 'invite' ? (
        <Suspense fallback={null}>
          <InviteDialog
            personIds={dialog.personIds}
            now={now}
            zone={zone}
            onClose={() => {
              setDialog(null);
            }}
            onSend={invite}
          />
        </Suspense>
      ) : null}
      {dialog?.kind === 'bulk' ? (
        <Suspense fallback={null}>
          <BulkDecideDialog
            items={picked}
            decision={dialog.decision}
            warning={dialog.decision === 'approve' ? bulkWarning() : null}
            onClose={() => {
              setDialog(null);
            }}
            onConfirm={(note) => {
              const ids = picked.flatMap((p) => {
                const d = TimeOffApprovalDetail.safeParse(p.detail);
                return d.success ? [d.data.requestId] : [];
              });
              setDialog(null);
              stopSelecting();
              start(async () => {
                await decideTimeOffMany(ids, dialog.decision, note);
                router.refresh();
              });
            }}
          />
        </Suspense>
      ) : null}
      {dialog?.kind === 'handover' ? (
        <Suspense fallback={null}>
          <HandOverDialog
            loading={dialog.cover === null}
            candidates={dialog.cover?.candidates ?? []}
            current={dialog.cover?.current ?? null}
            onClose={() => {
              setDialog(null);
            }}
            onStop={() => {
              if (dialog.cover === null) return;
              const approverId = dialog.cover.approverId;
              setDialog(null);
              start(async () => {
                await handOver(approverId, null);
              });
            }}
            onSave={(input) => {
              if (dialog.cover === null) return;
              const approverId = dialog.cover.approverId;
              setDialog(null);
              start(async () => {
                await handOver(approverId, input);
              });
            }}
          />
        </Suspense>
      ) : null}
    </div>
  );
}
