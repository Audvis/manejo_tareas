-- design §4.2: profiles, principals, organizations, members, invitations,
-- private helpers, and the auth.users trigger.

-- ---------------------------------------------------------------------------
-- Pure helpers (immutable, security invoker)
-- ---------------------------------------------------------------------------

create or replace function private.supported_locales()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select '{es,en}'::text[]
$$;

create or replace function private.is_reserved_slug(p text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(p) = any (array[
      'api', 'auth', 'onboarding', 'invite', 'account', 'login', 'signup',
      'settings', 'admin', 'new', '_next', 'static', 'public'
    ])
    or lower(p) = any (private.supported_locales())
$$;

create or replace function private.try_uuid(p text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  return p::uuid;
exception
  when invalid_text_representation then
    return null;
end
$$;

create or replace function private.blocked_extensions()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select '{exe,msi,bat,cmd,com,scr,ps1,vbs,js,jar,sh,app,dmg,apk,dll,so,cpl,hta,lnk,reg}'::text[]
$$;

create or replace function private.immutable_unaccent(p text)
returns text
language sql
immutable
parallel safe
set search_path = ''
as $$
  select extensions.unaccent('extensions.unaccent'::regdictionary, p)
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email extensions.citext not null,
  display_name text not null check (char_length(display_name) between 1 and 80),
  avatar_url text null,
  locale text not null default 'es' check (locale = any (private.supported_locales())),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 80),
  -- Cast to text: the citext `~` operator is case-insensitive, and slugs must be lowercase.
  slug extensions.citext not null unique
    check (slug::text ~ '^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?$' and char_length(slug::text) >= 2),
  default_locale text not null default 'es'
    check (default_locale = any (private.supported_locales())),
  created_by uuid null references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_slug_not_reserved check (not private.is_reserved_slug(slug::text))
);

create table public.principals (
  id uuid primary key,
  kind public.principal_kind not null,
  organization_id uuid null references public.organizations (id) on delete cascade,
  display_name text not null,
  created_at timestamptz not null default now(),
  check ((kind = 'user') = (organization_id is null))
);

create index principals_organization_id_idx on public.principals (organization_id);

create table public.organization_members (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.org_role not null default 'member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create index organization_members_user_id_idx on public.organization_members (user_id);

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  email extensions.citext not null,
  role public.org_role not null check (role <> 'owner'),
  token text not null unique,
  invited_by uuid null references public.profiles (id) on delete set null,
  expires_at timestamptz not null default now() + interval '7 days',
  accepted_at timestamptz null,
  accepted_by uuid null references public.profiles (id) on delete set null,
  revoked_at timestamptz null,
  created_at timestamptz not null default now(),
  unique (organization_id, id)
);

create unique index invitations_live_email_idx on public.invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

-- ---------------------------------------------------------------------------
-- Security-definer helpers used by policies and RPCs
-- ---------------------------------------------------------------------------

create or replace function private.org_role(p_org uuid)
returns public.org_role
language sql
stable
security definer
set search_path = ''
as $$
  select m.role
    from public.organization_members m
   where m.organization_id = p_org
     and m.user_id = (select auth.uid())
$$;

create or replace function private.has_org_role(p_org uuid, p_min public.org_role)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(private.org_role(p_org) >= p_min, false)
$$;

create or replace function private.is_org_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select private.has_org_role(p_org, 'viewer')
$$;

create or replace function private.shares_org_with(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_user = (select auth.uid())
      or exists (
        select 1
          from public.organization_members a
          join public.organization_members b using (organization_id)
         where a.user_id = (select auth.uid())
           and b.user_id = p_user
      )
$$;

create or replace function private.current_actor()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    (select auth.uid()),
    private.try_uuid(nullif(current_setting('app.actor_id', true), ''))
  )
$$;

create or replace function private.is_service_role()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select auth.role()) = 'service_role', false)
$$;

-- ---------------------------------------------------------------------------
-- Trigger functions
-- ---------------------------------------------------------------------------

create or replace function private.touch_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- Fires on auth.users insert (as supabase_auth_admin): creates the profile and
-- the user principal.
create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_name text;
  v_locale text;
begin
  v_name := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), '');
  if v_name is null then
    v_name := split_part(coalesce(new.email, ''), '@', 1);
  end if;
  if v_name is null or v_name = '' then
    v_name := 'user';
  end if;
  v_name := left(v_name, 80);

  v_locale := new.raw_user_meta_data ->> 'locale';
  if v_locale is null or not (v_locale = any (private.supported_locales())) then
    v_locale := 'es';
  end if;

  insert into public.profiles (id, email, display_name, locale)
  values (new.id, coalesce(new.email, ''), v_name, v_locale);

  insert into public.principals (id, kind, organization_id, display_name)
  values (new.id, 'user', null, v_name);

  return new;
end
$$;

-- Keeps profiles.email in sync with auth.users.email.
create or replace function private.sync_user_email()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles set email = new.email where id = new.id;
  end if;
  return new;
end
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create trigger on_auth_user_email_changed
  after update of email on auth.users
  for each row execute function private.sync_user_email();

-- Keeps the user principal display name in sync with the profile.
create or replace function private.sync_profile_principal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.display_name is distinct from old.display_name then
    update public.principals set display_name = new.display_name where id = new.id;
  end if;
  return new;
end
$$;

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

-- Definer: when a member leaves, RLS would hide the tickets from an invoker update.
create or replace function private.unassign_removed_member()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.organizations where id = old.organization_id) then
    return old;
  end if;
  update public.tickets
     set assignee_id = null
   where organization_id = old.organization_id
     and assignee_id = old.user_id;
  update public.projects
     set default_assignee_id = null
   where organization_id = old.organization_id
     and default_assignee_id = old.user_id;
  update public.integrations
     set default_assignee_id = null
   where organization_id = old.organization_id
     and default_assignee_id = old.user_id;
  return old;
end
$$;

create or replace function private.new_url_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), E'+/=\n', '-_')
$$;

create or replace function private.prepare_invitation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) = 'authenticated' then
    new.invited_by := (select auth.uid());
    new.token := private.new_url_token();
    new.accepted_at := null;
    new.accepted_by := null;
    new.revoked_at := null;
    new.expires_at := now() + interval '7 days';
  elsif new.token is null then
    new.token := private.new_url_token();
  end if;
  return new;
end
$$;

create trigger t90_touch before update on public.profiles
  for each row execute function private.touch_updated_at();
create trigger sync_principal after update of display_name on public.profiles
  for each row execute function private.sync_profile_principal();

create trigger t90_touch before update on public.organizations
  for each row execute function private.touch_updated_at();

create trigger protect_last_owner before update or delete on public.organization_members
  for each row execute function private.protect_last_owner();
create trigger unassign_removed_member after delete on public.organization_members
  for each row execute function private.unassign_removed_member();
create trigger t90_touch before update on public.organization_members
  for each row execute function private.touch_updated_at();

create trigger prepare_invitation before insert on public.invitations
  for each row execute function private.prepare_invitation();
