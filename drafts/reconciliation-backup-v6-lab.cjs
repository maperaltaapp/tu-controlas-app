/* Local archive and one-work validation only; not wired into deployed beta. */
(function(root,factory){
 const common=typeof module==='object'&&module.exports;
 const api=factory(root,common?require('../client-backup-v4.js'):root.TCBackupV4,
  common?require('../certification-backup-v5-draft.js'):root.TCBackupV5Draft);
 if(common)module.exports=api;else root.TCReconciliationBackupV6Lab=api;
})(typeof window==='undefined'?globalThis:window,function(root,V4,V5){
'use strict';
const R='tc_cost_reconciliations',A='tc_cost_reconciliation_adjustments';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const hex=/^[a-f0-9]{64}$/;
const encoder=new TextEncoder(),bytes=value=>encoder.encode(JSON.stringify(value)).byteLength;
async function signature(body){
 if(!root.crypto?.subtle?.digest)throw Error('SHA-256 no está disponible.');
 const digest=await root.crypto.subtle.digest('SHA-256',encoder.encode(JSON.stringify(body)));
 return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
}
const sources=Object.freeze([...V5.sources,[R,'id'],[A,'id']]);
const own=(o,k)=>Object.hasOwn(o,k);
const plain=v=>v!==null&&typeof v==='object'&&!Array.isArray(v);
const text=(v,max)=>typeof v==='string'&&v.trim().length>0&&[...v.trim()].length<=max;
const date=v=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
const timestamp=v=>typeof v==='string'&&Number.isFinite(Date.parse(v));
const scalar=v=>v===null||typeof v==='boolean'||typeof v==='string'||typeof v==='number'&&Number.isFinite(v);
const field=new Set(['actual','pending','updated','quantity','price']);
const hasFields=(row,fields)=>plain(row)&&Object.keys(row).length===fields.length&&fields.every(k=>own(row,k));
const rFields=['id','user_id','work_id','as_of','source_fingerprint','source_name','comparison','created_at'];
const aFields=['id','user_id','work_id','reconciliation_id','line_index','field_key','revision','previous_adjustment_id',
 'previous_value','adjusted_value','justification','source_reference','created_at'];
function structuredOnly(obj,depth=0){
 if(depth>32)throw Error('Comparación demasiado anidada.');
 if(!obj||typeof obj!=='object')return;
 for(const [key,value] of Object.entries(obj)){
  if(/(?:^|_)(?:password|passwd|passphrase|credentials?|secret|token|jwt|api_key|private_key|service_role|authorization|file_bytes|raw_file|document_blob)(?:$|_)/i.test(key))
   throw Error('Se encontró un dato no exportable.');
  structuredOnly(value,depth+1);
 }
}
function checkV6(snapshot,uid){
 if(!uuid.test(uid)||snapshot?.version!==6||snapshot.owner_id!==uid||!plain(snapshot.tables)||!plain(snapshot.counts))
  throw Error('Copia V6 incompatible o de otra cuenta.');
 const {[R]:recs,[A]:adjustments,...tables}=snapshot.tables,{[R]:nr,[A]:na,...counts}=snapshot.counts;
 const base=V5.check({...snapshot,version:5,tables,counts},uid);
 if(!Array.isArray(recs)||!Array.isArray(adjustments)||nr!==recs.length||na!==adjustments.length||base+nr+na>120000)
  throw Error('Falta el historial o sus recuentos.');
 const works=new Set(tables.elite_works.map(w=>w.id)),parents=new Map(),origins=new Set(),ids=new Set(),last=new Map();
 for(const row of recs){
  if(!hasFields(row,rFields)||!uuid.test(row.id)||row.user_id!==uid||!uuid.test(row.work_id)||!works.has(row.work_id)||
     !date(row.as_of)||!hex.test(row.source_fingerprint)||!text(row.source_name,200)||!Array.isArray(row.comparison)||
     row.comparison.length>200||bytes(row.comparison)>1048576||!timestamp(row.created_at)||parents.has(row.id))
    throw Error('Conciliación inválida o sin obra de la cuenta.');
  const origin=JSON.stringify([row.work_id,row.as_of,row.source_fingerprint]);
  if(origins.has(origin))throw Error('Conciliación duplicada.');
  structuredOnly(row.comparison);
  origins.add(origin);parents.set(row.id,row);
 }
 for(const row of [...adjustments].sort((a,b)=>(a?.revision??0)-(b?.revision??0))){
  if(!hasFields(row,aFields)||!uuid.test(row.id)||row.user_id!==uid||ids.has(row.id)||
     !Number.isInteger(row.revision)||row.revision<1||row.revision>1000||
     !Number.isInteger(row.line_index)||row.line_index<0||row.line_index>=200||!field.has(row.field_key)||
     !scalar(row.previous_value)||!scalar(row.adjusted_value)||bytes(row.previous_value)>1000||bytes(row.adjusted_value)>1000||
     !timestamp(row.created_at)||!text(row.justification,500)||!text(row.source_reference,300))
    throw Error('Ajuste de conciliación inválido.');
  const parent=parents.get(row.reconciliation_id);
  const values=parent?.comparison[row.line_index]?.source_values;
  if(parent?.work_id!==row.work_id||!plain(values)||!own(values,row.field_key))throw Error('Falta la fuente de un ajuste.');
  const key=JSON.stringify([row.reconciliation_id,row.line_index,row.field_key]),prior=last.get(key);
  if(row.revision!==(prior?.revision??0)+1||row.previous_adjustment_id!==(prior?.id??null)||
     row.previous_value!==(prior?prior.adjusted_value:values[row.field_key]))throw Error('La cadena de ajustes no coincide.');
  ids.add(row.id);last.set(key,row);
 }
 return base+nr+na;
}
async function build(payload,uid){
 const records=checkV6(payload,uid);
 if(!timestamp(payload.exported_at))throw Error('Fecha de exportación inválida.');
 const body={format:payload.format,version:6,owner_id:uid,exported_at:payload.exported_at,
  counts:payload.counts,tables:payload.tables};
 if(bytes(body)>60*1024*1024-256)throw Error('Copia demasiado grande.');
 return {records,snapshot:{...body,integrity:{algorithm:'SHA-256',sha256:await signature(body)}}};
}
async function verify(snapshot,uid){
 if(bytes(snapshot)>60*1024*1024)throw Error('Copia demasiado grande.');
 checkV6(snapshot,uid);
 const {integrity,...body}=snapshot;
 if(integrity?.algorithm!=='SHA-256'||!hex.test(integrity.sha256)||integrity.sha256!==await signature(body))
  throw Error('La comprobación de integridad no coincide.');
 return true;
}
async function inspectWork(snapshot,uid,workId){
 if(!uuid.test(workId))throw Error('Obra inválida.');
 if(snapshot?.version===4)await V4.verify(snapshot,uid);
 else if(snapshot?.version===5)await V5.verify(snapshot,uid);
 else if(snapshot?.version===6)await verify(snapshot,uid);
 else throw Error('Versión de copia incompatible.');
 if(snapshot.tables.elite_works.filter(w=>w.id===workId).length!==1)throw Error('No se encontró la obra.');
 if(snapshot.version!==6)return {version:snapshot.version,history:'not_in_format'};
 const recs=snapshot.tables[R].filter(r=>r.work_id===workId),adjustments=snapshot.tables[A].filter(r=>r.work_id===workId);
 if(recs.length+adjustments.length>2000||bytes(recs)+bytes(adjustments)>5242880)throw Error('Historial demasiado grande.');
 return {version:6,history:'included',reconciliations:recs,adjustments};
}
return {sources,build,verify,inspectWork,checkV6};
});
