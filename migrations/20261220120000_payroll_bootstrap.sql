-- The Payroll module's schema and the role that reaches it (PAY-027).
--
-- A copy of `20260922140000_people_bootstrap.sql`, for its reasons. Every
-- `payroll` table carries the isolation form set out there:
--
--     ALTER TABLE payroll.<t> ENABLE ROW LEVEL SECURITY;
--     ALTER TABLE payroll.<t> FORCE  ROW LEVEL SECURITY;
--     CREATE POLICY <t>_tenant_isolation ON payroll.<t>
--       USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
--       WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE SCHEMA IF NOT EXISTS payroll;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_payroll') THEN
    -- NOBYPASSRLS spelled out: a role that ignores the tenant policy reads
    -- every company's pay whatever the policy says.
    CREATE ROLE svc_payroll NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA payroll TO svc_payroll;

COMMENT ON SCHEMA payroll IS
  'Payroll module. Every table: ENABLE + FORCE row level security, policy on '
  'tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid, '
  'USING and WITH CHECK. See 20260922140000_people_bootstrap.sql.';
