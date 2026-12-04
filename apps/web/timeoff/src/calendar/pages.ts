import { addDays, type CalendarView } from '../approvals/words';

/**
 * What a calendar has read, kept: a month of days at a time, for each of the
 * team, the company and the caller alone, with the people of each read once.
 * The timeline's board and the month's grid both draw from one of these, so
 * a month or a scope already read is shown without asking Time Off again,
 * and the ones beside it are read before they are asked for.
 *
 * A further month is asked for without its people (`people: false`): the
 * people came with the scope's first month, and the days alone are a fraction
 * of the answer. ponytail: somebody who joins or leaves the scope in a later
 * month is not among them until the page is opened on that month.
 *
 * A file of its own: the timeline's board brings it, and the month fetches it
 * once the page's own code is in.
 */

export type Scope = 'team' | 'company' | 'me';

export type Days = Pick<CalendarView, 'entries' | 'holidays' | 'coverage'>;
export type People = CalendarView['people'];

export type LoadRange = (asked: {
  readonly scope: Scope;
  readonly teamKey: string | null;
  readonly from: string;
  readonly to: string;
  readonly people: boolean;
}) => Promise<unknown>;

/** How long a month Time Off did not answer for waits before it is asked for again. */
const AGAIN_MS = 5000;

export const monthOf = (date: string): string => date.slice(0, 7);
export function shiftMonth(month: string, by: number): string {
  const [y = 0, m = 1] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7);
}
const lastOf = (month: string): string => addDays(`${shiftMonth(month, 1)}-01`, -1);

/** A scope's key: the team's own for a team, one for the company and one for the caller. */
export const keyOf = (scope: Scope, team: string | null): string =>
  `${scope}|${scope === 'team' ? (team ?? '') : ''}`;

export interface Pages {
  /** A month of days, by `${keyOf(scope, team)}|${month}`. */
  readonly days: ReadonlyMap<string, Days>;
  /** A scope's people, by `keyOf(scope, team)`. */
  readonly people: ReadonlyMap<string, People>;
  /** What came with the page: never asked for again. */
  readonly seed: (scope: Scope, team: string | null, month: string, calendar: CalendarView) => void;
  /** Ask for a month unless it is here, on its way, or was refused a moment ago. */
  readonly ensure: (scope: Scope, team: string | null, month: string) => void;
  /**
   * A month as one calendar: its own days with those of the months beside it
   * that have been read (a grid shows the days around a month), or nothing
   * until its own days are here.
   */
  readonly month: (scope: Scope, team: string | null, month: string) => CalendarView | undefined;
}

/**
 * @param load what reads a range; asked for at each read, so a host's newest one is used.
 * @param landed called when something asked for has arrived.
 */
export function createPages(load: () => LoadRange | undefined, landed: () => void): Pages {
  const days = new Map<string, Days>();
  const people = new Map<string, People>();
  const asked = new Map<string, number | 'loading'>();
  const merged = new Map<
    string,
    { readonly of: readonly unknown[]; readonly view: CalendarView }
  >();

  const ensure = (scope: Scope, team: string | null, month: string): void => {
    const key = keyOf(scope, team);
    const page = `${key}|${month}`;
    const was = asked.get(page);
    if (days.has(page) || was === 'loading') return;
    if (typeof was === 'number' && Date.now() - was < AGAIN_MS) return;
    const read = load();
    if (read === undefined) return;
    asked.set(page, 'loading');
    void read({
      scope,
      teamKey: team,
      from: `${month}-01`,
      to: lastOf(month),
      people: !people.has(key),
    })
      .then(
        (answer) => answer as (Days & { people?: People }) | null,
        () => null,
      )
      .then((answer) => {
        if (answer === null) {
          asked.set(page, Date.now());
          return;
        }
        asked.delete(page);
        days.set(page, answer);
        if (answer.people !== undefined && !people.has(key)) people.set(key, answer.people);
        landed();
      });
  };

  return {
    days,
    people,
    ensure,
    seed(scope, team, month, calendar) {
      const key = keyOf(scope, team);
      days.set(`${key}|${month}`, calendar);
      people.set(key, calendar.people);
    },
    month(scope, team, month) {
      const key = keyOf(scope, team);
      const own = days.get(`${key}|${month}`);
      const who = people.get(key);
      if (own === undefined || who === undefined) return undefined;
      const parts = [
        days.get(`${key}|${shiftMonth(month, -1)}`),
        own,
        days.get(`${key}|${shiftMonth(month, 1)}`),
      ];
      // The same answer for the same parts: what draws from it does not work it out twice.
      const id = `${key}|${month}`;
      const was = merged.get(id);
      const of = [who, ...parts];
      if (was !== undefined && was.of.every((part, i) => part === of[i])) return was.view;
      const seen = new Set<string>();
      const once = <T>(all: readonly T[], idOf: (one: T) => string): T[] =>
        all.filter((one) => {
          const k = idOf(one);
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
      const here = parts.filter((p): p is Days => p !== undefined);
      const view: CalendarView = {
        from: `${parts[0] === undefined ? month : shiftMonth(month, -1)}-01`,
        to: lastOf(parts[2] === undefined ? month : shiftMonth(month, 1)),
        people: who,
        entries: once(
          here.flatMap((p) => p.entries),
          (e) => `e${e.requestId}:${e.span.from}`,
        ),
        holidays: once(
          here.flatMap((p) => p.holidays),
          (h) => `h${h.date}:${h.locationKey}:${h.name}`,
        ),
        coverage: once(
          here.flatMap((p) => p.coverage),
          (c) => `c${c.date}`,
        ),
      };
      merged.set(id, { of, view });
      return view;
    },
  };
}
