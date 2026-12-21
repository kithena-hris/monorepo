import { ModuleManifest } from '@kithena/contracts';

/**
 * Compensation declares no hard dependency (Compensation PRD §3): people come
 * from People's events, from its own screens or from an import, and scores
 * from Performance's final ratings, an import or by hand. `just standalone
 * compensation` boots it with every sibling absent.
 */
export default ModuleManifest.parse({
  key: 'compensation',
  version: '0.1.0',
  dependsOn: [],
  enrichedBy: ['people', 'performance'],
  publishes: [
    'compensation.activity.recorded',
    'compensation.salary.changed',
    'compensation.award.granted',
    'compensation.award.revoked',
    'compensation.cycle.state_changed',
  ],
  consumes: [
    'people.person.hired',
    'people.person.snapshot',
    'people.person.identity_linked',
    'people.person.org_changed',
    'people.person.manager_changed',
    'people.person.job_changed',
    'people.person.compensation_changed',
    'people.person.terminated',
    'people.org_unit.created',
    'people.org_unit.updated',
    'people.location.created',
    'people.location.updated',
    'people.legal_entity.created',
    'people.legal_entity.updated',
    'people.pay_band.set',
    'people.pay_band.corrected',
    'performance.rating.finalized',
    'identity.tenant.administrator_named',
    'identity.tenant.administrator_removed',
    'identity.tenant.entitlements_changed',
  ],
  entitlement: 'module.compensation',
  requiresPeopleSource: 'either',
});
