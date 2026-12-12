-- Disposable integration candidate. Private invoker functions; no RPC or grants.
-- Exact stable row identifiers are kept. History/version identity numbers are
-- storage keys, regenerated without touching the old sequence or existing rows.
begin;
create function elite_private.tc_check_imported_work_row_lab(relation_name text, original jsonb, saved jsonb)
returns void language plpgsql security invoker set search_path='' as $lab$
declare normalized jsonb; field text;
begin
 execute format('select to_jsonb(x) from jsonb_populate_record(null::public.%I,$1) x',relation_name)
 into normalized using original;
 for field in select jsonb_object_keys(original) loop
  if field='updated_at' or (field='id' and relation_name in ('elite_plan_versions','elite_history')) then continue;end if;
  if normalized->field is distinct from saved->field then
   raise exception 'La fila recuperada no coincide (%: %).',relation_name,field;
  end if;
 end loop;
end
$lab$;
revoke all on function elite_private.tc_check_imported_work_row_lab(text,jsonb,jsonb) from public,anon,authenticated;

create function elite_private.tc_recover_work_transaction_lab(target_work uuid,selected jsonb,companies jsonb,calendar jsonb)
returns integer language plpgsql security invoker set search_path='' as $lab$
declare
 owner_id uuid:=auth.uid(); total integer; done integer:=0;
 ordered constant text[]:=array['elite_works','elite_work_contractors','elite_tasks','elite_work_plans',
 'elite_plan_versions','elite_plan_exceptions','elite_work_checklist_items','elite_daily_reports','elite_incidents',
 'elite_contract_plan_versions','elite_contract_plan_drafts','tc_cost_forecast_snapshots','elite_work_economic_entries','elite_history','tc_certification_checkpoints'];
 relation_name text; key_name text; cols text; pending jsonb; deferred_rows jsonb; item jsonb; save_row jsonb; saved_id text;
 records jsonb:='[]'; stamp bigint; stage_count integer; spec jsonb;
begin
 total:=elite_private.tc_check_work_restore_envelope_lab(owner_id,target_work,selected);
 if total>2000 or octet_length(selected::text)>5242880 or jsonb_typeof(companies) is distinct from 'array' or jsonb_typeof(calendar) is distinct from 'array' then
  raise exception 'El expediente o sus dependencias no son válidos.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(owner_id::text,0));
 if exists(select from public.elite_works where id=target_work) then
  raise exception 'La obra ya está en la cuenta. No se sobrescribe.';
 end if;
 -- Shared records are checked but never written. This fixture uses exact
 -- contents of an already authenticated archive, not a way to merge a catalog.
 perform 1 from public.elite_contractors c where c.user_id=owner_id
  and exists(select from jsonb_array_elements(companies) a where a->>'id'=c.id::text) for share;
 if exists(select from jsonb_array_elements(companies) a where not exists(
  select from public.elite_contractors c where c.user_id=owner_id and c.id::text=a->>'id'
   and to_jsonb(c)=(select to_jsonb(expected) from jsonb_populate_record(null::public.elite_contractors,a) expected))) then
  raise exception 'Cambió una empresa del expediente.';
 end if;
 if exists(select from jsonb_array_elements(selected->'elite_work_contractors') a where a->>'contractor_id' is not null
  and not exists(select from jsonb_array_elements(companies) c where c->>'id'=a->>'contractor_id')) then
  raise exception 'Falta una empresa del expediente.';
 end if;
 perform 1 from public.elite_holiday_calendars c where c.user_id=owner_id for share;
 if (select coalesce(jsonb_agg(to_jsonb(c)),'[]') from public.elite_holiday_calendars c where c.user_id=owner_id)
   is distinct from (select coalesce(jsonb_agg(to_jsonb(c)),'[]')
    from jsonb_populate_recordset(null::public.elite_holiday_calendars,calendar) c)
   then raise exception 'Cambió el calendario compartido.';end if;
 if exists(select from jsonb_array_elements(selected->'elite_work_plans') p
  cross join lateral jsonb_array_elements(coalesce(nullif(p->'reference_versions','null'::jsonb),'[]')) v
  where nullif(v->>'economic_id','') is not null and not exists(
   select from jsonb_array_elements(selected->'tc_cost_forecast_snapshots') f where f->>'id'=v->>'economic_id' and
   (v->>'kind'='contractual' and f->>'snapshot_type'='offer' or v->>'kind'='planned' and f->>'snapshot_type' in ('pm_initial','baseline')))) then
  raise exception 'Falta la referencia económica del Gantt.';
 end if;
 if exists(select from jsonb_array_elements(selected->'elite_plan_versions') ver where
   ver->'snapshot'->>'work_id' is distinct from target_work::text or
   ver->'snapshot'->>'user_id' is distinct from owner_id::text) then
  raise exception 'La revisión histórica no corresponde a esta obra.';
 end if;
 if exists(
  with phases as (
   select a->>'id' id from jsonb_array_elements(selected->'elite_work_plans') p
      cross join lateral jsonb_array_elements(p->'phases') a
   union
   select a->>'id' id from jsonb_array_elements(selected->'elite_plan_versions') v
      cross join lateral jsonb_array_elements(v->'snapshot'->'phases') a
  ), linked as (
   select a->>'activity_id' id from jsonb_array_elements(selected->'elite_work_contractors') a
   union
   select i->>'activity_id' id from jsonb_array_elements(selected->'elite_incidents') i
  ) select from linked l where l.id is not null and not exists(select from phases p where p.id=l.id)
 ) then raise exception 'No se encontró la actividad actual o histórica del vínculo.';end if;
 -- Only the isolated fixture can call this function. As in the existing V4
 -- restore, the private context is valid only for this account and transaction.
 stamp:=txid_current();
 insert into elite_private.tc_restore_context_v3(txid,backend_pid,user_id) values(stamp,pg_backend_pid(),owner_id);
 foreach relation_name in array ordered loop
  pending:=selected->relation_name;
  key_name:=case when relation_name in ('elite_work_plans','elite_contract_plan_drafts') then 'work_id' else 'id' end;
  while jsonb_array_length(pending)>0 loop
   stage_count:=0;deferred_rows:='[]';
   for item in select value from jsonb_array_elements(pending) loop
    if relation_name='elite_tasks' and item->>'previous_task_id' is not null then
     if not exists(select from jsonb_array_elements(selected->'elite_tasks') t where t->>'id'=item->>'previous_task_id') then
      raise exception 'Falta la tarea anterior del expediente.';
     end if;
     if not exists(select from public.elite_tasks t where t.id::text=item->>'previous_task_id'
        and t.user_id=owner_id and t.work_id=target_work) then
      deferred_rows:=deferred_rows||jsonb_build_array(item);
      continue;
     end if;
    end if;
    if exists(select from jsonb_object_keys(item) key where not exists(
      select from pg_attribute a where a.attrelid=to_regclass(format('public.%I',relation_name)) and a.attnum>0 and not a.attisdropped
      and a.attgenerated='' and a.attname=key)) then raise exception 'La copia contiene una columna no reconocida (%).',relation_name;end if;
    select string_agg(format('%I',a.attname),',' order by a.attnum) into cols from pg_attribute a
     where a.attrelid=to_regclass(format('public.%I',relation_name)) and a.attnum>0 and not a.attisdropped and a.attidentity='' and item ? a.attname;
    if cols is null then raise exception 'No se pudo identificar la fila del expediente.';end if;
    execute format('insert into public.%I as dst (%s) select %s from jsonb_populate_record(null::public.%I,$1) returning to_jsonb(dst)',
     relation_name,cols,cols,relation_name) into save_row using item;
    perform elite_private.tc_check_imported_work_row_lab(relation_name,item,save_row);
    saved_id:=save_row->>key_name;
    records:=records||jsonb_build_array(jsonb_build_object('table',relation_name,'key',key_name,'id',saved_id,'input',item));
    stage_count:=stage_count+1;done:=done+1;
   end loop;
   if stage_count=0 then raise exception 'Hay un ciclo de tareas anteriores en la copia.';end if;
   pending:=deferred_rows;
  end loop;
 end loop;
 for spec in select value from jsonb_array_elements(records) loop
  execute format('select to_jsonb(x) from public.%I x where x.%I::text=$1 and x.user_id=$2',spec->>'table',spec->>'key')
   into save_row using spec->>'id',owner_id;
  if save_row is null then raise exception 'No se pudo comprobar el expediente recuperado.';end if;
  perform elite_private.tc_check_imported_work_row_lab(spec->>'table',spec->'input',save_row);
 end loop;
 if done<>total then raise exception 'No coinciden los totales del expediente.';end if;
 delete from elite_private.tc_restore_context_v3 c where c.txid=stamp and c.backend_pid=pg_backend_pid() and c.user_id=owner_id;
 return done;
end
$lab$;
revoke all on function elite_private.tc_recover_work_transaction_lab(uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;
commit;
