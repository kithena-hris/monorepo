import type { Words } from '@kithena/domain-kit';

import type { Band, BasePay, Reason } from './pay.js';
import type { Row } from './table.js';

/**
 * Compensation as the tables a file holds (PRD §8, CMP-018): a row a person,
 * a row a change, a row a band, a row a proposal. Pure: the same rows whether
 * a CSV or a workbook carries them.
 */

/** Money is a decimal text, never a float: a writer decides how a file shows it. */
export type Cell = string | number | null | { readonly money: string };

export interface Table {
  readonly name: string;
  /** The first row is the header. */
  readonly rows: readonly (readonly Cell[])[];
  /** Cells a workbook fills yellow, as `row:column` from 0: a proposal outside its guideline. */
  readonly marked?: ReadonlySet<string>;
}

const places = new Map<string, number>();
/** How many decimal places a currency keeps: 2 for most, 0 for yen, 3 for dinars. */
function exponent(currency: string): number {
  let n = places.get(currency);
  if (n === undefined) {
    try {
      n =
        new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
          .maximumFractionDigits ?? 2;
    } catch {
      n = 2;
    }
    places.set(currency, n);
  }
  return n;
}

/** Minor units as a decimal text in the currency's own places: `123456` is `1234.56`. */
export function major(minor: number, currency: string): string {
  const n = exponent(currency);
  const digits = String(Math.abs(Math.trunc(minor))).padStart(n + 1, '0');
  const whole = n === 0 ? digits : `${digits.slice(0, -n)}.${digits.slice(-n)}`;
  return minor < 0 ? `-${whole}` : whole;
}

/** A typed amount in a currency's minor units, for an import: the inverse of `major`. */
export const placesOf = exponent;

const money = (minor: number | null, currency: string | null): Cell =>
  minor === null || currency === null ? null : { money: major(minor, currency) };

const who = (t: Words): Cell[] => [
  t('export.person', 'Person'),
  t('export.department', 'Department'),
  t('export.location', 'Location'),
  t('export.entity', 'Legal entity'),
  t('export.manager', 'Manager'),
  t('export.grade', 'Grade'),
];
const whoOf = (r: Row): Cell[] => [r.name, r.department, r.location, r.entity, r.manager, r.grade];

export const basisWord = (t: Words, basis: string | null): string | null =>
  basis === null
    ? null
    : basis === 'year'
      ? t('export.per_year', 'Year')
      : basis === 'month'
        ? t('export.per_month', 'Month')
        : t('export.per_hour', 'Hour');

const REASON: Readonly<Record<Reason, string>> = {
  hire: 'Hire',
  merit: 'Merit',
  promotion: 'Promotion',
  market: 'Market adjustment',
  correction: 'Correction',
  other: 'Other',
};
export const reasonWord = (t: Words, reason: Reason): string =>
  t(`reasons.${reason}`, REASON[reason]);

/** Everybody as the people list shows them. */
export function peopleTable(rows: readonly Row[], t: Words): Table {
  return {
    name: t('export.people', 'People'),
    rows: [
      [
        ...who(t),
        t('export.currency', 'Currency'),
        t('export.base', 'Base pay'),
        t('export.per', 'Per'),
        t('export.year', 'A year'),
        t('export.target', 'Target cash'),
        t('export.band_min', 'Band minimum'),
        t('export.band_mid', 'Band midpoint'),
        t('export.band_max', 'Band maximum'),
        t('export.compa', 'Compa-ratio'),
        t('export.range', 'Position in band (%)'),
        t('export.score', 'Performance score'),
        t('export.since', 'In force since'),
        t('export.last_change', 'Last change (%)'),
      ],
      ...rows.map((r) => [
        ...whoOf(r),
        r.currency,
        money(r.amountMinor, r.currency),
        basisWord(t, r.basis),
        money(r.yearMinor, r.currency),
        money(r.targetMinor, r.currency),
        money(r.band?.minMinor ?? null, r.currency),
        money(r.band?.midMinor ?? null, r.currency),
        money(r.band?.maxMinor ?? null, r.currency),
        r.compa,
        r.rangePct,
        r.rating?.score ?? null,
        r.since,
        r.lastChange?.pct ?? null,
      ]),
    ],
  };
}

/** Every change to anybody's base pay, newest first within a person. */
export function historyTable(
  people: readonly { readonly row: Row; readonly pay: readonly BasePay[] }[],
  t: Words,
): Table {
  return {
    name: t('export.history', 'Pay history'),
    rows: [
      [
        ...who(t),
        t('export.effective', 'Effective from'),
        t('export.currency', 'Currency'),
        t('export.base', 'Base pay'),
        t('export.per', 'Per'),
        t('export.reason', 'Reason'),
        t('export.note', 'Note'),
        t('export.corrected', 'Corrected since'),
        t('export.recorded', 'Recorded'),
      ],
      ...people.flatMap(({ row, pay }) => {
        const replaced = new Set(pay.map((p) => p.supersedes));
        return [...pay]
          .sort(
            (a, b) => b.effectiveFrom.localeCompare(a.effectiveFrom) || b.at.localeCompare(a.at),
          )
          .map((p): Cell[] => [
            ...whoOf(row),
            p.effectiveFrom,
            p.currency,
            money(p.amountMinor, p.currency),
            basisWord(t, p.basis),
            reasonWord(t, p.reason),
            p.note,
            replaced.has(p.id) ? t('export.yes', 'Yes') : null,
            p.at.slice(0, 10),
          ]);
      }),
    ],
  };
}

export function bandsTable(
  bands: readonly (Band & { readonly people: number })[],
  t: Words,
): Table {
  return {
    name: t('export.bands', 'Pay bands'),
    rows: [
      [
        t('export.grade', 'Grade'),
        t('export.location', 'Location'),
        t('export.currency', 'Currency'),
        t('export.band_min', 'Band minimum'),
        t('export.band_mid', 'Band midpoint'),
        t('export.band_max', 'Band maximum'),
        t('export.effective', 'Effective from'),
        t('export.people_in', 'People'),
      ],
      ...bands.map((b): Cell[] => [
        b.grade,
        b.location,
        b.currency,
        money(b.minMinor, b.currency),
        money(b.midMinor, b.currency),
        money(b.maxMinor, b.currency),
        b.effectiveFrom,
        b.people,
      ]),
    ],
  };
}

/** One person of a cycle's worksheet, as a file reads it. */
export interface SheetLine {
  readonly row: Row;
  readonly currency: string;
  readonly yearMinor: number | null;
  readonly score: string | null;
  readonly range: { readonly min: string; readonly max: string } | null;
  readonly proposal: {
    readonly yearMinor: number | null;
    readonly pct: string | null;
    readonly grade: string | null;
    readonly awardMinor: number | null;
    readonly state: string;
    readonly note: string | null;
    readonly flagged: boolean;
  } | null;
}

/** A cycle's worksheet; a proposal outside its guideline or its band is filled yellow. */
export function worksheetTable(lines: readonly SheetLine[], t: Words): Table {
  const head = who(t);
  const marked = new Set<string>();
  lines.forEach((l, i) => {
    if (l.proposal?.flagged !== true) return;
    marked.add(`${String(i + 1)}:0`);
    marked.add(`${String(i + 1)}:${String(head.length + 5)}`);
    marked.add(`${String(i + 1)}:${String(head.length + 6)}`);
  });
  return {
    name: t('export.worksheet', 'Worksheet'),
    marked,
    rows: [
      [
        ...head,
        t('export.currency', 'Currency'),
        t('export.year', 'A year'),
        t('export.score', 'Performance score'),
        t('export.guide_min', 'Guideline from (%)'),
        t('export.guide_max', 'Guideline to (%)'),
        t('export.proposed', 'Proposed, a year'),
        t('export.increase', 'Increase (%)'),
        t('export.new_grade', 'New grade'),
        t('export.award', 'One-time award'),
        t('export.state', 'State'),
        t('export.note', 'Note'),
      ],
      ...lines.map((l): Cell[] => [
        ...whoOf(l.row),
        l.currency,
        money(l.yearMinor, l.currency),
        l.score,
        l.range?.min ?? null,
        l.range?.max ?? null,
        money(l.proposal?.yearMinor ?? null, l.currency),
        l.proposal?.pct ?? null,
        l.proposal?.grade ?? null,
        money(l.proposal?.awardMinor ?? null, l.currency),
        l.proposal === null ? null : t(`proposal_states.${l.proposal.state}`, l.proposal.state),
        l.proposal?.note ?? null,
      ]),
    ],
  };
}
