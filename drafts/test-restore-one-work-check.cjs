'use strict';
const assert=require('node:assert/strict');
const V4=require('../client-backup-v4.js');
const {evaluation}=require('./restore-one-work-check.cjs');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const W='33333333-3333-4333-8333-333333333333',O='44444444-4444-4444-8444-444444444444',C='55555555-5555-4555-8555-555555555555';
const company={id:C,user_id:A,name:'Empresa ficticia',catalog:[{id:'one',name:'Bomba'}]};
const row=data=>({user_id:A,...data});
async function backup(data={},owner=A){
 const tables=Object.fromEntries(V4.sources.map(([name])=>[name,data[name]||[]]));
 return (await V4.build({userId:owner,read:async()=>({owner_id:owner,tables,counts:Object.fromEntries(Object.entries(tables).map(([name,v])=>[name,v.length])),exported_at:'2026-12-01T10:00:00Z'})})).snapshot;
}
(async()=>{
 const common={elite_contractors:[company]};
 const src={...common,elite_works:[row({id:W}),row({id:O})],
  elite_tasks:[row({id:'selected-task',work_id:W}),row({id:'unrelated-task',work_id:O})],
  elite_work_contractors:[row({id:'selected-company',work_id:W,contractor_id:C})],
  elite_daily_reports:[row({id:'part-for-restore',work_id:W,activities:[{contractor_id:C}]})],
  elite_history:[row({id:1,entity_type:'elite_tasks',entity_id:'selected-task'}),row({id:2,entity_type:'elite_tasks',entity_id:'unrelated-task'})]};
 const dest={...common,elite_works:[row({id:O})],elite_tasks:[row({id:'unrelated-task',work_id:O})]};
 const source=await backup(src),destination=await backup(dest);
 const before=JSON.stringify([source,destination]);
 const options={source,destination,workId:W,userId:A};
 const pass=await evaluation(options);
 assert(pass.checkedSubsetConsistent);assert.equal(pass.restoreEnabled,false);assert.equal(pass.requiredCompanies,1);
 for(const key of ['elite_tasks','elite_daily_reports','elite_history','elite_work_contractors'])assert.equal(pass.counts[key],1);
 assert.equal(JSON.stringify([source,destination]),before);
 const has=async(data,reason)=>assert((await evaluation({...options,destination:await backup(data)})).reasons.includes(reason));
 await has({...dest,elite_works:[...dest.elite_works,row({id:W})]},'work-already-present');
 await has({...dest,elite_tasks:[...dest.elite_tasks,row({id:'selected-task',work_id:O})]},'existing-record-ids');
 await has({...dest,elite_contractors:[]},'company-dependency-missing');
 await has({...dest,elite_contractors:[{...company,catalog:[]}]},'company-dependency-different');
 await has({...dest,elite_holiday_calendars:[row({holidays:['2026-12-07']})]},'shared-calendar-different');
 await assert.rejects(evaluation({...options,destination:await backup({},B)}),/otra cuenta/);
 await assert.rejects(evaluation({...options,workId:'otra'}),/no aparece/);
 const context={report_id:'part-for-restore',assignment_id:'selected-company',terms_id:'rate-1',activity_key:['m','Bombeo',C,'one'],covered:true,covered_by:'existing-cost',previous_id:null,void:false};
 const valued=(id,input,work_id=W)=>row({id,work_id,kind:'accrual',valuation:{input}});
 const complete={...src,
  elite_work_contractors:[{...src.elite_work_contractors[0],economic_terms:[{id:'rate-1',unit:'h',price:73.15}]}],
  elite_work_plans:[row({work_id:W,reference_versions:[{kind:'planned',economic_id:'initial'},{kind:'contractual',economic_id:'offer'}]})],
  tc_cost_forecast_snapshots:[row({id:'initial',work_id:W,snapshot_type:'baseline'}),row({id:'offer',work_id:W,snapshot_type:'offer'})],
  elite_work_economic_entries:[row({id:'existing-cost',work_id:W,kind:'actual'}),valued('val-1',context),valued('val-2',{...context,previous_id:'val-1'})]};
 const check=async data=>evaluation({...options,source:await backup(data)});
 const completeResult=await check(complete);
 assert.deepEqual(completeResult.unverifiedFinancialLinks,{});assert(completeResult.checkedSubsetConsistent);assert.equal(completeResult.restoreEnabled,false);
 const broken=structuredClone(complete);
 broken.tc_cost_forecast_snapshots[0].work_id=O;
 broken.tc_cost_forecast_snapshots[1].snapshot_type='baseline';
 const corrupt=broken.elite_work_economic_entries[2].valuation.input;
 corrupt.previous_id='missing';corrupt.covered_by='foreign-cost';corrupt.terms_id='new-id-same-price';
 broken.elite_work_economic_entries.push(row({id:'foreign-cost',work_id:O,kind:'actual'}));
 const result=await check(broken);
 assert.deepEqual(result.unverifiedFinancialLinks,{'planning-cost-reference':2,'valuation-rate':1,'valuation-covered-cost':1,'valuation-revision':1});
 assert(result.reasons.includes('financial-dependency-unverified'));assert.equal(result.checkedSubsetConsistent,false);
 const forks=structuredClone(complete);
 forks.elite_work_economic_entries.push(valued('val-3',{...context,previous_id:'val-1'}));
 assert.equal((await check(forks)).unverifiedFinancialLinks['valuation-revision'],1);
 const cycle=structuredClone(complete);
 cycle.elite_work_economic_entries[1].valuation.input.previous_id='val-2';
 assert.equal((await check(cycle)).unverifiedFinancialLinks['valuation-revision-cycle'],1);
 const dangling=structuredClone(complete);
 dangling.elite_daily_reports[0].work_id=O;dangling.elite_work_contractors[0].work_id=O;
 const moved=await check(dangling);
 assert.equal(moved.unverifiedFinancialLinks['valuation-report'],2);
 assert.equal(moved.unverifiedFinancialLinks['valuation-assignment'],2);
 assert(!moved.restoreEnabled);
 console.log('PASS isolated financial dependency check: economic references, dated rate IDs, report/assignment boundaries, real-cost link, branching and revision cycle; no writes.');
 console.log('PASS isolated work check: exact scope, existing IDs, missing/different shared company, calendars, other account rejection, no modifications.');
})().catch(error=>{console.error(error);process.exitCode=1});
