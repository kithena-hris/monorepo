/**
 * The calendar a month's pay is cut by (PRD §5). Days are `YYYY-MM-DD` and
 * months `YYYY-MM`, compared as text; arithmetic goes through UTC so no zone
 * moves a day. Pure: nothing here asks what today is.
 */

export type Day = string;
export type Month = string;

const pad = (n: number): string => String(n).padStart(2, '0');
const ms = (day: Day): number =>
  Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const dayOf = (at: number): Day => new Date(at).toISOString().slice(0, 10);
const DAY = 86_400_000;

export const monthOf = (day: Day): Month => day.slice(0, 7);
export const firstDay = (month: Month): Day => `${month}-01`;

export function daysIn(month: Month): number {
  return new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
}

export const lastDay = (month: Month): Day => `${month}-${pad(daysIn(month))}`;

/** A month `n` months on; negative goes back. */
export function shift(month: Month, n: number): Month {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + n;
  return `${String(Math.floor(at / 12))}-${pad((at % 12) + 1)}`;
}

export const previous = (month: Month): Month => shift(month, -1);

export const addDays = (day: Day, n: number): Day => dayOf(ms(day) + n * DAY);

/** Both ends counted: the 1st to the 1st is one day. */
export const days = (from: Day, to: Day): number =>
  to < from ? 0 : Math.round((ms(to) - ms(from)) / DAY) + 1;

/**
 * Monday to Friday, both ends counted.
 *
 * ponytail: public holidays are not subtracted (PRD §11.11); a holiday
 * calendar per legal entity when a company's rule needs one.
 */
export function workingDays(from: Day, to: Day): number {
  let count = 0;
  for (let at = ms(from); at <= ms(to); at += DAY) {
    const weekday = new Date(at).getUTCDay();
    if (weekday !== 0 && weekday !== 6) count += 1;
  }
  return count;
}

export const later = (a: Day, b: Day): Day => (a > b ? a : b);
export const earlier = (a: Day, b: Day): Day => (a < b ? a : b);
