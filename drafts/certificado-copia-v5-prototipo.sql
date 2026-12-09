-- PROTOTIPO LOCAL para revisar junto con certificado-acumulado-prototipo.sql.
-- No registra migraciones ni reemplaza las funciones V4.
begin;
create function public.tc_export_owner_v5() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare
  uid uuid:=auth.uid();
  tbl text;
  sort_col text;
  rows jsonb;
  tbls jsonb:='{}'::jsonb;
  counts jsonb:='{}'::jsonb;
  total integer:=0;
  allowed text[]:=array[
   'elite_works','elite_contractors','elite_work_contractors',
   'elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions',
   'elite_work_checklist_items','elite_daily_reports','elite_incidents',
   'elite_capacity_reviews','elite_contract_plan_versions','elite_contract_plan_drafts',
   'elite_holiday_calendars','elite_task_orders','elite_history','elite_work_economic_entries',
   'tc_cost_forecast_snapshots',
   'elite_ai_learnings','elite_ai_corrections','elite_ai_learning_history',
   'elite_ai_correction_history','elite_ai_agent_settings','tc_certification_checkpoints'
  ];
begin
 if uid is null then raise exception 'Sesión requerida';end if;
 foreach tbl in array allowed loop
  sort_col:=case tbl
   when 'elite_work_plans' then 't.work_id'
   when 'elite_contract_plan_drafts' then 't.work_id'
   when 'elite_holiday_calendars' then 't.user_id'
   when 'elite_task_orders' then 't.user_id,t.group_key'
   when 'elite_ai_agent_settings' then 't.user_id'
   else 't.id' end;
  execute pg_catalog.format(
   'select coalesce(jsonb_agg(to_jsonb(t) order by %s),''[]''::jsonb) from public.%I t where t.user_id=$1',
   sort_col,tbl) into rows using uid;
  total:=total+pg_catalog.jsonb_array_length(rows);
  if total>120000 then raise exception 'Copia demasiado grande por cantidad de registros';end if;
  tbls:=tbls||pg_catalog.jsonb_build_object(tbl,rows);
  counts:=counts||pg_catalog.jsonb_build_object(tbl,pg_catalog.jsonb_array_length(rows));
 end loop;
 if pg_catalog.octet_length(tbls::text)>62914560 then raise exception 'Copia demasiado grande por tamaño';end if;
 return pg_catalog.jsonb_build_object(
  'format','tu-controlas-structured-export','version',5,
  'owner_id',uid,'exported_at',pg_catalog.statement_timestamp(),
  'counts',counts,'tables',tbls);
end $$;
revoke all on function public.tc_export_owner_v5() from public,anon,authenticated;
grant execute on function public.tc_export_owner_v5() to authenticated;

create function public.tc_restore_empty_owner_v5(archive jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); certificates jsonb; base jsonb; result jsonb; n integer;
begin
 if uid is null or jsonb_typeof(archive) is distinct from 'object'
  or archive->>'format' is distinct from 'tu-controlas-structured-export'
  or archive->>'version' is distinct from '5'
  or archive->>'owner_id' is distinct from uid::text then
  raise exception 'La copia es incompatible o pertenece a otra cuenta.';
 end if;
 if octet_length(archive::text)>62914560 then raise exception 'La copia excede el tamaño permitido.'; end if;
 if jsonb_typeof(archive->'tables') is distinct from 'object'
  or jsonb_typeof(archive->'counts') is distinct from 'object'
  or (select count(*) from jsonb_object_keys(archive->'tables'))<>24
  or (select count(*) from jsonb_object_keys(archive->'counts'))<>24 then
  raise exception 'La copia no contiene exactamente las tablas de V5.';
 end if;
 certificates:=archive#>'{tables,tc_certification_checkpoints}';
 if jsonb_typeof(certificates) is distinct from 'array' then raise exception 'Certificaciones no válidas.'; end if;
 n:=jsonb_array_length(certificates);
 if n>120000 or (archive#>>'{counts,tc_certification_checkpoints}') is distinct from n::text then
  raise exception 'El recuento de certificaciones no coincide.';
 end if;
 if exists(select 1 from jsonb_each_text(archive->'counts') where value !~ '^[0-9]{1,6}$' or value is null)
  then raise exception 'Recuentos no válidos.'; end if;
 if (select sum(value::bigint) from jsonb_each_text(archive->'counts'))>120000
  then raise exception 'La copia tiene demasiados registros.'; end if;
 if exists(select 1 from jsonb_array_elements(certificates) row
  where jsonb_typeof(row) is distinct from 'object'
   or row->>'user_id' is distinct from uid::text) then raise exception 'Certificación de otro propietario.'; end if;
 if exists(select 1 from jsonb_array_elements(certificates) row
  where not (row ?& array['id','user_id','work_id','cutoff','revision','amount','recorded_at'])
   or (row-array['id','user_id','work_id','cutoff','revision','amount','recorded_at'])<>'{}'::jsonb) then
  raise exception 'Campos de certificación no válidos.';
 end if;
 if exists(select 1 from public.tc_certification_checkpoints c where c.user_id=uid)
  then raise exception 'La cuenta ya tiene certificaciones. No se sobrescribe nada.'; end if;
 -- The existing V4 function validates the original 23 tables and serializes
 -- recovery by owner. An error below rolls that restoration back as well.
 base:=jsonb_set(archive,'{version}','4'::jsonb)#-'{tables,tc_certification_checkpoints}'#-'{counts,tc_certification_checkpoints}';
 result:=public.tc_restore_empty_owner_v4(base);
 insert into public.tc_certification_checkpoints
 select * from jsonb_populate_recordset(null::public.tc_certification_checkpoints,certificates);
 return result||jsonb_build_object('certification_checkpoints',n,'version',5,'tables',24,'records',(result->>'records')::integer+n);
end $$;
revoke all on function public.tc_restore_empty_owner_v5(jsonb) from public,anon,authenticated;
grant execute on function public.tc_restore_empty_owner_v5(jsonb) to authenticated;
commit;
