-- The Compensation module's tables (Compensation PRD §4, CMP-030).
--
-- Payroll's shape: the columns a query filters or constrains on, `body`
-- holding the rest of the row as JSON. Money in a column is `numeric(19,4)`
-- in the currency's own unit; in a body it is minor units, as it travels.

-- Whose pay is kept, from People's events, an import or Compensation's own
-- screens. Their dated pay, components, awards and scores are in `body`.
CREATE TABLE compensation.employee (
  tenant_id    uuid NOT NULL,
  person_id    uuid NOT NULL,
  account_id   uuid,
  name         text NOT NULL,
  start_date   date,
  end_date     date,
  excluded     boolean NOT NULL DEFAULT false,
  source       text NOT NULL CHECK (source IN ('people', 'compensation')),
  -- The level a pay band is matched by.
  grade        text,
  -- What they are paid by the latest row in force, beside the dated rows in `body`.
  pay_amount   numeric(19,4),
  pay_currency char(3),
  body         jsonb NOT NULL,
  updated_at   timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, person_id)
);
CREATE INDEX compensation_employee_account_idx ON compensation.employee (tenant_id, account_id);

-- A department, a location or a legal entity as People names it.
CREATE TABLE compensation.label (
  tenant_id uuid NOT NULL,
  kind      text NOT NULL CHECK (kind IN ('org_unit', 'location', 'entity')),
  id        uuid NOT NULL,
  name      text NOT NULL,
  PRIMARY KEY (tenant_id, kind, id)
);

-- The accounts identity names administrator of `module.compensation`.
CREATE TABLE compensation.admin (
  tenant_id  uuid NOT NULL,
  account_id uuid NOT NULL,
  PRIMARY KEY (tenant_id, account_id)
);

-- A pay band from a day: one grade, one currency, everywhere or one location.
-- Never updated: a correction is a new row naming the one it `supersedes`.
CREATE TABLE compensation.band (
  tenant_id      uuid NOT NULL,
  id             uuid NOT NULL,
  grade          text NOT NULL,
  currency       char(3) NOT NULL,
  location       text,
  effective_from date NOT NULL,
  supersedes     uuid,
  source         text NOT NULL CHECK (source IN ('people', 'compensation')),
  minimum        numeric(19,4) NOT NULL CHECK (minimum > 0),
  midpoint       numeric(19,4) NOT NULL,
  maximum        numeric(19,4) NOT NULL,
  body           jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id),
  CONSTRAINT compensation_band_in_order CHECK (minimum <= midpoint AND midpoint <= maximum)
);

-- A review cycle: who is in it, its budget and its guideline are in `body`.
CREATE TABLE compensation.cycle (
  tenant_id      uuid NOT NULL,
  id             uuid NOT NULL,
  name           text NOT NULL,
  state          text NOT NULL CHECK (state IN
    ('draft', 'open', 'review', 'approved', 'applied', 'cancelled')),
  effective_from date NOT NULL,
  body           jsonb NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);

-- A proposal for one person's pay: in a cycle, or a request outside any
-- (`cycle_id` null). `awaiting` is a person's id or `office`.
CREATE TABLE compensation.proposal (
  tenant_id  uuid NOT NULL,
  id         uuid NOT NULL,
  cycle_id   uuid,
  person_id  uuid NOT NULL,
  state      text NOT NULL CHECK (state IN
    ('draft', 'submitted', 'approved', 'returned', 'withdrawn', 'applied')),
  awaiting   text,
  body       jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, id)
);
-- One proposal a person in a cycle: a manager and the office writing one at
-- the same moment is the race the application's own check cannot see.
CREATE UNIQUE INDEX compensation_proposal_one_idx
  ON compensation.proposal (tenant_id, cycle_id, person_id)
  WHERE cycle_id IS NOT NULL AND state <> 'withdrawn';
CREATE INDEX compensation_proposal_person_idx ON compensation.proposal (tenant_id, person_id);
CREATE INDEX compensation_proposal_waiting_idx ON compensation.proposal (tenant_id, state)
  WHERE state = 'submitted';
CREATE INDEX compensation_proposal_request_idx ON compensation.proposal (tenant_id, updated_at)
  WHERE cycle_id IS NULL;

CREATE TABLE compensation.settings (
  tenant_id  uuid NOT NULL,
  key        text NOT NULL,
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key)
);

CREATE TABLE compensation.idempotency_key (
  tenant_id     uuid        NOT NULL,
  key           text        NOT NULL,
  request_hash  char(64)    NOT NULL,
  status        smallint    NOT NULL,
  answer        jsonb       NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (tenant_id, key),
  CONSTRAINT compensation_idempotency_key_length CHECK (length(key) BETWEEN 1 AND 255)
);

-- Every tenant with Compensation.
CREATE TABLE compensation.tenant (
  tenant_id     uuid PRIMARY KEY,
  first_seen_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE compensation.tenant ENABLE ROW LEVEL SECURITY;
ALTER TABLE compensation.tenant FORCE  ROW LEVEL SECURITY;
CREATE POLICY compensation_tenant_list ON compensation.tenant FOR SELECT USING (true);
CREATE POLICY compensation_tenant_register ON compensation.tenant FOR INSERT
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);
GRANT SELECT, INSERT ON compensation.tenant TO svc_compensation;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['employee', 'label', 'admin', 'band', 'cycle', 'proposal',
    'settings', 'idempotency_key']
  LOOP
    EXECUTE format('ALTER TABLE compensation.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE compensation.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format(
      'CREATE POLICY %I ON compensation.%I '
      'USING (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid) '
      'WITH CHECK (tenant_id = NULLIF(current_setting(''app.tenant_id'', true), '''')::uuid)',
      'compensation_' || t || '_tenant_isolation', t);
  END LOOP;
END $$;

-- Append-only: idempotency.
GRANT SELECT, INSERT ON compensation.idempotency_key TO svc_compensation;
-- A band is inserted, and deleted when it was entered by mistake; never changed.
GRANT SELECT, INSERT, DELETE ON compensation.band TO svc_compensation;
GRANT SELECT, INSERT, UPDATE, DELETE ON compensation.employee, compensation.label,
  compensation.admin, compensation.cycle, compensation.proposal, compensation.settings
  TO svc_compensation;
