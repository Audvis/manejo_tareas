-- Feature: notifications and watchers (20261030001700_notifications.sql).
-- Demo org 10..01, OPS 20..01; owner 00..01, admin 00..02, ana 00..03 (member), viewer 00..04.
-- Acme owner 00..05. Sentry integration 30..01. Seed: OPS-9 (50..09) unassigned, todo;
-- OPS-11 (50..11) done, assigned to admin.
begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

create function pg_temp.as_user(p_user uuid, p_email text) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims',
    json_build_object('sub', p_user, 'role', 'authenticated', 'email', p_email)::text, true);
  perform set_config('app.actor_id', '', true);
  execute 'reset role';
  execute 'set local role authenticated';
end $$;

create function pg_temp.as_integration() returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform set_config('app.actor_id', '30000000-0000-4000-8000-000000000001', true);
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

-- Notifications of a user about one ticket, as "kind:actor_kind" in order.
create function pg_temp.notes(p_user uuid, p_ticket uuid) returns text[]
language sql as $$
  select coalesce(array_agg(kind || ':' || actor_kind order by id), '{}')
    from public.notifications where recipient_id = p_user and ticket_id = p_ticket
$$;

create function pg_temp.watchers(p_ticket uuid) returns uuid[]
language sql as $$
  select coalesce(array_agg(user_id order by user_id), '{}')
    from public.ticket_watchers where ticket_id = p_ticket
$$;

select pg_temp.as_postgres();
delete from public.notifications;
delete from public.ticket_watchers;

-- ---------------------------------------------------------------------------
-- Assignment
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-000000000002', 'admin@demo.local');
update public.tickets set assignee_id = '00000000-0000-4000-8000-000000000003'
 where id = '50000000-0000-4000-8000-000000000009';

select pg_temp.as_postgres();
select is(pg_temp.notes('00000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000009'),
  array['assigned:user'], 'the new assignee is notified');
select is(
  (select row(ticket_key, ticket_title, actor_name, read_at)::text from public.notifications
    where recipient_id = '00000000-0000-4000-8000-000000000003'),
  row('OPS-9', 'Documentar el runbook de incidentes',
      (select display_name from public.profiles where id = '00000000-0000-4000-8000-000000000002'),
      null::timestamptz)::text,
  'the notification keeps the ticket key, title and actor name, unread');
select is(pg_temp.watchers('50000000-0000-4000-8000-000000000009'),
  array['00000000-0000-4000-8000-000000000003'::uuid], 'the assignee starts watching');
select is(pg_temp.notes('00000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000009'),
  '{}'::text[], 'the actor is never notified');

select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
update public.tickets set assignee_id = '00000000-0000-4000-8000-000000000003'
 where id = '50000000-0000-4000-8000-000000000001';
select pg_temp.as_postgres();
select is(pg_temp.notes('00000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000001'),
  '{}'::text[], 'assigning yourself notifies nobody');

-- ---------------------------------------------------------------------------
-- Comments and mentions
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-000000000001', 'owner@demo.local');
insert into public.comments (organization_id, ticket_id, body) values
  ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009',
   'Revisa esto [@Viewer](#mention-00000000-0000-4000-8000-000000000004) por favor');

select pg_temp.as_postgres();
select is(pg_temp.notes('00000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000009'),
  array['assigned:user', 'commented:user'], 'watchers are told about new comments');
select is(pg_temp.notes('00000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000009'),
  array['mentioned:user'], 'a mentioned member is notified, even a viewer');
select is(
  (select data ->> 'source' from public.notifications
    where recipient_id = '00000000-0000-4000-8000-000000000004'),
  'comment', 'the mention says it came from a comment');
select ok(
  (select data ->> 'excerpt' from public.notifications
    where recipient_id = '00000000-0000-4000-8000-000000000003' and kind = 'commented') like 'Revisa esto%',
  'the comment notification carries an excerpt');
select is(pg_temp.watchers('50000000-0000-4000-8000-000000000009'),
  array['00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000003'::uuid],
  'commenting makes you a watcher; a mention does not');

-- A mentioned watcher gets one notification, not two; editing only notifies new mentions.
select pg_temp.as_user('00000000-0000-4000-8000-000000000002', 'admin@demo.local');
insert into public.comments (organization_id, ticket_id, body) values
  ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009',
   '[@Ana](#mention-00000000-0000-4000-8000-000000000003) mira');
update public.comments set body = body || ' y [@Ana](#mention-00000000-0000-4000-8000-000000000003)'
 where body like '%mira';
select pg_temp.as_postgres();
select is(pg_temp.notes('00000000-0000-4000-8000-000000000003', '50000000-0000-4000-8000-000000000009'),
  array['assigned:user', 'commented:user', 'mentioned:user'],
  'a mentioned watcher gets only the mention, and re-saving the same mention adds nothing');

select pg_temp.as_user('00000000-0000-4000-8000-000000000002', 'admin@demo.local');
update public.comments set body = body || ' cc [@Viewer](#mention-00000000-0000-4000-8000-000000000004)'
 where body like '%mira%';
select pg_temp.as_postgres();
select is(pg_temp.notes('00000000-0000-4000-8000-000000000004', '50000000-0000-4000-8000-000000000009'),
  array['mentioned:user', 'mentioned:user'], 'a mention added by an edit is notified');

-- Mentions of non-members are ignored.
select pg_temp.as_user('00000000-0000-4000-8000-000000000002', 'admin@demo.local');
insert into public.comments (organization_id, ticket_id, body) values
  ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009',
   'hola [@Acme](#mention-00000000-0000-4000-8000-000000000005)');
select pg_temp.as_postgres();
select is(
  (select count(*)::int from public.notifications where recipient_id = '00000000-0000-4000-8000-000000000005'),
  0, 'a user outside the organization is never notified');

-- Description mentions: only new ones.
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
update public.tickets set description = 'Ver con [@Admin](#mention-00000000-0000-4000-8000-000000000002)'
 where id = '50000000-0000-4000-8000-000000000009';
update public.tickets set description = description || '.'
 where id = '50000000-0000-4000-8000-000000000009';
select pg_temp.as_postgres();
select is(
  (select array_agg(kind::text || ':' || (data ->> 'source')) from public.notifications
    where recipient_id = '00000000-0000-4000-8000-000000000002'),
  array['mentioned:description'], 'a description mention is notified once');

-- ---------------------------------------------------------------------------
-- Status changes
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select public.move_ticket('10000000-0000-4000-8000-000000000001',
  '50000000-0000-4000-8000-000000000009', 'in_review', null, null);
select pg_temp.as_postgres();
select is(
  (select count(*)::int from public.notifications
    where ticket_id = '50000000-0000-4000-8000-000000000009' and kind = 'status_changed'
      and recipient_id in ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002')),
  2, 'watchers are told about status changes');
select is(
  (select data #>> '{status,key}' from public.notifications
    where recipient_id = '00000000-0000-4000-8000-000000000001' and kind = 'status_changed'),
  'in_review', 'the notification names the new status');
select is(
  (select count(*)::int from public.notifications
    where recipient_id = '00000000-0000-4000-8000-000000000003' and kind = 'status_changed'),
  0, 'the watcher who moved the ticket is not notified');

-- ---------------------------------------------------------------------------
-- Integrations
-- ---------------------------------------------------------------------------
select pg_temp.as_postgres();
insert into public.ticket_watchers (organization_id, ticket_id, user_id) values
  ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000011',
   '00000000-0000-4000-8000-000000000002');
select pg_temp.as_integration();
update public.tickets
   set status_id = (select id from public.project_statuses
                     where project_id = '20000000-0000-4000-8000-000000000001' and is_initial)
 where id = '50000000-0000-4000-8000-000000000011';
select pg_temp.as_postgres();
select is(pg_temp.notes('00000000-0000-4000-8000-000000000002', '50000000-0000-4000-8000-000000000011'),
  array['error_reopened:integration'], 'an integration reopening a closed ticket notifies its watchers');

select pg_temp.as_integration();
select lives_ok(
  $$select public.create_ticket('10000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000001', 'bug', 'Nuevo error de prueba', null, 'high', null, null,
      null, null, 'zzz', 'sentry', '30000000-0000-4000-8000-000000000001')$$,
  'an integration can create an error ticket');
select pg_temp.as_postgres();
select is(
  (select array_agg(recipient_id order by recipient_id) from public.notifications n
     join public.tickets t on t.id = n.ticket_id
    where t.title = 'Nuevo error de prueba' and n.kind = 'error_created'),
  (select case when t.assignee_id is not null then array[t.assignee_id]
               else array['00000000-0000-4000-8000-000000000001'::uuid,
                          '00000000-0000-4000-8000-000000000002'::uuid] end
     from public.tickets t where t.title = 'Nuevo error de prueba'),
  'a new error ticket notifies its assignee, or the org admins when unassigned');

-- System comments (error summaries) notify nobody.
select is(
  (select count(*)::int from public.notifications where kind = 'commented' and actor_kind = 'integration'),
  0, 'integration system comments are not notified');

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------
select pg_temp.as_user('00000000-0000-4000-8000-000000000003', 'ana@demo.local');
select is(
  (select count(*)::int from public.notifications where recipient_id <> '00000000-0000-4000-8000-000000000003'),
  0, 'you only see your own notifications');
select lives_ok(
  $$update public.notifications set read_at = now() where read_at is null$$,
  'you can mark your notifications read');
select is(
  (select count(*)::int from public.notifications where read_at is null),
  0, 'all of them are read now');
select throws_ok(
  $$update public.notifications set kind = 'assigned'$$,
  '42501', null, 'nothing but read_at can change');
select throws_ok(
  $$insert into public.notifications (organization_id, recipient_id, kind, ticket_id, ticket_key, ticket_title, actor_kind)
    values ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'assigned',
            '50000000-0000-4000-8000-000000000009', 'OPS-9', 'x', 'user')$$,
  '42501', null, 'clients cannot create notifications');

select lives_ok(
  $$delete from public.ticket_watchers where ticket_id = '50000000-0000-4000-8000-000000000009'$$,
  'you can unwatch');
select is(pg_temp.watchers('50000000-0000-4000-8000-000000000009'),
  array['00000000-0000-4000-8000-000000000001'::uuid, '00000000-0000-4000-8000-000000000002'::uuid],
  'unwatching removes only your own watch');
select lives_ok(
  $$insert into public.ticket_watchers (organization_id, ticket_id)
    values ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009')$$,
  'you can watch a ticket of your organization');
select throws_ok(
  $$insert into public.ticket_watchers (organization_id, ticket_id, user_id)
    values ('10000000-0000-4000-8000-000000000001', '50000000-0000-4000-8000-000000000009',
            '00000000-0000-4000-8000-000000000002')$$,
  '42501', null, 'you cannot make someone else watch');

select pg_temp.as_postgres();
set local role anon;
select throws_ok($$select count(*) from public.notifications$$, '42501', null,
  'anon cannot read notifications');

select pg_temp.as_postgres();
select * from finish();
rollback;
