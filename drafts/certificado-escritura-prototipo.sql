-- PROTOTIPO LOCAL. Después de los prototipos de certificación, copias y transición.
-- El rol normal no debe insertar revisiones saltándose el control de guardado.
begin;
create schema tc_certification_internal;
revoke all on schema tc_certification_internal from public,anon,authenticated;
grant usage on schema tc_certification_internal to authenticated;
alter function public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) set schema tc_certification_internal;
alter function tc_certification_internal.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) security definer;
revoke all on function tc_certification_internal.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) from public,anon,authenticated;
grant execute on function tc_certification_internal.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) to authenticated;
alter function public.tc_restore_empty_owner_v5(jsonb) set schema tc_certification_internal;
alter function tc_certification_internal.tc_restore_empty_owner_v5(jsonb) security definer;
revoke all on function tc_certification_internal.tc_restore_empty_owner_v5(jsonb) from public,anon,authenticated;
grant execute on function tc_certification_internal.tc_restore_empty_owner_v5(jsonb) to authenticated;
revoke insert on public.tc_certification_checkpoints from authenticated;
drop policy tc_certification_insert on public.tc_certification_checkpoints;

-- Thin public entry points are INVOKER; privileged implementations live
-- in a dedicated schema that must not be added to the Data API schema list.
create function public.tc_record_certification_checkpoint(
 target_work uuid, target_cutoff date, total numeric, request_id uuid, expected_revision integer
) returns jsonb language sql security invoker set search_path='' as $$
 select tc_certification_internal.tc_record_certification_checkpoint(target_work,target_cutoff,total,request_id,expected_revision)
$$;
revoke all on function public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) from public,anon,authenticated;
grant execute on function public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) to authenticated;

create function public.tc_restore_empty_owner_v5(archive jsonb) returns jsonb
language sql security invoker set search_path='' as $$
 select tc_certification_internal.tc_restore_empty_owner_v5(archive)
$$;
revoke all on function public.tc_restore_empty_owner_v5(jsonb) from public,anon,authenticated;
grant execute on function public.tc_restore_empty_owner_v5(jsonb) to authenticated;
commit;
