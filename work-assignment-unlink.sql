begin;
alter table public.elite_work_contractors add column unlinked_at timestamptz;

create function public.tc_unlink_work_assignment(target_assignment uuid, target_work uuid, expected_updated_at timestamptz)
returns uuid language sql security invoker set search_path='' as $$
 update public.elite_work_contractors assignment
 set unlinked_at=pg_catalog.statement_timestamp()
 where assignment.id=target_assignment and assignment.work_id=target_work
  and assignment.user_id=(select auth.uid())
  and assignment.updated_at=expected_updated_at and assignment.unlinked_at is null
  and exists (
   select 1 from public.elite_works work
   where work.id=assignment.work_id and work.user_id=assignment.user_id and work.archived_at is null
  )
 returning assignment.id;
$$;
revoke all on function public.tc_unlink_work_assignment(uuid,uuid,timestamptz) from public,anon;
grant execute on function public.tc_unlink_work_assignment(uuid,uuid,timestamptz) to authenticated;
-- Older clients must not delete an individual assignment and cascade to its stages.
create function elite_private.tc_keep_assignment_history()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from public.elite_works w where w.id=old.work_id and w.user_id=old.user_id) then
  raise exception 'Retira la asignación para conservar sus etapas e historial.';
 end if;
 return old;
end $$;
revoke all on function elite_private.tc_keep_assignment_history() from public,anon,authenticated;
create trigger tc_keep_assignment_history before delete on public.elite_work_contractors
 for each row execute function elite_private.tc_keep_assignment_history();
notify pgrst, 'reload schema';
commit;
