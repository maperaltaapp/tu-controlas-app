begin;
alter table public.elite_work_contractors add column if not exists archived_at timestamptz;

create or replace function elite_private.tc_keep_assignment_history()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.elite_works w where w.id=old.work_id and w.user_id=old.user_id) then
  raise exception 'Retira la asignación para conservar sus etapas e historial.';
 end if;
 return old;
end $$;

revoke all on function elite_private.tc_keep_assignment_history() from public,anon,authenticated;
create or replace trigger tc_keep_assignment_history before delete on public.elite_work_contractors
 for each row execute function elite_private.tc_keep_assignment_history();
notify pgrst, 'reload schema';
commit;
