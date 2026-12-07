-- Capture approved planning pointers from the actual reference_versions column.
-- Keep the existing worksheet validation and all privileges untouched.
begin;
do $patch$
declare source text; old_sql text:=$old$select jsonb_build_object('reference_version',to_jsonb(p)->'reference_version','reference_scope',to_jsonb(p)->'reference_scope','reference_economic_id',to_jsonb(p)->'reference_economic_id') into meta from public.elite_work_plans p where work_id=new.work_id and user_id=auth.uid();$old$;
 new_sql text:=$new$select jsonb_build_object('reference_version',approved.item->'version','reference_scope',approved.item->'scope','reference_economic_id',approved.item->'economic_id','reference_id',approved.item->'id') into meta
  from public.elite_work_plans p left join lateral (
   select item from jsonb_array_elements(coalesce(to_jsonb(p)->'reference_versions','[]'::jsonb)) item
   where item->>'kind'='planned' and item->>'status'='approved'
    and (nullif(item->>'approved_date','') is null or item->>'approved_date'<=new.as_of::text)
   order by (item->>'version')::integer desc limit 1
  ) approved on true where p.work_id=new.work_id and p.user_id=auth.uid();$new$;
begin
 if (select md5(prosrc) from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure) is distinct from '4b943c41682dd703dcf1dedc36f555b6'
  then raise exception 'La validación de planilla cambió. Revisar antes de migrar.';end if;
 source:=pg_get_functiondef('elite_private.tc_check_cost_sheet()'::regprocedure);
 if position(old_sql in source)=0 then raise exception 'Contexto de planificación no reconocido.';end if;
 execute replace(source,old_sql,new_sql);
end $patch$;
commit;
