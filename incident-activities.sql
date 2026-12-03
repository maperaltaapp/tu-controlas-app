-- A Gantt reference preserves its label when the source activity is removed.
begin;
alter table public.elite_incidents
 add column activity_id text,
 add column activity_name text,
 add constraint elite_incidents_activity_context_check check (
  (activity_id is null and activity_name is null) or
  (work_id is not null and activity_id is not null and activity_name is not null
   and length(btrim(activity_id)) between 1 and 200
   and length(btrim(activity_name)) between 1 and 160)
 );
create function elite_private.incident_activity_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare matched_name text;
begin
 if new.activity_id is null then
  new.activity_name:=null;
  return new;
 end if;
 -- A validated individual restore can include an already archived activity.
 if current_user not in ('authenticated','anon','service_role') then
  if pg_catalog.to_regclass('elite_private.tc_restore_context_v3') is not null then
   if exists(select 1 from elite_private.tc_restore_context_v3 context
             where context.txid=pg_catalog.txid_current_if_assigned()
               and context.backend_pid=pg_catalog.pg_backend_pid()
               and context.user_id=new.user_id and new.user_id=(select auth.uid())) then
    return new;
   end if;
  end if;
 end if;
 if tg_op='UPDATE' then
  if (new.activity_id,new.work_id) is not distinct from (old.activity_id,old.work_id) then
   new.activity_name:=old.activity_name;
   return new;
  end if;
 end if;
 select a->>'name' into matched_name
 from public.elite_work_plans p
 cross join lateral pg_catalog.jsonb_array_elements(p.phases) a
 where p.work_id=new.work_id and p.user_id=new.user_id and a->>'id'=new.activity_id
   and not coalesce((a->>'is_group')::boolean,false)
   and not exists(select 1 from pg_catalog.jsonb_array_elements(p.phases) child
                  where child->>'parent_id'=new.activity_id);
 if matched_name is null then
  raise exception 'La actividad no está disponible en la planificación actualizada de esta obra.';
 end if;
 new.activity_name:=matched_name;
 return new;
end $$;
revoke all on function elite_private.incident_activity_guard() from public,anon,authenticated;
create trigger elite_incidents_validate_activity before insert or update on public.elite_incidents
 for each row execute function elite_private.incident_activity_guard();
commit;
