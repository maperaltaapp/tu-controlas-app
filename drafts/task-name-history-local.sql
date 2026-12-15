-- Prototype for disposable PostgreSQL only. No public RPC or client grants.
create table elite_private.name_log(
 seq bigint generated always as identity primary key,
 owner_id uuid not null, task_id uuid not null, work_id uuid,
 operation_id uuid not null, expected_at timestamptz not null, saved_at timestamptz not null,
 kind text not null, before_name text not null, after_name text not null,
 undo_stack bigint[] not null, redo_stack bigint[] not null,
 unique(owner_id,operation_id)
);
create index name_log_latest on elite_private.name_log(owner_id,task_id,seq desc);
create function elite_private.task_name_change(target uuid, op uuid, stamp timestamptz, action_name text, requested text default null)
returns bigint language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); t public.elite_tasks; last_change elite_private.name_log;
 prior elite_private.name_log; u bigint[]:='{}'; r bigint[]:='{}'; next_name text;
 ref bigint; result_id bigint; changed_at timestamptz;
begin
 if uid is null or op is null or stamp is null or action_name is null or action_name not in ('rename','undo','redo')
 or (action_name='rename')<>(requested is not null) then raise exception 'Solicitud inválida'; end if;
 select * into t from public.elite_tasks where id=target and user_id=uid for update;
 if not found then raise exception 'Tarea no disponible'; end if;
 select * into prior from elite_private.name_log where owner_id=uid and operation_id=op;
 if found then
  if prior.task_id<>target or prior.kind<>action_name or prior.expected_at<>stamp
    or (action_name='rename' and prior.after_name<>requested) then raise exception 'Operación reutilizada';end if;
  return prior.seq;
 end if;
 if t.updated_at<>stamp or t.deleted_at is not null or t.completed or t.recurrence<>'none'
  or t.previous_task_id is not null or t.control_id is not null
  or exists(select 1 from public.elite_work_plans p cross join lateral jsonb_array_elements(p.phases) a
    where p.user_id=uid and a->>'task_id'=target::text) then raise exception 'Tarea modificada o vinculada'; end if;
 select * into last_change from elite_private.name_log where owner_id=uid and task_id=target order by seq desc limit 1;
 if found and last_change.saved_at=stamp and last_change.after_name=t.title and last_change.work_id is not distinct from t.work_id then
  u:=last_change.undo_stack; r:=last_change.redo_stack;
 end if;
 if action_name='rename' then
  next_name:=requested; r:='{}';
 else
  ref:=case when action_name='undo' then u[1] else r[1] end;
  select * into prior from elite_private.name_log where owner_id=uid and task_id=target and seq=ref and kind='rename';
  if not found then raise exception 'Sin cambio aplicable'; end if;
  if action_name='undo' then
   next_name:=prior.before_name; u:=u[2:]; r:=array_prepend(ref,r);
  else
   next_name:=prior.after_name; r:=r[2:]; u:=array_prepend(ref,u);
  end if;
 end if;
 if next_name=t.title or length(trim(next_name))=0 or length(next_name)>240 then raise exception 'Nombre inválido';end if;
 update public.elite_tasks set title=next_name where id=target and user_id=uid and updated_at=stamp returning updated_at into changed_at;
 if not found or changed_at=stamp then raise exception 'Revisión sin confirmar';end if;
 insert into elite_private.name_log(owner_id,task_id,work_id,operation_id,expected_at,saved_at,kind,before_name,after_name,undo_stack,redo_stack)
 values(uid,target,t.work_id,op,stamp,changed_at,action_name,t.title,next_name,u,r) returning seq into result_id;
 if action_name='rename' then
  update elite_private.name_log set undo_stack=array_prepend(result_id,u[1:19]) where seq=result_id;
 end if;
 return result_id;
end $$;
revoke all on function elite_private.task_name_change(uuid,uuid,timestamptz,text,text) from public;
