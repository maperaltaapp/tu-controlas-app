/* Local feasibility check only. No database or browser write capability. */
'use strict';
const V4=require('../client-backup-v4.js');
const Preview=require('../client-backup-preview.js');
const files=new Set(['elite_works','elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions',
 'elite_work_checklist_items','elite_daily_reports','elite_incidents','elite_contract_plan_versions','elite_contract_plan_drafts',
 'elite_work_contractors','elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history']);
const canonical=x=>JSON.stringify(x,(_key,value)=>value&&typeof value==='object'&&!Array.isArray(value)?Object.fromEntries(Object.keys(value).sort().map(key=>[key,value[key]])):value);
const knownCompanies=(value,ids)=>{
 if(!value||typeof value!=='object')return;
 if(Array.isArray(value)){for(const item of value)knownCompanies(item,ids);return;}
 for(const [key,item] of Object.entries(value)){
  if((key==='contractor_id'||key==='company_id')&&typeof item==='string'&&item)ids.add(item);
  if(key==='activity_key'&&Array.isArray(item)&&typeof item[2]==='string'&&item[2])ids.add(item[2]);
  knownCompanies(item,ids);
 }
};
async function evaluation({source,destination,workId,userId}){
 const asFile=snapshot=>({text:async()=>JSON.stringify(snapshot)});
 if(source?.version!==4||destination?.version!==4)throw Error('Esta prueba requiere dos copias completas V4.');
 const [origin,base]=await Promise.all([source,destination].map(snapshot=>Preview.inspect({file:asFile(snapshot),userId,exportApi:V4})));
 if(!origin.references_consistent||!base.references_consistent)throw Error('Hay referencias incoherentes en las copias.');
 const selected=source.tables.elite_works.find(row=>row.id===workId);
 if(!selected)throw Error('La obra no aparece en la copia de origen.');
 const taskIds=new Set(source.tables.elite_tasks.filter(row=>row.work_id===workId).map(row=>row.id));
 const existingIds=new Map(V4.sources.filter(([name])=>files.has(name)).map(([name,key])=>[name,new Set(destination.tables[name].map(row=>row[key]))]));
 const counts={},collisions={},companyIds=new Set(),reasons=[];
 for(const [name,key] of V4.sources){
  if(!files.has(name))continue;
  const rows=source.tables[name].filter(row=>name==='elite_works'?row.id===workId:name==='elite_history'?
   (['elite_works','elite_work_plans'].includes(row.entity_type)&&row.entity_id===workId||row.entity_type==='elite_tasks'&&taskIds.has(row.entity_id)):
   row.work_id===workId);
  counts[name]=rows.length;
  if(name!=='elite_history'){
   const taken=existingIds.get(name),conflicts=rows.filter(row=>taken.has(row[key])).length;
   if(conflicts)collisions[name]=conflicts;
  }
  knownCompanies(rows,companyIds);
 }
 if(Object.hasOwn(collisions,'elite_works'))reasons.push('work-already-present');
 if(Object.keys(collisions).some(table=>table!=='elite_works'))reasons.push('existing-record-ids');
 const fromCompanies=new Map(source.tables.elite_contractors.map(row=>[row.id,row]));
 const toCompanies=new Map(destination.tables.elite_contractors.map(row=>[row.id,row]));
 let missingCompanies=0,changedCompanies=0;
 for(const id of companyIds){
  if(!fromCompanies.has(id)||!toCompanies.has(id)){missingCompanies++;continue;}
  if(canonical(fromCompanies.get(id))!==canonical(toCompanies.get(id)))changedCompanies++;
 }
 if(missingCompanies)reasons.push('company-dependency-missing');
 if(changedCompanies)reasons.push('company-dependency-different');
 if(canonical(source.tables.elite_holiday_calendars)!==canonical(destination.tables.elite_holiday_calendars))reasons.push('shared-calendar-different');
 if(source.tables.elite_ai_learnings.some(row=>row.work_id===workId)||source.tables.elite_ai_corrections.some(row=>row.work_id===workId))reasons.push('work-ai-dependency-unplanned');
 return {workId,counts,collisions,requiredCompanies:companyIds.size,missingCompanies,changedCompanies,
  reasons,checkedSubsetConsistent:reasons.length===0,restoreEnabled:false,mode:'draft-local-readonly'};
}
module.exports={evaluation};
