import { describe, expect, it } from 'vitest';

import { column, csvOf, sheetXml, xlsxOf } from './sheet.js';

describe('a table as a file', () => {
  it('quotes every CSV cell and defuses what a spreadsheet would run', () => {
    expect(
      csvOf([
        ['Name', 'Score'],
        ['=SUM(A1)', 3.8],
        ['Say "hi"', null],
      ]),
    ).toBe('﻿"Name","Score"\r\n"\'=SUM(A1)","3.8"\r\n"Say ""hi""",""\r\n');
  });

  it('keeps a negative number a number in CSV', () => {
    expect(csvOf([[-2]])).toBe('﻿"-2"\r\n');
  });

  it('letters columns past Z', () => {
    expect([0, 25, 26, 701, 702].map(column)).toEqual(['A', 'Z', 'AA', 'ZZ', 'AAA']);
  });

  it('writes text inline, so nothing typed into a review is ever a formula', () => {
    const sheet = sheetXml([
      ['Person', 'Score'],
      ['=cmd|x <b>&', 3.8],
    ]);
    expect(sheet).toContain(
      '<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Person</t></is></c>',
    );
    expect(sheet).toContain('<t xml:space="preserve">=cmd|x &lt;b&gt;&amp;</t>');
    expect(sheet).toContain('<c r="B2"><v>3.8</v></c>');
    expect(sheet).toContain('state="frozen"');
  });

  it('makes a workbook: a zip with a sheet each, names made safe and unique', () => {
    const bytes = xlsxOf([
      { name: 'Manager: review/2026', rows: [['A']] },
      { name: 'Manager  review 2026', rows: [['B']] },
    ]);
    const text = Buffer.from(bytes).toString('latin1');
    expect(text.startsWith('PK')).toBe(true);
    expect(text).toContain('xl/worksheets/sheet2.xml');
    expect(text).toContain('<sheet name="Manager  review 2026" sheetId="1"');
    expect(text).toContain('<sheet name="Manager  review 2026 (2)" sheetId="2"');
  });
});
