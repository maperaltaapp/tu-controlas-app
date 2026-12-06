begin;
-- Stored on the unique assignment, so the existing owner export and restore include it.
alter table public.elite_work_contractors add column if not exists economic_terms jsonb;
create or replace function elite_private.tc_check_assignment_terms()
returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb;previous jsonb;count_old integer;price numeric;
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
 if new.economic_terms is null then return new;end if;
 if jsonb_typeof(new.economic_terms) is distinct from 'array' or jsonb_array_length(new.economic_terms) not between 1 and 50 or octet_length(new.economic_terms::text)>60000 then
  raise exception 'Las condiciones admiten de 1 a 50 revisiones.';
 end if;
 for item in select value from jsonb_array_elements(new.economic_terms) loop
  if jsonb_typeof(item) is distinct from 'object' or exists(select 1 from jsonb_object_keys(item) k where k not in ('id','mode','unit','price','valid_from','reference','note'))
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
 end loop;
 if jsonb_array_length(new.economic_terms)<>(select count(distinct value->>'id') from jsonb_array_elements(new.economic_terms)) then raise exception 'Hay revisiones repetidas.';end if;
 return new;
end $$;
revoke all on function elite_private.tc_check_assignment_terms() from public,anon,authenticated;
create trigger zz_tc_assignment_terms before insert or update on public.elite_work_contractors for each row execute function elite_private.tc_check_assignment_terms();
notify pgrst,'reload schema';
commit;
