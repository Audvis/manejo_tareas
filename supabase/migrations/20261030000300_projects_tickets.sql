-- design §4.3: projects, statuses, tickets, labels, numbering and validation triggers.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  key text not null check (key ~ '^[A-Z][A-Z0-9]{1,9}$'),
  name text not null check (char_length(name) between 2 and 80),
  description text null check (char_length(description) <= 5000),
  default_assignee_id uuid null references public.profiles (id) on delete set null,
  workflow_mode public.workflow_mode not null default 'free',
  ticket_seq integer not null default 0,
  archived_at timestamptz null,
  created_by uuid null default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, key)
);

create table public.project_statuses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,31}$'),
  name text null,
  category public.status_category not null,
  position smallint not null,
  is_initial boolean not null default false,
  created_at timestamptz not null default now(),
  foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete cascade,
  unique (project_id, key),
  unique (project_id, id)
);

create index project_statuses_organization_id_idx on public.project_statuses (organization_id);
create unique index project_statuses_initial_idx on public.project_statuses (project_id)
  where is_initial;

create table public.project_status_transitions (
  organization_id uuid not null,
  project_id uuid not null,
  from_status_id uuid not null,
  to_status_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (project_id, from_status_id, to_status_id),
  foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, from_status_id)
    references public.project_statuses (project_id, id) on delete cascade,
  foreign key (project_id, to_status_id)
    references public.project_statuses (project_id, id) on delete cascade
);

create index project_status_transitions_organization_id_idx
  on public.project_status_transitions (organization_id);

create table public.tickets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  project_id uuid not null,
  number integer not null,
  key text not null,
  type public.ticket_type not null default 'task',
  title text not null check (char_length(btrim(title)) between 1 and 255),
  description text null check (char_length(description) <= 100000),
  status_id uuid not null,
  status_category public.status_category not null default 'todo',
  priority public.ticket_priority not null default 'medium',
  assignee_id uuid null references public.profiles (id) on delete set null,
  reporter_id uuid not null references public.principals (id),
  parent_id uuid null,
  due_date date null,
  source public.ticket_source not null default 'manual',
  rank text collate "C" not null,
  last_actor_id uuid null references public.principals (id),
  search_vector tsvector generated always as (
    to_tsvector(
      'simple'::regconfig,
      private.immutable_unaccent(coalesce(key, '') || ' ' || title || ' ' || coalesce(description, ''))
    )
  ) stored,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, project_id)
    references public.projects (organization_id, id) on delete cascade,
  foreign key (project_id, status_id) references public.project_statuses (project_id, id),
  foreign key (organization_id, parent_id)
    references public.tickets (organization_id, id) on delete set null (parent_id),
  unique (organization_id, id),
  unique (project_id, number),
  unique (organization_id, key)
);

create index tickets_board_idx on public.tickets (project_id, status_id, rank);
create index tickets_org_updated_idx on public.tickets (organization_id, updated_at desc);
create index tickets_org_assignee_idx on public.tickets (organization_id, assignee_id);
create index tickets_org_priority_idx on public.tickets (organization_id, priority);
create index tickets_org_source_idx on public.tickets (organization_id, source);
create index tickets_parent_idx on public.tickets (parent_id) where parent_id is not null;
create index tickets_search_idx on public.tickets using gin (search_vector);
create index tickets_title_trgm_idx on public.tickets using gin (title extensions.gin_trgm_ops);

create table public.labels (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 50),
  color text null check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, id)
);

create unique index labels_org_lower_name_idx on public.labels (organization_id, lower(name));

create table public.ticket_labels (
  organization_id uuid not null,
  ticket_id uuid not null,
  label_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (ticket_id, label_id),
  foreign key (organization_id, ticket_id)
    references public.tickets (organization_id, id) on delete cascade,
  foreign key (organization_id, label_id)
    references public.labels (organization_id, id) on delete cascade
);

create index ticket_labels_org_label_idx on public.ticket_labels (organization_id, label_id);

-- ---------------------------------------------------------------------------
-- Helpers that need projects/tickets
-- ---------------------------------------------------------------------------

create or replace function private.project_archived(p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select p.archived_at is not null from public.projects p where p.id = p_project), false)
$$;

create or replace function private.ticket_in_org(p_ticket uuid, p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.tickets t where t.id = p_ticket and t.organization_id = p_org)
$$;

-- Port of incrementInteger from fractional-indexing@4.0.0 (design §4.8):
-- returns exactly generateKeyBetween(p_max, null).
create or replace function private.rank_after(p_max text) returns text
language plpgsql immutable set search_path = '' as $$
declare
  digits constant text := '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
  head text; h int; n int; digs text[]; i int; d int;
begin
  if p_max is null then return 'a0'; end if;
  head := substr(p_max, 1, 1);
  h := ascii(head);
  n := case when h >= ascii('a') then h - ascii('a') + 2 else ascii('Z') - h + 2 end; -- integer-part length
  digs := regexp_split_to_array(substr(p_max, 2, n - 1), '');
  for i in reverse coalesce(array_length(digs, 1), 0)..1 loop
    d := strpos(digits, digs[i]);                -- 1-based position
    if d < 62 then
      digs[i] := substr(digits, d + 1, 1);
      return head || array_to_string(digs, '');  -- no carry
    end if;
    digs[i] := '0';
  end loop;
  -- carry out of every digit
  if head = 'Z' then return 'a0'; end if;
  if head = 'z' then return p_max || 'V'; end if; -- integer space exhausted (unreachable in practice)
  if h + 1 > ascii('a') then digs := digs || '0'::text; else digs := digs[1:array_length(digs, 1) - 1]; end if;
  return chr(h + 1) || array_to_string(digs, '');
end $$;

-- ---------------------------------------------------------------------------
-- Project triggers
-- ---------------------------------------------------------------------------

create or replace function private.forbid_project_key_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.key is distinct from old.key or new.organization_id is distinct from old.organization_id then
    raise exception using errcode = 'P0001', message = 'immutable_field';
  end if;
  return new;
end
$$;

create or replace function private.seed_project_statuses()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.project_statuses (organization_id, project_id, key, category, position, is_initial)
  values
    (new.organization_id, new.id, 'todo', 'todo', 0, true),
    (new.organization_id, new.id, 'in_progress', 'in_progress', 1, false),
    (new.organization_id, new.id, 'in_review', 'in_progress', 2, false),
    (new.organization_id, new.id, 'done', 'done', 3, false);
  return new;
end
$$;

-- Shared by projects and integrations.
create or replace function private.validate_default_assignee()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.default_assignee_id is not null and not exists (
    select 1
      from public.organization_members m
     where m.organization_id = new.organization_id
       and m.user_id = new.default_assignee_id
  ) then
    raise exception using errcode = 'P0001', message = 'assignee_not_member';
  end if;
  return new;
end
$$;

create trigger forbid_project_key_change before update on public.projects
  for each row execute function private.forbid_project_key_change();
create trigger seed_project_statuses after insert on public.projects
  for each row execute function private.seed_project_statuses();
create trigger validate_default_assignee before insert or update of default_assignee_id on public.projects
  for each row execute function private.validate_default_assignee();
create trigger t90_touch before update on public.projects
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Ticket triggers (fired in name order: t10, t20, t30, t40, t90)
-- ---------------------------------------------------------------------------

create or replace function private.set_ticket_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role text := (select auth.role());
  v_actor uuid;
begin
  if v_role = 'authenticated' then
    new.last_actor_id := (select auth.uid());
    if tg_op = 'INSERT' then
      new.reporter_id := (select auth.uid());
      new.source := 'manual';
    end if;
  elsif v_role = 'service_role' then
    v_actor := private.try_uuid(nullif(current_setting('app.actor_id', true), ''));
    if v_actor is null or not (
      exists (
        select 1 from public.principals p
         where p.id = v_actor and p.kind <> 'user' and p.organization_id = new.organization_id
      )
      or exists (
        select 1 from public.organization_members m
         where m.user_id = v_actor and m.organization_id = new.organization_id
      )
    ) then
      raise exception using errcode = 'P0001', message = 'actor_required';
    end if;
    new.last_actor_id := v_actor;
    if tg_op = 'INSERT' then
      new.reporter_id := v_actor;
    end if;
  end if;
  -- No JWT (seed, migrations, postgres): keep the row's own values.
  return new;
end
$$;

create or replace function private.validate_ticket()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_parent record;
  v_category public.status_category;
  v_mode public.workflow_mode;
begin
  if tg_op = 'UPDATE' and (
       new.organization_id is distinct from old.organization_id
    or new.project_id is distinct from old.project_id
    or new.number is distinct from old.number
    or new.key is distinct from old.key
    or new.reporter_id is distinct from old.reporter_id
    or new.source is distinct from old.source
  ) then
    raise exception using errcode = 'P0001', message = 'immutable_field';
  end if;

  if new.type = 'epic' and new.parent_id is not null then
    raise exception using errcode = 'P0001', message = 'epic_cannot_have_parent';
  end if;

  if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    select t.type, t.project_id into v_parent
      from public.tickets t
     where t.id = new.parent_id and t.organization_id = new.organization_id;
    if not found then
      raise exception using errcode = 'P0001', message = 'invalid_parent';
    end if;
    if v_parent.project_id <> new.project_id or v_parent.type <> 'epic' or new.parent_id = new.id then
      raise exception using errcode = 'P0001', message = 'invalid_parent';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.type = 'epic' and new.type <> 'epic'
     and exists (select 1 from public.tickets c where c.parent_id = old.id) then
    raise exception using errcode = 'P0001', message = 'epic_has_children';
  end if;

  if new.assignee_id is not null
     and (tg_op = 'INSERT' or new.assignee_id is distinct from old.assignee_id)
     and not exists (
       select 1 from public.organization_members m
        where m.organization_id = new.organization_id and m.user_id = new.assignee_id
     ) then
    raise exception using errcode = 'P0001', message = 'assignee_not_member';
  end if;

  if new.status_id is null then
    select s.id into new.status_id
      from public.project_statuses s
     where s.project_id = new.project_id and s.is_initial;
  end if;

  select s.category into v_category
    from public.project_statuses s
   where s.id = new.status_id and s.project_id = new.project_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'status_not_in_project';
  end if;
  new.status_category := v_category;

  if tg_op = 'UPDATE' and new.status_id is distinct from old.status_id then
    select p.workflow_mode into v_mode from public.projects p where p.id = new.project_id;
    if v_mode = 'restricted' and not exists (
      select 1 from public.project_status_transitions tr
       where tr.project_id = new.project_id
         and tr.from_status_id = old.status_id
         and tr.to_status_id = new.status_id
    ) then
      raise exception using errcode = 'P0001', message = 'transition_not_allowed';
    end if;
  end if;

  return new;
end
$$;

-- Shared by tickets, comments, attachments, ticket_labels (INSERT/UPDATE only).
create or replace function private.guard_archived_project()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
begin
  -- Org cascade in progress (FK set-null actions on child rows): nothing to guard.
  if not exists (select 1 from public.organizations o where o.id = new.organization_id) then
    return new;
  end if;
  if tg_table_name = 'tickets' then
    -- Allowed on archived projects: unassignment (unassign_removed_member) and the
    -- parent_id set-null caused by deleting the parent epic.
    if tg_op = 'UPDATE'
       and (new.type, new.title, new.description, new.status_id, new.priority, new.due_date, new.rank)
           is not distinct from
           (old.type, old.title, old.description, old.status_id, old.priority, old.due_date, old.rank)
       and (new.assignee_id is not distinct from old.assignee_id
            or (new.assignee_id is null and old.assignee_id is not null))
       and (new.parent_id is not distinct from old.parent_id
            or (new.parent_id is null
                and not exists (select 1 from public.tickets p where p.id = old.parent_id)))
       and (new.assignee_id is distinct from old.assignee_id
            or new.parent_id is distinct from old.parent_id)
    then
      return new;
    end if;
    v_project := new.project_id;
  else
    select t.project_id into v_project from public.tickets t where t.id = new.ticket_id;
  end if;
  if private.project_archived(v_project) then
    raise exception using errcode = 'P0001', message = 'project_archived';
  end if;
  return new;
end
$$;

create or replace function private.assign_ticket_number()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_key text;
begin
  update public.projects
     set ticket_seq = ticket_seq + 1
   where id = new.project_id and organization_id = new.organization_id
  returning ticket_seq, key into new.number, v_key;
  if not found then
    raise exception using errcode = 'P0001', message = 'project_not_found';
  end if;
  new.key := v_key || '-' || new.number;
  return new;
end
$$;

-- The numbering trigger also runs for a NULL number/key (they are NOT NULL,
-- but the trigger fills them before the constraint check).
create trigger t10_set_actor before insert or update on public.tickets
  for each row execute function private.set_ticket_actor();
create trigger t20_validate before insert or update on public.tickets
  for each row execute function private.validate_ticket();
create trigger t30_guard_archived before insert or update on public.tickets
  for each row execute function private.guard_archived_project();
create trigger t40_number before insert on public.tickets
  for each row execute function private.assign_ticket_number();
create trigger t90_touch before update on public.tickets
  for each row execute function private.touch_updated_at();

create trigger t90_touch before update on public.labels
  for each row execute function private.touch_updated_at();

create trigger t30_guard_archived before insert or update on public.ticket_labels
  for each row execute function private.guard_archived_project();
