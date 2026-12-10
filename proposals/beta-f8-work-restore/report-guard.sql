-- Local candidate only; not a production migration.
-- Accept restored report rows only inside the existing private, owner-scoped
-- restore transaction. The normal report validation still applies elsewhere.
begin;
do $revision$
begin
 if (select md5(prosrc) from pg_catalog.pg_proc where oid=
     pg_catalog.to_regprocedure('elite_private.daily_activity_guard()')) is distinct from
     'd09aac8571947143ec0ebd2b1ba5a0b5' then
  raise exception 'La versión instalada del control de partes no coincide.';
 end if;
 if pg_catalog.to_regclass('elite_private.tc_restore_context_v3') is null then
  raise exception 'No existe el contexto privado de recuperación.';
 end if;
end
$revision$;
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
revoke all on function elite_private.daily_activity_guard() from public,anon,authenticated;
commit;
