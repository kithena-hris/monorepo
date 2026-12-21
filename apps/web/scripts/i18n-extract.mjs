/**
 * The English every language is translated from, read out of the code.
 *
 * Every word on a screen is written `t('key', 'English', { vars })`. This
 * walks each namespace's source, finds those calls and writes
 * `src/locales/source/<namespace>.json`: each key's English and a line of
 * context — the area, the file and component, and what the words are on the
 * screen (a button, a field's label, a dialog's title, an `aria-label`) — so
 * the translation is of words in a place, not of words alone.
 *
 *   node apps/web/scripts/i18n-extract.mjs           write the catalogues
 *   node apps/web/scripts/i18n-extract.mjs --check   fail when they are out of date
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import ts from '@typescript/typescript6';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const OUT = join(ROOT, 'apps/web/src/locales/source');

/** Each namespace, where its code is, and what it is called on screen. */
export const SOURCES = {
  shell: { dir: 'apps/web/src', area: 'the app’s frame: navigation, account menu, inbox, search' },
  reach: {
    dir: 'packages/ui/src',
    area: 'shared interface components (buttons, tables, pickers, dialogs)',
  },
  people: { dir: 'apps/web/people/src', area: 'People: employee records, org chart, HR settings' },
  timeoff: {
    dir: 'apps/web/timeoff/src',
    area: 'Time Off: leave, absences, time tracking, policies',
  },
  recruiting: {
    dir: 'apps/web/recruiting/src',
    area: 'Recruiting: jobs, candidates, interviews, offers',
  },
  documents: { dir: 'apps/web/documents/src', area: 'Documents: files, e-signatures, letters' },
  onboarding: {
    dir: 'apps/web/onboarding/src',
    area: 'Onboarding: new joiners’ tasks and checklists',
  },
  performance: {
    dir: 'apps/web/performance/src',
    area: 'Performance: reviews, goals, feedback, learning',
  },
  payroll: {
    dir: 'apps/web/payroll/src',
    area: 'Payroll: each month’s preliminary pay for every employee, pay runs, pay items, exports for a payroll provider',
  },
  compensation: {
    dir: 'apps/web/compensation/src',
    area: 'Compensation: what each employee is paid and its history, pay bands, review cycles with proposed increases and their approval, bonuses',
  },
  // The phone app and its design system. Their words live beside the app
  // (`apps/tenant-mobile/src/locales/<namespace>/<language>.json`): the phone
  // bundles them, the web never loads them.
  'reach-native': {
    dir: 'packages/ui-native/src',
    area: 'shared phone interface components (buttons, lists, pickers, sheets, charts) in Kithena’s phone app',
  },
  mobile: {
    dir: 'apps/tenant-mobile/src',
    area: 'Kithena’s phone app: People, Time Off, the Inbox, Documents, Recruiting, Onboarding and Performance, on a phone',
  },
  // The public job site. Its words, and its copy of Reach's, live beside it
  // (`apps/jobs/src/locales/`): it is its own app and cannot import the web's.
  jobs: {
    dir: 'apps/jobs/src',
    area: 'Kithena Jobs, the public job site where candidates find a company’s jobs and apply: the reader is a job seeker, not an employee',
  },
  // Emails, always in the company's language whatever the reader chose for
  // screens: each service keeps its own words beside its code, so a module's
  // emails never live outside the module (`<dir>/locales/<language>.json`).
  'email-messaging': {
    dir: 'platform/messaging/src',
    area: 'An email Kithena sends for a company: an invitation, a sign-in link, or a notice with one button. Short, plain and warm; it names the company it is from',
    email: true,
  },
  'email-recruiting': {
    dir: 'services/recruiting/src',
    area: 'An email from a company’s hiring team to a candidate (or to the team about a candidate). Polite, plain and personal; a candidate may not know the company yet',
    email: true,
  },
  'email-onboarding': {
    dir: 'services/onboarding/src',
    area: 'An email welcoming a new hire before their first day',
    email: true,
  },
  'email-performance': {
    dir: 'services/performance/src',
    area: 'An email to an employee about performance reviews, feedback or learning sessions',
    email: true,
  },
  'email-timeoff': {
    dir: 'services/timeoff/src',
    area: 'A personal email from HR encouraging one employee to take a break, with their own numbers, or one of Time Off’s Inbox tasks for the person reading',
    email: true,
  },
  // A service's words for the person reading, in their language: the Inbox
  // tasks it builds, the refusals it gives. Kept beside the service, as its
  // emails are (`<dir>/locales/<language>.json`).
  'service-people': {
    dir: 'services/people/src',
    area: 'People’s own words for the person reading: their Inbox tasks and updates (a profile to finish, a change to approve, a colleague joining)',
    email: true,
  },
  'service-documents': {
    dir: 'services/documents/src',
    area: 'Documents’ own words for the person reading: their Inbox tasks (a document to sign, read or upload)',
    email: true,
  },
};

const SKIP = /\.(test|stories)\.tsx?$|\.d\.ts$|\/(test|testing|locales)\//u;

const files = (dir) =>
  execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', dir], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((f) => /\.tsx?$/u.test(f) && !SKIP.test(f));

/** What the words are on the screen, from where the call sits. */
function placeOf(call, sf) {
  let element = null;
  let attribute = null;
  let property = null;
  let fn = null;
  for (let n = call.parent; n; n = n.parent) {
    if (attribute === null && ts.isJsxAttribute(n)) attribute = n.name.getText(sf);
    if (property === null && attribute === null && ts.isPropertyAssignment(n))
      property = n.name.getText(sf).replaceAll(/['"]/gu, '');
    if (element === null && (ts.isJsxElement(n) || ts.isJsxSelfClosingElement(n))) {
      const opening = ts.isJsxElement(n) ? n.openingElement : n;
      element = opening.tagName.getText(sf);
    }
    if (
      fn === null &&
      (ts.isFunctionDeclaration(n) || ts.isVariableDeclaration(n)) &&
      n.name !== undefined &&
      ts.isIdentifier(n.name) &&
      /^[A-Z]|^use/u.test(n.name.text)
    )
      fn = n.name.text;
  }
  const what =
    attribute !== null
      ? `the ${attribute} of <${element ?? '?'}>`
      : element !== null
        ? `text inside <${element}>`
        : property !== null
          ? `a "${property}" value`
          : 'text built in code';
  return { what, fn };
}

/**
 * A message with forms, `{ one: '…', other: '…' }` (`@reach/ui` `Plural`):
 * written to the catalogue as `key_one` and `key_other`, and each language
 * translated into the forms its grammar has.
 */
function formsOf(node, sf) {
  if (!ts.isObjectLiteralExpression(node)) return null;
  const forms = {};
  for (const p of node.properties) {
    if (!ts.isPropertyAssignment(p) || !ts.isStringLiteralLike(p.initializer)) return null;
    forms[p.name.getText(sf).replaceAll(/['"]/gu, '')] = p.initializer.text;
  }
  const names = Object.keys(forms).sort().join(',');
  return names === 'one,other' ? forms : null;
}

function extract(ns) {
  const { dir, area } = SOURCES[ns];
  const out = {};
  const problems = [];
  for (const file of files(dir)) {
    const code = readFileSync(join(ROOT, file), 'utf8');
    if (!/\bt(r)?\(/u.test(code)) continue;
    const sf = ts.createSourceFile(
      file,
      code,
      ts.ScriptTarget.Latest,
      true,
      file.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
    );
    const visit = (n) => {
      if (
        ts.isCallExpression(n) &&
        ts.isIdentifier(n.expression) &&
        (n.expression.text === 't' || n.expression.text === 'tr') &&
        n.arguments.length >= 2 &&
        ts.isStringLiteralLike(n.arguments[0]) &&
        (ts.isStringLiteralLike(n.arguments[1]) || formsOf(n.arguments[1], sf) !== null)
      ) {
        const key = n.arguments[0].text;
        const forms = formsOf(n.arguments[1], sf);
        const vars =
          n.arguments[2] !== undefined && ts.isObjectLiteralExpression(n.arguments[2])
            ? n.arguments[2].properties.map((p) => p.name?.getText(sf)).filter(Boolean)
            : [];
        const { what, fn } = placeOf(n, sf);
        const where = `${relative(dir, file)}${fn === null ? '' : `, ${fn}`}`;
        const filledIn =
          vars.length === 0 ? '' : ` Filled in: ${vars.map((v) => `{{${v}}}`).join(', ')}.`;
        const entries =
          forms === null
            ? [[key, n.arguments[1].text, '']]
            : [
                [`${key}_one`, forms.one, ' Plural: the words for a {{count}} of one.'],
                [`${key}_other`, forms.other, ' Plural: the words for any other {{count}}.'],
              ];
        for (const [k, text, plural] of entries) {
          const held = out[k];
          if (held !== undefined && held.text !== text)
            problems.push(`${ns}:${k} is "${held.text}" and "${text}" (${where})`);
          else if (held === undefined)
            out[k] = { text, context: `${area}. ${where}: ${what}.${filledIn}${plural}` };
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  // A remote's navigation, from its `routes.json`: the shell reads each label
  // as `nav.<path>.<field>` in the remote's namespace (`remote-manifest.ts`).
  const routes = join(ROOT, dir, '../public/routes.json');
  if (existsSync(routes)) {
    const manifest = JSON.parse(readFileSync(routes, 'utf8'));
    const PLACES = {
      sections: 'a section of the area',
      actions: 'an action the area offers',
      settings: 'a page of the area’s settings',
    };
    const FIELDS = {
      label: 'its name in the sidebar, the breadcrumb and the menus',
      short: 'its short name, on a tab under a finger',
      description: 'one sentence under its name in a menu or on a card',
      summary: 'a short line under its name on a phone’s row',
      group: 'the heading of the group it is listed under',
    };
    // A section's first tab shares its path: its words are `tab_<field>`.
    const place = (p, what, prefix = '') => {
      for (const [field, role] of Object.entries(FIELDS))
        if (typeof p[field] === 'string')
          out[`nav.${p.path}.${prefix}${field}`] ??= {
            text: p[field],
            context: `${area}. Navigation, ${what} (${p.path}): ${role}.`,
          };
      for (const [r, text] of Object.entries(p.labelFor ?? {}))
        out[`nav.${p.path}.${prefix}label_for.${r}`] ??= {
          text,
          context: `${area}. Navigation, ${what} (${p.path}): its name for a viewer whose role is ${r}.`,
        };
      for (const tab of p.tabs ?? [])
        place(tab, `a tab of ${p.label}`, tab.path === p.path ? 'tab_' : '');
    };
    for (const [list, what] of Object.entries(PLACES))
      for (const p of manifest[list] ?? []) place(p, what);
  }
  return {
    catalogue: Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b))),
    problems,
  };
}

const check = process.argv.includes('--check');
let failed = false;
for (const ns of Object.keys(SOURCES)) {
  const { catalogue, problems } = extract(ns);
  for (const p of problems) console.error(`two texts for one key: ${p}`);
  if (problems.length > 0) failed = true;
  const path = join(OUT, `${ns}.json`);
  const next = `${JSON.stringify(catalogue, null, 2)}\n`;
  let held = '';
  try {
    held = readFileSync(path, 'utf8');
  } catch {
    // New.
  }
  if (held === next) continue;
  if (check) {
    console.error(
      `src/locales/source/${ns}.json is out of date: run pnpm --filter @kithena/web i18n:extract`,
    );
    failed = true;
  } else {
    writeFileSync(path, next);
    console.log(`${ns}: ${String(Object.keys(catalogue).length)} keys`);
  }
}
// The job site's copy of Reach's words is the web's, word for word.
const WEB_LOCALES = join(ROOT, 'apps/web/src/locales');
const JOBS_REACH = join(ROOT, 'apps/jobs/src/locales/reach');
for (const language of execFileSync('ls', [WEB_LOCALES], { encoding: 'utf8' })
  .split('\n')
  .filter((name) => /^[a-z]{2}(-[A-Z]{2})?$/u.test(name))) {
  const web = join(WEB_LOCALES, language, 'reach.json');
  const copy = join(JOBS_REACH, `${language}.json`);
  if (!existsSync(web) && !existsSync(copy)) continue;
  const want = existsSync(web) ? readFileSync(web, 'utf8') : '{}\n';
  if (existsSync(copy) && readFileSync(copy, 'utf8') === want) continue;
  console.error(
    `apps/jobs/src/locales/reach/${language}.json is not the web's: run pnpm --filter @kithena/web i18n:translate`,
  );
  failed = true;
}
if (failed) process.exit(1);
