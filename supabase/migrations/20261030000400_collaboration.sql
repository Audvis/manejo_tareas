-- design §4.4 and §4.6: comments, attachments, activity and the activity triggers.

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  ticket_id uuid not null,
  author_id uuid not null references public.principals (id),
  kind public.comment_kind not null default 'user',
  body text not null check (char_length(body) between 1 and 20000),
  system_kind text null,
  metadata jsonb not null default '{}'::jsonb,
  -- FK to integration_deliveries is added in migration …0600.
  delivery_id uuid null,
  edited_at timestamptz null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, ticket_id)
    references public.tickets (organization_id, id) on delete cascade,
  unique (organization_id, id)
);

create index comments_ticket_created_idx on public.comments (ticket_id, created_at);
create index comments_organization_id_idx on public.comments (organization_id);

create table public.attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  ticket_id uuid not null,
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 255),
  mime_type text not null,
  size_bytes bigint not null check (size_bytes > 0),
  uploaded_by uuid not null references public.principals (id),
  created_at timestamptz not null default now(),
  foreign key (organization_id, ticket_id)
    references public.tickets (organization_id, id) on delete cascade,
  unique (organization_id, id),
  check (starts_with(storage_path, organization_id::text || '/' || ticket_id::text || '/'))
);

create index attachments_ticket_idx on public.attachments (ticket_id, created_at);
create index attachments_organization_id_idx on public.attachments (organization_id);

create table public.activity (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id) on delete cascade,
  ticket_id uuid null,
  ticket_key text not null,
  actor_id uuid null references public.principals (id),
  actor_kind text not null check (actor_kind in ('user', 'api_token', 'integration', 'system')),
  kind public.activity_kind not null,
  field text null
    check (field in ('title', 'description', 'status', 'priority', 'assignee', 'due_date', 'parent', 'type')),
  old_value jsonb null,
  new_value jsonb null,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  foreign key (organization_id, ticket_id)
    references public.tickets (organization_id, id) on delete set null (ticket_id)
);

create index activity_ticket_created_idx on public.activity (ticket_id, created_at);
create index activity_org_created_idx on public.activity (organization_id, created_at desc);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function private.actor_kind(p_actor uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.kind::text from public.principals p where p.id = p_actor), 'system')
$$;

-- True when p_actor is a token/integration principal of p_org or a user member of p_org.
create or replace function private.is_org_principal(p_actor uuid, p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_actor is not null and (
    exists (
      select 1 from public.principals p
       where p.id = p_actor and p.kind <> 'user' and p.organization_id = p_org
    )
    or exists (
      select 1 from public.organization_members m
       where m.user_id = p_actor and m.organization_id = p_org
    )
  )
$$;

create or replace function private.write_activity(
  p_org uuid,
  p_ticket uuid,
  p_ticket_key text,
  p_actor uuid,
  p_kind public.activity_kind,
  p_field text default null,
  p_old jsonb default null,
  p_new jsonb default null,
  p_metadata jsonb default '{}'::jsonb
)
returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.activity
    (organization_id, ticket_id, ticket_key, actor_id, actor_kind, kind, field, old_value, new_value, metadata)
  values
    (p_org, p_ticket, p_ticket_key, p_actor, private.actor_kind(p_actor), p_kind, p_field, p_old, p_new,
     coalesce(p_metadata, '{}'::jsonb))
$$;

-- ---------------------------------------------------------------------------
-- Ticket activity (§4.6)
-- ---------------------------------------------------------------------------

create or replace function private.log_ticket_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid;
  v_old jsonb;
  v_new jsonb;
  v_meta jsonb;
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.organizations where id = old.organization_id) then
      return old;
    end if;
    perform private.write_activity(
      old.organization_id, null, old.key, private.current_actor(), 'ticket_deleted', null,
      jsonb_build_object('id', old.id, 'key', old.key, 'title', old.title, 'type', old.type), null);
    return old;
  end if;

  v_actor := new.last_actor_id;

  if tg_op = 'INSERT' then
    perform private.write_activity(
      new.organization_id, new.id, new.key, v_actor, 'ticket_created', null, null,
      jsonb_build_object(
        'type', new.type,
        'priority', new.priority,
        'status', (select jsonb_build_object('id', s.id, 'key', s.key)
                     from public.project_statuses s where s.id = new.status_id)));
    return new;
  end if;

  -- UPDATE: one row per changed tracked field.
  if new.title is distinct from old.title then
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'title', to_jsonb(old.title), to_jsonb(new.title));
  end if;

  if new.description is distinct from old.description then
    v_meta := '{}'::jsonb;
    if char_length(coalesce(old.description, '')) > 10000 or char_length(coalesce(new.description, '')) > 10000 then
      v_meta := jsonb_build_object('truncated', true);
    end if;
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'description', to_jsonb(left(old.description, 10000)), to_jsonb(left(new.description, 10000)), v_meta);
  end if;

  if new.status_id is distinct from old.status_id then
    select jsonb_build_object('id', s.id, 'key', s.key) into v_old from public.project_statuses s where s.id = old.status_id;
    select jsonb_build_object('id', s.id, 'key', s.key) into v_new from public.project_statuses s where s.id = new.status_id;
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'status', v_old, v_new);
  end if;

  if new.priority is distinct from old.priority then
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'priority', to_jsonb(old.priority), to_jsonb(new.priority));
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    v_old := case when old.assignee_id is null then null else
      jsonb_build_object('id', old.assignee_id,
        'display_name', (select p.display_name from public.profiles p where p.id = old.assignee_id)) end;
    v_new := case when new.assignee_id is null then null else
      jsonb_build_object('id', new.assignee_id,
        'display_name', (select p.display_name from public.profiles p where p.id = new.assignee_id)) end;
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'assignee', v_old, v_new);
  end if;

  if new.due_date is distinct from old.due_date then
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'due_date', to_jsonb(old.due_date), to_jsonb(new.due_date));
  end if;

  if new.parent_id is distinct from old.parent_id then
    v_old := case when old.parent_id is null then null else
      jsonb_build_object('id', old.parent_id,
        'key', (select t.key from public.tickets t where t.id = old.parent_id)) end;
    v_new := case when new.parent_id is null then null else
      jsonb_build_object('id', new.parent_id,
        'key', (select t.key from public.tickets t where t.id = new.parent_id)) end;
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'parent', v_old, v_new);
  end if;

  if new.type is distinct from old.type then
    perform private.write_activity(new.organization_id, new.id, new.key, v_actor, 'field_changed',
      'type', to_jsonb(old.type), to_jsonb(new.type));
  end if;

  return new;
end
$$;

create trigger t95_log_activity after insert or update or delete on public.tickets
  for each row execute function private.log_ticket_activity();

-- ---------------------------------------------------------------------------
-- Comments
-- ---------------------------------------------------------------------------

create or replace function private.prepare_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := (select auth.role());
begin
  if tg_op = 'INSERT' then
    if v_role = 'authenticated' then
      new.author_id := (select auth.uid());
      new.kind := 'user';
      new.system_kind := null;
      new.metadata := '{}'::jsonb;
      new.delivery_id := null;
      new.edited_at := null;
    elsif v_role = 'service_role' then
      if not private.is_org_principal(new.author_id, new.organization_id) then
        raise exception using errcode = 'P0001', message = 'actor_required';
      end if;
    end if;
    return new;
  end if;

  -- UPDATE: only body may change (plus the delivery FK set-null action).
  if new.organization_id is distinct from old.organization_id
     or new.ticket_id is distinct from old.ticket_id
     or new.author_id is distinct from old.author_id
     or new.kind is distinct from old.kind
     or new.system_kind is distinct from old.system_kind
     or new.metadata is distinct from old.metadata
     or (new.delivery_id is distinct from old.delivery_id and new.delivery_id is not null)
     or new.created_at is distinct from old.created_at then
    raise exception using errcode = 'P0001', message = 'immutable_field';
  end if;
  if new.body is distinct from old.body then
    new.edited_at := now();
  else
    new.edited_at := old.edited_at;
  end if;
  return new;
end
$$;

create or replace function private.log_comment_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
  v_meta jsonb;
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.tickets where id = old.ticket_id) then
      return old;   -- parent ticket (or its whole org) is being deleted; the ticket_deleted row covers it
    end if;
    select t.key into v_key from public.tickets t where t.id = old.ticket_id;
    perform private.write_activity(old.organization_id, old.ticket_id, v_key,
      coalesce(private.current_actor(), old.author_id), 'comment_deleted', null, null, null,
      jsonb_build_object('comment_id', old.id));
    return old;
  end if;

  select t.key into v_key from public.tickets t where t.id = new.ticket_id;
  v_meta := jsonb_build_object('comment_id', new.id);
  if new.system_kind is not null then
    v_meta := v_meta || jsonb_build_object('system_kind', new.system_kind);
  end if;

  if tg_op = 'INSERT' then
    perform private.write_activity(new.organization_id, new.ticket_id, v_key, new.author_id,
      'comment_added', null, null, null, v_meta);
  elsif new.body is distinct from old.body then
    perform private.write_activity(new.organization_id, new.ticket_id, v_key, new.author_id,
      'comment_edited', null, null, null, v_meta);
  end if;
  return new;
end
$$;

create trigger t10_prepare before insert or update on public.comments
  for each row execute function private.prepare_comment();
create trigger t30_guard_archived before insert or update on public.comments
  for each row execute function private.guard_archived_project();
create trigger t90_touch before update on public.comments
  for each row execute function private.touch_updated_at();
create trigger t95_log_activity after insert or update or delete on public.comments
  for each row execute function private.log_comment_activity();

-- ---------------------------------------------------------------------------
-- Attachments
-- ---------------------------------------------------------------------------

create or replace function private.prepare_attachment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := (select auth.role());
begin
  if v_role = 'authenticated' then
    new.uploaded_by := (select auth.uid());
  elsif v_role = 'service_role' then
    if not private.is_org_principal(new.uploaded_by, new.organization_id) then
      raise exception using errcode = 'P0001', message = 'actor_required';
    end if;
  end if;
  return new;
end
$$;

create or replace function private.log_attachment_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.tickets where id = old.ticket_id) then
      return old;
    end if;
    select t.key into v_key from public.tickets t where t.id = old.ticket_id;
    perform private.write_activity(old.organization_id, old.ticket_id, v_key, private.current_actor(),
      'attachment_removed', null, null, null,
      jsonb_build_object('attachment_id', old.id, 'file_name', old.file_name));
    return old;
  end if;

  select t.key into v_key from public.tickets t where t.id = new.ticket_id;
  perform private.write_activity(new.organization_id, new.ticket_id, v_key, new.uploaded_by,
    'attachment_added', null, null, null,
    jsonb_build_object('attachment_id', new.id, 'file_name', new.file_name));
  return new;
end
$$;

create trigger t10_prepare before insert on public.attachments
  for each row execute function private.prepare_attachment();
create trigger t30_guard_archived before insert or update on public.attachments
  for each row execute function private.guard_archived_project();
create trigger t95_log_activity after insert or delete on public.attachments
  for each row execute function private.log_attachment_activity();

-- ---------------------------------------------------------------------------
-- Ticket labels
-- ---------------------------------------------------------------------------

create or replace function private.log_ticket_label_activity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  if tg_op = 'DELETE' then
    if not exists (select 1 from public.tickets where id = old.ticket_id) then
      return old;
    end if;
    select t.key into v_key from public.tickets t where t.id = old.ticket_id;
    perform private.write_activity(old.organization_id, old.ticket_id, v_key, private.current_actor(),
      'label_removed', null, null, null,
      jsonb_build_object('label_id', old.label_id,
        'name', (select l.name from public.labels l where l.id = old.label_id)));
    return old;
  end if;

  select t.key into v_key from public.tickets t where t.id = new.ticket_id;
  perform private.write_activity(new.organization_id, new.ticket_id, v_key, private.current_actor(),
    'label_added', null, null, null,
    jsonb_build_object('label_id', new.label_id,
      'name', (select l.name from public.labels l where l.id = new.label_id)));
  return new;
end
$$;

create trigger t95_log_activity after insert or delete on public.ticket_labels
  for each row execute function private.log_ticket_label_activity();
