-- design §4.5: API tokens, integrations, integration secrets.

create table public.api_tokens (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  prefix text not null check (char_length(prefix) = 8),
  token_hash bytea not null unique,
  created_by uuid null default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz null,
  last_used_at timestamptz null,
  revoked_at timestamptz null,
  unique (organization_id, id)
);

create index api_tokens_organization_id_idx on public.api_tokens (organization_id, created_at desc);

create table public.integrations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations (id) on delete cascade,
  type public.integration_type not null,
  name text not null check (char_length(name) between 1 and 80),
  enabled boolean not null default true,
  project_id uuid not null,
  default_priority public.ticket_priority not null default 'medium',
  default_assignee_id uuid null references public.profiles (id) on delete set null,
  config jsonb not null default '{}'::jsonb check (jsonb_typeof(config) = 'object'),
  created_by uuid null default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz null,
  foreign key (organization_id, project_id) references public.projects (organization_id, id),
  unique (organization_id, id)
);

create index integrations_organization_id_idx on public.integrations (organization_id, created_at);
create index integrations_project_id_idx on public.integrations (project_id);

-- Secrets: never readable by anon/authenticated (RLS on, no policies, no grants).
create table public.integration_secrets (
  integration_id uuid primary key references public.integrations (id) on delete cascade,
  organization_id uuid not null,
  signing_secret text null,
  api_token text null,
  updated_at timestamptz not null default now()
);

alter table public.integration_secrets enable row level security;
revoke all on public.integration_secrets from anon, authenticated;

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

create or replace function private.prepare_api_token()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.role()) = 'authenticated' then
    new.created_by := (select auth.uid());
    new.last_used_at := null;
    new.revoked_at := null;
  end if;
  return new;
end
$$;

create or replace function private.sync_token_principal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.principals (id, kind, organization_id, display_name)
  values (new.id, 'api_token', new.organization_id, 'Agent: ' || new.name)
  on conflict (id) do update set display_name = excluded.display_name;
  return new;
end
$$;

create or replace function private.integration_type_label(p_type public.integration_type)
returns text
language sql
immutable
set search_path = ''
as $$
  select case p_type
    when 'sentry' then 'Sentry'
    when 'cloudwatch_sns' then 'CloudWatch Alarms'
    when 'cloudwatch_logs' then 'CloudWatch Logs'
    when 'generic_webhook' then 'Webhook'
  end
$$;

create or replace function private.sync_integration_principal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.principals (id, kind, organization_id, display_name)
  values (new.id, 'integration', new.organization_id,
          private.integration_type_label(new.type) || ': ' || new.name)
  on conflict (id) do update set display_name = excluded.display_name;
  return new;
end
$$;

create trigger prepare_api_token before insert on public.api_tokens
  for each row execute function private.prepare_api_token();
create trigger sync_token_principal after insert or update of name on public.api_tokens
  for each row execute function private.sync_token_principal();

create trigger validate_default_assignee before insert or update of default_assignee_id on public.integrations
  for each row execute function private.validate_default_assignee();
create trigger sync_integration_principal after insert or update of name on public.integrations
  for each row execute function private.sync_integration_principal();
create trigger t90_touch before update on public.integrations
  for each row execute function private.touch_updated_at();

create trigger t90_touch before update on public.integration_secrets
  for each row execute function private.touch_updated_at();
