begin;
do $hardening$
declare signature text; definition text; original text; key text;
begin
 foreach signature in array array['public.tc_restore_empty_owner_v3(jsonb)','public.tc_restore_empty_owner_v4(jsonb)'] loop
  if to_regprocedure(signature) is null then raise exception 'Missing recovery endpoint: %',signature;end if;
  definition:=pg_get_functiondef(to_regprocedure(signature));original:=definition;
  foreach key in array array['format','version'] loop
   if strpos(definition,'archive->>'''||key||'''<>')=0 then raise exception 'Unexpected recovery header guard: % / %',signature,key;end if;
   definition:=replace(definition,'archive->>'''||key||'''<>','archive->>'''||key||''' is distinct from ');
  end loop;
  if strpos(definition,'archive->>''owner_id''<>uid::text')=0 then raise exception 'Unexpected recovery owner guard: %',signature;end if;
  definition:=replace(definition,'archive->>''owner_id''<>uid::text','archive->>''owner_id'' is distinct from uid::text');
  -- NULL/missing JSON types must reject just like an explicitly wrong type.
  definition:=replace(definition,')<>''object''',') is distinct from ''object''');
  definition:=replace(definition,')<>''array''',') is distinct from ''array''');
  if definition=original then raise exception 'No recovery guard changed';end if;
  execute definition;
 end loop;
end $hardening$;
notify pgrst,'reload schema';
commit;
