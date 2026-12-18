-- =====================================================================
-- Applied after every migration (idempotent). Enforces at the DB level:
--  1. Tenant isolation via Row Level Security
--  2. Append-only audit_events (no UPDATE/DELETE for the app role)
--  3. Four-eyes rule on verification_cases
-- The application connects as role `validate_app` (NOSUPERUSER, NOBYPASSRLS).
-- =====================================================================

GRANT USAGE ON SCHEMA public TO validate_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO validate_app;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO validate_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO validate_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO validate_app;

CREATE OR REPLACE FUNCTION app_current_org() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.current_org_id', true), '')::uuid
$$;

-- Relyn context: analysts / admins / worker jobs that work across tenants.
-- The API only sets it for Relyn roles, and every such access is audited with a reason.
CREATE OR REPLACE FUNCTION app_is_relyn() RETURNS boolean
LANGUAGE sql STABLE AS $$
  SELECT coalesce(current_setting('app.relyn_context', true), '') = 'on'
$$;

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'batches','subjects','consent_links','certificates','documents','checks',
    'verification_cases','issuer_requests','evidence','reports','usage_records','invoices','kyc_applications'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %I', t);
    EXECUTE format($p$
      CREATE POLICY tenant_isolation ON %I
        USING (app_is_relyn() OR org_id = app_current_org())
        WITH CHECK (app_is_relyn() OR org_id = app_current_org())
    $p$, t);
  END LOOP;
END $$;

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE users FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON users;
CREATE POLICY tenant_isolation ON users
  USING (app_is_relyn() OR org_id = app_current_org())
  WITH CHECK (app_is_relyn() OR org_id = app_current_org());

ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
ALTER TABLE organizations FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON organizations;
CREATE POLICY tenant_isolation ON organizations
  USING (app_is_relyn() OR id = app_current_org())
  WITH CHECK (app_is_relyn());

-- audit_events: tenants read their own rows; anyone may insert; nobody updates/deletes
ALTER TABLE audit_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_events FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS audit_read ON audit_events;
DROP POLICY IF EXISTS audit_insert ON audit_events;
CREATE POLICY audit_read ON audit_events FOR SELECT USING (app_is_relyn() OR org_id = app_current_org());
CREATE POLICY audit_insert ON audit_events FOR INSERT WITH CHECK (true);

CREATE OR REPLACE FUNCTION audit_events_block_mutation() RETURNS trigger
LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'audit_events is append-only'; END $$;
DROP TRIGGER IF EXISTS audit_no_mutation ON audit_events;
CREATE TRIGGER audit_no_mutation BEFORE UPDATE OR DELETE ON audit_events
  FOR EACH ROW EXECUTE FUNCTION audit_events_block_mutation();
REVOKE UPDATE, DELETE, TRUNCATE ON audit_events FROM validate_app;

-- Documents are immutable: a new upload is a new row (only scan_status may change)
CREATE OR REPLACE FUNCTION documents_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.storage_key <> OLD.storage_key OR NEW.sha256 <> OLD.sha256 OR NEW.mime <> OLD.mime
     OR NEW.certificate_id <> OLD.certificate_id OR NEW.org_id <> OLD.org_id THEN
    RAISE EXCEPTION 'documents are immutable; upload a new row instead';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS documents_no_change ON documents;
CREATE TRIGGER documents_no_change BEFORE UPDATE ON documents
  FOR EACH ROW EXECUTE FUNCTION documents_immutable();

-- ---------------- Four-eyes on cases ----------------
ALTER TABLE verification_cases DROP CONSTRAINT IF EXISTS cases_four_eyes;
ALTER TABLE verification_cases ADD CONSTRAINT cases_four_eyes
  CHECK (approved_by IS NULL OR proposed_by IS NULL OR approved_by <> proposed_by);

-- A FINAL case must carry an approved outcome with reason
ALTER TABLE verification_cases DROP CONSTRAINT IF EXISTS cases_final_complete;
ALTER TABLE verification_cases ADD CONSTRAINT cases_final_complete
  CHECK (state <> 'FINAL' OR (outcome IS NOT NULL AND outcome_reason IS NOT NULL AND approved_by IS NOT NULL AND decided_at IS NOT NULL));

ALTER TABLE checks DROP CONSTRAINT IF EXISTS checks_score_range;
ALTER TABLE checks ADD CONSTRAINT checks_score_range CHECK (score IS NULL OR score BETWEEN 0 AND 100);

ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_nid_last4;
ALTER TABLE subjects ADD CONSTRAINT subjects_nid_last4 CHECK (nid_last4 ~ '^[0-9]{4}$');
