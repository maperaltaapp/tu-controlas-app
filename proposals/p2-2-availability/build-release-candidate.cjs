/* Compile one exact, transactional review artifact. This script never deploys. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const sources=['reservation-review-context.sql','reservation-review-guard.sql',
 'reservation-review-write.sql','gantt-incidents-review.sql'];
const before='015960e56224aefaeb63f415eacaf63c';
const preflight=`do $preflight$
begin
 if (select md5(p.prosrc) from pg_catalog.pg_proc p
     where p.oid=to_regprocedure('public.tc_save_gantt_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb)'))
    is distinct from '${before}' then
  raise exception 'La revisión base del Gantt no coincide con la versión de beta ensayada.';
 end if;
 if not exists(
  select 1 from pg_catalog.pg_attribute a where a.attrelid=to_regclass('public.elite_work_contractors')
  and a.attname='activity_id' and a.atttypid=to_regtype('text') and not a.attisdropped
 ) then raise exception 'La columna de actividad no coincide con la versión ensayada.';end if;
end;
$preflight$;\n`;
const pieces=sources.map(name=>{
 const input=fs.readFileSync(path.join(__dirname,name),'utf8');
 assert.equal([...input.matchAll(/^begin;$/gm)].length,1,name+' must have exactly one top-level BEGIN');
 assert.match(input,/^commit;\s*$/m);
 return input.replace(/^begin;\r?\n/m,'').replace(/^commit;\s*$/m,'').trimEnd();
});
const content='-- Candidata generada P2-2. No es una migración automática ni autorización de despliegue.\n'+
 '-- Haz coincidir archivos, huella y evidencia de QA con este único artefacto.\n'+
 'begin;\n'+preflight+'\n'+pieces.join('\n\n')+'\ncommit;\n';
const target=path.join(__dirname,'release-candidate.sql');
if(process.argv.includes('--write'))fs.writeFileSync(target,content);
else assert.equal(fs.readFileSync(target,'utf8'),content,'The exact review artifact must match its four SQL sources');
