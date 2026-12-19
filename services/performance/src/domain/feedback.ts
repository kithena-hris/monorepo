import type { CalendarDate, FormAnswers } from '@kithena/contracts';
import { err, failure, ok, type Result } from '@kithena/domain-kit';

/**
 * Feedback, requests and notes (PRD §12, §13.8, PRF-029, PRF-030). Two
 * company settings, three values each, decide what a writer may choose; the
 * writer sees the outcome in words before sending, and has ten minutes to
 * undo.
 */

export type Choice = 'never' | 'always' | 'writer';

export interface FeedbackSettings {
  /** Who may give feedback at all. */
  readonly who: 'anyone' | 'team' | 'nobody';
  /** Who sees it: the recipient; recipient and manager; recipient, manager and HR. */
  readonly sees: 'recipient' | 'recipient_manager' | 'recipient_manager_hr';
  /** Whether the writer's name is shown to the recipient. */
  readonly names: Choice;
  readonly praise: {
    readonly public: boolean;
    readonly chat: boolean;
    readonly values: readonly string[];
  };
  readonly toneCheck: boolean;
  readonly templates: boolean;
}

export const DEFAULT_FEEDBACK: FeedbackSettings = {
  who: 'anyone',
  sees: 'recipient_manager',
  names: 'writer',
  praise: { public: true, chat: true, values: ['Customer first', 'Own it', 'Ship it', 'Share it'] },
  toneCheck: true,
  templates: true,
};

/** recipient: only them; manager: them and their manager; manager_only: never them; everyone: praise. */
export type Audience = 'recipient' | 'recipient_manager' | 'manager_only' | 'everyone';

export interface Feedback {
  readonly id: string;
  readonly from: string;
  readonly to: string;
  readonly kind: 'feedback' | 'praise' | 'answer';
  readonly body: string;
  readonly templateId: string | null;
  readonly version: number | null;
  readonly answers: FormAnswers | null;
  readonly value: string | null;
  readonly audience: Audience;
  readonly showName: boolean;
  readonly requestId: string | null;
  readonly at: string;
  readonly undone: boolean;
}

/** The audiences a writer may pick, from the company's setting (§12.2, design PF14c). */
export function audiences(settings: FeedbackSettings, praise: boolean): Audience[] {
  if (praise)
    return settings.praise.public
      ? ['everyone', 'recipient_manager', 'recipient']
      : ['recipient_manager', 'recipient'];
  // Design PF14c v2: "Omar and his manager" or "Only his manager".
  return settings.sees === 'recipient' ? ['recipient'] : ['recipient_manager', 'manager_only'];
}

export function checkGive(
  settings: FeedbackSettings,
  input: {
    readonly from: string;
    readonly to: string;
    readonly praise: boolean;
    readonly audience: Audience;
    readonly showName: boolean;
  },
): Result<{ readonly audience: Audience; readonly showName: boolean }> {
  if (settings.who === 'nobody') return err(failure('OFF', 'Feedback is off at this company'));
  if (input.from === input.to) return err(failure('SELF', 'Feedback goes to someone else'));
  if (!audiences(settings, input.praise).includes(input.audience))
    return err(failure('AUDIENCE', 'That audience is not allowed here'));
  // Praise is always named; otherwise the company's rule, or the writer's choice (§12.2, §12.6).
  const showName = input.praise
    ? true
    : settings.names === 'always'
      ? true
      : settings.names === 'never'
        ? false
        : input.showName;
  return ok({ audience: input.audience, showName });
}

export const UNDO_MS = 10 * 60_000;

export function undo(f: Feedback, by: string, now: number): Result<Feedback> {
  if (f.from !== by) return err(failure('FORBIDDEN', 'Only the writer can undo it'));
  if (now - Date.parse(f.at) > UNDO_MS)
    return err(failure('TOO_LATE', 'Ten minutes have passed; it can no longer be undone'));
  return ok({ ...f, undone: true });
}

/** Whether a reader sees a piece of feedback, and the writer's name with it. */
export function readerOf(
  f: Feedback,
  reader: {
    readonly personId: string | null;
    readonly hr: boolean;
    readonly managerOfRecipient: boolean;
  },
): { readonly sees: boolean; readonly name: boolean } {
  if (f.undone) return { sees: f.from === reader.personId, name: true };
  if (f.from === reader.personId) return { sees: true, name: true };
  if (f.audience === 'everyone') return { sees: true, name: true };
  if (f.to === reader.personId) return { sees: f.audience !== 'manager_only', name: f.showName };
  if (reader.managerOfRecipient) return { sees: f.audience !== 'recipient', name: true };
  if (reader.hr) return { sees: false, name: false };
  return { sees: false, name: false };
}

export interface FeedbackRequest {
  readonly id: string;
  readonly from: string;
  readonly about: string;
  readonly to: readonly string[];
  readonly question: string | null;
  readonly templateId: string | null;
  readonly topic: string | null;
  readonly due: CalendarDate | null;
  readonly answered: readonly {
    readonly personId: string;
    readonly feedbackId: string | null;
    readonly declined: boolean;
  }[];
  readonly at: string;
}

export interface Note {
  readonly id: string;
  readonly author: string;
  readonly about: string;
  readonly title: string;
  readonly body: string;
  readonly shared: boolean;
  readonly at: string;
}

/* -------------------------------------------------------- who it is for -- */

/**
 * Why somebody is offered as who feedback could be for (§12.7, PRF-199):
 * `asked` (a request about them waits on you), `wrote_to_you` (they gave you
 * feedback under their name and you have not written back), your `report`,
 * your `manager`, your `team`, and `you_wrote` (you gave them feedback before).
 */
export type Why = 'asked' | 'wrote_to_you' | 'report' | 'manager' | 'team' | 'you_wrote';

const WEIGHT: Readonly<Record<Why, number>> = {
  asked: 100,
  wrote_to_you: 60,
  report: 40,
  manager: 30,
  team: 25,
  you_wrote: 10,
};

/**
 * The people a piece of feedback is most likely for, most likely first:
 * every reason that holds, the strongest first. Computed from what the
 * writer can already see. Feedback sent without a name is never a reason:
 * offering its writer would say who wrote it.
 */
export function suggestRecipients(input: {
  readonly me: string;
  readonly members: readonly {
    readonly personId: string;
    readonly managerId: string | null;
    readonly status: string;
  }[];
  readonly feedback: readonly Pick<
    Feedback,
    'from' | 'to' | 'showName' | 'kind' | 'undone' | 'at'
  >[];
  readonly requests: readonly Pick<FeedbackRequest, 'about' | 'to' | 'answered'>[];
  readonly limit?: number;
}): { readonly personId: string; readonly why: Why[] }[] {
  const here = new Map(
    input.members.filter((m) => m.status !== 'terminated').map((m) => [m.personId, m]),
  );
  const mine = here.get(input.me);
  const why = new Map<string, Set<Why>>();
  const add = (personId: string, reason: Why): void => {
    if (personId === input.me || !here.has(personId)) return;
    why.set(personId, (why.get(personId) ?? new Set<Why>()).add(reason));
  };
  for (const r of input.requests)
    if (r.to.includes(input.me) && !r.answered.some((a) => a.personId === input.me))
      add(r.about, 'asked');
  const lastTo = new Map<string, string>();
  for (const f of input.feedback)
    if (f.from === input.me && !f.undone && f.at > (lastTo.get(f.to) ?? '')) lastTo.set(f.to, f.at);
  for (const f of input.feedback) {
    if (f.to !== input.me || f.undone) continue;
    // Named only: praise always is, feedback when its writer chose to be.
    if (!(f.showName || f.kind === 'praise')) continue;
    if (f.at > (lastTo.get(f.from) ?? '')) add(f.from, 'wrote_to_you');
  }
  for (const m of here.values()) {
    if (m.managerId === input.me) add(m.personId, 'report');
    if (mine?.managerId != null && m.managerId === mine.managerId) add(m.personId, 'team');
  }
  if (mine?.managerId != null) add(mine.managerId, 'manager');
  for (const to of lastTo.keys()) if (!why.get(to)?.has('wrote_to_you')) add(to, 'you_wrote');
  const order = input.members.map((m) => m.personId);
  return [...why]
    .map(([personId, reasons]) => ({
      personId,
      why: [...reasons].toSorted((a, b) => WEIGHT[b] - WEIGHT[a]),
    }))
    .toSorted(
      (a, b) =>
        WEIGHT[b.why[0] ?? 'you_wrote'] - WEIGHT[a.why[0] ?? 'you_wrote'] ||
        b.why.length - a.why.length ||
        order.indexOf(a.personId) - order.indexOf(b.personId),
    )
    .slice(0, input.limit ?? 12);
}
