'use client';

import {
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  memo,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FocusEvent,
  type JSX,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
} from 'react';
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
  type Announcements,
  type DragEndEvent,
} from '@dnd-kit/core';
import { restrictToParentElement, restrictToVerticalAxis } from '@dnd-kit/modifiers';
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import {
  columnGroupingFeature,
  createCoreRowModel,
  createExpandedRowModel,
  createGroupedRowModel,
  createSortedRowModel,
  rowExpandingFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_basic,
  tableFeatures,
  useTable,
  type ColumnDef,
  type ExpandedState,
  type RowSelectionState,
  type Row,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import {
  observeElementRect,
  useVirtualizer,
  useWindowVirtualizer,
  type Virtualizer,
} from '@tanstack/react-virtual';
import { ArrowUpDown, ChevronRight, GripVertical } from 'lucide-react';

import { cn } from '../../lib/cn';
import { AHEAD_PX, drawAhead, useCatchUp } from '../../lib/draw-ahead';
import {
  actionPressed,
  pressed,
  sequenceArmed,
  useShortcutKeys,
  type RowAction,
} from '../../lib/shortcut-keys';
import { Checkbox } from '../checkbox/checkbox';
import { Skeleton } from '../feedback/feedback';
import { RowMenu } from './row-menu';
import type * as TableScroll from './table-scroll';
import { useArrival } from '../reveal/reveal';
import { ScrollPositionRail } from '../scroll-position/scroll-position-rail';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  type SortDirection,
} from './table';
import { t } from '../../lib/i18n';
import { formatNumber } from '../../lib/intl';

/**
 * The table, with everything a table is asked for.
 *
 * Sorting, selection with bulk actions, expandable detail rows and drag
 * reordering are the same four requests on every screen that has a list on it,
 * and building them four times produces four subtly different keyboard
 * behaviours. They compose here instead: each is a prop, each is off by
 * default, and each is built from the same `Table` primitives a hand-rolled
 * table would use, so a caller can still drop to those for anything unusual.
 *
 * ### It is one table, not four components
 *
 * The alternative (`SortableTable`, `SelectableTable`, `ExpandableTable`) falls
 * apart the first time somebody needs two of them, which is immediately.
 *
 * ### Detail rows stay inside the table
 *
 * A `<tr>` with a spanning cell, not a `<div>` grafted underneath. That keeps
 * the column relationships for a screen reader, keeps keyboard order in step
 * with reading order, and keeps the whole thing printable.
 *
 * ### Sorting and manual order are mutually exclusive
 *
 * A dragged row means nothing in a sorted table, because the next sort throws
 * it away.
 * The handles disable themselves while a sort is active, and say so, rather
 * than accepting a gesture whose result will not survive.
 *
 * ### Under a finger it is a list of cards
 *
 * The first column becomes the card's title and the rest wrap underneath it,
 * each prefixed with its `shortHeader` when there is one. It is the same
 * `<table>` restyled, not a second tree, so the row, cell and header
 * associations a screen reader relies on survive, and so do selection,
 * expansion and the drag handles. Sortable headers become a row of chips above
 * the cards, and "Select all" gets a visible label.
 *
 * It keys on the pointer (`touch:`), never the viewport: a phone-sized window
 * on a desk still has a mouse and still wants columns.
 *
 * ### It moves from the keyboard
 *
 * A table whose rows do something (open, select, preview, act) is a grid with
 * a roving row focus: Tab reaches one row, and from it J and K or ↓ and ↑ move
 * the focus, Home and End jump, Enter or O opens (`onRowClick`), X selects,
 * ⇧J and ⇧K (or ⇧↓ ⇧↑) extend the selection, Space previews
 * (`onRowPreview`), a `rowActions` key runs that action, and Escape clears
 * the selection, then leaves the row. The letters are the app's to change
 * (`setShortcutKeys`) and go quiet when it turns character keys off; the
 * arrows, Enter and Escape always work. A screen reader hears a grid, the row
 * it is on, and whether the row is selected.
 */

/**
 * The end padding `TableCell` gives a row's last cell. A row that opens ends
 * in the card's chevron cell, hidden at a desk, so the last cell anybody sees
 * is no longer `:last-child` and takes this by name instead: its value then
 * ends where its heading does.
 */
const ROW_END = 'pe-5 [[data-dense]_&]:pe-4';

/*
 * The card layout, one class list per part, so the `<table>` markup below stays
 * one tree. `!` because the desk layout pads cells with `first:` and `last:`,
 * which outrank a plain variant.
 */
const CARD = {
  table: 'touch:block',
  section: 'touch:block',
  /*
   * The header's cells stop being sticky one by one; the header as a whole
   * sticks instead, opaque, over the cards.
   */
  head: 'touch:block touch:[&_th]:static! touch:[&_th]:bg-transparent! touch:[&_th]:shadow-none! touch:[[data-sticky-header]_&]:sticky touch:[[data-sticky-header]_&]:top-(--reach-table-top,0px) touch:[[data-sticky-header]_&]:z-20 touch:[[data-sticky-header]_&]:bg-surface',
  headRow: 'touch:flex touch:flex-wrap touch:items-center touch:gap-2 touch:px-4 touch:py-2.5',
  row: 'touch:relative touch:flex touch:flex-wrap touch:items-center touch:gap-x-3.5 touch:gap-y-1 touch:py-3.5 touch:pe-4',
  /** Start padding clearing 0, 1 or 2 leading controls (grip, checkbox). */
  rowStart: ['touch:ps-4', 'touch:ps-15', 'touch:ps-26'],
  lead: ['touch:start-4', 'touch:start-15'],
  leadCell: 'touch:absolute touch:top-1.5 touch:h-auto! touch:w-auto! touch:p-0!',
  cell: 'touch:block touch:h-auto! touch:p-0!',
  title: 'touch:basis-full touch:text-base touch:font-semibold',
  /** The title when a `cardTrailing` value shares its line. */
  titleBeside: 'touch:min-w-0 touch:flex-1 touch:basis-0',
  /*
   * Ends the title line when a `cardTrailing` value shares it, so the details
   * wrap below both. A pseudo-element of a flex row is a flex item, and unlike
   * an extra cell it does not move the row's `last:` padding.
   */
  titleBreak:
    "touch:after:order-2 touch:after:block touch:after:basis-full touch:after:content-['']",
  /** A `cardTrailing` value: the end of the title line, in full ink. */
  trailing:
    'touch:order-1 touch:shrink-0 touch:text-right touch:text-sm touch:font-semibold touch:text-fg touch:tabular-nums',
  meta: 'touch:static touch:order-3 touch:text-left touch:text-sm touch:text-fg-muted',
  /** The `shortHeader` in front of a value, only on a cell that has one. */
  label: 'touch:before:me-1.5 touch:before:text-fg-subtle touch:before:content-[attr(data-label)]',
} as const;

/**
 * The feature set this table opts into, declared once.
 *
 * TanStack Table v9 is modular: a feature that is not named here is not in the
 * bundle and its options do not typecheck. Sorting (one column or several),
 * selection, expansion and grouping are what this component exposes, so they
 * are what is listed. Column widths are the component's own, controlled like
 * the rest of its state. Filtering, pagination and pinning are
 * deliberately absent, and adding one is a decision made here rather than a
 * prop appearing by accident.
 *
 * Only two sort functions are registered for the same reason: importing the
 * `sortFns` bundle would pull every built-in comparator into every application
 * that renders a table.
 */
/**
 * What TanStack is willing to accept as a row: its own `RowData`, which is
 * `Record<string, any> | Array<any>`. Using the library's own alias rather than
 * a narrower one of ours keeps the column definitions assignable.
 */
type TableRow = RowData;

const FEATURES = tableFeatures({
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  sortFns: { alphanumeric: sortFn_alphanumeric, basic: sortFn_basic },
  rowSelectionFeature,
  rowExpandingFeature,
  expandedRowModel: createExpandedRowModel(),
  columnGroupingFeature,
  groupedRowModel: createGroupedRowModel(),
  coreRowModel: createCoreRowModel(),
});

/** A striped row: the sunken fill at 60%, mixed solid so a sticky cell can inherit it. */
const STRIPE =
  'bg-[color-mix(in_oklch,var(--reach-color-surface-sunken)_60%,var(--reach-color-surface))]';

/** The column TanStack groups on. Never rendered: the group header row shows its value. */
const GROUP_COLUMN = '__group';

/** A column's narrowest and widest, in px, and its width when it names none. */
const COLUMN_MIN = 64;
const COLUMN_MAX = 960;
const COLUMN_DEFAULT = 176;
/**
 * A leading control's column (the box, the disclosure, the grip): the 16px
 * control, the first cell's 20px start and 12px end, and room for its focus
 * ring, which at 40px ran under the pinned column beside it and was cut.
 */
const LEAD_PX = 48;
/**
 * Rows standing in at the foot for what has not loaded yet, whenever more
 * is to come: the table never ends on its last loaded row and then jumps when
 * the next page lands, it runs on into rows still being drawn, fading.
 */
const COMING_ROWS = 3;
/** How near the end, in px, counts as the end. */
const END_MARGIN = 480;
/**
 * Rows drawn above and below the view at rest: about three screens each way
 * on a desk. At twenty, a wheel turned after a pause reached the spacers
 * before the lead (`drawAhead`) had a direction to draw in.
 */
const OVERSCAN = 40;

/**
 * How far from the end of what is loaded the next page is asked for: the
 * last 30% of it, and never less than `END_MARGIN`, so the page has landed
 * before the reader gets there and the end is never seen waiting.
 */
const ahead = (loaded: number): number => Math.max(END_MARGIN, loaded * 0.3);

/** Runs `attach` once `table-scroll.ts` has loaded; the cleanup undoes it, or stops it from running. */
function afterLoad(attach: (m: typeof TableScroll) => () => void): () => void {
  let detach: (() => void) | null = null;
  let gone = false;
  void import('./table-scroll').then((m) => {
    if (!gone) detach = attach(m);
  });
  return () => {
    gone = true;
    detach?.();
  };
}

/** The box a virtualized table assumes until it has one: a window's height. */
const UNMEASURED = { width: 0, height: 900 };

/**
 * The box's size as the virtualizer follows it, from its first real size on.
 * A box with no height yet (not laid out, or hidden by a breakpoint) keeps
 * `UNMEASURED`, so it draws rows rather than nothing.
 */
const observeSizedRect = (
  instance: Virtualizer<HTMLDivElement, Element>,
  cb: (rect: { width: number; height: number }) => void,
): (() => void) | undefined =>
  observeElementRect(instance, (rect) => {
    if (rect.height > 0) cb(rect);
  });

const clampWidth = (w: number): number => Math.min(COLUMN_MAX, Math.max(COLUMN_MIN, Math.round(w)));

/** `'10rem'` or `'160px'` as px; anything else is the default. */
function widthOf(width: string | undefined): number {
  const m = /^([\d.]+)(rem|px)$/.exec(width ?? '');
  if (m === null) return COLUMN_DEFAULT;
  return clampWidth(Number(m[1]) * (m[2] === 'rem' ? 16 : 1));
}

/**
 * The spare width of a table narrower than its container, given only to the
 * columns whose cells overflow, and never more than each one needs. With no
 * spare, or nothing overflowing, nothing moves. Pure, for its test.
 */
export function stretchOverflowing(
  spare: number,
  overflow: Readonly<Record<string, number>>,
): Record<string, number> {
  const total = Object.values(overflow).reduce((n, v) => n + Math.max(0, v), 0);
  if (spare <= 0 || total <= 0) return {};
  const share = Math.min(1, spare / total);
  return Object.fromEntries(
    Object.entries(overflow)
      .filter(([, v]) => v > 0)
      .map(([id, v]) => [id, Math.floor(v * share)]),
  );
}

/** The column named in a sort label: its header if that is text, else its short header. */
function columnName<T>(column: DataColumn<T>): string {
  return typeof column.header === 'string' ? column.header : (column.shortHeader ?? column.id);
}

/**
 * "Team, then start date". Exported for its test: the label is what a phone
 * shows instead of the header row, so its wording is the sort's only readout.
 */
export function describeSorts<T>(
  sorts: readonly DataTableSort[],
  columns: readonly DataColumn<T>[],
): string {
  return sorts
    .map((sort, index) => {
      const column = columns.find((candidate) => candidate.id === sort.columnId);
      const name = column ? columnName(column) : sort.columnId;
      return index === 0 ? name : name.toLowerCase();
    })
    .join(', then ');
}

function toSortList(
  sort: DataTableSort | readonly DataTableSort[] | null | undefined,
): readonly DataTableSort[] {
  if (sort === null || sort === undefined) return [];
  return 'columnId' in sort ? [sort] : sort;
}

export interface DataColumn<T> {
  /** Stable id. Used for the sort state and as the React key. */
  id: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** Right-align with tabular figures. For money, counts and dates. */
  numeric?: boolean;
  /** Fixed width, e.g. `'10rem'`. */
  width?: string;
  /** Pins the column during horizontal scroll. Use it for the identity column. */
  sticky?: boolean;
  /**
   * Left off the card a row becomes under a finger. For a column that only
   * makes sense compared down the table, not read one record at a time.
   */
  hideOnCard?: boolean;
  /** Makes the column sortable. Return the value to compare on. */
  sortBy?: (row: T) => string | number;
  /** A short label for the column, used in the stacked readout on narrow screens. */
  shortHeader?: string;
  /**
   * Under a finger, the value sits at the end of the card's title line rather
   * than among the details underneath. For the one figure a row is compared
   * on: a salary, a balance, a count. At most one column.
   */
  cardTrailing?: boolean;
  /**
   * The value shown for this column on a group's header row when the table is
   * grouped: a sum, a count, a range. Given the group's rows; formatting is
   * the caller's, so money stays exact.
   */
  aggregate?: (rows: readonly T[]) => ReactNode;
  className?: string;
}

export interface DataTableSort {
  columnId: string;
  direction: Exclude<SortDirection, null>;
}

export interface DataTableReorder {
  id: string;
  from: number;
  to: number;
  /** The ids in their new order. */
  order: readonly string[];
}

/** What a caller can ask of the table from outside it, through `ref`. */
export interface DataTableHandle {
  /**
   * Brings a row into view: smoothly, unless the reader asked for reduced
   * motion, and not at all when it is already in full view. A virtualized row
   * is mounted on the way. With `focus`, the keyboard lands on it too.
   */
  revealRow: (id: string, options?: { readonly focus?: boolean }) => void;
}

export interface DataTableProps<T extends TableRow> {
  ref?: Ref<DataTableHandle>;
  rows: readonly T[];
  columns: readonly DataColumn<T>[];
  /** Stable identity. An index stops being identity the moment anything sorts. */
  rowId: (row: T) => string;
  /** Names the table for assistive tech. */
  label: string;
  /** A visible caption under the table. */
  caption?: ReactNode;

  /** Detail for one row. Return `null` for a row with nothing more to say. */
  renderDetail?: (row: T) => ReactNode;
  expanded?: readonly string[];
  onExpandedChange?: (expanded: readonly string[]) => void;
  defaultExpanded?: readonly string[];
  /** Only one detail row open at a time. */
  singleExpand?: boolean;

  /** Row checkboxes, a select-all, and the bulk bar. */
  selectable?: boolean;
  selected?: readonly string[];
  onSelectedChange?: (selected: readonly string[]) => void;
  defaultSelected?: readonly string[];
  /** The actions offered for the current selection. Rendered in the bulk bar. */
  bulkActions?: (rows: T[]) => ReactNode;

  /**
   * Current sort. Uncontrolled, and sorted for you, when omitted. A list is a
   * multi-column sort, most significant first.
   */
  sort?: DataTableSort | readonly DataTableSort[] | null;
  /** Fires with the primary sort. `onSortsChange` has the whole list. */
  onSortChange?: (sort: DataTableSort | null) => void;
  onSortsChange?: (sorts: readonly DataTableSort[]) => void;
  defaultSort?: DataTableSort | readonly DataTableSort[] | null;
  /**
   * Shift-click adds a column to the sort instead of replacing it. Headers
   * then carry their position in the order as a small number.
   */
  multiSort?: boolean;

  /**
   * Groups the rows by the value this returns, under a header row per group
   * that collapses, counts its rows and shows each column's `aggregate`. The
   * value need not be a column. Groups come in the order their first row
   * does, so a table that pages should have its rows arrive in group order
   * (sort by the same thing, on the server), and a count is of the rows
   * loaded. Headings are rows of their own, `rowgroup` headers, virtualized
   * with the rest. Keep the function stable (module scope or `useCallback`);
   * rows cannot be dragged while grouped.
   */
  groupBy?: (row: T) => string;
  /**
   * How many rows a group holds, for a table that pages: its heading then
   * counts the whole group rather than the rows loaded so far.
   */
  groupCount?: (group: string) => number | undefined;
  /** Groups, by value, that start collapsed. */
  defaultCollapsedGroups?: readonly string[];

  /**
   * Every other row washed, so a wide row can be followed across by eye.
   * Counted on the row's position, not the DOM's, so a virtualized body keeps
   * the rhythm as rows come and go. Never over a selection.
   */
  striped?: boolean;
  /**
   * A drag handle on every header's right edge, and the arrow keys on it
   * (Shift for bigger steps), to widen a column and read what it truncates.
   * The table lays out on the widths, so a cell ellipsizes rather than
   * pushing its neighbours.
   */
  resizable?: boolean;
  /**
   * How the columns get their widths. `content` (the default without
   * `resizable`) is the browser's table layout: each column as wide as what
   * it holds. `fixed` (the default with it) lays out on the declared widths,
   * gives spare room once to the columns the first rows overflow, and never
   * moves them again: rows arriving or scrolling past cannot nudge a column,
   * which is what a table that keeps loading needs. `fill` is `fixed` with
   * the widths read as shares of the whole width: the table spans its box,
   * each column wider in proportion, and still never moves as rows come.
   */
  columnSizing?: 'content' | 'fixed' | 'fill';
  /** Widths in px by column id. Uncontrolled when omitted. */
  columnWidths?: Readonly<Record<string, number>>;
  onColumnWidthsChange?: (widths: Readonly<Record<string, number>>) => void;
  /**
   * Called when the reader scrolls near the end: fetch the next page and
   * append it. Only a table whose container has a height of its own scrolls,
   * so pass one through `containerClassName`. It is not called while
   * `loadingMore` is set; without that, it can fire again before rows
   * arrive, so guard it.
   */
  onEndReached?: () => void;
  /** The next page is on its way: a skeleton row, in the rows' shape, sits under the last one. */
  loadingMore?: boolean;
  /**
   * Said under the last row once there is nothing more to load, so the end of
   * a long list reads as the end and not as a page still coming: "That's
   * everyone · 57 people". Without it, nothing is said.
   */
  endLabel?: ReactNode;
  /**
   * How many rows there are in all, loaded or not: said above the table,
   * "Showing 150 of 388". A table the window scrolls that keeps loading (or
   * is given this) also offers a way back to the top under its pinned header.
   */
  total?: number;

  /** Drag handles on every row. Disabled while a sort is active. */
  reorderable?: boolean;
  onReorder?: (move: DataTableReorder) => void;

  /** A word for what a row is, used in every generated control name. */
  describeRow?: (row: T) => string;
  /** A click on the row; also Enter or O, unless `onRowOpen` says otherwise. */
  onRowClick?: (row: T) => void;
  /**
   * Enter or O on the focused row, where opening differs from a click: a
   * click previews, Enter goes to the record.
   */
  onRowOpen?: (row: T) => void;
  /** Space on the focused row: a quick look at it, without leaving the list. */
  onRowPreview?: (row: T) => void;
  /**
   * What can be done to one row: a menu at the row's end listing each with its
   * keys, which also run it while the row has focus. A destructive one
   * confirms in its own `onSelect`.
   */
  rowActions?: (row: T) => readonly RowAction[];
  /**
   * Under a finger, keep the row menu on each card, at the end of its title
   * line. Off by default: a card is usually its own way in, and its actions
   * live on what it opens. On when the actions are the only way to them.
   */
  rowMenuOnCard?: boolean;
  /**
   * The row whose record is open beside the table, in a quick look or a
   * detail pane: marked with the accent edge and `aria-current`, so the
   * reader keeps their place while the pane changes.
   */
  activeRowId?: string | null;
  /** Shown in place of the body when there are no rows. */
  empty?: ReactNode;
  stickyHeader?: boolean;
  /**
   * The page's list: the window scrolls it (`scroll="page"`), its header
   * pins under the page's sticky header, only the rows on screen are drawn
   * and `onEndReached` fires as the page nears its end. What a directory, a
   * queue or a log is; `stickyHeader` and page scrolling in one word, so
   * every such list behaves the same and no page has a second scroll.
   */
  fill?: boolean;
  /**
   * The rows first drawn arrive one after another, once: a list opening as
   * its page does. Rows that scroll into view later are just drawn.
   */
  arrive?: boolean;
  /**
   * What scrolls. `self` (the default): the table's own box, given a height
   * through `containerClassName`. `page`: the window, with the table as tall
   * as its rows, so a page with more above the table has one scroll, not a
   * page scroll and a table scroll inside it. The header then pins to the top
   * of the window, the rows virtualize against it, and `onEndReached` fires as
   * the page nears the table's end.
   */
  scroll?: 'self' | 'page';
  /** Shorter rows and smaller type. Has no effect on the cards under a finger. */
  dense?: boolean;
  containerClassName?: string;
  className?: string;

  /**
   * Render only the rows on screen.
   *
   * Off, on, or `'auto'` (the default), which turns itself on past
   * `virtualizeThreshold` rows. Ignored while rows are reorderable: dnd-kit
   * resolves a drop against mounted nodes, so an unmounted row is not a drop
   * target and dragging to the end of a long list would silently do nothing.
   *
   * A virtualized table sets `aria-rowcount` and `aria-rowindex`, because
   * otherwise a screen reader announces the handful of rows that happen to be
   * mounted as though they were the whole table.
   */
  virtualize?: boolean | 'auto';
  /** Row count past which `'auto'` starts virtualizing. */
  virtualizeThreshold?: number;
  /**
   * A row's height in px: a virtualized desk row is drawn exactly this tall,
   * and the rows not yet drawn are counted at it. The default is a row of the
   * table's density, a `TableCell` and its hairline.
   */
  estimateRowHeight?: number;
}

export function DataTable<T extends TableRow>({
  ref,
  rows,
  columns,
  rowId,
  label,
  caption,
  renderDetail,
  expanded,
  onExpandedChange,
  defaultExpanded,
  singleExpand = false,
  selectable = false,
  selected,
  onSelectedChange,
  defaultSelected,
  bulkActions,
  sort,
  onSortChange,
  onSortsChange,
  defaultSort = null,
  multiSort = false,
  groupBy,
  groupCount,
  defaultCollapsedGroups,
  striped = false,
  resizable = false,
  columnSizing = resizable ? 'fixed' : 'content',
  columnWidths,
  onColumnWidthsChange,
  onEndReached,
  loadingMore = false,
  endLabel,
  total,
  reorderable = false,
  onReorder,
  describeRow,
  onRowClick,
  onRowOpen = onRowClick,
  onRowPreview,
  rowActions,
  rowMenuOnCard = false,
  activeRowId = null,
  empty = t('components.table.data-table.nothing_to_show', 'Nothing to show.'),
  fill = false,
  arrive = false,
  stickyHeader = fill,
  scroll = fill ? 'page' : 'self',
  dense = false,
  containerClassName,
  className,
  virtualize = 'auto',
  virtualizeThreshold = 100,
  estimateRowHeight = dense ? 41 : 57,
}: DataTableProps<T>): JSX.Element {
  const base = useId();
  // dnd-kit numbers its ids per process, so the server's and the browser's would differ.
  const dndId = useId();
  const [openRows, setOpenRows] = useState<readonly string[]>(defaultExpanded ?? []);
  const [pickedRows, setPickedRows] = useState<readonly string[]>(defaultSelected ?? []);
  const [ownSorts, setOwnSorts] = useState<readonly DataTableSort[]>(() => toSortList(defaultSort));
  const [collapsed, setCollapsed] = useState<readonly string[]>(defaultCollapsedGroups ?? []);
  const [ownWidths, setOwnWidths] = useState<Readonly<Record<string, number>>>({});
  const widths = columnWidths ?? ownWidths;
  const fixed = columnSizing === 'fixed' || columnSizing === 'fill';
  const fillsWidth = columnSizing === 'fill';
  // Width a column was given to show what it truncates (`stretchOverflowing`),
  // measured once per set of columns: measuring again as rows arrive, as the
  // container gained a scrollbar or as a column was dragged moved every
  // column under the reader's eye.
  const fitKey = columns.map((c) => c.id).join('|');
  const [fit, setFit] = useState<{
    readonly key: string;
    readonly extra: Readonly<Record<string, number>>;
  }>({ key: '', extra: {} });
  const fitted = fit.key === fitKey ? fit.extra : {};
  const widthFor = (column: DataColumn<T>): number =>
    widths[column.id] ?? widthOf(column.width) + (fitted[column.id] ?? 0);
  const setWidth = (id: string, width: number): void => {
    const next = { ...widths, [id]: clampWidth(width) };
    if (columnWidths === undefined) setOwnWidths(next);
    onColumnWidthsChange?.(next);
  };

  // Kept while their source is: a fresh set each scroll frame handed TanStack
  // fresh state, and it rebuilt its row models for a scroll.
  const openList = expanded ?? openRows;
  const pickedList = selected ?? pickedRows;
  const open = useMemo(() => new Set(openList), [openList]);
  const picked = useMemo(() => new Set(pickedList), [pickedList]);
  const activeSorts = sort === undefined ? ownSorts : toSortList(sort);

  const setOpen = (next: readonly string[]): void => {
    if (expanded === undefined) setOpenRows(next);
    onExpandedChange?.(next);
  };
  const setPicked = (next: readonly string[]): void => {
    if (selected === undefined) setPickedRows(next);
    onSelectedChange?.(next);
  };
  const setSorts = (next: readonly DataTableSort[]): void => {
    if (sort === undefined) setOwnSorts(next);
    onSortChange?.(next[0] ?? null);
    onSortsChange?.(next);
  };

  /*
   * The row model comes from TanStack Table.
   *
   * The public API here stays value-shaped: a column declares `sortBy(row)`
   * rather than an accessor and a comparator, because that is the only thing
   * callers ever needed. It is mapped onto an accessor below, so the sorting,
   * selection and expansion are the library's rather than three hand-written
   * implementations that drift apart.
   *
   * `manualSorting` follows the controlled prop. When a caller owns `sort`, the
   * rows arrive in the order they decided, which is what server-side sorting
   * looks like, and re-sorting them here would silently undo it.
   */
  /*
   * `T extends TableRow` rather than an unconstrained `T` whose rows are
   * carried internally as `TableRow` and handed back with an assertion.
   *
   * The constraint is `Record<string, any> | Array<any>`, which every table row
   * already satisfies, a row is an object, so it costs callers nothing and no
   * domain type has to be widened to meet it. What it buys is that the generic
   * threads all the way through TanStack instead of being erased at the
   * boundary and re-asserted at each of the six points a row came back out.
   * Those assertions were each individually true and collectively load-bearing:
   * nothing checked that the `T` going in matched the `T` coming out.
   */
  const tableColumns = useMemo<ColumnDef<typeof FEATURES, T>[]>(
    () =>
      columns
        .map((column): ColumnDef<typeof FEATURES, T> => ({
          id: column.id,
          // A column with no `sortBy` is not sortable, and an accessor returning
          // the row itself would sort by object identity.
          accessorFn: column.sortBy ? (row: T) => column.sortBy?.(row) ?? null : () => null,
          enableSorting: column.sortBy !== undefined,
          enableMultiSort: multiSort,
          enableGrouping: false,
          sortFn: 'alphanumeric',
        }))
        .concat(
          groupBy === undefined
            ? []
            : [
                {
                  id: GROUP_COLUMN,
                  accessorFn: groupBy,
                  enableSorting: false,
                  enableGrouping: true,
                },
              ],
        ),
    [columns, groupBy, multiSort],
  );

  const sorting: SortingState = useMemo(
    () =>
      activeSorts.map((entry) => ({ id: entry.columnId, desc: entry.direction === 'descending' })),
    [activeSorts],
  );

  const rowSelection: RowSelectionState = useMemo(
    () => Object.fromEntries([...picked].map((id) => [id, true])),
    [picked],
  );

  const expandedState: ExpandedState = useMemo(
    () => Object.fromEntries([...open].map((id) => [id, true])),
    [open],
  );

  /*
   * TanStack wants a mutable `T[]` and the prop is a `readonly T[]`, which is
   * the right shape for a prop. Copying is what makes the two compatible
   * without asserting the readonly away, and it is memoised so the table does
   * not see a new identity every render.
   */
  const dataRows = useMemo(() => [...rows], [rows]);

  const table = useTable<typeof FEATURES, T>({
    features: FEATURES,
    data: dataRows,
    columns: tableColumns,
    getRowId: (row) => rowId(row),
    manualSorting: sort !== undefined,
    enableRowSelection: selectable,
    enableMultiSort: multiSort,
    // Group rows keep their columns where they were; the grouped value is the
    // header row's label, not a column that jumps to the front.
    groupedColumnMode: false,
    state: {
      sorting,
      rowSelection,
      grouping: groupBy === undefined ? [] : [GROUP_COLUMN],
      // Every group is expanded as far as TanStack is concerned; collapsing
      // hides a group's rows below, so a collapsed group keeps its count and
      // its sums. A leaf row has no sub-rows, so detail rows are unaffected.
      expanded: groupBy === undefined ? expandedState : true,
    },
    onSortingChange: (updater) => {
      const next = typeof updater === 'function' ? updater(sorting) : updater;
      setSorts(
        next.map((entry) => ({
          columnId: entry.id,
          direction: entry.desc ? 'descending' : 'ascending',
        })),
      );
    },
    onRowSelectionChange: (updater) => {
      const next = typeof updater === 'function' ? updater(rowSelection) : updater;
      setPicked(Object.keys(next).filter((id) => next[id]));
    },
  });

  /*
   * What the body draws, in order: a header per group and the rows under it,
   * or just the rows. A collapsed group keeps its header and drops its rows.
   */
  const shut = new Set(collapsed);
  const items: ({ kind: 'group'; row: Row<typeof FEATURES, T> } | { kind: 'row'; row: T })[] = [];
  for (const row of table.getRowModel().rows) {
    if (row.getIsGrouped()) items.push({ kind: 'group', row });
    else if (!(row.parentId && shut.has(String(table.getRow(row.parentId).groupingValue))))
      items.push({ kind: 'row', row: row.original });
  }
  const ordered = table
    .getRowModel()
    .rows.filter((row) => !row.getIsGrouped())
    .map((row) => row.original);
  const ids = ordered.map((row) => rowId(row));
  // A row's place among the rows, which is what a stripe counts: a group
  // header between two rows is not a row.
  const place = new Map(ids.map((id, index) => [id, index]));
  const allPicked = ids.length > 0 && ids.every((id) => picked.has(id));
  const somePicked = ids.some((id) => picked.has(id));
  const pickedRowObjects = ordered.filter((row) => picked.has(rowId(row)));

  // A dragged row means nothing in a sorted or grouped table: the next sort
  // discards it, and a group has its own order.
  const canReorder = reorderable && activeSorts.length === 0 && groupBy === undefined;

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const announcements: Announcements = {
    onDragStart: ({ active }) =>
      t('components.table.data-table.picked_up_row', 'Picked up row {{row}}.', {
        row: formatNumber(ids.indexOf(String(active.id)) + 1),
      }),
    onDragOver: ({ over }) =>
      over
        ? t('components.table.data-table.now_over_position', 'Now over position {{position}}.', {
            position: formatNumber(ids.indexOf(String(over.id)) + 1),
          })
        : undefined,
    onDragEnd: ({ over }) =>
      over
        ? t(
            'components.table.data-table.dropped_at_position',
            'Dropped at position {{position}}.',
            {
              position: formatNumber(ids.indexOf(String(over.id)) + 1),
            },
          )
        : t('components.table.data-table.dropped', 'Dropped.'),
    onDragCancel: () =>
      t(
        'components.table.data-table.move_cancelled_order_unchanged',
        'Move cancelled. The order is unchanged.',
      ),
  };

  /*
   * Virtualization.
   *
   * Never while `canReorder`: dnd-kit resolves a drop against mounted nodes, so
   * a row scrolled out of the DOM stops being a drop target and a drag to the
   * far end of the list quietly does nothing. Expanded detail rows are the
   * other exclusion, since their height is arbitrary and measuring one costs
   * more than rendering the rows it would have saved.
   */
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // A table that keeps loading will pass the threshold mid-scroll, and turning
  // virtualization on then remounts the rows on screen: it starts on instead.
  const wantsVirtual =
    virtualize === 'auto'
      ? items.length >= virtualizeThreshold || onEndReached !== undefined
      : virtualize;
  const virtualized = wantsVirtual && !canReorder && renderDetail === undefined;

  // Memoised for the reason spelled out in `virtual-list.tsx`: a fresh arrow
  // each render reads as a changed configuration, and the recomputation that
  // follows is paid on every scroll frame.
  const getScrollElement = useCallback(() => scrollRef.current, []);
  const estimateSize = useCallback(() => estimateRowHeight, [estimateRowHeight]);

  const page = scroll === 'page';
  // Where the first row sits on the page, for the window's virtualizer: under
  // whatever the page draws above the table, and under its header.
  const [margin, setMargin] = useState(0);
  useLayoutEffect(() => {
    if (!page) return;
    const measure = (): void => {
      const body = scrollRef.current?.querySelector('tbody');
      const top = (body?.getBoundingClientRect().top ?? 0) + window.scrollY;
      setMargin((m) => (Math.abs(m - top) < 1 ? m : top));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(document.body);
    return () => {
      observer.disconnect();
    };
  }, [page]);
  /*
   * Wider than the page: the window scrolls it down and its own box sideways,
   * since a box that scrolls either way is one the header cannot pin out of.
   * A table that fits has no box at all, and its header pins under the page's;
   * a wide one's header rides down its box instead (`table-pin-head`).
   */
  const [wide, setWide] = useState(false);
  const pinsHead = page && wide && stickyHeader;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (!page || el === null || typeof ResizeObserver === 'undefined') return;
    const read = (): void => {
      setWide(el.scrollWidth > el.clientWidth + 1);
      // How far the header can ride: the box's height less its own.
      el.style.setProperty('--reach-table-h', `${String(el.offsetHeight)}px`);
      el.style.setProperty(
        '--reach-head-h',
        `${String(el.querySelector('thead')?.offsetHeight ?? 0)}px`,
      );
    };
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    const table = el.querySelector('table');
    if (table !== null) observer.observe(table);
    return () => {
      observer.disconnect();
    };
  }, [page]);
  // A wide header ridden from script where there are no scroll timelines, and
  // one axis a wheel gesture: fetched with the first table (`table-scroll.ts`).
  useEffect(() => {
    const el = scrollRef.current;
    const head = el?.querySelector('thead');
    if (!pinsHead || el == null || head == null) return;
    return afterLoad((m) => m.pinHead(el, head));
  }, [pinsHead]);
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null) return;
    return afterLoad((m) => m.lockAxis(el));
  }, []);
  // Further ahead while the table moves, in the direction it is going
  // (`drawAhead`): read from whichever virtualizer scrolls it.
  const moving = useRef<{ scrollDirection: 'forward' | 'backward' | null } | null>(null);
  const rangeExtractor = useMemo(
    () =>
      drawAhead(
        () => moving.current?.scrollDirection ?? null,
        Math.ceil(AHEAD_PX / estimateRowHeight),
      ),
    [estimateRowHeight],
  );
  // A jump past the rows drawn is drawn in the scroll event (`useCatchUp`).
  const catchUp = useCatchUp();
  // Both, always (hooks are not conditional); the one not scrolling counts nothing.
  const inPage = useWindowVirtualizer({
    count: virtualized && page ? items.length : 0,
    estimateSize,
    overscan: OVERSCAN,
    rangeExtractor,
    onChange: catchUp.onChange,
    scrollMargin: margin,
    // Rendered with the frame, not inside each scroll event (`virtual-list.tsx`).
    useFlushSync: false,
    // On the server and before the first measure: a window's worth of rows, not none.
    initialRect: UNMEASURED,
  });
  const inBox = useVirtualizer({
    count: virtualized && !page ? items.length : 0,
    getScrollElement,
    estimateSize,
    // Rows above and below the view: a screen's worth and more, so a fling
    // mostly lands on rows already drawn. Where it outruns them, the spacers
    // are plain rows (`SpacerRow`): every row there is loaded, so none of
    // them is drawn as if it were still coming.
    overscan: OVERSCAN,
    rangeExtractor,
    onChange: catchUp.onChange,
    // Before its box has a size of its own (on the server, while hydrating,
    // in a box not laid out yet) the table draws the rows a window would
    // show, not a skeleton: the first HTML carries the first rows, and the
    // browser's first render is the same as the server's.
    initialRect: UNMEASURED,
    observeElementRect: observeSizedRect,
  });
  const virtualizer = page ? inPage : inBox;
  useLayoutEffect(() => {
    moving.current = virtualizer;
  }, [virtualizer]);
  // The window's virtualizer counts from the top of the page; the spacers count from the body's.
  const offset = page ? margin : 0;

  // The pinned header's height: with every row counted at its height, the
  // box's whole extent, which `Table` holds the box to (`contentHeight`).
  const [headHeight, setHeadHeight] = useState(0);
  useLayoutEffect(() => {
    if (virtualized) setHeadHeight(scrollRef.current?.querySelector('thead')?.offsetHeight ?? 0);
  }, [virtualized, fitKey, dense]);

  const virtualRows = virtualized ? virtualizer.getVirtualItems() : [];
  useLayoutEffect(() => {
    catchUp.drawn.current = [virtualRows[0]?.index ?? 0, virtualRows.at(-1)?.index ?? -1];
  });
  const paddingTop = virtualRows.length > 0 ? (virtualRows[0]?.start ?? offset) - offset : 0;
  // Until the virtualizer has measured its box it names no rows at all: the
  // body is then one spacer as tall as every row, not an empty table, which
  // flashed blank and read as "at the end" to `onEndReached`, loading pages
  // nobody had scrolled to.
  const paddingBottom =
    virtualRows.length > 0
      ? virtualizer.getTotalSize() - ((virtualRows[virtualRows.length - 1]?.end ?? offset) - offset)
      : virtualizer.getTotalSize();

  /** The items to render, paired with the 0-based index a reader should hear. */
  const visible: { item: (typeof items)[number]; index: number }[] = virtualized
    ? /*
       * `flatMap` with a presence check, not an index lookup asserted to be
       * populated. The virtualizer reports indices from the measurement it last
       * took, so for one render after the row count shrinks, a filter clearing,
       * a page shrinking, it can name an index that no longer exists. The old
       * assertion turned that into an `undefined` row handed to a cell renderer;
       * this drops it instead.
       */
      virtualRows.flatMap((virtual) => {
        const item = items[virtual.index];
        return item === undefined ? [] : [{ item, index: virtual.index }];
      })
    : items.map((item, index) => ({ item, index }));

  const leadingColumns = (renderDetail ? 1 : 0) + (selectable ? 1 : 0) + (canReorder ? 1 : 0);
  /*
   * A pinned column takes the row's own controls with it: the box and the
   * disclosure stay at the start, 48px each, and the pinned column after them
   * (`--reach-pin-start`), so a row scrolled sideways still says whose it is
   * and can still be picked. The grip scrolls away under them.
   */
  const pinned = columns.some((column) => column.sticky === true);
  const pinStart = pinned ? ((selectable ? 1 : 0) + (renderDetail ? 1 : 0)) * LEAD_PX : 0;
  const totalColumns = columns.length + leadingColumns + (rowActions ? 1 : 0);

  /*
   * The keyboard. A roving row focus: one row is in the tab order (the last
   * one focused, else the first), and the keys move it. Only a table whose
   * rows do something takes it; a table to read keeps its plain semantics.
   */
  const keys = useShortcutKeys();
  const moves =
    onRowOpen !== undefined || selectable || rowActions !== undefined || onRowPreview !== undefined;
  const [focusId, setFocusId] = useState<string | null>(null);
  const tabbableId = focusId !== null && place.has(focusId) ? focusId : (ids[0] ?? null);
  // Where a ⇧J run started, and what was selected before it: moving back
  // over the run deselects what it selected, and nothing else.
  const anchor = useRef<{ id: string; base: readonly string[] } | null>(null);
  const focusRow = (id: string): void => {
    setFocusId(id);
    if (virtualized) {
      const at = items.findIndex((item) => item.kind === 'row' && rowId(item.row) === id);
      if (at >= 0) virtualizer.scrollToIndex(at);
    }
    requestAnimationFrame(() => {
      const row = [
        ...(scrollRef.current?.querySelectorAll<HTMLTableRowElement>('tr[data-row-id]') ?? []),
      ].find((el) => el.dataset['rowId'] === id);
      row?.focus();
    });
  };
  const rowElement = (id: string): HTMLTableRowElement | undefined =>
    [...(scrollRef.current?.querySelectorAll<HTMLTableRowElement>('tr[data-row-id]') ?? [])].find(
      (el) => el.dataset['rowId'] === id,
    );
  useImperativeHandle(ref, () => ({
    revealRow: (id, { focus = false } = {}) => {
      const box = scrollRef.current;
      if (box === null) return;
      const behavior: ScrollBehavior = window.matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'auto'
        : 'smooth';
      const el = rowElement(id);
      if (el === undefined) {
        // Not mounted: the virtualizer knows where it is.
        const at = items.findIndex((item) => item.kind === 'row' && rowId(item.row) === id);
        if (virtualized && at >= 0) virtualizer.scrollToIndex(at, { align: 'center', behavior });
      } else {
        // In full view already: below the pinned header, inside the box and the window.
        const r = el.getBoundingClientRect();
        const edge = box.getBoundingClientRect();
        const head = box.querySelector('thead')?.getBoundingClientRect().height ?? 0;
        const seen =
          r.top >= Math.max(edge.top + head, 0) &&
          r.bottom <= Math.min(edge.bottom, window.innerHeight);
        if (!seen) el.scrollIntoView({ block: 'center', behavior });
      }
      if (!focus) return;
      setFocusId(id);
      // A virtualized row mounts once the scroll nears it; focus it then, where it is.
      let frames = 0;
      const land = (): void => {
        const row = rowElement(id);
        if (row !== undefined) row.focus({ preventScroll: true });
        else if (frames++ < 120) requestAnimationFrame(land);
      };
      land();
    },
  }));
  const onRowKey = (row: T, id: string, event: KeyboardEvent<HTMLTableRowElement>): void => {
    // The row's own keys, not those of a control inside it, nor the second
    // key of a sequence the app is waiting on (G then M).
    if (event.target !== event.currentTarget || sequenceArmed()) return;
    const index = ids.indexOf(id);
    const plain = !event.metaKey && !event.ctrlKey && !event.altKey;
    const arrow = (key: string): boolean => plain && event.key === key;
    const is = (shortcut: string): boolean => pressed(event, shortcut, keys);
    const go = (to: number): void => {
      const next = ids[Math.max(0, Math.min(ids.length - 1, to))];
      if (next !== undefined) focusRow(next);
    };
    const extend = (step: 1 | -1): void => {
      const start = anchor.current ?? { id, base: [...picked] };
      anchor.current = start;
      const to = Math.max(0, Math.min(ids.length - 1, index + step));
      const from = ids.indexOf(start.id);
      const run = ids.slice(Math.min(from, to), Math.max(from, to) + 1);
      setPicked([...new Set([...start.base, ...run])]);
      go(to);
    };
    let handled = true;
    if ((arrow('ArrowDown') && !event.shiftKey) || is('list.next')) {
      anchor.current = null;
      go(index + 1);
    } else if ((arrow('ArrowUp') && !event.shiftKey) || is('list.previous')) {
      anchor.current = null;
      go(index - 1);
    } else if (arrow('Home')) go(0);
    else if (arrow('End')) go(ids.length - 1);
    else if (selectable && ((arrow('ArrowDown') && event.shiftKey) || is('list.extend-next'))) {
      extend(1);
    } else if (selectable && ((arrow('ArrowUp') && event.shiftKey) || is('list.extend-previous'))) {
      extend(-1);
    } else if (selectable && is('list.select')) {
      anchor.current = null;
      setPicked(picked.has(id) ? [...picked].filter((entry) => entry !== id) : [...picked, id]);
    } else if (
      onRowOpen !== undefined &&
      ((arrow('Enter') && !event.shiftKey) || is('list.open'))
    ) {
      onRowOpen(row);
    } else if (onRowPreview !== undefined && is('list.preview')) {
      onRowPreview(row);
    } else if (arrow('Escape')) {
      // First the selection; with none, out of the list.
      if (picked.size > 0) setPicked([]);
      else {
        event.currentTarget.blur();
        handled = false;
      }
    } else {
      const action =
        rowActions === undefined ? undefined : actionPressed(event, rowActions(row), keys);
      if (action === undefined) handled = false;
      else action.onSelect();
    }
    if (handled) {
      event.preventDefault();
      event.stopPropagation();
    }
  };
  /*
   * What a row does, as one object that never changes. Every scroll frame
   * that brings a row into view renders the table again; a row handed a fresh
   * closure that frame would render again too, and so would every row drawn.
   * Through this, a row renders for its own data and state and nothing else.
   */
  const latest = useRef({ onRowKey, picked, setPicked, open, setOpen, singleExpand });
  latest.current = { onRowKey, picked, setPicked, open, setOpen, singleExpand };
  // Escape puts a selection down, as the bar says: from anywhere on the page,
  // unless something else is Escape's to close (a menu, a dialog, a list) or
  // a field is being typed in, where it is the field's.
  const anyPicked = picked.size > 0;
  useEffect(() => {
    if (!anyPicked) return;
    const onKey = (event: globalThis.KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const at = event.target instanceof Element ? event.target : null;
      if (
        at?.closest(
          '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], input, textarea, select, [contenteditable="true"]',
        ) != null
      )
        return;
      latest.current.setPicked([]);
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [anyPicked]);
  const rowEvents = useMemo<RowEvents<T>>(
    () => ({
      key: (row, id, event) => {
        latest.current.onRowKey(row, id, event);
      },
      focus: (id) => {
        setFocusId(id);
      },
      pick: (id, next) => {
        const now = latest.current.picked;
        latest.current.setPicked(next ? [...now, id] : [...now].filter((entry) => entry !== id));
      },
      toggle: (id) => {
        const { open: now, setOpen: set, singleExpand: single } = latest.current;
        if (now.has(id)) set([...now].filter((entry) => entry !== id));
        else set(single ? [id] : [...now, id]);
      },
    }),
    [],
  );

  const menuOnCard = rowActions !== undefined && rowMenuOnCard;
  const hasTrailing = menuOnCard || columns.some((column) => column.cardTrailing);

  // Near the end of what is loaded: on scroll, and whenever the rows change,
  // since a first page shorter than the container never scrolls at all.
  const arrival = useArrival();
  const endReached = useRef(onEndReached);
  endReached.current = onEndReached;
  // "50 more loaded", as each page lands: the rows below the reader are not announced otherwise.
  const [said, setSaid] = useState('');
  const loadedBefore = useRef(rows.length);
  // Infinite once is infinite for the announcement: the last page comes with no next.
  const infinite = useRef(false);
  if (onEndReached !== undefined) infinite.current = true;
  useEffect(() => {
    const added = rows.length - loadedBefore.current;
    loadedBefore.current = rows.length;
    if (infinite.current && added > 0)
      setSaid(
        t('components.table.data-table.more_loaded', '{{added}} more loaded', {
          added: String(added),
        }),
      );
  }, [rows.length]);
  const wantsEnd = onEndReached !== undefined && !loadingMore;
  // More to come: asked for, or still to ask for.
  const coming = loadingMore || onEndReached !== undefined ? COMING_ROWS : 0;
  const atEnd =
    endLabel !== undefined && rows.length > 0 && onEndReached === undefined && !loadingMore;
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null || !wantsEnd || !page) return;
    // The window scrolls: the end is the table's bottom nearing the window's.
    const check = (): void => {
      if ('checkVisibility' in el && !el.checkVisibility()) return;
      const box = el.getBoundingClientRect();
      // Not once the reader is past it: a list with more below it would grow under them.
      if (box.bottom >= 0 && box.bottom - window.innerHeight < ahead(box.height))
        endReached.current?.();
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    return () => {
      window.removeEventListener('scroll', check);
    };
  }, [wantsEnd, ordered.length, page]);
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null || !wantsEnd || page) return;
    const check = (): void => {
      // A table not drawn (a desk's, hidden under a finger) is at no end at all.
      // (`in`: jsdom has no `checkVisibility`, and draws nothing anyway.)
      if ('checkVisibility' in el && !el.checkVisibility()) return;
      if (el.scrollHeight - el.scrollTop - el.clientHeight < ahead(el.scrollHeight))
        endReached.current?.();
    };
    check();
    el.addEventListener('scroll', check, { passive: true });
    return () => {
      el.removeEventListener('scroll', check);
    };
  }, [wantsEnd, ordered.length, page]);

  /*
   * A table of few columns leaves room at its end. That room goes to the
   * columns whose content is cut off, header or cell, up to what each needs;
   * a table with nothing cut off keeps its declared widths. A column somebody
   * resized keeps their width. Only what is rendered is measured, which on a
   * virtualized table is the rows in view, and only once, before the first
   * paint with rows: from then on the widths are locked.
   */
  const hasRows = ordered.length > 0;
  useLayoutEffect(() => {
    const el = scrollRef.current;
    const table = el?.querySelector('table');
    if (!fixed || !hasRows || fit.key === fitKey || el == null || table == null) return;
    // The room the page gives the table, not its own box: the box is only as
    // wide as its columns (`w-fit`), so it has no spare of its own.
    const spare = (el.parentElement ?? el).clientWidth - table.offsetWidth;
    const done = (extra: Readonly<Record<string, number>>): void => {
      setFit({ key: fitKey, extra });
    };
    if (spare <= 0) {
      done({});
      return;
    }
    const heads = [...table.querySelectorAll<HTMLTableCellElement>('thead th[data-column-id]')];
    const span = heads[0]?.parentElement?.children.length ?? 0;
    const overflow: Record<string, number> = {};
    for (const th of heads) {
      const id = th.dataset['columnId'];
      if (id === undefined || widths[id] !== undefined) continue;
      const cells = [
        th,
        ...[...table.tBodies].flatMap((b) =>
          [...b.rows].flatMap((row) =>
            row.cells.length === span && row.cells[th.cellIndex] !== undefined
              ? [row.cells[th.cellIndex] as HTMLTableCellElement]
              : [],
          ),
        ),
      ];
      let need = 0;
      for (const cell of cells) {
        for (const node of [cell, ...cell.querySelectorAll<HTMLElement>('*')]) {
          if (node.clientWidth > 0) need = Math.max(need, node.scrollWidth - node.clientWidth);
        }
      }
      if (need > 0) overflow[id] = need;
    }
    done(stretchOverflowing(spare, overflow));
  }, [fitKey, fixed, hasRows, fit.key, widths]);

  const body = (
    <Table
      stickyHeader={stickyHeader}
      dense={dense}
      aria-label={label}
      containerRef={scrollRef}
      {...(moves ? { role: 'grid' } : {})}
      {...(moves && selectable ? { 'aria-multiselectable': true } : {})}
      // Only when virtualized. On a fully rendered table the DOM already tells
      // the truth, and a redundant count is one more thing to get wrong.
      {...(virtualized ? { 'aria-rowcount': items.length + 1 } : {})}
      className={cn(CARD.table, fixed && 'table-fixed touch:w-full! touch:table-auto', className)}
      // Fixed widths add up to the table's: `w-max` would size it on its
      // content, and the browser would then share that out as cells came and
      // went. The leading controls are `LEAD_PX` each, the actions 48px.
      style={((): CSSProperties | undefined => {
        const pin = pinned
          ? ({ '--reach-pin-start': `${String(pinStart)}px` } as CSSProperties)
          : {};
        if (!fixed) return pinned ? pin : undefined;
        const sum =
          columns.reduce((total, column) => total + widthFor(column), 0) +
          leadingColumns * LEAD_PX +
          (rowActions ? 48 : 0);
        // Filling, the widths are shares of the box and their sum its least.
        return fillsWidth ? { ...pin, width: '100%', minWidth: sum } : { ...pin, width: sum };
      })()}
      // While more is on its way, the wheel stays with the table at the end
      // of what has loaded: WebKit handed it to the page, which slid away
      // under the reader until the next page arrived.
      containerClassName={cn(
        // As wide as its columns, never a card with a void after the last
        // one; a table that fills its box (`fill`) or overflows still spans it.
        fixed && !fillsWidth && 'w-fit max-w-full touch:w-full',
        onEndReached !== undefined && !page && 'overscroll-y-none',
        // Not a scroll container at all: the header pins to the window, which
        // a box that scrolls, even one that never needs to, would stop.
        page && !wide && 'overflow-visible [--reach-table-top:var(--reach-sticky-top,0px)]',
        pinsHead && 'table-pin-box',
        containerClassName,
      )}
      // The window's extent too, when it scrolls the table: WebKit clamps it the same way.
      pageScroll={page}
      {...(virtualized
        ? {
            contentHeight:
              headHeight +
              virtualizer.getTotalSize() +
              (coming > 0 ? coming * estimateRowHeight : atEnd ? estimateRowHeight : 0),
          }
        : {})}
    >
      {caption === undefined ? null : (
        <caption className="mt-3 text-xs text-fg-muted">{caption}</caption>
      )}
      <TableHeader className={cn(CARD.head, pinsHead && 'table-pin-head')}>
        <TableRow className={CARD.headRow}>
          {canReorder ? (
            <TableHead className="w-12 touch:hidden">
              <span className="sr-only">{t('components.table.data-table.reorder', 'Reorder')}</span>
            </TableHead>
          ) : null}

          {selectable ? (
            <TableHead
              className={cn(
                'w-12 touch:me-auto touch:flex touch:h-auto! touch:items-center touch:gap-3 touch:p-0!',
                pinned && 'sticky start-0 z-30! bg-surface',
              )}
            >
              <Checkbox
                checked={allPicked ? true : somePicked ? 'indeterminate' : false}
                // Named for what it does now, not for what it is. "Select all"
                // on a table where everything is already selected is a lie.
                aria-label={
                  allPicked
                    ? t('components.table.data-table.clear_selection', 'Clear selection')
                    : t(
                        'components.table.data-table.select_all_rows',
                        'Select all {{length}} rows',
                        { length: String(ids.length) },
                      )
                }
                onCheckedChange={() => {
                  setPicked(allPicked ? [] : ids);
                }}
              />
              {/* The cards have no header row to sit the box above, so it says
                  what it is. Hidden from assistive tech: the box is named. */}
              <span aria-hidden className="hidden text-sm font-semibold text-fg-muted touch:inline">
                {t('components.table.data-table.select_all', 'Select all')}
              </span>
            </TableHead>
          ) : null}

          {renderDetail ? (
            <TableHead
              className={cn(
                'w-12 touch:hidden',
                pinned && cn('sticky z-30! bg-surface', selectable ? 'start-12' : 'start-0'),
              )}
            >
              <span className="sr-only">{t('components.table.data-table.expand', 'Expand')}</span>
            </TableHead>
          ) : null}

          {columns.map((column) => {
            const position = activeSorts.findIndex((entry) => entry.columnId === column.id);
            const current = activeSorts[position];
            const isSorted = current !== undefined;
            const width = fixed
              ? t('components.table.data-table.px', '{{widthFor}}px', {
                  widthFor: String(widthFor(column)),
                })
              : column.width;
            return (
              <TableHead
                key={column.id}
                data-column-id={column.id}
                numeric={column.numeric ?? false}
                sticky={column.sticky ?? false}
                sortable={column.sortBy !== undefined}
                sortDirection={current?.direction ?? null}
                {...(activeSorts.length > 1 && isSorted ? { sortPriority: position + 1 } : {})}
                onSort={(direction, event) => {
                  // TanStack's own toggle, so a shift-click adds to the sort
                  // or flips a column already in it, and a plain click replaces it.
                  table
                    .getColumn(column.id)
                    ?.toggleSorting(direction === 'descending', multiSort && event.shiftKey);
                }}
                className={cn(
                  // Sortable headers become chips; the rest have nothing to do
                  // on a card and stay only for the cell association.
                  column.sortBy === undefined
                    ? 'touch:sr-only'
                    : cn(
                        'touch:h-auto! touch:w-auto! touch:p-0! touch:[&>button]:mx-0 touch:[&>button]:rounded-full touch:[&>button]:px-3.5',
                        isSorted
                          ? 'touch:[&>button]:bg-accent-subtle touch:[&>button]:text-accent-fg'
                          : 'touch:[&>button]:bg-surface-sunken',
                      ),
                  column.className,
                )}
                {...(width === undefined ? {} : { style: { width } })}
                {...(resizable
                  ? {
                      resizer: (
                        <ResizeHandle
                          name={columnName(column)}
                          width={widthFor(column)}
                          onWidth={(w) => {
                            setWidth(column.id, w);
                          }}
                        />
                      ),
                    }
                  : {})}
              >
                {column.header}
              </TableHead>
            );
          })}

          {rowActions ? (
            <TableHead className="w-12 touch:hidden">
              <span className="sr-only">{t('components.table.data-table.actions', 'Actions')}</span>
            </TableHead>
          ) : null}
        </TableRow>
        {activeSorts.length > 0 ? (
          // The phone's readout of the sort: the header row is gone, so this
          // strip is what says the cards are in an order and which.
          <tr className="hidden touch:flex">
            <td
              colSpan={totalColumns}
              className="touch:flex touch:w-full touch:items-center touch:gap-1.5 touch:px-4 touch:py-3 touch:text-sm touch:font-semibold touch:text-fg-muted"
            >
              <ArrowUpDown aria-hidden className="size-4" />
              {t('components.table.data-table.sorted_by', 'Sorted by')}{' '}
              {describeSorts(activeSorts, columns)}
            </td>
          </tr>
        ) : null}
      </TableHeader>

      <TableBody className={CARD.section}>
        {ordered.length === 0 ? (
          <TableRow className="touch:block">
            <TableCell
              colSpan={totalColumns}
              className={cn('py-8 text-center text-fg-muted', CARD.cell, 'touch:px-4! touch:py-8!')}
            >
              {empty}
            </TableCell>
          </TableRow>
        ) : null}

        {paddingTop > 0 ? (
          // A spacer row rather than a transform: a `<tbody>` may only contain
          // rows, and transforming them breaks the column widths the header is
          // measured against.
          <SpacerRow height={paddingTop} rowHeight={estimateRowHeight} span={totalColumns} />
        ) : null}

        {visible.map(({ item, index: rowIndex }) => {
          if (item.kind === 'group') {
            const group = item.row;
            const value = String(group.groupingValue);
            const isShut = shut.has(value);
            const leaves = group.getLeafRows().map((leaf) => leaf.original);
            const held = groupCount?.(value) ?? leaves.length;
            return (
              <TableRow
                key={group.id}
                {...(virtualized ? { 'aria-rowindex': rowIndex + 2 } : {})}
                className="bg-surface-sunken touch:flex touch:items-center touch:px-4 touch:py-1"
              >
                <TableHead
                  scope="rowgroup"
                  colSpan={leadingColumns + 1}
                  className={cn('h-9.5 py-0 text-sm font-semibold text-fg', CARD.cell)}
                >
                  <button
                    type="button"
                    aria-expanded={!isShut}
                    onClick={() => {
                      setCollapsed(
                        isShut
                          ? collapsed.filter((entry) => entry !== value)
                          : [...collapsed, value],
                      );
                    }}
                    className={cn(
                      'relative -mx-1 inline-flex items-center gap-2 rounded-xs px-1 tap-target touch:min-h-tap',
                      'focus-visible:outline-2 focus-visible:-outline-offset-1 focus-visible:outline-border-focus',
                    )}
                  >
                    <ChevronRight
                      aria-hidden
                      className={cn(
                        'size-4 text-fg-muted transition-transform duration-(--animate-duration-fast)',
                        !isShut && 'rotate-90',
                      )}
                    />
                    {/* Named by its words, the value then the count, two words apart
                        (WCAG 2.5.3, Label in Name). */}
                    {value} <span className="font-medium text-fg-muted tabular-nums">{held}</span>{' '}
                    <span className="sr-only">
                      {t(
                        'components.table.data-table.rows_word',
                        { one: 'row', other: 'rows' },
                        { count: held },
                      )}
                    </span>
                  </button>
                </TableHead>
                {columns.slice(1).map((column) => (
                  <TableCell
                    key={column.id}
                    numeric={column.numeric ?? false}
                    className="h-9.5 py-0 text-sm font-medium text-fg-muted touch:hidden"
                  >
                    {column.aggregate?.(leaves) ?? null}
                  </TableCell>
                ))}
                {/* Under the row menu's column, so the heading's band reaches the table's edge. */}
                {rowActions ? <TableCell className="h-9.5 py-0 touch:hidden" /> : null}
              </TableRow>
            );
          }
          const row = item.row;
          const id = rowId(row);
          return (
            <BodyRow<T>
              key={id}
              row={row}
              id={id}
              index={virtualized ? rowIndex : undefined}
              rowHeight={estimateRowHeight}
              measure={virtualized ? virtualizer.measureElement : undefined}
              columns={columns}
              events={rowEvents}
              base={base}
              selectable={selectable}
              reorderable={canReorder}
              fixed={fixed}
              moves={moves}
              striped={striped}
              hasTrailing={hasTrailing}
              menuOnCard={menuOnCard}
              leadingColumns={leadingColumns}
              pinned={pinned}
              stripe={striped && (place.get(id) ?? 0) % 2 === 1 && !picked.has(id)}
              selected={picked.has(id)}
              active={activeRowId === id}
              open={open.has(id)}
              tabbable={id === tabbableId}
              renderDetail={renderDetail}
              describeRow={describeRow}
              rowActions={rowActions}
              onRowClick={onRowClick}
              arrival={arrive ? arrival(rowIndex) : NO_ARRIVAL}
            />
          );
        })}

        {paddingBottom > 0 ? (
          <SpacerRow height={paddingBottom} rowHeight={estimateRowHeight} span={totalColumns} />
        ) : null}

        {Array.from({ length: coming }, (_, row) => (
          // Rows in the table's own shape, a bar in each cell, as tall as a
          // row, fading down: when the page arrives it takes their place and
          // nothing under the reader's eye moves. A card's shape under a
          // finger. Only the first says, and only while the page is coming.
          <TableRow
            key={`coming-${String(row)}`}
            data-coming=""
            {...(loadingMore && row === 0 ? { 'aria-busy': true } : { 'aria-hidden': true })}
            className="touch:block"
            style={{ height: estimateRowHeight, opacity: 1 - row * 0.3 }}
          >
            {Array.from({ length: totalColumns }, (_, i) => (
              <TableCell key={i} className={i === 0 ? 'touch:block touch:h-13' : 'touch:hidden'}>
                {i === 0 && row === 0 && loadingMore ? (
                  <span className="sr-only">
                    {t('components.table.data-table.loading_more', 'Loading more')}
                  </span>
                ) : null}
                <Skeleton
                  className={cn('h-3.5', i === 0 ? 'w-40 max-w-full touch:w-full' : 'w-3/4')}
                />
              </TableCell>
            ))}
          </TableRow>
        ))}

        {atEnd ? (
          // The end, said: a rule either side of a quiet line, as tall as a row.
          <TableRow
            className="touch:block hover:bg-transparent"
            style={{ height: estimateRowHeight }}
          >
            <TableCell colSpan={totalColumns} className="touch:block">
              <span className="flex items-center gap-3 text-xs font-medium text-fg-subtle">
                <span aria-hidden className="h-px flex-1 bg-[var(--reach-line)]" />
                {endLabel}
                <span aria-hidden className="h-px flex-1 bg-[var(--reach-line)]" />
              </span>
            </TableCell>
          </TableRow>
        ) : null}
      </TableBody>
    </Table>
  );

  return (
    <div className="min-w-0 space-y-3">
      {reorderable && activeSorts.length > 0 ? (
        <p role="status" className="text-xs text-fg-muted">
          {t(
            'components.table.data-table.rows_are_sorted_by_a_column',
            'Rows are sorted by a column, so they cannot be reordered by hand. Clear the sort to drag them.',
          )}
        </p>
      ) : null}

      {canReorder ? (
        <DndContext
          id={dndId}
          sensors={sensors}
          collisionDetection={closestCenter}
          accessibility={{ announcements }}
          modifiers={[restrictToVerticalAxis, restrictToParentElement]}
          onDragEnd={({ active, over }: DragEndEvent) => {
            if (!over || active.id === over.id) return;
            const from = ids.indexOf(String(active.id));
            const to = ids.indexOf(String(over.id));
            onReorder?.({ id: String(active.id), from, to, order: arrayMove([...ids], from, to) });
          }}
        >
          <SortableContext items={ids} strategy={verticalListSortingStrategy}>
            {body}
          </SortableContext>
        </DndContext>
      ) : (
        body
      )}

      {/* Under every table, short or long; picking rows turns it into the selection's bar. */}
      {rows.length > 0 ? (
        <ScrollPositionRail
          list={scrollRef}
          loaded={rows.length}
          total={total ?? (onEndReached === undefined ? rows.length : null)}
          {...(selectable
            ? {
                selection: {
                  count: picked.size,
                  onClear: () => {
                    setPicked([]);
                  },
                  actions: bulkActions?.(pickedRowObjects),
                },
              }
            : {})}
        />
      ) : null}
      <span aria-live="polite" className="sr-only">
        {said}
      </span>
    </div>
  );
}

/** What a row can ask of its table. One object for the table's life (`rowEvents`). */
interface RowEvents<T> {
  key: (row: T, id: string, event: KeyboardEvent<HTMLTableRowElement>) => void;
  focus: (id: string) => void;
  pick: (id: string, next: boolean) => void;
  toggle: (id: string) => void;
}

interface BodyRowProps<T> {
  row: T;
  id: string;
  /** Its place among the virtualized items; `undefined` when every row is drawn. */
  index: number | undefined;
  rowHeight: number;
  measure: ((node: HTMLTableRowElement | null) => void) | undefined;
  columns: readonly DataColumn<T>[];
  events: RowEvents<T>;
  base: string;
  selectable: boolean;
  reorderable: boolean;
  fixed: boolean;
  moves: boolean;
  striped: boolean;
  hasTrailing: boolean;
  menuOnCard: boolean;
  leadingColumns: number;
  /** The row's controls stay at its start with a pinned column (`--reach-pin-start`). */
  pinned: boolean;
  stripe: boolean;
  selected: boolean;
  active: boolean;
  open: boolean;
  tabbable: boolean;
  renderDetail: ((row: T) => ReactNode) | undefined;
  describeRow: ((row: T) => string) | undefined;
  rowActions: ((row: T) => readonly RowAction[]) | undefined;
  onRowClick: ((row: T) => void) | undefined;
  /** The row's entrance while the table is just drawn (`useArrival`); nothing after. */
  arrival: { readonly className?: string; readonly style?: CSSProperties };
}

/** One object for every row that is not arriving, so a memoised row holds still. */
const NO_ARRIVAL = {};

/**
 * A body row and its detail, drawn from the row and the columns.
 *
 * Memoised on its props, which are all values or things that hold still, so a
 * scroll frame renders the rows it brings into view and none of the rows
 * already drawn: before, every frame that crossed a row rendered all of them
 * again (avatars, badges, menus), and a fling outran the overscan.
 */
const BodyRow = memo(function BodyRow<T>({
  row,
  id,
  index,
  rowHeight,
  measure,
  columns,
  events,
  base,
  selectable,
  reorderable,
  fixed,
  moves,
  striped,
  hasTrailing,
  menuOnCard,
  leadingColumns,
  pinned,
  stripe,
  selected,
  active,
  open,
  tabbable,
  renderDetail,
  describeRow,
  rowActions,
  onRowClick,
  arrival,
}: BodyRowProps<T>): JSX.Element {
  const detail = renderDetail?.(row) ?? null;
  const isOpen = open && detail !== null;
  const name = describeRow?.(row) ?? id;
  const virtualized = index !== undefined;
  const chevron = onRowClick !== undefined && !renderDetail;

  return (
    <>
      <DataRow
        id={id}
        name={name}
        className={cn(
          CARD.row,
          CARD.rowStart[(selectable ? 1 : 0) + (reorderable ? 1 : 0)],
          renderDetail ? 'touch:pe-14' : onRowClick && 'touch:pe-10',
          // By position, not `even:`: a detail row, a group header or
          // a virtualizer's spacer would each shift an nth-child count.
          stripe && STRIPE,
          // The hover a step past the stripe, so it shows on both.
          striped && 'hover:bg-surface-hover',
          hasTrailing && CARD.titleBreak,
          arrival.className,
        )}
        {...(arrival.style === undefined ? {} : { arrivalStyle: arrival.style })}
        leadClassName={cn(CARD.leadCell, CARD.lead[0])}
        {...(stripe ? { 'data-striped': true } : {})}
        {...(virtualized
          ? {
              ...(measure === undefined ? {} : { measure }),
              'data-index': index,
              // At a desk, exactly the estimate, so measuring a row
              // never moves the total height or the rows under the
              // reader. A card is as tall as it is.
              height: rowHeight,
              // 1-based, and past the header row, which is row 1.
              'aria-rowindex': index + 2,
            }
          : {})}
        reorderable={reorderable}
        selected={selected}
        data-row-id={id}
        {...(moves
          ? {
              tabIndex: tabbable ? 0 : -1,
              'data-roving-row': true,
              // A grid's row says whether it is selected either way.
              ...(selectable ? { 'aria-selected': selected } : {}),
              onKeyDown: (event: KeyboardEvent<HTMLTableRowElement>) => {
                events.key(row, id, event);
              },
              onFocus: (event: FocusEvent<HTMLTableRowElement>) => {
                if (event.target === event.currentTarget) events.focus(id);
              },
            }
          : {})}
        {...(active
          ? {
              'aria-current': true as const,
              'data-active': true,
            }
          : {})}
        {...(onRowClick
          ? {
              onClick: () => {
                onRowClick(row);
              },
            }
          : {})}
      >
        {selectable ? (
          <TableCell
            // Lower than the grip: a checkbox is smaller than its tap
            // area, and it lines up with the title's first line.
            className={cn(
              'w-12',
              pinned && 'sticky start-0 z-10 bg-[inherit]',
              CARD.leadCell,
              CARD.lead[reorderable ? 1 : 0],
              'touch:top-4',
            )}
          >
            <Checkbox
              checked={selected}
              aria-label={t('components.table.data-table.select', 'Select {{name}}', { name })}
              onClick={(event) => {
                // The row may do something of its own; picking is not it.
                event.stopPropagation();
              }}
              onCheckedChange={(next) => {
                events.pick(id, next === true);
              }}
            />
          </TableCell>
        ) : null}

        {renderDetail ? (
          // The disclosure goes to the card's far edge, where a phone
          // list puts its chevron.
          <TableCell
            className={cn(
              'w-12',
              pinned &&
                cn(
                  'sticky z-10 bg-[inherit] touch:start-auto',
                  selectable ? 'start-12' : 'start-0',
                ),
              CARD.leadCell,
              'touch:end-2',
            )}
          >
            {detail === null ? (
              // A chevron that opens onto nothing teaches people to
              // stop pressing them.
              <span className="sr-only">
                {t('components.table.data-table.no_further_detail', 'No further detail')}
              </span>
            ) : (
              <button
                type="button"
                aria-expanded={isOpen}
                aria-controls={`${base}-${id}`}
                aria-label={
                  isOpen
                    ? t('components.table.data-table.collapse_name', 'Collapse {{name}}', { name })
                    : t('components.table.data-table.expand_name', 'Expand {{name}}', { name })
                }
                onClick={(event) => {
                  event.stopPropagation();
                  events.toggle(id);
                }}
                className={cn(
                  'flex size-tap items-center justify-center rounded-sm text-fg-subtle',
                  'transition-colors duration-(--animate-duration-fast)',
                  'hover:bg-surface-hover hover:text-fg',
                  'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-border-focus',
                )}
              >
                <ChevronRight
                  aria-hidden
                  className={cn(
                    'size-4 transition-transform duration-(--animate-duration-fast)',
                    isOpen && 'rotate-90',
                  )}
                />
              </button>
            )}
          </TableCell>
        ) : null}

        {columns.map((column, at) => (
          <TableCell
            key={column.id}
            numeric={column.numeric ?? false}
            sticky={column.sticky ?? false}
            {...(at > 0 && column.shortHeader !== undefined && !column.cardTrailing
              ? { 'data-label': column.shortHeader }
              : {})}
            className={cn(
              CARD.cell,
              at === 0 ? CARD.title : column.cardTrailing ? CARD.trailing : CARD.meta,
              at === 0 && hasTrailing && CARD.titleBeside,
              at > 0 && column.shortHeader !== undefined && !column.cardTrailing && CARD.label,
              column.hideOnCard && 'touch:hidden',
              // One line, ellipsized: a value that wrapped made its row
              // taller than the rest, and the table's height jumped
              // as the row was measured.
              fixed &&
                'overflow-hidden text-ellipsis whitespace-nowrap touch:overflow-visible touch:whitespace-normal',
              at === columns.length - 1 && !rowActions && chevron && ROW_END,
              column.className,
            )}
          >
            {column.cell(row)}
          </TableCell>
        ))}

        {rowActions ? (
          <TableCell
            className={cn(
              'w-12',
              chevron && ROW_END,
              menuOnCard ? [CARD.cell, CARD.trailing] : 'touch:hidden',
            )}
          >
            <RowMenu name={name} actions={rowActions(row)} />
          </TableCell>
        ) : null}

        {chevron ? (
          // A card that opens something says so with a chevron. It
          // exists only on the card: a desk row has its hover instead.
          <td
            aria-hidden
            className="hidden text-fg-subtle touch:absolute touch:end-3 touch:top-1/2 touch:block touch:-translate-y-1/2"
          >
            <ChevronRight className="size-4.5" />
          </td>
        ) : null}
      </DataRow>

      {isOpen ? (
        <TableRow
          id={`${base}-${id}`}
          className="bg-surface-sunken/50 touch:block touch:bg-surface touch:px-4 touch:pb-3.5"
        >
          {leadingColumns > 0 ? (
            <TableCell colSpan={leadingColumns} className="touch:hidden" />
          ) : null}
          <TableCell
            colSpan={columns.length}
            className={cn(
              'h-auto py-3',
              CARD.cell,
              'touch:rounded-md touch:bg-surface-sunken touch:p-3.5!',
            )}
          >
            <div className="motion-safe:animate-fade-in">{detail}</div>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}) as <T>(props: BodyRowProps<T> & { key?: string }) => JSX.Element;

/**
 * One row, sortable when it needs to be.
 *
 * The handle lives in its own cell rather than on the row: a row is where the
 * click-to-select and the row link live, and a whole-row activator eats both.
 */
function DataRow({
  id,
  name,
  reorderable,
  selected,
  onClick,
  className,
  leadClassName,
  measure,
  height,
  arrivalStyle,
  children,
  ...rest
}: {
  /** The delay of an arriving row's entrance. */
  arrivalStyle?: CSSProperties;
  id: string;
  name: string;
  reorderable: boolean;
  selected: boolean;
  onClick?: () => void;
  className?: string;
  /** Classes for the grip cell, a leading control like the checkbox. */
  leadClassName?: string;
  /**
   * The virtualizer's measuring ref. Rows are measured rather than trusted to
   * the estimate, because a card under a finger is twice a desk row's height.
   */
  measure?: (node: HTMLTableRowElement | null) => void;
  /** A desk row's height in px; a card under a finger keeps its own. */
  height?: number;
  children: ReactNode;
  /** `aria-rowindex` when the body is virtualized. */
  'aria-rowindex'?: number;
  'data-index'?: number;
  'data-striped'?: boolean;
  'aria-current'?: true;
  'data-active'?: boolean;
  'aria-selected'?: boolean;
  tabIndex?: number;
  'data-row-id'?: string;
  'data-roving-row'?: boolean;
  onKeyDown?: (event: KeyboardEvent<HTMLTableRowElement>) => void;
  onFocus?: (event: FocusEvent<HTMLTableRowElement>) => void;
}): JSX.Element {
  const {
    attributes,
    listeners,
    setNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id, disabled: !reorderable });

  return (
    <TableRow
      ref={reorderable ? setNodeRef : measure}
      selected={selected}
      interactive={onClick !== undefined}
      style={
        reorderable
          ? { transform: CSS.Transform.toString(transform), transition, position: 'relative' }
          : height === undefined
            ? arrivalStyle
            : { height, ...arrivalStyle }
      }
      className={cn(
        className,
        height !== undefined && 'touch:h-auto!',
        // Held: raised, shadowed and tipped a hair, the same pick-up cue as a
        // Kanban card, so a dragged row reads as lifted rather than selected.
        isDragging && 'z-10 rounded-md bg-surface-raised shadow-lg [rotate:-0.5deg]',
        // The open record: an accent edge down the leading side, on the fill.
        'data-active:bg-accent-subtle data-active:shadow-[inset_3px_0_0_var(--reach-color-accent)]',
        // The row the keyboard is on: a wash and a ring, visible without a pointer.
        'focus-visible:bg-surface-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-border-focus',
      )}
      {...(onClick ? { onClick } : {})}
      {...rest}
    >
      {reorderable ? (
        <TableCell className={cn('w-12', leadClassName)}>
          <button
            type="button"
            ref={setActivatorNodeRef}
            aria-label={t('components.table.data-table.reorder_2', 'Reorder {{name}}', { name })}
            className={cn(
              'flex size-tap cursor-grab touch-none items-center justify-center rounded-sm text-fg-subtle',
              'hover:text-fg focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-border-focus',
            )}
            onClick={(event) => {
              event.stopPropagation();
            }}
            {...attributes}
            {...listeners}
          >
            <GripVertical aria-hidden className="size-4" />
          </button>
        </TableCell>
      ) : null}
      {children}
    </TableRow>
  );
}

/**
 * The rows a virtualized body has not drawn, as plain rows.
 *
 * Every row here is loaded, only not mounted, so it is drawn as a row and not
 * as a skeleton: a reader scrolling back over what they have already seen must
 * never be told it is loading. At a desk, a hairline at each row's height, so
 * a fling that outruns the render shows the table's own rhythm; under a finger
 * a card's height is its own, and the surface is left plain. One cell across
 * every column, a background, so it costs nothing to paint while it scrolls.
 * Only the `loadingMore` row, for rows that are not here yet, is a skeleton.
 */
function SpacerRow({
  height,
  rowHeight,
  span,
}: {
  height: number;
  rowHeight: number;
  span: number;
}): JSX.Element {
  return (
    <tr aria-hidden data-spacer style={{ height }} className="touch:block">
      <TableCell
        colSpan={span}
        style={{
          // The hairline under each row, as `divide-y` draws it.
          backgroundImage:
            'linear-gradient(transparent calc(100% - 1px), var(--reach-color-border) calc(100% - 1px))',
          backgroundSize: `100% ${String(rowHeight)}px`,
          backgroundRepeat: 'repeat-y',
        }}
        className="h-auto py-0 [[data-dense]_&]:h-auto [[data-dense]_&]:py-0 touch:block touch:h-full touch:bg-none!"
      />
    </tr>
  );
}

/**
 * The edge of a header that changes its column's width.
 *
 * A `separator` with a value, which is what the APG calls a focusable splitter:
 * Tab reaches it, the arrow keys move it 16px at a time (64px with Shift), and
 * a screen reader hears the width; the pointer drags it. It never sorts the
 * column it sits on. Hidden under a finger, where the table is a list of cards
 * and has no columns to size.
 */
function ResizeHandle({
  name,
  width,
  onWidth,
}: {
  name: string;
  width: number;
  onWidth: (width: number) => void;
}): JSX.Element {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const [resizing, setResizing] = useState(false);
  const stop = (): void => {
    drag.current = null;
    setResizing(false);
  };
  return (
    <span
      role="separator"
      aria-orientation="vertical"
      aria-label={t('components.table.data-table.resize', 'Resize {{name}}', { name })}
      aria-valuenow={width}
      aria-valuemin={COLUMN_MIN}
      aria-valuemax={COLUMN_MAX}
      tabIndex={0}
      onClick={(event) => {
        event.stopPropagation();
      }}
      onPointerDown={(event) => {
        event.preventDefault();
        event.stopPropagation();
        event.currentTarget.setPointerCapture(event.pointerId);
        drag.current = { x: event.clientX, width };
        setResizing(true);
      }}
      onPointerMove={(event) => {
        if (drag.current === null) return;
        onWidth(drag.current.width + event.clientX - drag.current.x);
      }}
      onPointerUp={stop}
      onPointerCancel={stop}
      onKeyDown={(event: KeyboardEvent<HTMLSpanElement>) => {
        const step = event.shiftKey ? 64 : 16;
        if (event.key === 'ArrowRight') onWidth(width + step);
        else if (event.key === 'ArrowLeft') onWidth(width - step);
        else return;
        event.preventDefault();
      }}
      className={cn(
        // Inside its own header, not straddling the edge: a sticky header's
        // next cell paints over anything that overhangs into it.
        'group/resize absolute inset-y-0 end-0 z-10 flex w-2.5 cursor-col-resize touch-none justify-end select-none touch:hidden',
        'focus-visible:outline-2 focus-visible:outline-border-focus',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'my-2 w-0.5 rounded-full transition-[background-color,width] duration-(--animate-duration-fast)',
          resizing
            ? 'w-[3px] bg-accent'
            : // Drawn when the header is pointed at: a rule between every
              // column at rest is noise the reader has to look through.
              'bg-transparent [thead:hover_&]:bg-border-strong group-hover/resize:bg-accent group-focus-visible/resize:bg-accent',
        )}
      />
    </span>
  );
}
