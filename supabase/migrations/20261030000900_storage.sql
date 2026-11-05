-- design §5.1 (Storage): private `attachments` bucket and storage.objects policies.
-- Object paths: <organization_id>/<ticket_id>/<uuid>-<sanitized name>.

insert into storage.buckets (id, name, public, file_size_limit)
values ('attachments', 'attachments', false, 52428800)
on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit;

create policy attachments_objects_select on storage.objects for select to authenticated
  using (
    bucket_id = 'attachments'
    and (select private.is_org_member(private.try_uuid((storage.foldername(name))[1])))
  );

create policy attachments_objects_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'attachments'
    and (select private.has_org_role(private.try_uuid((storage.foldername(name))[1]), 'member'))
    and private.ticket_in_org(
      private.try_uuid((storage.foldername(name))[2]),
      private.try_uuid((storage.foldername(name))[1])
    )
    and not private.project_archived(
      (select t.project_id from public.tickets t where t.id = private.try_uuid((storage.foldername(name))[2]))
    )
    and lower(coalesce(storage.extension(name), '')) <> all (private.blocked_extensions())
  );

create policy attachments_objects_delete on storage.objects for delete to authenticated
  using (
    bucket_id = 'attachments'
    and (
      (
        owner_id = (select auth.uid())::text
        and (select private.has_org_role(private.try_uuid((storage.foldername(name))[1]), 'member'))
      )
      or (select private.has_org_role(private.try_uuid((storage.foldername(name))[1]), 'admin'))
    )
  );
