-- AC 11 (DB numbering), AC 13, AC 14 and the ticket / ingestion invariants of §4.3–§4.8 and §8.4.
-- Demo org 10..01; projects OPS 20..01, WEB 20..02, LOAD 20..03 (empty); ana = 00..03 (member);
-- Demo token principal 40..01; Demo generic integration 30..04 (-> WEB); Demo Sentry 30..01.
begin;
create extension if not exists pgtap with schema extensions;

select plan(74);

create function pg_temp.status_id(p_project uuid, p_key text) returns uuid
language sql as $$
  select id from public.project_statuses where project_id = p_project and key = p_key
$$;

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

create temp table ids (name text primary key, id uuid, n bigint);
grant all on ids to public;

-- =====================================================================
-- Numbering and key format (as ana, through create_ticket)
-- =====================================================================
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');

insert into ids (name, id)
select 'load' || g, (public.create_ticket('10000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000003', 'task', 'Carga ' || g, null, 'medium', null, null, null,
  null, 'a' || g, 'manual', null)).id
from generate_series(1, 3) g;

select results_eq(
  $$select number from public.tickets where project_id = '20000000-0000-4000-8000-000000000003' order by number$$,
  $$values (1), (2), (3)$$,
  'ticket numbers are sequential per project');
select is(
  (select count(*)::int from public.tickets
    where project_id = '20000000-0000-4000-8000-000000000003' and key ~ '^LOAD-[0-9]+$' and key = 'LOAD-' || number),
  3, 'ticket keys are <PROJECT>-<number>');
select is((select reporter_id from public.tickets where id = (select id from ids where name = 'load1')),
  '00000000-0000-4000-8000-000000000003'::uuid, 'reporter is the calling user');

-- =====================================================================
-- Epic rules (AC 13) and cross-project status
-- =====================================================================
select throws_ok($$
  select public.create_ticket('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000002',
    'epic', 'Epic con padre', null, 'medium', null, '50000000-0000-4000-8000-000000000013', null, null, 'z1', 'manual', null)
$$, 'P0001', 'epic_cannot_have_parent', 'an epic cannot have a parent');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000017',
    '{"parent_id":"50000000-0000-4000-8000-000000000018"}'::jsonb)
$$, 'P0001', 'invalid_parent', 'the parent must be an epic');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003',
    '{"parent_id":"50000000-0000-4000-8000-000000000013"}'::jsonb)
$$, 'P0001', 'invalid_parent', 'the parent must be in the same project');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000013',
    '{"type":"task"}'::jsonb)
$$, 'P0001', 'epic_has_children', 'an epic with children cannot change type');
select lives_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000017',
    '{"parent_id":"50000000-0000-4000-8000-000000000013"}'::jsonb)
$$, 'a ticket can be attached to an epic of its project');
select throws_ok($$
  update public.tickets set status_id = pg_temp.status_id('20000000-0000-4000-8000-000000000002', 'done')
   where id = '50000000-0000-4000-8000-000000000003'
$$, 'P0001', 'status_not_in_project', 'a status of another project is rejected');

-- =====================================================================
-- Activity: one row per changed field (AC 14)
-- =====================================================================
insert into ids (name, n)
select 'act_before', count(*) from public.activity where ticket_id = '50000000-0000-4000-8000-000000000003';

select lives_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000003',
    '{"title":"Panel de métricas de colas v2","priority":"high","type":"story"}'::jsonb)
$$, 'update_ticket with three fields');
select is(
  (select count(*) from public.activity where ticket_id = '50000000-0000-4000-8000-000000000003')
    - (select n from ids where name = 'act_before'),
  2::bigint, 'two changed fields produce two activity rows (type unchanged)');
select results_eq(
  $$select field from public.activity where ticket_id = '50000000-0000-4000-8000-000000000003'
     and kind = 'field_changed' order by field$$,
  $$values ('priority'::text), ('title'::text)$$,
  'the rows are for priority and title');
select is(
  (select count(*)::int from public.activity where ticket_id = '50000000-0000-4000-8000-000000000003'
     and kind = 'field_changed' and actor_id = '00000000-0000-4000-8000-000000000003' and actor_kind = 'user'),
  2, 'activity actor is the user');

-- =====================================================================
-- Spoofing and derived columns
-- =====================================================================
insert into public.tickets (organization_id, project_id, title, status_id, rank, reporter_id, last_actor_id, source)
values ('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001', 'Spoof',
        pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'done'), 'z5',
        '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'mcp');

select results_eq(
  $$select reporter_id, last_actor_id, source::text, status_category::text from public.tickets where title = 'Spoof'$$,
  $$values ('00000000-0000-4000-8000-000000000003'::uuid, '00000000-0000-4000-8000-000000000003'::uuid, 'manual', 'done')$$,
  'reporter, actor and source cannot be spoofed; status_category follows the status');
select throws_ok($$
  update public.tickets set status_category = 'todo' where title = 'Spoof'
$$, '42501', null, 'status_category has no update grant');

select pg_temp.as_postgres();
update public.tickets set status_category = 'todo' where title = 'Spoof';
select is((select status_category::text from public.tickets where title = 'Spoof'), 'done',
  'status_category is recomputed even when a write sends a wrong value');

-- =====================================================================
-- Service role: actor attribution
-- =====================================================================
select pg_temp.as_service();
select throws_ok($$
  update public.tickets set title = 'sin actor' where id = '50000000-0000-4000-8000-000000000001'
$$, 'P0001', 'actor_required', 'a service-role write without app.actor_id fails');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
    '{"title":"x"}'::jsonb, '40000000-0000-4000-8000-000000000002')
$$, 'P0001', 'actor_required', 'an actor from another org is rejected');
select lives_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000001',
    '{"title":"Configurar alertas de disponibilidad (bot)"}'::jsonb, '40000000-0000-4000-8000-000000000001')
$$, 'update_ticket with a token actor');
select is((select last_actor_id from public.tickets where id = '50000000-0000-4000-8000-000000000001'),
  '40000000-0000-4000-8000-000000000001'::uuid, 'the token is the last actor');
select results_eq(
  $$select actor_id, actor_kind from public.activity
     where ticket_id = '50000000-0000-4000-8000-000000000001' and field = 'title'$$,
  $$values ('40000000-0000-4000-8000-000000000001'::uuid, 'api_token'::text)$$,
  'the activity row is attributed to the token');
select lives_ok($$
  select public.create_ticket('10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000001',
    'task', 'Creado por el bot', null, 'low', null, null, null, array['bot','Bot'], 'z9', 'mcp',
    '40000000-0000-4000-8000-000000000001')
$$, 'create_ticket as service role with a token actor');
select results_eq(
  $$select reporter_id, source::text from public.tickets where title = 'Creado por el bot'$$,
  $$values ('40000000-0000-4000-8000-000000000001'::uuid, 'mcp'::text)$$,
  'the service-role ticket keeps source mcp and the token as reporter');
select is(
  (select count(*)::int from public.ticket_labels tl join public.tickets t on t.id = tl.ticket_id
    where t.title = 'Creado por el bot'),
  1, 'labels are deduplicated case-insensitively');

-- Comment by a token without app.actor_id: attributed to the author.
select pg_temp.as_service();
insert into public.comments (organization_id, ticket_id, author_id, body)
values ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000005',
        '40000000-0000-4000-8000-000000000001', 'Comentario del agente');
select results_eq(
  $$select actor_id, actor_kind from public.activity
     where ticket_id = '50000000-0000-4000-8000-000000000005' and kind = 'comment_added'$$,
  $$values ('40000000-0000-4000-8000-000000000001'::uuid, 'api_token'::text)$$,
  'comment_added is attributed to the token author');
select throws_ok($$
  insert into public.comments (organization_id, ticket_id, author_id, body)
  values ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000005',
          '40000000-0000-4000-8000-000000000002', 'Otro org')
$$, 'P0001', 'actor_required', 'a comment author from another org is rejected');

-- =====================================================================
-- Archived project guard
-- =====================================================================
select pg_temp.as_postgres();
insert into public.projects (id, organization_id, key, name)
values ('20000000-0000-4000-8000-0000000000aa', '10000000-0000-4000-8000-000000000001', 'ARCH', 'Archivado');
insert into public.tickets (id, organization_id, project_id, title, status_id, rank, reporter_id, last_actor_id, assignee_id)
values ('50000000-0000-4000-8000-0000000000aa', '10000000-0000-4000-8000-000000000001',
        '20000000-0000-4000-8000-0000000000aa', 'Ticket archivado',
        pg_temp.status_id('20000000-0000-4000-8000-0000000000aa', 'todo'), 'a0',
        '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000003');
update public.projects set archived_at = now() where id = '20000000-0000-4000-8000-0000000000aa';

select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-0000000000aa',
    '{"title":"x"}'::jsonb)
$$, 'P0001', 'project_archived', 'authenticated: update on an archived project fails');
select throws_ok($$
  insert into public.comments (organization_id, ticket_id, body)
  values ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-0000000000aa', 'hola')
$$, 'P0001', 'project_archived', 'authenticated: comment on an archived project is rejected');
select pg_temp.as_service();
select throws_ok($$
  select public.update_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-0000000000aa',
    '{"title":"x"}'::jsonb, '40000000-0000-4000-8000-000000000001')
$$, 'P0001', 'project_archived', 'service role: update on an archived project fails');
select pg_temp.as_postgres();
select throws_ok($$
  update public.tickets set title = 'x' where id = '50000000-0000-4000-8000-0000000000aa'
$$, 'P0001', 'project_archived', 'the trigger blocks any other field change');
select lives_ok($$
  update public.tickets set assignee_id = null where id = '50000000-0000-4000-8000-0000000000aa'
$$, 'unassigning a ticket of an archived project is allowed');

-- =====================================================================
-- accept_invitation requires a confirmed email
-- =====================================================================
insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-0000000000ff', 'authenticated',
  'authenticated', 'nuevo@demo.local', '', null, '{}', '{}', now(), now());
insert into public.invitations (organization_id, email, role, token)
values ('10000000-0000-4000-8000-000000000001', 'nuevo@demo.local', 'member', 'tok-unconfirmed');
select pg_temp.as_user('00000000-0000-4000-8000-0000000000ff', 'nuevo@demo.local');
select throws_ok($$ select public.accept_invitation('tok-unconfirmed') $$,
  'P0001', 'email_not_confirmed', 'accept_invitation rejects an unconfirmed email');
select throws_ok($$ select public.accept_invitation('tok-nope') $$,
  'P0001', 'invitation_invalid', 'accept_invitation rejects an unknown token');

-- =====================================================================
-- Ranks
-- =====================================================================
select pg_temp.as_postgres();
select is(private.rank_after(null), 'a0', 'rank_after(null) = a0');
select is(private.rank_after('a0'), 'a1', 'rank_after(a0) = a1');
select is(private.rank_after('a0VVV'), 'a1', 'rank_after(a0VVV) = a1');
select is(private.rank_after('az'), 'b00', 'rank_after(az) = b00');
select is(private.rank_after('Zz'), 'a0', 'rank_after(Zz) = a0');
select is(private.rank_after('b0z'), 'b10', 'rank_after(b0z) = b10');
select is(private.rank_after('Yzz'), 'Z0', 'rank_after(Yzz) = Z0');
select is(private.rank_after('a1V'), 'a2', 'rank_after(a1V) = a2');

select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select is(
  (public.move_ticket('10000000-0000-4000-8000-000000000001', (select id from ids where name = 'load1'),
     'in_review', null)).rank,
  'a0', 'a null-rank move into an empty column gives a0');
select is(
  (public.move_ticket('10000000-0000-4000-8000-000000000001', (select id from ids where name = 'load1'),
     'in_review', null)).rank,
  'a0', 'a null-rank move within the same status keeps the rank');
select ok(
  (public.move_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009',
     'done', null)).rank
  > all (select rank from public.tickets
          where project_id = '20000000-0000-4000-8000-000000000001'
            and status_id = pg_temp.status_id('20000000-0000-4000-8000-000000000001', 'done')
            and id <> '50000000-0000-4000-8000-000000000009'),
  'a null-rank move lands after every card of the target column');

-- 100 consecutive null-rank moves into the same column keep keys short.
select pg_temp.as_postgres();
insert into public.tickets (organization_id, project_id, title, status_id, rank, reporter_id, last_actor_id)
select '10000000-0000-4000-8000-000000000001', '20000000-0000-4000-8000-000000000003', 'Bulk ' || g,
       pg_temp.status_id('20000000-0000-4000-8000-000000000003', 'todo'), 'b' || lpad(g::text, 3, '0'),
       '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001'
from generate_series(1, 100) g;
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select is(
  (select count(*)::int from (
     select public.move_ticket('10000000-0000-4000-8000-000000000001', t.id, 'done', null)
       from (select id from public.tickets where title like 'Bulk %' order by number) t
   ) m),
  100, '100 null-rank moves');
select ok(
  (select max(char_length(rank)) from public.tickets
    where status_id = pg_temp.status_id('20000000-0000-4000-8000-000000000003', 'done')) <= 3,
  'after 100 null-rank moves the column keys are at most 3 characters');
select is(
  (select count(distinct rank)::int from public.tickets
    where status_id = pg_temp.status_id('20000000-0000-4000-8000-000000000003', 'done')),
  100, 'and all of them are distinct');

-- set_column_ranks
select is(
  public.set_column_ranks('10000000-0000-4000-8000-000000000001',
    pg_temp.status_id('20000000-0000-4000-8000-000000000003', 'todo'),
    array[(select id from ids where name = 'load2'), (select id from ids where name = 'load3'),
          (select id from ids where name = 'load1')],
    array['a5', 'a6', 'a7']),
  2, 'set_column_ranks updates only rows still in the status (load1 is in in_review)');
select is((select rank from public.tickets where id = (select id from ids where name = 'load2')), 'a5',
  'set_column_ranks wrote the new rank');
select throws_ok($$
  select public.set_column_ranks('10000000-0000-4000-8000-000000000001',
    pg_temp.status_id('20000000-0000-4000-8000-000000000003', 'todo'),
    array['50000000-0000-4000-8000-000000000001'::uuid], array['a0', 'a1'])
$$, 'P0001', 'invalid_rank', 'set_column_ranks rejects arrays of different lengths');

-- =====================================================================
-- apply_error_occurrence races (§8.4) — generic integration 30..04 -> WEB
-- =====================================================================
select pg_temp.as_postgres();
insert into public.integration_deliveries (id, organization_id, integration_id, delivery_key, raw_body)
select ('61000000-0000-4000-8000-00000000000' || g)::uuid, '10000000-0000-4000-8000-000000000001',
       '30000000-0000-4000-8000-000000000004', 'test:' || g, '{}'::jsonb
from generate_series(1, 9) g;

create function pg_temp.occ(p_delivery int, p_group uuid, p_version int, p_ticket uuid, p_action text,
                            p_comment boolean default false)
returns jsonb language sql as $$
  select public.apply_error_occurrence(
    '10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000004',
    ('61000000-0000-4000-8000-00000000000' || p_delivery)::uuid, 'gen:test-race', p_group, p_version, p_ticket,
    p_action, p_comment, 1,
    jsonb_build_object('source', 'webhook', 'title', 'Error: prueba de carrera', 'message', 'prueba de carrera',
                       'level', 'error', 'occurredAt', now()),
    jsonb_build_object('title', 'Error: prueba de carrera', 'description', 'Ticket de prueba', 'priority', 'high',
                       'labels', jsonb_build_array('error', 'webhook'), 'rank', 'zz' || p_delivery,
                       'source', 'webhook'))
$$;

create function pg_temp.grp() returns public.error_groups language sql as $$
  select * from public.error_groups
   where integration_id = '30000000-0000-4000-8000-000000000004' and fingerprint = 'gen:test-race'
$$;

select pg_temp.as_service();
select is(pg_temp.occ(1, null, null, null, 'create_group_and_ticket') ->> 'outcome', 'applied',
  'first occurrence creates the group and the ticket');
select is((select reporter_id from public.tickets where id = (pg_temp.grp()).ticket_id),
  '30000000-0000-4000-8000-000000000004'::uuid, 'the integration is the reporter');
select is(pg_temp.occ(2, null, null, null, 'create_group_and_ticket') ->> 'outcome', 'conflict',
  'a concurrent first occurrence gets conflict');
select is(
  pg_temp.occ(1, (pg_temp.grp()).id, (pg_temp.grp()).version, (pg_temp.grp()).ticket_id, 'increment') ->> 'outcome',
  'duplicate', 'reapplying the same delivery is a duplicate');
select is((pg_temp.grp()).occurrence_count, 1::bigint, 'the duplicate changed nothing');

-- create_ticket_for_existing_group CAS
select pg_temp.as_postgres();
delete from public.tickets where id = (pg_temp.grp()).ticket_id;
insert into ids (name, id, n) select 'g', (pg_temp.grp()).id, (pg_temp.grp()).version;
select pg_temp.as_service();
select is(pg_temp.occ(3, (select id from ids where name = 'g'), (select n::int from ids where name = 'g'), null,
  'create_ticket_for_existing_group') ->> 'outcome', 'applied', 'recreate after the ticket was deleted');
select is(pg_temp.occ(4, (select id from ids where name = 'g'), (select n::int from ids where name = 'g'), null,
  'create_ticket_for_existing_group') ->> 'outcome', 'conflict', 'a second recreate with the same version conflicts');
select results_eq($$select occurrence_count, count_at_last_comment from pg_temp.grp()$$,
  $$values (2::bigint, 2::bigint)$$, 'recreate adds the count and resets the comment throttle');

-- delete race: read (v, T), delete T, increment(v, T) -> conflict
update ids set id = (pg_temp.grp()).ticket_id, n = (pg_temp.grp()).version where name = 'g';
select pg_temp.as_postgres();
delete from public.tickets where id = (select id from ids where name = 'g');
select pg_temp.as_service();
select is(pg_temp.occ(5, (pg_temp.grp()).id, (select n::int from ids where name = 'g'),
  (select id from ids where name = 'g'), 'increment') ->> 'outcome', 'conflict',
  'increment after the ticket was deleted conflicts');

-- close race: read (v, T open), move T to done, increment(v, T) -> conflict
select is(pg_temp.occ(5, (pg_temp.grp()).id, (pg_temp.grp()).version, null,
  'create_ticket_for_existing_group') ->> 'outcome', 'applied', 'recreate again');
update ids set id = (pg_temp.grp()).ticket_id, n = (pg_temp.grp()).version where name = 'g';
select public.move_ticket('10000000-0000-4000-8000-000000000001', (select id from ids where name = 'g'), 'done',
  null, '30000000-0000-4000-8000-000000000004');
select is(pg_temp.occ(6, (pg_temp.grp()).id, (select n::int from ids where name = 'g'),
  (select id from ids where name = 'g'), 'increment') ->> 'outcome', 'conflict',
  'increment after the ticket was closed conflicts');

-- reopen race: read (v, T done), move T to in_progress, reopen(v, T) -> conflict
select public.move_ticket('10000000-0000-4000-8000-000000000001', (select id from ids where name = 'g'),
  'in_progress', null, '30000000-0000-4000-8000-000000000004');
select is(pg_temp.occ(6, (pg_temp.grp()).id, (select n::int from ids where name = 'g'),
  (select id from ids where name = 'g'), 'reopen') ->> 'outcome', 'conflict',
  'reopen after a user reopened the ticket conflicts');

-- successful reopen
select public.move_ticket('10000000-0000-4000-8000-000000000001', (select id from ids where name = 'g'), 'done',
  null, '30000000-0000-4000-8000-000000000004');
select is(pg_temp.occ(7, (pg_temp.grp()).id, (pg_temp.grp()).version, (select id from ids where name = 'g'),
  'reopen') ->> 'outcome', 'applied', 'reopen of a closed ticket');
select is((select status_category::text from public.tickets where id = (select id from ids where name = 'g')),
  'todo', 'the ticket is back in the initial status');
select ok((select count_at_last_comment = occurrence_count from pg_temp.grp()),
  'a reopen leaves count_at_last_comment = occurrence_count');
select is((select count(*)::int from public.comments
            where ticket_id = (select id from ids where name = 'g') and system_kind = 'error_regressed'),
  1, 'a regression comment was added');

-- =====================================================================
-- apply_error_signal: duplicate unresolved does not reopen twice (§8.3 step 5)
-- =====================================================================
select pg_temp.as_postgres();
insert into public.integration_deliveries (id, organization_id, integration_id, delivery_key, raw_body)
values ('62000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001',
        '30000000-0000-4000-8000-000000000001', 'issue:unresolved:4621849263', '{}'::jsonb);
select pg_temp.as_service();
select public.move_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000007', 'done',
  null, '30000000-0000-4000-8000-000000000001');
select is(
  public.apply_error_signal('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '62000000-0000-4000-8000-000000000001', 'sentry:4621849263', 'unresolved', '{}'::jsonb) ->> 'reopened',
  'true', 'an unresolved signal reopens a done ticket');
select public.move_ticket('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000007', 'done',
  null, '30000000-0000-4000-8000-000000000001');
select is(
  public.apply_error_signal('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    '62000000-0000-4000-8000-000000000001', 'sentry:4621849263', 'unresolved', '{}'::jsonb) ->> 'outcome',
  'duplicate', 'the same delivery again is a duplicate');
select is((select status_category::text from public.tickets where id = '50000000-0000-4000-8000-000000000007'),
  'done', 'and the ticket stays done');
select is(
  public.apply_error_signal('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
    null, 'sentry:no-such-issue', 'resolved', '{}'::jsonb) ->> 'outcome',
  'no_linked_ticket', 'a signal without a group reports no_linked_ticket');

-- =====================================================================
-- Locales and reserved slugs
-- =====================================================================
select pg_temp.as_postgres();
select throws_ok($$ update public.organizations set default_locale = 'fr' where slug = 'demo' $$,
  '23514', null, 'organizations reject an unsupported locale');
select throws_ok($$ update public.profiles set locale = 'fr' where id = '00000000-0000-4000-8000-000000000003' $$,
  '23514', null, 'profiles reject an unsupported locale');
select throws_ok($$ insert into public.organizations (name, slug) values ('Español', 'es') $$,
  '23514', null, 'es is a reserved slug');
select throws_ok($$ insert into public.organizations (name, slug) values ('English', 'en') $$,
  '23514', null, 'en is a reserved slug');

select * from finish();
rollback;
