-- Additive reference versions on the owner-isolated plan. No operational rows are rewritten.
begin;
alter table public.elite_work_plans add column if not exists reference_versions jsonb default '[]'::jsonb;
alter table public.elite_work_plans add constraint tc_gantt_reference_array check(reference_versions is null or (jsonb_typeof(reference_versions)='array' and octet_length(reference_versions::text)<=5000000));
create or replace function elite_private.tc_save_gantt_reference(target_work uuid,expected_revision integer,reference_kind text,reference_id uuid,new_phases jsonb,reference_meta jsonb,approve boolean)
returns public.elite_work_plans language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid();plan public.elite_work_plans;result public.elite_work_plans;versions jsonb;prior jsonb;item jsonb;parent jsonb;normalized jsonb:='[]';entry jsonb;next_id uuid;version_no integer;weight numeric;cost_id uuid;cost_kind text;approved_on date;
begin
 if uid is null then raise exception 'Inicia sesión';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if not exists(select 1 from public.elite_works where id=target_work and user_id=uid and archived_at is null) then raise exception 'Obra no encontrada';end if;
 select * into plan from public.elite_work_plans where work_id=target_work and user_id=uid for update;
 if not found or expected_revision is distinct from plan.revision then raise exception 'La planificación cambió. Vuelve a abrir la versión.';end if;
 if reference_kind is null or reference_kind not in ('contractual','planned') then raise exception 'Planificación de referencia no válida';end if;
 versions:=coalesce(plan.reference_versions,'[]');
 select value into prior from jsonb_array_elements(versions) where value->>'id'=reference_id::text and value->>'kind'=reference_kind;
 if reference_id is not null and prior is null then raise exception 'Versión no encontrada';end if;
 if prior->>'status'='approved' then raise exception 'Versión protegida. Crea una nueva revisión.';end if;
 if jsonb_typeof(new_phases) is distinct from 'array' or jsonb_array_length(new_phases) not between 1 and 100 or octet_length(new_phases::text)>250000 then raise exception 'Planificación no válida';end if;
 perform elite_private.gantt_links_validate(new_phases);
 for item in select value from jsonb_array_elements(new_phases) loop
  perform (item->>'id')::uuid;
  if nullif(item->>'id','') is null or length(btrim(coalesce(item->>'name',''))) not between 1 and 160 or item->>'start' is null or item->>'end' is null or item->>'start' !~ '^\d{4}-\d{2}-\d{2}$' or item->>'end' !~ '^\d{4}-\d{2}-\d{2}$' or (item->>'end')::date<(item->>'start')::date or (item->>'end')::date-(item->>'start')::date>3660 or coalesce((item->>'level')::integer,1) not between 1 and 3 then raise exception 'Actividad no válida';end if;
  if nullif(item->>'parent_id','') is not null then
   select value into parent from jsonb_array_elements(new_phases) where value->>'id'=item->>'parent_id';
   if parent is null or coalesce((parent->>'level')::integer,1)+1<>coalesce((item->>'level')::integer,1) then raise exception 'Jerarquía no válida';end if;
  end if;
  if jsonb_typeof(item->'weight') is distinct from 'number' or (item->>'weight')::numeric not between 0 and 100 then raise exception 'Peso no válido';end if;
  normalized:=normalized||jsonb_build_array(jsonb_build_object('id',item->>'id','name',btrim(item->>'name'),'start',item->>'start','end',item->>'end','level',coalesce((item->>'level')::integer,1),'parent_id',item->'parent_id','is_group',coalesce((item->>'is_group')::boolean,false),'milestone',coalesce((item->>'milestone')::boolean,false),'weight',item->'weight','weight_source',case when item->>'weight_source' in ('manual','duration','cost') then item->>'weight_source' else null end,'depends_on',coalesce(item->'depends_on','[]'),'lag_days',coalesce(item->'lag_days','0'),'duration_days',item->'duration_days','calendar_anchor',coalesce(item->'calendar_anchor','false'))||case when item ? 'dependency_links' then jsonb_build_object('dependency_links',item->'dependency_links') else '{}'::jsonb end);
 end loop;
 for item in select value from jsonb_array_elements(normalized) loop
  if exists(select 1 from jsonb_array_elements(normalized) child where child->>'parent_id'=item->>'id') then
   if not coalesce((item->>'is_group')::boolean,false) or (item->>'weight')::numeric<>0 or coalesce((item->>'milestone')::boolean,false) or jsonb_array_length(item->'depends_on')<>0 or item->>'start' is distinct from (select min(child->>'start') from jsonb_array_elements(normalized) child where child->>'parent_id'=item->>'id') or item->>'end' is distinct from (select max(child->>'end') from jsonb_array_elements(normalized) child where child->>'parent_id'=item->>'id') then raise exception 'Fechas o peso de la fase contenedora no válidos';end if;
  elsif coalesce((item->>'is_group')::boolean,false) then raise exception 'El contenedor debe tener actividades';end if;
  if coalesce((item->>'milestone')::boolean,false) and (item->>'start'<>item->>'end' or (item->>'weight')::numeric<>0) then raise exception 'Un hito tiene una fecha y peso cero';end if;
 end loop;
 select sum((leaf.value->>'weight')::numeric) into weight from jsonb_array_elements(normalized) leaf where not exists(select 1 from jsonb_array_elements(normalized) child where child->>'parent_id'=leaf.value->>'id');
 if abs(coalesce(weight,0)-100)>0.01 then raise exception 'Los pesos deben sumar 100';end if;
 if jsonb_typeof(reference_meta) is distinct from 'object' or length(btrim(coalesce(reference_meta->>'title',''))) not between 1 and 160 or length(coalesce(reference_meta->>'scope',''))>160 or length(coalesce(reference_meta->>'reason',''))>2000 or length(coalesce(reference_meta->>'time_impact',''))>1000 or length(coalesce(reference_meta->>'cost_impact',''))>1000 then raise exception 'Completa el título y revisa el alcance';end if;
 cost_id:=nullif(reference_meta->>'economic_id','')::uuid;
 if cost_id is not null then
  select snapshot_type into cost_kind from public.tc_cost_forecast_snapshots where id=cost_id and work_id=target_work and user_id=uid;
  if not found or (reference_kind='contractual' and cost_kind<>'offer') or (reference_kind='planned' and cost_kind not in ('pm_initial','baseline')) then raise exception 'Referencia económica incompatible';end if;
 end if;
 if approve then
  approved_on:=(reference_meta->>'approved_date')::date;
  if approved_on is null or approved_on>(now() at time zone 'Europe/Madrid')::date or length(btrim(coalesce(reference_meta->>'reason','')))=0 or length(btrim(coalesce(reference_meta->>'scope','')))=0 or length(btrim(coalesce(reference_meta->>'time_impact','')))=0 or length(btrim(coalesce(reference_meta->>'cost_impact','')))=0 then raise exception 'Indica fecha, motivo, alcance e impacto de aprobación';end if;
 end if;
 next_id:=coalesce(reference_id,gen_random_uuid());
 select coalesce(max((value->>'version')::integer),-1)+1 into version_no from jsonb_array_elements(versions) where value->>'kind'=reference_kind;
 if reference_kind='planned' and plan.baseline_at is not null then version_no:=greatest(version_no,1);end if;
 if reference_kind='contractual' then select greatest(version_no,coalesce(max(revision),0)) into version_no from public.elite_contract_plan_versions where work_id=target_work and user_id=uid;end if;
 if prior is not null then version_no:=(prior->>'version')::integer;end if;
 entry:=jsonb_build_object('id',next_id,'kind',reference_kind,'version',version_no,'status',case when approve then 'approved' else 'draft' end,'phases',normalized,'title',btrim(reference_meta->>'title'),'scope',btrim(coalesce(reference_meta->>'scope','')),'reason',btrim(coalesce(reference_meta->>'reason','')),'economic_id',cost_id,'time_impact',reference_meta->>'time_impact','cost_impact',reference_meta->>'cost_impact','calendar',plan.working_calendar,'approved_date',approved_on,'created_at',coalesce(prior->>'created_at',now()::text),'updated_at',now());
 select coalesce(jsonb_agg(value),'[]') into versions from jsonb_array_elements(versions) where value->>'id'<>next_id::text;
 update public.elite_work_plans set reference_versions=versions||jsonb_build_array(entry),revision=revision+1,updated_at=now() where work_id=target_work and user_id=uid returning * into result;
 insert into public.elite_history(user_id,entity_id,entity_type,action,title,fields) values(uid,target_work,'elite_work_plans',case when approve then 'Planificación de referencia aprobada' else 'Borrador de planificación guardado' end,entry->>'title',jsonb_build_array(reference_kind,next_id,version_no));
 return result;
end $$;
revoke all on function elite_private.tc_save_gantt_reference(uuid,integer,text,uuid,jsonb,jsonb,boolean) from public,anon;
revoke all on function elite_private.tc_save_gantt_reference(uuid,integer,text,uuid,jsonb,jsonb,boolean) from authenticated;
create or replace function public.tc_save_gantt_reference(target_work uuid,expected_revision integer,reference_kind text,reference_id uuid,new_phases jsonb,reference_meta jsonb,approve boolean default false)
returns public.elite_work_plans language sql security definer set search_path='' as $$select elite_private.tc_save_gantt_reference(target_work,expected_revision,reference_kind,reference_id,new_phases,reference_meta,approve)$$;
revoke all on function public.tc_save_gantt_reference(uuid,integer,text,uuid,jsonb,jsonb,boolean) from public,anon;
grant execute on function public.tc_save_gantt_reference(uuid,integer,text,uuid,jsonb,jsonb,boolean) to authenticated;
commit;
