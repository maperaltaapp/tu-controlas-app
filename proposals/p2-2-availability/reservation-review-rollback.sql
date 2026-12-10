-- Isolated QA only. Remove only objects introduced by these two proposals.
-- Roll back the client first; do not remove the RPC while the new client can use it.
begin;
do $guard$
declare found text;
begin
  select md5(p.prosrc) into found from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.tc_assignment_review_context(uuid,uuid,uuid,text,uuid,date,date)');
  if found is not null and found<>'0682e94e1fd050827bddaeec338b6802' then raise exception 'La reversión no coincide con la candidata revisada.';end if;
  select md5(p.prosrc) into found from pg_catalog.pg_proc p where p.oid=to_regprocedure('elite_private.tc_lock_assignment_review_sources()');
  if found is not null and found<>'c96c7f42a96136e0f1fe168a748ec1c2' then raise exception 'La reversión no coincide con la candidata revisada.';end if;
  select md5(p.prosrc) into found from pg_catalog.pg_proc p where p.oid=to_regprocedure('elite_private.tc_verify_assignment_review_context()');
  if found is not null and found<>'69b8546540c35e337ba357c8d229e867' then raise exception 'La reversión no coincide con la candidata revisada.';end if;
  select md5(p.prosrc) into found from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.tc_save_assignment_reviewed(jsonb,timestamptz)');
  if found is not null and found<>'0e9e15c51ce668f97f169113047193a5' then raise exception 'La reversión no coincide con la candidata revisada.';end if;
  select md5(p.prosrc) into found from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.tc_gantt_incident_review_context(uuid,uuid[])');
  if found is not null and found<>'0849491f3f53592f53bd2edf21dbb8a2' then raise exception 'La reversión no coincide con la candidata revisada.';end if;
  select md5(p.prosrc) into found from pg_catalog.pg_proc p where p.oid=to_regprocedure('public.tc_save_gantt_assignments_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb,text)');
  if found is not null and found<>'e4e9dedb1d12e8c9487434e8bd99e140' then raise exception 'La reversión no coincide con la candidata revisada.';end if;
end;
$guard$;
drop function if exists public.tc_save_gantt_assignments_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb,text);
drop function if exists public.tc_gantt_incident_review_context(uuid,uuid[]);
drop function if exists public.tc_save_assignment_reviewed(jsonb,timestamptz);
drop trigger if exists zz_tc_verify_assignment_review_context on public.elite_work_contractors;
drop trigger if exists aa_tc_review_lock on public.elite_work_contractors;
drop trigger if exists aa_tc_review_lock on public.elite_incidents;
drop trigger if exists aa_tc_review_lock on public.elite_works;
drop trigger if exists aa_tc_review_lock on public.elite_work_plans;
drop trigger if exists aa_tc_review_lock on public.elite_holiday_calendars;
drop trigger if exists aa_tc_review_lock on public.elite_contractors;
drop function if exists elite_private.tc_verify_assignment_review_context();
drop function if exists elite_private.tc_lock_assignment_review_sources();
drop function if exists public.tc_assignment_review_context(uuid,uuid,uuid,text,uuid,date,date);
commit;
