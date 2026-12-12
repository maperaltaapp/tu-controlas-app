-- BETA-F8: candidate, not an automatic migration. Empty gate by default.

begin;

-- Abort atomically if the target is not the schema tested by this proposal.
do $preflight$
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.daily_activity_guard()')) is distinct from '549ee3058de6cb0b0b562c7d37ceaa72'
 or (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.tc_lock_assignment_review_sources()')) is distinct from 'c96c7f42a96136e0f1fe168a748ec1c2'
 or to_regclass('elite_private.tc_restore_context_v3') is null
 or to_regprocedure('auth.jwt()') is null or to_regprocedure('auth.uid()') is null
 or (select count(*) from pg_attribute where attrelid=to_regclass('auth.sessions') and attname in ('id','user_id') and atttypid='uuid'::regtype)<>2
 or not exists(select from pg_attribute where attrelid=to_regclass('auth.sessions') and attname='not_after' and atttypid='timestamptz'::regtype)
 or to_regclass('elite_private.tc_work_restore_v1_beta') is not null then
  raise exception 'La estructura activa no coincide con la candidata. No se instaló nada.';
 end if;
 if (select count(*) from pg_trigger where tgname='aa_tc_review_lock' and tgenabled='O'
   and tgrelid in (to_regclass('public.elite_contractors'),to_regclass('public.elite_holiday_calendars')))<>2 then
  raise exception 'Falta el bloqueo concurrente de dependencias.';
 end if;
end
$preflight$;

-- Local validation draft only. No RPC, grants, or database writes.
-- Checks the exact already-selected set before testing any import of work rows.

create function elite_private.tc_check_work_restore_envelope_v1_private(target_owner uuid,target_work uuid,selected jsonb)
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
revoke all on function elite_private.tc_check_work_restore_envelope_v1_private(uuid,uuid,jsonb) from public,anon,authenticated;

-- Local lab. Independent checks for references serialized inside work JSON.

create function elite_private.tc_check_work_restore_references_v1_private(selected jsonb)
returns void language plpgsql security invoker set search_path='' as $lab$
begin
 if exists(
  select from jsonb_array_elements(selected->'elite_work_plans') p
  cross join lateral jsonb_array_elements(p->'phases') a
  where nullif(a->>'task_id','') is not null and not exists(
   select from jsonb_array_elements(selected->'elite_tasks') t where t->>'id'=a->>'task_id'
  )
 ) then raise exception 'Falta una tarea vinculada al Gantt.';end if;
 if exists(
  with phases as (
   select a->>'id' id from jsonb_array_elements(selected->'elite_work_plans') p cross join lateral jsonb_array_elements(p->'phases') a
   union
   select a->>'id' id from jsonb_array_elements(selected->'elite_plan_versions') p cross join lateral jsonb_array_elements(p->'snapshot'->'phases') a
  )
  select from jsonb_array_elements(selected->'elite_daily_reports') r
  cross join lateral jsonb_array_elements(coalesce(nullif(r->'activities','null'::jsonb),'[]')) a
  where nullif(a->>'activity_id','') is not null and not exists(select from phases p where p.id=a->>'activity_id')
 ) then raise exception 'Falta una actividad actual o histórica de un parte.';end if;
 if exists(select from jsonb_array_elements(selected->'elite_incidents') i
  where nullif(i->>'report_id','') is not null and not exists(
   select from jsonb_array_elements(selected->'elite_daily_reports') r where r->>'id'=i->>'report_id'
  )
 ) then raise exception 'Falta el parte vinculado a una incidencia.';end if;
 if exists(
  with entries as (select r row from jsonb_array_elements(selected->'elite_work_economic_entries') r),
  items as (select row,row->'valuation'->'input' data from entries where row->>'kind'='accrual')
  select from items v where jsonb_typeof(v.data) is distinct from 'object'
    or not exists(select from jsonb_array_elements(selected->'elite_daily_reports') r where r->>'id'=v.data->>'report_id')
    or not exists(
     select from jsonb_array_elements(selected->'elite_work_contractors') a
     cross join lateral jsonb_array_elements(coalesce(nullif(a->'economic_terms','null'::jsonb),'[]')) t
     where a->>'id'=v.data->>'assignment_id' and t->>'id'=v.data->>'terms_id'
    )
    or (nullif(v.data->>'covered_by','') is not null and not exists(
      select from entries c where c.row->>'id'=v.data->>'covered_by' and c.row->>'kind'='actual' and
       (c.row->'valuation' is null or c.row->'valuation'='null'::jsonb)
    ))
    or (v.data->'covered'='true'::jsonb and v.data->'void' is distinct from 'true'::jsonb and nullif(v.data->>'covered_by','') is null)
    or (nullif(v.data->>'previous_id','') is not null and not exists(
      select from items old where old.row->>'id'=v.data->>'previous_id'
       and old.data->>'report_id'=v.data->>'report_id'
       and old.data->'activity_key'=v.data->'activity_key'
    ))
 ) then raise exception 'Falta una referencia de valoración, tarifa o coste real.';end if;
 if exists(
  with recursive edges as (
   select r->>'id' id,nullif(r->'valuation'->'input'->>'previous_id','') prev
   from jsonb_array_elements(selected->'elite_work_economic_entries') r where r->>'kind'='accrual'
  ), chain(next_id,visited,cycle) as (
   select e.prev,array[e.id],false from edges e where e.prev is not null
   union all select e.prev,c.visited||e.id,e.id=any(c.visited)
   from chain c join edges e on e.id=c.next_id where not c.cycle
  ) select from chain where cycle
  union all select from edges where prev is not null group by prev having count(*)>1
 ) then raise exception 'La valoración contiene un ciclo o revisiones bifurcadas.';end if;
end
$lab$;
revoke all on function elite_private.tc_check_work_restore_references_v1_private(jsonb) from public,anon,authenticated;

-- Disposable integration candidate. Private invoker functions; no RPC or grants.
-- Exact stable row identifiers are kept. History/version identity numbers are
-- storage keys, regenerated without touching the old sequence or existing rows.

create function elite_private.tc_check_imported_work_row_v1_private(relation_name text, original jsonb, saved jsonb)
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
revoke all on function elite_private.tc_check_imported_work_row_v1_private(text,jsonb,jsonb) from public,anon,authenticated;

create function elite_private.tc_recover_work_transaction_v1_private(target_work uuid,selected jsonb,companies jsonb,calendar jsonb)
returns integer language plpgsql security invoker set search_path='' as $lab$
declare
 owner_id uuid:=auth.uid(); total integer; done integer:=0;
 ordered constant text[]:=array['elite_works','elite_work_contractors','elite_tasks','elite_work_plans',
 'elite_plan_versions','elite_plan_exceptions','elite_work_checklist_items','elite_daily_reports','elite_incidents',
 'elite_contract_plan_versions','elite_contract_plan_drafts','tc_cost_forecast_snapshots','elite_work_economic_entries','elite_history','tc_certification_checkpoints'];
 relation_name text; key_name text; cols text; pending jsonb; deferred_rows jsonb; item jsonb; save_row jsonb; saved_id text;
 records jsonb:='[]'; stamp bigint; stage_count integer; spec jsonb;
begin
 total:=elite_private.tc_check_work_restore_envelope_v1_private(owner_id,target_work,selected);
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
    perform elite_private.tc_check_imported_work_row_v1_private(relation_name,item,save_row);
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
  perform elite_private.tc_check_imported_work_row_v1_private(spec->>'table',spec->'input',save_row);
 end loop;
 if done<>total then raise exception 'No coinciden los totales del expediente.';end if;
 delete from elite_private.tc_restore_context_v3 c where c.txid=stamp and c.backend_pid=pg_backend_pid() and c.user_id=owner_id;
 return done;
end
$lab$;
revoke all on function elite_private.tc_recover_work_transaction_v1_private(uuid,jsonb,jsonb,jsonb) from public,anon,authenticated;

-- Local lab. Atomic verification record; no public endpoint or EXECUTE grant.

create table elite_private.tc_work_restore_v1_result (
 owner_id uuid not null,work_id uuid not null,digest text not null,
 source_sha256 text not null,session_ref text not null,review_ref text not null,
 records integer not null check(records>0),
 created_at timestamptz not null default now(),
 check(digest~'^[a-f0-9]{64}$' and source_sha256~'^[a-f0-9]{64}$'),
 primary key(owner_id,work_id,digest)
);
revoke all on elite_private.tc_work_restore_v1_result from public,anon,authenticated;
create function elite_private.tc_work_restore_receipt_v1_private(target_work uuid,target_digest text,session_key text,review_key text)
returns jsonb language sql stable security invoker set search_path='' as $lab$
 select jsonb_build_object('protocol','tc-one-work-v1','state','committed','owner_id',owner_id,
 'work_id',work_id,'digest',digest,'source_sha256',source_sha256,'session_ref',session_ref,'review_ref',review_ref,'records',records)
 from elite_private.tc_work_restore_v1_result
 where owner_id=(select auth.uid()) and work_id=target_work and digest=target_digest
  and session_ref=session_key and review_ref=review_key
$lab$;
revoke all on function elite_private.tc_work_restore_receipt_v1_private(uuid,text,text,text) from public,anon,authenticated;

-- The fixture's transport authenticates the session and checks the reviewed
-- digest before this private step. This function is not itself an RPC.
create function elite_private.tc_commit_work_restore_v1_private(raw_body text,target_digest text,target_work uuid,
 session_key text,review_key text,expected_companies jsonb,expected_calendar jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare uid uuid:=auth.uid(); payload jsonb; out jsonb; n integer;
begin
 if uid is null or target_work is null or raw_body is null or octet_length(raw_body)>5242880
  or nullif(session_key,'') is null or nullif(review_key,'') is null or length(session_key)>180 or length(review_key)>180
  or encode(sha256(convert_to(raw_body,'UTF8')),'hex') is distinct from target_digest then
  raise exception 'La confirmación no corresponde al expediente.';
 end if;
 payload:=raw_body::jsonb;
 if jsonb_typeof(payload) is distinct from 'object' or payload->>'protocol' is distinct from 'tc-one-work-v1' or
    payload->>'owner_id' is distinct from uid::text or payload->>'work_id' is distinct from target_work::text or
    (payload->>'source_sha256'~'^[a-f0-9]{64}$') is distinct from true then
  raise exception 'El expediente no corresponde a esta obra.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 out:=elite_private.tc_work_restore_receipt_v1_private(target_work,target_digest,session_key,review_key);
 if out is not null then return out;end if;
 n:=elite_private.tc_recover_work_transaction_v1_private(target_work,payload->'tables',expected_companies,expected_calendar);
 insert into elite_private.tc_work_restore_v1_result(owner_id,work_id,digest,source_sha256,session_ref,review_ref,records)
 values(uid,target_work,target_digest,payload->>'source_sha256',session_key,review_key,n);
 return elite_private.tc_work_restore_receipt_v1_private(target_work,target_digest,session_key,review_key);
end
$lab$;
revoke all on function elite_private.tc_commit_work_restore_v1_private(text,text,uuid,text,text,jsonb,jsonb) from public,anon,authenticated;

-- Disposable lab contract. The database functions remain private and ungranted.

create table elite_private.tc_work_restore_v1_review (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, session_id uuid not null,
 work_id uuid not null, source_sha256 text not null, digest text not null, records integer not null check(records between 1 and 2000),
 expires_at timestamptz not null, confirmed_at timestamptz,
 check(digest~'^[a-f0-9]{64}$' and source_sha256~'^[a-f0-9]{64}$')
);
revoke all on elite_private.tc_work_restore_v1_review from public,anon,authenticated;

create function elite_private.tc_work_restore_session_v1_private()
returns uuid language plpgsql security invoker set search_path='' as $lab$
declare sid uuid; uid uuid:=auth.uid();
begin
 sid:=nullif(auth.jwt()->>'session_id','')::uuid;
 if uid is null or sid is null then raise exception 'La sesión ya no es válida.';end if;
 -- The fixture exposes only sessions authenticated by its trusted test middleware.
 perform 1 from auth.sessions s where s.id=sid and s.user_id=uid
  and (s.not_after is null or s.not_after>clock_timestamp()) for share;
 if not found then raise exception 'La sesión ya no es válida.';end if;
 return sid;
end
$lab$;
revoke all on function elite_private.tc_work_restore_session_v1_private() from public,anon,authenticated;

create function elite_private.tc_work_restore_body_v1_private(raw_body text,target_work uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare body jsonb;
begin
 if raw_body is null or octet_length(raw_body)>5242880 then raise exception 'El expediente no es válido.';end if;
 body:=raw_body::jsonb;
 if jsonb_typeof(body) is distinct from 'object' or body->>'protocol' is distinct from 'tc-one-work-v1'
  or body->>'owner_id' is distinct from (select auth.uid())::text or body->>'work_id' is distinct from target_work::text
  or (body->>'source_sha256'~'^[a-f0-9]{64}$') is distinct from true
  or exists(select from jsonb_object_keys(body) k where k not in ('protocol','owner_id','work_id','source_sha256','tables','shared')) then
  raise exception 'El expediente no corresponde a esta obra.';
 end if;
 return body;
end
$lab$;
revoke all on function elite_private.tc_work_restore_body_v1_private(text,uuid) from public,anon,authenticated;

create function elite_private.tc_work_restore_dependencies_v1_private(payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare cs jsonb:=payload->'shared'->'companies'; ca jsonb:=payload->'shared'->'calendar';
 uid uuid:=auth.uid(); item jsonb; company jsonb; companies jsonb:='[]'; calendar jsonb:='[]'; used text[]; supplied text[];
begin
 if jsonb_typeof(payload->'shared') is distinct from 'object'
  or exists(select from jsonb_object_keys(payload->'shared') k where k not in ('companies','calendar'))
  or jsonb_typeof(cs) is distinct from 'array' or jsonb_typeof(ca) is distinct from 'array'
  or jsonb_array_length(cs)>100 or jsonb_array_length(ca)>1 then
  raise exception 'Faltan dependencias válidas.';
 end if;
 select coalesce(array_agg(id order by id),'{}') into used from (
  select distinct v#>>'{}' id from (
   select jsonb_path_query(payload->'tables','strict $.**.contractor_id') v
   union all select jsonb_path_query(payload->'tables','strict $.**.company_id') v
   union all select jsonb_path_query(payload->'tables','strict $.**.activity_key[2]') v
  ) t where jsonb_typeof(v)='string' and v#>>'{}'<>''
 ) u;
 select coalesce(array_agg(c->>'id' order by c->>'id'),'{}') into supplied from jsonb_array_elements(cs) c;
 if used is distinct from supplied then raise exception 'No coinciden las empresas vinculadas.';end if;
 for item in select value from jsonb_array_elements(cs) order by value->>'id' loop
  if jsonb_typeof(item) is distinct from 'object'
   or exists(select from jsonb_object_keys(item) k where k not in ('id','updated_at'))
   or nullif(item->>'updated_at','') is null then raise exception 'Falta la revisión de una empresa.';end if;
  select to_jsonb(c) into company from public.elite_contractors c
   where c.user_id=uid and c.id=(item->>'id')::uuid and c.updated_at=(item->>'updated_at')::timestamptz for share;
  if not found then raise exception 'Cambió una empresa del expediente.';end if;
  companies:=companies||jsonb_build_array(company);
 end loop;
 select coalesce(jsonb_agg(to_jsonb(c)),'[]') into calendar
 from (select * from public.elite_holiday_calendars c where c.user_id=uid for share) c;
 if jsonb_array_length(calendar)<>jsonb_array_length(ca) then raise exception 'Cambió el calendario compartido.';end if;
 if jsonb_array_length(calendar)=1 then
  item:=ca->0;
  if jsonb_typeof(item) is distinct from 'object'
   or exists(select from jsonb_object_keys(item) k where k not in ('revision','updated_at'))
   or (item->>'revision')::integer is distinct from (calendar->0->>'revision')::integer
   or (item->>'updated_at')::timestamptz is distinct from (calendar->0->>'updated_at')::timestamptz then
   raise exception 'Cambió el calendario compartido.';
  end if;
 end if;
 return jsonb_build_object('companies',companies,'calendar',calendar);
end
$lab$;
revoke all on function elite_private.tc_work_restore_dependencies_v1_private(jsonb) from public,anon,authenticated;

create function elite_private.tc_prepare_work_restore_v1_private(raw_body text,target_work uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare sid uuid:=elite_private.tc_work_restore_session_v1_private(); uid uuid:=auth.uid(); body jsonb;
 review elite_private.tc_work_restore_v1_review; n integer;
begin
 body:=elite_private.tc_work_restore_body_v1_private(raw_body,target_work);
 n:=elite_private.tc_check_work_restore_envelope_v1_private(uid,target_work,body->'tables');
 perform elite_private.tc_check_work_restore_references_v1_private(body->'tables');
 if n>2000 then raise exception 'El expediente supera los registros de laboratorio.';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select from public.elite_works where id=target_work) then raise exception 'La obra ya está en la cuenta.';end if;
 perform elite_private.tc_work_restore_dependencies_v1_private(body);
 insert into elite_private.tc_work_restore_v1_review(owner_id,session_id,work_id,source_sha256,digest,records,expires_at)
 values(uid,sid,target_work,body->>'source_sha256',encode(sha256(convert_to(raw_body,'UTF8')),'hex'),n,clock_timestamp()+interval '2 minutes')
 returning * into review;
 return jsonb_build_object('protocol','tc-one-work-v1','state','ready','owner_id',uid,'session_ref',sid,'work_id',target_work,
  'source_sha256',review.source_sha256,'digest',review.digest,'records',n,'review_ref',review.id,
  'expires_at',floor(extract(epoch from review.expires_at)*1000)::bigint);
end
$lab$;
revoke all on function elite_private.tc_prepare_work_restore_v1_private(text,uuid) from public,anon,authenticated;

create function elite_private.tc_confirm_work_restore_v1_private(raw_body text,target_work uuid,target_review uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare sid uuid:=elite_private.tc_work_restore_session_v1_private();uid uuid:=auth.uid(); body jsonb; shared jsonb; result jsonb;
 review elite_private.tc_work_restore_v1_review; file_digest text;
begin
 body:=elite_private.tc_work_restore_body_v1_private(raw_body,target_work);
 file_digest:=encode(sha256(convert_to(raw_body,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into review from elite_private.tc_work_restore_v1_review r
  where r.id=target_review and r.owner_id=uid and r.session_id=sid and r.work_id=target_work
    and r.digest=file_digest and r.source_sha256=body->>'source_sha256' for update;
 if not found then raise exception 'La confirmación no corresponde al expediente.';end if;
 if review.confirmed_at is not null then
  result:=elite_private.tc_work_restore_receipt_v1_private(target_work,file_digest,sid::text,review.id::text);
  if result is null then raise exception 'No se pudo comprobar la recuperación.';end if;
  return result;
 end if;
 if review.expires_at<=clock_timestamp() then raise exception 'La comprobación caducó.';end if;
 perform elite_private.tc_check_work_restore_references_v1_private(body->'tables');
 shared:=elite_private.tc_work_restore_dependencies_v1_private(body);
 result:=elite_private.tc_commit_work_restore_v1_private(raw_body,file_digest,target_work,sid::text,review.id::text,shared->'companies',shared->'calendar');
 if (result->>'records')::integer is distinct from review.records then raise exception 'Los registros no coinciden con la comprobación.';end if;
 update elite_private.tc_work_restore_v1_review r set confirmed_at=clock_timestamp() where r.id=review.id;
 return result;
end
$lab$;
revoke all on function elite_private.tc_confirm_work_restore_v1_private(text,uuid,uuid) from public,anon,authenticated;

create function elite_private.tc_get_confirmed_work_restore_v1_private(target_work uuid,target_review uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare sid uuid:=elite_private.tc_work_restore_session_v1_private(); uid uuid:=auth.uid(); review elite_private.tc_work_restore_v1_review;
begin
 select * into review from elite_private.tc_work_restore_v1_review r
  where r.id=target_review and r.owner_id=uid and r.session_id=sid and r.work_id=target_work and r.confirmed_at is not null;
 if not found then return null;end if;
 return elite_private.tc_work_restore_receipt_v1_private(target_work,review.digest,sid::text,review.id::text);
end
$lab$;
revoke all on function elite_private.tc_get_confirmed_work_restore_v1_private(uuid,uuid) from public,anon,authenticated;

-- Local candidate only; not a production migration.
-- Accept restored report rows only inside the existing private, owner-scoped
-- restore transaction. The normal report validation still applies elsewhere.

do $revision$
begin
 if (select md5(prosrc) from pg_catalog.pg_proc where oid=
     pg_catalog.to_regprocedure('elite_private.daily_activity_guard()')) is distinct from
     'd09aac8571947143ec0ebd2b1ba5a0b5' then
  raise exception 'La versión instalada del control de partes no coincide.';
 end if;
 if pg_catalog.to_regclass('elite_private.tc_restore_context_v3') is null then
  raise exception 'No existe el contexto privado de recuperación.';
 end if;
end
$revision$;
create or replace function elite_private.daily_activity_guard() returns trigger
language plpgsql security definer set search_path='' as $function$
begin
 if current_setting('elite.daily_report_sync',true) is distinct from 'on' and
  (new.format_version=2 or new.activities<>'[]'::jsonb or (tg_op='UPDATE' and (old.format_version=2 or new.activities is distinct from old.activities))) then
  if tg_op='INSERT' and new.user_id=(select auth.uid()) and exists(
   select 1 from elite_private.tc_restore_context_v3 c
    where c.user_id=new.user_id and c.txid=pg_catalog.txid_current()
      and c.backend_pid=pg_catalog.pg_backend_pid()
  ) then return new; end if;
  raise exception 'Guarda el parte y su avance mediante la operación conjunta';
 end if;
 return new;
end $function$;
revoke all on function elite_private.daily_activity_guard() from public,anon,authenticated;

-- API surface only; never grant direct access to private routines or data.
create table elite_private.tc_work_restore_v1_beta (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
 );
insert into elite_private.tc_work_restore_v1_beta default values;
alter table elite_private.tc_work_restore_v1_beta enable row level security;
revoke all on elite_private.tc_work_restore_v1_beta from public,anon,authenticated;
alter table elite_private.tc_work_restore_v1_review enable row level security;
alter table elite_private.tc_work_restore_v1_result enable row level security;
revoke all on elite_private.tc_work_restore_v1_review,elite_private.tc_work_restore_v1_result from public,anon,authenticated;

create function elite_private.tc_work_restore_gate_v1_private()
returns uuid language plpgsql security invoker set search_path='' as $gate$
declare id uuid:=elite_private.tc_work_restore_session_v1_private();
begin
 if coalesce(auth.jwt()->>'is_anonymous','false')<>'false' then raise exception 'La recuperación no está activa.';end if;
 perform 1 from elite_private.tc_work_restore_v1_beta b where b.singleton and b.enabled for share;
 if not found then raise exception 'La recuperación no está activa.';end if;
 return id;
end
$gate$;
revoke all on function elite_private.tc_work_restore_gate_v1_private() from public,anon,authenticated;

create function public.tc_work_restore_v1_capability()
returns jsonb language plpgsql security definer set search_path='' as $cap$
declare sid uuid;
begin
 if (select auth.uid()) is null or not exists(select from elite_private.tc_work_restore_v1_beta b where b.singleton and b.enabled)
  then return jsonb_build_object('state','disabled');end if;
 begin sid:=elite_private.tc_work_restore_gate_v1_private();
 exception when raise_exception or invalid_text_representation then return jsonb_build_object('state','disabled');end;
 return jsonb_build_object('protocol','tc-one-work-v1','release','beta-f8-work-restore.2','state','enabled','owner_id',auth.uid(),'session_ref',sid,
  'expires_at',floor(extract(epoch from (clock_timestamp()+interval '2 minutes'))*1000)::bigint);
end
$cap$;
create function public.tc_work_restore_v1_prepare(raw_body text,target_work uuid)
returns jsonb language plpgsql security definer set search_path='' as $prepare$
begin
 perform elite_private.tc_work_restore_gate_v1_private();
 return elite_private.tc_prepare_work_restore_v1_private(raw_body,target_work);
end
$prepare$;
create function public.tc_work_restore_v1_confirm(raw_body text,target_work uuid,target_review uuid)
returns jsonb language plpgsql security definer set search_path='' as $confirm$
begin
 perform elite_private.tc_work_restore_gate_v1_private();
 return elite_private.tc_confirm_work_restore_v1_private(raw_body,target_work,target_review);
end
$confirm$;
create function public.tc_work_restore_v1_receipt(target_work uuid,target_review uuid)
returns jsonb language plpgsql security definer set search_path='' as $receipt$
begin
 -- A previously sent operation can still be checked after the gate is disabled.
 if coalesce(auth.jwt()->>'is_anonymous','false')<>'false' then return null;end if;
 return elite_private.tc_get_confirmed_work_restore_v1_private(target_work,target_review);
end
$receipt$;
revoke all on function public.tc_work_restore_v1_capability(),public.tc_work_restore_v1_prepare(text,uuid),
 public.tc_work_restore_v1_confirm(text,uuid,uuid),public.tc_work_restore_v1_receipt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tc_work_restore_v1_capability(),public.tc_work_restore_v1_prepare(text,uuid),
 public.tc_work_restore_v1_confirm(text,uuid,uuid),public.tc_work_restore_v1_receipt(uuid,uuid) to authenticated;

notify pgrst, 'reload schema';

commit;

