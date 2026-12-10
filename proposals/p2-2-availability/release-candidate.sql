-- Candidata generada P2-2. No es una migración automática ni autorización de despliegue.
-- Haz coincidir archivos, huella y evidencia de QA con este único artefacto.
begin;
do $preflight$
begin
 if (select md5(p.prosrc) from pg_catalog.pg_proc p
     where p.oid=to_regprocedure('public.tc_save_gantt_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb)'))
    is distinct from '015960e56224aefaeb63f415eacaf63c' then
  raise exception 'La revisión base del Gantt no coincide con la versión de beta ensayada.';
 end if;
 if not exists(
  select 1 from pg_catalog.pg_attribute a where a.attrelid=to_regclass('public.elite_work_contractors')
  and a.attname='activity_id' and a.atttypid=to_regtype('text') and not a.attisdropped
 ) then raise exception 'La columna de actividad no coincide con la versión ensayada.';end if;
end;
$preflight$;

-- Isolated QA proposal, not an installed migration.
-- Stable review context: only inputs relevant to the reservation or company incidents.
-- This function alone does not serialize writes. The final save must lock, compare
-- the snapshot and write in the same transaction, using the same scope as preview.

create function public.tc_assignment_review_context(
 target_work uuid, target_company uuid, target_assignment uuid default null,
 target_activity text default null, target_concept uuid default null,
 target_start date default null, target_end date default null
) returns text
language plpgsql volatile security invoker set search_path=''
as $context$
declare
 owner uuid:=auth.uid();
 stop_on date:=coalesce(target_end,target_start);
 incidents jsonb;
 reservations jsonb:='[]'::jsonb;
 calendars jsonb:='[]'::jsonb;
 begin_plan jsonb;
 shared_revision bigint;
begin
 if owner is null then raise exception 'Inicia sesión';end if;
 if not exists(select 1 from public.elite_works w where w.user_id=owner and w.id=target_work and w.archived_at is null)
 or not exists(select 1 from public.elite_contractors c where c.user_id=owner and c.id=target_company and c.archived_at is null) then
  raise exception 'No se pudo comprobar la asignación.';
 end if;
 if target_end is not null and (target_start is null or target_end<target_start) then
  raise exception 'El periodo de la asignación no es válido.';
 end if;
 select coalesce(jsonb_agg(jsonb_build_array(i.id,extract(epoch from i.updated_at)) order by i.id),'[]'::jsonb)
 into incidents from public.elite_incidents i where i.user_id=owner and i.contractor_id=target_company;

 if target_concept is not null and target_start is not null then
  with overlapping as(
   select a.id,a.work_id,a.activity_id,a.entry_date,a.planned_end,a.planned_quantity,a.concept_unit
   from public.elite_work_contractors a
   join public.elite_works w on w.user_id=owner and w.id=a.work_id and w.archived_at is null
   where a.user_id=owner and a.contractor_id=target_company and a.concept_id=target_concept
     and a.id is distinct from target_assignment and a.unlinked_at is null
     and a.entry_date<=stop_on and coalesce(a.planned_end,a.entry_date)>=target_start
  )
  select
   coalesce(jsonb_agg(jsonb_build_array(a.id,a.work_id,a.activity_id,a.entry_date,a.planned_end,a.planned_quantity,a.concept_unit) order by a.id),'[]'::jsonb),
   coalesce(jsonb_agg(jsonb_build_array(a.id,p.working_calendar,exists(
    select 1 from jsonb_array_elements(p.phases) phase where phase->>'id'=a.activity_id::text
   )) order by a.id) filter(where a.activity_id is not null),'[]'::jsonb)
  into reservations,calendars from overlapping a
  left join public.elite_work_plans p on p.user_id=owner and p.work_id=a.work_id;
  if target_activity is not null and jsonb_array_length(calendars)>0 then
   select jsonb_build_array(p.working_calendar,exists(
    select 1 from jsonb_array_elements(p.phases) phase where phase->>'id'=target_activity
   )) into begin_plan from public.elite_work_plans p where p.user_id=owner and p.work_id=target_work;
   select h.revision into shared_revision from public.elite_holiday_calendars h where h.user_id=owner;
  end if;
 end if;
 return encode(sha256(convert_to(jsonb_build_array('tc-reservation-v1',owner,target_work,target_company,
  target_assignment,target_activity,target_concept,target_start,target_end,incidents,reservations,calendars,begin_plan,shared_revision)::text,'UTF8')),'hex');
end;
$context$;
revoke all on function public.tc_assignment_review_context(uuid,uuid,uuid,text,uuid,date,date) from public,anon;
grant execute on function public.tc_assignment_review_context(uuid,uuid,uuid,text,uuid,date,date) to authenticated;

-- Isolated QA proposal, never run automatically on the linked database.
-- Requires reservation-review-context.sql. Keep existing clients compatible during preview.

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

-- Isolated QA proposal. This endpoint is a fail-closed transport for guarded writes.
-- The old data endpoint never receives a review context from a client using this RPC.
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

-- Isolated QA proposal. Depends on the reviewed Gantt save and the account-scoped
-- source locks from reservation-review-guard.sql. Never deploy on its own.
create function public.tc_gantt_incident_review_context(target_work uuid,target_companies uuid[])
returns text language plpgsql volatile security invoker set search_path=''
as $context$
declare
 owner uuid:=auth.uid();
 companies uuid[];
 incidents jsonb;
begin
 if owner is null then raise exception 'Inicia sesión';end if;
 if cardinality(coalesce(target_companies,'{}'))>500 or not exists(
  select 1 from public.elite_works w where w.user_id=owner and w.id=target_work and w.archived_at is null
 ) then raise exception 'No se pudo comprobar la asignación.';end if;
 select coalesce(array_agg(c.id order by c.id),'{}') into companies
 from public.elite_contractors c where c.user_id=owner and c.id=any(target_companies);
 if cardinality(companies)<>(select count(distinct value) from unnest(target_companies) as valueset(value)) then
  raise exception 'No se pudo comprobar la asignación.';
 end if;
 select coalesce(jsonb_agg(jsonb_build_array(i.contractor_id,i.id,extract(epoch from i.updated_at))
   order by i.contractor_id,i.id),'[]'::jsonb) into incidents
 from public.elite_incidents i where i.user_id=owner and i.contractor_id=any(companies);
 return encode(sha256(convert_to(jsonb_build_array('tc-gantt-incidents-v1',owner,target_work,companies,incidents)::text,'UTF8')),'hex');
end;
$context$;
revoke all on function public.tc_gantt_incident_review_context(uuid,uuid[]) from public,anon;
grant execute on function public.tc_gantt_incident_review_context(uuid,uuid[]) to authenticated;

create function public.tc_save_gantt_assignments_reviewed(
 target_work uuid,new_phases jsonb,expected_revision integer,freeze_baseline boolean,confirm_work boolean,
 exception_reason text,accepted_overlaps jsonb,incident_context text
) returns public.elite_work_plans language plpgsql volatile security invoker set search_path=''
as $save$
declare
 owner uuid:=auth.uid();
 previous jsonb:='[]'::jsonb;
 changed uuid[];
 saved public.elite_work_plans;
begin
 if owner is null then raise exception 'Inicia sesión';end if;
 if incident_context is null or incident_context !~ '^[a-f0-9]{64}$' then
  raise exception 'La revisión de asignación no es válida.';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(owner::text,0));
 select p.phases into previous from public.elite_work_plans p where p.user_id=owner and p.work_id=target_work;
 -- Check the dates the canonical save actually calculated. Raising aborts the same
 -- transaction, so the Gantt, derived tasks and history cannot be partly saved.
 saved:=public.tc_save_gantt_reviewed(target_work,new_phases,expected_revision,freeze_baseline,confirm_work,exception_reason,accepted_overlaps);
 select coalesce(array_agg(distinct (n->>'contractor_id')::uuid),'{}') into changed
 from jsonb_array_elements(saved.phases) n
 left join jsonb_array_elements(coalesce(previous,'[]'::jsonb)) o on o->>'id'=n->>'id'
 where nullif(n->>'contractor_id','') is not null
   and (n->>'contractor_id',n->>'start',n->>'end') is distinct from (o->>'contractor_id',o->>'start',o->>'end');
 if incident_context is distinct from public.tc_gantt_incident_review_context(target_work,changed) then
  raise exception 'Las incidencias de la planificación cambiaron. Revisa antes de guardar.';
 end if;
 return saved;
end;
$save$;
revoke all on function public.tc_save_gantt_assignments_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb,text) from public,anon;
grant execute on function public.tc_save_gantt_assignments_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb,text) to authenticated;
commit;
