import type { Shown } from './inbox/model';

/**
 * The window event a screen asks the assistant with: its detail is the
 * question. Apart from the assistant itself, so a screen that only asks does
 * not bring the assistant's server actions with it.
 */
export const ASK_EVENT = 'kithena:ask';

/**
 * The window event a screen opens a page over itself with: its detail is
 * `{ href, label }`. Home's modal answers it (`components/home-modal.tsx`),
 * so a task, a profile or a request is done without leaving Home.
 */
export const OPEN_EVENT = 'kithena:open';

export interface OpenDetail {
  readonly href: string;
  /** What it is, for the modal's title: "Jen Davis", "Request time off". */
  readonly label: string;
}

/** Home's tasks, whole, for the modal that opens them: sent as To do's rows arrive. */
export const HELD_EVENT = 'kithena:held';
export interface HeldDetail {
  readonly items: readonly Shown[];
  readonly now: string;
  readonly zone: string;
}

/**
 * The window event a screen tells the assistant something with: what Kithena
 * found by itself (details a record lacks, read from the person's own
 * documents). The assistant opens and says it, with a way to save what is
 * ticked. Its detail is JSON, as a remote's props are.
 */
export const FOUND_EVENT = 'kithena:found';
export interface FoundDetail {
  readonly found: readonly {
    readonly key: string;
    readonly label: string;
    readonly value: string;
    readonly page: number;
    readonly title: string | null;
    readonly asked: boolean;
  }[];
  /** What the record waits for and the documents do not say. */
  readonly missing: readonly string[];
}

/**
 * The window event a screen says Kithena is working with: something it does
 * by itself for the page (reading documents), from when it starts to when it
 * stops. The shell shows it along the foot of the window, on any page. Say it
 * again with new words as the work moves on.
 */
export const WORKING_EVENT = 'kithena:working';
export interface WorkingDetail {
  /** Who is working: one light however many say so, gone when the last stops. */
  readonly id: string;
  /** What is being done, in a few words; null when it has stopped. */
  readonly what: string | null;
  /** Why, or for what: said under it, quieter. */
  readonly why?: string | undefined;
}
