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
