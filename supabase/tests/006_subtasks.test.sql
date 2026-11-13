-- Feature: subtasks (20261030001300_subtasks.sql).
-- Demo org 10..01; OPS 20..01, WEB 20..02; owner 00..01, ana 00..03 (member); token 40..01.
-- Seed: OPS-9 task 50..09, OPS-10 story 50..10 with subtasks OPS-13 (50..30) and OPS-14 (50..31),
-- OPS-2 bug 50..02, WEB-13 epic 50..13 with children, WEB-14 story 50..14.
begin;
create extension if not exists pgtap with schema extensions;

select plan(32);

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

-- create_ticket(org, project, type, title, parent, rank) as the caller.
create function pg_temp.new_ticket(p_project uuid, p_type public.ticket_type, p_title text, p_parent uuid,
                                   p_rank text, p_actor uuid default null)
returns public.tickets language sql as $$
  select public.create_ticket('10000000-0000-4000-8000-000000000001', p_project, p_type, p_title, null,
    'medium', null, p_parent, null, null, p_rank, case when p_actor is null then 'manual' else 'mcp' end::public.ticket_source,
    p_actor)
$$;

-- =====================================================================
-- Seed and view
-- =====================================================================
select results_eq(
  $$select key, parent_key from public.ticket_cards where type = 'subtask' order by number$$,
  $$values ('OPS-13'::text, 'OPS-10'::text), ('OPS-14'::text, 'OPS-10'::text)$$,
  'the seed has two subtasks of OPS-10 and ticket_cards exposes parent_key');

-- =====================================================================
-- Creation rules (as ana, member)
-- =====================================================================
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');

select lives_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub de una tarea',
    '50000000-0000-4000-8000-000000000009', 'zs1')
$$, 'a subtask can be created under a task of the same project');
select lives_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub de un bug',
    '50000000-0000-4000-8000-000000000002', 'zs2')
$$, 'a subtask can be created under a bug');
select is(
  (select key from public.tickets where title = 'Sub de una tarea') ~ '^OPS-[0-9]+$', true,
  'a subtask gets its own project key');
select throws_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000002', 'subtask', 'Sub de épica',
    '50000000-0000-4000-8000-000000000013', 'zs3')
$$, 'P0001', 'invalid_subtask_parent', 'a subtask cannot be a child of an epic');
select throws_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub de subtarea',
    '50000000-0000-4000-8000-000000000031', 'zs4')
$$, 'P0001', 'invalid_subtask_parent', 'a subtask cannot be a child of another subtask');
select throws_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub sin padre', null, 'zs5')
$$, 'P0001', 'subtask_requires_parent', 'a subtask must have a parent');
select throws_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub de otro proyecto',
    '50000000-0000-4000-8000-000000000014', 'zs6')
$$, 'P0001', 'invalid_subtask_parent', 'the parent must be in the same project');
select throws_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub inexistente',
    '50000000-0000-4000-8000-0000000000ee', 'zs7')
$$, 'P0001', 'invalid_subtask_parent', 'an unknown parent is rejected');
select throws_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'task', 'Tarea hija de tarea',
    '50000000-0000-4000-8000-000000000009', 'zs8')
$$, 'P0001', 'invalid_parent', 'a non-subtask still needs an epic parent');

-- =====================================================================
-- Updates: parent and type changes
-- =====================================================================
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000031',
    '{"type":"task"}'::jsonb)
$$, 'P0001', 'subtask_type_change', 'a subtask cannot be converted to another type');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000031',
    '{"type":"epic"}'::jsonb)
$$, 'P0001', 'subtask_type_change', 'a subtask cannot be converted to an epic');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009',
    '{"type":"subtask","parent_id":"50000000-0000-4000-8000-000000000010"}'::jsonb)
$$, 'P0001', 'subtask_type_change', 'a task cannot be converted to a subtask');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000010',
    '{"type":"epic"}'::jsonb)
$$, 'P0001', 'has_subtasks', 'a ticket with subtasks cannot become an epic');
select lives_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000010',
    '{"type":"task"}'::jsonb)
$$, 'a ticket with subtasks can switch between bug, task and story');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000031',
    '{"parent_id":null}'::jsonb)
$$, 'P0001', 'subtask_requires_parent', 'the parent of a subtask cannot be cleared');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000031',
    '{"parent_id":"50000000-0000-4000-8000-000000000030"}'::jsonb)
$$, 'P0001', 'invalid_subtask_parent', 'a subtask cannot be moved under a subtask');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009',
    '{"parent_id":"50000000-0000-4000-8000-000000000031"}'::jsonb)
$$, 'P0001', 'invalid_parent', 'a subtask cannot be the parent of a task');
select lives_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000031',
    '{"parent_id":"50000000-0000-4000-8000-000000000002"}'::jsonb)
$$, 'a subtask can be moved under another task, bug or story of the project');
select lives_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000031',
    '{"parent_id":"50000000-0000-4000-8000-000000000010"}'::jsonb)
$$, 'and back');

-- Closing a parent with open subtasks is allowed (the app warns).
select is(
  (public.move_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000010',
     'done', null)).status_category::text,
  'done', 'a parent with open subtasks can move to done');

-- =====================================================================
-- Service role (MCP) with a token actor
-- =====================================================================
select pg_temp.as_service();
select is(
  (pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub del agente',
     '50000000-0000-4000-8000-000000000003', 'zs9', '40000000-0000-4000-8000-000000000001')).source::text,
  'mcp', 'the service role creates a subtask with a token actor');
select throws_ok($$
  select pg_temp.new_ticket('20000000-0000-4000-8000-000000000001', 'subtask', 'Sub del agente sin padre',
    null, 'zs10', '40000000-0000-4000-8000-000000000001')
$$, 'P0001', 'subtask_requires_parent', 'the rules hold for the service role');

-- =====================================================================
-- Deletion: subtasks are deleted with their parent
-- =====================================================================
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
delete from public.tickets where id = '50000000-0000-4000-8000-000000000010';
select is(
  (select count(*)::int from public.tickets
    where id in ('50000000-0000-4000-8000-000000000010', '50000000-0000-4000-8000-000000000030',
                 '50000000-0000-4000-8000-000000000031')),
  3, 'a member cannot delete a parent (RLS) and its subtasks stay');

select pg_temp.as_user('00000000-0000-4000-8000-000000000001', 'owner@demo.local');
select lives_ok($$
  delete from public.tickets where id = '50000000-0000-4000-8000-000000000010'
$$, 'an admin deletes a ticket with subtasks');
select is(
  (select count(*)::int from public.tickets
    where id in ('50000000-0000-4000-8000-000000000030', '50000000-0000-4000-8000-000000000031')),
  0, 'its subtasks were deleted too');

select pg_temp.as_postgres();
select is(
  (select count(*)::int from public.activity
    where kind = 'ticket_deleted' and ticket_key in ('OPS-10', 'OPS-13', 'OPS-14')),
  3, 'each deleted ticket has a ticket_deleted activity row');

select pg_temp.as_user('00000000-0000-4000-8000-000000000001', 'owner@demo.local');
select lives_ok($$
  delete from public.tickets where id = '50000000-0000-4000-8000-000000000013'
$$, 'deleting an epic still works');
select is(
  (select parent_id from public.tickets where id = '50000000-0000-4000-8000-000000000014'),
  null, 'epic children are kept with no parent');

-- Project cascade with subtasks (review fix #9): OPS still has 'Sub de una
-- tarea' under OPS-9, plus one more inserted here.
select pg_temp.as_postgres();
insert into public.tickets (organization_id, project_id, type, title, parent_id, rank, reporter_id, last_actor_id)
values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'subtask',
        'OPS cascade subtask', '50000000-0000-4000-8000-000000000009', 'zz',
        '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001');
-- Integrations block a project delete (FK without cascade); drop OPS's first.
delete from public.integrations where project_id = '20000000-0000-4000-8000-000000000001';
select lives_ok($$
  delete from public.projects where id = '20000000-0000-4000-8000-000000000001'
$$, 'deleting a project with subtasks cascades cleanly');
select is(
  (select count(*)::int from public.tickets where project_id = '20000000-0000-4000-8000-000000000001'),
  0, 'the project cascade removed its tickets and subtasks');

-- Org cascade with subtasks (Acme: CORE 20..04, CORE-1 task 50..25).
insert into public.tickets (organization_id, project_id, type, title, parent_id, rank, reporter_id, last_actor_id)
values ('10000000-0000-4000-8000-000000000002', '20000000-0000-4000-8000-000000000004', 'subtask',
        'Acme subtask', '50000000-0000-4000-8000-000000000025', 'zz',
        '00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000005');
select lives_ok($$
  delete from public.organizations where id = '10000000-0000-4000-8000-000000000002'
$$, 'deleting an org with subtasks cascades cleanly');

select * from finish();
rollback;
