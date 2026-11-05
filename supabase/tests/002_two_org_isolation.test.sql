-- §5.2 / AC 1: a Demo-only member (ana@demo.local) can neither read nor write Acme data.
begin;
create extension if not exists pgtap with schema extensions;

select plan(26);

-- Counts Acme rows in a public table or view under the caller's privileges.
create function pg_temp.acme_rows(p_table text) returns bigint
language plpgsql as $$
declare n bigint;
begin
  execute format('select count(*) from public.%I where organization_id = %L', p_table,
                 '10000000-0000-4000-8000-000000000002') into n;
  return n;
end $$;

-- Sanity, as postgres: Acme data exists, so the zero counts below are meaningful.
select ok(pg_temp.acme_rows('tickets') > 0 and pg_temp.acme_rows('organization_members') > 0,
  'seed has Acme tickets and members');

set local role authenticated;
set local "request.jwt.claims" to '{"sub":"00000000-0000-4000-8000-000000000003","role":"authenticated","email":"ana@demo.local"}';

select ok((select count(*) from public.tickets where organization_id = '10000000-0000-4000-8000-000000000001') > 0,
  'ana sees Demo tickets');

-- Every org-scoped public table and view (integration_secrets has no grant at all).
select ok(
  (select count(*) from information_schema.columns
    where table_schema = 'public' and column_name = 'organization_id'
      and table_name <> 'integration_secrets') >= 18,
  'all org-scoped relations are covered');
select is(
  (with t as materialized (
     select c.table_name::text as name
       from information_schema.columns c
      where c.table_schema = 'public' and c.column_name = 'organization_id'
        and c.table_name <> 'integration_secrets'
   )
   select array_agg(t.name order by t.name) from t where pg_temp.acme_rows(t.name) > 0),
  null::text[],
  'zero Acme rows in every org-scoped table and view');

select throws_ok($$select * from public.integration_secrets$$, '42501', null,
  'integration_secrets is not readable');

select is((select count(*)::int from public.organizations where id = '10000000-0000-4000-8000-000000000002'), 0,
  'Acme organization row is invisible');
select is((select count(*)::int from public.profiles where id = '00000000-0000-4000-8000-000000000005'), 0,
  'owner@acme.local profile is invisible');
select is((select count(*)::int from public.principals where id in (
    '00000000-0000-4000-8000-000000000005',
    '30000000-0000-4000-8000-000000000005',
    '40000000-0000-4000-8000-000000000002')), 0,
  'Acme user, integration and token principals are invisible');
select is((select count(*)::int from storage.objects
            where bucket_id = 'attachments' and (storage.foldername(name))[1] = '10000000-0000-4000-8000-000000000002'), 0,
  'no Acme storage objects are visible');

-- Writes into Acme
select throws_ok($$
  insert into public.tickets (organization_id, project_id, title, rank)
  values ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004', 'intrusion', 'a0')
$$, '42501', null, 'insert into an Acme project is rejected');
select throws_ok($$
  insert into public.projects (organization_id, key, name)
  values ('10000000-0000-4000-8000-000000000002', 'HACK', 'Hack')
$$, '42501', null, 'creating an Acme project is rejected');
select throws_ok($$
  insert into public.comments (organization_id, ticket_id, body)
  values ('10000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000026', 'hola')
$$, '42501', null, 'commenting on an Acme ticket is rejected');
select throws_ok($$
  insert into public.labels (organization_id, name)
  values ('10000000-0000-4000-8000-000000000002', 'hack')
$$, '42501', null, 'creating an Acme label is rejected');
select throws_ok($$
  insert into storage.objects (bucket_id, name, owner_id)
  values ('attachments', '10000000-0000-4000-8000-000000000002/50000000-0000-4000-8000-000000000026/x-a.txt',
          '00000000-0000-4000-8000-000000000003')
$$, '42501', null, 'uploading into an Acme folder is rejected');

with u as (
  update public.tickets set title = 'hacked' where id = '50000000-0000-4000-8000-000000000026' returning 1
)
select is((select count(*)::int from u), 0, 'updating an Acme ticket affects 0 rows');

-- RPC surface
select throws_ok($$
  select * from public.create_integration('10000000-0000-4000-8000-000000000002', 'generic_webhook', 'x',
    '20000000-0000-4000-8000-000000000004', '{}'::jsonb, 'medium', null)
$$, 'P0001', 'forbidden', 'create_integration on Acme is forbidden');
select throws_ok($$
  select public.set_integration_secrets('30000000-0000-4000-8000-000000000005', 'x', null, false)
$$, 'P0001', 'forbidden', 'set_integration_secrets on Acme is forbidden');
select throws_ok($$
  select public.transfer_ownership('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003')
$$, 'P0001', 'forbidden', 'transfer_ownership on Acme is forbidden');
select throws_ok($$
  select public.create_ticket('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004',
    'task', 'x', null, 'medium', null, null, null, null, 'a0', 'manual', null)
$$, 'P0001', 'project_not_found', 'create_ticket into an Acme project fails');
select throws_ok($$
  select public.move_ticket('10000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000026', 'done', null)
$$, 'P0001', 'not_found', 'move_ticket on an Acme ticket fails');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000026',
    '{"title":"hacked"}'::jsonb)
$$, 'P0001', 'not_found', 'update_ticket on an Acme ticket fails');
select throws_ok($$
  select public.set_ticket_labels('10000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000026',
    array['hack'])
$$, 'P0001', 'forbidden', 'set_ticket_labels on an Acme ticket fails');
-- Demo org id with an Acme ticket id: still not reachable.
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000026',
    '{"title":"hacked"}'::jsonb)
$$, 'P0001', 'not_found', 'update_ticket with a mismatched org id fails');
select throws_ok($$
  select * from public.get_integration_for_ingest('30000000-0000-4000-8000-000000000005')
$$, '42501', null, 'get_integration_for_ingest raises 42501');

select is((select status from public.invitation_preview('no-such-token')), 'invalid',
  'invitation_preview with a random token is invalid');
select is((select org_name from public.invitation_preview('no-such-token')), null,
  'invitation_preview with a random token returns no org name');

reset role;

select * from finish();
rollback;
