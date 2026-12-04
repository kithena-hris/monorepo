import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type JSX,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
  type Ref,
} from 'react';

import { lockAxis, pinHead } from '../table/table-scroll';

/**
 * Rows by days, endless sideways: who is away and when, a rota, anything that
 * is a bar on somebody's line of the calendar.
 *
 * Built to stay fast at any size. Only the days and the rows on screen are
 * drawn, with a margin kept ready either side, so ten thousand rows and
 * twenty years of days cost what forty rows and six weeks do. A day is never
 * a node of its own: the weekend, the holiday and the day below a minimum are
 * one strip down the column each, a bar is one node, and a press is worked
 * out from where it landed. One tooltip serves every bar.
 *
 * The box scrolls sideways and the window scrolls the rows, as a wide table
 * does (`table-pin-box`): the days ride down under the page's header.
 *
 * It holds no data and fetches none. `onRange` says which days are drawn and
 * kept ready; the caller loads what it lacks and passes more `bars`.
 *
 * A file of its own, outside the package's index, so only the screen that
 * draws one loads it. It imports nothing of Reach's but two functions, and no
 * context, so a copy bundled elsewhere is whole.
 */

const DAY_MS = 86_400_000;
/** A day's width, a row's height, the names' width, in px. */
const COL = 36;
const ROW = 40;
/** Room under the last row, in px: the days end before the box does, clear of its scrollbar. */
const FOOT = 16;
const NAMES = 208;
/** The months' line, the days' line and the counts' line of the header. */
const MONTHS = 22;
const DAYS = 34;
const COUNTS = 24;
/** Twenty years of days: endless to a hand, and a width every browser lays out. */
const SPAN = 7300;
/** What is kept drawn past the edge, and how far the edge moves before more is drawn. */
const AHEAD_DAYS = 14;
const AHEAD_ROWS = 8;
const STEP_DAYS = 7;
const STEP_ROWS = 4;

const dayOf = (iso: string): number => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY_MS);
const isoOf = (day: number): string => new Date(day * DAY_MS).toISOString().slice(0, 10);
const clamp = (n: number, low: number, high: number): number => Math.min(Math.max(n, low), high);

export interface DayBoardRow {
  id: string;
  label: string;
  /** Before the name: an `Avatar`. */
  leading?: ReactNode;
  /** The row being looked at, washed in the accent. */
  highlighted?: boolean;
}

export interface DayBoardBar {
  id: string;
  row: string;
  /** First and last day, `YYYY-MM-DD`, both included. */
  from: string;
  to: string;
  /** On the bar where it is two days or longer. */
  label: string;
  /** What hovering it says, and what a screen reader hears of it: "Vacation · 19–23 Oct". */
  tip: string;
  /** Its colour, as CSS: `var(--color-chart-1)`. The accent without one. */
  color?: string;
  /** Not settled yet: outlined and striped. Say so in `tip`. */
  tentative?: boolean;
}

export interface DayBoardDay {
  /** Stripes down the column: a holiday. Say which in `note`. */
  hatched?: boolean;
  /** The column in the danger wash, and its count in danger. Say why in `note`. */
  clash?: boolean;
  /** What hovering the day's number says: "Fiesta Nacional · 4 of 7 in". */
  note?: string;
  /** Under the day's number: how many are in. */
  count?: number;
}

export interface DayBoardHandle {
  /** Brings a day to the start of the box. */
  go: (date: string) => void;
}

export interface DayBoardProps {
  /** What the board is, for a screen reader: "Platform team, by day". */
  label: string;
  rows: readonly DayBoardRow[];
  bars: readonly DayBoardBar[];
  /** What a day carries beyond its date. Weekends are muted without being asked. */
  day?: (date: string) => DayBoardDay | undefined;
  /** The day the board opens on, at the start of the box. */
  anchor: string;
  today?: string;
  /** For the names of months and weekdays. */
  locale?: string;
  /** The counts' line's name: "In". Drawn when any day drawn has a `count`. */
  countLabel?: string;
  /** The days drawn and kept ready, first and last, as they change. */
  onRange?: (from: string, to: string) => void;
  /** The month at the middle of the box, `YYYY-MM`, as it changes. */
  onMonth?: (month: string) => void;
  /** Whether a row's free days after `today` may be pressed to start something. */
  pickable?: (row: string) => boolean;
  /** A free day after `today` was pressed, or a run of them dragged across. */
  onPick?: (row: string, from: string, to: string) => void;
  /** On the bar being drawn, and read with it: "Request time off". */
  pickLabel?: string;
  ref?: Ref<DayBoardHandle>;
  className?: string;
}

interface View {
  d0: number;
  d1: number;
  r0: number;
  r1: number;
}

export function DayBoard({
  label,
  rows,
  bars,
  day,
  anchor,
  today,
  locale,
  countLabel,
  onRange,
  onMonth,
  pickable,
  onPick,
  pickLabel,
  ref,
  className,
}: DayBoardProps): JSX.Element {
  // Day 0 of the track: ten years before the month the board opened on.
  const [base] = useState(() => dayOf(`${anchor.slice(0, 7)}-01`) - Math.floor(SPAN / 2));
  const box = useRef<HTMLDivElement>(null);
  const head = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<View>(() => {
    const first = dayOf(anchor) - base;
    return {
      d0: clamp(first - AHEAD_DAYS, 0, SPAN),
      d1: clamp(first + 62 + AHEAD_DAYS, 0, SPAN),
      r0: 0,
      r1: Math.min(rows.length, 40),
    };
  });
  const [month, setMonth] = useState(anchor.slice(0, 7));
  const [tip, setTip] = useState<{ text: string; x: number; y: number } | null>(null);
  const [draft, setDraft] = useState<{ row: string; from: number; to: number } | null>(null);
  const [hover, setHover] = useState<{ row: string; day: number } | null>(null);
  // The drag as it stands, read by the release whether or not the last move has been drawn.
  const dragging = useRef<{ row: string; from: number; to: number } | null>(null);
  const todayDay = today === undefined ? null : dayOf(today) - base;
  const counted = countLabel !== undefined;
  const headH = MONTHS + DAYS + (counted ? COUNTS : 0);
  const height = headH + rows.length * ROW + FOOT;

  // What is on screen, and so what is drawn: read on every scroll, kept only when it moved a step.
  const opened = useRef(false);
  const measure = useRef<() => void>(() => undefined);
  measure.current = () => {
    const el = box.current;
    if (el === null) return;
    // Brought to the day it opens on the first time the box can scroll there: before the
    // first paint where it can, and on the first reading after it otherwise.
    if (!opened.current && el.scrollWidth > el.clientWidth) {
      el.scrollLeft = (dayOf(anchor) - base) * COL;
      opened.current = el.scrollLeft > 0;
    }
    const first = Math.floor(el.scrollLeft / COL);
    const across = Math.ceil(Math.max(el.clientWidth - NAMES, COL) / COL);
    const top = el.getBoundingClientRect().top;
    const firstRow = Math.floor((-top - headH) / ROW);
    const down = Math.ceil(window.innerHeight / ROW);
    const next: View = {
      d0: clamp(Math.floor((first - AHEAD_DAYS) / STEP_DAYS) * STEP_DAYS, 0, SPAN),
      d1: clamp(Math.ceil((first + across + AHEAD_DAYS) / STEP_DAYS) * STEP_DAYS, 0, SPAN),
      r0: clamp(Math.floor((firstRow - AHEAD_ROWS) / STEP_ROWS) * STEP_ROWS, 0, rows.length),
      r1: clamp(Math.ceil((firstRow + down + AHEAD_ROWS) / STEP_ROWS) * STEP_ROWS, 0, rows.length),
    };
    setView((was) =>
      was.d0 === next.d0 && was.d1 === next.d1 && was.r0 === next.r0 && was.r1 === next.r1
        ? was
        : next,
    );
    setMonth(isoOf(base + first + Math.floor(across / 2)).slice(0, 7));
  };

  // Opened on its day, before the first paint; then read as the box or the window scrolls.
  useLayoutEffect(() => {
    measure.current();
    // The day it opens on is the caller's first word, not a prop to follow.
  }, []);
  useEffect(() => {
    const el = box.current;
    if (el === null) return;
    let frame = 0;
    const read = (): void => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        measure.current();
      });
    };
    el.addEventListener('scroll', read, { passive: true });
    window.addEventListener('scroll', read, { passive: true });
    window.addEventListener('resize', read);
    // A box that gets its width after it is drawn (a stylesheet landing, a panel opening
    // beside it) is read again: no scroll or window resize says so.
    const resized = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(read);
    resized?.observe(el);
    const unlock = lockAxis(el);
    const unpin = head.current === null ? undefined : pinHead(el, head.current);
    return () => {
      cancelAnimationFrame(frame);
      el.removeEventListener('scroll', read);
      window.removeEventListener('scroll', read);
      window.removeEventListener('resize', read);
      resized?.disconnect();
      unlock();
      unpin?.();
    };
  }, []);
  // Fewer or more rows: the rows on screen are read again.
  useEffect(() => {
    measure.current();
  }, [rows.length]);

  const said = useRef({ onRange, onMonth });
  said.current = { onRange, onMonth };
  useEffect(() => {
    said.current.onRange?.(isoOf(base + view.d0), isoOf(base + view.d1 - 1));
  }, [base, view.d0, view.d1]);
  useEffect(() => {
    said.current.onMonth?.(month);
  }, [month]);

  useImperativeHandle(ref, () => ({
    go: (date: string) => {
      box.current?.scrollTo({ left: (dayOf(date) - base) * COL, behavior: 'smooth' });
    },
  }));

  // Each row's bars, as days of the track: looked up, not searched, on every draw.
  const byRow = useMemo(() => {
    const map = new Map<string, (DayBoardBar & { a: number; b: number })[]>();
    for (const bar of bars) {
      const placed = { ...bar, a: dayOf(bar.from) - base, b: dayOf(bar.to) - base };
      const list = map.get(bar.row);
      if (list === undefined) map.set(bar.row, [placed]);
      else list.push(placed);
    }
    return map;
  }, [bars, base]);

  const names = useMemo(
    () => ({
      weekday: new Intl.DateTimeFormat(locale, { weekday: 'narrow', timeZone: 'UTC' }),
      month: new Intl.DateTimeFormat(locale, { month: 'short', year: 'numeric', timeZone: 'UTC' }),
    }),
    [locale],
  );

  const days: { i: number; iso: string; date: Date; mark: DayBoardDay | undefined }[] = [];
  for (let i = view.d0; i < view.d1; i += 1) {
    const iso = isoOf(base + i);
    days.push({ i, iso, date: new Date((base + i) * DAY_MS), mark: day?.(iso) });
  }

  /** The row and the day under a pointer, or nothing over the names and the header. */
  const cellAt = (event: ReactPointerEvent): { row: DayBoardRow; day: number } | null => {
    const el = box.current;
    if (el === null || head.current?.contains(event.target as Node) === true) return null;
    const rect = el.getBoundingClientRect();
    const x = event.clientX - rect.left + el.scrollLeft - NAMES;
    const y = event.clientY - rect.top - headH;
    if (event.clientX - rect.left < NAMES || y < 0) return null;
    const row = rows[Math.floor(y / ROW)];
    return row === undefined ? null : { row, day: Math.floor(x / COL) };
  };
  /** A day a press may start something on: after today, on a row that takes it, with nothing there. */
  const free = (cell: { row: DayBoardRow; day: number } | null): boolean =>
    cell !== null &&
    onPick !== undefined &&
    todayDay !== null &&
    cell.day > todayDay &&
    pickable?.(cell.row.id) === true &&
    !(byRow.get(cell.row.id) ?? []).some((b) => b.a <= cell.day && cell.day <= b.b);

  const pick = (row: string, a: number, b: number): void => {
    onPick?.(row, isoOf(base + Math.min(a, b)), isoOf(base + Math.max(a, b)));
  };

  // Sideways scrolling is the box's own style, not a class: the day it opens on is a scroll
  // position, and a stylesheet that lands after the first draw must not be what makes it one.
  const style: CSSProperties & Record<'--reach-table-h' | '--reach-head-h', string> = {
    '--reach-table-h': `${String(height)}px`,
    '--reach-head-h': `${String(headH)}px`,
    position: 'relative',
    overflowX: 'auto',
  };

  return (
    <div
      ref={box}
      role="region"
      aria-label={label}
      // A box that scrolls is reached and scrolled from the keyboard.
      tabIndex={0}
      className={`table-pin-box overscroll-x-contain rounded-[1.125rem] bg-surface outline-none focus-visible:ring-2 focus-visible:ring-border-focus ${className ?? ''}`}
      style={style}
      onPointerDown={(event) => {
        if (event.button !== 0 || event.pointerType === 'touch') return;
        const cell = cellAt(event);
        if (!free(cell) || cell === null) {
          setDraft(null);
          return;
        }
        dragging.current = { row: cell.row.id, from: cell.day, to: cell.day };
        try {
          event.currentTarget.setPointerCapture(event.pointerId);
        } catch {
          // A pointer already let go of: the drag is still followed while it stays over the box.
        }
        setDraft({ row: cell.row.id, from: cell.day, to: cell.day });
      }}
      onPointerMove={(event) => {
        const cell = cellAt(event);
        const held = dragging.current;
        if (held !== null) {
          // Dragged along the row it began on, never back to today or before it.
          if (cell !== null && todayDay !== null && held.to !== cell.day) {
            const next = { ...held, to: Math.max(cell.day, todayDay + 1) };
            dragging.current = next;
            setDraft(next);
          }
          return;
        }
        const bar = (event.target as Element).closest<HTMLElement>('[data-tip]');
        if (bar === null) setTip(null);
        else {
          const at = bar.getBoundingClientRect();
          const text = bar.dataset['tip'] ?? '';
          setTip((was) =>
            was?.text === text && was.y === at.top
              ? was
              : { text, x: clamp(event.clientX, at.left, at.right), y: at.top },
          );
        }
        const next = bar === null && free(cell) && cell !== null ? cell : null;
        setHover((was) =>
          was?.row === next?.row.id && was?.day === next?.day
            ? was
            : next === null
              ? null
              : { row: next.row.id, day: next.day },
        );
      }}
      onPointerUp={() => {
        const held = dragging.current;
        if (held === null) return;
        dragging.current = null;
        pick(held.row, held.from, held.to);
      }}
      onPointerLeave={() => {
        setTip(null);
        setHover(null);
      }}
      onClick={(event) => {
        // Under a finger a drag scrolls, so a tap is the press: one day.
        if ((event.nativeEvent as PointerEvent).pointerType !== 'touch') return;
        const cell = cellAt(event as unknown as ReactPointerEvent);
        if (!free(cell) || cell === null) return;
        setDraft({ row: cell.row.id, from: cell.day, to: cell.day });
        pick(cell.row.id, cell.day, cell.day);
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') setDraft(null);
      }}
    >
      <div className="relative" style={{ width: NAMES + SPAN * COL, height }}>
        {/* The days: months over them, counts under them, riding down under the page's header. */}
        <div
          ref={head}
          aria-hidden
          className="table-pin-head relative border-b border-border bg-surface text-fg-muted"
          style={{ height: headH }}
        >
          <div
            className="sticky left-0 z-10 flex h-full flex-col justify-between border-e border-border bg-surface px-3 py-1.5 text-xs font-semibold text-fg"
            style={{ width: NAMES }}
          >
            <span>{names.month.format(new Date(`${month}-01T00:00:00Z`))}</span>
            {counted ? <span className="font-medium text-fg-muted">{countLabel}</span> : null}
          </div>
          {days.map(({ i, date, mark }) => (
            <div
              key={i}
              {...(mark?.note === undefined ? {} : { 'data-tip': mark.note })}
              className="absolute top-0 flex h-full flex-col items-center text-2xs font-medium"
              style={{ left: NAMES + i * COL, width: COL }}
            >
              <span
                className="flex items-center whitespace-nowrap text-fg-subtle"
                style={{ height: MONTHS }}
              >
                {date.getUTCDate() === 1 ? names.month.format(date) : ''}
              </span>
              <span
                className="flex flex-col items-center justify-center gap-0.5"
                style={{ height: DAYS }}
              >
                <span className="leading-none text-fg-subtle">{names.weekday.format(date)}</span>
                <span
                  className={
                    i === todayDay
                      ? 'grid size-5 place-items-center rounded-full bg-accent-solid leading-none font-semibold text-fg-on-accent'
                      : 'text-xs leading-none font-semibold text-fg'
                  }
                >
                  {String(date.getUTCDate())}
                </span>
              </span>
              {counted && mark?.count !== undefined ? (
                <span
                  className={
                    mark.clash === true
                      ? 'grid h-4.5 min-w-4.5 place-items-center rounded-full bg-danger-solid px-1 text-2xs leading-none font-bold text-fg-on-solid'
                      : 'flex h-4.5 items-center text-xs font-semibold text-fg tabular-nums'
                  }
                >
                  {String(mark.count)}
                </span>
              ) : null}
            </div>
          ))}
        </div>

        {/* One strip down each column that has something to say: never a node per day per row. */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-y-0 right-0"
          style={{ top: headH, left: NAMES }}
        >
          {days.map(({ i, date, mark }) => {
            const weekend = date.getUTCDay() === 0 || date.getUTCDay() === 6;
            if (!weekend && mark?.hatched !== true && mark?.clash !== true && i !== todayDay)
              return null;
            return (
              <span
                key={i}
                className={`absolute inset-y-0 ${
                  mark?.clash === true
                    ? 'bg-danger-subtle'
                    : mark?.hatched === true
                      ? 'bg-surface-active pattern-hatched'
                      : i === todayDay
                        ? 'bg-accent-subtle/50'
                        : 'bg-surface-sunken'
                }`}
                style={{ left: i * COL, width: COL }}
              />
            );
          })}
        </div>

        <ul
          className="relative"
          style={{ paddingTop: view.r0 * ROW, paddingBottom: (rows.length - view.r1) * ROW }}
        >
          {rows.slice(view.r0, view.r1).map((row) => {
            const own = (byRow.get(row.id) ?? []).filter((b) => b.b >= view.d0 && b.a < view.d1);
            const drawn = draft?.row === row.id ? draft : null;
            const ghost = drawn === null && hover?.row === row.id ? hover.day : null;
            return (
              <li
                key={row.id}
                className={`relative flex items-center border-b border-border/60 ${
                  row.highlighted === true ? 'bg-accent-subtle/40' : ''
                }`}
                style={{ height: ROW }}
              >
                <div
                  className="sticky left-0 z-[5] flex h-full shrink-0 items-center gap-2.5 border-e border-border bg-surface px-3 text-sm font-medium text-fg"
                  style={{ width: NAMES }}
                >
                  {row.leading}
                  <span className="truncate">{row.label}</span>
                </div>
                {own.length === 0 ? null : (
                  <span className="sr-only">{own.map((b) => b.tip).join('; ')}</span>
                )}
                {own.map((bar) => (
                  <span
                    key={bar.id}
                    aria-hidden
                    data-tip={bar.tip}
                    className={`absolute top-1/2 flex h-6.5 -translate-y-1/2 items-center overflow-hidden rounded-sm ps-2.5 pe-2 text-2xs leading-none font-semibold whitespace-nowrap text-fg before:absolute before:inset-y-0 before:start-0 before:w-[3px] before:bg-(--bar) ${
                      bar.tentative === true
                        ? 'ring-[1.5px] ring-(--bar) ring-inset'
                        : 'bg-[color-mix(in_oklch,var(--bar)_22%,transparent)]'
                    }`}
                    style={
                      {
                        left: NAMES + bar.a * COL + 2,
                        width: (bar.b - bar.a + 1) * COL - 4,
                        '--bar': bar.color ?? 'var(--color-accent)',
                      } as CSSProperties
                    }
                  >
                    {bar.tentative === true ? (
                      <span className="absolute inset-0 -z-10 bg-(--bar) opacity-25 pattern-hatched" />
                    ) : null}
                    {bar.b > bar.a ? <span className="truncate">{bar.label}</span> : null}
                  </span>
                ))}
                {drawn === null && ghost === null ? null : (
                  <span
                    {...(drawn === null ? { 'aria-hidden': true } : { role: 'status' })}
                    className={`pointer-events-none absolute top-1/2 flex h-6.5 -translate-y-1/2 items-center overflow-hidden rounded-sm px-2 text-2xs leading-none font-semibold whitespace-nowrap ${
                      drawn === null
                        ? 'bg-accent-subtle/60 text-accent-fg'
                        : 'bg-accent-subtle text-accent-fg ring-[1.5px] ring-accent ring-inset'
                    }`}
                    style={{
                      left:
                        NAMES +
                        (drawn === null ? (ghost ?? 0) : Math.min(drawn.from, drawn.to)) * COL +
                        2,
                      width: (drawn === null ? 1 : Math.abs(drawn.to - drawn.from) + 1) * COL - 4,
                    }}
                  >
                    {drawn === null ? (
                      '+'
                    ) : (
                      <span
                        className={Math.abs(drawn.to - drawn.from) >= 2 ? 'truncate' : 'sr-only'}
                      >
                        {pickLabel}
                      </span>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      </div>
      {tip === null ? null : (
        <div
          aria-hidden
          className="pointer-events-none fixed z-50 max-w-60 -translate-x-1/2 -translate-y-full rounded-[0.5rem] bg-invert px-2.5 py-1.5 text-[0.8125rem]/[1.35] font-medium text-fg-on-invert shadow-md"
          style={{ left: tip.x, top: tip.y - 6 }}
        >
          {tip.text}
        </div>
      )}
    </div>
  );
}
