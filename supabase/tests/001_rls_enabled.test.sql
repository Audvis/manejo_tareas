-- AC 5 and the key §5.0 privilege assertions.
begin;
create extension if not exists pgtap with schema extensions;

select plan(19);

select is(
  (select count(*)::int from pg_tables where schemaname = 'public' and not rowsecurity),
  0,
  'every public table has row level security enabled'
);

select is(
  (select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'integration_secrets'),
  0,
  'integration_secrets has no policies'
);

select is(
  (select count(*)::int
     from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm')
      and has_table_privilege('anon', c.oid, 'SELECT')),
  0,
  'anon has no SELECT on any public table or view'
);

select ok(not has_table_privilege('authenticated', 'public.integration_secrets', 'SELECT'),
  'authenticated cannot select integration_secrets');
select ok(not has_column_privilege('authenticated', 'public.api_tokens', 'token_hash', 'SELECT'),
  'api_tokens.token_hash is not selectable');
select ok(has_column_privilege('authenticated', 'public.api_tokens', 'prefix', 'SELECT'),
  'api_tokens.prefix is selectable');
select ok(not has_column_privilege('authenticated', 'public.projects', 'ticket_seq', 'UPDATE'),
  'projects.ticket_seq is not updatable');
select ok(not has_column_privilege('authenticated', 'public.tickets', 'status_category', 'UPDATE'),
  'tickets.status_category is not updatable');
select ok(not has_column_privilege('authenticated', 'public.profiles', 'email', 'UPDATE'),
  'profiles.email is not updatable');
select ok(not has_column_privilege('authenticated', 'public.organization_members', 'user_id', 'UPDATE'),
  'organization_members.user_id is not updatable');
select ok(not has_table_privilege('authenticated', 'public.projects', 'DELETE'),
  'projects DELETE is not granted');

select ok(not has_function_privilege('authenticated', 'public.get_integration_for_ingest(uuid)', 'EXECUTE'),
  'get_integration_for_ingest is not executable by authenticated');
select ok(not has_function_privilege('authenticated',
  'public.apply_error_occurrence(uuid, uuid, uuid, text, uuid, integer, uuid, text, boolean, integer, jsonb, jsonb)',
  'EXECUTE'), 'apply_error_occurrence is not executable by authenticated');
select ok(not has_function_privilege('authenticated',
  'public.apply_error_signal(uuid, uuid, uuid, text, text, jsonb)', 'EXECUTE'),
  'apply_error_signal is not executable by authenticated');
select ok(not has_function_privilege('authenticated', 'public.touch_api_token(uuid)', 'EXECUTE'),
  'touch_api_token is not executable by authenticated');

-- As an authenticated Demo member, the service-only RPCs raise 42501.
set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated","email":"ana@demo.local"}';

select throws_ok(
  $$select * from public.get_integration_for_ingest('30000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'get_integration_for_ingest raises 42501 for authenticated');
select throws_ok(
  $$select public.apply_error_occurrence('10000000-0000-4000-8000-000000000001',
      '30000000-0000-4000-8000-000000000004', null, 'gen:x', null, null, null,
      'create_group_and_ticket', false, 1, '{}'::jsonb, '{}'::jsonb)$$,
  '42501', null, 'apply_error_occurrence raises 42501 for authenticated');
select throws_ok(
  $$select public.apply_error_signal('10000000-0000-4000-8000-000000000001',
      '30000000-0000-4000-8000-000000000001', null, 'sentry:4621849263', 'resolved', '{}'::jsonb)$$,
  '42501', null, 'apply_error_signal raises 42501 for authenticated');
select throws_ok(
  $$select public.touch_api_token('40000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'touch_api_token raises 42501 for authenticated');

reset role;

select * from finish();
rollback;
