-- Revert only a server-held owner snapshot; never accept arbitrary task resurrection.
begin;
do $patch$
declare definition text;needle text:=' perform set_config(''elite.gantt_sync'',coalesce(previous_flag,''''),true);';
begin
 select pg_get_functiondef('public.elite_remove_gantt_activity(uuid,jsonb,integer,uuid,boolean,boolean,text)'::regprocedure) into definition;
 if position('retired_task_states' in definition)=0 then
  if position(needle in definition)=0 then raise exception 'La función de eliminación no coincide con la versión esperada';end if;
  execute replace(definition,needle,$proof$
 update public.elite_plan_versions set snapshot=snapshot||jsonb_build_object('retired_task_states',(select coalesce(jsonb_agg(to_jsonb(retired)),'[]') from public.elite_tasks retired where retired.user_id=uid and retired.work_id=target_work and retired.deleted_at is not null and retired.id::text in(select old->>'task_id' from jsonb_array_elements(old_plan.phases) old where old->>'id'=remove_activity::text))) where work_id=target_work and user_id=uid and revision=old_plan.revision;
$proof$||needle);
 end if;
end $patch$;
create or replace function public.tc_restore_gantt_revision(target_work uuid,expected_revision integer,source_revision integer)
returns public.elite_work_plans language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();plan public.elite_work_plans;result public.elite_work_plans;snapshot jsonb;rows jsonb:='[]';p jsonb;live_row jsonb;t public.elite_tasks;removed uuid[];old_flag text:=current_setting('elite.gantt_sync',true);
begin
 if uid is null then raise exception 'Inicia sesión';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if not exists(select 1 from public.elite_works where id=target_work and user_id=uid and archived_at is null) then raise exception 'Obra no encontrada';end if;
 select * into plan from public.elite_work_plans where work_id=target_work and user_id=uid for update;
 if not found or expected_revision is distinct from plan.revision then raise exception 'El Gantt cambió. No se puede revertir sobre cambios ajenos.';end if;
 select v.snapshot into snapshot from public.elite_plan_versions v where v.work_id=target_work and v.user_id=uid and v.revision=source_revision;
 if snapshot is null and source_revision=0 and plan.revision=1 and jsonb_array_length(plan.phases)=1 then snapshot:=to_jsonb(plan)||jsonb_build_object('phases','[]'::jsonb);end if;
 if snapshot is null then raise exception 'Revisión de recuperación no disponible';end if;
 -- A reference or calendar approval is not undone by an operational edit.
 if snapshot ? 'reference_fingerprint' then
  if snapshot->>'reference_fingerprint' is distinct from encode(sha256(convert_to(coalesce(plan.reference_versions,'[]'::jsonb)::text,'UTF8')),'hex') then raise exception 'La referencia cambió; revisa el historial antes de revertir.';end if;
 elsif coalesce(nullif(snapshot->'reference_versions','null'::jsonb),'[]') is distinct from coalesce(plan.reference_versions,'[]') then raise exception 'La referencia cambió; revisa el historial antes de revertir.';end if;
 if snapshot->'working_calendar' is distinct from to_jsonb(plan)->'working_calendar' then
  if not coalesce(((coalesce(snapshot->'working_calendar','null')='null' and plan.working_calendar->'weekdays'='[0,1,2,3,4,5,6]'::jsonb and plan.working_calendar->'local_exceptions'='[]'::jsonb and plan.working_calendar->>'inherit_holidays'='true') or (plan.working_calendar is null and snapshot->'working_calendar'->'weekdays'='[0,1,2,3,4,5,6]'::jsonb and snapshot->'working_calendar'->'local_exceptions'='[]'::jsonb and snapshot->'working_calendar'->>'inherit_holidays'='true')),false) then raise exception 'El calendario cambió; revisa el historial antes de revertir.';end if;
  insert into public.elite_plan_versions(work_id,user_id,revision,snapshot) values(target_work,uid,plan.revision,to_jsonb(plan)||jsonb_build_object('linked_tasks',(select coalesce(jsonb_agg(to_jsonb(task_backup)),'[]') from public.elite_tasks task_backup where task_backup.user_id=uid and task_backup.work_id=target_work and task_backup.deleted_at is null))) on conflict do nothing;
  update public.elite_work_plans set working_calendar=nullif(snapshot->'working_calendar','null'::jsonb) where work_id=target_work and user_id=uid;
 end if;
 perform set_config('elite.gantt_sync','on',true);
 for p in select value from jsonb_array_elements(snapshot->'phases') loop
  if nullif(p->>'task_id','') is not null then
   select * into t from public.elite_tasks where id=(p->>'task_id')::uuid and user_id=uid and work_id=target_work for update;
   if not found then raise exception 'Una tarea vinculada cambió. No se puede revertir.';end if;
   select value into live_row from jsonb_array_elements(plan.phases) where value->>'task_id'=t.id::text;
   if t.deleted_at is null and (live_row is null or (live_row->>'task_updated_at')::timestamptz is distinct from t.updated_at) then raise exception 'Una tarea vinculada cambió. No se puede revertir.';end if;
   if t.deleted_at is not null then
    if not exists(select 1 from jsonb_array_elements(coalesce(snapshot->'retired_task_states','[]')) retired where retired->>'id'=t.id::text and (retired->>'updated_at')::timestamptz=t.updated_at) then raise exception 'La tarea retirada cambió. No se puede restaurar automáticamente.';end if;
    if not exists(select 1 from jsonb_array_elements(coalesce(snapshot->'linked_tasks','[]')) backup where backup->>'id'=t.id::text and backup->>'user_id'=uid::text and backup->>'work_id'=target_work::text) then raise exception 'No hay evidencia de la tarea retirada';end if;
    update public.elite_tasks set deleted_at=null where id=t.id returning * into t;
   end if;
   p:=p||jsonb_build_object('task_updated_at',t.updated_at);
  end if;
  rows:=rows||jsonb_build_array(p);
 end loop;
 select array_agg((value->>'id')::uuid) into removed from jsonb_array_elements(plan.phases) old where not exists(select 1 from jsonb_array_elements(rows) candidate where candidate->>'id'=old->>'id');
 if coalesce(cardinality(removed),0)>1 then raise exception 'Esta operación compuesta requiere recuperación de historial';end if;
 if cardinality(removed)=1 then
  result:=public.elite_remove_gantt_activity(target_work,rows,expected_revision,removed[1],false,plan.confirmed_at is not null,'');
 else
  result:=public.elite_save_gantt(target_work,rows,expected_revision,false,plan.confirmed_at is not null,'');
 end if;
 perform set_config('elite.gantt_sync',coalesce(old_flag,''),true);
 return result;
end $$;
revoke all on function public.tc_restore_gantt_revision(uuid,integer,integer) from public,anon;
grant execute on function public.tc_restore_gantt_revision(uuid,integer,integer) to authenticated;
commit;
