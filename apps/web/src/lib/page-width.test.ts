import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A page fills its column (DESIGN.md, "One width"). What a screen puts on the
 * page reaches the edge the header and the tables reach; nothing stops short
 * and leaves the rest of the window empty.
 *
 * Three things may be narrower, and the check reads each from the line:
 * a column someone reads or writes top to bottom, centred (`mx-auto`); a
 * control whose cap lifts under a finger (`touch:max-w-none`, as Reach's
 * `Field` does); and what opens over the page (`…Content`). A cap of `xl` or
 * less is a control or a line of text, never a page.
 */
const WEB = join(import.meta.dirname, '../..');
const ROOTS = [
  'src',
  'compensation',
  'documents',
  'onboarding',
  'payroll',
  'people',
  'performance',
  'recruiting',
  'timeoff',
];

const CAP = /max-w-(?:\[(?:4[2-9]|[5-9]\d|\d{3,})(?:\.\d+)?rem\]|[2-7]xl|screen-[a-z0-9]+)/;
const ALLOWED = /mx-auto|touch:max-w-none|Content\b/;

/** A dialog's width, set on a line that does not name the dialog. */
const OVER_THE_PAGE: Record<string, string> = {
  'performance/src/shared.tsx': 'StepDialog: the two widths of a dialog with steps',
  'timeoff/src/request/request.tsx': 'the request dialog, wide once it shows the team',
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ['node_modules', 'dist', '.next'].includes(entry.name) ? [] : sources(path);
    return entry.name.endsWith('.tsx') && !/\.(test|stories)\.tsx$/.test(entry.name) ? [path] : [];
  });
}

describe('a page fills its column', () => {
  const files = ROOTS.flatMap((root) =>
    sources(root === 'src' ? join(WEB, 'src') : join(WEB, root, 'src')),
  );

  it('caps no region of a page short of the page', () => {
    const capped = files.flatMap((file) => {
      const name = relative(WEB, file);
      if (name in OVER_THE_PAGE) return [];
      return readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, i) =>
          CAP.test(line) && !ALLOWED.test(line) ? [`${name}:${String(i + 1)} ${line.trim()}`] : [],
        );
    });
    expect(capped).toEqual([]);
  });

  it('leaves the widget grid at the width Reach gives it', () => {
    const narrowed = files.flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, i) =>
          /<WidgetGrid[^>]*max-w-/.test(line) ? [`${relative(WEB, file)}:${String(i + 1)}`] : [],
        ),
    );
    expect(narrowed).toEqual([]);
  });
});
