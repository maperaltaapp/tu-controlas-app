-- Candidate only. This operational estimate is not an economic ledger record.
begin;
alter table public.elite_daily_reports add column jornal_estimates jsonb;
alter table public.elite_daily_reports add constraint tc_jornal_estimates_array
 check (jornal_estimates is null or (jsonb_typeof(jornal_estimates)='array' and octet_length(jornal_estimates::text)<=100000));

create function elite_private.tc_jornal_report_estimates()
returns trigger language plpgsql security invoker set search_path='' as $$
declare
 g record;
 prev jsonb;
 stored jsonb;
 estimated jsonb := '[]';
 old_estimates jsonb := '[]';
 supplied jsonb := '[]';
 manual boolean := false;
 prior_rate numeric;
 candidate numeric;
 rate_count integer;
 bad_count integer;
 different_rates integer;
 basis text;
 choices jsonb;
 decision_price numeric;
 new_choice boolean;
begin
 -- Do not recalculate records imported or restored by maintenance jobs.
 if new.user_id is distinct from (select auth.uid()) or current_setting('elite.daily_report_sync',true) is distinct from 'on' then
  if current_user='authenticated' then
   if tg_op='INSERT' and new.jornal_estimates is not null then
    raise exception 'La estimación se calcula al guardar el parte.';
   elsif tg_op='UPDATE' and new.jornal_estimates is distinct from old.jornal_estimates then
    raise exception 'Usa la edición del precio de este parte.';
   end if;
  end if;
  return new;
 end if;
 if tg_op='UPDATE' then
  old_estimates:=coalesce(old.jornal_estimates,'[]');
  manual:=new.jornal_estimates is distinct from old.jornal_estimates;
  if not manual and new.activities is not distinct from old.activities then return new;end if;
  if manual and (new.activities is distinct from old.activities or current_setting('elite.jornal_edit',true) is distinct from 'on') then
   raise exception 'Guarda el parte antes de editar el precio estimado.';
  end if;
 elsif new.jornal_estimates is not null then
  raise exception 'La estimación inicial se calcula al guardar el parte.';
 end if;
 if manual then
  if jsonb_typeof(new.jornal_estimates) is distinct from 'array' or jsonb_array_length(new.jornal_estimates)<>jsonb_array_length(old_estimates) then
   raise exception 'Revisa las estimaciones del parte.';
  end if;
  supplied:=new.jornal_estimates;
 end if;
 for g in select
  jsonb_build_array(case when nullif(a->>'activity_id','') is null then 'm' else 'g' end,
   coalesce(nullif(a->>'activity_id',''),a->>'activity_name'),lower(a->>'contractor_id'),lower(a->>'concept_id')) as activity_key,
  case when bool_and(jsonb_typeof(a->'actual_quantity')='number' and a->>'concept_unit'='jornal')
   and not bool_or(a->'actual_quantity' is null or jsonb_typeof(a->'actual_quantity')='null')
   then sum(case when jsonb_typeof(a->'actual_quantity')='number' then (a->>'actual_quantity')::numeric end) end as quantity
 from jsonb_array_elements(coalesce(new.activities,'[]')) a
 where nullif(a->>'contractor_id','') is not null and nullif(a->>'concept_id','') is not null
 group by 1
 having bool_or(a->>'concept_unit'='jornal')
 order by 1
 loop
  if g.quantity is null or g.quantity<0 or g.quantity>100000000000 then continue;end if;
  stored:=null;prev:=null;candidate:=null;basis:=null;choices:='[]';decision_price:=null;new_choice:=false;
  select e into prev from jsonb_array_elements(old_estimates) e where e->'activity_key'=g.activity_key;
  if manual then
   if prev is null then continue;end if;
   select e into stored from jsonb_array_elements(supplied) e where e->'activity_key'=g.activity_key;
   if stored is null then raise exception 'No se puede quitar una estimación en esta edición.';end if;
   choices:=coalesce(prev->'choices','[]');
   if stored is not distinct from prev then
    candidate:=(prev->>'price')::numeric;basis:=prev->>'basis';
   else
    if jsonb_typeof(stored->'price') is distinct from 'number' then raise exception 'Indica un precio válido.';end if;
    candidate:=(stored->>'price')::numeric;basis:='manual';
    if candidate<0 or candidate>10000000000 or round(candidate,4)<>candidate then
     raise exception 'Indica un precio positivo con hasta cuatro decimales.';
    end if;
   end if;
  elsif prev is not null then
   candidate:=(prev->>'price')::numeric;basis:=prev->>'basis';choices:=coalesce(prev->'choices','[]');
  else
   with history as (
    select e.entry_date,(e.valuation#>>'{snapshot,price}')::numeric price
    from public.elite_work_economic_entries e
    where e.user_id=new.user_id and e.work_id=new.work_id and e.kind='accrual' and e.entry_date<new.report_date
      and e.valuation#>>'{input,activity_key,2}'=g.activity_key->>2 and e.valuation#>>'{input,activity_key,3}'=g.activity_key->>3
      and e.valuation#>>'{input,void}'='false' and e.valuation#>>'{snapshot,unit}'='jornal'
      and coalesce(e.valuation#>>'{snapshot,mode}','unit')='unit' and jsonb_typeof(e.valuation#>'{snapshot,price}')='number'
      and not exists(select 1 from public.elite_work_economic_entries newer where newer.user_id=e.user_id and newer.work_id=e.work_id
        and newer.kind='accrual' and newer.entry_date<new.report_date and newer.valuation#>>'{input,previous_id}'=e.id::text)
   ), recent as (select price from history where entry_date=(select max(entry_date) from history))
   select min(price),count(distinct price) into prior_rate,different_rates from recent;
   with eligible as (
    select a.activity_id,v.term
    from public.elite_work_contractors a
    left join lateral (select terms.value term from jsonb_array_elements(coalesce(a.economic_terms,'[]')) with ordinality terms(value,n)
      where terms.value->>'valid_from'<=new.report_date::text order by terms.value->>'valid_from' desc,terms.n desc limit 1) v on true
    where a.user_id=new.user_id and a.work_id=new.work_id and a.contractor_id::text=g.activity_key->>2
      and a.concept_id::text=g.activity_key->>3 and (a.unlinked_at is null or (a.unlinked_at at time zone 'Europe/Madrid')::date>=new.report_date)
      and (a.activity_id is null or (g.activity_key->>0='g' and a.activity_id=g.activity_key->>1))
   ), chosen as (
    select term from eligible where activity_id is not null or not exists(select 1 from eligible where activity_id is not null)
   )
   select count(*) filter(where term is not null),
    count(*) filter(where term is not null and (term->>'mode' is distinct from 'unit' or term->>'unit' is distinct from 'jornal' or jsonb_typeof(term->'price') is distinct from 'number')),
    case when count(distinct case when jsonb_typeof(term->'price')='number' then (term->>'price')::numeric end)=1
      then min(case when jsonb_typeof(term->'price')='number' then (term->>'price')::numeric end) else null end
    into rate_count,bad_count,candidate from chosen;
   -- Keep alternatives with their origin. No earlier write, different company,
   -- or different unit can enter this list.
   with used as (
    select d.work_id,d.report_date as day,(v->>'price')::numeric price,'Parte'::text as source,
     case when v->>'basis'='manual' then 1 else 0 end as decision_rank, coalesce(v->'choices','[]') as known
    from public.elite_daily_reports d
    cross join lateral jsonb_array_elements(coalesce(d.jornal_estimates,'[]')) v
    where d.user_id=new.user_id and d.report_date<new.report_date
       and v#>>'{activity_key,2}'=g.activity_key->>2 and v#>>'{activity_key,3}'=g.activity_key->>3
       and v->>'basis' in ('manual','tarifa vigente','valoración anterior') and jsonb_typeof(v->'price')='number'
    union all
    select e.work_id,e.entry_date,(e.valuation#>>'{snapshot,price}')::numeric,'Valoración',2,'[]'::jsonb
    from public.elite_work_economic_entries e
    where e.user_id=new.user_id and e.kind='accrual' and e.entry_date<new.report_date
       and e.valuation#>>'{input,activity_key,2}'=g.activity_key->>2 and e.valuation#>>'{input,activity_key,3}'=g.activity_key->>3
       and e.valuation#>>'{input,void}'='false' and e.valuation#>>'{snapshot,unit}'='jornal'
       and coalesce(e.valuation#>>'{snapshot,mode}','unit')='unit' and jsonb_typeof(e.valuation#>'{snapshot,price}')='number'
       and not exists(select 1 from public.elite_work_economic_entries e2 where e2.user_id=e.user_id and e2.work_id=e.work_id
        and e2.kind='accrual' and e2.entry_date<new.report_date and e2.valuation#>>'{input,previous_id}'=e.id::text)
    union all
    select a.work_id,(t->>'valid_from')::date,(t->>'price')::numeric,'Tarifa',0,'[]'::jsonb
    from public.elite_work_contractors a cross join lateral jsonb_array_elements(coalesce(a.economic_terms,'[]')) t
    where a.user_id=new.user_id and a.contractor_id::text=g.activity_key->>2 and a.concept_id::text=g.activity_key->>3
       and t->>'mode'='unit' and t->>'unit'='jornal' and jsonb_typeof(t->'price')='number' and t->>'valid_from'<=new.report_date::text
   ), decisions as (
    select u.*,dense_rank() over(order by day desc,decision_rank desc) pos from used u
    where work_id=new.work_id and decision_rank>0
   ), picked as (
    select min(day) decision_day,case when count(distinct price)=1 then min(price) end price,
      max(decision_rank) decision_rank from decisions where pos=1
   ), by_price as (
    select distinct on (price) work_id,day,price,source from used where price between 0 and 10000000000
    order by price,case when work_id=new.work_id then 0 else 1 end,day desc,work_id,source
   ), bounded as (
    select * from by_price order by (work_id=new.work_id) desc,day desc,price limit 25
   )
   select (select coalesce(jsonb_agg(jsonb_build_object('price',b.price,'work_id',b.work_id,'date',b.day,'source',b.source)
      order by (b.work_id=new.work_id) desc,b.day desc,b.price),'[]') from bounded b),
    picked.price,
    exists(select 1 from used u where u.work_id=new.work_id and u.source='Tarifa'
      and u.price is distinct from picked.price and
       ((picked.decision_rank=2 and u.day>picked.decision_day)
        or (picked.decision_rank=1 and (u.day>=picked.decision_day or u.price=candidate)
         and not exists(select 1 from decisions d cross join lateral jsonb_array_elements(d.known) k
                        where d.pos=1 and k->'price'=to_jsonb(u.price) and k->>'work_id'=new.work_id::text
                          and k->>'date'>=u.day::text))))
    into choices,decision_price,new_choice from picked;
   if jsonb_array_length(choices)=0 then continue;end if;
   if decision_price is not null and not new_choice and bad_count=0 then
    candidate:=decision_price;basis:='valoración anterior';
   elsif jsonb_array_length(choices)>1 or prior_rate is null or bad_count>0 or (rate_count>0 and candidate is null) then
    candidate:=null;basis:='pendiente';
   elsif rate_count>0 then basis:='tarifa vigente';
   elsif different_rates=1 then candidate:=prior_rate;basis:='valoración anterior';
   else candidate:=null;basis:='pendiente';end if;
  end if;
  if candidate<0 or candidate>10000000000 or round(g.quantity*candidate,2)>10000000000 then
   if manual then raise exception 'El coste estimado supera el límite.';else continue;end if;
  end if;
  estimated:=estimated||jsonb_build_array(jsonb_build_object('activity_key',g.activity_key,'quantity',g.quantity,'price',candidate,'amount',round(g.quantity*candidate,2),'basis',basis,'choices',choices));
 end loop;
 new.jornal_estimates:=nullif(estimated,'[]');
 -- Editing an estimate does not invalidate other valuation revisions on this report.
 if manual then new.updated_at:=old.updated_at;end if;
 return new;
end $$;
revoke all on function elite_private.tc_jornal_report_estimates() from public,anon,authenticated;
create trigger zz_tc_jornal_report_estimates before insert or update on public.elite_daily_reports
 for each row execute function elite_private.tc_jornal_report_estimates();
-- Edits are scoped to an existing estimate and optimistic report revision.
create function public.tc_set_jornal_estimate(p_report uuid,p_work uuid,p_expected timestamptz,p_activity_key jsonb,p_price numeric,p_previous_price numeric,p_previous_basis text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 actor uuid := (select auth.uid());
 r public.elite_daily_reports%rowtype;
 previous_flag text;
 previous_manual text;
 selected jsonb;
begin
 if actor is null or p_expected is null or p_price is null or p_price<0 or p_price>10000000000 or round(p_price,4)<>p_price then
  raise exception 'Revisa el importe de la estimación.';
 end if;
 select d.* into r from public.elite_daily_reports d
 where d.id=p_report and d.work_id=p_work and d.user_id=actor
   and exists(select 1 from public.elite_works w where w.id=p_work and w.user_id=actor and w.archived_at is null)
 for update;
 if not found then raise exception 'El parte no está disponible.';end if;
 select e into selected from jsonb_array_elements(coalesce(r.jornal_estimates,'[]')) e where e->'activity_key'=p_activity_key;
 if selected is null then raise exception 'Este parte no tiene una estimación para el recurso.';end if;
 if selected->>'basis'='manual' and (selected->>'price')::numeric=p_price then return to_jsonb(r);end if;
 if r.updated_at<>p_expected
   or (selected->>'price')::numeric is distinct from p_previous_price
   or selected->>'basis' is distinct from p_previous_basis then
  raise exception 'El parte o el precio cambiaron. Vuelve a abrirlo.';
 end if;
 previous_flag:=current_setting('elite.daily_report_sync',true);
 previous_manual:=current_setting('elite.jornal_edit',true);
 perform set_config('elite.daily_report_sync','on',true);
 perform set_config('elite.jornal_edit','on',true);
 update public.elite_daily_reports d set jornal_estimates=(select jsonb_agg(case when e->'activity_key'=p_activity_key
   then e||jsonb_build_object('price',p_price,'basis','manual') else e end order by n)
   from jsonb_array_elements(r.jornal_estimates) with ordinality t(e,n))
 where d.id=p_report and d.work_id=p_work and d.user_id=actor
 returning d.* into r;
 perform set_config('elite.jornal_edit',coalesce(previous_manual,''),true);
 perform set_config('elite.daily_report_sync',coalesce(previous_flag,''),true);
 return to_jsonb(r);
end $$;
revoke all on function public.tc_set_jornal_estimate(uuid,uuid,timestamptz,jsonb,numeric,numeric,text) from public,anon,authenticated;
grant execute on function public.tc_set_jornal_estimate(uuid,uuid,timestamptz,jsonb,numeric,numeric,text) to authenticated;
commit;
