'use server';

import { compensation } from '../../../lib/people';
import type { OperationName } from '../../../lib/compensation-operations';
import { loadPage } from '../../../lib/compensation-screens';
import type { Done } from '../recruiting/actions';
import { serverWords } from '../../../lib/server-words';

/**
 * What the Compensation screens' buttons do (CMP-051): Payroll's one server
 * action, for Compensation's writes. The router accepts only the persisted
 * operations, and Compensation decides whether this person may.
 *
 * Two are reads a control asks for: the empty file an import is filled into,
 * and the people a picker finds by name.
 */

const WRITES = new Set<OperationName>([
  'CompensationImportTemplate',
  'CompensationPeopleNamed',
  'ExportCompensationPeople',
  'AddCompensationPerson',
  'SaveCompensationPerson',
  'SetCompensationGrade',
  'SetCompensationExcluded',
  'SetCompensationPay',
  'SaveCompensationRecurring',
  'RemoveCompensationRecurring',
  'GiveCompensationAward',
  'RevokeCompensationAward',
  'SaveCompensationRating',
  'AddCompensationCycle',
  'SaveCompensationCycle',
  'MoveCompensationCycle',
  'ProposeCompensation',
  'BulkCompensationProposals',
  'ExportCompensationCycle',
  'ActOnCompensationProposal',
  'RequestCompensationChange',
  'SaveCompensationBand',
  'RemoveCompensationBand',
  'ExportCompensationBands',
  'ImportCompensation',
  'SaveCompensationSettings',
  'SaveCompensationComponent',
]);

export async function compensationAct(
  name: string,
  variables: Readonly<Record<string, unknown>>,
): Promise<Done> {
  const t = await serverWords();
  if (!WRITES.has(name as OperationName))
    return {
      ok: false,
      message: t(
        'app.app.compensation.actions.not_something_this_page_can_do',
        'Not something this page can do',
      ),
    };
  const answer = await compensation<unknown>(name as OperationName, { ...variables });
  return answer.ok
    ? { ok: true, data: answer.data }
    : { ok: false, message: answer.message, code: answer.code };
}

/**
 * The rows of a list from `after` on, as the page before them was asked for:
 * the same screen, the same address. Null when nothing came, which the shell
 * never keeps, so the next scroll asks again.
 */
export async function compensationPage(
  component: string,
  params: Readonly<Record<string, string>>,
  search: Readonly<Record<string, string>>,
  after: string,
): Promise<unknown> {
  if (component !== 'People' && component !== 'Cycle') return null;
  const load = await loadPage(component, { params, search }, after);
  return load.status === 'ready' ? load.data : null;
}
