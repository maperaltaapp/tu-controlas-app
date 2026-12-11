begin;
do $guard$
begin
 if exists(select from (values
 ('elite_private.tc_check_company_catalog()','e54631058ec32adeb9ec9411ef13ce00'),
 ('elite_private.tc_jornal_report_estimates()','db4532ed3f4189b301d478941c2145f6')) expected(signature,body_hash)
 left join pg_proc p on p.oid=to_regprocedure(expected.signature)
 where md5(p.prosrc) is distinct from expected.body_hash or p.prosecdef is distinct from false) then
  raise exception 'La versión instalada no coincide con la base probada de Tarifario.';
 end if;
end $guard$;
-- Reuses the owner-scoped catalog and existing report snapshot. No historic rows are changed.
create or replace function elite_private.tc_check_company_catalog()
returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb; r jsonb; rate numeric; date_text text; prior jsonb; next_item jsonb;
begin
 if tg_op='UPDATE' then
  for prior in select value from jsonb_array_elements(coalesce(old.catalog,'[]')) where value ? 'rates' loop
   next_item:=null;
   if jsonb_typeof(new.catalog)='array' then
    select value into next_item from jsonb_array_elements(new.catalog) where value->>'id'=prior->>'id';
   end if;
   if next_item->>'unit' is distinct from prior->>'unit'
     or exists(select from jsonb_array_elements(prior->'rates') with ordinality r(value,n) where next_item->'rates'->(r.n::integer-1) is distinct from r.value)
     then raise exception 'Conserva la unidad y las revisiones anteriores del tarifario.';end if;
  end loop;
 end if;
 if new.catalog is null then return new;end if;
 if jsonb_typeof(new.catalog) is distinct from 'array' then raise exception 'El catálogo no es válido.';end if;
 if jsonb_array_length(new.catalog)>100 or octet_length(new.catalog::text)>65536 then
  raise exception 'El catálogo admite hasta 100 conceptos.';
 end if;
 for item in select value from jsonb_array_elements(new.catalog) loop
  if jsonb_typeof(item) is distinct from 'object' then raise exception 'Concepto no válido.';end if;
  if exists(select 1 from jsonb_object_keys(item) k where k not in ('id','name','kind','unit','active','rates'))
   or coalesce(item->>'id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   or jsonb_typeof(item->'name') is distinct from 'string' or length(btrim(item->>'name')) not between 1 and 120
   or coalesce(item->>'kind','') not in ('machine','service','supply','labor')
   or coalesce(item->>'unit','') not in ('h','día','servicio','ud','m³','kg','m²','ml','t','jornal')
   or jsonb_typeof(item->'active') is distinct from 'boolean' then raise exception 'Concepto no válido.';end if;
  if item ? 'rates' then
   if jsonb_typeof(item->'rates') is distinct from 'array' then raise exception 'Tarifas no válidas.';end if;
   if jsonb_array_length(item->'rates')>100 then raise exception 'Demasiadas revisiones de tarifa.';end if;
   for r in select value from jsonb_array_elements(item->'rates') loop
    if jsonb_typeof(r) is distinct from 'object' then raise exception 'Tarifa no válida.';end if;
    if exists(select from jsonb_object_keys(r) k where k not in ('price','valid_from','reference'))
      or jsonb_typeof(r->'price') is distinct from 'number'
      or jsonb_typeof(r->'valid_from') is distinct from 'string'
      or (r ? 'reference' and (jsonb_typeof(r->'reference') is distinct from 'string' or length(r->>'reference')>160))
       then raise exception 'Tarifa no válida.';end if;
    rate:=(r->>'price')::numeric;date_text:=r->>'valid_from';
    if rate<0 or rate>10000000000 or rate<>round(rate,4)
      or date_text !~ '^\d{4}-\d{2}-\d{2}$' or date_text not between '1990-01-01' and '2100-12-31'
      or to_char(date_text::date,'YYYY-MM-DD')<>date_text then raise exception 'Tarifa no válida.';end if;
   end loop;
  end if;
 end loop;
 if jsonb_array_length(new.catalog)<>(select count(distinct value->>'id') from jsonb_array_elements(new.catalog)) then
  raise exception 'El catálogo contiene identificadores repetidos.';
 end if;
 if exists(select 1 from jsonb_array_elements(new.catalog) c where (c->>'active')::boolean
   group by c->>'kind',lower(btrim(c->>'name')) having count(*)>1) then
  raise exception 'Ya existe un concepto activo con ese nombre y tipo.';
 end if;
 return new;
end $$;
revoke all on function elite_private.tc_check_company_catalog() from public,anon,authenticated;
create or replace function elite_private.tc_jornal_report_estimates()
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
 generic_rate jsonb;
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
  case when bool_and(jsonb_typeof(a->'actual_quantity')='number' and a->>'concept_unit' in ('h','día','servicio','ud','m³','kg','m²','ml','t','jornal'))
   and not bool_or(a->'actual_quantity' is null or jsonb_typeof(a->'actual_quantity')='null')
   then sum(case when jsonb_typeof(a->'actual_quantity')='number' then (a->>'actual_quantity')::numeric end) end as quantity,
 case when count(distinct a->>'concept_unit')=1 then min(a->>'concept_unit') end as unit
 from jsonb_array_elements(coalesce(new.activities,'[]')) a
 where nullif(a->>'contractor_id','') is not null and nullif(a->>'concept_id','') is not null
 group by 1
 order by 1
 loop
  if g.unit is null or g.quantity is null or g.quantity<0 or g.quantity>100000000000 then continue;end if;
  stored:=null;prev:=null;candidate:=null;basis:=null;choices:='[]';decision_price:=null;new_choice:=false;
  select e into prev from jsonb_array_elements(old_estimates) e where e->'activity_key'=g.activity_key;
  if prev->>'basis'='tarifario de empresa' then
   if manual then
    select e into stored from jsonb_array_elements(supplied) e where e->'activity_key'=g.activity_key;
    if stored is distinct from prev then raise exception 'Actualiza la tarifa en Empresas.';end if;
   end if;
   if prev->>'unit' is distinct from g.unit then continue;end if;
   candidate:=(prev->>'price')::numeric;basis:='tarifario de empresa';
  elsif manual then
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
   select p.rate into generic_rate from public.elite_contractors c
   cross join lateral jsonb_array_elements(coalesce(c.catalog,'[]')) item
   cross join lateral jsonb_array_elements(coalesce(item->'rates','[]')) with ordinality p(rate,seq)
   where c.user_id=new.user_id and c.id::text=g.activity_key->>2 and c.archived_at is null
     and item->>'id'=g.activity_key->>3 and item->>'unit'=g.unit and item->>'active'='true'
     and p.rate->>'valid_from'<=new.report_date::text
   order by p.rate->>'valid_from' desc,p.seq desc limit 1;
   if generic_rate is not null then
    candidate:=(generic_rate->>'price')::numeric;basis:='tarifario de empresa';
   elsif g.unit<>'jornal' then continue;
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
  end if;
  if candidate<0 or candidate>10000000000 or round(g.quantity*candidate,2)>10000000000 then
   if manual then raise exception 'El coste estimado supera el límite.';else continue;end if;
  end if;
  estimated:=estimated||jsonb_build_array(jsonb_build_object('activity_key',g.activity_key,'quantity',g.quantity,'price',candidate,'amount',round(g.quantity*candidate,2),'basis',basis,'choices',choices)||case when basis='tarifario de empresa' then jsonb_build_object('unit',g.unit) else '{}'::jsonb end);
 end loop;
 new.jornal_estimates:=nullif(estimated,'[]');
 -- Editing an estimate does not invalidate other valuation revisions on this report.
 if manual then new.updated_at:=old.updated_at;end if;
 return new;
end $$;
revoke all on function elite_private.tc_jornal_report_estimates() from public,anon,authenticated;
commit;
