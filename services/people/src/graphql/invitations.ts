import type { InvitationPlanView } from '../application/assistant/invitation-plan.js';
import type { InvitationView } from '../application/person/invitations.js';
import type { PeopleBuilder, ViaRest } from './builder.js';

/**
 * A hire's invitation to the company's Kithena, over GraphQL: where it stands
 * for a work email, and sending it now or on a day. Each one REST route through
 * `viaRest`, so who may invite stays the application layer's.
 */
export function defineInvitations(builder: PeopleBuilder, viaRest: ViaRest): void {
  const Invitation = builder.objectRef<InvitationView>('PeopleInvitation').implement({
    description: 'Where a hire stands with their account at the company.',
    fields: (t) => ({
      personId: t.exposeID('personId'),
      status: t.exposeString('status', {
        description: 'The person’s state: pre_hire, onboarding…',
      }),
      state: t.exposeString('state', {
        description: 'not_invited, scheduled (kept for sendOn), invited or signed_up.',
      }),
      sendOn: t.exposeString('sendOn', { nullable: true }),
      sentAt: t.exposeString('sentAt', { nullable: true }),
    }),
  });

  const PlanRule = builder
    .objectRef<InvitationPlanView['rules'][number]>('PeopleInvitationRule')
    .implement({
      description: 'One rule a sentence was read as: who it is about, and when theirs goes.',
      fields: (t) => ({
        who: t.string({
          description: 'everyone, starting_within, starting_after or no_start_date.',
          resolve: (r) => r.who ?? 'everyone',
        }),
        withinDays: t.int({ nullable: true, resolve: (r) => r.withinDays ?? null }),
        when: t.exposeString('when', { description: 'now, before_start, on or skip.' }),
        daysBefore: t.int({ nullable: true, resolve: (r) => r.daysBefore ?? null }),
        date: t.string({ nullable: true, resolve: (r) => r.date ?? null }),
      }),
    });
  const PlanHire = builder
    .objectRef<InvitationPlanView['hires'][number]>('PeopleInvitationProposal')
    .implement({
      description: 'What the plan proposes for one hire.',
      fields: (t) => ({
        personId: t.exposeID('personId'),
        name: t.exposeString('name', { nullable: true }),
        startsOn: t.exposeString('startsOn', { nullable: true }),
        missing: t.exposeInt('missing', {
          description: 'How many required details their record still lacks.',
        }),
        send: t.exposeString('send', { description: 'now, on (sendOn) or skip.' }),
        sendOn: t.exposeString('sendOn', { nullable: true }),
        why: t.exposeString('why', {
          description: 'rule, day_passed, no_email, missing_details, no_start_date or no_rule.',
        }),
      }),
    });
  const Plan = builder.objectRef<InvitationPlanView>('PeopleInvitationPlan').implement({
    description:
      'When the new hires’ invitations go, from one sentence: a proposal to read, change and confirm. Nothing is sent.',
    fields: (t) => ({
      rules: t.field({ type: [PlanRule], resolve: (p) => [...p.rules] }),
      readBy: t.exposeString('readBy', {
        description: 'Who read the sentence: model, or people (People’s own reading).',
      }),
      hires: t.field({ type: [PlanHire], resolve: (p) => [...p.hires] }),
    }),
  });

  builder.queryFields((t) => ({
    invitationPlan: t.field({
      type: Plan,
      description:
        'A plan for the invitations of the hires waiting to be set up, from one sentence. The model sees the sentence and today’s date only. HR only.',
      args: {
        instruction: t.arg.string({ required: true }),
        personIds: t.arg.idList(),
      },
      resolve: (_root, args, ctx) =>
        viaRest<InvitationPlanView>(ctx, 'POST', '/v1/invitations/plan', {
          body: {
            instruction: args.instruction,
            ...(args.personIds == null ? {} : { personIds: args.personIds }),
          },
        }),
    }),
    personInvitation: t.field({
      type: Invitation,
      nullable: true,
      description:
        'The invitation of the person holding this work email; null for nobody. HR only.',
      args: { email: t.arg.string({ required: true }) },
      resolve: async (_root, args, ctx) =>
        (
          await viaRest<{ invitation: InvitationView | null }>(
            ctx,
            'GET',
            `/v1/invitations?email=${encodeURIComponent(args.email)}`,
          )
        ).invitation,
    }),
  }));

  builder.mutationFields((t) => ({
    invitePerson: t.field({
      type: Invitation,
      description:
        'Invite a hire to the company: now, or on sendOn (their calendar), with the sign-up page filled in from their record. HR only.',
      args: {
        personId: t.arg.id({ required: true }),
        sendOn: t.arg.string(),
        idempotencyKey: t.arg.string({ required: true }),
      },
      resolve: async (_root, args, ctx) =>
        (
          await viaRest<{ invitation: InvitationView }>(
            ctx,
            'POST',
            `/v1/people/${args.personId}/invitation`,
            { body: { sendOn: args.sendOn ?? null }, key: args.idempotencyKey },
          )
        ).invitation,
    }),
  }));
}
