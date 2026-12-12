-- Local lab. Independent checks for references serialized inside work JSON.
begin;
create function elite_private.tc_check_work_restore_references_lab(selected jsonb)
returns void language plpgsql security invoker set search_path='' as $lab$
begin
 if exists(
  select from jsonb_array_elements(selected->'elite_work_plans') p
  cross join lateral jsonb_array_elements(p->'phases') a
  where nullif(a->>'task_id','') is not null and not exists(
   select from jsonb_array_elements(selected->'elite_tasks') t where t->>'id'=a->>'task_id'
  )
 ) then raise exception 'Falta una tarea vinculada al Gantt.';end if;
 if exists(
  with phases as (
   select a->>'id' id from jsonb_array_elements(selected->'elite_work_plans') p cross join lateral jsonb_array_elements(p->'phases') a
   union
   select a->>'id' id from jsonb_array_elements(selected->'elite_plan_versions') p cross join lateral jsonb_array_elements(p->'snapshot'->'phases') a
  )
  select from jsonb_array_elements(selected->'elite_daily_reports') r
  cross join lateral jsonb_array_elements(coalesce(nullif(r->'activities','null'::jsonb),'[]')) a
  where nullif(a->>'activity_id','') is not null and not exists(select from phases p where p.id=a->>'activity_id')
 ) then raise exception 'Falta una actividad actual o histórica de un parte.';end if;
 if exists(select from jsonb_array_elements(selected->'elite_incidents') i
  where nullif(i->>'report_id','') is not null and not exists(
   select from jsonb_array_elements(selected->'elite_daily_reports') r where r->>'id'=i->>'report_id'
  )
 ) then raise exception 'Falta el parte vinculado a una incidencia.';end if;
 if exists(
  with entries as (select r row from jsonb_array_elements(selected->'elite_work_economic_entries') r),
  items as (select row,row->'valuation'->'input' data from entries where row->>'kind'='accrual')
  select from items v where jsonb_typeof(v.data) is distinct from 'object'
    or not exists(select from jsonb_array_elements(selected->'elite_daily_reports') r where r->>'id'=v.data->>'report_id')
    or not exists(
     select from jsonb_array_elements(selected->'elite_work_contractors') a
     cross join lateral jsonb_array_elements(coalesce(nullif(a->'economic_terms','null'::jsonb),'[]')) t
     where a->>'id'=v.data->>'assignment_id' and t->>'id'=v.data->>'terms_id'
    )
    or (nullif(v.data->>'covered_by','') is not null and not exists(
      select from entries c where c.row->>'id'=v.data->>'covered_by' and c.row->>'kind'='actual' and
       (c.row->'valuation' is null or c.row->'valuation'='null'::jsonb)
    ))
    or (v.data->'covered'='true'::jsonb and v.data->'void' is distinct from 'true'::jsonb and nullif(v.data->>'covered_by','') is null)
    or (nullif(v.data->>'previous_id','') is not null and not exists(
      select from items old where old.row->>'id'=v.data->>'previous_id'
       and old.data->>'report_id'=v.data->>'report_id'
       and old.data->'activity_key'=v.data->'activity_key'
    ))
 ) then raise exception 'Falta una referencia de valoración, tarifa o coste real.';end if;
 if exists(
  with recursive edges as (
   select r->>'id' id,nullif(r->'valuation'->'input'->>'previous_id','') prev
   from jsonb_array_elements(selected->'elite_work_economic_entries') r where r->>'kind'='accrual'
  ), chain(next_id,visited,cycle) as (
   select e.prev,array[e.id],false from edges e where e.prev is not null
   union all select e.prev,c.visited||e.id,e.id=any(c.visited)
   from chain c join edges e on e.id=c.next_id where not c.cycle
  ) select from chain where cycle
  union all select from edges where prev is not null group by prev having count(*)>1
 ) then raise exception 'La valoración contiene un ciclo o revisiones bifurcadas.';end if;
end
$lab$;
revoke all on function elite_private.tc_check_work_restore_references_lab(jsonb) from public,anon,authenticated;
commit;
