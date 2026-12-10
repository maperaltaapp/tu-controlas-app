-- Isolated QA proposal, not an installed migration.
-- Stable review context: only inputs relevant to the reservation or company incidents.
-- This function alone does not serialize writes. The final save must lock, compare
-- the snapshot and write in the same transaction, using the same scope as preview.
begin;

create function public.tc_assignment_review_context(
 target_work uuid, target_company uuid, target_assignment uuid default null,
 target_activity uuid default null, target_concept uuid default null,
 target_start date default null, target_end date default null
) returns text
language plpgsql volatile security invoker set search_path=''
as $context$
declare
 owner uuid:=auth.uid();
 stop_on date:=coalesce(target_end,target_start);
 incidents jsonb;
 reservations jsonb:='[]'::jsonb;
 calendars jsonb:='[]'::jsonb;
 begin_plan jsonb;
 shared_revision bigint;
begin
 if owner is null then raise exception 'Inicia sesión';end if;
 if not exists(select 1 from public.elite_works w where w.user_id=owner and w.id=target_work and w.archived_at is null)
 or not exists(select 1 from public.elite_contractors c where c.user_id=owner and c.id=target_company and c.archived_at is null) then
  raise exception 'No se pudo comprobar la asignación.';
 end if;
 if target_end is not null and (target_start is null or target_end<target_start) then
  raise exception 'El periodo de la asignación no es válido.';
 end if;
 select coalesce(jsonb_agg(jsonb_build_array(i.id,extract(epoch from i.updated_at)) order by i.id),'[]'::jsonb)
 into incidents from public.elite_incidents i where i.user_id=owner and i.contractor_id=target_company;

 if target_concept is not null and target_start is not null then
  with overlapping as(
   select a.id,a.work_id,a.activity_id,a.entry_date,a.planned_end,a.planned_quantity,a.concept_unit
   from public.elite_work_contractors a
   join public.elite_works w on w.user_id=owner and w.id=a.work_id and w.archived_at is null
   where a.user_id=owner and a.contractor_id=target_company and a.concept_id=target_concept
     and a.id is distinct from target_assignment and a.unlinked_at is null
     and a.entry_date<=stop_on and coalesce(a.planned_end,a.entry_date)>=target_start
  )
  select
   coalesce(jsonb_agg(jsonb_build_array(a.id,a.work_id,a.activity_id,a.entry_date,a.planned_end,a.planned_quantity,a.concept_unit) order by a.id),'[]'::jsonb),
   coalesce(jsonb_agg(jsonb_build_array(a.id,p.working_calendar,exists(
    select 1 from jsonb_array_elements(p.phases) phase where phase->>'id'=a.activity_id::text
   )) order by a.id) filter(where a.activity_id is not null),'[]'::jsonb)
  into reservations,calendars from overlapping a
  left join public.elite_work_plans p on p.user_id=owner and p.work_id=a.work_id;
  if target_activity is not null and jsonb_array_length(calendars)>0 then
   select jsonb_build_array(p.working_calendar,exists(
    select 1 from jsonb_array_elements(p.phases) phase where phase->>'id'=target_activity::text
   )) into begin_plan from public.elite_work_plans p where p.user_id=owner and p.work_id=target_work;
   select h.revision into shared_revision from public.elite_holiday_calendars h where h.user_id=owner;
  end if;
 end if;
 return encode(sha256(convert_to(jsonb_build_array('tc-reservation-v1',owner,target_work,target_company,
  target_assignment,target_activity,target_concept,target_start,target_end,incidents,reservations,calendars,begin_plan,shared_revision)::text,'UTF8')),'hex');
end;
$context$;
revoke all on function public.tc_assignment_review_context(uuid,uuid,uuid,uuid,uuid,date,date) from public,anon;
grant execute on function public.tc_assignment_review_context(uuid,uuid,uuid,uuid,uuid,date,date) to authenticated;
commit;
