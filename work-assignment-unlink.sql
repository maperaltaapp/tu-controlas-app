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
commit;
