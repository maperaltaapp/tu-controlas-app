-- Local validation draft only. No RPC, grants, or database writes.
-- Checks the exact already-selected set before testing any import of work rows.
begin;
create function elite_private.tc_check_work_restore_envelope_lab(target_owner uuid,target_work uuid,selected jsonb)
returns integer language plpgsql security invoker set search_path='' as $lab$
declare
 allowed constant text[]:=array['elite_works','elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions',
   'elite_work_checklist_items','elite_daily_reports','elite_incidents','elite_contract_plan_versions','elite_contract_plan_drafts',
   'elite_work_contractors','elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history','tc_certification_checkpoints'];
 table_name text; key_name text; entries jsonb; total integer:=0;
begin
 if target_owner is null or target_work is null or jsonb_typeof(selected) is distinct from 'object' then
  raise exception 'Expediente no válido.';
 end if;
 if exists(select from jsonb_object_keys(selected) k where not (k=any(allowed))) then
  raise exception 'El expediente contiene tablas de cuenta.';
 end if;
 foreach table_name in array allowed loop
  entries:=case when table_name='tc_certification_checkpoints' then coalesce(selected->table_name,'[]'::jsonb) else selected->table_name end;
  if jsonb_typeof(entries) is distinct from 'array' then raise exception 'Falta una tabla del expediente.';end if;
  total:=total+jsonb_array_length(entries);
  if total>120000 then raise exception 'El expediente supera el máximo de filas.';end if;
  key_name:=case when table_name in ('elite_work_plans','elite_contract_plan_drafts') then 'work_id' else 'id' end;
  if exists(select from jsonb_array_elements(entries) r
   where jsonb_typeof(r) is distinct from 'object' or r->>'user_id' is distinct from target_owner::text or nullif(r->>key_name,'') is null) then
   raise exception 'Una fila no pertenece a la cuenta o no tiene identificador.';
  end if;
  if jsonb_array_length(entries)<>(select count(distinct r->>key_name) from jsonb_array_elements(entries) r) then
   raise exception 'El expediente contiene identificadores repetidos.';
  end if;
  if table_name='elite_works' then
   if jsonb_array_length(entries)<>1 or entries->0->>'id' is distinct from target_work::text then
    raise exception 'La copia debe contener exactamente la obra seleccionada.';
   end if;
  elsif table_name='elite_history' then
   if exists(select from jsonb_array_elements(entries) r where
     case r->>'entity_type'
      when 'elite_works' then r->>'entity_id' is distinct from target_work::text
      when 'elite_work_plans' then r->>'entity_id' is distinct from target_work::text
      when 'elite_tasks' then not exists(select from jsonb_array_elements(selected->'elite_tasks') t where t->>'id'=r->>'entity_id')
      when 'elite_work_contractors' then not exists(select from jsonb_array_elements(selected->'elite_work_contractors') a where a->>'id'=r->>'entity_id')
      else true
     end) then raise exception 'Un evento no está vinculado a la obra seleccionada.';end if;
  elsif exists(select from jsonb_array_elements(entries) r where r->>'work_id' is distinct from target_work::text) then
   raise exception 'Una fila no pertenece a la obra seleccionada.';
  end if;
 end loop;
 return total;
end
$lab$;
revoke all on function elite_private.tc_check_work_restore_envelope_lab(uuid,uuid,jsonb) from public,anon,authenticated;
commit;
