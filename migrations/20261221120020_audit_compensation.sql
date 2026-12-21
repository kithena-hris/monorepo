-- The activity log hears from Compensation (`docs/audit.md`, CMP-054): it
-- raises `compensation.activity.recorded` like every module, and the log keeps
-- it under the module's name. Expand only: the list of modules grows by one.

ALTER TABLE audit.entry DROP CONSTRAINT entry_module_known;
ALTER TABLE audit.entry ADD CONSTRAINT entry_module_known CHECK (module IN (
  'people', 'identity', 'timeoff', 'documents', 'recruiting', 'onboarding', 'performance',
  'payroll', 'compensation'
));
