-- One owner-scoped transaction for compact work details and the canonical sale ledger.
begin;
do $check$
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_set_manual_cost(uuid,text,text,jsonb,numeric)'))
  is distinct from '6bd3a3fbb52dd4a8730457c7d2f3f3e6' then raise exception 'La edición de costes cambió. Revisar antes de migrar.';end if;
end $check$;
alter table public.elite_works add column if not exists work_number text;
create function public.tc_save_work_editor(target_work uuid,expected_work timestamptz,
 work_fields jsonb,expected_sale_rows jsonb,sale_total numeric) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); w public.elite_works; saved public.elite_works;
 current_rows jsonb; details jsonb; layout jsonb; active_total numeric; active_count integer;
 cut date:=(now() at time zone 'Europe/Madrid')::date; future_sale boolean;
 start_day date; end_day date; creating boolean:=expected_work is null;
begin
 if uid is null then raise exception 'Inicia sesión.';end if;
 if target_work is null or jsonb_typeof(work_fields) is distinct from 'object'
  or not(work_fields ?& array['name','number','state','location','start_date','end_date'])
  or exists(select 1 from jsonb_object_keys(work_fields) k where k not in ('name','number','state','location','start_date','end_date'))
  then raise exception 'Datos de obra no válidos.';end if;
 if jsonb_typeof(work_fields->'name') is distinct from 'string' or length(btrim(work_fields->>'name')) not between 1 and 160
  or jsonb_typeof(work_fields->'number') is distinct from 'string' or length(work_fields->>'number')>40
  or jsonb_typeof(work_fields->'location') is distinct from 'string' or length(work_fields->>'location')>160
  or coalesce(work_fields->>'state','') not in ('execution','planning','closing','studies')
  then raise exception 'Revisa nombre, número, ubicación o estado.';end if;
 if jsonb_typeof(work_fields->'start_date') not in ('null','string')
  or jsonb_typeof(work_fields->'end_date') not in ('null','string')
  or coalesce(work_fields->>'start_date','')<>'' and (work_fields->>'start_date') !~ '^\d{4}-\d{2}-\d{2}$'
  or coalesce(work_fields->>'end_date','')<>'' and (work_fields->>'end_date') !~ '^\d{4}-\d{2}-\d{2}$'
  then raise exception 'Fechas de obra no válidas.';end if;
 start_day:=nullif(work_fields->>'start_date','')::date;
 end_day:=nullif(work_fields->>'end_date','')::date;
 if start_day is not null and end_day<start_day then raise exception 'El fin debe ser posterior al inicio.';end if;
 if jsonb_typeof(expected_sale_rows) is distinct from 'array' or octet_length(expected_sale_rows::text)>1000000
  then raise exception 'Vuelve a cargar el precio de venta.';end if;
 if sale_total is not null and (sale_total<0 or sale_total>10000000000 or sale_total<>round(sale_total,2))
  then raise exception 'Precio de venta no válido.';end if;
 select * into w from public.elite_works where id=target_work and user_id=uid for update;
 if creating then
  if w.id is not null then raise exception 'La obra ya existe. Vuelve a abrirla.';end if;
  if expected_sale_rows<>'[]'::jsonb then raise exception 'Una obra nueva no tiene importes anteriores.';end if;
 else
  if w.id is null then raise exception 'Obra no disponible.';end if;
  if w.updated_at is distinct from expected_work then raise exception 'La obra cambió. Vuelve a abrirla antes de guardar.';end if;
 end if;
 layout:=coalesce(w.workspace_layout,'{}'::jsonb);
 details:=case when jsonb_typeof(layout->'work_details')='object' then layout->'work_details' else '{}'::jsonb end;
 layout:=layout||jsonb_build_object('work_details',details||jsonb_build_object('number',btrim(work_fields->>'number'),'location',btrim(work_fields->>'location')));
 if creating then
  insert into public.elite_works(id,name,execution_state,start_date,end_date,work_number,workspace_layout,stages)
   values(target_work,btrim(work_fields->>'name'),work_fields->>'state',start_day,end_day,nullif(btrim(work_fields->>'number'),''),layout,'["Preparación","Ejecución","Finalización"]'::jsonb)
   returning * into w;
 end if;
 perform 1 from public.elite_work_economic_entries where work_id=target_work and user_id=uid and kind='contract' for update;
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'amount',amount,'source_name',source_name) order by id),'[]'::jsonb),
  sum(amount) filter(where entry_date<=cut),count(*) filter(where entry_date<=cut),coalesce(bool_or(entry_date>cut),false)
  into current_rows,active_total,active_count,future_sale
 from public.elite_work_economic_entries where work_id=target_work and user_id=uid and kind='contract';
 if current_rows is distinct from expected_sale_rows then raise exception 'El precio de venta cambió. Vuelve a abrir la obra.';end if;
 -- NULL means preserve the current price; it never deletes or invents an amount.
 if sale_total is not null and (active_count=0 or sale_total is distinct from active_total) then
  if future_sale then raise exception 'Hay importes de venta posteriores al corte. Revisa su origen antes de cambiar el precio.';end if;
  if exists(select 1 from public.elite_work_economic_entries where work_id=target_work and user_id=uid and kind='contract' and activity_id is not null)
   then raise exception 'Revisa el origen del precio antes de cambiarlo.';end if;
  perform public.tc_set_manual_cost(target_work,null,'contract',current_rows,sale_total);
 end if;
 if not creating then
  update public.elite_works set name=btrim(work_fields->>'name'),execution_state=work_fields->>'state',
   start_date=start_day,end_date=end_day,work_number=nullif(btrim(work_fields->>'number'),''),workspace_layout=layout
   where id=target_work and user_id=uid returning * into saved;
 else saved:=w;end if;
 select sum(amount) filter(where entry_date<=cut) into active_total
  from public.elite_work_economic_entries where work_id=target_work and user_id=uid and kind='contract';
 return jsonb_build_object('work',to_jsonb(saved),'sale_total',active_total);
end $$;
revoke all on function public.tc_save_work_editor(uuid,timestamptz,jsonb,jsonb,numeric) from public,anon;
grant execute on function public.tc_save_work_editor(uuid,timestamptz,jsonb,jsonb,numeric) to authenticated;

-- Preserve before/after totals in the existing owner-only history. One event per work
-- and statement, including updates from the existing economic editor. No new table.
create function elite_private.tc_sale_price_history() returns trigger
language plpgsql security definer set search_path='' as $$
declare movement jsonb:='[]'; changes jsonb:='[]'; c record; title text; total numeric;
 n integer; previous_total numeric; previous_count integer;
begin
 if pg_catalog.to_regclass('elite_private.tc_restore_context_v3') is not null then
  if exists(select 1 from elite_private.tc_restore_context_v3 r where r.user_id=auth.uid()
   and r.txid=pg_catalog.txid_current() and r.backend_pid=pg_catalog.pg_backend_pid()) then return null;end if;
 end if;
 if tg_op in ('INSERT','UPDATE') then
  select coalesce(jsonb_agg(jsonb_build_object('work',work_id,'owner',user_id,'amount',amount,'old',false)),'[]') into movement
   from new_prices where kind='contract';
 end if;
 if tg_op in ('UPDATE','DELETE') then
  select coalesce(jsonb_agg(jsonb_build_object('work',work_id,'owner',user_id,'amount',amount,'old',true)),'[]') into changes
   from old_prices where kind='contract';
 end if;
 for c in select (value->>'work')::uuid as work_id,(value->>'owner')::uuid as user_id,
  coalesce(sum((value->>'amount')::numeric) filter(where (value->>'old')::boolean),0) as old_sum,
  coalesce(sum((value->>'amount')::numeric) filter(where not (value->>'old')::boolean),0) as new_sum,
  count(*) filter(where (value->>'old')::boolean) as old_count,count(*) filter(where not (value->>'old')::boolean) as new_count
  from jsonb_array_elements(movement||changes) group by 1,2
 loop
  select name into title from public.elite_works where id=c.work_id and user_id=c.user_id;
  if not found then continue;end if;
  select coalesce(sum(amount),0),count(*) into total,n from public.elite_work_economic_entries
   where work_id=c.work_id and user_id=c.user_id and kind='contract';
  previous_total:=total-c.new_sum+c.old_sum;previous_count:=n-c.new_count+c.old_count;
  if total=previous_total and (n>0)=(previous_count>0) then continue;end if;
  insert into public.elite_history(user_id,entity_id,entity_type,action,title,fields)
   values(c.user_id,c.work_id,'elite_works','Venta registrada',title,jsonb_build_array(
    'Precio de venta: '||case when previous_count=0 then 'Sin datos' else previous_total::text||' €' end||
    ' → '||case when n=0 then 'Sin datos' else total::text||' €' end));
 end loop;
 return null;
end $$;
revoke all on function elite_private.tc_sale_price_history() from public,anon,authenticated,service_role;
create trigger tc_sale_history_insert after insert on public.elite_work_economic_entries
 referencing new table as new_prices for each statement execute function elite_private.tc_sale_price_history();
create trigger tc_sale_history_update after update on public.elite_work_economic_entries
 referencing old table as old_prices new table as new_prices for each statement execute function elite_private.tc_sale_price_history();
create trigger tc_sale_history_delete after delete on public.elite_work_economic_entries
 referencing old table as old_prices for each statement execute function elite_private.tc_sale_price_history();
notify pgrst,'reload schema';
commit;
