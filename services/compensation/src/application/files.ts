import { err, ok, type Result } from '@kithena/domain-kit';

import {
  bandsTable,
  historyTable,
  peopleTable,
  placesOf,
  worksheetTable,
  type Table,
} from '../domain/export.js';
import { REASONS, ratingsInForce, type Band, type Basis, type Reason } from '../domain/pay.js';
import { inView, matches, sortRows } from '../domain/table.js';
import { activity, invalid, office, type Ctx } from './context.js';
import { minorOf, parseCsv } from './csv.js';
import { narrowedSheet, type SheetQuery } from './cycles.js';
import { paid, payProblem, ratingFrom, visible, type PayInput, type Query } from './people.js';
import type { Employee } from './ports.js';
import { t } from './reader-words.js';
import { bandProblem, bandsWithPeople } from './settings.js';
import { csvOf, XLSX_TYPE, xlsxOf, type CsvStyle } from './sheet.js';
import { worldOf } from './world.js';

/**
 * Compensation in and out as files (CMP-022, CMP-027; PRD §8): pay, bands and
 * scores read from a CSV, and the people list, the history, the bands and a
 * cycle's worksheet written as a CSV or a workbook.
 */

/** What a write answers with when its answer is a file: the browser saves it. */
export interface FileAnswer {
  readonly filename: string;
  readonly base64: string;
  readonly mediaType: string;
}

export type Format = 'csv' | 'xlsx';

const file = (stem: string, tables: readonly Table[], format: Format, csv: CsvStyle): FileAnswer =>
  format === 'xlsx'
    ? {
        filename: `${stem}.xlsx`,
        base64: Buffer.from(xlsxOf(tables)).toString('base64'),
        mediaType: XLSX_TYPE,
      }
    : {
        filename: `${stem}.csv`,
        base64: Buffer.from(csvOf(tables[0]?.rows ?? [], csv)).toString('base64'),
        mediaType: 'text/csv; charset=utf-8',
      };

// ────────────────────────────────────────────────────────────────── exports

export interface ExportRequest {
  readonly format: Format;
  /** Null: as the company's settings say. */
  readonly csv: CsvStyle | null;
}

const said = async (ctx: Ctx, what: string, format: Format, count: number): Promise<void> =>
  activity(ctx, {
    action: `Exported ${what}`,
    detail: `${format.toUpperCase()}, ${String(count)} ${count === 1 ? 'row' : 'rows'}`,
    subjectKind: 'export',
    subjectId: 'all',
    subjectLabel: null,
  });

/** The people list as the screen has it narrowed; a workbook carries the history too. */
export async function exportPeople(
  ctx: Ctx,
  request: ExportRequest & Query & { readonly layout: 'people' | 'history' },
): Promise<Result<FileAnswer>> {
  const w = await worldOf(ctx);
  const shown = sortRows(
    visible(ctx, w).filter(
      (r) =>
        inView(r, request.view, ctx.today) &&
        matches(r, request.conds, request.match, request.q) &&
        (!r.excluded || request.view === 'all'),
    ),
    request.sort,
    request.dir,
  );
  if (shown.length === 0) return err(invalid('There is nobody to export'));
  const people = peopleTable(shown, t);
  const history = historyTable(
    shown.map((row) => ({ row, pay: w.employees.get(row.personId)?.pay ?? [] })),
    t,
  );
  await said(ctx, 'everybody’s pay', request.format, shown.length);
  const first = request.layout === 'history' ? [history, people] : [people, history];
  return ok(
    file(
      `compensation-${request.layout}-${ctx.today}`,
      first,
      request.format,
      request.csv ?? ctx.settings.csv,
    ),
  );
}

export async function exportBands(ctx: Ctx, request: ExportRequest): Promise<Result<FileAnswer>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const bands = bandsWithPeople(ctx, await worldOf(ctx));
  await said(ctx, 'the pay bands', request.format, bands.length);
  return ok(
    file(
      `pay-bands-${ctx.today}`,
      [bandsTable(bands, t)],
      request.format,
      request.csv ?? ctx.settings.csv,
    ),
  );
}

export async function exportCycle(
  ctx: Ctx,
  id: string,
  request: ExportRequest & SheetQuery,
): Promise<Result<FileAnswer>> {
  const found = await narrowedSheet(ctx, id, request);
  if (!found.ok) return found;
  const { cycle, shown } = found.value;
  if (shown.length === 0) return err(invalid('There is nobody to export'));
  const table = worksheetTable(
    shown.map((r) => ({
      row: r,
      currency: r.currency ?? '',
      yearMinor: r.yearMinor,
      score: r.rating?.score ?? null,
      range: r.range,
      proposal:
        r.proposal === null
          ? null
          : {
              yearMinor: r.proposal.yearMinor,
              pct: r.proposal.pct,
              grade: r.proposal.grade,
              awardMinor: r.proposal.awardMinor,
              state: r.proposal.state,
              note: r.proposal.note,
              flagged: r.proposal.checks.length > 0,
            },
    })),
    t,
  );
  await said(ctx, `the worksheet of ${cycle.name}`, request.format, shown.length);
  const stem = cycle.name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/gu, '-')
    .replaceAll(/^-|-$/gu, '');
  return ok(
    file(
      `compensation-${stem === '' ? 'cycle' : stem}`,
      [table],
      request.format,
      request.csv ?? ctx.settings.csv,
    ),
  );
}

// ────────────────────────────────────────────────────────────────── imports

export const IMPORTS = ['pay', 'bands', 'scores'] as const;
export type ImportKind = (typeof IMPORTS)[number];

/** The names a column goes by, lower-cased with spaces and marks removed. */
const COLUMNS = {
  email: ['email', 'workemail', 'emailaddress'],
  name: ['name', 'fullname', 'employee', 'person'],
  amount: ['pay', 'salary', 'amount', 'basepay', 'gehalt', 'rate'],
  basis: ['payper', 'per', 'unit', 'period', 'basis'],
  currency: ['currency', 'wahrung'],
  weeklyHours: ['weeklyhours', 'hoursperweek', 'hours', 'wochenstunden'],
  effectiveFrom: ['effectivefrom', 'payfrom', 'validfrom', 'from', 'effective'],
  reason: ['reason'],
  note: ['note', 'comment'],
  grade: ['grade', 'level', 'band'],
  location: ['location', 'office', 'standort'],
  min: ['minimum', 'min', 'bandminimum'],
  mid: ['midpoint', 'mid', 'bandmidpoint'],
  max: ['maximum', 'max', 'bandmaximum'],
  score: ['score', 'rating', 'performancescore'],
  scaleMin: ['scalemin', 'scalefrom', 'scaleminimum'],
  scaleMax: ['scalemax', 'scaleto', 'scalemaximum'],
  periodTo: ['periodend', 'periodto', 'reviewdate', 'date'],
} as const;
type Column = keyof typeof COLUMNS;

const TEMPLATES: Readonly<Record<ImportKind, readonly string[]>> = {
  pay: [
    'Email',
    'Name',
    'Pay',
    'Pay per',
    'Currency',
    'Weekly hours',
    'Effective from',
    'Reason',
    'Grade',
    'Note',
  ],
  bands: ['Grade', 'Location', 'Currency', 'Minimum', 'Midpoint', 'Maximum', 'Effective from'],
  scores: ['Email', 'Name', 'Score', 'Scale min', 'Scale max', 'Period end'],
};

/** An empty file with an import's columns. */
export const importTemplate = (kind: ImportKind): FileAnswer => ({
  filename: `compensation-${kind}-template.csv`,
  base64: Buffer.from(csvOf([[...TEMPLATES[kind]]])).toString('base64'),
  mediaType: 'text/csv; charset=utf-8',
});

const plain = (text: string): string =>
  text
    .toLowerCase()
    .normalize('NFKD')
    .replaceAll(/[^a-z0-9]/gu, '');

/** A day as a file writes it: `2026-12-01`, `01.12.2026` or `01/12/2026`. */
function dayOf(text: string): string | null {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(text);
  const dmy = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/u.exec(text);
  const [y, m, d] = iso
    ? [iso[1], iso[2], iso[3]]
    : dmy
      ? [dmy[3], dmy[2]?.padStart(2, '0'), dmy[1]?.padStart(2, '0')]
      : [];
  if (y === undefined || m === undefined || d === undefined) return null;
  const day = `${y}-${m}-${d}`;
  const at = new Date(`${day}T00:00:00Z`);
  return Number.isNaN(at.getTime()) || at.toISOString().slice(0, 10) !== day ? null : day;
}

const BASIS_WORDS: Readonly<Record<string, Basis>> = {
  month: 'month',
  monthly: 'month',
  monat: 'month',
  year: 'year',
  yearly: 'year',
  annual: 'year',
  jahr: 'year',
  hour: 'hour',
  hourly: 'hour',
  stunde: 'hour',
};

export interface ImportAnswer {
  readonly rows: number;
  readonly written: number;
  /** What the file's columns were read as. */
  readonly columns: readonly string[];
  readonly problems: readonly { readonly line: number; readonly message: string }[];
  /** Nothing was written: a look at what the file would do. */
  readonly preview: boolean;
}

/**
 * Pay, bands or scores from a CSV: how a company gets everybody's pay in at
 * once, or its scores from wherever reviews happen. All of a file or none of
 * it: one row that cannot be read stops the write and says why.
 */
export async function importFile(
  ctx: Ctx,
  kind: ImportKind,
  input: { readonly csv: string; readonly preview: boolean },
): Promise<Result<ImportAnswer>> {
  const may = office(ctx);
  if (!may.ok) return may;
  const [head, ...lines] = parseCsv(input.csv);
  const at = new Map<Column, number>();
  (head ?? []).forEach((title, i) => {
    const found = (Object.keys(COLUMNS) as Column[]).find((c) =>
      (COLUMNS[c] as readonly string[]).includes(plain(title)),
    );
    if (found !== undefined && !at.has(found)) at.set(found, i);
  });
  const problems: { line: number; message: string }[] = [];
  const answer = (written: number): Result<ImportAnswer> =>
    ok({
      rows: lines.length,
      written: problems.length > 0 ? 0 : written,
      columns: [...at.keys()],
      problems: problems.slice(0, 50),
      preview: input.preview || problems.length > 0,
    });
  const needs = (...columns: Column[]): boolean => {
    const missing = columns.filter((c) => !at.has(c));
    if (missing.length > 0)
      problems.push({
        line: 1,
        message: `The first row needs a column for: ${missing.map((c) => COLUMNS[c][0]).join(', ')}`,
      });
    return missing.length === 0;
  };

  const all = await ctx.tx.employees.list();
  const cellOf =
    (cells: readonly string[]) =>
    (c: Column): string | null => {
      const i = at.get(c);
      const text = i === undefined ? '' : (cells[i] ?? '').trim();
      return text === '' ? null : text;
    };
  /** Who a row is about: by email, else by a name only one person has. */
  const who = (cell: (c: Column) => string | null, bad: (m: string) => void): Employee | null => {
    const email = cell('email')?.toLowerCase() ?? null;
    const name = cell('name')?.toLowerCase() ?? null;
    const found = all.filter((e) =>
      email !== null ? e.email?.toLowerCase() === email : e.name.toLowerCase() === name,
    );
    if (found.length === 1) return found[0] ?? null;
    bad(
      found.length === 0
        ? 'Nobody here has that email or name'
        : 'More than one person has that name. Give an email',
    );
    return null;
  };
  const changed = new Map<string, Employee>();
  const pay: { personId: string; row: PayInput; grade: string | null }[] = [];
  const bands: Band[] = [...(await ctx.tx.bands.list())];
  const newBands: Band[] = [];

  if (kind !== 'bands' && !at.has('email') && !at.has('name')) needs('email');
  else if (kind === 'pay' && needs('amount', 'effectiveFrom')) {
    lines.forEach((cells, index) => {
      const line = index + 2;
      const cell = cellOf(cells);
      const bad = (message: string) => problems.push({ line, message });
      const found = who(cell, bad);
      if (found === null) return;
      const e = changed.get(found.personId) ?? found;
      const day = dayOf(cell('effectiveFrom') ?? '');
      const before = e.pay.at(-1) ?? null;
      const currency = (
        cell('currency') ??
        before?.currency ??
        ctx.settings.currency
      ).toUpperCase();
      const basis = BASIS_WORDS[plain(cell('basis') ?? '')] ?? before?.basis ?? 'year';
      const amountMinor = minorOf(cell('amount') ?? '', placesOf(currency));
      const reason = (plain(cell('reason') ?? '') ||
        (e.pay.length === 0 ? 'hire' : 'other')) as Reason;
      if (day === null) bad('The day is not one a calendar has');
      else if (amountMinor === null) bad('The pay is not an amount');
      else if (!/^[A-Z]{3}$/u.test(currency)) bad('The currency is three letters, like EUR');
      else if (!(REASONS as readonly string[]).includes(reason))
        bad(`The reason is one of: ${REASONS.join(', ')}`);
      else {
        const row: PayInput = {
          amountMinor,
          currency,
          basis,
          weeklyHours: cell('weeklyHours') ?? before?.weeklyHours ?? ctx.settings.weeklyHours,
          effectiveFrom: day,
          reason,
          note: cell('note'),
          supersedes: null,
        };
        const fine = payProblem(e, row);
        if (!fine.ok) bad(fine.error.message);
        else {
          pay.push({ personId: e.personId, row, grade: cell('grade') });
          // Stood in for until the write, so a second row for them is read against the first.
          changed.set(e.personId, {
            ...e,
            pay: [
              ...e.pay,
              {
                ...row,
                id: `line:${String(line)}`,
                cycleId: null,
                proposalId: null,
                source: 'compensation',
                by: ctx.caller.accountId,
                at: ctx.at,
              },
            ],
          });
        }
      }
    });
  } else if (kind === 'scores' && needs('score', 'periodTo')) {
    lines.forEach((cells, index) => {
      const cell = cellOf(cells);
      const bad = (message: string) => problems.push({ line: index + 2, message });
      const found = who(cell, bad);
      if (found === null) return;
      const e = changed.get(found.personId) ?? found;
      const periodTo = dayOf(cell('periodTo') ?? '');
      const score = Number((cell('score') ?? '').replace(',', '.'));
      const scaleMin = Number(cell('scaleMin') ?? '1');
      const scaleMax = Number(cell('scaleMax') ?? '5');
      if (periodTo === null) bad('The period’s end is not a day a calendar has');
      else if (
        !Number.isFinite(score) ||
        !(scaleMax > scaleMin) ||
        score < scaleMin ||
        score > scaleMax
      )
        bad(`The score is a number from ${String(scaleMin)} to ${String(scaleMax)}`);
      else {
        const same = ratingsInForce(e.ratings).find(
          (r) => r.periodTo === periodTo && r.source === 'compensation',
        );
        changed.set(e.personId, {
          ...e,
          ratings: [
            ...e.ratings,
            ratingFrom(
              ctx,
              { score: String(score), scaleMin, scaleMax, periodTo },
              same?.id ?? null,
            ),
          ],
        });
      }
    });
  } else if (kind === 'bands' && needs('grade', 'min', 'mid', 'max', 'effectiveFrom')) {
    lines.forEach((cells, index) => {
      const cell = cellOf(cells);
      const bad = (message: string) => problems.push({ line: index + 2, message });
      const currency = (cell('currency') ?? ctx.settings.currency).toUpperCase();
      const amount = (c: Column) => minorOf(cell(c) ?? '', placesOf(currency));
      const [minMinor, midMinor, maxMinor] = [amount('min'), amount('mid'), amount('max')];
      const day = dayOf(cell('effectiveFrom') ?? '');
      if (day === null) bad('The day is not one a calendar has');
      else if (minMinor === null || midMinor === null || maxMinor === null)
        bad('A band needs a minimum, a midpoint and a maximum');
      else {
        const row = {
          grade: cell('grade') ?? '',
          currency,
          location: cell('location'),
          minMinor,
          midMinor,
          maxMinor,
          effectiveFrom: day,
        };
        // The same band on the same day again is a correction of it.
        const replaced = new Set(bands.map((b) => b.supersedes));
        const same = bands.find(
          (b) =>
            !replaced.has(b.id) &&
            b.grade === row.grade &&
            b.currency === currency &&
            b.location === row.location &&
            b.effectiveFrom === day,
        );
        const fine = bandProblem(bands, { ...row, supersedes: same?.id ?? null });
        if (!fine.ok) bad(fine.error.message);
        else {
          const band: Band = {
            id: ctx.deps.newId(),
            ...row,
            supersedes: same?.id ?? null,
            source: 'compensation',
            by: ctx.caller.accountId,
            at: ctx.at,
          };
          bands.push(band);
          newBands.push(band);
        }
      }
    });
  }

  const written = kind === 'bands' ? newBands.length : kind === 'pay' ? pay.length : changed.size;
  // All of a file or none of it: nothing has been written yet.
  if (problems.length > 0 || input.preview) return answer(written);
  if (kind === 'pay') {
    changed.clear();
    for (const x of pay) {
      const e = changed.get(x.personId) ?? all.find((y) => y.personId === x.personId);
      if (e === undefined) continue;
      // eslint-disable-next-line no-await-in-loop -- one transaction, in order
      const next = await paid(ctx, e, { ...x.row, cycleId: null, proposalId: null });
      changed.set(e.personId, x.grade === null ? next : { ...next, grade: x.grade });
    }
  }
  for (const e of changed.values())
    // eslint-disable-next-line no-await-in-loop -- one transaction, in order
    await ctx.tx.employees.save(e);
  for (const b of newBands)
    // eslint-disable-next-line no-await-in-loop -- one transaction, in order
    await ctx.tx.bands.save(b);
  await activity(ctx, {
    action:
      kind === 'pay'
        ? 'Imported pay'
        : kind === 'bands'
          ? 'Imported pay bands'
          : 'Imported performance scores',
    detail: `${String(written)} ${written === 1 ? 'row' : 'rows'}`,
    subjectKind: 'import',
    subjectId: kind,
    subjectLabel: null,
  });
  return answer(written);
}
