-- design §4.7, §4.3 (ticket_cards), §8.3–§8.4: ingestion tables, the board view,
-- and the atomic apply functions.

create table public.integration_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  integration_id uuid not null,
  delivery_key text not null,
  received_at timestamptz not null default now(),
  request_headers jsonb not null default '{}'::jsonb,
  raw_body jsonb null,
  raw_text text null,
  status public.delivery_status not null default 'pending',
  status_reason text null,
  last_error text null check (char_length(last_error) <= 2000),
  attempts smallint not null default 0,
  processed_at timestamptz null,
  foreign key (organization_id, integration_id)
    references public.integrations (organization_id, id) on delete cascade,
  unique (organization_id, id),
  unique (integration_id, delivery_key),
  check (raw_body is not null or raw_text is not null)
);

create index integration_deliveries_integration_received_idx
  on public.integration_deliveries (integration_id, received_at desc);
create index integration_deliveries_due_idx on public.integration_deliveries (status, received_at)
  where status in ('pending', 'failed');
create index integration_deliveries_organization_id_idx on public.integration_deliveries (organization_id);

create table public.error_groups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  integration_id uuid not null,
  fingerprint text not null,
  ticket_id uuid null,
  source public.ticket_source not null,
  title text not null,
  level public.error_level not null,
  environment text null,
  release text null,
  service text null,
  first_seen timestamptz not null,
  last_seen timestamptz not null,
  occurrence_count bigint not null default 0,
  last_event_id uuid null,
  last_comment_at timestamptz null,
  count_at_last_comment bigint not null default 0,
  source_url text null,
  external_id text null,
  version integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  foreign key (organization_id, integration_id)
    references public.integrations (organization_id, id) on delete cascade,
  foreign key (organization_id, ticket_id)
    references public.tickets (organization_id, id) on delete set null (ticket_id),
  unique (organization_id, id),
  unique (integration_id, fingerprint)
);

create index error_groups_ticket_idx on public.error_groups (ticket_id);
create index error_groups_org_last_seen_idx on public.error_groups (organization_id, last_seen desc);

create table public.error_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  integration_id uuid not null,
  group_id uuid not null,
  delivery_id uuid null,
  source_event_id text null,
  occurrences smallint not null default 1 check (occurrences >= 1),
  title text null,
  message text null,
  error_type text null,
  level public.error_level null,
  environment text null,
  release text null,
  service text null,
  platform text null,
  server_name text null,
  occurred_at timestamptz null,
  stack_frames jsonb null,
  stack_raw text null,
  breadcrumbs jsonb null,
  tags jsonb null,
  contexts jsonb null,
  request jsonb null,
  user_context jsonb null,
  extra jsonb null,
  source_url text null,
  raw_fragment jsonb null,
  enrichment_status public.enrichment_status not null default 'not_needed',
  enrichment_error text null,
  enriched_raw jsonb null,
  created_at timestamptz not null default now(),
  foreign key (organization_id, integration_id)
    references public.integrations (organization_id, id) on delete cascade,
  foreign key (organization_id, group_id)
    references public.error_groups (organization_id, id) on delete cascade,
  foreign key (organization_id, delivery_id)
    references public.integration_deliveries (organization_id, id) on delete set null (delivery_id),
  unique (delivery_id, group_id)
);

create index error_events_group_created_idx on public.error_events (group_id, created_at desc);
create index error_events_org_created_idx on public.error_events (organization_id, created_at desc);
create index error_events_source_event_idx on public.error_events (integration_id, source_event_id)
  where source_event_id is not null;

create trigger t90_touch before update on public.error_groups
  for each row execute function private.touch_updated_at();

-- comments.delivery_id FK (the column exists since …0400).
alter table public.comments
  add constraint comments_delivery_fk foreign key (organization_id, delivery_id)
  references public.integration_deliveries (organization_id, id) on delete set null (delivery_id);

create unique index comments_delivery_system_kind_idx on public.comments (delivery_id, system_kind)
  where delivery_id is not null;

-- ---------------------------------------------------------------------------
-- ticket_cards: board/list rows (RLS of the underlying tables applies)
-- ---------------------------------------------------------------------------

create view public.ticket_cards
with (security_invoker = true)
as
select
  t.id,
  t.organization_id,
  t.project_id,
  t.number,
  t.key,
  t.type,
  t.title,
  t.status_id,
  s.key as status_key,
  t.status_category,
  t.priority,
  t.assignee_id,
  a.display_name as assignee_display_name,
  a.avatar_url as assignee_avatar_url,
  t.reporter_id,
  t.parent_id,
  t.due_date,
  t.source,
  t.rank,
  t.last_actor_id,
  t.search_vector,
  t.created_at,
  t.updated_at,
  coalesce(lbl.labels, '[]'::jsonb) as labels,
  coalesce(lbl.label_ids, '{}'::uuid[]) as label_ids,
  err.error_count
from public.tickets t
join public.project_statuses s on s.id = t.status_id
left join public.profiles a on a.id = t.assignee_id
left join lateral (
  select
    jsonb_agg(jsonb_build_object('id', l.id, 'name', l.name, 'color', l.color) order by lower(l.name)) as labels,
    array_agg(l.id order by lower(l.name)) as label_ids
  from public.ticket_labels tl
  join public.labels l on l.id = tl.label_id
  where tl.ticket_id = t.id
) lbl on true
left join lateral (
  select sum(g.occurrence_count)::bigint as error_count
  from public.error_groups g
  where g.ticket_id = t.id
) err on true;

-- ---------------------------------------------------------------------------
-- apply_error_occurrence (§8.4)
-- ---------------------------------------------------------------------------

create or replace function public.apply_error_occurrence(
  p_org_id uuid,
  p_integration_id uuid,
  p_delivery_id uuid,
  p_fingerprint text,
  p_group_id uuid,
  p_expected_version integer,
  p_expected_ticket_id uuid,
  p_action text,
  p_comment boolean,
  p_count integer,
  p_event jsonb,
  p_ticket jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project uuid;
  v_group uuid;
  v_event uuid;
  v_ticket uuid;
  v_ticket_row public.tickets;
  v_cat public.status_category;
  v_prev_status text;
  v_initial text;
  v_occurred timestamptz;
  v_first timestamptz;
  v_assignee uuid;
  v_labels text[];
  v_g public.error_groups;
begin
  if not private.is_service_role() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;

  select i.project_id into v_project
    from public.integrations i
   where i.id = p_integration_id and i.organization_id = p_org_id and i.deleted_at is null;
  if not found then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  if p_action not in ('create_group_and_ticket', 'create_ticket_for_existing_group', 'increment', 'reopen') then
    raise exception using errcode = 'P0001', message = 'invalid_action';
  end if;
  if coalesce(p_count, 0) < 1 then
    raise exception using errcode = 'P0001', message = 'invalid_count';
  end if;

  perform set_config('app.actor_id', p_integration_id::text, true);

  v_occurred := coalesce((p_event ->> 'occurredAt')::timestamptz, now());
  v_first := least(coalesce((p_event ->> 'firstSeenCandidate')::timestamptz, v_occurred), v_occurred);

  begin
    -- 1. Claim the group (exactly one statement per action; zero rows → conflict).
    if p_action = 'create_group_and_ticket' then
      insert into public.error_groups (
        organization_id, integration_id, fingerprint, source, title, level, environment, release,
        service, first_seen, last_seen, occurrence_count, count_at_last_comment, last_comment_at,
        source_url, external_id, version
      ) values (
        p_org_id, p_integration_id, p_fingerprint,
        coalesce(p_event ->> 'source', p_ticket ->> 'source')::public.ticket_source,
        left(coalesce(p_event ->> 'title', p_ticket ->> 'title', 'Error'), 255),
        coalesce(p_event ->> 'level', 'error')::public.error_level,
        p_event ->> 'environment', p_event ->> 'release', p_event ->> 'service',
        v_first, v_occurred, p_count, p_count, null,
        p_event ->> 'sourceUrl', p_event ->> 'externalId', 0
      )
      on conflict (integration_id, fingerprint) do nothing
      returning id into v_group;
      if v_group is null then
        return jsonb_build_object('outcome', 'conflict');
      end if;
    elsif p_action = 'create_ticket_for_existing_group' then
      update public.error_groups g
         set version = g.version + 1
       where g.id = p_group_id
         and g.organization_id = p_org_id
         and g.integration_id = p_integration_id
         and g.version = p_expected_version
         and g.ticket_id is null
      returning g.id into v_group;
      if v_group is null then
        return jsonb_build_object('outcome', 'conflict');
      end if;
    else
      -- increment / reopen: lock the ticket first, then the group (same order as a ticket delete).
      select t.status_category into v_cat
        from public.tickets t
       where t.id = p_expected_ticket_id and t.organization_id = p_org_id
         for update;
      if not found or ((v_cat = 'done') <> (p_action = 'reopen')) then
        return jsonb_build_object('outcome', 'conflict');
      end if;
      select g.ticket_id into v_ticket
        from public.error_groups g
       where g.id = p_group_id
         and g.organization_id = p_org_id
         and g.integration_id = p_integration_id
         and g.version = p_expected_version
         for update;
      if not found or v_ticket is distinct from p_expected_ticket_id then
        return jsonb_build_object('outcome', 'conflict');
      end if;
      update public.error_groups set version = version + 1 where id = p_group_id;
      v_group := p_group_id;
    end if;

    -- 2. Snapshot; a repeat of the same delivery for this group is a no-op.
    insert into public.error_events (
      organization_id, integration_id, group_id, delivery_id, source_event_id, occurrences,
      title, message, error_type, level, environment, release, service, platform, server_name,
      occurred_at, stack_frames, stack_raw, breadcrumbs, tags, contexts, request, user_context,
      extra, source_url, raw_fragment, enrichment_status
    ) values (
      p_org_id, p_integration_id, v_group, p_delivery_id, p_event ->> 'sourceEventId',
      least(p_count, 32767)::smallint,
      p_event ->> 'title', p_event ->> 'message', p_event ->> 'errorType',
      coalesce(p_event ->> 'level', 'error')::public.error_level,
      p_event ->> 'environment', p_event ->> 'release', p_event ->> 'service',
      p_event ->> 'platform', p_event ->> 'serverName', v_occurred,
      coalesce(p_event -> 'stackFrames', '[]'::jsonb), p_event ->> 'stackRaw',
      coalesce(p_event -> 'breadcrumbs', '[]'::jsonb), coalesce(p_event -> 'tags', '{}'::jsonb),
      coalesce(p_event -> 'contexts', '{}'::jsonb), p_event -> 'request', p_event -> 'user',
      coalesce(p_event -> 'extra', '{}'::jsonb), p_event ->> 'sourceUrl', p_event -> 'rawFragment',
      coalesce(p_event ->> 'enrichmentStatus', 'not_needed')::public.enrichment_status
    )
    on conflict (delivery_id, group_id) do nothing
    returning id into v_event;
    if v_event is null then
      raise exception using errcode = 'MT001', message = 'duplicate_delivery';
    end if;

    -- 3. Apply the action.
    if p_action in ('create_group_and_ticket', 'create_ticket_for_existing_group') then
      v_assignee := private.try_uuid(p_ticket ->> 'assignee');
      if v_assignee is not null and not exists (
        select 1 from public.organization_members m
         where m.organization_id = p_org_id and m.user_id = v_assignee
      ) then
        v_assignee := null;
      end if;
      select coalesce(array_agg(x), '{}'::text[]) into v_labels
        from jsonb_array_elements_text(coalesce(p_ticket -> 'labels', '[]'::jsonb)) as x;

      v_ticket_row := public.create_ticket(
        p_org_id,
        v_project,
        'bug'::public.ticket_type,
        left(coalesce(p_ticket ->> 'title', p_event ->> 'title', 'Error'), 255),
        p_ticket ->> 'description',
        coalesce(p_ticket ->> 'priority', 'medium')::public.ticket_priority,
        v_assignee,
        null::uuid,
        null::date,
        v_labels,
        p_ticket ->> 'rank',
        coalesce(p_ticket ->> 'source', p_event ->> 'source')::public.ticket_source,
        p_integration_id,
        null::text
      );
      v_ticket := v_ticket_row.id;

      if p_action = 'create_group_and_ticket' then
        update public.error_groups
           set ticket_id = v_ticket, last_event_id = v_event
         where id = v_group;
      else
        update public.error_groups
           set ticket_id = v_ticket,
               occurrence_count = occurrence_count + p_count,
               count_at_last_comment = occurrence_count + p_count,
               last_seen = greatest(last_seen, v_occurred),
               release = coalesce(p_event ->> 'release', release),
               environment = coalesce(p_event ->> 'environment', environment),
               last_event_id = v_event
         where id = v_group;
      end if;

      perform private.write_activity(p_org_id, v_ticket, v_ticket_row.key, p_integration_id,
        'error_linked', null, null, null,
        jsonb_build_object('group_id', v_group, 'event_id', v_event, 'fingerprint', p_fingerprint));
    else
      update public.error_groups
         set occurrence_count = occurrence_count + p_count,
             last_seen = greatest(last_seen, v_occurred),
             release = coalesce(p_event ->> 'release', release),
             environment = coalesce(p_event ->> 'environment', environment),
             last_event_id = v_event
       where id = v_group
      returning * into v_g;

      if p_action = 'increment' then
        if p_comment then
          -- delivery id lives in metadata: one delivery (a log batch) can comment on several tickets,
          -- and comments_delivery_system_kind_idx is reserved for idempotent signal comments.
          insert into public.comments (organization_id, ticket_id, author_id, kind, body, system_kind, metadata)
          values (
            p_org_id, v_ticket, p_integration_id, 'system',
            format('The error occurred %s more time(s) (total %s).',
                   v_g.occurrence_count - v_g.count_at_last_comment, v_g.occurrence_count),
            'error_occurrences',
            jsonb_build_object(
              'countSinceLast', v_g.occurrence_count - v_g.count_at_last_comment,
              'total', v_g.occurrence_count,
              'lastSeen', v_g.last_seen,
              'environment', v_g.environment,
              'release', v_g.release,
              'deliveryId', p_delivery_id,
              'groupId', v_group));
          update public.error_groups
             set last_comment_at = now(), count_at_last_comment = occurrence_count
           where id = v_group;
        end if;
      else
        -- reopen
        select s.key into v_prev_status
          from public.tickets t join public.project_statuses s on s.id = t.status_id
         where t.id = v_ticket;
        select s.key into v_initial
          from public.tickets t join public.project_statuses s on s.project_id = t.project_id and s.is_initial
         where t.id = v_ticket;
        v_ticket_row := public.move_ticket(p_org_id, v_ticket, v_initial, null, p_integration_id);

        insert into public.comments (organization_id, ticket_id, author_id, kind, body, system_kind, metadata)
        values (
          p_org_id, v_ticket, p_integration_id, 'system',
          format('The error happened again after the ticket was closed (total %s). The ticket was reopened.',
                 v_g.occurrence_count),
          'error_regressed',
          jsonb_build_object(
            'total', v_g.occurrence_count,
            'release', v_g.release,
            'environment', v_g.environment,
            'previousStatus', v_prev_status,
            'deliveryId', p_delivery_id,
            'groupId', v_group));

        perform private.write_activity(p_org_id, v_ticket, v_ticket_row.key, p_integration_id,
          'error_regressed', null, null, null,
          jsonb_build_object('group_id', v_group, 'event_id', v_event, 'previous_status', v_prev_status));

        update public.error_groups
           set last_comment_at = now(), count_at_last_comment = occurrence_count
         where id = v_group;
      end if;
    end if;
  exception
    when sqlstate 'MT001' then
      return jsonb_build_object('outcome', 'duplicate');
  end;

  return jsonb_build_object(
    'outcome', 'applied',
    'action', p_action,
    'ticketId', v_ticket,
    'groupId', v_group,
    'eventId', v_event);
end
$$;

-- ---------------------------------------------------------------------------
-- apply_error_signal (§8.3 step 5)
-- ---------------------------------------------------------------------------

create or replace function public.apply_error_signal(
  p_org_id uuid,
  p_integration_id uuid,
  p_delivery_id uuid,
  p_fingerprint text,
  p_signal text,
  p_details jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_group uuid;
  v_ticket uuid;
  v_key text;
  v_kind text;
  v_body text;
  v_comment uuid;
  v_cat public.status_category;
  v_initial text;
  v_reopened boolean := false;
begin
  if not private.is_service_role() then
    raise exception using errcode = '42501', message = 'forbidden';
  end if;

  if not exists (
    select 1 from public.integrations i
     where i.id = p_integration_id and i.organization_id = p_org_id and i.deleted_at is null
  ) then
    raise exception using errcode = 'P0001', message = 'not_found';
  end if;

  v_kind := case p_signal
    when 'resolved' then 'external_resolved'
    when 'unresolved' then 'external_unresolved'
    when 'assigned' then 'external_assigned'
    when 'ignored' then 'external_ignored'
    when 'alarm_ok' then 'alarm_ok'
  end;
  if v_kind is null then
    raise exception using errcode = 'P0001', message = 'invalid_signal';
  end if;

  perform set_config('app.actor_id', p_integration_id::text, true);

  select g.id, g.ticket_id into v_group, v_ticket
    from public.error_groups g
   where g.integration_id = p_integration_id
     and g.organization_id = p_org_id
     and g.fingerprint = p_fingerprint;
  if v_group is null or v_ticket is null then
    return jsonb_build_object('outcome', 'no_linked_ticket');
  end if;

  v_body := case p_signal
    when 'resolved' then 'The issue was marked as resolved in the source system.'
    when 'unresolved' then 'The issue was marked as unresolved in the source system.'
    when 'assigned' then 'The issue was assigned in the source system.'
    when 'ignored' then 'The issue was ignored in the source system.'
    when 'alarm_ok' then 'The alarm returned to OK.'
  end;

  -- (a) idempotent system comment
  insert into public.comments (organization_id, ticket_id, author_id, kind, body, system_kind, metadata, delivery_id)
  values (p_org_id, v_ticket, p_integration_id, 'system', v_body, v_kind,
          coalesce(p_details, '{}'::jsonb), p_delivery_id)
  on conflict (delivery_id, system_kind) where delivery_id is not null do nothing
  returning id into v_comment;

  -- (b) already applied
  if v_comment is null then
    return jsonb_build_object('outcome', 'duplicate', 'ticketId', v_ticket);
  end if;

  select t.key into v_key from public.tickets t where t.id = v_ticket;
  perform private.write_activity(p_org_id, v_ticket, v_key, p_integration_id, 'external_signal',
    null, null, null, jsonb_build_object('signal', p_signal, 'comment_id', v_comment, 'group_id', v_group));

  -- (c) reopen only after a successful insert
  if p_signal = 'unresolved' then
    select t.status_category into v_cat from public.tickets t where t.id = v_ticket for update;
    if v_cat = 'done' then
      select s.key into v_initial
        from public.tickets t join public.project_statuses s on s.project_id = t.project_id and s.is_initial
       where t.id = v_ticket;
      perform public.move_ticket(p_org_id, v_ticket, v_initial, null, p_integration_id);
      v_reopened := true;
    end if;
  end if;

  return jsonb_build_object(
    'outcome', 'applied',
    'ticketId', v_ticket,
    'groupId', v_group,
    'commentId', v_comment,
    'reopened', v_reopened);
end
$$;
