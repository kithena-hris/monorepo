import * as z from 'zod';

/**
 * When each new hire's invitation goes, from one sentence ("now for whoever
 * starts within two weeks, the rest a week before their first day"). The
 * sentence becomes rules (a model's reading, or People's own); the rules meet
 * the hires here. A model never sees a hire: it is told the sentence and
 * today's date, and answers with rules only.
 *
 * Pure. Nothing is sent from here: the plan is a proposal HR reads, changes
 * and confirms, and each invitation is then sent or kept as any other
 * (`application/person/invitations.ts`).
 */

export const InviteRule = z.object({
  /** Who the rule is about; the first rule that fits a hire decides for them. */
  who: z
    .enum(['everyone', 'starting_within', 'starting_after', 'no_start_date'])
    .default('everyone'),
  /** For `starting_within` and `starting_after`: days from today to their first day. */
  withinDays: z.number().int().min(0).max(730).optional(),
  when: z.enum(['now', 'before_start', 'on', 'skip']),
  /** For `before_start`: how many days before their first day; a week when not said. */
  daysBefore: z.number().int().min(0).max(365).optional(),
  /** For `on`: the day. */
  date: z.iso.date().optional(),
});
export type InviteRule = z.input<typeof InviteRule>;

/** The most rules one sentence makes. */
const MOST = 6;

const sound = (r: z.output<typeof InviteRule>): boolean =>
  (r.when !== 'on' || r.date !== undefined) &&
  ((r.who !== 'starting_within' && r.who !== 'starting_after') || r.withinDays !== undefined);

/** A model's answer as rules: anything that is not one is dropped; none at all is null. */
export function readRules(answer: string): z.output<typeof InviteRule>[] | null {
  let read: unknown;
  try {
    read = JSON.parse(answer);
  } catch {
    return null;
  }
  const list: unknown =
    read !== null && typeof read === 'object' ? Reflect.get(read, 'rules') : null;
  if (!Array.isArray(list)) return null;
  const rules = list.flatMap((raw) => {
    const rule = InviteRule.safeParse(raw);
    return rule.success && sound(rule.data) ? [rule.data] : [];
  });
  return rules.length === 0 ? null : rules.slice(0, MOST);
}

/** What the model is told: the shape to answer in, and nothing about anybody. */
export const INVITE_INSTRUCTION = [
  'You turn one sentence from an HR person into rules for when new hires are sent their invitation to sign up.',
  'You are never shown the hires. Answer with JSON only: {"rules":[{"who":…,"withinDays":…,"when":…,"daysBefore":…,"date":…}]}.',
  '"who" is one of: "everyone"; "starting_within" (their first day is within withinDays days from today); "starting_after" (their first day is more than withinDays days from today); "no_start_date" (no first day is set).',
  '"when" is one of: "now"; "before_start" (daysBefore days before their first day, 0 for the first day itself); "on" (a day, "date": "YYYY-MM-DD"); "skip" (do not send).',
  'Rules are read in order and the first that fits a hire decides, so write the narrower rule first and "everyone" last for "the rest".',
  'A week is 7 days and a month is 30. If the sentence is not about sending invitations, answer {"rules":[]}.',
].join('\n');

const DAY_MS = 86_400_000;
const at = (day: string): number => Date.parse(`${day}T00:00:00Z`);
const plus = (day: string, days: number): string =>
  new Date(at(day) + days * DAY_MS).toISOString().slice(0, 10);

const NUMBERS: Readonly<Record<string, number>> = {
  a: 1,
  an: 1,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  ten: 10,
};
const COUNT = String.raw`(\d{1,3}|an?|one|two|three|four|five|six|seven|ten)`;
const UNIT = String.raw`(day|week|month)s?`;
const days = (count: string, unit: string): number =>
  (NUMBERS[count] ?? Number(count)) * (unit === 'week' ? 7 : unit === 'month' ? 30 : 1);

/**
 * People's own reading, where no model is set up or it did not answer: the
 * plain cases only. A sentence it cannot read sends now, which the plan shows
 * before anything goes.
 */
export function ownRules(sentence: string, today: string): z.output<typeof InviteRule>[] {
  const s = sentence.toLowerCase();
  const rules: z.output<typeof InviteRule>[] = [];
  const within = new RegExp(String.raw`\bwithin\s+${COUNT}\s+${UNIT}\b`, 'u').exec(s);
  if (within !== null) {
    rules.push({
      who: 'starting_within',
      withinDays: days(within[1] ?? '', within[2] ?? ''),
      when: 'now',
    });
  }
  const before = new RegExp(String.raw`\b${COUNT}\s+${UNIT}\s+before\b`, 'u').exec(s);
  const day = /\b(\d{4}-\d{2}-\d{2})\b/u.exec(s);
  if (before !== null) {
    rules.push({
      who: 'everyone',
      when: 'before_start',
      daysBefore: days(before[1] ?? '', before[2] ?? ''),
    });
  } else if (/\bon (their|the) (first|start) (day|date)\b/u.test(s)) {
    rules.push({ who: 'everyone', when: 'before_start', daysBefore: 0 });
  } else if (day !== null && z.iso.date().safeParse(day[1]).success) {
    rules.push({ who: 'everyone', when: 'on', date: day[1] ?? today });
  } else if (/\btomorrow\b/u.test(s)) {
    rules.push({ who: 'everyone', when: 'on', date: plus(today, 1) });
  } else if (within === null) {
    rules.push({ who: 'everyone', when: 'now' });
  }
  return rules;
}

/** What a plan needs to know of a hire, and no more. */
export interface Hire {
  readonly personId: string;
  /** Their first day, where one is set. */
  readonly startsOn: string | null;
  /** Whether there is an address to send it to. */
  readonly email: boolean;
  /** How many required details their record still lacks. */
  readonly missing: number;
}

export interface Proposal {
  readonly personId: string;
  readonly send: 'now' | 'on' | 'skip';
  /** The day it is kept for, when `send` is `on`. */
  readonly sendOn: string | null;
  /**
   * Why, for the reader: a rule decided (`rule`); the day worked out is not
   * ahead, so it goes now (`day_passed`); nothing to send it to (`no_email`);
   * their record lacks required details, so it waits for somebody to fill
   * them in or to send it anyway (`missing_details`); no first day to count
   * back from (`no_start_date`); no rule fits (`no_rule`).
   */
  readonly why:
    'rule' | 'day_passed' | 'no_email' | 'missing_details' | 'no_start_date' | 'no_rule';
}

/** Each hire's proposal: the first rule that fits them, read against today. */
export function propose(
  hires: readonly Hire[],
  rules: readonly InviteRule[],
  today: string,
): Proposal[] {
  const fits = (h: Hire, r: InviteRule): boolean => {
    const away = h.startsOn === null ? null : Math.round((at(h.startsOn) - at(today)) / DAY_MS);
    switch (r.who ?? 'everyone') {
      case 'everyone':
        return true;
      case 'no_start_date':
        return away === null;
      case 'starting_within':
        return away !== null && away <= (r.withinDays ?? 0);
      case 'starting_after':
        return away !== null && away > (r.withinDays ?? 0);
    }
  };
  const onDay = (personId: string, day: string): Proposal =>
    day <= today
      ? { personId, send: 'now', sendOn: null, why: 'day_passed' }
      : { personId, send: 'on', sendOn: day, why: 'rule' };
  return hires.map((h): Proposal => {
    const { personId } = h;
    if (!h.email) return { personId, send: 'skip', sendOn: null, why: 'no_email' };
    if (h.missing > 0) return { personId, send: 'skip', sendOn: null, why: 'missing_details' };
    const rule = rules.find((r) => fits(h, r));
    if (rule === undefined) return { personId, send: 'skip', sendOn: null, why: 'no_rule' };
    switch (rule.when) {
      case 'now':
        return { personId, send: 'now', sendOn: null, why: 'rule' };
      case 'skip':
        return { personId, send: 'skip', sendOn: null, why: 'rule' };
      case 'on':
        return onDay(personId, rule.date ?? today);
      case 'before_start':
        return h.startsOn === null
          ? { personId, send: 'skip', sendOn: null, why: 'no_start_date' }
          : onDay(personId, plus(h.startsOn, -(rule.daysBefore ?? 7)));
    }
  });
}
