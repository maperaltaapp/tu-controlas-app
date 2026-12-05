-- New documents remain in each client's Drive or device.
-- Preserve the existing owner-scoped SELECT/DELETE policies for legacy files.
begin;
drop policy if exists tc_work_files_no_new_uploads on storage.objects;
create policy tc_work_files_no_new_uploads on storage.objects as restrictive
 for insert to public with check (bucket_id <> 'elite-work-files');
drop policy if exists tc_work_files_no_replacements on storage.objects;
create policy tc_work_files_no_replacements on storage.objects as restrictive
 for update to public using (bucket_id <> 'elite-work-files')
 with check (bucket_id <> 'elite-work-files');
commit;
