import { Alert, KeyValues } from '@reach/ui';
import { useState, type JSX } from 'react';

import { t } from './i18n';
import {
  Amount,
  AmountField,
  Ask,
  DayField,
  Pick,
  PickOrAdd,
  REASONS,
  Score,
  TextField,
  basisLabel,
  majorText,
  minorOf,
  reasonLabel,
  type Acting,
} from './shared';
import type { Component, ProposalAct, SheetRow } from './types';

/**
 * A proposal for somebody's pay, written the same way in a cycle and outside
 * one (PRD §7): the new base pay as an amount or an increase, a new grade, a
 * one-time award, and why. A cycle has its own day; a request names one.
 */

const NO_AWARD = 'none';

/** An increase on `from`, two places: what the service will say it is. */
const pctOf = (from: number, to: number): string => (((to - from) / from) * 100).toFixed(2);

export function ProposalDialog({
  row,
  cycleId,
  awards,
  grades,
  today,
  acting,
  onClose,
}: {
  readonly row: Pick<
    SheetRow,
    | 'personId'
    | 'name'
    | 'currency'
    | 'basis'
    | 'amountMinor'
    | 'grade'
    | 'rating'
    | 'range'
    | 'proposal'
    | 'compa'
  >;
  /** Null: a request outside a cycle. */
  readonly cycleId: string | null;
  readonly awards: readonly Component[];
  readonly grades: readonly string[];
  readonly today: string;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const was = row.proposal;
  const currency = row.currency ?? 'EUR';
  const now = row.amountMinor ?? 0;
  const [amount, setAmount] = useState(was === null ? '' : majorText(was.amountMinor, currency));
  const [pct, setPct] = useState(was?.pct ?? '');
  const [reason, setReason] = useState<string>(was?.reason ?? 'merit');
  const [grade, setGrade] = useState<string | null>(was?.grade ?? null);
  const [award, setAward] = useState(was?.awardTypeKey ?? NO_AWARD);
  const [awardAmount, setAwardAmount] = useState(
    was?.awardMinor == null ? '' : majorText(was.awardMinor, currency),
  );
  const [from, setFrom] = useState<string | null>(was?.effectiveFrom ?? today);
  const [note, setNote] = useState(was?.note ?? '');
  const minor = minorOf(amount, currency);
  const awardMinor = award === NO_AWARD ? null : minorOf(awardAmount, currency);
  const ok =
    minor !== null &&
    minor > 0 &&
    (award === NO_AWARD || (awardMinor !== null && awardMinor > 0)) &&
    (cycleId !== null || from !== null);
  const send = (submit: boolean): void => {
    const input = {
      personId: row.personId,
      amountMinor: minor,
      grade: grade === null || grade === row.grade ? null : grade,
      awardMinor,
      awardTypeKey: award === NO_AWARD ? null : award,
      reason,
      note: note.trim() === '' ? null : note.trim(),
      effectiveFrom: cycleId === null ? from : null,
      submit,
    };
    if (cycleId === null) acting.run('RequestCompensationChange', { input }, onClose);
    else acting.run('ProposeCompensation', { id: cycleId, input }, onClose);
  };
  return (
    <Ask
      open
      wide
      onClose={onClose}
      title={
        cycleId === null
          ? t('proposal.request_title', 'Ask for a change to {{name}}’s pay', { name: row.name })
          : t('proposal.title', 'Propose {{name}}’s pay', { name: row.name })
      }
      description={
        cycleId === null
          ? t(
              'proposal.request_description',
              'It goes up the management chain, then to the people who run compensation. Pay changes when they approve it.',
            )
          : t(
              'proposal.description',
              'Saved as a draft until you submit it. Submitted, it waits for whoever is above you.',
            )
      }
      confirm={t('proposal.submit', 'Submit')}
      second={{
        label: t('proposal.save_draft', 'Save as a draft'),
        onSelect: () => {
          send(false);
        },
      }}
      pending={acting.pending}
      error={acting.error}
      disabled={!ok}
      onConfirm={() => {
        send(true);
      }}
    >
      <KeyValues
        layout="aligned"
        items={[
          {
            label: t('proposal.now', 'Pay now'),
            value:
              row.amountMinor === null || row.basis === null ? (
                '—'
              ) : (
                <span>
                  <Amount minor={row.amountMinor} currency={currency} /> {basisLabel(row.basis)}
                </span>
              ),
          },
          { label: t('proposal.score', 'Performance score'), value: <Score rating={row.rating} /> },
          { label: t('proposal.compa', 'Compa-ratio'), value: row.compa ?? '—' },
          ...(row.range === null
            ? []
            : [
                {
                  label: t('proposal.guideline', 'Guideline'),
                  value: t('proposal.guideline_range', '{{min}}% to {{max}}%', {
                    min: row.range.min,
                    max: row.range.max,
                  }),
                },
              ]),
        ]}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <AmountField
          label={
            row.basis === null
              ? t('proposal.new_pay', 'New pay')
              : t('proposal.new_pay_per', 'New pay, {{per}}', { per: basisLabel(row.basis) })
          }
          value={amount}
          currency={currency}
          invalid={amount !== '' && (minor === null || minor <= 0)}
          onChange={(v) => {
            setAmount(v);
            const typed = minorOf(v, currency);
            setPct(typed === null || now <= 0 ? '' : pctOf(now, typed));
          }}
        />
        <TextField
          label={t('proposal.increase', 'Increase')}
          value={pct}
          inputMode="decimal"
          endAdornment="%"
          onChange={(v) => {
            setPct(v);
            const n = Number(v.replace(',', '.'));
            if (v.trim() !== '' && Number.isFinite(n) && now > 0)
              setAmount(majorText(Math.round(now * (1 + n / 100)), currency));
          }}
        />
      </div>
      <Pick
        label={t('proposal.reason', 'Reason')}
        value={reason}
        onChange={setReason}
        options={REASONS.filter((r) => r !== 'hire').map((r) => ({
          value: r,
          label: reasonLabel(r),
        }))}
      />
      <PickOrAdd
        label={
          row.grade === null
            ? t('proposal.new_grade', 'New grade')
            : t('proposal.new_grade_from', 'New grade (now {{grade}})', { grade: row.grade })
        }
        value={grade}
        onChange={setGrade}
        options={grades}
      />
      {awards.length === 0 ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <Pick
            label={t('proposal.award', 'One-time award')}
            value={award}
            onChange={setAward}
            options={[
              { value: NO_AWARD, label: t('proposal.no_award', 'None') },
              ...awards.map((a) => ({ value: a.key, label: a.name })),
            ]}
          />
          {award === NO_AWARD ? null : (
            <AmountField
              label={t('proposal.award_amount', 'Award amount')}
              value={awardAmount}
              currency={currency}
              invalid={awardAmount !== '' && (awardMinor === null || awardMinor <= 0)}
              onChange={setAwardAmount}
            />
          )}
        </div>
      )}
      {cycleId === null ? (
        <DayField label={t('proposal.from', 'Takes effect on')} value={from} onChange={setFrom} />
      ) : null}
      <TextField
        label={t('proposal.note', 'Note')}
        value={note}
        onChange={setNote}
        description={
          cycleId === null
            ? t('proposal.note_request', 'Why now, outside a review. A request needs one.')
            : t(
                'proposal.note_hint',
                'Needed for an increase outside the guideline, and for a decrease.',
              )
        }
      />
      {was?.state === 'returned' && was.trail.at(-1)?.note != null ? (
        <Alert tone="warning" title={t('proposal.sent_back', 'Sent back')}>
          {was.trail.at(-1)?.note}
        </Alert>
      ) : null}
    </Ask>
  );
}

/** Sending a proposal back says why: the note is what its author reads. */
export function ReturnDialog({
  id,
  name,
  acting,
  onClose,
}: {
  readonly id: string;
  readonly name: string;
  readonly acting: Acting;
  readonly onClose: () => void;
}): JSX.Element {
  const [note, setNote] = useState('');
  return (
    <Ask
      open
      onClose={onClose}
      title={t('proposal.return_title', 'Send {{name}}’s proposal back', { name })}
      description={t(
        'proposal.return_description',
        'Whoever proposed it changes it and submits it again.',
      )}
      confirm={t('proposal.return', 'Send back')}
      pending={acting.pending}
      error={acting.error}
      disabled={note.trim() === ''}
      onConfirm={() => {
        acting.run(
          'ActOnCompensationProposal',
          { id, input: { act: 'return', note: note.trim() } },
          onClose,
        );
      }}
    >
      <TextField
        label={t('proposal.return_why', 'What to change')}
        value={note}
        onChange={setNote}
      />
    </Ask>
  );
}

export function actLabel(act: ProposalAct): string {
  switch (act) {
    case 'edit':
      return t('proposal.act_edit', 'Change');
    case 'submit':
      return t('proposal.act_submit', 'Submit');
    case 'approve':
      return t('proposal.act_approve', 'Approve');
    case 'return':
      return t('proposal.act_return', 'Send back');
    case 'withdraw':
      return t('proposal.act_withdraw', 'Withdraw');
  }
}

/** What a row's menu offers for its proposal, each wired to what it does. */
export function proposalActions(
  row: SheetRow,
  acting: Acting,
  open: (kind: 'edit' | 'return', row: SheetRow) => void,
): { id: string; label: string; destructive?: boolean; onSelect: () => void }[] {
  const p = row.proposal;
  if (p === null) return [];
  return row.acts.map((act) => ({
    id: act,
    label: actLabel(act),
    ...(act === 'withdraw' ? { destructive: true } : {}),
    onSelect: () => {
      if (act === 'edit' || act === 'return') open(act, row);
      else acting.run('ActOnCompensationProposal', { id: p.id, input: { act, note: null } });
    },
  }));
}
