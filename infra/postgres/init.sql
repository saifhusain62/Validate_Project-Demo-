-- Application role: NOT a superuser and does NOT bypass RLS.
-- Change this password for any non-local environment.
CREATE ROLE validate_app LOGIN PASSWORD 'change-me-app' NOSUPERUSER NOBYPASSRLS;
GRANT CONNECT ON DATABASE validate TO validate_app;
GRANT USAGE ON SCHEMA public TO validate_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO validate_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO validate_app;
