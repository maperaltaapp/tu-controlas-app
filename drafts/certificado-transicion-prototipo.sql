-- PROTOTIPO LOCAL. Instalar solo en fixture, después de los dos prototipos.
-- Las aplicaciones antiguas no deben poder generar una copia incompleta o
-- sustituir la certificación histórica una vez abierto el registro fechado.
begin;
do $legacy_export$
declare api text; ddl text;
 marker text:=' if uid is null then raise exception ''Sesión requerida'';end if;';
 fence text:=$fence$
 if exists(select 1 from public.tc_certification_checkpoints c where c.user_id=uid)
 then raise exception 'Esta obra tiene certificaciones fechadas. Actualiza la app para exportar una copia completa.'; end if;
$fence$;
begin
 if to_regprocedure('public.tc_export_owner_v5()') is null
  or to_regprocedure('public.tc_restore_empty_owner_v5(jsonb)') is null
  then raise exception 'Copias V5 no disponibles.'; end if;
 foreach api in array array['public.tc_export_owner_v4()','public.tc_export_owner_v3()'] loop
  if to_regprocedure(api) is null then
   if api='public.tc_export_owner_v4()' then raise exception 'No se encontró exportación V4.'; end if;
   continue;
  end if;
  select pg_get_functiondef(to_regprocedure(api)) into ddl;
  if position(marker in ddl)=0 or position(marker in substr(ddl,position(marker in ddl)+length(marker)))>0
   then raise exception 'La exportación antigua no coincide. Revisar antes de migrar: %.',api; end if;
  execute replace(ddl,marker,marker||fence);
 end loop;
end
$legacy_export$;

create function elite_private.tc_certification_prevent_legacy_edit() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if TG_OP='UPDATE' and old.kind='certified' then
  perform 1 from public.elite_works w where w.id=old.work_id and w.user_id=old.user_id for update;
  if exists(select 1 from public.tc_certification_checkpoints c where c.work_id=old.work_id and c.user_id=old.user_id)
   then raise exception 'La certificación tiene historial fechado. Actualiza la app.'; end if;
 end if;
 if new.kind='certified' then
  perform 1 from public.elite_works w where w.id=new.work_id and w.user_id=new.user_id for update;
  if exists(select 1 from public.tc_certification_checkpoints c where c.work_id=new.work_id and c.user_id=new.user_id)
   then raise exception 'La certificación tiene historial fechado. Actualiza la app.'; end if;
 end if;
 return new;
end $$;
revoke all on function elite_private.tc_certification_prevent_legacy_edit() from public,anon,authenticated;
create trigger tc_certification_preserve_legacy
 before insert or update on public.elite_work_economic_entries
 for each row execute function elite_private.tc_certification_prevent_legacy_edit();
-- Only installed after the legacy fences and V5 functions exist.
create function public.tc_certification_features() returns jsonb
language sql stable security invoker set search_path='' as $$
 select case when auth.uid() is not null then
  jsonb_build_object('certification_checkpoint',1,'backup_version',5,'certification_write',
   case when to_regprocedure('tc_certification_internal.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer)') is not null
   then has_function_privilege('authenticated','public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer)','EXECUTE')
    and has_function_privilege('authenticated','tc_certification_internal.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer)','EXECUTE')
   else false end) else null end;
$$;
revoke all on function public.tc_certification_features() from public,anon,authenticated;
grant execute on function public.tc_certification_features() to authenticated;
commit;
