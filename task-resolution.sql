begin;
alter table public.elite_tasks add column completion_log jsonb
 check (completion_log is null or jsonb_typeof(completion_log)='array');

create function elite_private.tc_track_task_completion() returns trigger
language plpgsql security definer set search_path='' as $$
declare note text;
begin
 if tg_op='INSERT' then
  -- A verified backup may supply its original history, including a missing date.
  if exists(select 1 from elite_private.tc_restore_context_v3 c
     where c.user_id=new.user_id and c.txid=txid_current() and c.backend_pid=pg_backend_pid()) then
   return new;
  end if;
  new.completion_log:=null;
  if not new.completed then return new; end if;
 else
  new.completion_log:=old.completion_log;
  if new.completed is not distinct from old.completed then
   if new.completed and current_setting('tc.completion_annotate',true)=new.id::text
      and new.completion_log->-1->>'event'='completed'
      and new.completion_log->-1->>'comment' is null then
    note:=nullif(btrim(current_setting('tc.completion_note',true)),'');
    if note is null or length(note)>2000 then raise exception 'Introduce una resolución de hasta 2000 caracteres.'; end if;
    new.completion_log:=jsonb_set(new.completion_log,'{-1}',(new.completion_log->-1)||
      jsonb_build_object('comment',note,'noted_at',statement_timestamp()));
   end if;
   return new;
  end if;
 end if;
 if new.completed and current_setting('tc.completion_task',true)=new.id::text then
  note:=nullif(btrim(current_setting('tc.completion_note',true)),'');
  if length(note)>2000 then raise exception 'La resolución admite hasta 2000 caracteres.'; end if;
 end if;
 new.completion_log:=coalesce(new.completion_log,'[]'::jsonb)||jsonb_build_array(
  jsonb_strip_nulls(jsonb_build_object('at',statement_timestamp(),
    'event',case when new.completed then 'completed' else 'reopened' end,'comment',note))
 );
 return new;
end $$;
revoke all on function elite_private.tc_track_task_completion() from public,anon,authenticated;
create trigger zz_tc_task_completion_log before insert or update on public.elite_tasks
 for each row execute function elite_private.tc_track_task_completion();

create function public.tc_complete_task_with_resolution(task_id uuid,expected_updated_at timestamptz,resolution text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare next_id uuid; previous_task text:=current_setting('tc.completion_task',true);
 previous_note text:=current_setting('tc.completion_note',true);
begin
 if auth.uid() is null then raise exception 'Inicia sesión antes de completar la tarea.'; end if;
 if length(resolution)>2000 then raise exception 'La resolución admite hasta 2000 caracteres.'; end if;
 perform set_config('tc.completion_task',task_id::text,true);
 perform set_config('tc.completion_note',coalesce(resolution,''),true);
 next_id:=public.elite_complete_task(task_id,expected_updated_at);
 perform set_config('tc.completion_task',coalesce(previous_task,''),true);
 perform set_config('tc.completion_note',coalesce(previous_note,''),true);
 return next_id;
end $$;
revoke all on function public.tc_complete_task_with_resolution(uuid,timestamptz,text) from public,anon;
grant execute on function public.tc_complete_task_with_resolution(uuid,timestamptz,text) to authenticated;
create function public.tc_add_task_resolution(task_id uuid,expected_updated_at timestamptz,resolution text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare history jsonb; previous_task text:=current_setting('tc.completion_annotate',true);
 previous_note text:=current_setting('tc.completion_note',true);
begin
 if auth.uid() is null then raise exception 'Inicia sesión antes de añadir la resolución.'; end if;
 if nullif(btrim(resolution),'') is null or length(resolution)>2000 then raise exception 'Introduce una resolución de hasta 2000 caracteres.'; end if;
 perform set_config('tc.completion_annotate',task_id::text,true);
 perform set_config('tc.completion_note',resolution,true);
 update public.elite_tasks set completion_log=completion_log
 where id=task_id and user_id=auth.uid() and deleted_at is null and completed
  and updated_at is not distinct from expected_updated_at and completion_log->-1->>'event'='completed'
  and completion_log->-1->>'comment' is null
 returning completion_log into history;
 if not found then raise exception 'La tarea cambió. Actualiza antes de añadir la resolución.'; end if;
 perform set_config('tc.completion_annotate',coalesce(previous_task,''),true);
 perform set_config('tc.completion_note',coalesce(previous_note,''),true);
 return history;
end $$;
revoke all on function public.tc_add_task_resolution(uuid,timestamptz,text) from public,anon;
grant execute on function public.tc_add_task_resolution(uuid,timestamptz,text) to authenticated;
commit;
