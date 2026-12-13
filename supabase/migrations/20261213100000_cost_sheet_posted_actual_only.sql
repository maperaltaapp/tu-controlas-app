-- Keep estimated valuations from daily reports out of registered actual cost.
-- Their own chart is sourced from the valuation history and grouped by company.
begin;
do $patch$
declare
 old_text constant text:=$old$   -- A scoped, linked invoice replaces an accrual on its economic date.
   with past as(select * from public.elite_work_economic_entries where work_id=new.work_id and user_id=auth.uid() and entry_date<=new.as_of),
   costs as(select amount from past where kind='actual' union all
    select p.amount from past p where p.kind='accrual'
     and p.valuation->'input'->'void'='false'::jsonb
     and (p.valuation->'input'->'covered'='false'::jsonb or (
      p.valuation->'input'->'covered'='true'::jsonb and exists (
       select 1 from public.elite_work_economic_entries invoice
       where invoice.id=case when p.valuation->'input'->>'covered_by' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
         then (p.valuation->'input'->>'covered_by')::uuid end
       and invoice.work_id=p.work_id and invoice.user_id=p.user_id
       and invoice.kind='actual' and invoice.valuation is null
       and (p.activity_id is null or invoice.activity_id=p.activity_id)
       and invoice.entry_date>new.as_of)))
     and not exists(select 1 from past child where child.kind='accrual' and child.valuation->'input'->>'previous_id'=p.id::text))
   select sum(amount) into ac from costs;$old$;
 new_text constant text:=$new$   -- Only posted expense rows count as actual cost; report valuations stay estimates.
   select sum(amount) into ac from public.elite_work_economic_entries
    where work_id=new.work_id and user_id=auth.uid() and kind='actual' and entry_date<=new.as_of;$new$;
 old_gate constant text:=$oldgate$  -- Only requests that rendered the corresponding rule may add new registered-cost worksheets.
  if data->>'actual_mode'='records' then
   if new.worksheet_meta #>> '{expected_context,tc_accrual_rule}' is distinct from 'cutoff-v2'
    then raise exception 'Actualiza la app antes de guardar costes de los registros.';end if;
   new.worksheet_meta:=jsonb_set(new.worksheet_meta,'{expected_context}',(new.worksheet_meta->'expected_context')-'tc_accrual_rule');
  end if;
  if new.worksheet_meta->'expected_context' is distinct from public.tc_cost_sheet_context(new.work_id)$oldgate$;
 new_gate constant text:=$newgate$  -- Only requests that rendered the posted-actual rule may save a registered-cost worksheet.
  if data->>'actual_mode'='records' then
   if new.worksheet_meta #>> '{expected_context,tc_accrual_rule}' is distinct from 'cutoff-v3'
    then raise exception 'Actualiza la app antes de guardar costes de los registros.';end if;
   new.worksheet_meta:=jsonb_set(new.worksheet_meta,'{expected_context}',(new.worksheet_meta->'expected_context')-'tc_accrual_rule');
  end if;
  if new.worksheet_meta->'expected_context' is distinct from public.tc_cost_sheet_context(new.work_id)$newgate$;
 definition text;
begin
 if (select md5(prosrc) from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure)
    is distinct from '93126717fd0d0b6f1e380d8c84e60d3b' then
   raise exception 'La validación de la planilla cambió. Revisar antes de migrar.';
 end if;
 definition:=pg_get_functiondef('elite_private.tc_check_cost_sheet()'::regprocedure);
 if position(old_text in definition)=0 or position(old_gate in definition)=0 then
   raise exception 'No coincide la regla de costes estimados que se quería sustituir.';
 end if;
 execute replace(replace(definition,old_text,new_text),old_gate,new_gate);
end $patch$;
commit;
