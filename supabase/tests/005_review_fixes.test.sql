-- Review fixes round 1 (migration …1100): org creation flag in the DB, rank-only rebalances,
-- token revocation, attachment bucket limit.
-- Demo org 10..01; OPS project 20..01 (todo column: tickets 50..03, 05, 07, 09);
-- owner = 00..01, ana = 00..03 (member); token 40..01.
begin;
create extension if not exists pgtap with schema extensions;

select plan(17);

create function pg_temp.as_user(p_user uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true);
  perform set_config('app.actor_id', '', true);
  execute 'reset role';
  execute 'set local role authenticated';
end $$;

create function pg_temp.as_service() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('app.actor_id', '', true);
  execute 'reset role';
  execute 'set local role service_role';
end $$;

create function pg_temp.as_postgres() returns void
language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
  perform set_config('app.actor_id', '', true);
end $$;

-- =====================================================================
-- Org creation flag (#2): closed by default, opened only by sync_app_settings
-- =====================================================================
select ok(not private.org_creation_enabled(), 'org creation is closed until the app syncs the flag');
select ok(not has_function_privilege('authenticated', 'public.sync_app_settings(boolean, bigint)', 'EXECUTE'),
  'authenticated cannot execute sync_app_settings');
select ok(not has_function_privilege('anon', 'public.sync_app_settings(boolean, bigint)', 'EXECUTE'),
  'anon cannot execute sync_app_settings');

select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select throws_ok($$ select public.create_organization('Nueva', 'nueva-org') $$,
  'P0001', 'org_creation_disabled', 'create_organization is rejected while the flag is unset');
select throws_ok($$ select public.sync_app_settings(true, 26214400) $$,
  '42501', null, 'a signed-in user cannot open org creation');

select pg_temp.as_service();
select lives_ok($$ select public.sync_app_settings(true, 10485760) $$, 'service role syncs the settings');
select throws_ok($$ select public.sync_app_settings(true, 1) $$,
  'P0001', 'validation_failed', 'the bucket limit must be between 1 and 50 MiB');

select pg_temp.as_postgres();
select is((select file_size_limit from storage.buckets where id = 'attachments'), 10485760::bigint,
  'the attachments bucket limit follows the synced value');

select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select is((public.create_organization('Nueva', 'nueva-org')).slug, 'nueva-org',
  'create_organization works once the flag is synced to true');

select pg_temp.as_service();
select public.sync_app_settings(false, 26214400);
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select throws_ok($$ select public.create_organization('Otra', 'otra-org') $$,
  'P0001', 'org_creation_disabled', 'syncing false closes org creation again');

-- =====================================================================
-- Rank-only rebalance (#3): updated_at, last_actor_id and activity untouched
-- =====================================================================
select pg_temp.as_postgres();
create temp table before_rebalance as
  select id, rank, updated_at, last_actor_id from public.tickets
   where project_id = '20000000-0000-4000-8000-000000000001'
     and status_id = (select status_id from public.tickets where id = '50000000-0000-4000-8000-000000000003');
grant select on before_rebalance to public;
create temp table activity_before as
  select count(*)::int as n from public.activity where ticket_id in (select id from before_rebalance);
grant select on activity_before to public;

select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select is(
  public.set_column_ranks('10000000-0000-4000-8000-000000000001',
    (select status_id from public.tickets where id = '50000000-0000-4000-8000-000000000003'),
    (select array_agg(id order by rank, id) from before_rebalance),
    (select array_agg('b' || lpad(n::text, 3, '0') order by n)
       from generate_series(1, (select count(*)::int from before_rebalance)) n)),
  (select count(*)::int from before_rebalance),
  'set_column_ranks rewrites every rank of the column');

select pg_temp.as_postgres();
select is(
  (select count(*)::int from public.tickets t join before_rebalance b using (id) where t.rank = b.rank),
  0, 'every rank in the column changed');
select is(
  (select count(*)::int from public.tickets t join before_rebalance b using (id)
    where t.updated_at is distinct from b.updated_at),
  0, 'a rebalance keeps updated_at of every rebalanced ticket');
select is(
  (select count(*)::int from public.tickets t join before_rebalance b using (id)
    where t.last_actor_id is distinct from b.last_actor_id),
  0, 'a rebalance keeps last_actor_id of every rebalanced ticket');
select is(
  (select count(*)::int from public.activity where ticket_id in (select id from before_rebalance)),
  (select n from activity_before), 'a rebalance writes no activity');

-- A normal rank change outside set_column_ranks still touches the ticket.
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
update public.tickets set rank = 'c000' where id = '50000000-0000-4000-8000-000000000003';
select pg_temp.as_postgres();
select isnt(
  (select updated_at from public.tickets where id = '50000000-0000-4000-8000-000000000003'),
  (select updated_at from before_rebalance where id = '50000000-0000-4000-8000-000000000003'),
  'a rank change outside a rebalance still bumps updated_at');

-- =====================================================================
-- Token revocation is final (#7)
-- =====================================================================
update public.api_tokens set revoked_at = now() where id = '40000000-0000-4000-8000-000000000001';
select throws_ok($$
  update public.api_tokens set revoked_at = null where id = '40000000-0000-4000-8000-000000000001'
$$, 'P0001', 'forbidden', 'a revoked token cannot be un-revoked');

select * from finish();
rollback;
