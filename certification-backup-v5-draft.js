/* Prototipo local de validación de la copia V5. No conectado a la beta. */
(function(root,factory){const common=typeof module==='object'&&module.exports;const api=factory(root,common?require('./client-backup-v4.js'):root.TCBackupV4);if(common)module.exports=api;else root.TCBackupV5Draft=api;})(typeof window==='undefined'?globalThis:window,function(root,V4){
'use strict';
const key='tc_certification_checkpoints', MAX_ROWS=120000,MAX_BYTES=60*1024*1024;
const sources=Object.freeze([...V4.sources,[key,'id']]);
const uuid=/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const fields=['amount','cutoff','id','recorded_at','revision','user_id','work_id'];
const realDate=date=>typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date))&&new Date(date).toISOString().slice(0,10)===date;
function check(snapshot,owner){
 if(!snapshot||snapshot.version!==5||typeof owner!=='string'||!uuid.test(owner)||snapshot.owner_id!==owner)throw Error('Copia V5 incompatible o de otra cuenta.');
 if(!snapshot.tables||!snapshot.counts)throw Error('Faltan tablas o recuentos.');
 const {[key]:rows,...tables}=snapshot.tables,{[key]:count,...counts}=snapshot.counts;
 const base=V4.check({...snapshot,version:4,tables,counts},owner);
 if(!Array.isArray(rows)||count!==rows.length||base+count>MAX_ROWS)throw Error('Recuento de certificaciones no válido.');
 const works=new Set(tables.elite_works.map(row=>row.id)),ids=new Set(),versions=new Map();
 for(const row of rows){
  if(!row||Object.keys(row).sort().join()!==fields.join()||row.user_id!==owner||!uuid.test(row.id)||!uuid.test(row.work_id)||!works.has(row.work_id))
   throw Error('Certificación sin obra de la cuenta o con campos no válidos.');
  if(!Number.isSafeInteger(row.revision)||row.revision<1||ids.has(row.id))throw Error('Revisión de certificación duplicada o no válida.');
  const amount=typeof row.amount==='number'||typeof row.amount==='string'?String(row.amount):'';
  if(!/^\d{1,11}(?:\.\d{1,2})?$/.test(amount)||Number(amount)>10000000000||
    !realDate(row.cutoff)||row.cutoff<'2000-01-01'||typeof row.recorded_at!=='string'||
    !Number.isFinite(Date.parse(row.recorded_at)))throw Error('Fecha o importe certificado no válido.');
  ids.add(row.id);
  if(!versions.has(row.work_id))versions.set(row.work_id,new Set());
  if(versions.get(row.work_id).has(row.revision))throw Error('Revisión de certificación duplicada.');
  versions.get(row.work_id).add(row.revision);
 }
 return base+count;
}
async function digest(data){
 if(!root.crypto?.subtle?.digest)throw Error('SHA-256 no está disponible.');
 const encoded=new TextEncoder().encode(JSON.stringify(data));
 if(encoded.byteLength>MAX_BYTES)throw Error('Copia demasiado grande.');
 return [...new Uint8Array(await root.crypto.subtle.digest('SHA-256',encoded))].map(x=>x.toString(16).padStart(2,'0')).join('');
}
async function build({userId,read,guard=()=>{}}){
 guard();const data=await read();guard();
 const count=check(data,userId);
 if(typeof data.exported_at!=='string'||!Number.isFinite(Date.parse(data.exported_at)))throw Error('Fecha de la copia no válida.');
 const {format,version,owner_id,exported_at,counts,tables}=data;
 const snapshot={format,version,owner_id,exported_at,counts,tables,restoration_supported:true,restoration_mode:'empty_account_only'};
 snapshot.integrity={algorithm:'SHA-256',sha256:await digest(snapshot)};guard();
 const json=JSON.stringify(snapshot);
 if(new TextEncoder().encode(json).byteLength>MAX_BYTES)throw Error('Copia demasiado grande.');
 const filename='tu-controlas-copia-'+new Date(exported_at).toISOString().replace(/[:.]/g,'-')+'-'+snapshot.integrity.sha256.slice(0,12)+'.json';
 return {snapshot,json,records:count,filename};
}
async function verify(snapshot,userId){
 check(snapshot,userId);
 const {integrity,...body}=snapshot;
 if(integrity?.algorithm!=='SHA-256'||!/^[a-f0-9]{64}$/.test(integrity.sha256)||await digest(body)!==integrity.sha256)
  throw Error('La comprobación de integridad no coincide.');
 return true;
}
return {sources,build,check,verify,download:(result,config)=>V4.download(result,config)};
});
