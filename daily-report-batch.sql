begin;
alter table public.elite_daily_reports add column if not exists batch_id uuid check(batch_id is null or format_version=2);
create index if not exists elite_daily_reports_owner_batch on public.elite_daily_reports(user_id,batch_id) where batch_id is not null;

create or replace function public.tc_create_daily_report_batch(target_work uuid,target_batch uuid,days jsonb,expected_plan_revision integer)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); item jsonb; result jsonb; saved public.elite_daily_reports;
 report_date_value date; report_id_value uuid; rev integer:=expected_plan_revision;
 reports jsonb:='[]'; flag text:=current_setting('elite.daily_report_sync',true);
begin
 if uid is null then raise exception 'Inicia sesión.';end if;
 if target_batch is null or jsonb_typeof(days) is distinct from 'array' then raise exception 'El lote no es válido.';end if;
 if jsonb_array_length(days) not between 2 and 7 or octet_length(days::text)>1000000 then
  raise exception 'Selecciona entre dos y siete jornadas.';
 end if;
 if exists(select 1 from jsonb_array_elements(days) d where jsonb_typeof(d) is distinct from 'object'
           or coalesce(d->>'date','') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or d->>'id' is null)
  or jsonb_array_length(days)<>(select count(distinct value->>'date') from jsonb_array_elements(days))
  or jsonb_array_length(days)<>(select count(distinct value->>'id') from jsonb_array_elements(days)) then
  raise exception 'Las fechas y los partes del lote deben ser únicos.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.elite_daily_reports r where r.user_id=uid and r.batch_id=target_batch) then
  raise exception 'Este lote ya se guardó. Consulta el historial.';
 end if;
 for item in select value from jsonb_array_elements(days) order by value->>'date' loop
  report_date_value:=(item->>'date')::date;
  report_id_value:=(item->>'id')::uuid;
  result:=public.elite_save_daily_activities(report_id_value,target_work,report_date_value,item->'activities',null,rev);
  rev:=coalesce((result->'plan'->>'revision')::integer,0);
  perform set_config('elite.daily_report_sync','on',true);
  update public.elite_daily_reports set batch_id=target_batch
    where user_id=uid and id=report_id_value returning * into saved;
  if not found then raise exception 'No se pudo verificar el lote.';end if;
  perform set_config('elite.daily_report_sync',coalesce(flag,''),true);
  reports:=reports||jsonb_build_array(to_jsonb(saved));
 end loop;
 return jsonb_build_object('reports',reports,'plan_revision',rev,'batch_id',target_batch);
end $$;
revoke all on function public.tc_create_daily_report_batch(uuid,uuid,jsonb,integer) from public,anon;
grant execute on function public.tc_create_daily_report_batch(uuid,uuid,jsonb,integer) to authenticated;
commit;
