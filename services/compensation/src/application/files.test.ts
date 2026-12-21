import { describe, expect, it } from 'vitest';

import { minorOf, parseCsv } from './csv.js';
import { csvOf, sheetXml, xlsxOf } from './sheet.js';

describe('reading a CSV', () => {
  it('reads commas or semicolons, quotes and either line ending', () => {
    expect(parseCsv('\uFEFFname;salary\r\n"Lovelace; Ada";"3.000,50"\n\n')).toEqual([
      ['name', 'salary'],
      ['Lovelace; Ada', '3.000,50'],
    ]);
    expect(parseCsv('a,b\n"say ""hi""",2')).toEqual([
      ['a', 'b'],
      ['say "hi"', '2'],
    ]);
  });

  it('reads an amount however it was typed', () => {
    expect(minorOf('3,000.50')).toBe(300_050);
    expect(minorOf('3.000,50')).toBe(300_050);
    expect(minorOf('3000.5')).toBe(300_050);
    expect(minorOf('3.000')).toBe(300_000);
    expect(minorOf('1 234 567')).toBe(123_456_700);
    expect(minorOf('-12,5')).toBe(-1_250);
    expect(minorOf('12.345')).toBe(1_234_500);
    expect(minorOf('1.2345')).toBeNull();
    expect(minorOf('abc')).toBeNull();
  });
});

describe('writing a file', () => {
  const rows = [
    ['Employee', 'Total'],
    ['=cmd', { money: '1234.50' }],
  ] as const;

  it('writes money bare in a CSV, with the decimal mark asked for', () => {
    expect(csvOf(rows)).toBe('\uFEFF"Employee","Total"\r\n"\'=cmd",1234.50\r\n');
    expect(csvOf(rows, 'semicolon')).toBe('\uFEFF"Employee";"Total"\r\n"\'=cmd";1234,50\r\n');
  });

  it('writes money as a number in a workbook, never as text or a float', () => {
    const xml = sheetXml(rows);
    expect(xml).toContain('<c r="B2" s="4"><v>1234.50</v></c>');
    expect(sheetXml([['x'], [{ money: '1234' }]])).toContain('s="3"><v>1234</v>');
    // A marked cell is its style's yellow twin, and an empty one is still filled.
    const lit = sheetXml(
      [
        ['x', 'y'],
        ['a', { money: '1.50' }],
        [null, 'b'],
      ],
      new Set(['1:1', '2:0']),
    );
    expect(lit).toContain('<c r="B2" s="10"><v>1.50</v></c>');
    expect(lit).toContain('<c r="A3" s="6"/>');
    expect(lit).toContain('<c r="A2" t="inlineStr">');
    const book = xlsxOf([{ name: 'Summary', rows }]);
    expect(Buffer.from(book.subarray(0, 2)).toString()).toBe('PK');
  });
});
