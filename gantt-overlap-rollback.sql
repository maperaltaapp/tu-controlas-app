-- Optional rollback AFTER the previous web version is verified.
-- Leaves existing save paths and all accepted audit history untouched.
begin;
drop function if exists public.tc_save_shared_holidays_reviewed(jsonb,integer,jsonb,text,jsonb);
drop function if exists public.tc_save_work_calendar_reviewed(uuid,integer,jsonb,jsonb,text,jsonb);
drop function if exists public.tc_save_gantt_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb);
drop function if exists elite_private.tc_finish_calendar_overlap(uuid,jsonb,uuid,jsonb);
drop function if exists elite_private.tc_overlap_snapshot(uuid);
drop function if exists elite_private.tc_gantt_overlap_review(jsonb,jsonb,text,jsonb,jsonb);
drop function if exists elite_private.tc_gantt_new_overlap_preview(jsonb,jsonb,text,jsonb);
drop function if exists elite_private.tc_gantt_overlap_preview(jsonb,jsonb,text);
commit;
