-- Candidate: install only after approval and validated QA.
begin;
-- Isolated parity candidate, not an installed migration.
-- Input is prepared by the existing authorized save path: validated rows and
-- one effective working calendar per work. No tables, writes, or exposed RPC.
create or replace function elite_private.tc_gantt_overlap_preview(plans jsonb, companies jsonb, target text)
returns jsonb language sql immutable set search_path='' as $$
 with visible_companies as (
  select c->>'id' as id from jsonb_array_elements(companies) c
  where nullif(c->>'archived_at','') is null and c->>'kind' is distinct from 'supplier'
 ), slots as (
  select w->>'work_id' as work_id,f->>'id' as id,f->>'contractor_id' as contractor_id,
    (f->>'start')::date as first_day,(f->>'end')::date as last_day,
    nullif(w->'working_calendar','null'::jsonb) as calendar
  from jsonb_array_elements(plans) w
  cross join lateral jsonb_array_elements(w->'phases') f
  join visible_companies c on c.id=f->>'contractor_id'
  where nullif(w->>'archived_at','') is null and not coalesce((w->>'archived')::boolean,false)
    and nullif(f->>'id','') is not null and not coalesce((f->>'is_group')::boolean,false)
    and not exists(select 1 from jsonb_array_elements(w->'phases') child where child->>'parent_id'=f->>'id')
 ), overlap_days as (
  select a.contractor_id,a.work_id as aw,a.id as ai,a.first_day as a_first,a.last_day as a_last,
   b.work_id as bw,b.id as bi,b.first_day as b_first,b.last_day as b_last,d.on_day
  from slots a join slots b on b.contractor_id=a.contractor_id
   and (a.work_id collate "C",a.id collate "C")<(b.work_id collate "C",b.id collate "C")
   and a.first_day<=b.last_day and b.first_day<=a.last_day
  cross join lateral generate_series(0,least(a.last_day,b.last_day)-greatest(a.first_day,b.first_day)) span(delta)
  cross join lateral (select greatest(a.first_day,b.first_day)+span.delta as on_day) d
  where (target is null or a.work_id=target or b.work_id=target)
   and (a.calendar is null or elite_private.work_day(d.on_day,a.calendar))
   and (b.calendar is null or elite_private.work_day(d.on_day,b.calendar))
 ), spans as (
  select *, on_day-(row_number() over(partition by contractor_id,aw,ai,bw,bi order by on_day))::integer as island
  from overlap_days
 ), result as (
  select contractor_id,aw,ai,a_first,a_last,bw,bi,b_first,b_last,min(on_day) first_day,max(on_day) last_day
  from spans group by contractor_id,aw,ai,a_first,a_last,bw,bi,b_first,b_last,island
 )
 select coalesce(jsonb_agg(jsonb_build_object('contractor_id',contractor_id,
  'activities',jsonb_build_array(
   jsonb_build_object('work_id',aw,'id',ai,'start',a_first,'end',a_last),
   jsonb_build_object('work_id',bw,'id',bi,'start',b_first,'end',b_last)),
  'from',first_day,'to',last_day)
  order by contractor_id collate "C",aw collate "C",ai collate "C",a_first,a_last,bw collate "C",bi collate "C",b_first,b_last,first_day,last_day),'[]'::jsonb)
 from result;
$$;
revoke all on function elite_private.tc_gantt_overlap_preview(jsonb,jsonb,text) from public;

-- A pre-existing unchanged conflict does not block unrelated changes.
create or replace function elite_private.tc_gantt_new_overlap_preview(plans jsonb, companies jsonb, target text, proposed jsonb)
returns jsonb language sql immutable set search_path='' as $$
 with before_set as (
  select elite_private.tc_gantt_overlap_preview(plans,companies,target) as issues
 ), proposed_plans as (
  select coalesce(jsonb_agg(p),'[]'::jsonb)||jsonb_build_array(proposed) as plans
  from jsonb_array_elements(plans) p where p->>'work_id'<>target
 )
 select coalesce(jsonb_agg(next.value order by next.position),'[]'::jsonb)
 from before_set,proposed_plans,
 lateral jsonb_array_elements(elite_private.tc_gantt_overlap_preview(proposed_plans.plans,companies,target))
 with ordinality as next(value,position)
 where not before_set.issues @> jsonb_build_array(next.value);
$$;
revoke all on function elite_private.tc_gantt_new_overlap_preview(jsonb,jsonb,text,jsonb) from public;

-- Pre-save decision helper; callers must build current snapshots under the
-- lock used for saving. This is not a guard attached to any current RPC.
create or replace function elite_private.tc_gantt_overlap_review(plans jsonb, companies jsonb, target text, proposed jsonb, accepted jsonb)
returns jsonb language sql immutable set search_path='' as $$
 select jsonb_build_object('issues',current_issues,
   'allowed',current_issues='[]'::jsonb or coalesce(current_issues=accepted,false))
 from (select elite_private.tc_gantt_new_overlap_preview(plans,companies,target,proposed) current_issues) checked;
$$;
revoke all on function elite_private.tc_gantt_overlap_review(jsonb,jsonb,text,jsonb,jsonb) from public;

-- P2-2 integration candidate. Install only in isolated QA, not as a migration.
-- Reuse the canonical save and assess the normalized result before commit.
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

-- Optional isolated QA path; not a production migration.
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
