begin;
-- Receipts are kept by the current browser session. Both functions use existing RLS.
create function public.tc_company_import_with_receipt(batch jsonb,company_kind text,changes jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare owner uuid:=auth.uid(); before_rows jsonb; result jsonb; receipt jsonb;
begin
 if owner is null then raise exception 'Inicia sesión antes de importar.';end if;
 if jsonb_typeof(changes) is distinct from 'array' or jsonb_array_length(changes)>250 then
  raise exception 'La importación no es válida.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('tc.company-import:'||owner::text,0));
 select coalesce(jsonb_agg(to_jsonb(original)),'[]') into before_rows
 from (select c.id,c.trade,c.phone,c.email from public.elite_contractors c
       where c.user_id=owner and c.id in(select (v->>'id')::uuid from jsonb_array_elements(changes) v)
       order by c.id for update) original;
 result:=public.tc_apply_company_import(batch,company_kind,changes);
 select coalesce(jsonb_agg(jsonb_build_object('id',row->>'id','expected_updated_at',row->>'updated_at','created',true)),'[]') into receipt
 from jsonb_array_elements(result->'created') row;
 return result||jsonb_build_object('receipt',receipt||coalesce((
  select jsonb_agg(original||jsonb_build_object('expected_updated_at',saved->>'updated_at','created',false))
  from jsonb_array_elements(result->'updated') saved join jsonb_array_elements(before_rows) original on saved->>'id'=original->>'id'
 ),'[]'));
end $$;

create function public.tc_undo_company_import(receipt jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare owner uuid:=auth.uid(); company public.elite_contractors%rowtype;
 item jsonb; affected jsonb:='[]'; new_company boolean; archived integer:=0;
begin
 if owner is null then raise exception 'Inicia sesión antes de deshacer.';end if;
 if jsonb_typeof(receipt) is distinct from 'array' or jsonb_array_length(receipt) not between 1 and 250
  or octet_length(receipt::text)>400000 then raise exception 'El lote no es válido.';end if;
 if jsonb_array_length(receipt)<>(select count(distinct value->>'id') from jsonb_array_elements(receipt)) then
  raise exception 'El lote contiene empresas repetidas.';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('tc.company-import:'||owner::text,0));
 for item in select value from jsonb_array_elements(receipt) order by value->>'id' loop
  select * into company from public.elite_contractors c
  where c.id=(item->>'id')::uuid and c.user_id=owner and c.archived_at is null
    and c.updated_at=(item->>'expected_updated_at')::timestamptz for update;
  if not found then raise exception 'Una empresa cambió desde la importación. No se deshizo el lote.';end if;
  if jsonb_typeof(item->'created') is distinct from 'boolean' then raise exception 'El lote no es válido.';end if;
  new_company:=(item->>'created')::boolean;
  if new_company then
   if exists(select 1 from public.elite_work_contractors r where r.user_id=owner and r.contractor_id=company.id)
    or exists(select 1 from public.elite_incidents i where i.user_id=owner and i.contractor_id=company.id)
    or exists(select 1 from public.elite_daily_reports r cross join lateral jsonb_array_elements(r.activities) activity
       where r.user_id=owner and activity->>'contractor_id'=company.id::text)
    or exists(select 1 from public.elite_work_plans p cross join lateral jsonb_array_elements(p.phases) phase
       where p.user_id=owner and phase->>'contractor_id'=company.id::text) then
    raise exception 'Una de las altas ya tiene asignaciones, incidencias o partes. No se deshizo el lote.';
   end if;
   update public.elite_contractors c set archived_at=now() where c.user_id=owner and c.id=company.id returning * into company;
   archived:=archived+1;
  else
   if jsonb_typeof(item->'trade') is distinct from 'string' or jsonb_typeof(item->'phone') is distinct from 'string'
      or jsonb_typeof(item->'email') is distinct from 'string' then raise exception 'El lote no es válido.';end if;
   update public.elite_contractors c set trade=item->>'trade',phone=item->>'phone',email=item->>'email'
   where c.user_id=owner and c.id=company.id returning * into company;
  end if;
  affected:=affected||jsonb_build_array(to_jsonb(company));
 end loop;
 return jsonb_build_object('affected',affected,'archived',archived,'restored',jsonb_array_length(affected)-archived);
end $$;
-- Serialize new assignments against an undo that takes FOR UPDATE on a company.
create function elite_private.tc_lock_active_company_assignments()
returns trigger language plpgsql security invoker set search_path='' as $$
declare previous jsonb:='[]'; new_companies uuid[]; company_id uuid;
begin
 -- Individual restore may legitimately include archived historical links.
 if current_user not in ('authenticated','anon','service_role') then
  if pg_catalog.to_regclass('elite_private.tc_restore_context_v3') is not null then
   if exists(select 1 from elite_private.tc_restore_context_v3 context
    where context.txid=pg_catalog.txid_current_if_assigned() and context.backend_pid=pg_catalog.pg_backend_pid()
      and context.user_id=new.user_id and new.user_id=(select auth.uid())) then return new;end if;
  end if;
 end if;
 if tg_table_name='elite_work_contractors' then
  if tg_op='UPDATE' and old.contractor_id is not distinct from new.contractor_id then return new;end if;
  new_companies:=array[new.contractor_id];
 else
  if tg_op='UPDATE' then previous:=old.phases;end if;
  new_companies:=array(select distinct (phase->>'contractor_id')::uuid from jsonb_array_elements(new.phases) phase
   where nullif(phase->>'contractor_id','') is not null and not exists(
    select 1 from jsonb_array_elements(previous) old_phase
    where old_phase->>'id'=phase->>'id' and old_phase->>'contractor_id'=phase->>'contractor_id')
   order by (phase->>'contractor_id')::uuid);
 end if;
 foreach company_id in array new_companies loop
  if company_id is null then continue;end if;
  perform 1 from public.elite_contractors c where c.id=company_id and c.user_id=new.user_id and c.archived_at is null for key share;
  if not found then raise exception 'La empresa no está activa en esta cuenta.';end if;
 end loop;
 return new;
end $$;
revoke all on function elite_private.tc_lock_active_company_assignments() from public,anon,authenticated;
create trigger zz_tc_lock_active_control_company before insert or update of contractor_id on public.elite_work_contractors
 for each row execute function elite_private.tc_lock_active_company_assignments();
create trigger zz_tc_lock_active_gantt_company before insert or update of phases on public.elite_work_plans
 for each row execute function elite_private.tc_lock_active_company_assignments();

revoke all on function public.tc_company_import_with_receipt(jsonb,text,jsonb),public.tc_undo_company_import(jsonb) from public,anon;
grant execute on function public.tc_company_import_with_receipt(jsonb,text,jsonb),public.tc_undo_company_import(jsonb) to authenticated;
commit;
