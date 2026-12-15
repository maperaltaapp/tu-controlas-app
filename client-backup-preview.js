/* TU CONTROLAS: inspección LOCAL de exportaciones; jamás escribe ni envía datos a servidor. */
(function(root){
'use strict';
const SIZE_LIMIT=60*1024*1024;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const MAX_WARNINGS=20;
const WORK_SECTIONS={
 elite_tasks:'Tareas',
 elite_work_plans:'Planificación de obra',
 elite_plan_versions:'Versiones y borradores',
 elite_contract_plan_versions:'Versiones y borradores',
 elite_contract_plan_drafts:'Versiones y borradores',
 elite_work_checklist_items:'Filas de listas de comprobación',
 elite_daily_reports:'Partes',
 elite_incidents:'Incidencias',
 elite_work_contractors:'Empresas y recursos asignados',
 elite_work_economic_entries:'Apuntes económicos',
 tc_cost_forecast_snapshots:'Previsiones guardadas',
 tc_certification_checkpoints:'Certificaciones por fecha',
 tc_cost_reconciliations:'Conciliaciones de costes',
 tc_cost_reconciliation_adjustments:'Ajustes y justificantes'
};
async function verifiedFile({file,userId,exportApi,guard}){
 guard();
 if(!file||typeof file.text!=='function')throw Error('Selecciona un archivo JSON válido.');
 if(Number.isFinite(file.size)&&file.size>SIZE_LIMIT)throw Error('Archivo demasiado grande para comprobar en este dispositivo.');
 if(!exportApi?.verify||!Array.isArray(exportApi.sources))throw Error('No está disponible el verificador de copias.');
 const raw=await file.text();
 if(typeof raw!=='string'||new TextEncoder().encode(raw).byteLength>SIZE_LIMIT)throw Error('El archivo supera el límite permitido.');
 let snapshot;
 try{snapshot=JSON.parse(raw)}catch{throw Error('El archivo no es un JSON válido.');}
 guard();await exportApi.verify(snapshot,userId);guard();return snapshot;
}
async function buildWorkCopy({file,userId,exportApi,workId,expectedHash,guard=()=>{}}){
 const snapshot=await verifiedFile({file,userId,exportApi,guard});
 if(![3,4,5,6].includes(snapshot.version)||!expectedHash||snapshot.integrity?.sha256!==expectedHash)
  throw Error('Vuelve a verificar la copia de origen.');
 const work=snapshot.tables.elite_works.filter(row=>row.id===workId);
 if(work.length!==1)throw Error('No se pudo encontrar la obra en la copia.');
 const tables={elite_works:work};
 for(const [name] of exportApi.sources)if(Object.hasOwn(WORK_SECTIONS,name))tables[name]=snapshot.tables[name].filter(row=>row.work_id===workId);
 const copy={
  format:'tu-controlas-obra-consulta',version:1,restoration_supported:false,
  source_version:snapshot.version,source_exported_at:snapshot.exported_at,source_sha256:expectedHash,
  work_id:workId,counts:Object.fromEntries(Object.entries(tables).map(([name,rows])=>[name,rows.length])),tables
 };
 const bytes=new TextEncoder().encode(JSON.stringify(copy));
 if(bytes.byteLength>SIZE_LIMIT)throw Error('La copia de obra supera el tamaño permitido.');
 const digest=await root.crypto.subtle.digest('SHA-256',bytes);guard();
 const sha256=[...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
 return {json:JSON.stringify({...copy,integrity:{algorithm:'SHA-256',sha256}}),filename:'tu-controlas-obra-'+sha256.slice(0,12)+'.json'};
}
function exactRevision(value){
 if(typeof value!=='string')return null;
 // Normalize UTC spelling, without rounding away microseconds of a row revision.
 const match=/^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}:\d{2})(?:\.(\d{1,6}))?(?:Z|\+00(?::?00)?)$/.exec(value);
 return match?match[1]+'T'+match[2]+'.'+(match[3]||'').padEnd(6,'0')+'Z':null;
}
function workCompanyIds(rows){
 const result=new Set(),pending=[rows];
 while(pending.length){
  const value=pending.pop();
  if(!value||typeof value!=='object')continue;
  for(const [key,item] of Object.entries(value)){
   if((key==='contractor_id'||key==='company_id')&&typeof item==='string'&&item)result.add(item);
   if(key==='activity_key'&&Array.isArray(item)&&typeof item[2]==='string'&&item[2])result.add(item[2]);
   if(item&&typeof item==='object')pending.push(item);
  }
 }
 return [...result].sort();
}
async function checkWorkRecovery({file,userId,exportApi,workId,expectedHash,guard=()=>{},read}){
 if(!UUID.test(workId)||!UUID.test(userId)||typeof read!=='function')throw Error('No se puede comprobar la obra.');
 const snapshot=await verifiedFile({file,userId,exportApi,guard});
 if(![4,5].includes(snapshot.version)||!expectedHash||snapshot.integrity?.sha256!==expectedHash)
  throw Error('Vuelve a verificar la copia de origen.');
 const work=snapshot.tables.elite_works.find(row=>row.id===workId);
 if(!work)throw Error('La obra seleccionada no aparece en la copia.');
 const owner='user_id=eq.'+encodeURIComponent(userId);
 const scopedRead=async(table,q)=>{guard();const rows=await read(table,q);guard();if(!Array.isArray(rows))throw Error('No se pudo verificar el destino.');return rows;};
 const existing=await scopedRead('elite_works','select=id,user_id&'+owner+'&id=eq.'+encodeURIComponent(workId)+'&limit=1');
 if(existing.length>1||existing.some(row=>row.id!==workId||row.user_id!==userId))throw Error('No se pudo verificar el destino.');
 if(existing.length)return {workId,state:'exists',restoreEnabled:false};
 const tables=snapshot.tables;
 if(['elite_ai_learnings','elite_ai_corrections'].some(table=>tables[table].some(row=>row.work_id===workId)))
  return {workId,state:'unverified',restoreEnabled:false};
 const scoped=[work];
 for(const table of [...Object.keys(WORK_SECTIONS),'elite_plan_exceptions'])for(const row of tables[table]||[]){
  if(row.work_id===workId)scoped.push(row);
 }
 const ids=workCompanyIds(scoped);
 if(ids.length>100||ids.some(id=>!UUID.test(id)))return {workId,state:'unverified',restoreEnabled:false};
 const expected=new Map(tables.elite_contractors.filter(row=>ids.includes(row.id)).map(row=>[row.id,exactRevision(row.updated_at)]));
 const sourceCalendars=tables.elite_holiday_calendars;
 if(ids.some(id=>!expected.get(id))||sourceCalendars.length>1||sourceCalendars.some(row=>!exactRevision(row.updated_at)||!Number.isInteger(row.revision)))
  return {workId,state:'unverified',restoreEnabled:false};
 const companyReads=[];
 for(let offset=0;offset<ids.length;offset+=25){
  companyReads.push(scopedRead('elite_contractors','select=id,user_id,updated_at&'+owner+'&id=in.('+ids.slice(offset,offset+25).join(',')+')'));
 }
 const [calendar,...groups]=await Promise.all([
  scopedRead('elite_holiday_calendars','select=user_id,revision,updated_at&'+owner+'&limit=1'),...companyReads
 ]);
 const companies=groups.flat();
 const companiesMatch=companies.length===ids.length&&new Set(companies.map(row=>row.id)).size===ids.length&&
  companies.every(row=>row.user_id===userId&&expected.has(row.id)&&exactRevision(row.updated_at)===expected.get(row.id));
 const calendarMatches=calendar.length===sourceCalendars.length&&calendar.every(row=>row.user_id===userId&&
   row.revision===sourceCalendars[0].revision&&exactRevision(row.updated_at)===exactRevision(sourceCalendars[0].updated_at));
 return {workId,state:companiesMatch&&calendarMatches?'basic-check':'unverified',restoreEnabled:false};
}
async function inspect({file,userId,exportApi=root.TCExport}){
 const snapshot=await verifiedFile({file,userId,exportApi,guard:()=>{}});
 const tables=snapshot.tables;
 const perWork=new Map(tables.elite_works.filter(row=>row.id!=null).map(row=>[row.id,{id:row.id,name:typeof row.name==='string'?row.name:'',sections:new Map()}]));
 const works=new Set(perWork.keys());
 const tasks=new Map(tables.elite_tasks.map(row=>[row.id,row]));
 const contractors=new Set(tables.elite_contractors.map(row=>row.id));
 const controls=new Map(tables.elite_work_contractors.map(row=>[row.id,row]));
 const reports=new Map(tables.elite_daily_reports.map(row=>[row.id,row]));
 const counts=Object.fromEntries(exportApi.sources.map(([name])=>[name,tables[name].length]));
 const warnings=[];
 let records=0,issueCount=0;
 const warn=message=>{issueCount++;if(warnings.length<MAX_WARNINGS)warnings.push(message);};
 for(const [name,primary] of exportApi.sources){
  const keys=primary.split(',');
  const seen=new Set();
  for(const row of tables[name]){
   records++;
   const section=Object.hasOwn(WORK_SECTIONS,name)?WORK_SECTIONS[name]:null,scope=section?perWork.get(row.work_id):null;
   if(scope)scope.sections.set(section,(scope.sections.get(section)||0)+1);
   const id=JSON.stringify(keys.map(k=>row[k]??null));
   if(keys.some(k=>row[k]===undefined||row[k]===null))warn(name+': registro sin clave completa');
   if(seen.has(id))warn(name+': clave duplicada');
   seen.add(id);
   if(name!=='elite_works'&&row.work_id!=null&&!works.has(row.work_id))warn(name+': referencia a obra ausente');
   if(name==='elite_tasks'){
    if(row.previous_task_id!=null){
     const predecessor=tasks.get(row.previous_task_id);
     if(!predecessor)warn(name+': tarea predecesora ausente');
     else if(predecessor.work_id!==row.work_id)warn(name+': tarea predecesora de otra obra');
    }
    if(row.control_id!=null){
     const control=controls.get(row.control_id);
     if(!control||control.work_id!==row.work_id)warn(name+': asignación de empresa ausente o de otra obra');
    }
   }
   if(name==='elite_work_contractors'&&row.contractor_id!=null&&!contractors.has(row.contractor_id))
    warn(name+': empresa asignada ausente');
   if(name==='elite_incidents'){
    if(row.work_id==null&&row.contractor_id==null)warn(name+': incidencia sin obra ni empresa');
    if(row.contractor_id!=null&&!contractors.has(row.contractor_id))warn(name+': empresa vinculada ausente');
    if(row.report_id!=null){
     const report=reports.get(row.report_id);
     if(row.work_id==null||!report||report.work_id!==row.work_id)warn(name+': parte vinculado ausente o de otra obra');
    }
   }
   if(name==='elite_work_plans'&&Array.isArray(row.phases)){
    // Validate only the CURRENT plan. Historical baselines may legitimately refer
    // to removed activities and must remain exportable for traceability.
    const phaseIds=new Set(),linkedTasks=new Set();
    for(const phase of row.phases){
     if(!phase||typeof phase!=='object'||Array.isArray(phase)){
      warn(name+': actividad Gantt no válida');continue;
     }
     if(phase.id!=null){
      if(phaseIds.has(phase.id))warn(name+': identificador de actividad Gantt duplicado');
      phaseIds.add(phase.id);
     }
    }
    for(const phase of row.phases){
     if(!phase||typeof phase!=='object'||Array.isArray(phase))continue;
     if(phase.task_id!=null){
      const task=tasks.get(phase.task_id);
      if(!task||task.work_id!==row.work_id)warn(name+': actividad Gantt vinculada a tarea ausente o de otra obra');
      if(linkedTasks.has(phase.task_id))warn(name+': tarea vinculada a varias actividades Gantt');
      linkedTasks.add(phase.task_id);
     }
     if(phase.contractor_id!=null&&!contractors.has(phase.contractor_id))
      warn(name+': actividad Gantt con subcontrata ausente');
     if(phase.parent_id!=null&&!phaseIds.has(phase.parent_id))
      warn(name+': actividad Gantt con fase principal ausente');
     if(Array.isArray(phase.depends_on)){
      for(const predecessor of phase.depends_on){
       if(!phaseIds.has(predecessor)||predecessor===phase.id)
        warn(name+': actividad Gantt con dependencia ausente o sobre sí misma');
      }
     }
    }
   }
  }
 }
 return {
  valid:true,owner_id:snapshot.owner_id,version:snapshot.version,
  exported_at:snapshot.exported_at,sha256:snapshot.integrity?.sha256,table_count:exportApi.sources.length,
  records,counts,warnings,issue_count:issueCount,works:[...perWork.values()].map(({id,name,sections})=>({id,name,sections:[...sections]})),
  references_consistent:issueCount===0,warnings_truncated:issueCount>warnings.length,
  restoration_supported:[3,4,5].includes(snapshot.version)&&snapshot.restoration_supported===true,
  message:'Integridad SHA-256 comprobada en este dispositivo. '+(issueCount?'Se detectaron incoherencias entre registros. ':'')+'No se han restaurado ni subido datos.'
 };
}
root.TCBackupPreview={inspect,buildWorkCopy,checkWorkRecovery};
if(typeof module!=='undefined')module.exports=root.TCBackupPreview;
})(typeof window==='undefined'?globalThis:window);
