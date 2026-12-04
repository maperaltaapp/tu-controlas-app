begin;
-- Nullable for recovery of older owner archives that predate the catalog.
alter table public.elite_contractors add column if not exists catalog jsonb default '[]'::jsonb;
create or replace function elite_private.tc_check_company_catalog()
returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb;
begin
 if new.catalog is null then return new;end if;
 if jsonb_typeof(new.catalog) is distinct from 'array' then raise exception 'El catálogo no es válido.';end if;
 if jsonb_array_length(new.catalog)>100 or octet_length(new.catalog::text)>65536 then
  raise exception 'El catálogo admite hasta 100 conceptos.';
 end if;
 for item in select value from jsonb_array_elements(new.catalog) loop
  if jsonb_typeof(item) is distinct from 'object' then raise exception 'Concepto no válido.';end if;
  if exists(select 1 from jsonb_object_keys(item) k where k not in ('id','name','kind','unit','active'))
   or coalesce(item->>'id','') !~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
   or jsonb_typeof(item->'name') is distinct from 'string' or length(btrim(item->>'name')) not between 1 and 120
   or coalesce(item->>'kind','') not in ('machine','service','supply','labor')
   or coalesce(item->>'unit','') not in ('h','día','servicio','ud','m³','kg','m²','ml','t','jornal')
   or jsonb_typeof(item->'active') is distinct from 'boolean' then raise exception 'Concepto no válido.';end if;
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
drop trigger if exists zz_tc_check_company_catalog on public.elite_contractors;
create trigger zz_tc_check_company_catalog before insert or update of catalog on public.elite_contractors
 for each row execute function elite_private.tc_check_company_catalog();
commit;
