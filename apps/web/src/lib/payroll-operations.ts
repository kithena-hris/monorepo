/**
 * Every GraphQL operation the tenant app sends Payroll, through the router
 * (PAY-041): Onboarding's rule (`onboarding-operations.ts`). One query per
 * screen, one mutation per write; `$key` is the idempotency key and `input`
 * the REST route's JSON body. The router's safelist is generated from this
 * file (`pnpm --filter @kithena/gateway persist`).
 *
 * Plain text, no `server-only`: the generator reads it too.
 */

const query = (name: string, field: string, params = '', args = '') =>
  `query ${name}${params === '' ? '' : `(${params})`} {
    ${field}${args === '' ? '' : `(${args})`}
  }`;

const write = (name: string, field: string, params = '', args = '', input = true) =>
  `mutation ${name}(${params}${input ? '$input: JSON!, ' : ''}$key: String!) {
    ${field}(${args}${input ? 'input: $input, ' : ''}idempotencyKey: $key)
  }`;

/** How a list is narrowed and laid out: the run's and the employees' alike. */
const TABLE = [
  '$view: String, $q: String, $conds: String, $match: String, $group: String, $sort: String, $dir: String, $after: String',
  'view: $view, q: $q, conds: $conds, match: $match, group: $group, sort: $sort, dir: $dir, after: $after',
] as const;
const MONTH = ['$month: String!, ', 'month: $month, '] as const;
const PERSON = ['$personId: String!, ', 'personId: $personId, '] as const;
const MONTH_PERSON = [
  '$month: String!, $personId: String!, ',
  'month: $month, personId: $personId, ',
] as const;

export const OPERATIONS = {
  /** Who the viewer is to Payroll, for the shell */
  PayrollViewer: query('PayrollViewer', 'payrollViewer'),
  /** P1 */
  PayrollOverview: query('PayrollOverview', 'payrollOverview'),
  /** P2 */
  PayrollRuns: query('PayrollRuns', 'payrollRuns'),
  /** P3 */
  PayrollRun: query(
    'PayrollRun',
    'payrollRun',
    `$month: String!, ${TABLE[0]}`,
    `month: $month, ${TABLE[1]}`,
  ),
  /** P4 */
  PayrollRunEmployee: query(
    'PayrollRunEmployee',
    'payrollRunEmployee',
    '$month: String!, $personId: String!',
    'month: $month, personId: $personId',
  ),
  /** P5 */
  PayrollEmployees: query('PayrollEmployees', 'payrollEmployees', TABLE[0], TABLE[1]),
  PayrollImportTemplate: query('PayrollImportTemplate', 'payrollImportTemplate'),
  /** P6 */
  PayrollEmployee: query(
    'PayrollEmployee',
    'payrollEmployee',
    '$personId: String!',
    'personId: $personId',
  ),
  /** S1 */
  PayrollSettings: query('PayrollSettings', 'payrollSettings'),
  /** S2 */
  PayrollItems: query('PayrollItems', 'payrollItems'),

  MovePayrollRun: write('MovePayrollRun', 'movePayrollRun', ...MONTH),
  SetPayrollPayDate: write('SetPayrollPayDate', 'setPayrollPayDate', ...MONTH),
  AddPayrollAdjustments: write('AddPayrollAdjustments', 'addPayrollAdjustments', ...MONTH),
  RemovePayrollAdjustment: write(
    'RemovePayrollAdjustment',
    'removePayrollAdjustment',
    '$month: String!, $id: String!, ',
    'month: $month, id: $id, ',
    false,
  ),
  SetPayrollTime: write('SetPayrollTime', 'setPayrollTime', ...MONTH_PERSON),
  ExportPayrollRun: write('ExportPayrollRun', 'exportPayrollRun', ...MONTH),
  ImportPayrollEmployees: write('ImportPayrollEmployees', 'importPayrollEmployees'),
  ExportPayrollEmployees: write('ExportPayrollEmployees', 'exportPayrollEmployees'),
  AddPayrollEmployee: write('AddPayrollEmployee', 'addPayrollEmployee'),
  SavePayrollEmployee: write('SavePayrollEmployee', 'savePayrollEmployee', ...PERSON),
  SetPayrollNumber: write('SetPayrollNumber', 'setPayrollNumber', ...PERSON),
  SetPayrollExcluded: write('SetPayrollExcluded', 'setPayrollExcluded', ...PERSON),
  SetPayrollCompensation: write('SetPayrollCompensation', 'setPayrollCompensation', ...PERSON),
  VoidPayrollCompensation: write(
    'VoidPayrollCompensation',
    'voidPayrollCompensation',
    '$personId: String!, $id: String!, ',
    'personId: $personId, id: $id, ',
    false,
  ),
  SetPayrollBank: write('SetPayrollBank', 'setPayrollBank', ...PERSON),
  SavePayrollRecurring: write('SavePayrollRecurring', 'savePayrollRecurring', ...PERSON),
  RemovePayrollRecurring: write(
    'RemovePayrollRecurring',
    'removePayrollRecurring',
    '$personId: String!, $id: String!, ',
    'personId: $personId, id: $id, ',
    false,
  ),
  SavePayrollSettings: write('SavePayrollSettings', 'savePayrollSettings'),
  SavePayrollItem: write('SavePayrollItem', 'savePayrollItem'),
} as const;

export type OperationName = keyof typeof OPERATIONS;
