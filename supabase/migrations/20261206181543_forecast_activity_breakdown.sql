-- Optional complete activity breakdown in the existing immutable forecast snapshot.
-- No new tables, grants, ownership policies or privileged functions.
begin;
do $constraint$
declare definition text;
begin
 select pg_get_constraintdef(oid) into definition from pg_constraint
 where conrelid='public.tc_cost_forecast_snapshots'::regclass and conname='tc_cost_forecast_kind_check';
 if definition is null then raise exception 'Falta la validación económica previa.';end if;
 -- Change only the forecast branch. All other kinds retain their existing rules.
 if position('snapshot_type = ''forecast''::text' in definition)=0 then raise exception 'Validación económica no reconocida.';end if;
 definition:=regexp_replace(definition,
   '(snapshot_type = ''forecast''::text)(.*?)\(activity_costs = ''\[\]''::jsonb\)',
   '\1\2(jsonb_typeof(activity_costs) = ''array''::text)', 'n');
 if definition=pg_get_constraintdef((select oid from pg_constraint where conrelid='public.tc_cost_forecast_snapshots'::regclass and conname='tc_cost_forecast_kind_check')) then raise exception 'No se encontró la condición de desglose de previsiones.';end if;
 alter table public.tc_cost_forecast_snapshots drop constraint tc_cost_forecast_kind_check;
 execute 'alter table public.tc_cost_forecast_snapshots add constraint tc_cost_forecast_kind_check '||definition;
end $constraint$;

create function elite_private.tc_check_forecast_activity_costs()
returns trigger language plpgsql security invoker set search_path='' as $body$
declare line jsonb;id text;phases jsonb;n integer;expected integer;actual numeric:=0;remaining numeric:=0;total numeric:=0;a numeric;r numeric;t numeric;
begin
 if new.snapshot_type<>'forecast' or new.activity_costs='[]'::jsonb then return new;end if;
 if jsonb_typeof(new.activity_costs) is distinct from 'array' then raise exception 'Desglose de previsión no válido.';end if;
 n:=jsonb_array_length(new.activity_costs);
 if n>101 then raise exception 'Demasiadas partidas en la previsión.';end if;
 if (select count(distinct value->'activity_id') from jsonb_array_elements(new.activity_costs))<>n then raise exception 'Partidas de previsión duplicadas o sin identificador.';end if;
 for line in select value from jsonb_array_elements(new.activity_costs) loop
  if jsonb_typeof(line) is distinct from 'object' or not(line ?& array['activity_id','amount','actual_cost','remaining_cost'])
   or exists(select 1 from jsonb_object_keys(line) k where k not in ('activity_id','name','amount','actual_cost','remaining_cost'))
   or jsonb_typeof(line->'amount') is distinct from 'number' or jsonb_typeof(line->'actual_cost') is distinct from 'number' or jsonb_typeof(line->'remaining_cost') is distinct from 'number'
   or jsonb_typeof(line->'activity_id') not in ('string','null') then raise exception 'Importes o identificadores de previsión no válidos.';end if;
  if line ? 'name' and (jsonb_typeof(line->'name') is distinct from 'string' or length(line->>'name')>500) then raise exception 'Nombre de partida no válido.';end if;
  id:=line->>'activity_id';
  if id is not null and length(id) not between 1 and 80 then raise exception 'Identificador de partida no válido.';end if;
  a:=(line->>'actual_cost')::numeric;r:=(line->>'remaining_cost')::numeric;t:=(line->>'amount')::numeric;
  if a<0 or r<0 or t<0 or a>10000000000 or r>10000000000 or t>10000000000 or round(a,2)<>a or round(r,2)<>r or round(t,2)<>t or t<>a+r then raise exception 'La previsión de una partida no coincide con acumulado y pendiente.';end if;
  actual:=actual+a;remaining:=remaining+r;total:=total+t;
 end loop;
 if actual<>new.actual_cost or remaining<>new.remaining_cost or total<>new.total_cost then raise exception 'El desglose no coincide con los totales de la previsión.';end if;
 -- Direct client inserts use the owner's RLS-visible current plan. Recovery is
 -- performed by the existing privileged, owner-validated recovery transaction;
 -- it must preserve historic IDs even when they are absent from today's plan.
 if current_user not in ('postgres','service_role','supabase_admin') then
  if new.user_id is distinct from auth.uid() then raise exception 'La previsión no pertenece a tu cuenta.';end if;
  select p.phases into phases from public.elite_work_plans p where p.work_id=new.work_id and p.user_id=new.user_id;
  if phases is null then raise exception 'No hay actividades para distribuir la previsión.';end if;
  select count(*) into expected from jsonb_array_elements(phases) p where not coalesce((p->>'is_group')::boolean,false) and not coalesce((p->>'milestone')::boolean,false) and not exists(select 1 from jsonb_array_elements(phases) c where c->>'parent_id'=p->>'id');
  if expected=0 or (select count(*) from jsonb_array_elements(new.activity_costs) l where l->>'activity_id' is not null)<>expected then raise exception 'Completa todas las actividades de la previsión.';end if;
  if exists(select 1 from jsonb_array_elements(new.activity_costs) l where l->>'activity_id' is not null and not exists(select 1 from jsonb_array_elements(phases) p where p->>'id'=l->>'activity_id' and not coalesce((p->>'is_group')::boolean,false) and not coalesce((p->>'milestone')::boolean,false) and not exists(select 1 from jsonb_array_elements(phases) c where c->>'parent_id'=p->>'id'))) then raise exception 'La partida de previsión no pertenece a esta obra.';end if;
 end if;
 return new;
end $body$;
revoke all on function elite_private.tc_check_forecast_activity_costs() from public,anon,authenticated;
create trigger tc_forecast_activity_guard before insert on public.tc_cost_forecast_snapshots for each row execute function elite_private.tc_check_forecast_activity_costs();
commit;
