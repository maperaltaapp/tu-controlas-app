-- Laboratory only. No public API or grants. V5/V4 remain unchanged.
begin;

create function elite_private.tc_export_reconciliation_backup_v6_lab()
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); archive jsonb; reconciliations jsonb; adjustments jsonb; existing bigint;
begin
 if uid is null then raise exception 'Sesión requerida.'; end if;
 archive:=public.tc_export_owner_v5();
 if archive->>'version' is distinct from '5' or archive->>'owner_id' is distinct from uid::text then
  raise exception 'Copia base incompatible.';
 end if;
 select coalesce(jsonb_agg(to_jsonb(r) order by r.id),'[]') into reconciliations
  from public.tc_cost_reconciliations r where r.user_id=uid;
 select coalesce(jsonb_agg(to_jsonb(a) order by a.reconciliation_id,a.line_index,a.field_key,a.revision),'[]') into adjustments
  from public.tc_cost_reconciliation_adjustments a where a.user_id=uid;
 select coalesce(sum(value::bigint),0) into existing from jsonb_each_text(archive->'counts');
 if existing+jsonb_array_length(reconciliations)+jsonb_array_length(adjustments)>120000 then raise exception 'Copia demasiado grande.';end if;
 archive:=jsonb_set(archive,'{version}','6');
 archive:=jsonb_set(archive,'{tables}',archive->'tables'||jsonb_build_object(
   'tc_cost_reconciliations',reconciliations,'tc_cost_reconciliation_adjustments',adjustments));
 archive:=jsonb_set(archive,'{counts}',archive->'counts'||jsonb_build_object(
   'tc_cost_reconciliations',jsonb_array_length(reconciliations),'tc_cost_reconciliation_adjustments',jsonb_array_length(adjustments)));
 if octet_length(archive::text)>62914560 then raise exception 'Copia demasiado grande.';end if;
 return archive;
end $$;

-- Runs inside the same transaction as the existing work restoration, after
-- inserting the owning work. No trigger bypass, JSON remapping or account transfer.
create function elite_private.tc_restore_reconciliation_rows_v6_lab(target uuid,reconciliations jsonb,adjustments jsonb)
returns integer language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); item jsonb; saved jsonb; n integer;
 r_fields constant text[]:=array['id','user_id','work_id','as_of','source_fingerprint','source_name','comparison','created_at'];
 a_fields constant text[]:=array['id','user_id','work_id','reconciliation_id','line_index','field_key','revision','previous_adjustment_id',
   'previous_value','adjusted_value','justification','source_reference','created_at'];
begin
 if uid is null or target is null or not exists(select 1 from public.elite_works w where w.id=target and w.user_id=uid) then
  raise exception 'La obra no pertenece a esta cuenta.';
 end if;
 if jsonb_typeof(reconciliations) is distinct from 'array' or jsonb_typeof(adjustments) is distinct from 'array' then
  raise exception 'Falta el historial de conciliación.';
 end if;
 n:=jsonb_array_length(reconciliations)+jsonb_array_length(adjustments);
 if n>2000 or octet_length(reconciliations::text)+octet_length(adjustments::text)>5242880 then raise exception 'Historial demasiado grande.';end if;
 if n=0 then return 0;end if;
 perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
 if exists(select 1 from public.tc_cost_reconciliations r where r.user_id=uid and r.work_id=target) then
  raise exception 'La obra ya tiene historial de conciliación. No se sobrescribe.';
 end if;
 for item in select value from jsonb_array_elements(reconciliations) loop
  if jsonb_typeof(item) is distinct from 'object' or not(item ?& r_fields) or item-r_fields<>'{}'::jsonb
    or item->>'user_id' is distinct from uid::text or item->>'work_id' is distinct from target::text then
   raise exception 'Conciliación ajena o campos incorrectos.';
  end if;
  insert into public.tc_cost_reconciliations as r
   select * from jsonb_populate_record(null::public.tc_cost_reconciliations,item)
   returning to_jsonb(r) into saved;
  if saved is distinct from (select to_jsonb(r) from jsonb_populate_record(null::public.tc_cost_reconciliations,item) r) then
   raise exception 'No coincide la conciliación recuperada.';
  end if;
 end loop;
 -- JSON null must remain JSON null in the two scalar value columns, not SQL NULL.
 for item in select value from jsonb_array_elements(adjustments) order by (value->>'revision')::integer loop
  if jsonb_typeof(item) is distinct from 'object' or not(item ?& a_fields) or item-a_fields<>'{}'::jsonb
    or item->>'user_id' is distinct from uid::text or item->>'work_id' is distinct from target::text
    or not exists(select 1 from jsonb_array_elements(reconciliations) r where r->>'id'=item->>'reconciliation_id') then
   raise exception 'Ajuste sin conciliación de la copia o campos incorrectos.';
  end if;
  insert into public.tc_cost_reconciliation_adjustments as a
   (id,user_id,work_id,reconciliation_id,line_index,field_key,revision,previous_adjustment_id,previous_value,adjusted_value,justification,source_reference,created_at)
   select x.id,x.user_id,x.work_id,x.reconciliation_id,x.line_index,x.field_key,x.revision,x.previous_adjustment_id,
    item->'previous_value',item->'adjusted_value',x.justification,x.source_reference,x.created_at
   from jsonb_populate_record(null::public.tc_cost_reconciliation_adjustments,item) x
   returning to_jsonb(a) into saved;
  if saved is distinct from (select to_jsonb(a) from jsonb_populate_record(null::public.tc_cost_reconciliation_adjustments,item) a) then
   raise exception 'No coincide el ajuste recuperado.';
  end if;
 end loop;
 return n;
end $$;

revoke all on function elite_private.tc_export_reconciliation_backup_v6_lab() from public,anon,authenticated,service_role;
revoke all on function elite_private.tc_restore_reconciliation_rows_v6_lab(uuid,jsonb,jsonb) from public,anon,authenticated,service_role;
commit;
