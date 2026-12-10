-- Isolated QA proposal. Depends on the reviewed Gantt save and the account-scoped
-- source locks from reservation-review-guard.sql. Never deploy on its own.
begin;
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
