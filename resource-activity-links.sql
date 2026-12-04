begin;
alter table public.elite_work_contractors
 add column activity_id text,
 add column activity_name text,
 add constraint elite_work_contractor_activity_context check (
  (activity_id is null and activity_name is null)
  or (length(btrim(coalesce(activity_id,''))) between 1 and 200
      and length(btrim(coalesce(activity_name,''))) between 1 and 160)
 );
create index elite_work_contractor_activity_link
 on public.elite_work_contractors(user_id,work_id,activity_id) where activity_id is not null;
-- Incidents and resource assignments share owner/work validation and historical labels.
create trigger zz_tc_check_work_contractor_activity before insert or update on public.elite_work_contractors
 for each row execute function elite_private.incident_activity_guard();
commit;
