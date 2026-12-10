/* Disable writes and restore the known report guard. Keep receipts and work. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),base=__dirname;
const read=file=>fs.readFileSync(path.join(base,file),'utf8').trim();
const md5=(sql,tag)=>crypto.createHash('md5').update(sql.split(tag)[1]).digest('hex');
const guard=md5(read('report-guard.sql'),'$function$');
const specs=[
 ['capability()','$cap$'],
 ['prepare(text,uuid)','$prepare$'],
 ['confirm(text,uuid,uuid)','$confirm$'],
 ['receipt(uuid,uuid)','$receipt$']
];
const api=read('api.sql'),original=read('original-report-guard.sql');
const proof=[["elite_private.daily_activity_guard()",guard],
 ...specs.map(([sig,tag])=>['public.tc_work_restore_v1_'+sig,md5(api,tag)])];
const checks=proof.map(([sig,hash])=>"  if (select md5(prosrc) from pg_proc where oid=to_regprocedure('"+sig+"')) is distinct from '"+hash+"' then raise exception 'La versión activa cambió. No se revirtió nada.';end if;").join('\n');
fs.writeFileSync(path.join(base,'rollback.sql'),[
 '-- BETA-F8: disable only this release. No customer data is deleted.',
 'begin;',"do $rollback$\nbegin\n"+checks+"\nend\n$rollback$;",
 'update elite_private.tc_work_restore_v1_beta set enabled=false where enabled;',
 'revoke execute on function public.tc_work_restore_v1_capability(),public.tc_work_restore_v1_prepare(text,uuid),public.tc_work_restore_v1_confirm(text,uuid,uuid) from authenticated;',
 original,
 "notify pgrst, 'reload schema';","commit;",""
].join('\n\n'));
