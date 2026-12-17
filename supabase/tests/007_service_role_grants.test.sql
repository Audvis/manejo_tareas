-- …1500_service_role_grants.sql: service_role keeps the table, sequence and
-- function privileges that MCP, ingestion and the cron rely on, also on a
-- Supabase project without the legacy automatic Data API grants.
begin;
create extension if not exists pgtap with schema extensions;

select plan(5);

select is(
  (select array_agg(c.relname::text order by c.relname)
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind in ('r', 'v', 'p')
      and not (has_table_privilege('service_role', c.oid, 'SELECT')
               and has_table_privilege('service_role', c.oid, 'INSERT')
               and has_table_privilege('service_role', c.oid, 'UPDATE')
               and has_table_privilege('service_role', c.oid, 'DELETE'))),
  null,
  'service_role has select/insert/update/delete on every public table and view'
);

select is(
  (select array_agg(c.relname::text order by c.relname)
     from pg_class c
     join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public'
      and c.relkind = 'S'
      -- has_sequence_privilege errors on non-sequences: guard the call.
      and case when c.relkind = 'S'
               then not has_sequence_privilege('service_role', c.oid, 'USAGE')
               else false end),
  null,
  'service_role can use every public sequence'
);

select is(
  (select array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text)
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.prokind = 'f'
      and not has_function_privilege('service_role', p.oid, 'EXECUTE')),
  null,
  'service_role can execute every public function'
);

-- The grants must not leak to the client roles.
select ok(not has_table_privilege('authenticated', 'public.integration_secrets', 'SELECT'),
  'authenticated still cannot read integration_secrets');
select ok(not has_table_privilege('anon', 'public.tickets', 'SELECT'),
  'anon still cannot read tickets');

select * from finish();
rollback;
