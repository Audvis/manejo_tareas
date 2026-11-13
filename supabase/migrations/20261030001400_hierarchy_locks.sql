-- Subtasks review fix (code-review-subtasks.md #1): hierarchy checks under
-- concurrency. validate_ticket used to read the parent row without a lock.
-- The FK check only takes FOR KEY SHARE, which does not conflict with the
-- FOR NO KEY UPDATE of a type change, so "add a subtask to P" and "make P an
-- epic" could both commit and leave an epic with a subtask.
--
-- Fix: the parent lookup takes FOR SHARE, which conflicts with the row lock of
-- any UPDATE of the parent. Each side of the race then waits for the other:
--   * child first: the parent's type change waits for the child's commit. The
--     UPDATE locks the parent row before its BEFORE trigger runs, and the
--     children check takes a fresh READ COMMITTED snapshot that sees the new
--     child, so it raises has_subtasks / epic_has_children.
--   * type change first: the child's FOR SHARE waits and then returns the
--     committed parent version, so it raises invalid_subtask_parent /
--     invalid_parent.
-- The type-change path does not need its own lock: the UPDATE already holds
-- the parent's row lock, and every child insert or re-parent goes through the
-- FOR SHARE lookup. Both type-change checks use the same children query.
-- These guarantees assume READ COMMITTED (the PostgREST/RPC default).
--
-- Body: 20261030001300 validate_ticket, with only the lock and the merged
-- children check changed.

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
    -- FOR SHARE: blocks a concurrent type change of the parent until commit.
    select t.type, t.project_id into v_parent
      from public.tickets t
     where t.id = new.parent_id and t.organization_id = new.organization_id
       for share;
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

  -- Type change of a parent: this row is locked by the UPDATE, so a child
  -- insert or re-parent (FOR SHARE above) cannot run concurrently.
  if tg_op = 'UPDATE' and new.type is distinct from old.type
     and (old.type = 'epic' or new.type = 'epic')
     and exists (
       select 1 from public.tickets c
        where c.organization_id = old.organization_id
          and c.parent_id = old.id
          and (old.type = 'epic' or c.type = 'subtask')
     ) then
    raise exception using errcode = 'P0001',
      message = case when old.type = 'epic' then 'epic_has_children' else 'has_subtasks' end;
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
