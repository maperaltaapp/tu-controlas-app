-- Candidate: local QA first. Adds one invoker RPC, no data/schema rewrite.
begin;
do $$
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_save_contract_resource(uuid,uuid,timestamptz,jsonb,jsonb)')) is distinct from '8bed879c44006057cfa068edc6e8f90c'
  or (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.tc_check_assignment_terms()')) is distinct from 'd2ea55b786088337ed9607a8990929d6'
  or not coalesce((select relrowsecurity from pg_class where oid='public.elite_work_contractors'::regclass),false)
  or not coalesce((select relrowsecurity from pg_class where oid='public.elite_contractors'::regclass),false)
 then raise exception 'Cambió la base de tarifas. No se instaló ningún cambio.';end if;
end $$;
create function public.tc_import_company_tariffs(
 p_work uuid,p_company uuid,p_anchor uuid,p_anchor_revision timestamptz,p_company_revision timestamptz,p_rows jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 actor uuid := (select auth.uid());
 company public.elite_contractors%rowtype;
 a public.elite_work_contractors%rowtype;
 contract_anchor public.elite_work_contractors%rowtype;
 item jsonb; resource jsonb; term jsonb;
 key text; seen text[] := array[]::text[]; ids text[] := array[]::text[];
 associated jsonb; catalog_entry jsonb; matches int;
 initial_count int := 0;
 stored jsonb; out_rows jsonb := '[]'::jsonb;
begin
 if actor is null or p_anchor_revision is null or p_company_revision is null or jsonb_typeof(p_rows) is distinct from 'array' then
  raise exception 'Revisa la empresa, la obra y las tarifas.';
 end if;
 if jsonb_array_length(p_rows) not between 1 and 40 or octet_length(p_rows::text)>90000 then
  raise exception 'Selecciona entre 1 y 40 tarifas por importación.';
 end if;
 select * into company from public.elite_contractors c
 where c.id=p_company and c.user_id=actor and c.archived_at is null for update;
 if not found then raise exception 'La empresa no está disponible.';end if;
 select * into contract_anchor from public.elite_work_contractors s
 where s.id=p_anchor and s.user_id=actor and s.work_id=p_work and s.contractor_id=p_company
 and s.activity_id is null and s.concept_id is null and s.unlinked_at is null
 and exists(select 1 from public.elite_works w where w.id=p_work and w.user_id=actor and w.archived_at is null) for update;
 if not found then raise exception 'La asignación general no está disponible.';end if;
 -- Nothing is persisted until the complete request has been validated.
 for item in select value from jsonb_array_elements(p_rows) loop
  resource:=item->'resource';term:=item->'term';
  if jsonb_typeof(item) is distinct from 'object' or jsonb_typeof(resource) is distinct from 'object'
    or jsonb_typeof(term) is distinct from 'object'
    or coalesce(resource->>'kind','') not in ('machine','service','supply','labor')
    or coalesce(resource->>'unit','') not in ('h','día','servicio','ud','m³','kg','m²','ml','t','jornal')
    or length(btrim(coalesce(resource->>'name',''))) not between 1 and 120
    or term->>'mode' is distinct from 'unit' or term->>'unit' is distinct from resource->>'unit'
    or coalesce(term->>'id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' then
   raise exception 'Hay una tarifa o recurso que no es válido.';
  end if;
  key:=(resource->>'kind')||':'||translate(lower(regexp_replace(btrim(resource->>'name'),'[[:space:]]+',' ','g')),'áéíóúüñ','aeiouun');
  if key=any(seen) or (term->>'id')=any(ids) then raise exception 'La importación incluye filas repetidas.';end if;
  seen:=array_append(seen,key);ids:=array_append(ids,term->>'id');
  -- Match the complete normalized identity, including colons in names.
  select count(*),coalesce(jsonb_agg(entry),'[]') into matches,associated
  from jsonb_array_elements(coalesce(company.catalog,'[]')) entry
  where (entry->>'kind')||':'||translate(lower(regexp_replace(btrim(entry->>'name'),'[[:space:]]+',' ','g')),'áéíóúüñ','aeiouun')=key;
  if matches>1 then raise exception 'El recurso tiene nombres repetidos en la empresa.';end if;
  catalog_entry:=associated->0;
  if catalog_entry is not null and (catalog_entry->'active' is distinct from 'true'::jsonb or catalog_entry->>'unit' is distinct from resource->>'unit') then
   raise exception 'Hay un recurso retirado o con otra unidad.';
  end if;
  select count(*),coalesce(jsonb_agg(to_jsonb(existing_row)), '[]') into matches,associated
  from public.elite_work_contractors existing_row
  where existing_row.user_id=actor and existing_row.work_id=p_work and existing_row.contractor_id=p_company and existing_row.activity_id is null and existing_row.unlinked_at is null
   and existing_row.concept_id=(catalog_entry->>'id')::uuid;
  if matches>1 then raise exception 'Hay más de una asignación para el mismo recurso.';end if;
  if matches=1 and exists(select 1 from jsonb_array_elements(coalesce(nullif(associated->0->'economic_terms','null'::jsonb),'[]'::jsonb)) x where x=term) then
   initial_count:=initial_count+1;
   out_rows:=out_rows||jsonb_build_array(associated->0);
  elsif matches=1 then
   if associated->0->>'id' is distinct from item->>'assignment'
    or (associated->0->>'updated_at')::timestamptz is distinct from (item->>'expected')::timestamptz then
    raise exception 'Una tarifa cambió. Vuelve a revisar la hoja.';
   end if;
  elsif coalesce(item->>'assignment','')<>'' or coalesce(item->>'expected','')<>'' then
   raise exception 'Una asignación cambió. Vuelve a revisar la hoja.';
  end if;
 end loop;
 if initial_count=jsonb_array_length(p_rows) then return jsonb_build_object('assignments',out_rows,'company',to_jsonb(company));end if;
 if initial_count<>0 or company.updated_at is distinct from p_company_revision or contract_anchor.updated_at is distinct from p_anchor_revision then
  raise exception 'Cambió el tarifario. Vuelve a revisar la hoja.';
 end if;
 for item in select value from jsonb_array_elements(p_rows) loop
  resource:=item->'resource';term:=item->'term';
  if coalesce(item->>'assignment','')='' then
   stored:=public.tc_save_contract_resource(p_work,p_anchor,p_anchor_revision,resource,term);
   out_rows:=out_rows||jsonb_build_array(stored->'assignment');
  else
   update public.elite_work_contractors x set economic_terms=coalesce(x.economic_terms,'[]')||jsonb_build_array(term)
   where x.id=(item->>'assignment')::uuid and x.user_id=actor and x.work_id=p_work and x.contractor_id=p_company
    and x.unlinked_at is null and x.activity_id is null and x.concept_unit=resource->>'unit'
    and x.updated_at=(item->>'expected')::timestamptz returning x.* into a;
   if not found then raise exception 'Una tarifa cambió. Vuelve a revisar la hoja.';end if;
   out_rows:=out_rows||jsonb_build_array(to_jsonb(a));
  end if;
 end loop;
 select * into company from public.elite_contractors c where c.id=p_company and c.user_id=actor;
 return jsonb_build_object('assignments',out_rows,'company',to_jsonb(company));
end $$;
revoke all on function public.tc_import_company_tariffs(uuid,uuid,uuid,timestamptz,timestamptz,jsonb) from public,anon,authenticated;
grant execute on function public.tc_import_company_tariffs(uuid,uuid,uuid,timestamptz,timestamptz,jsonb) to authenticated;
commit;
