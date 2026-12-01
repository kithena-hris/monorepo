'use client';

import {
  Alert,
  AssistantActivity,
  AssistantLabel,
  Avatar,
  Badge,
  Button,
  Chip,
  ChipRow,
  DatePicker,
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  icons,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@reach/ui';
import { dateFormat } from '@reach/ui/intl';
import { useEffect, useRef, useState, type JSX } from 'react';

import {
  planInvitations,
  type InvitePlan,
  type InviteProposal,
  type InviteRule,
} from '../../app/(app)/inbox/actions';
import { dayIn } from '../../lib/inbox/plain';
import { t } from '../../lib/t';

/**
 * Invite with Kithena: the hires waiting for their invitation, and when each
 * one's goes. A sentence says how ("now for whoever starts within two weeks,
 * the rest a week before their first day"); People reads it and proposes, hire
 * by hire, and the proposal is a table to check and change, never a thing
 * done. Nothing is sent until the button at its foot is pressed, and that
 * button says how many go now and how many are kept for a day.
 */

/** One invitation to send: now (`sendOn` null), or kept for its day. */
export interface Invite {
  readonly personId: string;
  readonly name: string | null;
  readonly sendOn: string | null;
}

type Row = InviteProposal;

const DAY = dateFormat({ day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const day = (iso: string): string => DAY.format(new Date(`${iso}T12:00:00Z`));

const DAY_MS = 86_400_000;
const plus = (iso: string, days: number): string =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** Ways to say it, for whoever would rather pick than type. */
const SUGGESTIONS = (): readonly string[] => [
  t('components.inbox.invite-dialog.suggest_now', 'Send them all now'),
  t(
    'components.inbox.invite-dialog.suggest_week_before',
    'Send each one a week before their first day',
  ),
  t(
    'components.inbox.invite-dialog.suggest_split',
    'Now for whoever starts within 2 weeks, the rest 2 weeks before their first day',
  ),
];

/** A rule as the plan read it, in words: who, then when. */
function ruleWords(rule: InviteRule, first: boolean): string {
  const days = rule.withinDays ?? 0;
  const who =
    rule.who === 'starting_within'
      ? t(
          'components.inbox.invite-dialog.who_starting_within',
          { one: 'Starting within {{count}} day', other: 'Starting within {{count}} days' },
          { count: days },
        )
      : rule.who === 'starting_after'
        ? t(
            'components.inbox.invite-dialog.who_starting_after',
            {
              one: 'Starting more than {{count}} day from now',
              other: 'Starting more than {{count}} days from now',
            },
            { count: days },
          )
        : rule.who === 'no_start_date'
          ? t('components.inbox.invite-dialog.who_no_start_date', 'No first day set')
          : first
            ? t('components.inbox.invite-dialog.who_everyone', 'Everyone')
            : t('components.inbox.invite-dialog.who_everyone_else', 'Everyone else');
  const before = rule.daysBefore ?? 7;
  const when =
    rule.when === 'now'
      ? t('components.inbox.invite-dialog.when_now', 'now')
      : rule.when === 'skip'
        ? t('components.inbox.invite-dialog.when_skip', 'not sent')
        : rule.when === 'on'
          ? t('components.inbox.invite-dialog.when_on', 'on {{date}}', {
              date: rule.date === null ? '' : day(rule.date),
            })
          : before === 0
            ? t('components.inbox.invite-dialog.when_first_day', 'on their first day')
            : t(
                'components.inbox.invite-dialog.when_before',
                {
                  one: '{{count}} day before their first day',
                  other: '{{count}} days before their first day',
                },
                { count: before },
              );
  return t('components.inbox.invite-dialog.rule', '{{who}}: {{when}}', { who, when });
}

/** Why a hire is proposed what they are, where a rule alone does not say it. */
function whyWords(row: Row): string | null {
  switch (row.why) {
    case 'day_passed':
      return row.send === 'now'
        ? t(
            'components.inbox.invite-dialog.why_day_passed',
            'The day asked for has passed, so it goes now',
          )
        : null;
    case 'no_email':
      return t('components.inbox.invite-dialog.why_no_email', 'No email to send it to');
    case 'no_start_date':
      return t('components.inbox.invite-dialog.why_no_start_date', 'No first day to count from');
    case 'no_rule':
      return t('components.inbox.invite-dialog.why_no_rule', 'Not covered by what you asked');
    default:
      return null;
  }
}

export function InviteDialog({
  personIds,
  now,
  zone,
  onClose,
  onSend,
}: {
  /** The hires to plan for; null for every hire waiting. */
  readonly personIds: readonly string[] | null;
  readonly now: string;
  readonly zone: string;
  readonly onClose: () => void;
  /** Confirmed: these go, the dialog is closed, and the page says how it goes. */
  readonly onSend: (invites: readonly Invite[]) => void;
}): JSX.Element {
  const today = dayIn(now, zone);
  const tomorrow = plus(today, 1);
  const [sentence, setSentence] = useState('');
  const [plan, setPlan] = useState<InvitePlan | null>(null);
  const [rows, setRows] = useState<readonly Row[]>([]);
  const [planning, setPlanning] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // Only the newest reading is kept: an earlier one that answers late is dropped.
  const asked = useRef(0);

  const read = (instruction: string): void => {
    const mine = ++asked.current;
    setPlanning(true);
    setError(null);
    void planInvitations(instruction, personIds)
      .catch(() => ({
        ok: false as const,
        message: t(
          'components.inbox.invite-dialog.could_not_plan',
          'Kithena could not plan these just now. Try again in a moment.',
        ),
      }))
      .then((answer) => {
        if (mine !== asked.current) return;
        setPlanning(false);
        if (!answer.ok) {
          setError(answer.message);
          return;
        }
        setPlan(answer.plan);
        setRows(answer.plan.hires);
      });
  };
  // On opening: the plain plan, everyone who is ready now.
  useEffect(() => {
    read('');
    // Once, for the hires it was opened with.
  }, []);

  const change = (personId: string, to: Partial<Pick<Row, 'send' | 'sendOn'>>): void => {
    setRows((was) => was.map((r) => (r.personId === personId ? { ...r, ...to } : r)));
  };
  const going = rows.filter((r) => r.send !== 'skip');
  const nowCount = going.filter((r) => r.send === 'now').length;
  const laterCount = going.length - nowCount;
  const left = rows.length - going.length;

  // What Kithena is doing while the plan is on its way: said at the dialog's foot.
  const working =
    plan === null
      ? t('components.inbox.invite-dialog.reading_who_is_waiting', 'Reading who is waiting')
      : t('components.inbox.invite-dialog.planning_the_invitations', 'Planning the invitations');

  const SEND_LABEL = {
    now: t('components.inbox.invite-dialog.send_now', 'Now'),
    on: t('components.inbox.invite-dialog.send_on_a_day', 'On a day'),
    skip: t('components.inbox.invite-dialog.do_not_send', 'Do not send'),
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-w-200">
        <DialogHeader>
          <DialogTitle>
            {t('components.inbox.invite-dialog.invite_new_hires', 'Invite new hires')}
          </DialogTitle>
          <DialogDescription>
            {t(
              'components.inbox.invite-dialog.say_when_each_goes',
              'Say when each invitation should go, and check what Kithena proposes. Nothing is sent until you confirm.',
            )}
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="flex flex-col gap-4">
          <form
            className="flex flex-col gap-2.5"
            onSubmit={(event) => {
              event.preventDefault();
              read(sentence);
            }}
          >
            <div className="flex items-center gap-2">
              <Input
                className="flex-1"
                aria-label={t(
                  'components.inbox.invite-dialog.when_should_they_go',
                  'When should they go?',
                )}
                placeholder={t(
                  'components.inbox.invite-dialog.placeholder',
                  'Now for whoever starts this month, the rest a week before their first day',
                )}
                value={sentence}
                maxLength={500}
                onChange={(event) => {
                  setSentence(event.target.value);
                }}
              />
              <Button
                type="submit"
                startIcon={<icons.assistant aria-hidden />}
                loading={planning && plan !== null}
              >
                {t('components.inbox.invite-dialog.plan', 'Plan')}
              </Button>
            </div>
            <ChipRow>
              {SUGGESTIONS().map((s) => (
                <Chip
                  key={s}
                  type="button"
                  onClick={() => {
                    setSentence(s);
                    read(s);
                  }}
                >
                  {s}
                </Chip>
              ))}
            </ChipRow>
          </form>
          {error === null ? null : (
            <Alert
              tone="danger"
              title={t('components.inbox.invite-dialog.that_did_not_work', 'That did not work')}
            >
              {error}
            </Alert>
          )}
          {plan === null ? (
            // Room for the plan; Kithena says it is reading at the dialog's foot.
            planning ? (
              <div className="min-h-32" />
            ) : null
          ) : rows.length === 0 ? (
            <Alert
              tone="info"
              title={t('components.inbox.invite-dialog.nobody_is_waiting', 'Nobody is waiting')}
            >
              {t(
                'components.inbox.invite-dialog.every_hire_has_theirs',
                'Every hire has their invitation sent or scheduled.',
              )}
            </Alert>
          ) : (
            <>
              <ChipRow
                label={
                  <AssistantLabel>
                    {t('components.inbox.invite-dialog.understood_as', 'Understood as')}
                  </AssistantLabel>
                }
              >
                {plan.rules.map((rule, i) => {
                  const words = ruleWords(rule, i === 0);
                  return <Chip key={`${String(i)}:${words}`}>{words}</Chip>;
                })}
              </ChipRow>
              <Table aria-busy={planning}>
                <TableHeader>
                  <TableRow>
                    <TableHead>{t('components.inbox.invite-dialog.hire', 'Hire')}</TableHead>
                    <TableHead>
                      {t('components.inbox.invite-dialog.first_day', 'First day')}
                    </TableHead>
                    <TableHead>
                      {t('components.inbox.invite-dialog.invitation', 'Invitation')}
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => {
                    const name = row.name ?? t('components.inbox.invite-dialog.someone', 'Someone');
                    const why = whyWords(row);
                    return (
                      <TableRow key={row.personId}>
                        <TableCell>
                          <span className="flex items-center gap-2.5">
                            <Avatar name={name} size="sm" />
                            <span className="flex min-w-0 flex-col">
                              <span className="truncate font-medium text-fg">{name}</span>
                              {row.missing > 0 ? (
                                <Badge size="sm" tone="warning" className="self-start">
                                  {t(
                                    'components.inbox.invite-dialog.details_missing',
                                    {
                                      one: '{{count}} detail missing',
                                      other: '{{count}} details missing',
                                    },
                                    { count: row.missing },
                                  )}
                                </Badge>
                              ) : null}
                            </span>
                          </span>
                        </TableCell>
                        <TableCell className="whitespace-nowrap text-fg-muted">
                          {row.startsOn === null
                            ? t('components.inbox.invite-dialog.not_set', 'Not set')
                            : day(row.startsOn)}
                        </TableCell>
                        <TableCell>
                          <span className="flex flex-col gap-1.5">
                            <span className="flex flex-wrap items-center gap-2">
                              <Select
                                value={row.send}
                                disabled={row.why === 'no_email'}
                                onValueChange={(v) => {
                                  const send = v as Row['send'];
                                  change(row.personId, {
                                    send,
                                    sendOn: send === 'on' ? (row.sendOn ?? tomorrow) : null,
                                  });
                                }}
                              >
                                <SelectTrigger
                                  className="w-36"
                                  aria-label={t(
                                    'components.inbox.invite-dialog.when_for',
                                    'When {{name}}’s goes',
                                    { name },
                                  )}
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent>
                                  <SelectItem value="now">{SEND_LABEL.now}</SelectItem>
                                  <SelectItem value="on">{SEND_LABEL.on}</SelectItem>
                                  <SelectItem value="skip">{SEND_LABEL.skip}</SelectItem>
                                </SelectContent>
                              </Select>
                              {row.send === 'on' ? (
                                <DatePicker
                                  className="w-44"
                                  label={t(
                                    'components.inbox.invite-dialog.day_for',
                                    'The day {{name}}’s goes',
                                    { name },
                                  )}
                                  value={row.sendOn}
                                  min={tomorrow}
                                  onChange={(d) => {
                                    change(row.personId, { sendOn: d ?? tomorrow });
                                  }}
                                />
                              ) : null}
                            </span>
                            {why === null ? null : (
                              <span className="text-xs text-fg-muted">{why}</span>
                            )}
                          </span>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </>
          )}
        </DialogBody>
        {/* Kithena at work on the plan: its wave along the dialog's foot, the words in the footer. */}
        {planning ? <AssistantActivity contained label={working} /> : null}
        <DialogFooter className="relative z-10 items-center">
          <span className="me-auto text-sm text-fg-muted">
            {planning ? (
              <AssistantLabel aria-hidden className="text-sm">
                {working}
              </AssistantLabel>
            ) : plan === null ? null : (
              t(
                'components.inbox.invite-dialog.summary',
                '{{now}} now · {{later}} scheduled · {{left}} not sent',
                { now: String(nowCount), later: String(laterCount), left: String(left) },
              )
            )}
          </span>
          <Button onClick={onClose}>{t('components.inbox.invite-dialog.cancel', 'Cancel')}</Button>
          <Button
            variant="primary"
            startIcon={<icons.email aria-hidden />}
            disabled={going.length === 0 || planning}
            onClick={() => {
              onSend(
                going.map((r) => ({
                  personId: r.personId,
                  name: r.name,
                  sendOn: r.send === 'on' ? (r.sendOn ?? tomorrow) : null,
                })),
              );
            }}
          >
            {laterCount === 0
              ? t(
                  'components.inbox.invite-dialog.send_count',
                  { one: 'Send {{count}} invitation', other: 'Send {{count}} invitations' },
                  { count: nowCount },
                )
              : nowCount === 0
                ? t(
                    'components.inbox.invite-dialog.schedule_count',
                    {
                      one: 'Schedule {{count}} invitation',
                      other: 'Schedule {{count}} invitations',
                    },
                    { count: laterCount },
                  )
                : t(
                    'components.inbox.invite-dialog.send_and_schedule',
                    'Send {{now}} and schedule {{later}}',
                    { now: String(nowCount), later: String(laterCount) },
                  )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
