-- Review fixes round 1 (.agents/tasks/jira-clone/code-review.md):
--   #2 org creation flag enforced in the DB, closed by default, synced from the app env
--   #3 rank-only column rebalances keep updated_at and last_actor_id
--   #5 last-owner race: per-org advisory lock in protect_last_owner
--   #6 attachment bucket limit synced with NEXT_PUBLIC_ATTACHMENT_MAX_MB
--   #7 a revoked API token cannot be un-revoked

-- ---------------------------------------------------------------------------
-- App settings (#2, #6)
-- ---------------------------------------------------------------------------

-- Deployment-wide settings mirrored from server env by public.sync_app_settings.
-- In schema private (not exposed); only definer functions read or write it.
create table private.app_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
revoke all on private.app_settings from public, anon, authenticated;

-- Closed until the app syncs ORG_CREATION_ENABLED=true.
create or replace function private.org_creation_enabled()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select s.value = 'true' from private.app_settings s where s.key = 'org_creation_enabled'),
    false)
$$;

-- Called by the server with the service-role key at startup and before each
-- org creation (src/server/db/bootstrap.ts syncAppSettings).
create or replace function public.sync_app_settings(
  p_org_creation_enabled boolean,
  p_attachment_max_bytes bigint
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service_role() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if p_org_creation_enabled is null or p_attachment_max_bytes is null
     or p_attachment_max_bytes not between 1048576 and 52428800 then
    raise exception using errcode = 'P0001', message = 'validation_failed';
  end if;

  insert into private.app_settings as s (key, value)
  values ('org_creation_enabled', p_org_creation_enabled::text)
  on conflict (key) do update
    set value = excluded.value, updated_at = now()
    where s.value is distinct from excluded.value;

  update storage.buckets
     set file_size_limit = p_attachment_max_bytes
   where id = 'attachments'
     and file_size_limit is distinct from p_attachment_max_bytes;
end
$$;

revoke execute on function public.sync_app_settings(boolean, bigint) from public, anon, authenticated;
grant execute on function public.sync_app_settings(boolean, bigint) to service_role;

create or replace function public.create_organization(p_name text, p_slug text)
returns public.organizations
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_org public.organizations;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;
  if not private.org_creation_enabled() then
    raise exception using errcode = 'P0001', message = 'org_creation_disabled';
  end if;

  insert into public.organizations (name, slug, created_by)
  values (btrim(p_name), lower(btrim(p_slug)), v_uid)
  returning * into v_org;

  insert into public.organization_members (organization_id, user_id, role)
  values (v_org.id, v_uid, 'owner');

  return v_org;
end
$$;

-- Default bucket limit = the app default (25 MB) until the app syncs its value.
update storage.buckets set file_size_limit = 26214400 where id = 'attachments';

-- ---------------------------------------------------------------------------
-- Rank-only rebalances (#3)
-- ---------------------------------------------------------------------------

-- Tickets only: inside set_column_ranks (app.rank_rebalance = 'on'), an update
-- that changes nothing but rank keeps updated_at and last_actor_id, so the
-- untouched cards do not jump in the "updated" sort or in MCP updatedSince.
-- Rank is not a tracked activity field, so no activity is written either.
-- search_vector is generated (NULL in NEW inside a BEFORE trigger), so it is
-- left out of the comparison.
create or replace function private.touch_ticket_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if current_setting('app.rank_rebalance', true) = 'on'
     and (to_jsonb(new) - array['rank', 'updated_at', 'last_actor_id', 'search_vector'])
       = (to_jsonb(old) - array['rank', 'updated_at', 'last_actor_id', 'search_vector']) then
    new.updated_at := old.updated_at;
    new.last_actor_id := old.last_actor_id;
    return new;
  end if;
  new.updated_at := now();
  return new;
end
$$;

drop trigger t90_touch on public.tickets;
create trigger t90_touch before update on public.tickets
  for each row execute function private.touch_ticket_updated_at();

create or replace function public.set_column_ranks(
  p_org_id uuid,
  p_status_id uuid,
  p_ticket_ids uuid[],
  p_ranks text[]
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  if p_ticket_ids is null or p_ranks is null
     or cardinality(p_ticket_ids) <> cardinality(p_ranks)
     or cardinality(p_ticket_ids) > 5000
     or array_position(p_ranks, null) is not null then
    raise exception using errcode = 'P0001', message = 'invalid_rank';
  end if;

  perform set_config('app.rank_rebalance', 'on', true);
  update public.tickets t
     set rank = r.rank
    from unnest(p_ticket_ids, p_ranks) as r(id, rank)
   where t.id = r.id
     and t.organization_id = p_org_id
     and t.status_id = p_status_id
     and t.rank is distinct from r.rank;
  get diagnostics v_count = row_count;
  perform set_config('app.rank_rebalance', '', true);
  return v_count;
end
$$;

-- ---------------------------------------------------------------------------
-- Last-owner race (#5)
-- ---------------------------------------------------------------------------

-- Two owners demoting each other (or leaving) at once each saw the other as
-- owner under READ COMMITTED. The per-org transaction lock serializes them, and
-- the second one's check then sees the first one's committed change.
create or replace function private.protect_last_owner()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role <> 'owner' then
    return coalesce(new, old);
  end if;
  if tg_op = 'UPDATE' and new.role = 'owner' and new.organization_id = old.organization_id then
    return new;
  end if;
  -- Org cascade: the organization row is already gone, allow it.
  if not exists (select 1 from public.organizations where id = old.organization_id) then
    return coalesce(new, old);
  end if;
  perform pg_advisory_xact_lock(hashtext('protect_last_owner'), hashtext(old.organization_id::text));
  if not exists (
    select 1
      from public.organization_members
     where organization_id = old.organization_id
       and role = 'owner'
       and user_id <> old.user_id
  ) then
    raise exception using errcode = 'P0001', message = 'last_owner';
  end if;
  return coalesce(new, old);
end
$$;

-- ---------------------------------------------------------------------------
-- Irreversible token revocation (#7)
-- ---------------------------------------------------------------------------

create or replace function private.forbid_token_unrevoke()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.revoked_at is not null and new.revoked_at is distinct from old.revoked_at then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  return new;
end
$$;

create trigger forbid_token_unrevoke before update of revoked_at on public.api_tokens
  for each row execute function private.forbid_token_unrevoke();
