-- BETA-F8: disable only this release. No customer data is deleted.

begin;

do $rollback$
begin
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.daily_activity_guard()')) is distinct from '549ee3058de6cb0b0b562c7d37ceaa72' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_capability()')) is distinct from '6e4eefcb509a840ce881ebbd5f480784' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_prepare(text,uuid)')) is distinct from '018ddb7a67288c8f972b194c367fe060' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_confirm(text,uuid,uuid)')) is distinct from 'fe6185314a8b6ad8892bf7c669299ea1' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('public.tc_work_restore_v1_receipt(uuid,uuid)')) is distinct from '8d41815b9ea47509eaf7bc50b2101f24' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;
end
$rollback$;

update elite_private.tc_work_restore_v1_beta set enabled=false where enabled;

revoke execute on function public.tc_work_restore_v1_capability(),public.tc_work_restore_v1_prepare(text,uuid),public.tc_work_restore_v1_confirm(text,uuid,uuid) from authenticated;

create or replace function elite_private.daily_activity_guard() returns trigger
language plpgsql security definer set search_path='' as $function$
begin
 if current_setting('elite.daily_report_sync',true) is distinct from 'on' and
  (new.format_version=2 or new.activities<>'[]'::jsonb or (tg_op='UPDATE' and (old.format_version=2 or new.activities is distinct from old.activities))) then
  if tg_op='INSERT' and new.user_id=(select auth.uid()) and exists(
   select 1 from elite_private.tc_restore_context_v3 c
    where c.user_id=new.user_id and c.txid=pg_catalog.txid_current()
      and c.backend_pid=pg_catalog.pg_backend_pid()
  ) then return new; end if;
  raise exception 'Guarda el parte y su avance mediante la operación conjunta';
 end if;
 return new;
end $function$;

notify pgrst, 'reload schema';

commit;

