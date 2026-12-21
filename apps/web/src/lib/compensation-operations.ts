/**
 * Every GraphQL operation the tenant app sends Compensation, through the
 * router (CMP-051): Payroll's rule (`payroll-operations.ts`). One query per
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

/** How a list is narrowed and laid out: everybody's pay and a cycle's worksheet alike. */
const TABLE = [
  '$view: String, $q: String, $conds: String, $match: String, $group: String, $sort: String, $dir: String, $after: String',
  'view: $view, q: $q, conds: $conds, match: $match, group: $group, sort: $sort, dir: $dir, after: $after',
] as const;
const PERSON = ['$personId: String!, ', 'personId: $personId, '] as const;
const PERSON_ID = ['$personId: String!, $id: String!, ', 'personId: $personId, id: $id, '] as const;
const ID = ['$id: String!, ', 'id: $id, '] as const;
const KIND = ['$kind: String!, ', 'kind: $kind, '] as const;

export const OPERATIONS = {
  /** Who the viewer is to Compensation, for the shell */
  CompensationViewer: query('CompensationViewer', 'compensationViewer'),
  /** What waits for the viewer, in the Inbox's shape (CMP-052) */
  CompensationInbox: query('CompensationInbox', 'compensationInbox'),
  /** C1 */
  CompensationOverview: query('CompensationOverview', 'compensationOverview'),
  /** C2 */
  CompensationPeople: query('CompensationPeople', 'compensationPeople', TABLE[0], TABLE[1]),
  CompensationPeopleNamed: query(
    'CompensationPeopleNamed',
    'compensationPeopleNamed',
    '$q: String',
    'q: $q',
  ),
  /** C3 */
  CompensationPerson: query(
    'CompensationPerson',
    'compensationPerson',
    '$personId: String!',
    'personId: $personId',
  ),
  /** C8 */
  MyCompensation: query('MyCompensation', 'myCompensation'),
  /** C4 */
  CompensationCycles: query('CompensationCycles', 'compensationCycles'),
  /** C5 */
  CompensationCycle: query(
    'CompensationCycle',
    'compensationCycle',
    `$id: String!, ${TABLE[0]}`,
    `id: $id, ${TABLE[1]}`,
  ),
  /** C6 */
  CompensationRequests: query(
    'CompensationRequests',
    'compensationRequests',
    '$view: String',
    'view: $view',
  ),
  /** C7 */
  CompensationBands: query('CompensationBands', 'compensationBands'),
  CompensationImportTemplate: query(
    'CompensationImportTemplate',
    'compensationImportTemplate',
    '$kind: String!',
    'kind: $kind',
  ),
  /** C9 */
  CompensationSettings: query('CompensationSettings', 'compensationSettings'),
  /** C10 */
  CompensationComponents: query('CompensationComponents', 'compensationComponents'),

  ExportCompensationPeople: write('ExportCompensationPeople', 'exportCompensationPeople'),
  AddCompensationPerson: write('AddCompensationPerson', 'addCompensationPerson'),
  SaveCompensationPerson: write('SaveCompensationPerson', 'saveCompensationPerson', ...PERSON),
  SetCompensationGrade: write('SetCompensationGrade', 'setCompensationGrade', ...PERSON),
  SetCompensationExcluded: write('SetCompensationExcluded', 'setCompensationExcluded', ...PERSON),
  SetCompensationPay: write('SetCompensationPay', 'setCompensationPay', ...PERSON),
  SaveCompensationRecurring: write(
    'SaveCompensationRecurring',
    'saveCompensationRecurring',
    ...PERSON,
  ),
  RemoveCompensationRecurring: write(
    'RemoveCompensationRecurring',
    'removeCompensationRecurring',
    ...PERSON_ID,
    false,
  ),
  GiveCompensationAward: write('GiveCompensationAward', 'giveCompensationAward', ...PERSON),
  RevokeCompensationAward: write(
    'RevokeCompensationAward',
    'revokeCompensationAward',
    ...PERSON_ID,
    false,
  ),
  SaveCompensationRating: write('SaveCompensationRating', 'saveCompensationRating', ...PERSON),
  AddCompensationCycle: write('AddCompensationCycle', 'addCompensationCycle'),
  SaveCompensationCycle: write('SaveCompensationCycle', 'saveCompensationCycle', ...ID),
  MoveCompensationCycle: write('MoveCompensationCycle', 'moveCompensationCycle', ...ID),
  ProposeCompensation: write('ProposeCompensation', 'proposeCompensation', ...ID),
  BulkCompensationProposals: write('BulkCompensationProposals', 'bulkCompensationProposals', ...ID),
  ExportCompensationCycle: write('ExportCompensationCycle', 'exportCompensationCycle', ...ID),
  ActOnCompensationProposal: write('ActOnCompensationProposal', 'actOnCompensationProposal', ...ID),
  RequestCompensationChange: write('RequestCompensationChange', 'requestCompensationChange'),
  SaveCompensationBand: write('SaveCompensationBand', 'saveCompensationBand'),
  RemoveCompensationBand: write('RemoveCompensationBand', 'removeCompensationBand', ...ID, false),
  ExportCompensationBands: write('ExportCompensationBands', 'exportCompensationBands'),
  ImportCompensation: write('ImportCompensation', 'importCompensation', ...KIND),
  SaveCompensationSettings: write('SaveCompensationSettings', 'saveCompensationSettings'),
  SaveCompensationComponent: write('SaveCompensationComponent', 'saveCompensationComponent'),
} as const;

export type OperationName = keyof typeof OPERATIONS;
