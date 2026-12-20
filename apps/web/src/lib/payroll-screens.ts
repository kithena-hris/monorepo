import 'server-only';

import { payroll } from './people';
import type { ScreenLoad, ScreenQuery } from './people-screens';
import type { OperationName } from './payroll-operations';

/**
 * The data each Payroll screen is drawn from, fetched on the server before
 * the page is sent, through the router, as the person signed in (PAY-041).
 */

async function read(
  name: OperationName,
  variables: Record<string, unknown> = {},
): Promise<ScreenLoad> {
  const answer = await payroll<unknown>(name, variables);
  return answer.ok
    ? { status: 'ready', data: answer.data }
    : answer.code === 'UNREACHABLE'
      ? { status: 'error', message: answer.message, unreachable: true }
      : { status: 'error', message: answer.message, code: answer.code };
}

/** A list's view, search, conditions, grouping and order, as the address holds them. */
function table(search: Readonly<Record<string, string>>): Record<string, string | null> {
  const of = (key: string): string | null => {
    const value = search[key];
    return value === undefined || value === '' ? null : value;
  };
  return {
    view: of('view'),
    q: of('q'),
    conds: of('conds'),
    match: of('match'),
    group: of('group'),
    sort: of('sort'),
    dir: of('dir'),
  };
}

/**
 * The page a screen is drawn from. Two arguments and no more: the shell's
 * shared area hands every loader the route's path as a third, and a path
 * taken for a place in a list is refused by Payroll.
 */
export async function loadScreen(component: string, query: ScreenQuery): Promise<ScreenLoad> {
  return loadPage(component, query, null);
}

/**
 * `after` is where a list's rows start: null for the page a screen is drawn
 * from, then the `next` each answer names, for the rows a reader scrolls to.
 */
export async function loadPage(
  component: string,
  query: ScreenQuery,
  after: string | null,
): Promise<ScreenLoad> {
  switch (component) {
    case 'Overview':
      return read('PayrollOverview');
    case 'Runs':
      return read('PayrollRuns');
    case 'Run':
      return read('PayrollRun', {
        month: query.params['month'] ?? '',
        ...table(query.search),
        after,
      });
    case 'RunEmployee':
      return read('PayrollRunEmployee', {
        month: query.params['month'] ?? '',
        personId: query.params['personId'] ?? '',
      });
    case 'Employees':
      return read('PayrollEmployees', { ...table(query.search), after });
    case 'Employee':
      return read('PayrollEmployee', { personId: query.params['personId'] ?? '' });
    case 'Settings':
      return read('PayrollSettings');
    case 'Items':
      return read('PayrollItems');
    default:
      return { status: 'none' };
  }
}
