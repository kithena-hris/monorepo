/**
 * Days are `YYYY-MM-DD`, compared as text; arithmetic goes through UTC so no
 * zone moves a day. Pure: nothing here asks what today is.
 */

export type Day = string;

const ms = (day: Day): number =>
  Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));

export const isDay = (text: string): boolean =>
  /^\d{4}-\d{2}-\d{2}$/u.test(text) && new Date(ms(text)).toISOString().slice(0, 10) === text;

export const addDays = (day: Day, n: number): Day =>
  new Date(ms(day) + n * 86_400_000).toISOString().slice(0, 10);

/** Whole months from one day to a later one: the 15th to the 14th a year on is eleven. */
export function monthsBetween(from: Day, to: Day): number {
  if (to < from) return 0;
  const whole =
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    Number(to.slice(5, 7)) -
    Number(from.slice(5, 7));
  return to.slice(8) < from.slice(8) ? whole - 1 : whole;
}
