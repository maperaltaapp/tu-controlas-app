-- Zero-weight leaves and milestones are valid; total leaf weight must still be 100%.
begin;
do $$
declare definition text;needle text:=' or ((p->>''weight'')::numeric=0 and coalesce((p->>''milestone'')::boolean,false)=false)';
begin
 select pg_get_functiondef('elite_private.gantt_save_core(uuid,jsonb,integer,boolean,boolean,text)'::regprocedure) into definition;
 if position(needle in definition)=0 then raise exception 'La validación de pesos no coincide con la versión esperada';end if;
 execute replace(definition,needle,'');
end $$;
commit;
