-- Stop creating/editing estimates; deliberately keep already stored estimates and their history.
begin;
drop trigger zz_tc_jornal_report_estimates on public.elite_daily_reports;
drop function elite_private.tc_jornal_report_estimates();
drop function public.tc_set_jornal_estimate(uuid,uuid,timestamptz,jsonb,numeric,numeric,text);
commit;
