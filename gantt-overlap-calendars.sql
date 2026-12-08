-- Optional isolated QA path; not a production migration.
begin;
create or replace function elite_private.tc_overlap_snapshot(uid uuid)
returns jsonb language sql stable set search_path='' as $$
 select jsonb_build_object(
 'plans',(select coalesce(jsonb_agg(jsonb_build_object('work_id',p.work_id,'phases',p.phases,
   'working_calendar',p.working_calendar)),'[]')
   from public.elite_work_plans p join public.elite_works w on w.id=p.work_id and w.user_id=uid
   where p.user_id=uid and w.archived_at is null),
 'companies',(select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind)),'[]')
   from public.elite_contractors c where c.user_id=uid and c.archived_at is null));
$$;
revoke all on function elite_private.tc_overlap_snapshot(uuid) from public,anon,authenticated;

create or replace function elite_private.tc_finish_calendar_overlap(
 uid uuid,before_state jsonb, target uuid, accepted jsonb
) returns void language plpgsql set search_path='' as $$
declare after_state jsonb;previous jsonb;current_issues jsonb;work uuid;
begin
 after_state:=elite_private.tc_overlap_snapshot(uid);
 previous:=elite_private.tc_gantt_overlap_preview(before_state->'plans',before_state->'companies',target::text);
 select coalesce(jsonb_agg(next.value order by next.position),'[]') into current_issues
 from jsonb_array_elements(elite_private.tc_gantt_overlap_preview(after_state->'plans',after_state->'companies',target::text))
 with ordinality as next(value,position) where not previous @> jsonb_build_array(next.value);
 if current_issues='[]'::jsonb then return;end if;
 if current_issues is distinct from accepted then
   raise exception 'GANTT_AVAILABILITY_REVIEW' using detail=current_issues::text;
 end if;
 -- Attribute each accepted pair once. Common calendars may touch several works.
 for work in select distinct coalesce(target,(i->'activities'->0->>'work_id')::uuid) from jsonb_array_elements(current_issues) i loop
  insert into public.elite_plan_exceptions(user_id,work_id,reason,conflicts)
  select uid,work,'Coincidencia de disponibilidad aceptada al cambiar el calendario',jsonb_agg(i)
  from jsonb_array_elements(current_issues) i
  where coalesce(target,(i->'activities'->0->>'work_id')::uuid)=work;
 end loop;
end;
$$;
revoke all on function elite_private.tc_finish_calendar_overlap(uuid,jsonb,uuid,jsonb) from public,anon,authenticated;

create or replace function public.tc_save_work_calendar_reviewed(
 target_work uuid,expected_revision integer,new_calendar jsonb,new_phases jsonb,
 exception_reason text,accepted_overlaps jsonb
) returns public.elite_work_plans language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();before_state jsonb;result public.elite_work_plans;
begin
 if uid is null then raise exception 'Inicia sesión';end if;
 if accepted_overlaps is not null and (jsonb_typeof(accepted_overlaps)<>'array' or octet_length(accepted_overlaps::text)>250000) then
  raise exception 'Revisión de disponibilidad no válida';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 before_state:=elite_private.tc_overlap_snapshot(uid);
 result:=public.elite_save_work_calendar(target_work,expected_revision,new_calendar,new_phases,exception_reason);
 perform elite_private.tc_finish_calendar_overlap(uid,before_state,target_work,accepted_overlaps);
 return result;
end;
$$;
revoke all on function public.tc_save_work_calendar_reviewed(uuid,integer,jsonb,jsonb,text,jsonb) from public,anon;
grant execute on function public.tc_save_work_calendar_reviewed(uuid,integer,jsonb,jsonb,text,jsonb) to authenticated;

create or replace function public.tc_save_shared_holidays_reviewed(
 new_exceptions jsonb,expected_revision integer,expected_plans jsonb,
 exception_reason text,accepted_overlaps jsonb
) returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();before_state jsonb;result jsonb;
begin
 if uid is null then raise exception 'Inicia sesión';end if;
 if accepted_overlaps is not null and (jsonb_typeof(accepted_overlaps)<>'array' or octet_length(accepted_overlaps::text)>250000) then
  raise exception 'Revisión de disponibilidad no válida';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 before_state:=elite_private.tc_overlap_snapshot(uid);
 result:=public.elite_save_shared_holidays(new_exceptions,expected_revision,expected_plans,false,exception_reason);
 perform elite_private.tc_finish_calendar_overlap(uid,before_state,null,accepted_overlaps);
 return result;
end;
$$;
revoke all on function public.tc_save_shared_holidays_reviewed(jsonb,integer,jsonb,text,jsonb) from public,anon;
grant execute on function public.tc_save_shared_holidays_reviewed(jsonb,integer,jsonb,text,jsonb) to authenticated;
commit;
