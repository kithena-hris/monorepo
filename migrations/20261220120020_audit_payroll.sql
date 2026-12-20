-- The activity log hears from Payroll (`docs/audit.md`, PAY-051): it raises
-- `payroll.activity.recorded` like every module, and the log keeps it under
-- the module's name. Expand only: the list of modules grows by one.

ALTER TABLE audit.entry DROP CONSTRAINT entry_module_known;
ALTER TABLE audit.entry ADD CONSTRAINT entry_module_known CHECK (module IN (
  'people', 'identity', 'timeoff', 'documents', 'recruiting', 'onboarding', 'performance',
  'payroll'
));
