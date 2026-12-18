-- In-app notifications and ticket watchers.
--
-- Notifications are written by triggers, never by clients:
--   * assigned        someone assigns you a ticket
--   * mentioned       someone mentions you in a comment or a description
--   * commented       a comment on a ticket you watch
--   * status_changed  a status change on a ticket you watch
--   * error_created   an integration creates a ticket (to its assignee, else the org admins)
--   * error_reopened  an integration reopens a closed ticket (to its watchers)
-- Nobody is notified of their own actions. A mention is written in Markdown as
-- [@Display Name](#mention-<user uuid>).
--
-- You watch the tickets you create, are assigned or comment on, and can watch or
-- unwatch any ticket of your organization.

create type public.notification_kind as enum (
  'assigned', 'mentioned', 'commented', 'status_changed', 'error_created', 'error_reopened'
);

create table public.ticket_watchers (
  organization_id uuid not null,
  ticket_id uuid not null,
  user_id uuid not null default auth.uid(),
  created_at timestamptz not null default now(),
  primary key (ticket_id, user_id),
  foreign key (organization_id, ticket_id)
    references public.tickets (organization_id, id) on delete cascade,
  -- Leaving the organization stops every watch in it.
  foreign key (organization_id, user_id)
    references public.organization_members (organization_id, user_id) on delete cascade
);

create index ticket_watchers_user_idx on public.ticket_watchers (user_id);
create index ticket_watchers_org_user_idx on public.ticket_watchers (organization_id, user_id);

create table public.notifications (
  id bigint generated always as identity primary key,
  organization_id uuid not null,
  recipient_id uuid not null,
  kind public.notification_kind not null,
  ticket_id uuid not null,
  ticket_key text not null,
  ticket_title text not null,
  actor_id uuid null references public.principals (id) on delete set null,
  actor_kind text not null check (actor_kind in ('user', 'api_token', 'integration', 'system')),
  actor_name text null,
  data jsonb not null default '{}'::jsonb,
  read_at timestamptz null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, ticket_id)
    references public.tickets (organization_id, id) on delete cascade,
  foreign key (organization_id, recipient_id)
    references public.organization_members (organization_id, user_id) on delete cascade
);

create index notifications_recipient_idx on public.notifications (recipient_id, organization_id, id desc);
create index notifications_unread_idx on public.notifications (recipient_id, organization_id)
  where read_at is null;
create index notifications_ticket_idx on public.notifications (ticket_id);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

/** Users mentioned in a Markdown text, as [@Name](#mention-<uuid>). */
create or replace function private.mentioned_users(p_text text)
returns uuid[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(array_agg(distinct m[1]::uuid), '{}')
    from regexp_matches(coalesce(p_text, ''),
      '\(#mention-([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})\)', 'g') as m
$$;

/** Watches a ticket on behalf of a user member of its organization (no-op otherwise). */
create or replace function private.watch_ticket(p_org uuid, p_ticket uuid, p_user uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.ticket_watchers (organization_id, ticket_id, user_id)
  select p_org, p_ticket, p_user
   where p_user is not null
     and exists (select 1 from public.organization_members m
                  where m.organization_id = p_org and m.user_id = p_user)
  on conflict do nothing
$$;

/**
 * Writes one notification per recipient: never to the actor, only to user members
 * of the organization, and keeping each user's newest 200 per organization.
 */
create or replace function private.notify(
  p_org uuid,
  p_recipients uuid[],
  p_kind public.notification_kind,
  p_ticket uuid,
  p_actor uuid,
  p_data jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_title text;
  v_actor_kind text := private.actor_kind(p_actor);
  v_actor_name text;
  v_recipient uuid;
begin
  if p_recipients is null or cardinality(p_recipients) = 0 then
    return;
  end if;
  select t.key, t.title into v_key, v_title from public.tickets t where t.id = p_ticket;
  if v_key is null then
    return;
  end if;
  select p.display_name into v_actor_name from public.principals p where p.id = p_actor;

  for v_recipient in
    select distinct r
      from unnest(p_recipients) r
     where r is not null
       and r is distinct from p_actor
       and exists (select 1 from public.organization_members m
                    where m.organization_id = p_org and m.user_id = r)
  loop
    insert into public.notifications
      (organization_id, recipient_id, kind, ticket_id, ticket_key, ticket_title,
       actor_id, actor_kind, actor_name, data)
    values
      (p_org, v_recipient, p_kind, p_ticket, v_key, v_title,
       p_actor, v_actor_kind, v_actor_name, coalesce(p_data, '{}'::jsonb));

    delete from public.notifications n
     where n.recipient_id = v_recipient
       and n.organization_id = p_org
       and n.id <= (select n2.id from public.notifications n2
                     where n2.recipient_id = v_recipient and n2.organization_id = p_org
                     order by n2.id desc offset 200 limit 1);
  end loop;
end
$$;

create or replace function private.ticket_watchers_of(p_ticket uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(w.user_id), '{}') from public.ticket_watchers w where w.ticket_id = p_ticket
$$;

create or replace function private.org_admins(p_org uuid)
returns uuid[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(m.user_id), '{}')
    from public.organization_members m
   where m.organization_id = p_org and m.role in ('admin', 'owner')
$$;

-- ---------------------------------------------------------------------------
-- Ticket events, read from the activity log
-- ---------------------------------------------------------------------------

create or replace function private.notify_from_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ticket public.tickets;
  v_old_cat public.status_category;
  v_status jsonb;
  v_mentions uuid[];
begin
  if new.ticket_id is null then
    return new;
  end if;

  if new.kind = 'ticket_created' then
    select * into v_ticket from public.tickets t where t.id = new.ticket_id;
    if v_ticket.id is null then
      return new;
    end if;
    if new.actor_kind = 'user' then
      perform private.watch_ticket(new.organization_id, new.ticket_id, new.actor_id);
    end if;
    perform private.watch_ticket(new.organization_id, new.ticket_id, v_ticket.assignee_id);

    if new.actor_kind = 'integration' then
      perform private.notify(new.organization_id,
        case when v_ticket.assignee_id is not null then array[v_ticket.assignee_id]
             else private.org_admins(new.organization_id) end,
        'error_created', new.ticket_id, new.actor_id);
    elsif v_ticket.assignee_id is not null then
      perform private.notify(new.organization_id, array[v_ticket.assignee_id],
        'assigned', new.ticket_id, new.actor_id);
    end if;

    v_mentions := private.mentioned_users(v_ticket.description);
    perform private.notify(new.organization_id, v_mentions, 'mentioned', new.ticket_id, new.actor_id,
      jsonb_build_object('source', 'description'));
    return new;
  end if;

  if new.kind <> 'field_changed' then
    return new;
  end if;

  if new.field = 'assignee' and new.new_value ? 'id' then
    perform private.watch_ticket(new.organization_id, new.ticket_id, (new.new_value ->> 'id')::uuid);
    perform private.notify(new.organization_id, array[(new.new_value ->> 'id')::uuid],
      'assigned', new.ticket_id, new.actor_id);

  elsif new.field = 'status' then
    select jsonb_build_object('id', s.id, 'key', s.key, 'name', s.name) into v_status
      from public.project_statuses s where s.id = (new.new_value ->> 'id')::uuid;
    select s.category into v_old_cat
      from public.project_statuses s where s.id = (new.old_value ->> 'id')::uuid;
    if new.actor_kind = 'integration' and v_old_cat = 'done' then
      perform private.notify(new.organization_id, private.ticket_watchers_of(new.ticket_id),
        'error_reopened', new.ticket_id, new.actor_id, jsonb_build_object('status', v_status));
    else
      perform private.notify(new.organization_id, private.ticket_watchers_of(new.ticket_id),
        'status_changed', new.ticket_id, new.actor_id, jsonb_build_object('status', v_status));
    end if;

  elsif new.field = 'description' then
    -- Only people mentioned for the first time in this edit.
    select coalesce(array_agg(u), '{}') into v_mentions
      from unnest(private.mentioned_users(new.new_value #>> '{}')) u
     where u <> all (private.mentioned_users(new.old_value #>> '{}'));
    perform private.notify(new.organization_id, v_mentions, 'mentioned', new.ticket_id, new.actor_id,
      jsonb_build_object('source', 'description'));
  end if;

  return new;
end
$$;

create trigger t50_notify after insert on public.activity
  for each row execute function private.notify_from_activity();

-- ---------------------------------------------------------------------------
-- Comments: mentions, then the other watchers
-- ---------------------------------------------------------------------------

create or replace function private.notify_from_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_mentions uuid[];
  v_excerpt text;
begin
  if new.kind <> 'user' then
    return new;   -- system comments (error summaries, reopen notes) notify nobody
  end if;
  v_excerpt := left(new.body, 300);

  if tg_op = 'INSERT' then
    v_mentions := private.mentioned_users(new.body);
    perform private.notify(new.organization_id, v_mentions, 'mentioned', new.ticket_id, new.author_id,
      jsonb_build_object('source', 'comment', 'comment_id', new.id, 'excerpt', v_excerpt));
    perform private.notify(new.organization_id,
      array(select w from unnest(private.ticket_watchers_of(new.ticket_id)) w
             where w <> all (v_mentions)),
      'commented', new.ticket_id, new.author_id,
      jsonb_build_object('comment_id', new.id, 'excerpt', v_excerpt));
    perform private.watch_ticket(new.organization_id, new.ticket_id, new.author_id);
  elsif new.body is distinct from old.body then
    select coalesce(array_agg(u), '{}') into v_mentions
      from unnest(private.mentioned_users(new.body)) u
     where u <> all (private.mentioned_users(old.body));
    perform private.notify(new.organization_id, v_mentions, 'mentioned', new.ticket_id, new.author_id,
      jsonb_build_object('source', 'comment', 'comment_id', new.id, 'excerpt', v_excerpt));
  end if;
  return new;
end
$$;

create trigger t60_notify after insert or update of body on public.comments
  for each row execute function private.notify_from_comment();

-- ---------------------------------------------------------------------------
-- Existing tickets: their assignee, their reporter and the people who commented
-- start watching them, as they would have if watchers had always existed.
-- ---------------------------------------------------------------------------

insert into public.ticket_watchers (organization_id, ticket_id, user_id)
select distinct w.organization_id, w.ticket_id, w.user_id
  from (
    select t.organization_id, t.id as ticket_id, t.assignee_id as user_id
      from public.tickets t where t.assignee_id is not null
    union all
    select t.organization_id, t.id, t.reporter_id
      from public.tickets t where t.reporter_id is not null
    union all
    select c.organization_id, c.ticket_id, c.author_id
      from public.comments c where c.kind = 'user'
  ) w
  join public.organization_members m
    on m.organization_id = w.organization_id and m.user_id = w.user_id
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- Privileges and row level security
-- ---------------------------------------------------------------------------

alter table public.ticket_watchers enable row level security;
alter table public.notifications enable row level security;

revoke all on public.ticket_watchers, public.notifications from anon, authenticated;
grant select, delete on public.ticket_watchers to authenticated;
grant insert (organization_id, ticket_id) on public.ticket_watchers to authenticated;
grant select on public.notifications to authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, insert, update, delete on public.ticket_watchers, public.notifications to service_role;

-- Any member, viewers included, sees who watches a ticket and watches for themself.
create policy ticket_watchers_select on public.ticket_watchers for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy ticket_watchers_insert on public.ticket_watchers for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and (select private.is_org_member(organization_id))
  );
create policy ticket_watchers_delete on public.ticket_watchers for delete to authenticated
  using (user_id = (select auth.uid()));

-- Your own notifications only; the only change you can make is marking them read.
create policy notifications_select on public.notifications for select to authenticated
  using (recipient_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

revoke execute on function
  private.mentioned_users(text),
  private.watch_ticket(uuid, uuid, uuid),
  private.notify(uuid, uuid[], public.notification_kind, uuid, uuid, jsonb),
  private.ticket_watchers_of(uuid),
  private.org_admins(uuid),
  private.notify_from_activity(),
  private.notify_from_comment()
from public, anon, authenticated;

-- Realtime: the notification bell listens for its own new rows (RLS applies).
alter publication supabase_realtime add table public.notifications;
