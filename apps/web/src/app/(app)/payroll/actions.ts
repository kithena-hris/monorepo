'use server';

import { payroll } from '../../../lib/people';
import type { OperationName } from '../../../lib/payroll-operations';
import { loadScreen } from '../../../lib/payroll-screens';
import type { Done } from '../recruiting/actions';
import { serverWords } from '../../../lib/server-words';

/**
 * What the Payroll screens' buttons do (PAY-041): Recruiting's one server
 * action, for Payroll's writes. The router accepts only the persisted
 * operations, and Payroll decides whether this person may.
 *
 * `PayrollImportTemplate` is a read a button asks for: the empty file an
 * import is filled into.
 */

const WRITES = new Set<OperationName>([
  'MovePayrollRun',
  'SetPayrollPayDate',
  'AddPayrollAdjustments',
  'RemovePayrollAdjustment',
  'SetPayrollTime',
  'ExportPayrollRun',
  'ImportPayrollEmployees',
  'ExportPayrollEmployees',
  'PayrollImportTemplate',
  'AddPayrollEmployee',
  'SavePayrollEmployee',
  'SetPayrollNumber',
  'SetPayrollExcluded',
  'SetPayrollCompensation',
  'VoidPayrollCompensation',
  'SetPayrollBank',
  'SavePayrollRecurring',
  'RemovePayrollRecurring',
  'SavePayrollSettings',
  'SavePayrollItem',
]);

export async function payrollAct(
  name: string,
  variables: Readonly<Record<string, unknown>>,
): Promise<Done> {
  const t = await serverWords();
  if (!WRITES.has(name as OperationName))
    return {
      ok: false,
      message: t(
        'app.app.payroll.actions.not_something_this_page_can_do',
        'Not something this page can do',
      ),
    };
  const answer = await payroll<unknown>(name as OperationName, { ...variables });
  return answer.ok
    ? { ok: true, data: answer.data }
    : { ok: false, message: answer.message, code: answer.code };
}

/**
 * The rows of a list from `after` on, as the page before them was asked for:
 * the same screen, the same address. Null when nothing came, which the shell
 * never keeps, so the next scroll asks again.
 */
export async function payrollPage(
  component: string,
  params: Readonly<Record<string, string>>,
  search: Readonly<Record<string, string>>,
  after: string,
): Promise<unknown> {
  if (component !== 'Run' && component !== 'Employees') return null;
  const load = await loadScreen(component, { params, search }, after);
  return load.status === 'ready' ? load.data : null;
}
