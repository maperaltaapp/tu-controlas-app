begin;
create function public.tc_import_companies(batch jsonb,company_kind text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare owner uuid:=auth.uid(); item jsonb; company public.elite_contractors%rowtype;
 name_text text; name_key text; created jsonb:='[]'; skipped integer:=0;
begin
 if owner is null then raise exception 'Inicia sesión antes de importar.'; end if;
 if jsonb_typeof(batch) is distinct from 'array' or jsonb_array_length(batch) not between 1 and 250
    or octet_length(batch::text)>400000 then raise exception 'Selecciona entre 1 y 250 filas válidas.';end if;
 if company_kind is null or company_kind not in ('supplier','subcontractor') then
  raise exception 'Selecciona cómo registrar las nuevas empresas.';
 end if;
 -- Serialize imports within the same account. Existing names, including archived
 -- records, are never updated or reactivated by importing.
 perform pg_advisory_xact_lock(hashtextextended('tc.company-import:'||owner::text,0));
 for item in select value from jsonb_array_elements(batch) loop
  name_text:=btrim(item->>'name');
  if coalesce(length(name_text),0) not between 1 and 160
     or length(coalesce(item->>'trade',''))>240
     or length(coalesce(item->>'phone',''))>80 or length(coalesce(item->>'email',''))>254
     or (coalesce(btrim(item->>'email'),'')<>'' and btrim(item->>'email') !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then
   raise exception 'Hay una fila con nombre o contacto no válido.';
  end if;
  name_key:=btrim(regexp_replace(translate(lower(name_text),'áéíóúüñç','aeiouunc'),'[^a-z0-9]+',' ','g'));
  if name_key='' then raise exception 'Hay una fila sin nombre válido.';end if;
  if exists(select 1 from public.elite_contractors c where c.user_id=owner and
   btrim(regexp_replace(translate(lower(c.name),'áéíóúüñç','aeiouunc'),'[^a-z0-9]+',' ','g'))=name_key) then
   skipped:=skipped+1;continue;
  end if;
  insert into public.elite_contractors(user_id,name,kind,trade,phone,email,capacity)
  values(owner,name_text,company_kind,btrim(coalesce(item->>'trade','')),btrim(coalesce(item->>'phone','')),
    btrim(coalesce(item->>'email','')),1) returning * into company;
  created:=created||jsonb_build_array(to_jsonb(company));
 end loop;
 return jsonb_build_object('created',created,'skipped',skipped);
end $$;
revoke all on function public.tc_import_companies(jsonb,text) from public,anon;
grant execute on function public.tc_import_companies(jsonb,text) to authenticated;
commit;
