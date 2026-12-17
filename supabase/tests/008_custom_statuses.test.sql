-- Feature: custom project statuses (20261030001600_custom_statuses.sql).
-- Demo org 10..01: OPS 20..01, LOAD 20..03 (empty); admin 00..02, ana 00..03 (member).
-- Acme org 10..02: owner 00..05. Seed ticket OPS-9 (task) 50..09 starts in todo.
begin;
create extension if not exists pgtap with schema extensions;

select plan(33);

create function pg_temp.as_user(p_user uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true);
  perform set_config('app.actor_id', '', true);
  execute 'reset role';
  execute 'set local role authenticated';
end $$;

create function pg_temp.as_postgres() returns void
language plpgsql as $$
begin
  execute 'reset role';
  perform set_config('request.jwt.claims', '', true);
end $$;

create function pg_temp.status_id(p_project uuid, p_key text) returns uuid
language sql as $$
  select id from public.project_statuses where project_id = p_project and key = p_key
$$;

grant execute on function pg_temp.status_id(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Create
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-000000000002', 'admin@demo.local');

select is(
  (select key from public.create_project_status('10000000-0000-4000-8000-000000000001',
     '20000000-0000-4000-8000-000000000001', '  En espera ', 'in_progress')),
  'en_espera', 'create_project_status derives the key from the trimmed name');
select is(
  (select row(name, category, position, is_initial)::text from public.project_statuses
    where project_id = '20000000-0000-4000-8000-000000000001' and key = 'en_espera'),
  row('En espera', 'in_progress'::public.status_category, 4::smallint, false)::text,
  'the new status keeps its name and category and goes last, not initial');
select is(
  (select key from public.create_project_status('10000000-0000-4000-8000-000000000001',
     '20000000-0000-4000-8000-000000000001', 'Revisión QA', 'in_progress')),
  'revision_qa', 'keys drop accents and spaces');
select is(
  (select key from public.create_project_status('10000000-0000-4000-8000-000000000001',
     '20000000-0000-4000-8000-000000000001', '2.º intento', 'todo')),
  's_2_intento', 'a key never starts with a digit');
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', 'EN ESPERA', 'todo')$$,
  'P0001', 'status_name_taken', 'names are unique per project, case-insensitively');
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', '   ', 'todo')$$,
  'P0001', 'invalid_status_name', 'a blank name is rejected');
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', repeat('x', 41), 'todo')$$,
  'P0001', 'invalid_status_name', 'a name longer than 40 characters is rejected');
select throws_ok(
  $$insert into public.project_statuses (organization_id, project_id, key, category, position)
    values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'direct', 'todo', 9)$$,
  '42501', null, 'authenticated cannot insert statuses directly');

-- Limit: LOAD has 4 statuses; 16 more reach 20.
select lives_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000003', 'Estado ' || n, 'todo') from generate_series(1, 16) n$$,
  'an admin can add statuses up to 20');
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000003', 'Uno más', 'todo')$$,
  'P0001', 'status_limit_reached', 'a project has at most 20 statuses');

-- ---------------------------------------------------------------------------
-- Permissions
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', 'Bloqueado', 'todo')$$,
  'P0001', 'forbidden', 'a member cannot create statuses');
select throws_ok(
  $$select public.delete_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'en_espera'), null)$$,
  'P0001', 'forbidden', 'a member cannot delete statuses');

select pg_temp.as_user('00000000-0000-4000-8000-000000000005', 'owner@acme.local');
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', 'Intruso', 'todo')$$,
  'P0001', 'forbidden', 'an admin of another org cannot touch Demo statuses');
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000002',
      '20000000-0000-4000-8000-000000000001', 'Intruso', 'todo')$$,
  'P0001', 'project_not_found', 'a project of another org is not found under your own org');

select pg_temp.as_postgres();
set local role anon;
select throws_ok(
  $$select public.create_project_status('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', 'Anónimo', 'todo')$$,
  '42501', null, 'anon cannot execute create_project_status');

-- ---------------------------------------------------------------------------
-- Update, reorder, initial
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-000000000002', 'admin@demo.local');

select lives_ok(
  $$select public.update_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'todo'), 'Pendiente', 'todo')$$,
  'an admin can rename a default status');
select is(
  (select name from public.project_statuses where id = pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'todo')),
  'Pendiente', 'the default status keeps its key and gets the name');
select lives_ok(
  $$select public.update_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'in_review'), null, 'in_progress')$$,
  'a null name changes only the category');
select is(
  (select name from public.project_statuses where id = pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'in_review')),
  null, 'a default status keeps its translated label when the name is null');

-- OPS-9 moves into en_espera, then en_espera becomes a done status.
select lives_ok(
  $$select public.move_ticket('10000000-0000-4000-8000-000000000001',
      '50000000-0000-4000-8000-000000000009', 'en_espera', null, null)$$,
  'tickets can move into a custom status');
select lives_ok(
  $$select public.update_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'en_espera'), 'En espera', 'done')$$,
  'an admin can change the category');
select is(
  (select status_category from public.tickets where id = '50000000-0000-4000-8000-000000000009'),
  'done'::public.status_category, 'the tickets of the status follow its new category');

select throws_ok(
  $$select public.reorder_project_statuses('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001',
      array[pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'todo')])$$,
  'P0001', 'invalid_status_order', 'a reorder must list every status');
select lives_ok(
  $$select public.reorder_project_statuses('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001',
      (select array_agg(id order by position desc) from public.project_statuses
        where project_id = '20000000-0000-4000-8000-000000000001'))$$,
  'an admin can reorder the statuses');
select is(
  (select position from public.project_statuses where id = pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'todo')),
  6::smallint, 'positions follow the new order');

select lives_ok(
  $$select public.set_initial_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'revision_qa'))$$,
  'an admin can choose the initial status');
select is(
  (select array_agg(key) from public.project_statuses
    where project_id = '20000000-0000-4000-8000-000000000001' and is_initial),
  array['revision_qa'], 'there is exactly one initial status');

-- ---------------------------------------------------------------------------
-- Delete
-- ---------------------------------------------------------------------------
select throws_ok(
  $$select public.delete_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'revision_qa'), null)$$,
  'P0001', 'status_is_initial', 'the initial status cannot be deleted');
select throws_ok(
  $$select public.delete_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'en_espera'), null)$$,
  'P0001', 'invalid_target_status', 'a status with tickets needs a target');
select is(
  (select public.delete_project_status('10000000-0000-4000-8000-000000000001',
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'en_espera'),
      pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'in_progress'))),
  1, 'deleting moves the tickets and returns how many');
select is(
  (select row(s.key, t.status_category)::text from public.tickets t
     join public.project_statuses s on s.id = t.status_id
    where t.id = '50000000-0000-4000-8000-000000000009'),
  row('in_progress', 'in_progress'::public.status_category)::text,
  'the moved ticket is in the target status');
select is(
  (select new_value ->> 'key' from public.activity
    where ticket_id = '50000000-0000-4000-8000-000000000009' and field = 'status'
    order by id desc limit 1),
  'in_progress', 'the move is logged in the ticket activity');
select is(
  (select array_agg(position order by position) from public.project_statuses
    where project_id = '20000000-0000-4000-8000-000000000001'),
  array[0, 1, 2, 3, 4, 5]::smallint[], 'positions have no gaps after a delete');

select pg_temp.as_postgres();
select * from finish();
rollback;
