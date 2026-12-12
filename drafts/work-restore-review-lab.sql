-- Disposable lab contract. The database functions remain private and ungranted.
begin;
create table elite_private.tc_lab_work_restore_reviews (
 id uuid primary key default gen_random_uuid(), owner_id uuid not null, session_id uuid not null,
 work_id uuid not null, source_sha256 text not null, digest text not null, records integer not null check(records between 1 and 2000),
 expires_at timestamptz not null, confirmed_at timestamptz,
 check(digest~'^[a-f0-9]{64}$' and source_sha256~'^[a-f0-9]{64}$')
);
revoke all on elite_private.tc_lab_work_restore_reviews from public,anon,authenticated;

create function elite_private.tc_work_restore_session_lab()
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
revoke all on function elite_private.tc_work_restore_session_lab() from public,anon,authenticated;

create function elite_private.tc_work_restore_body_lab(raw_body text,target_work uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare body jsonb;
begin
 if raw_body is null or octet_length(raw_body)>5242880 then raise exception 'El expediente no es válido.';end if;
 body:=raw_body::jsonb;
 if jsonb_typeof(body) is distinct from 'object' or body->>'protocol' is distinct from 'tc-one-work-qalab-v1'
  or body->>'owner_id' is distinct from (select auth.uid())::text or body->>'work_id' is distinct from target_work::text
  or (body->>'source_sha256'~'^[a-f0-9]{64}$') is distinct from true
  or exists(select from jsonb_object_keys(body) k where k not in ('protocol','owner_id','work_id','source_sha256','tables','shared')) then
  raise exception 'El expediente no corresponde a esta obra.';
 end if;
 return body;
end
$lab$;
revoke all on function elite_private.tc_work_restore_body_lab(text,uuid) from public,anon,authenticated;

create function elite_private.tc_work_restore_dependencies_lab(payload jsonb)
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
revoke all on function elite_private.tc_work_restore_dependencies_lab(jsonb) from public,anon,authenticated;

create function elite_private.tc_prepare_work_restore_lab(raw_body text,target_work uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare sid uuid:=elite_private.tc_work_restore_session_lab(); uid uuid:=auth.uid(); body jsonb;
 review elite_private.tc_lab_work_restore_reviews; n integer;
begin
 body:=elite_private.tc_work_restore_body_lab(raw_body,target_work);
 n:=elite_private.tc_check_work_restore_envelope_lab(uid,target_work,body->'tables');
 perform elite_private.tc_check_work_restore_references_lab(body->'tables');
 if n>2000 then raise exception 'El expediente supera los registros de laboratorio.';end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select from public.elite_works where id=target_work) then raise exception 'La obra ya está en la cuenta.';end if;
 perform elite_private.tc_work_restore_dependencies_lab(body);
 insert into elite_private.tc_lab_work_restore_reviews(owner_id,session_id,work_id,source_sha256,digest,records,expires_at)
 values(uid,sid,target_work,body->>'source_sha256',encode(sha256(convert_to(raw_body,'UTF8')),'hex'),n,clock_timestamp()+interval '2 minutes')
 returning * into review;
 return jsonb_build_object('protocol','tc-one-work-qalab-v1','state','ready','owner_id',uid,'session_ref',sid,'work_id',target_work,
  'source_sha256',review.source_sha256,'digest',review.digest,'records',n,'review_ref',review.id,
  'expires_at',floor(extract(epoch from review.expires_at)*1000)::bigint);
end
$lab$;
revoke all on function elite_private.tc_prepare_work_restore_lab(text,uuid) from public,anon,authenticated;

create function elite_private.tc_confirm_work_restore_lab(raw_body text,target_work uuid,target_review uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare sid uuid:=elite_private.tc_work_restore_session_lab();uid uuid:=auth.uid(); body jsonb; shared jsonb; result jsonb;
 review elite_private.tc_lab_work_restore_reviews; file_digest text;
begin
 body:=elite_private.tc_work_restore_body_lab(raw_body,target_work);
 file_digest:=encode(sha256(convert_to(raw_body,'UTF8')),'hex');
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 select * into review from elite_private.tc_lab_work_restore_reviews r
  where r.id=target_review and r.owner_id=uid and r.session_id=sid and r.work_id=target_work
    and r.digest=file_digest and r.source_sha256=body->>'source_sha256' for update;
 if not found then raise exception 'La confirmación no corresponde al expediente.';end if;
 if review.confirmed_at is not null then
  result:=elite_private.tc_work_restore_receipt_lab(target_work,file_digest,sid::text,review.id::text);
  if result is null then raise exception 'No se pudo comprobar la recuperación.';end if;
  return result;
 end if;
 if review.expires_at<=clock_timestamp() then raise exception 'La comprobación caducó.';end if;
 perform elite_private.tc_check_work_restore_references_lab(body->'tables');
 shared:=elite_private.tc_work_restore_dependencies_lab(body);
 result:=elite_private.tc_commit_work_restore_lab(raw_body,file_digest,target_work,sid::text,review.id::text,shared->'companies',shared->'calendar');
 if (result->>'records')::integer is distinct from review.records then raise exception 'Los registros no coinciden con la comprobación.';end if;
 update elite_private.tc_lab_work_restore_reviews r set confirmed_at=clock_timestamp() where r.id=review.id;
 return result;
end
$lab$;
revoke all on function elite_private.tc_confirm_work_restore_lab(text,uuid,uuid) from public,anon,authenticated;

create function elite_private.tc_get_confirmed_work_restore_lab(target_work uuid,target_review uuid)
returns jsonb language plpgsql security invoker set search_path='' as $lab$
declare sid uuid:=elite_private.tc_work_restore_session_lab(); uid uuid:=auth.uid(); review elite_private.tc_lab_work_restore_reviews;
begin
 select * into review from elite_private.tc_lab_work_restore_reviews r
  where r.id=target_review and r.owner_id=uid and r.session_id=sid and r.work_id=target_work and r.confirmed_at is not null;
 if not found then return null;end if;
 return elite_private.tc_work_restore_receipt_lab(target_work,review.digest,sid::text,review.id::text);
end
$lab$;
revoke all on function elite_private.tc_get_confirmed_work_restore_lab(uuid,uuid) from public,anon,authenticated;
commit;
