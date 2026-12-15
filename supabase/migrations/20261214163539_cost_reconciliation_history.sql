-- Reconciliation snapshots and corrections are immutable and separate from expenses.
-- Imported file bytes never leave the browser; only a digest, selected source values,
-- comparison results and explicit correction history are persisted.
begin;

create table public.tc_cost_reconciliations (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id),
 work_id uuid not null,
 as_of date not null,
 source_fingerprint text not null check(source_fingerprint ~ '^[0-9a-f]{64}$'),
 source_name text not null check(length(btrim(source_name)) between 1 and 200),
 comparison jsonb not null,
 created_at timestamptz not null default now(),
 foreign key(work_id,user_id) references public.elite_works(id,user_id) on delete cascade,
 unique(user_id,work_id,as_of,source_fingerprint),
 unique(id,user_id,work_id),
 check(jsonb_typeof(comparison)='array' and jsonb_array_length(comparison)<=200),
 check(octet_length(comparison::text)<=1048576)
);
create index tc_cost_reconciliations_owner_work_created
 on public.tc_cost_reconciliations(user_id,work_id,created_at desc);
alter table public.tc_cost_reconciliations enable row level security;
revoke all on public.tc_cost_reconciliations from public,anon,authenticated;
grant select,insert on public.tc_cost_reconciliations to authenticated;
grant all on public.tc_cost_reconciliations to service_role;
create policy tc_cost_reconciliations_owner_read on public.tc_cost_reconciliations
 for select to authenticated using((select auth.uid())=user_id);
create policy tc_cost_reconciliations_owner_insert on public.tc_cost_reconciliations
 for insert to authenticated with check((select auth.uid())=user_id);
create function elite_private.tc_cost_reconciliation_immutable()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 -- A normal edit or delete is forbidden. When an authorized removal has already
 -- deleted the owning work, its existing foreign-key cascade must not be blocked.
 if tg_op='DELETE' then
  if pg_catalog.pg_trigger_depth()>1 then
   if not exists(select 1 from public.elite_works w where w.id=old.work_id and w.user_id=old.user_id) then return old;end if;
  end if;
 end if;
 raise exception 'El historial de conciliación es inmutable.';
end $$;
revoke all on function elite_private.tc_cost_reconciliation_immutable() from public,anon,authenticated,service_role;
create trigger tc_cost_reconciliations_immutable before update or delete on public.tc_cost_reconciliations
 for each row execute function elite_private.tc_cost_reconciliation_immutable();

create table public.tc_cost_reconciliation_adjustments (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null default auth.uid() references auth.users(id),
 work_id uuid not null,
 reconciliation_id uuid not null,
 line_index integer not null check(line_index between 0 and 199),
 field_key text not null check(field_key in ('actual','pending','updated','quantity','price')),
 revision integer not null check(revision between 1 and 1000),
 previous_adjustment_id uuid,
 previous_value jsonb not null,
 adjusted_value jsonb not null,
 justification text not null check(length(btrim(justification)) between 1 and 500),
 source_reference text not null check(length(btrim(source_reference)) between 1 and 300),
 created_at timestamptz not null default now(),
 foreign key(reconciliation_id,user_id,work_id)
  references public.tc_cost_reconciliations(id,user_id,work_id) on delete cascade,
 foreign key(previous_adjustment_id) references public.tc_cost_reconciliation_adjustments(id),
 unique(reconciliation_id,line_index,field_key,revision),
 unique(previous_adjustment_id),
 check(jsonb_typeof(previous_value) in ('string','number','null','boolean')),
 check(jsonb_typeof(adjusted_value) in ('string','number','null','boolean')),
 check(octet_length(previous_value::text)<=1000 and octet_length(adjusted_value::text)<=1000)
);
create unique index tc_cost_reconciliation_adjustment_root
 on public.tc_cost_reconciliation_adjustments(reconciliation_id,line_index,field_key)
 where previous_adjustment_id is null;
create index tc_cost_reconciliation_adjustments_owner_parent
 on public.tc_cost_reconciliation_adjustments(user_id,work_id,reconciliation_id,line_index,field_key,revision);
alter table public.tc_cost_reconciliation_adjustments enable row level security;
revoke all on public.tc_cost_reconciliation_adjustments from public,anon,authenticated;
grant select,insert on public.tc_cost_reconciliation_adjustments to authenticated;
grant all on public.tc_cost_reconciliation_adjustments to service_role;
create policy tc_cost_reconciliation_adjustments_owner_read on public.tc_cost_reconciliation_adjustments
 for select to authenticated using((select auth.uid())=user_id);
create policy tc_cost_reconciliation_adjustments_owner_insert on public.tc_cost_reconciliation_adjustments
 for insert to authenticated with check((select auth.uid())=user_id);

create function elite_private.tc_cost_reconciliation_adjustment_guard()
returns trigger language plpgsql security invoker set search_path='' as $$
declare uid uuid:=auth.uid(); parent public.tc_cost_reconciliations; prior public.tc_cost_reconciliation_adjustments; original jsonb;
begin
 if tg_op='DELETE' then
  if pg_catalog.pg_trigger_depth()>1 then
   if not exists(select 1 from public.tc_cost_reconciliations r where r.id=old.reconciliation_id and r.work_id=old.work_id and r.user_id=old.user_id) then return old;end if;
  end if;
 end if;
 if tg_op<>'INSERT' then raise exception 'El historial de conciliación es inmutable.';end if;
 if uid is null or new.user_id<>uid then raise exception 'La corrección no pertenece a tu cuenta.';end if;
 select * into parent from public.tc_cost_reconciliations r
  where r.id=new.reconciliation_id and r.user_id=uid and r.work_id=new.work_id;
 if parent.id is null then raise exception 'La conciliación no pertenece a tu cuenta.';end if;
 if jsonb_typeof(parent.comparison->new.line_index->'source_values') is distinct from 'object'
   or not(parent.comparison->new.line_index->'source_values' ? new.field_key) then
  raise exception 'El dato original de esta línea no se puede ajustar.';
 end if;
 original:=parent.comparison->new.line_index->'source_values'->new.field_key;
 if new.previous_adjustment_id is null then
  if new.revision<>1 or new.previous_value is distinct from original then raise exception 'El valor anterior no coincide con la fuente.';end if;
 else
  select * into prior from public.tc_cost_reconciliation_adjustments a
   where a.id=new.previous_adjustment_id and a.user_id=uid and a.reconciliation_id=new.reconciliation_id
    and a.line_index=new.line_index and a.field_key=new.field_key;
  if prior.id is null or new.revision<>prior.revision+1 or new.previous_value is distinct from prior.adjusted_value then
   raise exception 'El historial cambió. Vuelve a cargar la conciliación.';
  end if;
 end if;
 return new;
end $$;
revoke all on function elite_private.tc_cost_reconciliation_adjustment_guard() from public,anon,authenticated,service_role;
create trigger tc_cost_reconciliation_adjustment_guard before insert or update or delete on public.tc_cost_reconciliation_adjustments
 for each row execute function elite_private.tc_cost_reconciliation_adjustment_guard();

commit;
