-- PROTOTIPO LOCAL. No aplicar en Supabase ni incorporar a una cadena de migraciones.
-- Falta incorporar exportación/restauración y coordinar el editor anterior.
begin;
create table public.tc_certification_checkpoints (
 id uuid primary key,
 user_id uuid not null default auth.uid(),
 work_id uuid not null,
 cutoff date not null check(cutoff >= date '2000-01-01'),
 revision integer not null check(revision > 0),
 amount numeric(14,2) not null check(amount between 0 and 10000000000),
 recorded_at timestamptz not null default clock_timestamp(),
 unique(work_id,revision),
 foreign key(work_id,user_id) references public.elite_works(id,user_id) on delete cascade
);
create index tc_certification_checkpoints_by_cut
 on public.tc_certification_checkpoints(user_id,work_id,cutoff desc,revision desc);
alter table public.tc_certification_checkpoints enable row level security;
revoke all on public.tc_certification_checkpoints from public,anon,authenticated;
grant select,insert on public.tc_certification_checkpoints to authenticated;
create policy tc_certification_select on public.tc_certification_checkpoints
 for select to authenticated using (user_id=(select auth.uid()));
create policy tc_certification_insert on public.tc_certification_checkpoints
 for insert to authenticated with check (user_id=(select auth.uid()));

create function public.tc_record_certification_checkpoint(
 target_work uuid, target_cutoff date, total numeric, request_id uuid, expected_revision integer
) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid();
 present public.tc_certification_checkpoints;
 latest_revision integer;
begin
 if uid is null then raise exception 'Inicia sesión.'; end if;
 if target_work is null or target_cutoff is null or target_cutoff < date '2000-01-01'
  or target_cutoff > (now() at time zone 'Europe/Madrid')::date
  or total is null or total < 0 or total > 10000000000 or total<>round(total,2)
  or request_id is null or expected_revision is null or expected_revision < 0 then
  raise exception 'Revisa la fecha y el importe certificado.';
 end if;
 perform 1 from public.elite_works where id=target_work and user_id=uid and archived_at is null for update;
 if not found then raise exception 'Obra activa no disponible.'; end if;

 select * into present from public.tc_certification_checkpoints c
 where c.id=request_id and c.user_id=uid;
 if found then
  if present.work_id=target_work and present.cutoff=target_cutoff and present.amount=total
   and present.revision=expected_revision+1 then return to_jsonb(present); end if;
  raise exception 'Esta solicitud ya corresponde a otro certificado.';
 end if;

 select coalesce(max(c.revision),0) into latest_revision
 from public.tc_certification_checkpoints c where c.work_id=target_work and c.user_id=uid;
 if latest_revision<>expected_revision then raise exception 'La certificación cambió. Actualiza antes de guardar.'; end if;
 insert into public.tc_certification_checkpoints(id,user_id,work_id,cutoff,revision,amount)
 values(request_id,uid,target_work,target_cutoff,latest_revision+1,total) returning * into present;
 return to_jsonb(present);
end $$;
revoke all on function public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) from public,anon,authenticated;
grant execute on function public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) to authenticated;

create function public.tc_certified_at_cut(target_work uuid,target_cutoff date) returns numeric
language sql stable security invoker set search_path='' as $$
 select case when target_cutoff is null then null else coalesce(
  (select c.amount from public.tc_certification_checkpoints c
   where c.work_id=target_work and c.user_id=(select auth.uid()) and c.cutoff<=target_cutoff
   order by c.cutoff desc,c.revision desc limit 1),
  -- Only fallback before the first known checkpoint. Never add cumulative values together.
  (select sum(e.amount) from public.elite_work_economic_entries e
   where e.work_id=target_work and e.user_id=(select auth.uid()) and e.kind='certified' and e.entry_date<=target_cutoff)
 ) end;
$$;
revoke all on function public.tc_certified_at_cut(uuid,date) from public,anon,authenticated;
grant execute on function public.tc_certified_at_cut(uuid,date) to authenticated;
commit;
