-- CANDIDATE ROLLBACK ONLY. Refuse after any report was saved without a measurement.
begin;
do $migration$
declare
 target regprocedure:=to_regprocedure('public.elite_save_daily_activities(uuid,uuid,date,jsonb,timestamptz,integer)');
 body text;
 ddl text;
begin
 select prosrc into body from pg_proc where oid=target;
 if md5(body)='80e228295b9b034cad59e127b35cfa0b' then return;end if;
 if md5(body) is distinct from '7ce6d3d1176887800f2959b120b80975' then
  raise exception 'La versión instalada para guardar partes no coincide. No se modificó.';
 end if;
 lock table public.elite_daily_reports in share mode;
 if exists(select from public.elite_daily_reports r cross join lateral jsonb_array_elements(r.activities) item
  where jsonb_typeof(item->'progress_pct') is distinct from 'number') then
  raise exception 'Hay partes guardados sin medición. Conserva la función compatible; no se modificaron datos.';
 end if;
 ddl:=pg_get_functiondef(target);
 ddl:=replace(ddl,$before$     if jsonb_typeof(previous_item->'progress_pct')='number' and (old_measurement is null or old_measurement->'percent' is distinct from previous_item->'progress_pct') then raise exception 'La medición de ese día cambió en Gantt. Actualiza el avance allí antes de corregir el parte.';end if;
     if previous_item is not null and previous_item->>'progress_pct' is null and old_measurement is not null then
      raise exception 'Ese día ya tiene una medición en Gantt. Consérvala y deja el avance del parte vacío.';
     end if;$before$,$after$     if previous_item is not null and (old_measurement is null or old_measurement->'percent' is distinct from previous_item->'progress_pct') then raise exception 'La medición de ese día cambió en Gantt. Actualiza el avance allí antes de corregir el parte.';end if;$after$);
 ddl:=replace(ddl,$before$    if percent is not null and (previous_item is null or previous_item->'progress_pct' is distinct from item->'progress_pct') then$before$,$after$    if previous_item is null or previous_item->'progress_pct' is distinct from item->'progress_pct' then$after$);
 ddl:=replace(ddl,$before$  if jsonb_typeof(previous_item->'progress_pct')='number' and item->>'progress_pct' is null then
   raise exception 'Conserva el avance ya registrado. Para corregirlo, indica un porcentaje.';
  end if;
  -- Persist explicit absence without modifying archived historical rows.
  if not (item ? 'progress_pct') and previous_item is null then item:=item||jsonb_build_object('progress_pct',null);end if;
  if item ? 'contractor_id' and jsonb_typeof(item->'contractor_id') not in ('string','null') then$before$,$after$  if item ? 'contractor_id' and jsonb_typeof(item->'contractor_id') not in ('string','null') then$after$);
 ddl:=replace(ddl,$before$    coalesce(jsonb_typeof(item->'progress_pct'),'null') not in ('number','null') or
    (item->>'progress_pct')::numeric not between 0 and 100 or (item->>'progress_pct')::numeric<>round((item->>'progress_pct')::numeric,2) or$before$,$after$    jsonb_typeof(item->'progress_pct') is distinct from 'number' or (item->>'progress_pct')::numeric not between 0 and 100 or (item->>'progress_pct')::numeric<>round((item->>'progress_pct')::numeric,2) or$after$);
 execute ddl;
 if (select md5(prosrc) from pg_proc where oid=target) is distinct from '80e228295b9b034cad59e127b35cfa0b' then
  raise exception 'No se pudo verificar la reversión de la operación de partes.';
 end if;
end
$migration$;
commit;
