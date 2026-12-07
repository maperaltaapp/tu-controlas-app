begin;
do $check$
declare current_hashes text[];
begin
 select array[(select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.tc_check_assignment_terms()')),
  (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.tc_execution_cost_guard()')),
  (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_cost_sheet_context(uuid)')),
  (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_value_split_report_resource(uuid,uuid,uuid,jsonb,timestamptz,timestamptz,uuid,uuid,boolean,uuid,boolean,text,numeric,numeric)'))] into current_hashes;
 if current_hashes is distinct from array['d84a764f07531d9e375cb995474051b3','74bbcd88c1e19c9501be0d63f9c0346c','8fc3cf9134ab9900f52dd9d342cc608a',null::text]
  and current_hashes is distinct from array['d2ea55b786088337ed9607a8990929d6','0ad47cd12b8390d2a8ee4bb54ede59e0','427e9bd129132d3288afddba9960dc5d','9ba202f0cfb13883dddb554fcda5ef80'] then
  raise exception 'La validación de contratos o valoraciones cambió. Revisar antes de migrar.';
 end if;
end $check$;
-- Draft: append a dated split on existing economic terms and use that basis for new valuations only.
create or replace function elite_private.tc_check_assignment_terms()
returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb;previous jsonb;count_old integer;price numeric;part jsonb;total numeric;ids text[];
begin
 if tg_op='UPDATE' and new.economic_terms is distinct from old.economic_terms then
  if new.unlinked_at is not null or exists(select 1 from public.elite_works w where w.id=new.work_id and w.user_id=new.user_id and w.archived_at is not null) then raise exception 'La obra o asignación está retirada.';end if;
 end if;
 if tg_op='UPDATE' and old.economic_terms is not null then
  if (new.user_id,new.work_id,new.contractor_id,new.concept_id) is distinct from (old.user_id,old.work_id,old.contractor_id,old.concept_id) then
   raise exception 'La asignación tiene condiciones económicas. Conserva su empresa y concepto; crea otra asignación para cambiarlos.';
  end if;
  if new.economic_terms is distinct from old.economic_terms then
   previous:=coalesce(old.economic_terms,'[]'::jsonb);count_old:=jsonb_array_length(previous);
   if new.economic_terms is null or jsonb_typeof(new.economic_terms)<>'array' or jsonb_array_length(new.economic_terms)<>count_old+1 then
    raise exception 'Añade una revisión sin modificar las condiciones anteriores.';
   end if;
   if exists(select 1 from jsonb_array_elements(previous) with ordinality p(item,n) where new.economic_terms->(p.n::integer-1) is distinct from p.item) then
    raise exception 'No se pueden reescribir condiciones anteriores.';
   end if;
  end if;
 end if;
 if tg_op='UPDATE' and new.economic_terms is distinct from old.economic_terms and old.economic_terms->-1 ? 'activity_allocations'
  and new.economic_terms->-1->>'mode'='fixed' and not(new.economic_terms->-1 ? 'activity_allocations') then
  raise exception 'Conserva el reparto en la nueva revisión de precio cerrado.';
 end if;
 if new.economic_terms is null then return new;end if;
 if jsonb_typeof(new.economic_terms) is distinct from 'array' or jsonb_array_length(new.economic_terms) not between 1 and 50 or octet_length(new.economic_terms::text)>60000 then
  raise exception 'Las condiciones admiten de 1 a 50 revisiones.';
 end if;
 for item in select value from jsonb_array_elements(new.economic_terms) loop
  if jsonb_typeof(item) is distinct from 'object' or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','mode','unit','price','valid_from','reference','note','activity_allocations'))
   or coalesce(item->>'id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   or coalesce(item->>'mode','') not in ('unit','fixed')
   or coalesce(item->>'unit','') not in ('h','día','servicio','ud','m³','kg','m²','ml','t','jornal','contrato')
   or jsonb_typeof(item->'price') is distinct from 'number'
   or coalesce(item->>'valid_from','') !~ '^\d{4}-\d{2}-\d{2}$'
   or (item->>'valid_from')::date not between date '1990-01-01' and date '2100-12-31'
   or jsonb_typeof(item->'reference') is distinct from 'string' or length(item->>'reference')>160
   or jsonb_typeof(item->'note') is distinct from 'string' or length(btrim(item->>'note')) not between 1 and 300 then raise exception 'Condiciones económicas no válidas.';
  end if;
  price:=(item->>'price')::numeric;
  if price<0 or price>10000000000 or round(price,4)<>price
   or (item->>'mode'='fixed' and (item->>'unit'<>'contrato' or round(price,2)<>price))
   or (item->>'mode'='unit' and item->>'unit'='contrato') then raise exception 'Importe o unidad no válido.';end if;
  if item ? 'activity_allocations' then
   if item->>'mode'<>'fixed' or jsonb_typeof(item->'activity_allocations') is distinct from 'array' then raise exception 'El reparto requiere un contrato de precio cerrado.';end if;
   if jsonb_array_length(item->'activity_allocations') not between 1 and 100 then raise exception 'El reparto admite de 1 a 100 partidas.';end if;
   total:=0;ids:=array[]::text[];
   for part in select value from jsonb_array_elements(item->'activity_allocations') loop
    if jsonb_typeof(part) is distinct from 'object' then raise exception 'Partida o importe no válido.';end if;
    if exists(select 1 from jsonb_object_keys(part) k where k not in ('activity_id','amount')) or jsonb_typeof(part->'activity_id') is distinct from 'string' or length(btrim(part->>'activity_id')) not between 1 and 160 or jsonb_typeof(part->'amount') is distinct from 'number' then raise exception 'Partida o importe no válido.';end if;
    if part->>'activity_id'=any(ids) then raise exception 'Cada partida solo puede aparecer una vez.';end if;
    ids:=array_append(ids,part->>'activity_id');
    if (part->>'amount')::numeric<=0 or (part->>'amount')::numeric>10000000000 or round((part->>'amount')::numeric,2)<>(part->>'amount')::numeric then raise exception 'Importe de partida no válido.';end if;
    total:=total+(part->>'amount')::numeric;
    if total>price then raise exception 'El reparto supera el importe contratado.';end if;
    -- The newly signed revision must use executable activities of this work.
    -- Historical activity IDs may later be retired and are kept in exports.
    if (tg_op='UPDATE' and new.economic_terms is distinct from old.economic_terms and item->>'id'=new.economic_terms->-1->>'id') or (tg_op='INSERT' and current_user='authenticated') then
     if new.activity_id is not null or not exists(
      select 1 from public.elite_work_plans p,
       lateral jsonb_array_elements(p.phases) x
      where p.user_id=new.user_id and p.work_id=new.work_id and x->>'id'=part->>'activity_id'
       and x->>'milestone' is distinct from 'true'
       and not exists(select 1 from jsonb_array_elements(p.phases) child where child->>'parent_id'=x->>'id')
     ) then raise exception 'El reparto debe usar partidas ejecutables de esta obra.';end if;
    end if;
   end loop;
  end if;
 end loop;
 if jsonb_array_length(new.economic_terms)<>(select count(distinct value->>'id') from jsonb_array_elements(new.economic_terms)) then raise exception 'Hay revisiones repetidas.';end if;
 return new;
end $$;
revoke all on function elite_private.tc_check_assignment_terms() from public,anon,authenticated;

create or replace function elite_private.tc_execution_cost_guard() returns trigger language plpgsql security definer set search_path='' as $$
declare uid uuid:=auth.uid(); r public.elite_daily_reports; a public.elite_work_contractors; prior public.elite_work_economic_entries;term jsonb;i jsonb;s jsonb;k jsonb;qty numeric;price numeric;total numeric;valid boolean;n integer;restoring boolean;activity_label text;manual public.elite_work_economic_entries;allocated numeric;original_input jsonb;ceiling numeric;basis numeric;current_term jsonb;part_ceiling numeric;part_spent numeric;
begin
 if tg_op in ('DELETE','UPDATE') and old.kind='actual' and exists(select 1 from public.elite_work_economic_entries c where c.user_id=old.user_id and c.kind='accrual' and not(c.valuation#>>'{input,void}')::boolean and (c.valuation#>>'{input,covered}')::boolean and c.valuation#>>'{input,covered_by}'=old.id::text and not exists(select 1 from public.elite_work_economic_entries ch where ch.user_id=c.user_id and ch.kind='accrual' and ch.valuation#>>'{input,previous_id}'=c.id::text)) and exists(select 1 from auth.users u where u.id=old.user_id) and exists(select 1 from public.elite_works w where w.id=old.work_id and w.user_id=old.user_id) then raise exception 'Este coste concilia partes valorados. Revisa su conciliación antes de modificarlo.';end if;
 if tg_op='DELETE' then
  if old.kind='accrual' and exists(select 1 from auth.users u where u.id=old.user_id) and exists(select 1 from public.elite_works w where w.id=old.work_id and w.user_id=old.user_id) then raise exception 'Anula la valoración para conservar su historial.';end if;return old;
 end if;
 if tg_op='UPDATE' then
  if (old.kind='accrual' or new.kind='accrual' or old.valuation is not null or new.valuation is not null) and new is distinct from old then raise exception 'Conserva la valoración anterior y guarda una revisión.';end if;return new;
 end if;
 if new.kind<>'accrual' then if new.valuation is not null then raise exception 'Origen económico no válido.';end if;return new;end if;
 if uid is null or new.user_id<>uid then raise exception 'La valoración no pertenece a tu cuenta.';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 if jsonb_typeof(new.valuation) is distinct from 'object' or octet_length(new.valuation::text)>20000 then raise exception 'Valoración no válida.';end if;
 i:=new.valuation->'input';k:=i->'activity_key';
 if jsonb_typeof(i) is distinct from 'object' or not(i ?& array['report_id','assignment_id','terms_id','activity_key','expected_report','expected_assignment','previous_id','covered','covered_by','void','note'])
  or exists(select 1 from jsonb_object_keys(i) x where x not in ('report_id','assignment_id','terms_id','activity_key','expected_report','expected_assignment','previous_id','covered','covered_by','void','note','fixed_percent','activity_cost_basis'))
  or jsonb_typeof(k) is distinct from 'array' or jsonb_array_length(k)<>4 or coalesce(k->>0,'') not in ('g','m') or jsonb_typeof(k->1) is distinct from 'string' or length(coalesce(k->>1,'')) not between 1 and 160 or jsonb_typeof(i->'expected_report') is distinct from 'string' or jsonb_typeof(i->'expected_assignment') is distinct from 'string'
  or jsonb_typeof(i->'covered') is distinct from 'boolean' or jsonb_typeof(i->'void') is distinct from 'boolean'
  or jsonb_typeof(i->'note') is distinct from 'string' or length(i->>'note')>300 then raise exception 'Indica el recurso y si ya está incluido en tus costes.';end if;
 if jsonb_typeof(i->'previous_id') not in ('null','string') or jsonb_typeof(i->'covered_by') not in ('null','string') or (jsonb_typeof(i->'previous_id')='string' and (i->>'previous_id') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') or (jsonb_typeof(i->'covered_by')='string' and (i->>'covered_by') !~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$') then raise exception 'Referencia económica no válida.';end if;
 original_input:=i;
 k:=jsonb_build_array(k->>0,k->>1,(k->>2)::uuid,(k->>3)::uuid);
 i:=i||jsonb_build_object('report_id',(i->>'report_id')::uuid,'assignment_id',(i->>'assignment_id')::uuid,'terms_id',(i->>'terms_id')::uuid,'previous_id',(i->>'previous_id')::uuid,'covered_by',(i->>'covered_by')::uuid,'activity_key',k);
 select * into r from public.elite_daily_reports where id=(i->>'report_id')::uuid and user_id=uid for share;
 select * into a from public.elite_work_contractors where id=(i->>'assignment_id')::uuid and user_id=uid for share;
 if r.id is null or a.id is null or a.contractor_id is null or a.concept_id is null or r.work_id<>a.work_id or new.work_id<>r.work_id or k->>2 is distinct from a.contractor_id::text or k->>3 is distinct from a.concept_id::text then raise exception 'El parte o la asignación no pertenece a esta obra.';end if;
 select value into term from jsonb_array_elements(coalesce(a.economic_terms,'[]')) where value->>'id'=i->>'terms_id';
 if term is null or coalesce(term->>'mode','') not in ('unit','fixed') or term->>'valid_from'>r.report_date::text then raise exception 'La tarifa no es válida para la fecha del parte.';end if;
 if term->>'mode'='fixed' then
  if jsonb_typeof(i->'fixed_percent') is distinct from 'number' or (i->>'fixed_percent')::numeric not between 0 and 100 or round((i->>'fixed_percent')::numeric,3)<>(i->>'fixed_percent')::numeric or length(btrim(i->>'note'))=0 then raise exception 'Indica el porcentaje aprobado de este parte y su referencia o justificación.';end if;
 elsif i ? 'fixed_percent' or i ? 'activity_cost_basis' then raise exception 'Una tarifa por unidad no usa porcentaje aprobado.';end if;
 restoring:=exists(select 1 from elite_private.tc_restore_context_v3 c where c.user_id=uid and c.txid=pg_catalog.txid_current() and c.backend_pid=pg_catalog.pg_backend_pid());
 if restoring then
  if i is distinct from original_input then raise exception 'Las referencias de la copia no están normalizadas.';end if;
  s:=new.valuation->'snapshot';qty:=(s->>'quantity')::numeric;price:=(s->>'price')::numeric;
  basis:=(term->>'price')::numeric;
  if term ? 'activity_allocations' then
   select (p->>'amount')::numeric into basis from jsonb_array_elements(term->'activity_allocations') p where k->>0='g' and p->>'activity_id'=k->>1;
   if basis is null or (not(i->>'void')::boolean and (jsonb_typeof(i->'activity_cost_basis') is distinct from 'number' or (i->>'activity_cost_basis')::numeric is distinct from basis)) then raise exception 'La copia contiene una valoración sin partida asignada.';end if;
  end if;
  if new.valuation->>'version' is distinct from '1' or jsonb_typeof(s->'revision') is distinct from 'number' or jsonb_typeof(s->'quantity') is distinct from 'number' or jsonb_typeof(s->'price') is distinct from 'number' or jsonb_typeof(s) is distinct from 'object' or qty is null or qty<0 or qty>100000000000 or round(qty,3)<>qty or price is distinct from basis or s->>'unit' is distinct from (case when term->>'mode'='fixed' then '%' else term->>'unit' end) or (term->>'mode'='fixed' and (s->>'mode' is distinct from 'fixed' or qty>100 or qty is distinct from (i->>'fixed_percent')::numeric)) or (s->>'revision')::integer<1 or new.source_name<>'Partes valorados' or new.source_line<>new.id::text or new.entry_date<>r.report_date or new.activity_id is distinct from (case when k->>0='g' then k->>1 else null end) or new.amount is distinct from (case when (i->>'void')::boolean then 0 else round(qty*price/(case when term->>'mode'='fixed' then 100 else 1 end),2) end) then raise exception 'La copia contiene una valoración incoherente.';end if;
  return new;
 end if;
 perform 1 from public.elite_works w where w.id=r.work_id and w.user_id=uid and w.archived_at is null for share;
 if not found then raise exception 'La obra está archivada o no está disponible.';end if;
 if r.report_date>(now() at time zone 'Europe/Madrid')::date or r.updated_at is distinct from (i->>'expected_report')::timestamptz or a.updated_at is distinct from (i->>'expected_assignment')::timestamptz then raise exception 'El parte o las condiciones cambiaron. Actualiza antes de valorar.';end if;
 select * into prior from public.elite_work_economic_entries p where p.user_id=uid and p.kind='accrual' and p.valuation#>>'{input,report_id}'=r.id::text and p.valuation#>'{input,activity_key}'=k
  and not exists(select 1 from public.elite_work_economic_entries ch where ch.user_id=uid and ch.kind='accrual' and ch.valuation#>>'{input,previous_id}'=p.id::text);
 if prior.id is distinct from nullif(i->>'previous_id','')::uuid then raise exception 'La valoración cambió. Actualiza antes de guardar.';end if;
 if (i->>'void')::boolean then
  if prior.id is null or (prior.valuation#>>'{input,void}')::boolean or length(btrim(i->>'note'))=0 or prior.valuation#>>'{input,assignment_id}'<>a.id::text or prior.valuation#>>'{input,terms_id}'<>term->>'id' then raise exception 'Indica la valoración anterior y el motivo de anulación.';end if;
  s:=prior.valuation->'snapshot';total:=0;
 else
  -- Old resources removed from a corrected report must be explicitly voided first.
  if exists(select 1 from public.elite_work_economic_entries p where p.user_id=uid and p.kind='accrual' and p.valuation#>>'{input,report_id}'=r.id::text and not(p.valuation#>>'{input,void}')::boolean
   and not exists(select 1 from public.elite_work_economic_entries ch where ch.user_id=uid and ch.kind='accrual' and ch.valuation#>>'{input,previous_id}'=p.id::text)
   and not exists(select 1 from jsonb_array_elements(r.activities) x where jsonb_build_array(case when nullif(x->>'activity_id','') is null then 'm' else 'g' end,coalesce(nullif(x->>'activity_id',''),x->>'activity_name'),nullif(x->>'contractor_id','')::uuid,nullif(x->>'concept_id','')::uuid)=p.valuation#>'{input,activity_key}')) then raise exception 'Anula primero las valoraciones de recursos retirados del parte.';end if;
  select value into term from jsonb_array_elements(coalesce(a.economic_terms,'[]')) with ordinality t(value,n) where value->>'valid_from'<=r.report_date::text order by value->>'valid_from' desc,t.n desc limit 1;
  if term->>'id' is distinct from i->>'terms_id' or coalesce(term->>'mode','') not in ('unit','fixed') then raise exception 'Las condiciones vigentes cambiaron. Actualiza antes de valorar.';end if;
  if a.unlinked_at is not null and r.report_date>(a.unlinked_at at time zone 'Europe/Madrid')::date then raise exception 'La asignación estaba retirada en la fecha de ejecución.';end if;
  if a.activity_id is not null and a.activity_id is distinct from (case when k->>0='g' then k->>1 else null end) then raise exception 'La asignación no corresponde a esta actividad.';end if;
  if term->>'mode'='fixed' then
   select count(*),min(x->>'activity_name') into n,activity_label from jsonb_array_elements(r.activities) x where jsonb_build_array(case when nullif(x->>'activity_id','') is null then 'm' else 'g' end,coalesce(nullif(x->>'activity_id',''),x->>'activity_name'),nullif(x->>'contractor_id','')::uuid,nullif(x->>'concept_id','')::uuid)=k;
   if n=0 then raise exception 'La actividad o el recurso ya no aparece en el parte.';end if;
   qty:=(i->>'fixed_percent')::numeric;price:=(term->>'price')::numeric;
   if term ? 'activity_allocations' then
    select (p->>'amount')::numeric into price from jsonb_array_elements(term->'activity_allocations') p where k->>0='g' and p->>'activity_id'=k->>1;
    if price is null then raise exception 'Partida sin importe asignado.';end if;
    if jsonb_typeof(i->'activity_cost_basis') is distinct from 'number' or (i->>'activity_cost_basis')::numeric is distinct from price then
     raise exception 'El importe base cambió. Actualiza la app y revisa esta valoración.';
    end if;
   elsif i ? 'activity_cost_basis' then raise exception 'El contrato no tiene importe por partida.';
   end if;
   total:=round(qty*price/100,2);
   select value into current_term from jsonb_array_elements(a.economic_terms) with ordinality t(value,n) where value->>'mode'='fixed' and value->>'valid_from'<=(now() at time zone 'Europe/Madrid')::date::text order by value->>'valid_from' desc,t.n desc limit 1;
   ceiling:=round((current_term->>'price')::numeric,2);
   if current_term ? 'activity_allocations' or term ? 'activity_allocations' then
    select (p->>'amount')::numeric into part_ceiling from jsonb_array_elements(coalesce(current_term->'activity_allocations',term->'activity_allocations')) p where k->>0='g' and p->>'activity_id'=k->>1;
    select coalesce(sum(e.amount),0) into part_spent from public.elite_work_economic_entries e where e.user_id=uid and e.work_id=new.work_id and e.valuation#>>'{input,assignment_id}'=a.id::text and e.activity_id=k->>1 and e.kind='accrual' and e.valuation#>>'{snapshot,mode}'='fixed' and not(e.valuation#>>'{input,void}')::boolean and e.id is distinct from prior.id and not exists(select 1 from public.elite_work_economic_entries child where child.user_id=uid and child.kind='accrual' and child.valuation#>>'{input,previous_id}'=e.id::text);
    if part_ceiling is null or part_spent+total>part_ceiling then raise exception 'La valoración supera el importe asignado a esta partida.';end if;
   end if;
   select coalesce(sum(e.amount),0) into allocated from public.elite_work_economic_entries e where e.user_id=uid and e.kind='accrual' and e.valuation#>>'{input,assignment_id}'=a.id::text and e.valuation#>>'{snapshot,mode}'='fixed' and not(e.valuation#>>'{input,void}')::boolean and e.id is distinct from prior.id and not exists(select 1 from public.elite_work_economic_entries child where child.user_id=uid and child.kind='accrual' and child.valuation#>>'{input,previous_id}'=e.id::text);
   if ceiling is null or allocated+total>ceiling then raise exception 'La valoración supera el importe pactado vigente. Revisa la distribución o registra un adicional aprobado.';end if;
   s:=jsonb_build_object('mode','fixed','quantity',qty,'price',price,'unit','%','company',a.name,'resource',a.concept_name,'activity',activity_label);
  else
   select count(*),bool_and(coalesce(jsonb_typeof(x->'actual_quantity')='number',false) and coalesce(x->>'concept_unit'=term->>'unit',false) and (x->>'actual_quantity')::numeric between 0 and 999999999.999 and round((x->>'actual_quantity')::numeric,3)=(x->>'actual_quantity')::numeric),sum((x->>'actual_quantity')::numeric),min(x->>'activity_name')
    into n,valid,qty,activity_label from jsonb_array_elements(r.activities) x where jsonb_build_array(case when nullif(x->>'activity_id','') is null then 'm' else 'g' end,coalesce(nullif(x->>'activity_id',''),x->>'activity_name'),nullif(x->>'contractor_id','')::uuid,nullif(x->>'concept_id','')::uuid)=k;
   if n=0 or valid is distinct from true or qty is null or qty<0 or qty>100000000000 or round(qty,3)<>qty then raise exception 'Registra una cantidad real y una unidad compatible en el parte.';end if;
   price:=(term->>'price')::numeric;total:=round(qty*price,2);
   s:=jsonb_build_object('quantity',qty,'price',price,'unit',term->>'unit','company',a.name,'resource',a.concept_name,'activity',activity_label);
  end if;
  if total>10000000000 then raise exception 'El importe supera el límite permitido.';end if;
 end if;
 if not(i->>'void')::boolean and (i->>'covered')::boolean then
  select * into manual from public.elite_work_economic_entries e where e.id=nullif(i->>'covered_by','')::uuid and e.user_id=uid and e.work_id=new.work_id and e.kind='actual' and e.valuation is null for share;
  -- NEW.activity_id is assigned below; compare the key directly for activity-specific costs.
  if manual.id is null or (k->>0='g' and manual.activity_id is distinct from k->>1) then raise exception 'Selecciona el coste registrado que incluye este importe.';end if;
  select coalesce(sum(e.amount),0) into allocated from public.elite_work_economic_entries e where e.user_id=uid and e.kind='accrual' and (e.valuation#>>'{input,covered}')::boolean and not(e.valuation#>>'{input,void}')::boolean and e.valuation#>>'{input,covered_by}'=manual.id::text and e.id is distinct from prior.id and not exists(select 1 from public.elite_work_economic_entries ch where ch.user_id=uid and ch.kind='accrual' and ch.valuation#>>'{input,previous_id}'=e.id::text);
  if allocated+total>manual.amount then raise exception 'Las valoraciones incluidas superan el importe de ese coste registrado.';end if;
  s:=s||jsonb_build_object('covered_source',to_jsonb(manual));
 elsif not(i->>'void')::boolean and nullif(i->>'covered_by','') is not null then raise exception 'No vincules un coste registrado si este importe es adicional.';end if;
 s:=s||jsonb_build_object('revision',coalesce((prior.valuation#>>'{snapshot,revision}')::integer,0)+1);
 new.valuation:=jsonb_build_object('version',1,'input',i,'snapshot',s);new.amount:=total;new.entry_date:=r.report_date;new.activity_id:=case when k->>0='g' then k->>1 else null end;
 new.source_name:='Partes valorados';new.source_line:=new.id::text;new.created_at:=statement_timestamp();return new;
end $$;

create or replace function public.tc_value_split_report_resource(operation_id uuid,target_report uuid,target_assignment uuid,activity_key jsonb,expected_report timestamptz,expected_assignment timestamptz,terms_id uuid,previous_id uuid,covered boolean,covered_by uuid,cancel_valuation boolean,reason text,fixed_percent numeric default null,activity_cost_basis numeric default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid();input jsonb;r public.elite_work_economic_entries;wid uuid;
begin
 if uid is null or operation_id is null then raise exception 'Inicia sesión para valorar el parte.';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(uid::text,0));
 activity_key:=jsonb_build_array(activity_key->>0,activity_key->>1,(activity_key->>2)::uuid,(activity_key->>3)::uuid);
 if cancel_valuation and fixed_percent is null then
  select (e.valuation#>>'{snapshot,quantity}')::numeric into fixed_percent from public.elite_work_economic_entries e where e.id=previous_id and e.user_id=uid and e.valuation#>>'{snapshot,mode}'='fixed';
 end if;
 input:=jsonb_build_object('report_id',target_report,'assignment_id',target_assignment,'activity_key',activity_key,'expected_report',expected_report,'expected_assignment',expected_assignment,'terms_id',terms_id,'previous_id',previous_id,'covered',covered,'covered_by',covered_by,'void',cancel_valuation,'note',coalesce(btrim(reason),''));
 if fixed_percent is not null then input:=input||jsonb_build_object('fixed_percent',fixed_percent);end if;
 if activity_cost_basis is not null then input:=input||jsonb_build_object('activity_cost_basis',activity_cost_basis);end if;
 select * into r from public.elite_work_economic_entries where id=operation_id and user_id=uid;
 if r.id is not null then if r.kind<>'accrual' or r.valuation->'input' is distinct from input then raise exception 'La operación ya contiene otra valoración.';end if;return to_jsonb(r);end if;
 select work_id into wid from public.elite_daily_reports where id=target_report and user_id=uid;
 if wid is null then raise exception 'El parte no pertenece a tu cuenta.';end if;
 insert into public.elite_work_economic_entries(id,user_id,work_id,kind,amount,source_name,source_line,valuation) values(operation_id,uid,wid,'accrual',0,'Partes valorados',operation_id::text,jsonb_build_object('input',input)) returning * into r;
 return to_jsonb(r);
end $$;
revoke all on function public.tc_value_split_report_resource(uuid,uuid,uuid,jsonb,timestamptz,timestamptz,uuid,uuid,boolean,uuid,boolean,text,numeric,numeric) from public,anon;
grant execute on function public.tc_value_split_report_resource(uuid,uuid,uuid,jsonb,timestamptz,timestamptz,uuid,uuid,boolean,uuid,boolean,text,numeric,numeric) to authenticated;
create or replace function public.tc_cost_sheet_context(target_work uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare w public.elite_works; p jsonb; e text; s text; c text;
begin
 if auth.uid() is null then raise exception 'Inicia sesión.';end if;
 select * into w from public.elite_works where id=target_work and user_id=auth.uid();
 if w.id is null then raise exception 'Obra no disponible.';end if;
 select to_jsonb(t) into p from public.elite_work_plans t where work_id=target_work and user_id=auth.uid();
 select md5(coalesce(jsonb_agg(to_jsonb(t) order by id),'[]')::text) into e from public.elite_work_economic_entries t where work_id=target_work and user_id=auth.uid();
 select md5(coalesce(jsonb_agg(to_jsonb(t) order by id),'[]')::text) into s from public.tc_cost_forecast_snapshots t where work_id=target_work and user_id=auth.uid();
 select md5(coalesce(jsonb_agg(jsonb_build_array(t.id,t.unlinked_at,t.economic_terms) order by t.id),'[]')::text) into c from public.elite_work_contractors t where t.work_id=target_work and t.user_id=auth.uid() and t.economic_terms is not null;
 return jsonb_build_object('contracts',c,'work',w.updated_at,'plan',md5(coalesce(p,'null')::text),'entries',e,'snapshots',s);
end $$;
notify pgrst,'reload schema';
commit;
