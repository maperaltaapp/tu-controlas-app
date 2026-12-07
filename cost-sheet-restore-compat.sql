-- Extend only the existing exact V4 comparison to normalize the newly nullable
-- worksheet column in old backups. Keep all other recovery code and ACLs intact.
begin;
do $compat$
declare source text; original text; needle text:=quote_literal('cost_includes_indirect')||',value->'||quote_literal('cost_includes_indirect');
begin
 select prosrc into original from pg_proc where oid='public.tc_restore_empty_owner_v4(jsonb)'::regprocedure;
 if md5(original)<>'16b97b6ecbe46fc47fd0e5c046bacbef' then raise exception 'La recuperación V4 cambió. Revisar antes de migrar.';end if;
 source:=pg_get_functiondef('public.tc_restore_empty_owner_v4(jsonb)'::regprocedure);
 if (length(source)-length(replace(source,needle,'')))/length(needle)<>2 then raise exception 'Comparación V4 no reconocida.';end if;
 source:=replace(source,needle,needle||','||quote_literal('worksheet_meta')||',value->'||quote_literal('worksheet_meta'));
 execute source;
end $compat$;
commit;
