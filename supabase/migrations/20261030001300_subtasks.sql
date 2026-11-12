-- Subtasks (feature: subtasks). Hierarchy: epic -> bug/task/story -> subtask.
--   * A subtask must have a parent: a bug, task or story of the same project
--     (subtask_requires_parent, invalid_subtask_parent).
--   * Epics and subtasks cannot be the parent of a subtask (invalid_subtask_parent);
--     a non-subtask parent must still be an epic (invalid_parent).
--   * A subtask cannot change type, and no ticket can become a subtask
--     (subtask_type_change).
--   * A ticket with subtasks cannot become an epic (has_subtasks).
--   * Deleting a ticket deletes its subtasks (delete_subtasks trigger), so they
--     never end up without a parent. Epic children keep the existing
--     behavior: their parent_id is set to null.

-- ---------------------------------------------------------------------------
-- validate_ticket: previous rules (20261030000300) plus the subtask rules
-- ---------------------------------------------------------------------------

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

  if tg_op = 'UPDATE' and new.type is distinct from old.type
     and (old.type = 'subtask' or new.type = 'subtask') then
    raise exception using errcode = 'P0001', message = 'subtask_type_change';
  end if;

  if new.type = 'epic' and new.parent_id is not null then
    raise exception using errcode = 'P0001', message = 'epic_cannot_have_parent';
  end if;

  -- The FK set-null of an org cascade reaches subtasks whose parent row is
  -- already gone; outside a cascade, delete_subtasks removed them first.
  if new.type = 'subtask' and new.parent_id is null
     and not (tg_op = 'UPDATE' and old.parent_id is not null
              and not exists (select 1 from public.tickets p where p.id = old.parent_id)) then
    raise exception using errcode = 'P0001', message = 'subtask_requires_parent';
  end if;

  if new.parent_id is not null and (tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id) then
    select t.type, t.project_id into v_parent
      from public.tickets t
     where t.id = new.parent_id and t.organization_id = new.organization_id;
    if not found or new.parent_id = new.id then
      raise exception using errcode = 'P0001',
        message = case when new.type = 'subtask' then 'invalid_subtask_parent' else 'invalid_parent' end;
    end if;
    if new.type = 'subtask' then
      if v_parent.project_id <> new.project_id or v_parent.type not in ('bug', 'task', 'story') then
        raise exception using errcode = 'P0001', message = 'invalid_subtask_parent';
      end if;
    elsif v_parent.project_id <> new.project_id or v_parent.type <> 'epic' then
      raise exception using errcode = 'P0001', message = 'invalid_parent';
    end if;
  end if;

  if tg_op = 'UPDATE' and old.type = 'epic' and new.type <> 'epic'
     and exists (select 1 from public.tickets c where c.parent_id = old.id) then
    raise exception using errcode = 'P0001', message = 'epic_has_children';
  end if;

  if tg_op = 'UPDATE' and new.type = 'epic' and old.type <> 'epic'
     and exists (select 1 from public.tickets c where c.parent_id = old.id and c.type = 'subtask') then
    raise exception using errcode = 'P0001', message = 'has_subtasks';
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

-- ---------------------------------------------------------------------------
-- Cascade delete of subtasks
-- ---------------------------------------------------------------------------

-- BEFORE DELETE so the subtasks go before the parent row, and the FK
-- set-null (which would leave them without a parent) never reaches them.
-- Each subtask delete fires its own triggers (ticket_deleted activity).
-- Org/project cascades delete every ticket anyway: nothing to do there.
create or replace function private.delete_subtasks()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.type = 'epic' or old.type = 'subtask' then
    return old;
  end if;
  if not exists (select 1 from public.organizations o where o.id = old.organization_id)
     or not exists (select 1 from public.projects p where p.id = old.project_id) then
    return old;
  end if;
  delete from public.tickets c
   where c.organization_id = old.organization_id
     and c.parent_id = old.id
     and c.type = 'subtask';
  return old;
end
$$;

create trigger t05_delete_subtasks before delete on public.tickets
  for each row execute function private.delete_subtasks();

-- ---------------------------------------------------------------------------
-- ticket_cards: parent_key appended (board cards show a subtask's parent)
-- ---------------------------------------------------------------------------

create or replace view public.ticket_cards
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
  err.error_count,
  par.key as parent_key
from public.tickets t
join public.project_statuses s on s.id = t.status_id
left join public.profiles a on a.id = t.assignee_id
left join public.tickets par on par.id = t.parent_id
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

-- Open subtasks per parent (closing-with-open-subtasks warning).
create index tickets_open_subtasks_idx on public.tickets (parent_id)
  where type = 'subtask' and status_category <> 'done';
