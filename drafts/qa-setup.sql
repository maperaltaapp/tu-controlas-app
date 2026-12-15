create table public.elite_holiday_calendars(user_id uuid primary key,revision integer not null,exceptions jsonb not null,updated_at timestamptz not null);
   create table elite_private.tc_restore_context_v3(txid bigint primary key,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now());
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
create trigger aa_tc_review_lock before insert or update or delete on public.elite_contractors for each statement execute function elite_private.tc_lock_assignment_review_sources();
create trigger aa_tc_review_lock before insert or update or delete on public.elite_holiday_calendars for each statement execute function elite_private.tc_lock_assignment_review_sources();