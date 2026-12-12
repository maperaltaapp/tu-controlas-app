-- PROTOTIPO LOCAL para pausar solo guardados de nuevas revisiones.
-- Mantiene lectura por corte, copia completa V5 y recuperación; no borra datos.
begin;
revoke execute on function public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) from authenticated;
revoke execute on function tc_certification_internal.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer) from authenticated;
commit;
