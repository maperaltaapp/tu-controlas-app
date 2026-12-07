-- Unified direct-cost worksheet. Revisions share the existing immutable snapshots
-- and V4 backup table. The container's zero total is not an economic observation.
begin;
alter table public.tc_cost_forecast_snapshots add column if not exists worksheet_meta jsonb;
alter table public.tc_cost_forecast_snapshots drop constraint tc_cost_forecast_snapshots_snapshot_type_check;
alter table public.tc_cost_forecast_snapshots add constraint tc_cost_forecast_snapshots_snapshot_type_check
 check(snapshot_type in ('offer','pm_initial','baseline','forecast','k_setting','worksheet'));
do $constraint$
declare definition text;
begin
 select pg_get_constraintdef(oid) into definition from pg_constraint where conrelid='public.tc_cost_forecast_snapshots'::regclass and conname='tc_cost_forecast_kind_check';
 if definition is null or position('k_setting' in definition)=0 then raise exception 'Falta la validación económica previa.';end if;
 -- Keep every pre-existing branch verbatim, allowing the new inert container only.
 definition:=substring(definition from 8 for length(definition)-8);
 alter table public.tc_cost_forecast_snapshots drop constraint tc_cost_forecast_kind_check;
 execute 'alter table public.tc_cost_forecast_snapshots add constraint tc_cost_forecast_kind_check check (('
  ||definition||') or (snapshot_type=''worksheet'' and total_cost=0 and forecast_revenue is null and actual_cost is null and remaining_cost is null and activity_costs=''[]''::jsonb and approval_reference is null and k_indirect_pct is null and cost_includes_indirect is null))';
end $constraint$;
alter table public.tc_cost_forecast_snapshots add constraint tc_worksheet_metadata_check
 check ((snapshot_type='worksheet' and jsonb_typeof(worksheet_meta)='object' and worksheet_meta is not null)
   or (snapshot_type<>'worksheet' and worksheet_meta is null));

create function public.tc_cost_sheet_context(target_work uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w public.elite_works; p jsonb; e text; s text;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.';end if;
 select * into w from public.elite_works where id=target_work and user_id=auth.uid();
 if w.id is null then raise exception 'Obra no disponible.';end if;
 select to_jsonb(t) into p from public.elite_work_plans t where work_id=target_work and user_id=auth.uid();
 select md5(coalesce(jsonb_agg(to_jsonb(t) order by id),'[]')::text) into e from public.elite_work_economic_entries t where work_id=target_work and user_id=auth.uid();
 select md5(coalesce(jsonb_agg(to_jsonb(t) order by id),'[]')::text) into s from public.tc_cost_forecast_snapshots t where work_id=target_work and user_id=auth.uid();
 return jsonb_build_object('work',w.updated_at,'plan',md5(coalesce(p,'null')::text),'entries',e,'snapshots',s);
end $$;
revoke all on function public.tc_cost_sheet_context(uuid) from public,anon;
grant execute on function public.tc_cost_sheet_context(uuid) to authenticated;

create function elite_private.tc_check_cost_sheet() returns trigger
language plpgsql security invoker set search_path='' as $$
declare data jsonb; r jsonb; cell jsonb; cell_key text; phases jsonb; ids text[]:='{}'; activities text[]:='{}';
 totals jsonb:='{}'; cell_amount numeric; subtotal numeric; complete boolean; ac numeric; sale numeric; meta jsonb;
 restoring boolean:=current_user in ('postgres','service_role','supabase_admin');
begin
 if new.snapshot_type<>'worksheet' then return new;end if;
 data:=new.worksheet_meta->'input';
 if jsonb_typeof(data) is distinct from 'object' or not(data ?& array['rows','actual_mode','manual_actual','includes_indirect'])
  or exists(select 1 from jsonb_object_keys(data) k where k not in ('rows','actual_mode','manual_actual','includes_indirect'))
  or jsonb_typeof(data->'rows') is distinct from 'array' or jsonb_array_length(data->'rows') not between 1 and 200
  or octet_length(new.worksheet_meta::text)>250000
  or data->>'actual_mode' not in ('manual','records') or data->>'actual_mode' is null
  or jsonb_typeof(data->'includes_indirect') is distinct from 'object'
  or not(data->'includes_indirect' ?& array['offer','initial','updated'])
  or exists(select 1 from jsonb_object_keys(data->'includes_indirect') k where k not in ('offer','initial','updated'))
  then raise exception 'Planilla de costes no válida.';end if;
 for cell_key in select unnest(array['offer','initial','updated']) loop
  if jsonb_typeof(data->'includes_indirect'->cell_key) not in ('boolean','null') then raise exception 'Revisa el origen de los indirectos.';end if;
 end loop;
 for r in select value from jsonb_array_elements(data->'rows') loop
  if jsonb_typeof(r) is distinct from 'object' or not(r ?& array['id','activity_id','name','offer','initial','updated'])
   or exists(select 1 from jsonb_object_keys(r) k where k not in ('id','activity_id','name','offer','initial','updated'))
   or jsonb_typeof(r->'id') is distinct from 'string' or length(r->>'id') not between 1 and 100
   or jsonb_typeof(r->'name') is distinct from 'string' or length(btrim(r->>'name')) not between 1 and 500
   or jsonb_typeof(r->'activity_id') not in ('string','null')
   then raise exception 'Partida de costes no válida.';end if;
  if r->>'id'=any(ids) then raise exception 'Hay partidas duplicadas.';end if;ids:=array_append(ids,r->>'id');
  if r->>'activity_id' is not null then
   if length(r->>'activity_id') not between 1 and 80 or r->>'activity_id'=any(activities) then raise exception 'Actividad duplicada o no válida.';end if;
   activities:=array_append(activities,r->>'activity_id');
  end if;
  for cell_key in select unnest(array['offer','initial','updated']) loop
   cell:=r->cell_key;
   if jsonb_typeof(cell) not in ('number','null') then raise exception 'Importe de partida no válido.';end if;
   if cell<>'null'::jsonb then
    cell_amount:=(r->>cell_key)::numeric;
    if cell_amount<0 or cell_amount>10000000000 or cell_amount<>round(cell_amount,2) then raise exception 'Revisa los importes y sus decimales.';end if;
   end if;
  end loop;
 end loop;
 for cell_key in select unnest(array['offer','initial','updated']) loop
  select sum((value->>cell_key)::numeric),bool_and(value->cell_key<>'null'::jsonb) into subtotal,complete from jsonb_array_elements(data->'rows');
  if subtotal>10000000000 then raise exception 'El total supera el límite permitido.';end if;
  totals:=totals||jsonb_build_object(cell_key,case when complete then subtotal else null end);
 end loop;
 if jsonb_typeof(data->'manual_actual') not in ('number','null')
  or data->>'actual_mode'='records' and data->'manual_actual'<>'null'::jsonb then raise exception 'Coste acumulado no válido.';end if;
 if data->>'manual_actual' is not null then
  cell_amount:=(data->>'manual_actual')::numeric;
  if cell_amount<0 or cell_amount>10000000000 or cell_amount<>round(cell_amount,2) then raise exception 'Revisa el coste acumulado.';end if;
 end if;
 if restoring then
  -- Exact archived metadata survives changes to the current plan and ledger.
  -- Derived totals must still agree with its own immutable input.
  meta:=new.worksheet_meta;
  if meta->'totals' is distinct from totals then raise exception 'Los totales de la copia no coinciden con la planilla.';end if;
  ac:=(meta->>'actual_cost')::numeric;
 else
  if new.user_id is distinct from auth.uid() then raise exception 'La planilla no pertenece a tu cuenta.';end if;
  perform 1 from public.elite_works where id=new.work_id and user_id=auth.uid() and archived_at is null for update;
  if not found then raise exception 'La obra está archivada o no está disponible.';end if;
  perform 1 from public.elite_work_plans where work_id=new.work_id and user_id=auth.uid() for update;
  if new.worksheet_meta->'expected_context' is distinct from public.tc_cost_sheet_context(new.work_id)
   then raise exception 'Los datos de la obra cambiaron. Vuelve a cargar antes de guardar.';end if;
  if new.as_of<'1900-01-01'::date or new.as_of>(now() at time zone 'Europe/Madrid')::date then raise exception 'Fecha de corte no válida.';end if;
  select p.phases into phases from public.elite_work_plans p where p.work_id=new.work_id and p.user_id=auth.uid();
  if exists(select 1 from jsonb_array_elements(coalesce(phases,'[]')) p where not coalesce((p->>'is_group')::boolean,false) and not coalesce((p->>'milestone')::boolean,false)
    and not exists(select 1 from jsonb_array_elements(phases) c where c->>'parent_id'=p->>'id') and not(p->>'id'=any(activities)))
   or exists(select 1 from unnest(activities) a where not exists(select 1 from jsonb_array_elements(coalesce(phases,'[]')) p where p->>'id'=a and not coalesce((p->>'is_group')::boolean,false) and not coalesce((p->>'milestone')::boolean,false) and not exists(select 1 from jsonb_array_elements(phases) c where c->>'parent_id'=p->>'id')))
   then raise exception 'Las partidas deben corresponder al Gantt actual. Revisa las actividades retiradas.';end if;
  if data->>'actual_mode'='manual' then ac:=(data->>'manual_actual')::numeric;
  else
   -- Resolve revision chains AFTER the economic cut. Covered accruals are
   -- represented by the original expense, never added a second time.
   with past as(select * from public.elite_work_economic_entries where work_id=new.work_id and user_id=auth.uid() and entry_date<=new.as_of),
   costs as(select amount from past where kind='actual' union all
    select p.amount from past p where p.kind='accrual'
     and p.valuation->'input'->>'void'='false' and p.valuation->'input'->>'covered'='false'
     and not exists(select 1 from past child where child.kind='accrual' and child.valuation->'input'->>'previous_id'=p.id::text))
   select sum(amount) into ac from costs;
  end if;
  select sum(amount) into sale from public.elite_work_economic_entries where work_id=new.work_id and user_id=auth.uid() and kind='contract' and entry_date<=new.as_of;
  select jsonb_build_object('reference_version',to_jsonb(p)->'reference_version','reference_scope',to_jsonb(p)->'reference_scope','reference_economic_id',to_jsonb(p)->'reference_economic_id') into meta from public.elite_work_plans p where work_id=new.work_id and user_id=auth.uid();
  new.worksheet_meta:=jsonb_build_object('input',data,'totals',totals,'actual_cost',ac,'remaining_cost',case when ac is not null then (totals->>'updated')::numeric-ac else null end,
   'sale_total',sale,'planning',meta,'context',new.worksheet_meta->'expected_context');
 end if;
 meta:=new.worksheet_meta;
 if not(meta ?& array['input','totals','actual_cost','remaining_cost','sale_total','planning','context'])
  or exists(select 1 from jsonb_object_keys(meta) field where field not in ('input','totals','actual_cost','remaining_cost','sale_total','planning','context'))
  or jsonb_typeof(meta->'actual_cost') not in ('number','null') or jsonb_typeof(meta->'remaining_cost') not in ('number','null')
  or jsonb_typeof(meta->'sale_total') not in ('number','null') or jsonb_typeof(meta->'planning') not in ('object','null') or jsonb_typeof(meta->'context') is distinct from 'object'
  then raise exception 'Metadatos de planilla incompletos.';end if;
 sale:=(meta->>'sale_total')::numeric;
 if sale is not null and (sale<0 or sale>10000000000 or sale<>round(sale,2)) then raise exception 'Precio histórico no válido.';end if;
 if ac is not null and (ac<0 or ac>10000000000 or ac<>round(ac,2)) then raise exception 'Coste acumulado fuera del límite permitido.';end if;
 if data->>'actual_mode'='manual' and ac is distinct from (data->>'manual_actual')::numeric then raise exception 'Coste manual incoherente.';end if;
 if (totals->>'updated')::numeric<ac then raise exception 'El plan actualizado no puede ser menor que el coste real acumulado.';end if;
 if new.worksheet_meta->'remaining_cost' is distinct from to_jsonb((totals->>'updated')::numeric-ac)
  and not(new.worksheet_meta->'remaining_cost'='null'::jsonb and ((totals->>'updated') is null or ac is null))
  then raise exception 'El coste pendiente no coincide con actualizado menos acumulado.';end if;
 return new;
end $$;
revoke all on function elite_private.tc_check_cost_sheet() from public,anon,authenticated;
create trigger tc_cost_sheet_guard before insert on public.tc_cost_forecast_snapshots for each row execute function elite_private.tc_check_cost_sheet();

create function public.tc_save_cost_sheet(operation_id uuid,target_work uuid,cutoff date,expected_context jsonb,sheet_input jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare prior public.tc_cost_forecast_snapshots; saved public.tc_cost_forecast_snapshots;
begin
 if auth.uid() is null or operation_id is null or target_work is null then raise exception 'Inicia sesión y vuelve a abrir la obra.';end if;
 perform 1 from public.elite_works where id=target_work and user_id=auth.uid() and archived_at is null for update;
 if not found then raise exception 'Obra no disponible.';end if;
 select * into prior from public.tc_cost_forecast_snapshots where id=operation_id and user_id=auth.uid();
 if prior.id is not null then
  if prior.work_id<>target_work or prior.snapshot_type<>'worksheet' or prior.as_of is distinct from cutoff or prior.worksheet_meta->'input' is distinct from sheet_input
   then raise exception 'Este guardado ya se utilizó para otros datos.';end if;
  return to_jsonb(prior);
 end if;
 insert into public.tc_cost_forecast_snapshots(id,work_id,snapshot_type,as_of,total_cost,worksheet_meta)
 values(operation_id,target_work,'worksheet',cutoff,0,jsonb_build_object('input',sheet_input,'expected_context',expected_context)) returning * into saved;
 return to_jsonb(saved);
end $$;
revoke all on function public.tc_save_cost_sheet(uuid,uuid,date,jsonb,jsonb) from public,anon;
grant execute on function public.tc_save_cost_sheet(uuid,uuid,date,jsonb,jsonb) to authenticated;
comment on column public.tc_cost_forecast_snapshots.worksheet_meta is 'Immutable unified cost worksheet input, nullable totals, cumulative actual checkpoint, canonical sale snapshot and planning provenance. Never an actual expense entry.';
notify pgrst,'reload schema';
-- Extend only the existing exact V4 comparison to normalize the newly nullable
-- worksheet column in old backups. Keep all other recovery code and ACLs intact.
do $compat$
declare source text; original text; needle text:=quote_literal('cost_includes_indirect')||',value->'||quote_literal('cost_includes_indirect');
begin
 select prosrc into original from pg_proc where oid='public.tc_restore_empty_owner_v4(jsonb)'::regprocedure;
 if md5(original)<>'16b97b6ecbe46fc47fd0e5c046bacbef' then raise exception 'La recuperación V4 cambió. Revisar antes de migrar.';end if;
 source:=pg_get_functiondef('public.tc_restore_empty_owner_v4(jsonb)'::regprocedure);
 if (length(source)-length(replace(source,needle,'')))/length(needle)<>2 then raise exception 'Comparación V4 no reconocida.';end if;
 source:=replace(source,needle,needle||','||quote_literal('worksheet_meta')||',value->'||quote_literal('worksheet_meta'));
 execute source;
end $compat$;
commit;
