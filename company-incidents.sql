-- Company incidents share the existing incident history and owner policies.
begin;
alter table public.elite_incidents
 add column contractor_id uuid,
 alter column work_id drop not null,
 add constraint elite_incidents_company_owner_fk
   foreign key (contractor_id,user_id) references public.elite_contractors(id,user_id),
 add constraint elite_incidents_context_check
   check (work_id is not null or contractor_id is not null),
 add constraint elite_incidents_report_context_check
   check (report_id is null or work_id is not null);
create index elite_incidents_owner_company_date
 on public.elite_incidents(user_id,contractor_id,incident_date desc,id)
 where contractor_id is not null;
commit;
