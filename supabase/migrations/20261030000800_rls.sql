-- design §5: row level security on every public table, the privilege model (§5.0)
-- and every policy (§5.1). Runs last among the schema migrations.

-- ---------------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------------

alter table public.profiles enable row level security;
alter table public.principals enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.invitations enable row level security;
alter table public.projects enable row level security;
alter table public.project_statuses enable row level security;
alter table public.project_status_transitions enable row level security;
alter table public.tickets enable row level security;
alter table public.labels enable row level security;
alter table public.ticket_labels enable row level security;
alter table public.comments enable row level security;
alter table public.attachments enable row level security;
alter table public.activity enable row level security;
alter table public.api_tokens enable row level security;
alter table public.integrations enable row level security;
alter table public.integration_secrets enable row level security;
alter table public.integration_deliveries enable row level security;
alter table public.error_groups enable row level security;
alter table public.error_events enable row level security;

-- ---------------------------------------------------------------------------
-- §5.0 Privilege model
-- ---------------------------------------------------------------------------

-- 1. Start from zero for API roles. service_role keeps Supabase's defaults in schema public only;
--    schema private gets explicit grants in step 7.
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public  from public, anon, authenticated;
revoke execute on all functions in schema private from public, anon, authenticated;
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema private revoke execute on functions from public, anon, authenticated;

-- 2. Reads: table-wide SELECT (RLS still filters rows), except secret columns/tables.
grant select on all tables in schema public to authenticated;       -- includes the ticket_cards view
revoke select on public.api_tokens, public.integration_secrets from authenticated;
grant select (id, organization_id, name, prefix, created_by, created_at, expires_at, last_used_at, revoked_at)
  on public.api_tokens to authenticated;

-- 3. Inserts: column lists only. Server-owned columns (ids, counters, keys, timestamps, actors) are absent
--    or overwritten by triggers.
grant insert (organization_id, email, role) on public.invitations to authenticated;
grant insert (organization_id, key, name, description, default_assignee_id) on public.projects to authenticated;
grant insert (organization_id, project_id, type, title, description, status_id, priority, assignee_id,
              parent_id, due_date, rank, source, reporter_id, last_actor_id) on public.tickets to authenticated;
              -- source/reporter_id/last_actor_id are overwritten by set_ticket_actor for users
grant insert (organization_id, name, color) on public.labels to authenticated;
grant insert (organization_id, ticket_id, label_id) on public.ticket_labels to authenticated;
grant insert (organization_id, ticket_id, body) on public.comments to authenticated;
grant insert (organization_id, ticket_id, storage_path, file_name, mime_type, size_bytes) on public.attachments to authenticated;
grant insert (organization_id, name, prefix, token_hash, expires_at) on public.api_tokens to authenticated;

-- 4. Updates: column lists only.
grant update (display_name, avatar_url, locale) on public.profiles to authenticated;
grant update (name, slug, default_locale) on public.organizations to authenticated;
grant update (role) on public.organization_members to authenticated;
grant update (revoked_at) on public.invitations to authenticated;
grant update (name, description, default_assignee_id, archived_at) on public.projects to authenticated;
grant update (type, title, description, status_id, priority, assignee_id, parent_id, due_date, rank)
  on public.tickets to authenticated;
grant update (name, color) on public.labels to authenticated;
grant update (body) on public.comments to authenticated;
grant update (name, revoked_at) on public.api_tokens to authenticated;
grant update (name, enabled, project_id, default_priority, default_assignee_id, config, deleted_at)
  on public.integrations to authenticated;

-- 5. Deletes (RLS decides which rows).
--    projects are archive-only in MVP and get no DELETE grant (§4.3).
grant delete on public.organizations, public.organization_members, public.invitations,
  public.tickets, public.labels, public.ticket_labels, public.comments, public.attachments to authenticated;

-- 6. Functions: exactly the §4.8 "Execute granted to" column, plus the private policy helpers.
grant usage on schema private to authenticated;
grant execute on function private.org_role(uuid), private.has_org_role(uuid, public.org_role),
  private.is_org_member(uuid), private.shares_org_with(uuid), private.project_archived(uuid),
  private.ticket_in_org(uuid, uuid), private.try_uuid(text), private.blocked_extensions(),
  private.current_actor(), private.is_service_role(), private.immutable_unaccent(text),
  private.is_reserved_slug(text), private.supported_locales(), private.rank_after(text) to authenticated;
grant execute on function public.create_organization(text, text), public.accept_invitation(text),
  public.transfer_ownership(uuid, uuid),
  public.create_ticket(uuid, uuid, public.ticket_type, text, text, public.ticket_priority, uuid, uuid, date,
                       text[], text, public.ticket_source, uuid, text),
  public.update_ticket(uuid, uuid, jsonb, uuid), public.set_ticket_labels(uuid, uuid, text[], uuid),
  public.move_ticket(uuid, uuid, text, text, uuid), public.set_column_ranks(uuid, uuid, uuid[], text[]),
  public.create_integration(uuid, public.integration_type, text, uuid, jsonb, public.ticket_priority, uuid),
  public.set_integration_secrets(uuid, text, text, boolean) to authenticated;
grant execute on function public.invitation_preview(text) to anon, authenticated;
grant execute on all functions in schema public to service_role;

-- 7. service_role and schema private. The invoker RPCs that MCP calls as service_role
--    (create_ticket, update_ticket, move_ticket) call private.is_service_role() and
--    private.project_archived(); without these grants they fail with 42501.
grant usage on schema private to service_role;
grant execute on all functions in schema private to service_role;
alter default privileges in schema private grant execute on functions to service_role;

-- ---------------------------------------------------------------------------
-- §5.1 Policies (all for role authenticated)
-- ---------------------------------------------------------------------------

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using ((select private.shares_org_with(id)));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

-- principals
create policy principals_select on public.principals for select to authenticated
  using (
    (kind = 'user' and (id = (select auth.uid()) or (select private.shares_org_with(id))))
    or (kind <> 'user' and (select private.is_org_member(organization_id)))
  );

-- organizations
create policy organizations_select on public.organizations for select to authenticated
  using ((select private.is_org_member(id)));
create policy organizations_update on public.organizations for update to authenticated
  using ((select private.has_org_role(id, 'admin')))
  with check ((select private.has_org_role(id, 'admin')));
create policy organizations_delete on public.organizations for delete to authenticated
  using ((select private.has_org_role(id, 'owner')));

-- organization_members
create policy organization_members_select on public.organization_members for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy organization_members_update on public.organization_members for update to authenticated
  using (
    (select private.has_org_role(organization_id, 'admin'))
    and (role <> 'owner' or (select private.has_org_role(organization_id, 'owner')))
  )
  with check (
    (select private.has_org_role(organization_id, 'admin'))
    and (role <> 'owner' or (select private.has_org_role(organization_id, 'owner')))
  );
create policy organization_members_delete on public.organization_members for delete to authenticated
  using (
    user_id = (select auth.uid())
    or (
      (select private.has_org_role(organization_id, 'admin'))
      and (role <> 'owner' or (select private.has_org_role(organization_id, 'owner')))
    )
  );

-- invitations
create policy invitations_select on public.invitations for select to authenticated
  using ((select private.has_org_role(organization_id, 'admin')));
create policy invitations_insert on public.invitations for insert to authenticated
  with check ((select private.has_org_role(organization_id, 'admin')) and role <> 'owner');
create policy invitations_update on public.invitations for update to authenticated
  using ((select private.has_org_role(organization_id, 'admin')))
  with check ((select private.has_org_role(organization_id, 'admin')));
create policy invitations_delete on public.invitations for delete to authenticated
  using ((select private.has_org_role(organization_id, 'admin')));

-- projects (no DELETE)
create policy projects_select on public.projects for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy projects_insert on public.projects for insert to authenticated
  with check ((select private.has_org_role(organization_id, 'admin')));
create policy projects_update on public.projects for update to authenticated
  using ((select private.has_org_role(organization_id, 'admin')))
  with check ((select private.has_org_role(organization_id, 'admin')));

-- project_statuses / transitions (read-only)
create policy project_statuses_select on public.project_statuses for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy project_status_transitions_select on public.project_status_transitions for select to authenticated
  using ((select private.is_org_member(organization_id)));

-- tickets
create policy tickets_select on public.tickets for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy tickets_insert on public.tickets for insert to authenticated
  with check (
    (select private.has_org_role(organization_id, 'member'))
    and not (select private.project_archived(project_id))
  );
create policy tickets_update on public.tickets for update to authenticated
  using (
    (select private.has_org_role(organization_id, 'member'))
    and not (select private.project_archived(project_id))
  )
  with check (
    (select private.has_org_role(organization_id, 'member'))
    and not (select private.project_archived(project_id))
  );
create policy tickets_delete on public.tickets for delete to authenticated
  using ((select private.has_org_role(organization_id, 'admin')));

-- labels
create policy labels_select on public.labels for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy labels_insert on public.labels for insert to authenticated
  with check ((select private.has_org_role(organization_id, 'member')));
create policy labels_update on public.labels for update to authenticated
  using ((select private.has_org_role(organization_id, 'member')))
  with check ((select private.has_org_role(organization_id, 'member')));
create policy labels_delete on public.labels for delete to authenticated
  using ((select private.has_org_role(organization_id, 'admin')));

-- ticket_labels
create policy ticket_labels_select on public.ticket_labels for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy ticket_labels_insert on public.ticket_labels for insert to authenticated
  with check (
    (select private.has_org_role(organization_id, 'member'))
    and not private.project_archived((select t.project_id from public.tickets t where t.id = ticket_id))
  );
create policy ticket_labels_delete on public.ticket_labels for delete to authenticated
  using (
    (select private.has_org_role(organization_id, 'member'))
    and not private.project_archived((select t.project_id from public.tickets t where t.id = ticket_id))
  );

-- comments
create policy comments_select on public.comments for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy comments_insert on public.comments for insert to authenticated
  with check (
    (select private.has_org_role(organization_id, 'member'))
    and not private.project_archived((select t.project_id from public.tickets t where t.id = ticket_id))
  );
create policy comments_update on public.comments for update to authenticated
  using (
    (select private.has_org_role(organization_id, 'member'))
    and author_id = (select auth.uid())
    and kind = 'user'
  )
  with check (
    (select private.has_org_role(organization_id, 'member'))
    and author_id = (select auth.uid())
    and kind = 'user'
  );
create policy comments_delete on public.comments for delete to authenticated
  using (
    (
      ((select private.has_org_role(organization_id, 'member')) and author_id = (select auth.uid()))
      or (select private.has_org_role(organization_id, 'admin'))
    )
    and not private.project_archived((select t.project_id from public.tickets t where t.id = ticket_id))
  );

-- attachments (no UPDATE)
create policy attachments_select on public.attachments for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy attachments_insert on public.attachments for insert to authenticated
  with check (
    (select private.has_org_role(organization_id, 'member'))
    and not private.project_archived((select t.project_id from public.tickets t where t.id = ticket_id))
  );
create policy attachments_delete on public.attachments for delete to authenticated
  using (
    (
      ((select private.has_org_role(organization_id, 'member')) and uploaded_by = (select auth.uid()))
      or (select private.has_org_role(organization_id, 'admin'))
    )
    and not private.project_archived((select t.project_id from public.tickets t where t.id = ticket_id))
  );

-- activity (read-only; written by definer triggers)
create policy activity_select on public.activity for select to authenticated
  using ((select private.is_org_member(organization_id)));

-- api_tokens (admins; token_hash is not selectable, §5.0)
create policy api_tokens_select on public.api_tokens for select to authenticated
  using ((select private.has_org_role(organization_id, 'admin')));
create policy api_tokens_insert on public.api_tokens for insert to authenticated
  with check ((select private.has_org_role(organization_id, 'admin')));
create policy api_tokens_update on public.api_tokens for update to authenticated
  using ((select private.has_org_role(organization_id, 'admin')))
  with check ((select private.has_org_role(organization_id, 'admin')));

-- integrations (insert via create_integration; soft delete)
create policy integrations_select on public.integrations for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy integrations_update on public.integrations for update to authenticated
  using ((select private.has_org_role(organization_id, 'admin')))
  with check ((select private.has_org_role(organization_id, 'admin')));

-- integration_secrets: no policies on purpose.

-- ingestion tables (read-only for members)
create policy integration_deliveries_select on public.integration_deliveries for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy error_groups_select on public.error_groups for select to authenticated
  using ((select private.is_org_member(organization_id)));
create policy error_events_select on public.error_events for select to authenticated
  using ((select private.is_org_member(organization_id)));
