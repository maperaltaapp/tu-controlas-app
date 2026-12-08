-- P2-2 integration candidate. Install only in isolated QA, not as a migration.
-- Reuse the canonical save and assess the normalized result before commit.
begin;
create or replace function public.tc_save_gantt_reviewed(
 target_work uuid, new_phases jsonb, expected_revision integer,
 freeze_baseline boolean, confirm_work boolean, exception_reason text,
 accepted_overlaps jsonb
) returns public.elite_work_plans language plpgsql security definer set search_path='' as $$
declare
 uid uuid:=auth.uid();
 plans_before jsonb;
 companies jsonb;
 saved public.elite_work_plans;
 decision jsonb;
begin
 if uid is null then raise exception 'Inicia sesión'; end if;
 if accepted_overlaps is not null and
   (jsonb_typeof(accepted_overlaps) is distinct from 'array' or octet_length(accepted_overlaps::text)>250000) then
  raise exception 'Revisión de disponibilidad no válida';
 end if;
 -- Same lock as elite_save_gantt; take it before collecting both snapshots.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 if not exists(select 1 from public.elite_works w where w.user_id=uid and w.id=target_work and w.archived_at is null) then
  raise exception 'Obra no encontrada';
 end if;
 select coalesce(jsonb_agg(jsonb_build_object('work_id',p.work_id,'phases',p.phases,
  'working_calendar',p.working_calendar)),'[]') into plans_before
 from public.elite_work_plans p
 join public.elite_works w on w.id=p.work_id and w.user_id=uid
 where p.user_id=uid and w.archived_at is null;
 select coalesce(jsonb_agg(jsonb_build_object('id',c.id,'kind',c.kind)),'[]') into companies
 from public.elite_contractors c where c.user_id=uid and c.archived_at is null;

 -- If either legacy validation or this review fails, the whole function rolls
 -- back, including plan, linked tasks, snapshots and history.
 saved:=public.elite_save_gantt(target_work,new_phases,expected_revision,freeze_baseline,confirm_work,exception_reason);
 decision:=elite_private.tc_gantt_overlap_review(plans_before,companies,target_work::text,
  jsonb_build_object('work_id',saved.work_id,'phases',saved.phases,'working_calendar',saved.working_calendar),accepted_overlaps);
 if not (decision->>'allowed')::boolean then
  raise exception 'GANTT_AVAILABILITY_REVIEW' using detail=(decision->'issues')::text;
 end if;
 if jsonb_array_length(decision->'issues')>0 then
  insert into public.elite_plan_exceptions(user_id,work_id,reason,conflicts)
  values(uid,target_work,'Coincidencia de disponibilidad aceptada',decision->'issues');
 end if;
 return saved;
end;
$$;
revoke all on function public.tc_save_gantt_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb) from public,anon;
grant execute on function public.tc_save_gantt_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb) to authenticated;
commit;
