-- Isolated QA proposal. This endpoint is a fail-closed transport for guarded writes.
-- The old data endpoint never receives a review context from a client using this RPC.
begin;
create function public.tc_save_assignment_reviewed(record_input jsonb, expected_updated_at timestamptz)
returns setof public.elite_work_contractors
language plpgsql volatile security invoker set search_path=''
as $save$
declare
 owner uuid:=auth.uid();
 draft public.elite_work_contractors;
begin
 if owner is null then raise exception 'Inicia sesión';end if;
 if jsonb_typeof(record_input) is distinct from 'object' or octet_length(record_input::text)>16000
   or (record_input-array['id','work_id','contractor_id','name','scope','kind','entry_date','notes',
       'activity_id','concept_id','planned_quantity','planned_end','incident_review'])<>'{}'::jsonb
   or jsonb_typeof(record_input->'incident_review'->'context_v1') is distinct from 'string' then
  raise exception 'La revisión de asignación no es válida.';
 end if;
 select * into draft from jsonb_populate_record(null::public.elite_work_contractors,record_input);
 if draft.id is null or draft.work_id is null or draft.contractor_id is null then
  raise exception 'No se pudo comprobar la asignación.';
 end if;
 if expected_updated_at is null then
  return query insert into public.elite_work_contractors(user_id,id,work_id,contractor_id,name,scope,kind,
    entry_date,notes,activity_id,concept_id,planned_quantity,planned_end,incident_review)
   values(owner,draft.id,draft.work_id,draft.contractor_id,draft.name,draft.scope,draft.kind,
    draft.entry_date,draft.notes,draft.activity_id,draft.concept_id,draft.planned_quantity,draft.planned_end,draft.incident_review)
   returning *;
 else
  return query update public.elite_work_contractors a set
   contractor_id=draft.contractor_id,name=draft.name,scope=draft.scope,kind=draft.kind,entry_date=draft.entry_date,
   notes=draft.notes,activity_id=draft.activity_id,concept_id=draft.concept_id,planned_quantity=draft.planned_quantity,
   planned_end=draft.planned_end,incident_review=draft.incident_review
   where a.user_id=owner and a.id=draft.id and a.work_id=draft.work_id
    and a.updated_at=expected_updated_at and a.unlinked_at is null
   returning a.*;
 end if;
end;
$save$;
revoke all on function public.tc_save_assignment_reviewed(jsonb,timestamptz) from public,anon;
grant execute on function public.tc_save_assignment_reviewed(jsonb,timestamptz) to authenticated;
commit;
