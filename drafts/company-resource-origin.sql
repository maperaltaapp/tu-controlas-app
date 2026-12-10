-- Candidate only. Not applied to the beta.
begin;
create function public.tc_save_contract_resource(
 p_work uuid,p_assignment uuid,p_expected timestamptz,p_resource jsonb,p_term jsonb
) returns jsonb language plpgsql security invoker set search_path='' as $$
declare
 actor uuid := (select auth.uid());
 company_id uuid;
 company public.elite_contractors%rowtype;
 source public.elite_work_contractors%rowtype;
 target public.elite_work_contractors%rowtype;
 matches jsonb;
 resource jsonb;
 resource_id uuid;
 resource_name text;
 resource_kind text;
 resource_unit text;
 existing integer;
begin
 if actor is null or p_expected is null or jsonb_typeof(p_resource) is distinct from 'object'
  or jsonb_typeof(p_term) is distinct from 'object' or jsonb_typeof(p_resource->'name') is distinct from 'string'
  or jsonb_typeof(p_resource->'kind') is distinct from 'string' or jsonb_typeof(p_resource->'unit') is distinct from 'string' then
  raise exception 'Revisa el recurso y el contrato.';
 end if;
 resource_name:=regexp_replace(btrim(p_resource->>'name'),'[[:space:]]+',' ','g');
 resource_kind:=p_resource->>'kind';
 resource_unit:=p_resource->>'unit';
 if length(resource_name) not between 1 and 120 or resource_kind not in ('machine','service','supply','labor')
  or resource_unit not in ('h','día','servicio','ud','m³','kg','m²','ml','t','jornal')
  or (p_term->>'mode'='unit' and p_term->>'unit' is distinct from resource_unit)
  or coalesce(p_term->>'mode','') not in ('unit','fixed') then
  raise exception 'Indica nombre, tipo y unidad de recurso válidos.';
 end if;
 select a.contractor_id into company_id from public.elite_work_contractors a
 where a.id=p_assignment and a.work_id=p_work and a.user_id=actor;
 -- Serialize writes for the same catalog; scope every read/write to the caller.
 select c.* into company from public.elite_contractors c
 where c.id=company_id and c.user_id=actor and c.archived_at is null for update;
 if not found then raise exception 'La empresa ya no está disponible.';end if;
 select a.* into source from public.elite_work_contractors a
 where a.id=p_assignment and a.work_id=p_work and a.user_id=actor and a.contractor_id=company.id
 and a.updated_at=p_expected and a.unlinked_at is null and a.concept_id is null and a.activity_id is null
 and exists(select 1 from public.elite_works w where w.id=p_work and w.user_id=actor and w.archived_at is null)
 for update;
 if not found then raise exception 'La asignación cambió. Vuelve a abrirla.';end if;
 select coalesce(jsonb_agg(entry),'[]') into matches
 from jsonb_array_elements(coalesce(company.catalog,'[]')) entry
 where entry->>'kind'=resource_kind
 and translate(lower(regexp_replace(btrim(entry->>'name'),'[[:space:]]+',' ','g')),'áéíóúüñ','aeiouun')
   =translate(lower(resource_name),'áéíóúüñ','aeiouun');
 if jsonb_array_length(matches)>1 then raise exception 'Revisa el recurso duplicado en el catálogo.';end if;
 resource:=matches->0;
 if resource is not null then
  if resource->'active' is distinct from 'true'::jsonb or resource->>'unit' is distinct from resource_unit then
   raise exception 'El recurso ya existe con otra unidad o está retirado.';
  end if;
 else
  resource:=jsonb_build_object('id',gen_random_uuid(),'name',resource_name,'kind',resource_kind,'unit',resource_unit,'active',true);
  update public.elite_contractors c set catalog=coalesce(c.catalog,'[]')||jsonb_build_array(resource)
   where c.id=company.id and c.user_id=actor returning c.* into company;
 end if;
 resource_id:=(resource->>'id')::uuid;
 select count(*) into existing from public.elite_work_contractors a
 where a.user_id=actor and a.work_id=p_work and a.contractor_id=company.id
 and a.concept_id=resource_id and a.activity_id is null and a.unlinked_at is null;
 if existing>0 then
  select a.* into target from public.elite_work_contractors a
  where a.user_id=actor and a.work_id=p_work and a.contractor_id=company.id and a.concept_id=resource_id
  and a.activity_id is null and a.unlinked_at is null
  and a.economic_terms @> jsonb_build_array(p_term)
  and exists(select 1 from jsonb_array_elements(a.economic_terms) term where term=p_term);
  if existing<>1 or not found then
   raise exception 'Este recurso ya está asignado. Abre sus contratos y tarifas para añadir una revisión.';
  end if;
  return jsonb_build_object('assignment',to_jsonb(target),'company',to_jsonb(company));
 end if;
 -- Preserve the general assignment and its past contracts; this price belongs to the new resource only.
 insert into public.elite_work_contractors (user_id,work_id,contractor_id,name,scope,kind,concept_id,economic_terms)
 values(actor,p_work,company.id,company.name,'',source.kind,resource_id,jsonb_build_array(p_term))
 returning * into target;
 return jsonb_build_object('assignment',to_jsonb(target),'company',to_jsonb(company));
end $$;
revoke all on function public.tc_save_contract_resource(uuid,uuid,timestamptz,jsonb,jsonb) from public,anon,authenticated;
grant execute on function public.tc_save_contract_resource(uuid,uuid,timestamptz,jsonb,jsonb) to authenticated;
commit;
