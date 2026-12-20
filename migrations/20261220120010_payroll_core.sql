-- The Payroll module's tables (Payroll PRD §4, PAY-027).
--
-- Onboarding's shape: the columns a query filters or constrains on, `body`
-- holding the rest of the row as JSON. Money in a column is `numeric(19,4)`
-- in the currency's own unit; in a body it is minor units, as it travels.

-- Who is paid, from People's events, an import or Payroll's own screens.
CREATE TABLE payroll.employee (
  tenant_id    uuid NOT NULL,
  person_id    uuid NOT NULL,
  account_id   uuid,
  name         text NOT NULL,
  -- The payroll provider's personnel number: one person's, when there is one.
  number       text,
  start_date   date,
  end_date     date,
  excluded     boolean NOT NULL DEFAULT false,
  source       text NOT NULL CHECK (source IN ('people', 'payroll')),
  -- What they are paid now, beside the dated rows in `body`.
  pay_amount   numeric(19,4),
  pay_currency char(3),
  -- The bank account, AES-256-GCM under PAYROLL_ENCRYPTION_KEY with the
  -- person's id bound in. Never in `body`, a log or an event.
  bank_sealed  text,
  body         jsonb NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, person_id)
);
CREATE INDEX payroll_employee_account_idx ON payroll.employee (tenant_id, account_id);
-- Two people imported at once cannot both take a number: the race the
-- application's own check cannot see.
CREATE UNIQUE INDEX payroll_employee_number_idx ON payroll.employee (tenant_id, number)
  WHERE number IS NOT NULL;

-- A department, a location or a legal entity as People names it.
CREATE TABLE payroll.label (
  tenant_id uuid NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('org_unit', 'location', 'entity')),
  id        uuid NOT NULL,
  name      text NOT NULL,
  PRIMARY KEY (tenant_id, kind, id)
);

-- The accounts identity names administrator of `module.payroll`.
CREATE TABLE payroll.admin (
  tenant_id  uuid NOT NULL,
  account_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, account_id)
);

-- A month's run: one a month, made the first time anything is written to it.
CREATE TABLE payroll.period (
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL,
  month      char(7) NOT NULL CHECK (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  state      text NOT NULL CHECK (state IN ('open', 'in_review', 'approved', 'paid')),
  pay_date   date NOT NULL,
  -- SHA-256 of the frozen rows, from approval on.
  checksum   char(64),
  body       jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, month),
  UNIQUE (tenant_id, id),
  CONSTRAINT payroll_period_checksum_when_final
    CHECK ((state IN ('approved', 'paid')) = (checksum IS NOT NULL))
);

-- One employee's approved month, frozen: rows exist only for a month that is
-- approved or paid, and are replaced whole when it is reopened and approved again.
CREATE TABLE payroll.statement (
  tenant_id  uuid NOT NULL,
  month      char(7) NOT NULL,
  person_id  uuid NOT NULL,
  currency   char(3) NOT NULL,
  gross      numeric(19,4) NOT NULL,
  deductions numeric(19,4) NOT NULL,
  total      numeric(19,4) NOT NULL,
  body       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, month, person_id),
  FOREIGN KEY (tenant_id, month) REFERENCES payroll.period (tenant_id, month)
);
CREATE INDEX payroll_statement_person_idx ON payroll.statement (tenant_id, person_id, month);

-- A one-off line on one employee's month: a bonus, a deduction.
CREATE TABLE payroll.adjustment (
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL,
  month      char(7) NOT NULL,
  person_id  uuid NOT NULL,
  item_key   text NOT NULL,
  body       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX payroll_adjustment_month_idx ON payroll.adjustment (tenant_id, month, person_id);

-- Unpaid days, overtime and hours for a month: what Time Off's month close
-- sent, and what was entered here, which wins when both exist.
CREATE TABLE payroll.time_input (
  tenant_id  uuid NOT NULL,
  month      char(7) NOT NULL,
  person_id  uuid NOT NULL,
  source     text NOT NULL CHECK (source IN ('timeoff', 'payroll')),
  body       jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, month, person_id, source)
);

CREATE TABLE payroll.settings (
  tenant_id  uuid NOT NULL,
  key        text NOT NULL,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE payroll.idempotency_key (
  tenant_id     uuid        NOT NULL,
  key           text        NOT NULL,
  request_hash  char(64)    NOT NULL,
  status        smallint    NOT NULL,
  answer        jsonb       NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key),
  CONSTRAINT payroll_idempotency_key_length CHECK (length(key) BETWEEN 1 AND 255)
);

-- Every tenant with Payroll.
CREATE TABLE payroll.tenant (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE payroll.tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE payroll.tenant FORCE  ROW LEVEL SECURITY;
CREATE POLICY payroll_tenant_list ON payroll.tenant FOR SELECT USING (true);
CREATE POLICY payroll_tenant_register ON payroll.tenant FOR INSERT
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON payroll.tenant TO svc_payroll;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['employee', 'label', 'admin', 'period', 'statement', 'adjustment',
    'time_input', 'settings', 'idempotency_key']
  LOOP
    EXECUTE format('ALTER TABLE payroll.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE payroll.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON payroll.%I '
      'USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) '
      'WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      'payroll_' || t || '_tenant_isolation', t);
  END LOOP;
END $$;

-- Append-only: idempotency.
GRANT SELECT, INSERT ON payroll.idempotency_key TO svc_payroll;
-- A statement is inserted at approval and deleted at reopening, never changed.
GRANT SELECT, INSERT, DELETE ON payroll.statement TO svc_payroll;
GRANT SELECT, INSERT, UPDATE, DELETE ON payroll.employee, payroll.label, payroll.admin,
  payroll.period, payroll.adjustment, payroll.time_input, payroll.settings
  TO svc_payroll;
