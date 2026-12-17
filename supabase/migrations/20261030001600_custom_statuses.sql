-- Custom project statuses: admins create, rename, recategorize, reorder,
-- choose the initial status and delete statuses of a project. Deleting a
-- status with tickets moves them to a target status first.
--
-- Writes go through these security-definer RPCs only (project_statuses has no
-- write policies). Each one checks the caller is an org admin and the project
-- is active, and locks the project row so concurrent edits serialize.

alter table public.project_statuses
  add constraint project_statuses_name_length
  check (name is null or char_length(btrim(name)) between 1 and 40);

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

/** Admin of p_org_id, project in that org and not archived; locks the project row. */
create or replace function private.lock_project_for_status_edit(p_org_id uuid, p_project_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_archived timestamptz;
begin
  if not private.has_org_role(p_org_id, 'admin') then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  select p.archived_at into v_archived
    from public.projects p
   where p.id = p_project_id and p.organization_id = p_org_id
     for update;
  if not found then
    raise exception using errcode = 'P0001', message = 'project_not_found';
  end if;
  if v_archived is not null then
    raise exception using errcode = 'P0001', message = 'project_archived';
  end if;
end
$$;

/** Trimmed status name, or invalid_status_name. */
create or replace function private.clean_status_name(p_name text)
returns text
language plpgsql
immutable
set search_path = ''
as $$
declare
  v_name text := btrim(coalesce(p_name, ''));
begin
  if char_length(v_name) not between 1 and 40 then
    raise exception using errcode = 'P0001', message = 'invalid_status_name';
  end if;
  return v_name;
end
$$;

/** status_name_taken when another status of the project already uses p_name. */
create or replace function private.assert_status_name_free(p_project_id uuid, p_name text, p_except uuid)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if exists (
    select 1 from public.project_statuses s
     where s.project_id = p_project_id
       and s.id is distinct from p_except
       and lower(coalesce(s.name, s.key)) = lower(p_name)
  ) then
    raise exception using errcode = 'P0001', message = 'status_name_taken';
  end if;
end
$$;

/** A key matching ^[a-z][a-z0-9_]{1,31}$ derived from the name, unique in the project. */
create or replace function private.new_status_key(p_project_id uuid, p_name text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_base text;
  v_key text;
  v_n int := 2;
begin
  v_base := lower(private.immutable_unaccent(p_name));
  v_base := btrim(regexp_replace(v_base, '[^a-z0-9]+', '_', 'g'), '_');
  if v_base = '' then
    v_base := 'status';
  elsif v_base !~ '^[a-z]' then
    v_base := 's_' || v_base;
  end if;
  v_base := rtrim(left(v_base, 26), '_');
  if char_length(v_base) < 2 then
    v_base := v_base || '_s';
  end if;

  v_key := v_base;
  while exists (select 1 from public.project_statuses s where s.project_id = p_project_id and s.key = v_key) loop
    v_key := v_base || '_' || v_n;
    v_n := v_n + 1;
  end loop;
  return v_key;
end
$$;

/** The status row (with its project) in p_org_id, locked for the edit. */
create or replace function private.status_for_edit(p_org_id uuid, p_status_id uuid)
returns public.project_statuses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.project_statuses;
begin
  select * into v_status from public.project_statuses s
   where s.id = p_status_id and s.organization_id = p_org_id;
  if not found then
    -- Same answer for missing and foreign rows.
    if not private.has_org_role(p_org_id, 'admin') then
      raise exception using errcode = 'P0001', message = 'forbidden';
    end if;
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  perform private.lock_project_for_status_edit(p_org_id, v_status.project_id);
  -- Re-read after the lock: a concurrent edit may have changed it.
  select * into v_status from public.project_statuses s where s.id = p_status_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  return v_status;
end
$$;

-- ---------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------

create or replace function public.create_project_status(
  p_org_id uuid,
  p_project_id uuid,
  p_name text,
  p_category public.status_category
)
returns public.project_statuses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_row public.project_statuses;
begin
  perform private.lock_project_for_status_edit(p_org_id, p_project_id);
  v_name := private.clean_status_name(p_name);
  if p_category is null then
    raise exception using errcode = 'P0001', message = 'validation_failed';
  end if;
  if (select count(*) from public.project_statuses s where s.project_id = p_project_id) >= 20 then
    raise exception using errcode = 'P0001', message = 'status_limit_reached';
  end if;
  perform private.assert_status_name_free(p_project_id, v_name, null);

  insert into public.project_statuses (organization_id, project_id, key, name, category, position)
  values (
    p_org_id, p_project_id, private.new_status_key(p_project_id, v_name), v_name, p_category,
    coalesce((select max(s.position) + 1 from public.project_statuses s where s.project_id = p_project_id), 0)
  )
  returning * into v_row;
  return v_row;
end
$$;

/**
 * Renames and/or recategorizes a status; its tickets follow the new category.
 * A null p_name keeps the current name (default statuses keep their
 * translated label when only the category changes).
 */
create or replace function public.update_project_status(
  p_org_id uuid,
  p_status_id uuid,
  p_name text,
  p_category public.status_category
)
returns public.project_statuses
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.project_statuses;
  v_name text;
  v_row public.project_statuses;
begin
  v_status := private.status_for_edit(p_org_id, p_status_id);
  v_name := case when p_name is null then v_status.name else private.clean_status_name(p_name) end;
  if p_category is null then
    raise exception using errcode = 'P0001', message = 'validation_failed';
  end if;
  if v_name is not null then
    perform private.assert_status_name_free(v_status.project_id, v_name, p_status_id);
  end if;

  update public.project_statuses s
     set name = v_name, category = p_category
   where s.id = p_status_id
  returning * into v_row;

  -- tickets.status_category is denormalized; t20_validate recomputes it.
  if p_category <> v_status.category then
    update public.tickets t
       set status_category = p_category
     where t.status_id = p_status_id;
  end if;
  return v_row;
end
$$;

/** p_status_ids must list every status of the project exactly once. */
create or replace function public.reorder_project_statuses(
  p_org_id uuid,
  p_project_id uuid,
  p_status_ids uuid[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform private.lock_project_for_status_edit(p_org_id, p_project_id);
  if p_status_ids is null
     or cardinality(p_status_ids) <> (select count(*) from public.project_statuses s where s.project_id = p_project_id)
     or cardinality(p_status_ids) <> (select count(distinct x) from unnest(p_status_ids) x)
     or exists (
       select 1 from unnest(p_status_ids) x
        where not exists (select 1 from public.project_statuses s where s.id = x and s.project_id = p_project_id)
     ) then
    raise exception using errcode = 'P0001', message = 'invalid_status_order';
  end if;

  update public.project_statuses s
     set position = o.ord - 1
    from unnest(p_status_ids) with ordinality as o(id, ord)
   where s.id = o.id and s.project_id = p_project_id;
end
$$;

/** New tickets (manual, MCP, ingestion) start in the initial status; reopened errors return to it. */
create or replace function public.set_initial_project_status(p_org_id uuid, p_status_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.project_statuses;
begin
  v_status := private.status_for_edit(p_org_id, p_status_id);
  if v_status.is_initial then
    return;
  end if;
  update public.project_statuses s set is_initial = false
   where s.project_id = v_status.project_id and s.is_initial;
  update public.project_statuses s set is_initial = true where s.id = p_status_id;
end
$$;

/**
 * Deletes a status. Its tickets move first to p_target_status_id (required
 * when it has tickets), appended at the bottom of the target column in their
 * current order; each move is logged in the ticket's activity. The initial
 * status cannot be deleted. Returns the number of tickets moved.
 */
create or replace function public.delete_project_status(
  p_org_id uuid,
  p_status_id uuid,
  p_target_status_id uuid
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_status public.project_statuses;
  v_ticket record;
  v_rank text;
  v_moved integer := 0;
begin
  v_status := private.status_for_edit(p_org_id, p_status_id);
  if v_status.is_initial then
    raise exception using errcode = 'P0001', message = 'status_is_initial';
  end if;

  if exists (select 1 from public.tickets t where t.status_id = p_status_id) then
    if p_target_status_id is null or p_target_status_id = p_status_id or not exists (
      select 1 from public.project_statuses s
       where s.id = p_target_status_id and s.project_id = v_status.project_id
    ) then
      raise exception using errcode = 'P0001', message = 'invalid_target_status';
    end if;

    select max(t.rank) into v_rank from public.tickets t
     where t.project_id = v_status.project_id and t.status_id = p_target_status_id;
    for v_ticket in
      select t.id from public.tickets t
       where t.status_id = p_status_id
       order by t.rank, t.created_at, t.id
         for update
    loop
      v_rank := private.rank_after(v_rank);
      update public.tickets t
         set status_id = p_target_status_id, rank = v_rank
       where t.id = v_ticket.id;
      v_moved := v_moved + 1;
    end loop;
  end if;

  delete from public.project_statuses s where s.id = p_status_id;

  -- Close the position gap.
  update public.project_statuses s
     set position = o.ord - 1
    from (
      select x.id, row_number() over (order by x.position, x.created_at) as ord
        from public.project_statuses x
       where x.project_id = v_status.project_id
    ) o
   where s.id = o.id;

  return v_moved;
end
$$;

-- ---------------------------------------------------------------------------
-- Privileges (functions default to EXECUTE for PUBLIC)
-- ---------------------------------------------------------------------------

revoke execute on function
  private.lock_project_for_status_edit(uuid, uuid),
  private.clean_status_name(text),
  private.assert_status_name_free(uuid, text, uuid),
  private.new_status_key(uuid, text),
  private.status_for_edit(uuid, uuid),
  public.create_project_status(uuid, uuid, text, public.status_category),
  public.update_project_status(uuid, uuid, text, public.status_category),
  public.reorder_project_statuses(uuid, uuid, uuid[]),
  public.set_initial_project_status(uuid, uuid),
  public.delete_project_status(uuid, uuid, uuid)
from public, anon, authenticated;

grant execute on function
  public.create_project_status(uuid, uuid, text, public.status_category),
  public.update_project_status(uuid, uuid, text, public.status_category),
  public.reorder_project_statuses(uuid, uuid, uuid[]),
  public.set_initial_project_status(uuid, uuid),
  public.delete_project_status(uuid, uuid, uuid)
to authenticated, service_role;
