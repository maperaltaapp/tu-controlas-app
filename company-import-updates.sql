begin;
-- Preserve the existing create-only endpoint for clients that are already open.
create function public.tc_apply_company_import(batch jsonb,company_kind text,changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare owner uuid:=auth.uid(); item jsonb; company public.elite_contractors%rowtype;
 name_key text; updated jsonb:='[]'; imported jsonb:='{"created":[],"skipped":0}';
 trade_text text; phone_text text; email_text text;
begin
 if owner is null then raise exception 'Inicia sesión antes de importar.';end if;
 if jsonb_typeof(batch) is distinct from 'array' or jsonb_typeof(changes) is distinct from 'array' then
  raise exception 'La importación no es válida.';
 end if;
 if jsonb_array_length(batch)+jsonb_array_length(changes) not between 1 and 250
    or octet_length(changes::text)>400000 then raise exception 'Selecciona entre 1 y 250 filas válidas.';end if;
 if jsonb_array_length(changes)<>(select count(distinct value->>'id') from jsonb_array_elements(changes)) then
  raise exception 'Selecciona una sola actualización por empresa.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('tc.company-import:'||owner::text,0));
 for item in select value from jsonb_array_elements(changes) order by value->>'id' loop
  name_key:=btrim(regexp_replace(translate(lower(btrim(item->>'name')),'áéíóúüñç','aeiouunc'),'[^a-z0-9]+',' ','g'));
  trade_text:=nullif(btrim(item->>'trade'),'');
  phone_text:=nullif(btrim(item->>'phone'),'');
  email_text:=nullif(btrim(item->>'email'),'');
  if coalesce(length(btrim(item->>'name')),0) not between 1 and 160 or coalesce(name_key,'')=''
     or length(trade_text)>240 or length(phone_text)>80 or length(email_text)>254
     or (email_text is not null and email_text !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$')
     or (trade_text is null and phone_text is null and email_text is null) then
   raise exception 'Hay una actualización con datos no válidos.';
  end if;
  update public.elite_contractors c set
   trade=coalesce(trade_text,c.trade),phone=coalesce(phone_text,c.phone),email=coalesce(email_text,c.email)
  where c.id=(item->>'id')::uuid and c.user_id=owner and c.archived_at is null
    and c.updated_at=(item->>'expected_updated_at')::timestamptz
    and btrim(regexp_replace(translate(lower(c.name),'áéíóúüñç','aeiouunc'),'[^a-z0-9]+',' ','g'))=name_key
    and 1=(select count(*) from public.elite_contractors match where match.user_id=owner and
        btrim(regexp_replace(translate(lower(match.name),'áéíóúüñç','aeiouunc'),'[^a-z0-9]+',' ','g'))=name_key)
  returning c.* into company;
  if not found then raise exception 'Una empresa cambió o la coincidencia dejó de ser única. Actualiza el registro y vuelve a revisar el archivo.';end if;
  updated:=updated||jsonb_build_array(to_jsonb(company));
 end loop;
 if jsonb_array_length(batch)>0 then imported:=public.tc_import_companies(batch,company_kind);end if;
 return imported||jsonb_build_object('updated',updated);
end $$;
revoke all on function public.tc_apply_company_import(jsonb,text,jsonb) from public,anon;
grant execute on function public.tc_apply_company_import(jsonb,text,jsonb) to authenticated;
commit;
