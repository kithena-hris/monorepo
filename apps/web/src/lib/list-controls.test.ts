import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * A list's toolbar reads the same on every screen (DESIGN.md, "One toolbar"):
 * search, the filters in force as chips with "Add filter" after them, and one
 * View menu at the end for how the list is laid out.
 *
 * Two parts of that can be read from the source, and are:
 *
 * - a screen that offers an order or a grouping offers it in Reach's
 *   `ViewMenu`, never as a `Select` standing in the row;
 * - a screen that builds conditions (`FilterBuilder`) shows the ones in force
 *   as chips and opens the builder from a dashed "Add filter" chip.
 *
 * A screen that is not in this shape yet is named below with what it does
 * instead. The list only gets shorter: a new screen is never added to it.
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

/** A grouping that is not a list's: named, with why. */
const NOT_A_LIST: Record<string, string> = {
  'recruiting/src/analytics.tsx': 'a chart cut by gender or ethnicity, not a list grouped',
};

/** Conditions opened from a Filters button, from before the rule. To move, not to copy. */
const NOT_YET: Record<string, string> = {
  'documents/src/library/filters.tsx': 'the library counts its conditions on a Filters button',
  'src/components/inbox/filters.tsx': 'the Inbox holds its module and Snoozed in one filter menu',
};

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory())
      return ['node_modules', 'dist', '.next'].includes(entry.name) ? [] : sources(path);
    return entry.name.endsWith('.tsx') && !/\.(test|stories)\.tsx$/.test(entry.name) ? [path] : [];
  });
}

describe('a list’s toolbar is the same on every screen', () => {
  const files = ROOTS.flatMap((root) =>
    sources(root === 'src' ? join(WEB, 'src') : join(WEB, root, 'src')),
  ).map((file) => ({ name: relative(WEB, file), text: readFileSync(file, 'utf8') }));

  it('offers an order and a grouping in the View menu', () => {
    const loose = files
      .filter((f) => /'(?:Sort by|Group by)'/.test(f.text))
      .filter((f) => !(f.name in NOT_A_LIST) && !f.text.includes('<ViewMenu'))
      .map((f) => f.name);
    expect(loose).toEqual([]);
  });

  it('shows conditions as chips, with Add filter to build more', () => {
    const hidden = files
      .filter((f) => f.text.includes('<FilterBuilder'))
      .filter((f) => !(f.name in NOT_YET) && !f.text.includes('variant="dashed"'))
      .map((f) => f.name);
    expect(hidden).toEqual([]);
  });

  it('names no screen that has since come into line', () => {
    const text = new Map(files.map((f) => [f.name, f.text]));
    const stale = [
      ...Object.keys(NOT_A_LIST).filter((n) => !/'Group by'/.test(text.get(n) ?? '')),
      ...Object.keys(NOT_YET).filter((n) => {
        const t = text.get(n) ?? '';
        return !t.includes('<FilterBuilder') || t.includes('variant="dashed"');
      }),
    ];
    expect(stale).toEqual([]);
  });
});
