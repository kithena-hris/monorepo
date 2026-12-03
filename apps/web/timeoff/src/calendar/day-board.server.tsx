/**
 * What the server's bundle takes for `@reach/ui/day-board` (`vite.ssr.config.ts`).
 *
 * The timeline's board is fetched and drawn in the browser, behind the place
 * the server holds for it, so the server never renders one. Standing this in
 * keeps `ssr/timeoff.cjs` to the three modules the shell shares with it:
 * nothing new for the shell to hand over, and no order for the two to be
 * released in.
 */
export function DayBoard(): null {
  return null;
}
