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
