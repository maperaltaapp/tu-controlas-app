begin;
alter table public.elite_work_contractors
 add column concept_id uuid,
 add column concept_name text,
 add column concept_unit text,
 add column planned_quantity numeric,
 add column planned_end date,
 add constraint elite_work_contractor_resource_values check (
   (concept_id is null and concept_name is null and concept_unit is null and planned_quantity is null and planned_end is null)
   or (concept_id is not null and length(btrim(coalesce(concept_name,''))) between 1 and 120
       and concept_unit is not null
       and (planned_quantity is null or (planned_quantity between 0.001 and 999999999.999 and planned_quantity=round(planned_quantity,3)))
       and (planned_end is null or (entry_date is not null and planned_end>=entry_date and planned_end<='2100-12-31'::date)))
 );
create function elite_private.tc_check_assigned_concept()
returns trigger language plpgsql security invoker set search_path='' as $$
declare item jsonb;
begin
 if new.concept_id is null then
  new.concept_name:=null;
  new.concept_unit:=null;
  return new;
 end if;
 -- A restored historical assignment can refer to a concept since retired or renamed.
 if current_user not in ('authenticated','anon','service_role') then
  if pg_catalog.to_regclass('elite_private.tc_restore_context_v3') is not null then
   if exists(select 1 from elite_private.tc_restore_context_v3 c
    where c.txid=pg_catalog.txid_current_if_assigned() and c.backend_pid=pg_catalog.pg_backend_pid()
      and c.user_id=new.user_id and new.user_id=(select auth.uid())) then return new;end if;
  end if;
 end if;
 if tg_op='UPDATE' then
  if (new.contractor_id,new.concept_id) is not distinct from (old.contractor_id,old.concept_id) then
   new.concept_name:=old.concept_name;
   new.concept_unit:=old.concept_unit;
   return new;
  end if;
 end if;
 select catalog_entry into item from public.elite_contractors c
 cross join lateral jsonb_array_elements(coalesce(c.catalog,'[]')) catalog_entry
 where c.id=new.contractor_id and c.user_id=new.user_id and c.archived_at is null
 and catalog_entry->>'id'=new.concept_id::text and catalog_entry->'active'='true'::jsonb
 for share of c;
 if not found then raise exception 'El concepto no está activo en el catálogo de esta empresa.';end if;
 new.concept_name:=item->>'name';
 new.concept_unit:=item->>'unit';
 return new;
end $$;
revoke all on function elite_private.tc_check_assigned_concept() from public,anon,authenticated;
create trigger zz_tc_check_assigned_concept before insert or update on public.elite_work_contractors
 for each row execute function elite_private.tc_check_assigned_concept();
commit;
