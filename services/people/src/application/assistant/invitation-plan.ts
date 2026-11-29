import { err, failure, ok, type Result } from '@kithena/domain-kit';

import {
  INVITE_INSTRUCTION,
  ownRules,
  propose,
  readRules,
  type InviteRule,
  type Proposal,
} from '../../domain/assistant/invitation-plan.js';
import type { Asking } from '../person/person-access.js';
import { run } from '../person/service.js';
import { nameOf, type ScreenDeps } from '../screens/record.js';

/**
 * A plan for the new hires' invitations, from one sentence (the Inbox's
 * "Invite with Kithena"): who is sent theirs now, who on a day, who is left.
 *
 * The sentence is read as rules by the model, which is told the sentence and
 * today's date and never a hire; where no model is set up, or it does not
 * answer, People reads the sentence itself. The rules meet the hires here, as
 * the asker: the hires are the ones their Inbox asks them to set up. Nothing
 * is sent: HR reads the plan, changes it and confirms, and each invitation
 * then goes through `invitations.invite` like any other.
 */

/** How many hires one plan covers: what the Inbox lists. */
const MOST = 200;

export interface InvitationPlanView {
  /** How the sentence was read, for somebody checking the plan. */
  readonly rules: readonly InviteRule[];
  /** Who read it: the model, or People itself. */
  readonly readBy: 'model' | 'people';
  readonly hires: readonly (Proposal & {
    readonly name: string | null;
    readonly startsOn: string | null;
    /** How many required details their record still lacks. */
    readonly missing: number;
  })[];
}

const text = (v: unknown): string | null => (typeof v === 'string' && v.trim() !== '' ? v : null);

export async function invitationPlan(
  deps: ScreenDeps,
  asking: Asking,
  input: { readonly instruction: string; readonly personIds?: readonly string[] | undefined },
): Promise<Result<InvitationPlanView>> {
  const { invitations, preHires, assistant } = deps;
  if (invitations === undefined || preHires === undefined) {
    return err(failure('UNAVAILABLE', 'Inviting is not set up on this deployment'));
  }
  if (!asking.viewer.roles.has('hr')) {
    return err(failure('FORBIDDEN', 'Only HR invites a person to the company'));
  }
  const today = deps.clock.instant().slice(0, 10);
  const sentence = input.instruction.trim();

  // The sentence as rules: the model's reading where there is one, People's own otherwise.
  let rules: InviteRule[] | null = null;
  if (assistant !== undefined && sentence !== '') {
    const loaded = await run(deps.service, asking.tenantId, async (tx) => {
      await assistant.loadPolicies(tx, asking.tenantId);
      return ok(null);
    });
    if (!loaded.ok) return loaded;
    const completed = await assistant.complete(asking.tenantId, {
      instruction: `${INVITE_INSTRUCTION}\nToday is ${today}.`,
      context: { sentence },
    });
    rules = completed.ok ? readRules(completed.value) : null;
  }
  const readBy = rules === null ? 'people' : 'model';
  const read = rules ?? ownRules(sentence, today);

  return run(deps.service, asking.tenantId, async (tx) => {
    const asked = input.personIds === undefined ? null : new Set(input.personIds);
    const ids = (await preHires(tx, asking.tenantId, MOST)).filter(
      (id) => asked === null || asked.has(id),
    );
    const found = await deps.service.access.readMany(tx, { ...asking, personIds: ids });
    if (!found.ok) return found;
    const complete = await deps.service.access.completenessOf(tx, { ...asking, personIds: ids });
    const hires = [];
    // In the order the Inbox lists them: earliest start first.
    for (const id of ids) {
      const p = found.value.get(id);
      if (p === undefined || (await invitations.get(tx, asking.tenantId, id)) !== null) continue;
      hires.push({
        personId: id,
        name: nameOf(p.attributes),
        // Their first day as People says it of somebody not started yet.
        startsOn: p.startsOn ?? text(p.attributes['hire_date'])?.slice(0, 10) ?? null,
        email: text(p.attributes['work_email']) !== null,
        // ponytail: every required detail counts, a file among them, which the
        // task's own form does not hold the invitation back for. The plan only
        // proposes; HR can send to them anyway.
        missing: complete.ok ? (complete.value.get(id)?.missing.length ?? 0) : 0,
      });
    }
    const proposed = new Map(propose(hires, read, today).map((p) => [p.personId, p]));
    return ok({
      rules: read,
      readBy,
      hires: hires.flatMap((h) => {
        const p = proposed.get(h.personId);
        return p === undefined
          ? []
          : [{ ...p, name: h.name, startsOn: h.startsOn, missing: h.missing }];
      }),
    });
  });
}
