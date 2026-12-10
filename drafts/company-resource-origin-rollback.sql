-- Disables future saves through the new endpoint; keeps all approved business records.
begin;
drop function public.tc_save_contract_resource(uuid,uuid,timestamptz,jsonb,jsonb);
commit;
