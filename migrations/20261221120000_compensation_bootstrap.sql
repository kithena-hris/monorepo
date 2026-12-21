-- The Compensation module's schema and the role that reaches it (CMP-030).
--
-- A copy of `20260922140000_people_bootstrap.sql`, for its reasons. Every
-- `compensation` table carries the isolation form set out there:
--
--     ALTER TABLE compensation.<t> ENABLE ROW LEVEL SECURITY;
--     ALTER TABLE compensation.<t> FORCE  ROW LEVEL SECURITY;
--     CREATE POLICY <t>_tenant_isolation ON compensation.<t>
--       USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
--       WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

CREATE SCHEMA IF NOT EXISTS compensation;

DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'svc_compensation') THEN
    -- NOBYPASSRLS spelled out: a role that ignores the tenant policy reads
    -- every company's pay whatever the policy says.
    CREATE ROLE svc_compensation NOLOGIN NOBYPASSRLS;
  END IF;
END $$;

GRANT USAGE ON SCHEMA compensation TO svc_compensation;

COMMENT ON SCHEMA compensation IS
  'Compensation module. Every table: ENABLE + FORCE row level security, policy on '
  'tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid, '
  'USING and WITH CHECK. See 20260922140000_people_bootstrap.sql.';
