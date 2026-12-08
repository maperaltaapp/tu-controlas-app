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
