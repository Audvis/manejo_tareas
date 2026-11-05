-- design §4.8: RPC write functions. EXECUTE grants live in …0800_rls.sql (§5.0).

-- ---------------------------------------------------------------------------
-- Organizations and invitations
-- ---------------------------------------------------------------------------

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
  if current_setting('app.org_creation_enabled', true) = 'false' then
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

create or replace function public.transfer_ownership(p_org uuid, p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
begin
  if not private.has_org_role(p_org, 'owner') then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if p_user is null or p_user = v_uid then
    raise exception using errcode = 'P0001', message = 'invalid_target';
  end if;
  if not exists (
    select 1 from public.organization_members m where m.organization_id = p_org and m.user_id = p_user
  ) then
    raise exception using errcode = 'P0001', message = 'not_a_member';
  end if;

  update public.organization_members set role = 'owner'
   where organization_id = p_org and user_id = p_user;
  update public.organization_members set role = 'admin'
   where organization_id = p_org and user_id = v_uid;
end
$$;

create or replace function public.invitation_preview(p_token text)
returns table (org_name text, role public.org_role, email_masked text, status text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_inv record;
  v_email text;
begin
  select i.email::text as email, i.role as inv_role, i.expires_at, i.accepted_at, i.revoked_at, o.name as org
    into v_inv
    from public.invitations i
    join public.organizations o on o.id = i.organization_id
   where i.token = p_token;

  if not found then
    return query select null::text, null::public.org_role, null::text, 'invalid'::text;
    return;
  end if;

  v_email := left(v_inv.email, 1) || '***@' || split_part(v_inv.email, '@', 2);

  return query select
    v_inv.org,
    v_inv.inv_role,
    v_email,
    case
      when v_inv.revoked_at is not null then 'revoked'
      when v_inv.accepted_at is not null then 'accepted'
      when v_inv.expires_at <= now() then 'expired'
      else 'valid'
    end;
end
$$;

create or replace function public.accept_invitation(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := (select auth.uid());
  v_inv public.invitations;
begin
  if v_uid is null then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;

  select * into v_inv from public.invitations i where i.token = p_token for update;
  if not found or v_inv.revoked_at is not null or v_inv.accepted_at is not null then
    raise exception using errcode = 'P0001', message = 'invitation_invalid';
  end if;
  if v_inv.expires_at <= now() then
    raise exception using errcode = 'P0001', message = 'invitation_expired';
  end if;
  if lower(coalesce((select auth.email()), '')) <> lower(v_inv.email::text) then
    raise exception using errcode = 'P0001', message = 'invitation_email_mismatch';
  end if;
  if not exists (select 1 from auth.users u where u.id = v_uid and u.email_confirmed_at is not null) then
    raise exception using errcode = 'P0001', message = 'email_not_confirmed';
  end if;

  insert into public.organization_members as m (organization_id, user_id, role)
  values (v_inv.organization_id, v_uid, v_inv.role)
  on conflict (organization_id, user_id)
  do update set role = greatest(m.role, excluded.role);

  update public.invitations
     set accepted_at = now(), accepted_by = v_uid
   where id = v_inv.id;

  return v_inv.organization_id;
end
$$;

-- ---------------------------------------------------------------------------
-- Tickets
-- ---------------------------------------------------------------------------

create or replace function public.set_ticket_labels(
  p_org_id uuid,
  p_ticket_id uuid,
  p_label_names text[],
  p_actor_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_names text[];
  v_ids uuid[];
begin
  if (select auth.role()) = 'authenticated' and not private.has_org_role(p_org_id, 'member') then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if not private.ticket_in_org(p_ticket_id, p_org_id) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  select t.project_id into v_project from public.tickets t where t.id = p_ticket_id;
  if private.project_archived(v_project) then
    raise exception using errcode = 'P0001', message = 'project_archived';
  end if;
  if private.is_service_role() then
    perform set_config('app.actor_id', p_actor_id::text, true);
  end if;

  -- Distinct by lower(name), first spelling wins.
  select coalesce(array_agg(n order by ord), '{}'::text[]) into v_names
    from (
      select distinct on (lower(btrim(x))) btrim(x) as n, ord
        from unnest(coalesce(p_label_names, '{}'::text[])) with ordinality as u(x, ord)
       where btrim(coalesce(x, '')) <> ''
       order by lower(btrim(x)), ord
    ) d;

  insert into public.labels (organization_id, name)
  select p_org_id, n from unnest(v_names) as n
  on conflict (organization_id, lower(name)) do nothing;

  select coalesce(array_agg(l.id), '{}'::uuid[]) into v_ids
    from public.labels l
   where l.organization_id = p_org_id
     and lower(l.name) in (select lower(n) from unnest(v_names) as n);

  delete from public.ticket_labels tl
   where tl.ticket_id = p_ticket_id
     and not (tl.label_id = any (v_ids));

  insert into public.ticket_labels (organization_id, ticket_id, label_id)
  select p_org_id, p_ticket_id, id from unnest(v_ids) as id
  on conflict do nothing;

  update public.tickets set updated_at = now() where id = p_ticket_id;
end
$$;

create or replace function public.create_ticket(
  p_org_id uuid,
  p_project_id uuid,
  p_type public.ticket_type,
  p_title text,
  p_description text,
  p_priority public.ticket_priority,
  p_assignee_id uuid,
  p_parent_id uuid,
  p_due_date date,
  p_labels text[],
  p_rank text,
  p_source public.ticket_source,
  p_actor_id uuid,
  p_status_key text default null
)
returns public.tickets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_project public.projects;
  v_status uuid;
  v_assignee uuid := p_assignee_id;
  v_actor uuid;
  v_row public.tickets;
begin
  if private.is_service_role() then
    perform set_config('app.actor_id', p_actor_id::text, true);
  end if;
  if p_rank is null or p_rank = '' then
    raise exception using errcode = 'P0001', message = 'invalid_rank';
  end if;

  select * into v_project from public.projects p where p.id = p_project_id and p.organization_id = p_org_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'project_not_found';
  end if;
  if v_project.archived_at is not null then
    raise exception using errcode = 'P0001', message = 'project_archived';
  end if;

  if p_status_key is null then
    select s.id into v_status from public.project_statuses s where s.project_id = p_project_id and s.is_initial;
  else
    select s.id into v_status from public.project_statuses s where s.project_id = p_project_id and s.key = p_status_key;
    if not found then
      raise exception using errcode = 'P0001', message = 'status_not_in_project';
    end if;
  end if;

  if v_assignee is null and v_project.default_assignee_id is not null and exists (
    select 1 from public.organization_members m
     where m.organization_id = p_org_id and m.user_id = v_project.default_assignee_id
  ) then
    v_assignee := v_project.default_assignee_id;
  end if;

  v_actor := coalesce(p_actor_id, (select auth.uid()));

  insert into public.tickets (
    organization_id, project_id, type, title, description, status_id, priority, assignee_id,
    parent_id, due_date, rank, source, reporter_id, last_actor_id
  ) values (
    p_org_id, p_project_id, coalesce(p_type, 'task'), p_title, p_description, v_status,
    coalesce(p_priority, 'medium'), v_assignee, p_parent_id, p_due_date, p_rank,
    coalesce(p_source, 'manual'), v_actor, v_actor
  )
  returning * into v_row;

  if coalesce(cardinality(p_labels), 0) > 0 then
    perform public.set_ticket_labels(p_org_id, v_row.id, p_labels, p_actor_id);
    select * into v_row from public.tickets t where t.id = v_row.id;
  end if;

  return v_row;
end
$$;

create or replace function public.update_ticket(
  p_org_id uuid,
  p_ticket_id uuid,
  p_patch jsonb,
  p_actor_id uuid default null
)
returns public.tickets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_key text;
  v_project uuid;
  v_row public.tickets;
begin
  if private.is_service_role() then
    perform set_config('app.actor_id', p_actor_id::text, true);
  end if;

  if p_patch is null or jsonb_typeof(p_patch) <> 'object' then
    raise exception using errcode = 'P0001', message = 'invalid_patch';
  end if;
  for v_key in select jsonb_object_keys(p_patch) loop
    if v_key not in ('title', 'description', 'priority', 'type', 'assignee_id', 'parent_id', 'due_date') then
      raise exception using errcode = 'P0001', message = 'invalid_patch';
    end if;
  end loop;
  if (p_patch ? 'title' and jsonb_typeof(p_patch -> 'title') = 'null')
     or (p_patch ? 'priority' and jsonb_typeof(p_patch -> 'priority') = 'null')
     or (p_patch ? 'type' and jsonb_typeof(p_patch -> 'type') = 'null') then
    raise exception using errcode = 'P0001', message = 'invalid_patch';
  end if;

  select t.project_id into v_project from public.tickets t
   where t.id = p_ticket_id and t.organization_id = p_org_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  if private.project_archived(v_project) then
    raise exception using errcode = 'P0001', message = 'project_archived';
  end if;

  if p_patch = '{}'::jsonb then
    select * into v_row from public.tickets t where t.id = p_ticket_id;
    return v_row;
  end if;

  update public.tickets t set
    title       = case when p_patch ? 'title' then p_patch ->> 'title' else t.title end,
    description = case when p_patch ? 'description' then p_patch ->> 'description' else t.description end,
    priority    = case when p_patch ? 'priority' then (p_patch ->> 'priority')::public.ticket_priority else t.priority end,
    type        = case when p_patch ? 'type' then (p_patch ->> 'type')::public.ticket_type else t.type end,
    assignee_id = case when p_patch ? 'assignee_id' then (p_patch ->> 'assignee_id')::uuid else t.assignee_id end,
    parent_id   = case when p_patch ? 'parent_id' then (p_patch ->> 'parent_id')::uuid else t.parent_id end,
    due_date    = case when p_patch ? 'due_date' then (p_patch ->> 'due_date')::date else t.due_date end
  where t.id = p_ticket_id and t.organization_id = p_org_id
  returning * into v_row;

  if not found then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  return v_row;
end
$$;

create or replace function public.move_ticket(
  p_org_id uuid,
  p_ticket_id uuid,
  p_status_key text,
  p_rank text,
  p_actor_id uuid default null
)
returns public.tickets
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_cur record;
  v_status uuid;
  v_rank text;
  v_row public.tickets;
begin
  if private.is_service_role() then
    perform set_config('app.actor_id', p_actor_id::text, true);
  end if;

  select t.project_id, t.status_id, t.rank into v_cur
    from public.tickets t
   where t.id = p_ticket_id and t.organization_id = p_org_id;
  if not found then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;
  if private.project_archived(v_cur.project_id) then
    raise exception using errcode = 'P0001', message = 'project_archived';
  end if;

  select s.id into v_status from public.project_statuses s
   where s.project_id = v_cur.project_id and s.key = p_status_key;
  if not found then
    raise exception using errcode = 'P0001', message = 'status_not_in_project';
  end if;

  if p_rank is not null then
    v_rank := p_rank;
  elsif v_status <> v_cur.status_id then
    v_rank := private.rank_after((
      select max(t.rank) from public.tickets t
       where t.project_id = v_cur.project_id and t.status_id = v_status
    ));
  else
    v_rank := v_cur.rank;
  end if;

  update public.tickets t
     set status_id = v_status, rank = v_rank
   where t.id = p_ticket_id and t.organization_id = p_org_id
  returning * into v_row;
  if not found then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  return v_row;
end
$$;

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

  update public.tickets t
     set rank = r.rank
    from unnest(p_ticket_ids, p_ranks) as r(id, rank)
   where t.id = r.id
     and t.organization_id = p_org_id
     and t.status_id = p_status_id
     and t.rank is distinct from r.rank;
  get diagnostics v_count = row_count;
  return v_count;
end
$$;

-- ---------------------------------------------------------------------------
-- Integrations and tokens
-- ---------------------------------------------------------------------------

create or replace function public.create_integration(
  p_org_id uuid,
  p_type public.integration_type,
  p_name text,
  p_project_id uuid,
  p_config jsonb,
  p_default_priority public.ticket_priority,
  p_default_assignee_id uuid
)
returns table (integration_id uuid, signing_secret text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
  v_secret text;
  v_config jsonb := coalesce(p_config, '{}'::jsonb);
begin
  if not private.has_org_role(p_org_id, 'admin') then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if not exists (
    select 1 from public.projects p where p.id = p_project_id and p.organization_id = p_org_id
  ) then
    raise exception using errcode = 'P0001', message = 'project_not_found';
  end if;
  if jsonb_typeof(v_config) <> 'object' then
    raise exception using errcode = 'P0001', message = 'invalid_patch';
  end if;

  -- Default priority rules (§8.5) when absent.
  if not v_config ? 'priorityRules' then
    v_config := v_config || jsonb_build_object('priorityRules', jsonb_build_array(
      jsonb_build_object('levels', jsonb_build_array('fatal'), 'priority', 'highest'),
      jsonb_build_object('levels', jsonb_build_array('error'), 'priority', 'high'),
      jsonb_build_object('levels', jsonb_build_array('warning'), 'priority', 'medium'),
      jsonb_build_object('levels', jsonb_build_array('info'), 'priority', 'low'),
      jsonb_build_object('levels', jsonb_build_array('debug'), 'priority', 'low')
    ));
  end if;

  insert into public.integrations
    (organization_id, type, name, project_id, config, default_priority, default_assignee_id, created_by)
  values
    (p_org_id, p_type, p_name, p_project_id, v_config, coalesce(p_default_priority, 'medium'),
     p_default_assignee_id, (select auth.uid()))
  returning id into v_id;

  if p_type in ('generic_webhook', 'cloudwatch_logs') then
    v_secret := private.new_url_token();
  end if;

  insert into public.integration_secrets (integration_id, organization_id, signing_secret)
  values (v_id, p_org_id, v_secret);

  return query select v_id, v_secret;
end
$$;

create or replace function public.set_integration_secrets(
  p_integration_id uuid,
  p_signing_secret text,
  p_api_token text,
  p_rotate boolean
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_int record;
  v_secret text;
begin
  select i.organization_id, i.type into v_int
    from public.integrations i
   where i.id = p_integration_id and i.deleted_at is null;
  if not found then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;
  if not private.has_org_role(v_int.organization_id, 'admin') then
    raise exception using errcode = 'P0001', message = 'forbidden';
  end if;

  if coalesce(p_rotate, false) then
    if v_int.type not in ('generic_webhook', 'cloudwatch_logs') then
      raise exception using errcode = 'P0001', message = 'invalid_target';
    end if;
    v_secret := private.new_url_token();
  end if;

  insert into public.integration_secrets as s (integration_id, organization_id, signing_secret, api_token)
  values (
    p_integration_id, v_int.organization_id,
    coalesce(v_secret, nullif(p_signing_secret, '')),
    nullif(p_api_token, '')
  )
  on conflict on constraint integration_secrets_pkey do update set
    signing_secret = case
      when v_secret is not null then v_secret
      when p_signing_secret is null then s.signing_secret
      else nullif(p_signing_secret, '')
    end,
    api_token = case
      when p_api_token is null then s.api_token
      else nullif(p_api_token, '')
    end;

  return v_secret;
end
$$;

create or replace function public.get_integration_for_ingest(p_integration_id uuid)
returns table (
  id uuid,
  organization_id uuid,
  type public.integration_type,
  name text,
  enabled boolean,
  project_id uuid,
  project_key text,
  project_archived boolean,
  default_priority public.ticket_priority,
  default_assignee_id uuid,
  config jsonb,
  signing_secret text,
  api_token text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not private.is_service_role() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;

  return query
  select i.id, i.organization_id, i.type, i.name, i.enabled, i.project_id, p.key,
         p.archived_at is not null, i.default_priority, i.default_assignee_id, i.config,
         s.signing_secret, s.api_token
    from public.integrations i
    join public.projects p on p.id = i.project_id and p.organization_id = i.organization_id
    left join public.integration_secrets s on s.integration_id = i.id
   where i.id = p_integration_id
     and i.deleted_at is null;
end
$$;

create or replace function public.touch_api_token(p_token_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not private.is_service_role() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;

  update public.api_tokens t
     set last_used_at = now()
   where t.id = p_token_id
     and (t.last_used_at is null or t.last_used_at < now() - interval '1 minute');
end
$$;
