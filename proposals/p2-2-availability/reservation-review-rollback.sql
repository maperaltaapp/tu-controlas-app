-- Isolated QA only. Remove only objects introduced by these two proposals.
-- Roll back the client first; do not remove the RPC while the new client can use it.
begin;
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
