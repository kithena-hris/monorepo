import { ModuleManifest } from '@kithena/contracts';

/**
 * Payroll declares no hard dependency (Payroll PRD §3): employees come from
 * People's events, from its own screens or from an import, and unpaid days
 * and overtime from Time Off's month close or by hand. `just standalone
 * payroll` boots it with every sibling absent.
 */
export default ModuleManifest.parse({
  key: 'payroll',
  version: '0.1.0',
  dependsOn: [],
  enrichedBy: ['people', 'timeoff', 'compensation'],
  publishes: [
    'payroll.activity.recorded',
    'payroll.period.state_changed',
    'payroll.period.approved',
  ],
  consumes: [
    'people.person.hired',
    'people.person.snapshot',
    'people.person.identity_linked',
    'people.person.org_changed',
    'people.person.manager_changed',
    'people.person.compensation_changed',
    'people.person.terminated',
    'people.org_unit.created',
    'people.org_unit.updated',
    'people.location.created',
    'people.location.updated',
    'people.legal_entity.created',
    'people.legal_entity.updated',
    'timeoff.period.closed',
    'compensation.salary.changed',
    'compensation.award.granted',
    'compensation.award.revoked',
    'identity.tenant.administrator_named',
    'identity.tenant.administrator_removed',
    'identity.tenant.entitlements_changed',
  ],
  entitlement: 'module.payroll',
  requiresPeopleSource: 'either',
});
