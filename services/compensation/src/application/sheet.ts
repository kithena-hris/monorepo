import type { Cell, Table } from '../domain/export.js';
import { storedZip } from './zip.js';

/**
 * A table as a file (PRD §8, CMP-027): CSV for anything that reads text, and
 * an XLSX workbook written here, part by part, because a workbook is a zip of
 * six small XML files and a spreadsheet library would cost this service more
 * memory than its whole heap allows a request. Performance's
 * (`services/performance/src/application/sheet.ts`), copied, because a module
 * does not import another, with money added.
 *
 * Money arrives as a decimal text and leaves as one: a CSV writes it with the
 * decimal mark asked for, a workbook as a number with a format of as many
 * places as the text has. It is never a float on the way.
 *
 * ponytail: text, numbers and money only, one bold frozen header row, widths
 * from the content, and one highlight: a table's `marked` cells filled yellow. Dates stay text ("2026-10-18") so no locale reads them
 * wrong; formulas and merged cells come with a library when one is worth its
 * weight.
 */

export type { Cell };
export type Sheet = Table;

const isMoney = (v: Cell): v is { readonly money: string } => typeof v === 'object' && v !== null;
const textOf = (v: Cell): string => (v === null ? '' : isMoney(v) ? v.money : String(v));

export const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type CsvStyle = 'comma' | 'semicolon';

/**
 * One CSV cell: quoted, its quotes doubled, a leading formula character
 * defused. Money is bare, so whatever reads the file reads a number: with a
 * decimal comma where the fields are parted by semicolons.
 */
const csvCell = (v: Cell, style: CsvStyle): string => {
  if (isMoney(v)) return style === 'semicolon' ? v.money.replace('.', ',') : v.money;
  const text = textOf(v);
  return `"${(typeof v === 'string' && /^[=+\-@\t\r]/u.test(text) ? `'${text}` : text).replaceAll('"', '""')}"`;
};

/** A table as CSV, with a byte-order mark so a spreadsheet reads its accents. */
export const csvOf = (rows: Sheet['rows'], style: CsvStyle = 'comma'): string =>
  `﻿${rows
    .map((r) => r.map((v) => csvCell(v, style)).join(style === 'semicolon' ? ';' : ','))
    .join('\r\n')}\r\n`;

/** What XML 1.0 cannot carry is dropped; what it reserves is escaped. */
const xml = (text: string): string =>
  text
    // eslint-disable-next-line no-control-regex -- the characters XML 1.0 refuses
    .replaceAll(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/gu, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

/** A column's letters: 0 is A, 26 is AA. */
export function column(index: number): string {
  let out = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26))
    out = String.fromCharCode(65 + ((n - 1) % 26)) + out;
  return out;
}

/** A sheet's name as a workbook takes it: 31 characters, none of `[]:*?/\`, and its own. */
function sheetNames(sheets: readonly Sheet[]): string[] {
  const used = new Set<string>();
  return sheets.map((s, i) => {
    const base =
      s.name
        .replaceAll(/[[\]:*?/\\]/gu, ' ')
        .trim()
        .slice(0, 31) || `Sheet ${String(i + 1)}`;
    let name = base;
    for (let n = 2; used.has(name.toLowerCase()); n += 1) {
      const tail = ` (${String(n)})`;
      name = `${base.slice(0, 31 - tail.length)}${tail}`;
    }
    used.add(name.toLowerCase());
    return name;
  });
}

/** A style's yellow twin: the same six again, filled (`styles.xml`). */
const MARKED = 6;

/** One worksheet: text inline (never a formula), numbers as numbers, the header bold and frozen. */
export function sheetXml(rows: Sheet['rows'], marked?: Sheet['marked']): string {
  const widths: number[] = [];
  const body = rows
    .map((row, r) => {
      const cells = row
        .map((v, c) => {
          const text = textOf(v);
          // The longest line of a cell, capped: a comment should wrap, not push the sheet wide.
          const wide = Math.min(60, Math.max(...text.split('\n').map((l) => l.length), 0));
          widths[c] = Math.max(widths[c] ?? 8, wide + 2);
          const ref = `${column(c)}${String(r + 1)}`;
          const lit = marked?.has(`${String(r)}:${String(c)}`) === true ? MARKED : 0;
          // An empty cell of a highlighted row is still yellow.
          if (v === null || text === '')
            return lit === 0 ? '' : `<c r="${ref}" s="${String(lit)}"/>`;
          const plain = r === 0 ? 1 : typeof v === 'string' && text.length > 60 ? 2 : 0;
          const style = plain + lit === 0 ? '' : ` s="${String(plain + lit)}"`;
          if (isMoney(v)) {
            // Style 3, 4 or 5: a number shown with the places the amount has.
            const places = Math.min(3, (v.money.split('.')[1] ?? '').length);
            return `<c r="${ref}" s="${String((places === 0 ? 3 : places === 3 ? 5 : 4) + lit)}"><v>${v.money}</v></c>`;
          }
          return typeof v === 'number' && Number.isFinite(v)
            ? `<c r="${ref}"${style}><v>${String(v)}</v></c>`
            : `<c r="${ref}"${style} t="inlineStr"><is><t xml:space="preserve">${xml(text)}</t></is></c>`;
        })
        .join('');
      return `<row r="${String(r + 1)}">${cells}</row>`;
    })
    .join('');
  const cols = widths
    .map(
      (w, i) =>
        `<col min="${String(i + 1)}" max="${String(i + 1)}" width="${String(w)}" customWidth="1"/>`,
    )
    .join('');
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>' +
    (cols === '' ? '' : `<cols>${cols}</cols>`) +
    `<sheetData>${body}</sheetData>` +
    '</worksheet>'
  );
}

const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PKG = 'http://schemas.openxmlformats.org/package/2006';
const OOXML = 'application/vnd.openxmlformats-officedocument.spreadsheetml';

/** A workbook of sheets, each a header and its rows. */
export function xlsxOf(sheets: readonly Sheet[]): Uint8Array {
  const names = sheetNames(sheets);
  const part = (name: string, text: string) => ({ name, bytes: new TextEncoder().encode(text) });
  return storedZip([
    part(
      '[Content_Types].xml',
      `${HEAD}<Types xmlns="${PKG}/content-types">` +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        `<Override PartName="/xl/workbook.xml" ContentType="${OOXML}.sheet.main+xml"/>` +
        `<Override PartName="/xl/styles.xml" ContentType="${OOXML}.styles+xml"/>` +
        sheets
          .map(
            (_s, i) =>
              `<Override PartName="/xl/worksheets/sheet${String(i + 1)}.xml" ContentType="${OOXML}.worksheet+xml"/>`,
          )
          .join('') +
        '</Types>',
    ),
    part(
      '_rels/.rels',
      `${HEAD}<Relationships xmlns="${PKG}/relationships">` +
        `<Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/>` +
        '</Relationships>',
    ),
    part(
      'xl/workbook.xml',
      `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets>` +
        names
          .map(
            (n, i) =>
              `<sheet name="${xml(n)}" sheetId="${String(i + 1)}" r:id="rId${String(i + 1)}"/>`,
          )
          .join('') +
        '</sheets></workbook>',
    ),
    part(
      'xl/_rels/workbook.xml.rels',
      `${HEAD}<Relationships xmlns="${PKG}/relationships">` +
        sheets
          .map(
            (_s, i) =>
              `<Relationship Id="rId${String(i + 1)}" Type="${REL}/worksheet" Target="worksheets/sheet${String(i + 1)}.xml"/>`,
          )
          .join('') +
        `<Relationship Id="rId${String(sheets.length + 1)}" Type="${REL}/styles" Target="styles.xml"/>` +
        '</Relationships>',
    ),
    part(
      'xl/styles.xml',
      // Style 0 plain, 1 the bold header, 2 long text that wraps; 3, 4 and 5 money with 0, 2 and 3 places.
      `${HEAD}<styleSheet xmlns="${MAIN}">` +
        '<numFmts count="1"><numFmt numFmtId="164" formatCode="#,##0.000"/></numFmts>' +
        '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
        '<fills count="3"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
        // The highlight of a retrospective change.
        '<fill><patternFill patternType="solid"><fgColor rgb="FFFFF176"/><bgColor indexed="64"/></patternFill></fill></fills>' +
        '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        '<cellXfs count="12">' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
        '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
        '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>' +
        '<xf numFmtId="3" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
        // 6 to 11: the same six, filled yellow.
        '<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1"/>' +
        '<xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1"/>' +
        '<xf numFmtId="0" fontId="0" fillId="2" borderId="0" xfId="0" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>' +
        '<xf numFmtId="3" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>' +
        '<xf numFmtId="4" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>' +
        '<xf numFmtId="164" fontId="0" fillId="2" borderId="0" xfId="0" applyNumberFormat="1" applyFill="1"/>' +
        '</cellXfs>' +
        '</styleSheet>',
    ),
    ...sheets.map((s, i) =>
      part(`xl/worksheets/sheet${String(i + 1)}.xml`, sheetXml(s.rows, s.marked)),
    ),
  ]);
}
