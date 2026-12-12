/* Generate an atomic SQL candidate locally. This script never executes SQL. */
const fs=require('node:fs'),path=require('node:path');
const steps=['certificado-acumulado-prototipo.sql','certificado-copia-v5-prototipo.sql','certificado-transicion-prototipo.sql','certificado-escritura-prototipo.sql','certificado-report-guard.sql'];
const guard=`
do $tc_baseline$
declare checked record;
begin
 for checked in select * from (values
  ('elite_private.daily_activity_guard()','d09aac8571947143ec0ebd2b1ba5a0b5'),
  ('public.tc_export_owner_v3()','f9ca6dd1c8f84d0be0ab4628bd6d531f'),
  ('public.tc_export_owner_v4()','900b2030c50745d954de07ad5a544973'),
  ('public.tc_restore_empty_owner_v4(jsonb)','d00342fa338cb826ddc364426b5ec425'),
  ('public.tc_set_manual_cost(uuid,text,text,jsonb,numeric)','6bd3a3fbb52dd4a8730457c7d2f3f3e6')
 ) required(signature,body_md5) loop
  if (select md5(p.prosrc) from pg_catalog.pg_proc p where p.oid=to_regprocedure(checked.signature))
   is distinct from checked.body_md5 then raise exception 'La base instalada no coincide: %.',checked.signature; end if;
 end loop;
 if to_regclass('public.tc_certification_checkpoints') is not null
  or to_regnamespace('tc_certification_internal') is not null
  or to_regprocedure('public.tc_certification_features()') is not null
  then raise exception 'Las certificaciones fechadas ya están instaladas o hay restos de una instalación.'; end if;
end
$tc_baseline$;
`;
function candidate({baselineGuard=false}={}){
 return 'begin;\n'+(baselineGuard?guard:'')+steps.map(file=>{
  const text=fs.readFileSync(path.join(__dirname,file),'utf8');
  if((text.match(/^begin;$/gim)||[]).length!==1||(text.match(/^commit;$/gim)||[]).length!==1||!/^commit;\s*$/im.test(text))throw Error(file+': envoltorio inesperado');
  return '-- '+file+'\n'+text.replace(/^begin;\s*$/im,'').replace(/^commit;\s*$/im,'').trim();
 }).join('\n\n')+'\ncommit;\n';
}
if(require.main===module)process.stdout.write(candidate({baselineGuard:process.argv.includes('--with-baseline-guard')}));
module.exports=candidate;
