/**
 * A CSV as somebody's spreadsheet saved it (CMP-022): commas or semicolons,
 * quoted fields with doubled quotes, a byte-order mark, either line ending.
 * RFC 4180, in the few lines it takes.
 */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^﻿/u, '');
  const head = body.split(/\r?\n/u, 1)[0] ?? '';
  const sep = (head.match(/;/gu)?.length ?? 0) > (head.match(/,/gu)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i] as string;
    if (quoted) {
      if (c !== '"') field += c;
      else if (body[i + 1] === '"') {
        field += '"';
        i += 1;
      } else quoted = false;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && body[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

/**
 * An amount as somebody typed it, in minor units: `3,000.50`, `3.000,50` and
 * `3000.5` are all 300050 with two places. Null when it is not a number.
 *
 * One mark followed by exactly three digits parts thousands (`3.000` is three
 * thousand), which is what a salary column means by it.
 */
export function minorOf(text: string, places = 2): number | null {
  const clean = text.replaceAll(/[\s'\u00A0]/gu, '');
  if (!/^-?\d[\d.,]*$/u.test(clean)) return null;
  const dots = clean.split('.').length - 1;
  const commas = clean.split(',').length - 1;
  const last = Math.max(clean.lastIndexOf('.'), clean.lastIndexOf(','));
  const decimal =
    last >= 0 &&
    (dots > 0 && commas > 0 ? true : dots + commas === 1 && clean.length - last - 1 !== 3);
  const whole = (decimal ? clean.slice(0, last) : clean).replaceAll(/[.,]/gu, '');
  const part = decimal ? clean.slice(last + 1) : '';
  if (part.length > places) return null;
  const minor = Number(`${whole}${part.padEnd(places, '0')}`);
  return Number.isSafeInteger(minor) ? minor : null;
}
