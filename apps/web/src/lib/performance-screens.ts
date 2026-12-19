import 'server-only';

import { people, performance, timeOff } from './people';
import { currentPerson } from './session';
import type { ScreenLoad, ScreenQuery } from './people-screens';
import type { OperationName } from './performance-operations';

/**
 * The data each Performance screen is drawn from, fetched on the server before
 * the page is sent, through the router, as the person signed in (PRF-070).
 * A tab is its own address (`/performance/feedback/sent`), and every filter
 * is in the query string.
 */

async function read(
  name: OperationName,
  variables: Record<string, unknown> = {},
): Promise<ScreenLoad> {
  const answer = await performance<unknown>(name, variables);
  return answer.ok
    ? { status: 'ready', data: answer.data }
    : answer.code === 'UNREACHABLE'
      ? { status: 'error', message: answer.message, unreachable: true }
      : { status: 'error', message: answer.message, code: answer.code };
}

/** As `call` hands it back: the query's one top-level field, unwrapped. */
interface Timeline {
  readonly entries: readonly {
    readonly personId: string;
    readonly status: string;
    readonly span: { readonly from: string; readonly to: string };
  }[];
}

/**
 * Who is away in the next month, from Time Off, as the person signed in sees
 * it there (PRF-190): when they are back, never why. Time Off refusing (a
 * manager it shows only their team, say) just means no badges.
 */
/** Leave that is happening: agreed, taken, or agreed and being changed. */
const AWAY = new Set(['approved', 'taken', 'change_pending']);

async function awayNow(): Promise<Record<string, string>> {
  const today = new Date().toISOString().slice(0, 10);
  const to = new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10);
  const answer = await timeOff<Timeline>('TimeOffCalendarTimeline', {
    from: today,
    to,
    scope: 'company',
  });
  const away: Record<string, string> = {};
  if (!answer.ok) return away;
  for (const e of answer.data.entries)
    if (AWAY.has(e.status) && e.span.from <= to && e.span.to >= today) {
      const until = away[e.personId];
      if (until === undefined || e.span.to > until) away[e.personId] = e.span.to;
    }
  return away;
}

interface Organisation {
  readonly legalEntities: readonly { readonly id: string; readonly name: string }[];
  readonly locations: readonly { readonly id: string; readonly name: string }[];
}

/** Work location and legal entity names by id, from People; none if it cannot say. */
async function placesNamed(): Promise<{
  locations: Record<string, string>;
  entities: Record<string, string>;
}> {
  const answer = await people<Organisation>('Organisation');
  if (!answer.ok) return { locations: {}, entities: {} };
  const named = (xs: readonly { id: string; name: string }[]) =>
    Object.fromEntries(xs.map((x) => [x.id, x.name]));
  return {
    locations: named(answer.data.locations),
    entities: named(answer.data.legalEntities),
  };
}

const opt = (v: string | undefined): string | null => (v === undefined || v === '' ? null : v);
const int = (v: string | undefined): number | null =>
  v !== undefined && /^\d+$/u.test(v) ? Number(v) : null;
const last = (path: string): string => path.split('/').filter(Boolean).at(-1) ?? '';

export async function loadScreen(
  component: string,
  query: ScreenQuery,
  path: string,
): Promise<ScreenLoad> {
  const s = query.search;
  const id = query.params['id'] ?? '';
  switch (component) {
    case 'Home':
      return read('PerformanceHome');
    case 'MyReviews': {
      const tab = last(path);
      const tabs: Record<string, string> = { owed: 'about', done: 'written' };
      return read('PerformanceMyReviews', { tab: tabs[tab] ?? 'write' });
    }
    case 'Write':
      return read('PerformanceReview', { id });
    case 'Released':
      return read('PerformanceReleased', { id });
    case 'Nominate':
      return read('PerformancePicker', { id, q: opt(s['q']) });
    case 'Cycles':
      return read('PerformanceCycles', { q: opt(s['q']), state: opt(s['state']) });
    case 'Overview': {
      const [done, person] = await Promise.all([
        read('PerformanceCycle', {
          id,
          q: opt(s['q']),
          page: int(s['page']),
          size: int(s['size']),
          tab: opt(s['tab']),
          filter: opt(s['filter']),
          match: opt(s['match']),
          group: opt(s['group']),
        }),
        currentPerson(),
      ]);
      if (done.status !== 'ready') return done;
      // Who is away, from Time Off; and the places the filters and groups name, from People.
      // On the Analytics tab, each view of this cycle's analytics; one refused is left out.
      const views = ['cycle', 'raters', 'fairness', 'trends', 'ask'] as const;
      const [away, places, analytics] = await Promise.all([
        person?.entitlements.includes('module.timeoff') === true ? awayNow() : undefined,
        person?.entitlements.includes('module.people') === true ? placesNamed() : undefined,
        s['tab'] === 'analytics'
          ? Promise.all(
              views.map(async (tab) => {
                const got = await read('PerformanceAnalytics', { tab, cycleId: id });
                return got.status === 'ready' ? [[tab, got.data] as const] : [];
              }),
            ).then((pairs) => Object.fromEntries(pairs.flat()))
          : undefined,
      ]);
      return {
        ...done,
        data: {
          ...(done.data as object),
          ...(away === undefined ? {} : { away }),
          ...(places === undefined ? {} : { places }),
          ...(analytics === undefined ? {} : { analytics }),
          // Filing a person's reviews to them needs Documents beside Performance (PRD §20).
          documents: person?.entitlements.includes('module.documents') === true,
        },
      };
    }
    case 'Setup': {
      const [done, person] = await Promise.all([
        read('PerformanceCycleSetup', { id, q: opt(s['q']), size: int(s['size']) }),
        currentPerson(),
      ]);
      // The filters name work locations and legal entities, which People holds.
      if (done.status !== 'ready' || person?.entitlements.includes('module.people') !== true)
        return done;
      return { ...done, data: { ...(done.data as object), places: await placesNamed() } };
    }
    case 'About': {
      const [done, person] = await Promise.all([
        read('PerformanceReviewsAbout', {
          cycleId: query.params['cycleId'] ?? '',
          subjectId: query.params['subjectId'] ?? '',
        }),
        currentPerson(),
      ]);
      // Filing the review to the person needs Documents beside Performance (PRD §20).
      const documents = person?.entitlements.includes('module.documents') === true;
      return done.status === 'ready'
        ? { ...done, data: { ...(done.data as object), documents } }
        : done;
    }
    case 'Unlocks':
      return read('PerformanceUnlocks');
    case 'Templates':
      return read('PerformanceTemplates', { q: opt(s['q']), show: opt(s['show']) });
    case 'Builder':
      return read('PerformanceTemplate', { id });
    case 'Preview':
      return read('PerformanceTemplatePreview', {
        id,
        version: int(s['version']),
        as: opt(s['as']),
        activity: opt(s['activity']),
      });
    case 'History':
      return read('PerformanceTemplateHistory', { id });
    case 'Feedback': {
      const tab = last(path);
      return read('PerformanceFeedback', {
        tab: ['sent', 'requests', 'praise'].includes(tab) ? tab : 'received',
      });
    }
    case 'Notes':
      return read('PerformanceNotes', { about: opt(s['about']) });
    case 'Goals': {
      // Mine, My team, Company (design PF18 v2); the company tab is the tree.
      const tab = last(path);
      return read('PerformanceGoals', {
        tab: tab === 'company' ? 'alignment' : 'list',
        period: opt(s['period']),
        scope: tab === 'team' ? 'team' : tab === 'company' ? 'company' : 'mine',
        risk: opt(s['risk']),
      });
    }
    case 'Goal':
      return read('PerformanceGoal', { id });
    case 'Learning': {
      const tab = last(path);
      return read('PerformanceLearning', {
        tab: tab === 'catalogue' ? 'catalogue' : tab === 'sessions' ? 'sessions' : 'assigned',
      });
    }
    case 'Item':
      return read('PerformanceLearningItem', { id });
    case 'Session':
      return read('PerformanceSession', { id, sessionId: query.params['sessionId'] ?? '' });
    case 'Automations':
    case 'Automation': {
      const [done, person] = await Promise.all([
        component === 'Automation'
          ? read('PerformanceAutomation', { id })
          : read('PerformanceAutomations'),
        currentPerson(),
      ]);
      // A rule's audience filters on work locations and legal entities, which People names.
      if (done.status !== 'ready' || person?.entitlements.includes('module.people') !== true)
        return done;
      return { ...done, data: { ...(done.data as object), places: await placesNamed() } };
    }
    case 'Calibrations':
      return read('PerformanceCalibrations');
    case 'Calibration':
      return read('PerformanceCalibration', { id });
    case 'Settings': {
      // One screen for every settings page; which page is the address's last part.
      const done = await read('PerformanceSettings');
      return done.status === 'ready'
        ? { ...done, data: { ...(done.data as object), page: last(path) } }
        : done;
    }
    case 'AiLog':
      return read('PerformanceAiLog');
    case 'Retention':
      return read('PerformanceRetention');
    case 'Webhooks':
      return read('PerformanceWebhooks');
    case 'ConnectedTools':
      return read('PerformanceConnectedTools');
    default:
      return { status: 'none' };
  }
}
