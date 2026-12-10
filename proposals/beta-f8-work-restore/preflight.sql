-- Abort atomically if the target is not the schema tested by this proposal.
do $preflight$
begin
 if (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.daily_activity_guard()')) is distinct from 'd09aac8571947143ec0ebd2b1ba5a0b5'
 or (select md5(prosrc) from pg_proc where oid=to_regprocedure('elite_private.tc_lock_assignment_review_sources()')) is distinct from 'c96c7f42a96136e0f1fe168a748ec1c2'
 or to_regclass('elite_private.tc_restore_context_v3') is null
 or to_regprocedure('auth.jwt()') is null or to_regprocedure('auth.uid()') is null
 or (select count(*) from pg_attribute where attrelid=to_regclass('auth.sessions') and attname in ('id','user_id') and atttypid='uuid'::regtype)<>2
 or not exists(select from pg_attribute where attrelid=to_regclass('auth.sessions') and attname='not_after' and atttypid='timestamptz'::regtype)
 or to_regclass('elite_private.tc_work_restore_v1_beta') is not null then
  raise exception 'La estructura activa no coincide con la candidata. No se instaló nada.';
 end if;
 if (select count(*) from pg_trigger where tgname='aa_tc_review_lock' and tgenabled='O'
   and tgrelid in (to_regclass('public.elite_contractors'),to_regclass('public.elite_holiday_calendars')))<>2 then
  raise exception 'Falta el bloqueo concurrente de dependencias.';
 end if;
end
$preflight$;
