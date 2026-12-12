/* Local feasibility check only. No database or browser write capability. */
(function(root){
'use strict';
const isNode=typeof module!=='undefined'&&typeof require==='function';
const V4=isNode?require('../client-backup-v4.js'):root.TCBackupV4;
const V5=isNode?(()=>{try{return require('../certification-backup-v5-draft.js')}catch{return null}})():root.TCBackupV5Draft;
const Preview=isNode?require('../client-backup-preview.js'):root.TCBackupPreview;
const files=new Set(['elite_works','elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions',
 'elite_work_checklist_items','elite_daily_reports','elite_incidents','elite_contract_plan_versions','elite_contract_plan_drafts',
 'elite_work_contractors','elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history','tc_certification_checkpoints']);
const tablePolicy=Object.freeze({
 ...Object.fromEntries([...files].map(name=>[name,'selected-work'])),
 elite_contractors:'shared-read-only',elite_holiday_calendars:'shared-read-only',
 elite_capacity_reviews:'account-not-restored',elite_task_orders:'account-not-restored',elite_ai_agent_settings:'account-not-restored',
 elite_ai_learnings:'blocked-if-linked',elite_ai_corrections:'blocked-if-linked',
 elite_ai_learning_history:'parent-dependency',elite_ai_correction_history:'parent-dependency'
});
if(V4.sources.some(([name])=>!Object.hasOwn(tablePolicy,name))||!Object.hasOwn(tablePolicy,'tc_certification_checkpoints'))
 throw Error('Hay una tabla V4 sin criterio para recuperación individual.');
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
// Diagnose exact references used by the current valuation and approved Gantt
// readers. A reference never imports another work, even from the same account.
function inspectFinancialLinks(tables,workId){
 const by=(table)=>new Map(tables[table].map(row=>[row.id,row]));
 const plans=tables.elite_work_plans.filter(row=>row.work_id===workId);
 const forecasts=by('tc_cost_forecast_snapshots'),entries=by('elite_work_economic_entries');
 const reports=by('elite_daily_reports'),assignments=by('elite_work_contractors');
 const counts={};
 const flag=kind=>{counts[kind]=(counts[kind]||0)+1};
 for(const plan of plans)for(const v of plan.reference_versions||[]){
  if(v.economic_id==null||v.economic_id==='')continue;
  const snapshot=forecasts.get(v.economic_id);
  if(!snapshot||snapshot.work_id!==workId||
   !(v.kind==='contractual'&&snapshot.snapshot_type==='offer'||v.kind==='planned'&&['pm_initial','baseline'].includes(snapshot.snapshot_type)))
   flag('planning-cost-reference');
 }
 const links=new Map(),children=new Set();
 for(const entry of entries.values()){
  if(entry.work_id!==workId||entry.kind!=='accrual')continue;
  const input=entry.valuation?.input;
  if(!input){flag('valuation-context');continue}
  const report=reports.get(input.report_id),assignment=assignments.get(input.assignment_id);
  if(!report||report.work_id!==workId)flag('valuation-report');
  if(!assignment||assignment.work_id!==workId)flag('valuation-assignment');
  else if(!assignment.economic_terms?.some(term=>term.id===input.terms_id))flag('valuation-rate');
  if(input.covered_by!=null){
   const cost=entries.get(input.covered_by);
   if(!cost||cost.work_id!==workId||cost.kind!=='actual'||cost.valuation)flag('valuation-covered-cost');
  }else if(input.covered===true&&!input.void)flag('valuation-covered-cost');
  if(input.previous_id!=null){
   const parent=entries.get(input.previous_id),past=parent?.valuation?.input;
   if(!parent||parent.kind!=='accrual'||parent.work_id!==workId||!past||past.report_id!==input.report_id||
    canonical(past.activity_key)!==canonical(input.activity_key)||children.has(input.previous_id))
    flag('valuation-revision');
   else{links.set(entry.id,input.previous_id);children.add(input.previous_id)}
  }
 }
 const done=new Set();
 for(const id of links.keys()){
  const path=new Set();let next=id;
  while(links.has(next)&&!done.has(next)){
   if(path.has(next)){flag('valuation-revision-cycle');break}
   path.add(next);next=links.get(next);
  }
  for(const node of path)done.add(node);
 }
 return counts;
}
// Shared by the diagnostic and the native trial. The actual restore endpoint
// must derive and validate the scope again; this result grants no permissions.
function selectedWorkRows(tables,workId){
 const taskIds=new Set(tables.elite_tasks.filter(row=>row.work_id===workId).map(row=>row.id));
 const assignmentIds=new Set(tables.elite_work_contractors.filter(row=>row.work_id===workId).map(row=>row.id));
 const selected={};
 for(const name of files){
  selected[name]=(tables[name]||[]).filter(row=>name==='elite_works'?row.id===workId:name==='elite_history'?
   (['elite_works','elite_work_plans'].includes(row.entity_type)&&row.entity_id===workId||
     row.entity_type==='elite_tasks'&&taskIds.has(row.entity_id)||
     row.entity_type==='elite_work_contractors'&&assignmentIds.has(row.entity_id)):
   row.work_id===workId);
 }
 return selected;
}
async function evaluation({source,destination,workId,userId}){
 const asFile=snapshot=>({text:async()=>JSON.stringify(snapshot)});
 const verifier=snapshot=>snapshot?.version===5?V5:V4;
 if(![4,5].includes(source?.version)||destination?.version!==source.version||!verifier(source)?.verify)throw Error('Esta prueba requiere dos copias completas compatibles.');
 const api=verifier(source),[origin,base]=await Promise.all([source,destination].map(snapshot=>Preview.inspect({file:asFile(snapshot),userId,exportApi:verifier(snapshot)})));
 if(!origin.references_consistent||!base.references_consistent)throw Error('Hay referencias incoherentes en las copias.');
 const selected=source.tables.elite_works.find(row=>row.id===workId);
 if(!selected)throw Error('La obra no aparece en la copia de origen.');
 const scoped=selectedWorkRows(source.tables,workId);
 const existingIds=new Map(api.sources.filter(([name])=>files.has(name)).map(([name,key])=>[name,new Set((destination.tables[name]||[]).map(row=>row[key]))]));
 const counts={},collisions={},companyIds=new Set(),reasons=[];
 for(const [name,key] of api.sources){
  if(!files.has(name))continue;
  const rows=scoped[name]||[];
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
 const unverifiedFinancialLinks=inspectFinancialLinks(source.tables,workId);
 if(Object.keys(unverifiedFinancialLinks).length)reasons.push('financial-dependency-unverified');
 if(source.tables.elite_ai_learnings.some(row=>row.work_id===workId)||source.tables.elite_ai_corrections.some(row=>row.work_id===workId))reasons.push('work-ai-dependency-unplanned');
 return {workId,counts,collisions,requiredCompanies:companyIds.size,missingCompanies,changedCompanies,
  reasons,unverifiedFinancialLinks,checkedSubsetConsistent:reasons.length===0,restoreEnabled:false,mode:'draft-local-readonly'};
}
const api={evaluation,inspectFinancialLinks,tablePolicy,selectedWorkRows};
if(isNode)module.exports=api;
else root.TCWorkRestoreCheckLab=api;
})(typeof window==='undefined'?globalThis:window);
