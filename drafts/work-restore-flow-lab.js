/* Recovery flow for disposable QA. No default transport or production endpoint. */
(function(root){
'use strict';
const node=typeof module!=='undefined'&&typeof require==='function';
const V4=node?require('../client-backup-v4.js'):root.TCBackupV4;
const Check=node?require('./restore-one-work-check.cjs'):root.TCWorkRestoreCheckLab;
const PROTOCOL='tc-one-work-qalab-v1',UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i,HEX=/^[a-f0-9]{64}$/;
function referencedCompanies(rows){
 const ids=new Set(),pending=[rows];
 while(pending.length){
  const value=pending.pop();
  if(!value||typeof value!=='object')continue;
  for(const [key,item] of Object.entries(value)){
   if((key==='contractor_id'||key==='company_id')&&typeof item==='string'&&item)ids.add(item);
   if(key==='activity_key'&&Array.isArray(item)&&typeof item[2]==='string'&&item[2])ids.add(item[2]);
   if(item&&typeof item==='object')pending.push(item);
  }
 }
 return [...ids].sort();
}
async function sha256(bytes){
 const hash=await root.crypto.subtle.digest('SHA-256',bytes);
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
async function prepare({file,userId,workId,expectedHash,guard,transport,now=()=>Date.now()}){
 if(typeof guard!=='function'||typeof userId!=='string'||typeof workId!=='string'||typeof expectedHash!=='string'||
    !UUID.test(userId)||!UUID.test(workId)||!HEX.test(expectedHash)||!file||typeof file.text!=='function'||
    (Number.isFinite(file.size)&&file.size>60*1024*1024))throw Error('Falta verificar la obra y la copia.');
 if(transport?.mode!=='local-qa'||!['capability','inspect','recover','receipt'].every(n=>typeof transport[n]==='function'))
  return Object.freeze({state:'unavailable'});
 const live=()=>{if(guard()===false)throw Error('Cambió la obra, el archivo o la sesión.')};
 live();
 const cap=await transport.capability();live();
 if(cap?.protocol!==PROTOCOL||cap.owner_id!==userId||typeof cap.session_ref!=='string'||!cap.session_ref||!(cap.expires_at>now()))
  return Object.freeze({state:'unavailable'});
 const valid=()=>{live();if(!(cap.expires_at>now()))throw Error('La comprobación caducó.')};
 const raw=await file.text();valid();
 if(typeof raw!=='string'||new TextEncoder().encode(raw).byteLength>60*1024*1024)throw Error('La copia supera el límite.');
 const archive=JSON.parse(raw);
 const verifier=archive.version===5?(node?require('../certification-backup-v5-draft.js'):root.TCBackupV5Draft):V4;
 if(!verifier?.verify)throw Error('No está disponible el verificador de la copia.');
 await verifier.verify(archive,userId);valid();
 if(![4,5].includes(archive.version)||archive.integrity.sha256!==expectedHash)throw Error('Vuelve a verificar la copia de origen.');
 const scope=Check.selectedWorkRows(archive.tables,workId),name=scope.elite_works[0]?.name;
 if(scope.elite_works.length!==1||typeof name!=='string'||!name.trim())throw Error('No se pudo encontrar la obra.');
 if(['elite_ai_learnings','elite_ai_corrections'].some(table=>archive.tables[table].some(row=>row.work_id===workId)))
  return Object.freeze({state:'blocked'});
 const ids=referencedCompanies(scope),source=new Map(archive.tables.elite_contractors.map(row=>[row.id,row]));
 if(ids.length>100||ids.some(id=>!UUID.test(id)||!source.get(id)?.updated_at))
  return Object.freeze({state:'blocked'});
 const calendars=archive.tables.elite_holiday_calendars;
 if(calendars.length>1||calendars.some(row=>row.user_id!==userId||!Number.isInteger(row.revision)||!row.updated_at))
  return Object.freeze({state:'blocked'});
 const shared={companies:ids.map(id=>({id,updated_at:source.get(id).updated_at})),
  calendar:calendars.map(({revision,updated_at})=>({revision,updated_at}))};
 const counts=Object.fromEntries(Object.entries(scope).map(([table,rows])=>[table,rows.length]));
 const records=Object.values(counts).reduce((a,b)=>a+b,0);
 const body=JSON.stringify({protocol:PROTOCOL,owner_id:userId,work_id:workId,source_sha256:expectedHash,tables:scope,shared});
 const bytes=new TextEncoder().encode(body);
 if(records>2000||bytes.byteLength>5*1024*1024)return Object.freeze({state:'blocked'});
 const digest=await sha256(bytes);valid();
 const binding=Object.freeze({protocol:PROTOCOL,owner_id:userId,work_id:workId,source_sha256:expectedHash,digest,session_ref:cap.session_ref});
 const matches=value=>!!value&&Object.entries(binding).every(([key,want])=>value[key]===want);
 const preview=await transport.inspect({binding,body});valid();
 if(!matches(preview)||preview.records!==records||preview.state!=='ready'||
    typeof preview.review_ref!=='string'||!preview.review_ref||!Number.isFinite(preview.expires_at)||!(preview.expires_at>now()))
  return Object.freeze({state:'blocked'});
 const reviewRef=preview.review_ref,reviewExpires=preview.expires_at;
 const requestKey=Object.freeze({...binding,review_ref:reviewRef});
 const checkExpiry=()=>{valid();if(!(reviewExpires>now()))throw Error('La comprobación caducó.')};
 let state='ready',sending=false;
 const status=()=>Object.freeze({state});
 async function verify(){
  if(!['awaiting-receipt','unconfirmed','confirmed'].includes(state)||sending)return status();
  if(state==='confirmed')return status();
  live();sending=true;
  try{
   const result=await transport.receipt(requestKey);live();
   state=matches(result)&&result.review_ref===reviewRef&&result.state==='committed'&&result.records===records?'confirmed':'unconfirmed';
  }catch{state='unconfirmed';}
  finally{sending=false}
  return status();
 }
 async function confirmAndRecover(confirm){
  if(state!=='ready'||sending)return status();
  if(typeof confirm!=='function')throw Error('Falta confirmar la obra.');
  sending=true;
  try{
   checkExpiry();
   const accepted=await confirm(Object.freeze({workId,name,sourceHash:expectedHash,records,counts:Object.freeze(counts)}));
   checkExpiry();
   if(accepted!==true){state='cancelled';return status();}
   state='awaiting-receipt';
   try{await transport.recover({binding:requestKey,body});}catch{/* Uncertain: no write retry. */}
  }catch(error){if(state==='ready')state='blocked';throw error;}
  finally{sending=false;}
  return verify();
 }
 return Object.freeze({state:'ready',workId,records,counts:Object.freeze(counts),confirmAndRecover,verify,status});
}
const api={prepare,PROTOCOL};
if(node)module.exports=api;else root.TCWorkRestoreFlowLab=api;
})(typeof window==='undefined'?globalThis:window);
