-- Explicit service_role privileges on the public schema.
--
-- Supabase stopped granting Data API roles access to new public objects
-- automatically (opt-out default for new projects since 2026-05-30, enforced on
-- all projects since 2026-10-30). …0800_rls.sql already grants `authenticated`
-- explicitly, but service_role relied on the old automatic grants. On a project
-- created under the new defaults, every service-role call (MCP, ingestion,
-- cron, app-settings sync) would fail with 42501 "permission denied".
--
-- service_role bypasses RLS but not table privileges. The create_ticket,
-- update_ticket and move_ticket RPCs are `security invoker`, so MCP and
-- ingestion need DML on the tables themselves, not only EXECUTE.
-- These grants match what service_role had under the old defaults.

grant usage on schema public to service_role;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
-- Repeats …0800 for functions created or replaced after it.
grant execute on all functions in schema public to service_role;

-- Objects that later migrations add to public (created by the migration role).
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
alter default privileges in schema public
  grant usage, select on sequences to service_role;
alter default privileges in schema public
  grant execute on functions to service_role;
