-- Isolated QA proposal, never run automatically on the linked database.
-- Requires reservation-review-context.sql. Keep existing clients compatible during preview.
begin;

create function elite_private.tc_lock_assignment_review_sources()
returns trigger language plpgsql security invoker set search_path=''
as $lock$
declare owner uuid:=auth.uid();
begin
 -- This is the same account lock already acquired by the Gantt save path.
 -- Statement-level ordering takes the lock before the DML acquires row locks.
 if owner is not null then
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text,0));
 end if;
 return null;
end
$lock$;
revoke all on function elite_private.tc_lock_assignment_review_sources() from public,anon,authenticated;

create function elite_private.tc_verify_assignment_review_context()
returns trigger language plpgsql security invoker set search_path=''
as $review$
declare supplied text;
begin
 if not coalesce(new.incident_review?'context_v1',false) then return new;end if;
 supplied:=new.incident_review->>'context_v1';
 if supplied is null or supplied !~ '^[0-9a-f]{64}$' then
  raise exception 'La revisión de asignación no es válida.';
 end if;
 if supplied is distinct from public.tc_assignment_review_context(new.work_id,new.contractor_id,new.id,
     new.activity_id::text,new.concept_id,new.entry_date,new.planned_end) then
  raise exception 'La disponibilidad o las incidencias cambiaron. Revisa antes de guardar.';
 end if;
 new.incident_review:=nullif(new.incident_review-'context_v1','{}'::jsonb);
 return new;
end
$review$;
revoke all on function elite_private.tc_verify_assignment_review_context() from public,anon,authenticated;

create trigger aa_tc_review_lock before insert or update or delete on public.elite_work_contractors
 for each statement execute function elite_private.tc_lock_assignment_review_sources();
create trigger aa_tc_review_lock before insert or update or delete on public.elite_incidents
 for each statement execute function elite_private.tc_lock_assignment_review_sources();
create trigger aa_tc_review_lock before insert or update or delete on public.elite_works
 for each statement execute function elite_private.tc_lock_assignment_review_sources();
create trigger aa_tc_review_lock before insert or update or delete on public.elite_work_plans
 for each statement execute function elite_private.tc_lock_assignment_review_sources();
create trigger aa_tc_review_lock before insert or update or delete on public.elite_holiday_calendars
 for each statement execute function elite_private.tc_lock_assignment_review_sources();
create trigger aa_tc_review_lock before insert or update or delete on public.elite_contractors
 for each statement execute function elite_private.tc_lock_assignment_review_sources();
create trigger zz_tc_verify_assignment_review_context before insert or update on public.elite_work_contractors
 for each row execute function elite_private.tc_verify_assignment_review_context();

commit;
