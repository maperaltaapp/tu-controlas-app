-- API surface only; never grant direct access to private routines or data.
create table elite_private.tc_work_restore_v1_beta (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false
 );
insert into elite_private.tc_work_restore_v1_beta default values;
alter table elite_private.tc_work_restore_v1_beta enable row level security;
revoke all on elite_private.tc_work_restore_v1_beta from public,anon,authenticated;
alter table elite_private.tc_work_restore_v1_review enable row level security;
alter table elite_private.tc_work_restore_v1_result enable row level security;
revoke all on elite_private.tc_work_restore_v1_review,elite_private.tc_work_restore_v1_result from public,anon,authenticated;

create function elite_private.tc_work_restore_gate_v1_private()
returns uuid language plpgsql security invoker set search_path='' as $gate$
declare id uuid:=elite_private.tc_work_restore_session_v1_private();
begin
 if coalesce(auth.jwt()->>'is_anonymous','false')<>'false' then raise exception 'La recuperación no está activa.';end if;
 perform 1 from elite_private.tc_work_restore_v1_beta b where b.singleton and b.enabled for share;
 if not found then raise exception 'La recuperación no está activa.';end if;
 return id;
end
$gate$;
revoke all on function elite_private.tc_work_restore_gate_v1_private() from public,anon,authenticated;

create function public.tc_work_restore_v1_capability()
returns jsonb language plpgsql security definer set search_path='' as $cap$
declare sid uuid;
begin
 if (select auth.uid()) is null or not exists(select from elite_private.tc_work_restore_v1_beta b where b.singleton and b.enabled)
  then return jsonb_build_object('state','disabled');end if;
 begin sid:=elite_private.tc_work_restore_gate_v1_private();
 exception when raise_exception or invalid_text_representation then return jsonb_build_object('state','disabled');end;
 return jsonb_build_object('protocol','tc-one-work-v1','release','beta-f8-work-restore.2','state','enabled','owner_id',auth.uid(),'session_ref',sid,
  'expires_at',floor(extract(epoch from (clock_timestamp()+interval '2 minutes'))*1000)::bigint);
end
$cap$;
create function public.tc_work_restore_v1_prepare(raw_body text,target_work uuid)
returns jsonb language plpgsql security definer set search_path='' as $prepare$
begin
 perform elite_private.tc_work_restore_gate_v1_private();
 return elite_private.tc_prepare_work_restore_v1_private(raw_body,target_work);
end
$prepare$;
create function public.tc_work_restore_v1_confirm(raw_body text,target_work uuid,target_review uuid)
returns jsonb language plpgsql security definer set search_path='' as $confirm$
begin
 perform elite_private.tc_work_restore_gate_v1_private();
 return elite_private.tc_confirm_work_restore_v1_private(raw_body,target_work,target_review);
end
$confirm$;
create function public.tc_work_restore_v1_receipt(target_work uuid,target_review uuid)
returns jsonb language plpgsql security definer set search_path='' as $receipt$
begin
 -- A previously sent operation can still be checked after the gate is disabled.
 if coalesce(auth.jwt()->>'is_anonymous','false')<>'false' then return null;end if;
 return elite_private.tc_get_confirmed_work_restore_v1_private(target_work,target_review);
end
$receipt$;
revoke all on function public.tc_work_restore_v1_capability(),public.tc_work_restore_v1_prepare(text,uuid),
 public.tc_work_restore_v1_confirm(text,uuid,uuid),public.tc_work_restore_v1_receipt(uuid,uuid) from public,anon,authenticated;
grant execute on function public.tc_work_restore_v1_capability(),public.tc_work_restore_v1_prepare(text,uuid),
 public.tc_work_restore_v1_confirm(text,uuid,uuid),public.tc_work_restore_v1_receipt(uuid,uuid) to authenticated;
