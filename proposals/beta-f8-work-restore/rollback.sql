-- BETA-F8: disable only this release. No customer data is deleted.

begin;

do $rollback$
begin
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.daily_activity_guard()')) is distinct from '549ee3058de6cb0b0b562c7d37ceaa72' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_capability()')) is distinct from '3a2bd6b64ec447e115747fb4412d90b0' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_prepare(text,uuid)')) is distinct from '018ddb7a67288c8f972b194c367fe060' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_confirm(text,uuid,uuid)')) is distinct from 'fe6185314a8b6ad8892bf7c669299ea1' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_receipt(uuid,uuid)')) is distinct from '8d41815b9ea47509eaf7bc50b2101f24' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
end
$rollback$;

update elite_private.tc_work_restore_v1_beta set enabled=false where enabled;

revoke execute on function public.tc_work_restore_v1_capability(),public.tc_work_restore_v1_prepare(text,uuid),public.tc_work_restore_v1_confirm(text,uuid,uuid) from authenticated;

CREATE OR REPLACE FUNCTION elite_private.daily_activity_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if current_setting('elite.daily_report_sync',true) is distinct from 'on' and
  (new.format_version=2 or new.activities<>'[]'::jsonb or (tg_op='UPDATE' and (old.format_version=2 or new.activities is distinct from old.activities))) then
  raise exception 'Guarda el parte y su avance mediante la operación conjunta';
 end if;
 return new;
end $function$;

notify pgrst, 'reload schema';

commit;

