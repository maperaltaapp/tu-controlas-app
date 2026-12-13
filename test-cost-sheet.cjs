const assert=require('node:assert/strict'),sheet=require('./cost-sheet.js');
const input={rows:[{id:'x',activity_id:null,name:'Obra',offer:90000,initial:94000,updated:99000}],actual_mode:'manual',manual_actual:63500,includes_indirect:{offer:false,initial:false,updated:false}};
assert.equal(sheet.calculation(input,[],'2026-11-24').remaining_cost,35500);assert.equal(sheet.sum([.1,.2]),.3);assert.equal(sheet.sum([null,1]),null);assert.equal(sheet.sum([0,0]),0);
for(const value of [-1,1.234,'1e4','1,5','NaN',Infinity])assert.throws(()=>sheet.number(value));
assert.throws(()=>sheet.sum([1e10,1]));assert.throws(()=>sheet.calculation({...input,manual_actual:100000},[],'2026-11-24'),/menor/);
const entries=[{id:'a',kind:'actual',amount:60000,entry_date:'2026-11-01'},{id:'v1',kind:'accrual',amount:3500,entry_date:'2026-11-20',valuation:{input:{previous_id:null,void:false,covered:false}}},{id:'v2',kind:'accrual',amount:4500,entry_date:'2026-11-25',valuation:{input:{previous_id:'v1',void:false,covered:false}}},{id:'covered',kind:'accrual',amount:90000,entry_date:'2026-11-20',valuation:{input:{covered:true,void:false}}},{id:'void',kind:'accrual',amount:90000,entry_date:'2026-11-20',valuation:{input:{covered:false,void:true}}}];
assert.equal(sheet.registeredActual(entries,'2026-11-24'),60000,'Uninvoiced Part valuations stay out of registered actual cost');assert.equal(sheet.registeredActual(entries,'2026-11-25'),60000);assert.equal(sheet.registeredActual([],'2026-11-24'),null);
assert.equal(sheet.calculation({...input,actual_mode:'manual',manual_actual:100},entries,'2026-11-24').actual_cost,100,'Manual checkpoint never added to ledger');
assert.equal(sheet.validate(input),input);assert.throws(()=>sheet.validate({...input,rows:[input.rows[0],input.rows[0]]}),/duplicadas/);
const saved={id:'s',snapshot_type:'worksheet',as_of:'2026-11-24',created_at:'2026-11-25',worksheet_meta:{input:{...input,rows:[{...input.rows[0],activity_id:'removed'}]}}};
const prepared=sheet.seed({plan:{phases:[{id:'new',name:'Nueva'}]},records:[saved],date:'2026-11-30'});assert.equal(prepared.input.rows[0].updated,99000);assert.equal(prepared.input.rows[0].activity_id,null);assert.equal(prepared.input.rows[1].updated,null);assert.equal(saved.worksheet_meta.input.rows[0].activity_id,'removed','Seed never rewrites historical rows');assert(prepared.warnings.length);
const global=sheet.seed({records:[{id:'legacy',snapshot_type:'pm_initial',as_of:'2026-11-01',total_cost:94000}],date:'2026-11-30'});assert.equal(global.input.rows[0].initial,94000);assert.equal(global.input.rows[0].offer,null);
const noAllocation=sheet.seed({plan:{phases:[{id:'a',name:'A'}]},records:[{snapshot_type:'pm_initial',as_of:'2026-11-01',total_cost:94000}],date:'2026-11-30'});assert.equal(noAllocation.input.rows[0].initial,null);assert(noAllocation.warnings.length,'Never invent an allocation from a global budget');
{
 const date='2026-11-30',phases=[{id:'a',name:'A'},{id:'b',name:'B'}];
 const v0={id:'v0',kind:'planned',version:0,status:'approved',approved_date:'2026-11-07',economic_id:'approved-baseline',phases};
 const v1={...v0,id:'v1',version:1,approved_date:'2026-11-20',economic_id:'other-baseline'};
 const base={id:v0.economic_id,snapshot_type:'baseline',as_of:'2026-11-07',total_cost:94000,cost_includes_indirect:false,activity_costs:[{activity_id:'a',amount:40000},{activity_id:'b',amount:54000}]};
 const legacy={id:'legacy',snapshot_type:'pm_initial',as_of:'2026-11-01',total_cost:94000,cost_includes_indirect:true};
 const other={...base,id:v1.economic_id,as_of:'2026-11-03',cost_includes_indirect:true,activity_costs:[{activity_id:'a',amount:60000},{activity_id:'b',amount:34000}]};
 const seed=(versions,records,live=phases,on=date)=>sheet.seed({plan:{phases:live,reference_versions:versions},records,date:on});
 const values=x=>x.input.rows.map(r=>r.initial);
 const prepared=seed([v0,v1],[legacy,other,base]);
 assert.deepEqual(values(prepared),[40000,54000],'A same-total record must not replace the linked distribution');
 assert.equal(prepared.input.includes_indirect.initial,false);
 for(const x of [
  seed([v0,v1],[legacy,other]),
  seed([{...v0,economic_id:null},v1],[legacy,other,base]),
  seed([v0,v1],[legacy,other,base],[{id:'x',name:'A'},phases[1]]),
  seed([v0,v1],[{...base,activity_costs:[{activity_id:'a',amount:94000},{activity_id:'a',amount:0}]}]),
  seed([v0,v1],[legacy,other,base],phases,'2026-11-05')
 ]){
  assert.deepEqual(values(x),[null,null]);assert(x.warnings.some(w=>w.includes('V0')));
 }
 assert.deepEqual(values(seed([v0,v1],[{...base,snapshot_type:'pm_initial'}])),[40000,54000]);
 console.log('PASS first worksheet uses exact V0 allocation, not another same-total record or same-name new activity.');
}
console.log('PASS: worksheet model cents, incomplete totals, manual vs records, cutoff revision chains and nonmutating historical/Gantt seed');
const margin=require('./economic-margin.js');
const worksheet={id:'worksheet',snapshot_type:'worksheet',as_of:'2026-11-24',created_at:'2026-11-24T12:00Z',worksheet_meta:{input,totals:{offer:90000,initial:94000,updated:99000},actual_cost:63500,remaining_cost:35500,sale_total:118000}};
const approved={id:'approved',snapshot_type:'baseline',as_of:'2026-11-01',total_cost:94000,activity_costs:[{activity_id:'a',amount:94000}]};
let financial=margin.summary({records:[worksheet,approved,{snapshot_type:'k_setting',as_of:'2026-11-01',k_indirect_pct:8}],date:'2026-11-24',contract:118000,referenceEconomicId:'approved'});
assert.equal(financial.forecast.actual_cost,63500);assert(margin.forecastDetail(financial.forecast,8).includes('63.500'));assert.equal(financial.finalCost,106920);assert.equal(financial.benefit,11080);assert.equal(financial.currentMargin.toFixed(1),'9.4');assert.equal(financial.baseline.id,'approved','Worksheet never approves or rewrites the PMI baseline');
financial=margin.summary({records:[worksheet],date:'2026-11-24',contract:120000});assert.equal(financial.currentSale,118000,'The forecast uses its captured sale after a change to the independent canonical sale');assert.equal(worksheet.worksheet_meta.sale_total,118000);
assert.equal(financial.contract,120000,'The canonical sale remains live and independent of the historical forecast');
financial=margin.summary({records:[{...worksheet,worksheet_meta:{...worksheet.worksheet_meta,totals:{offer:null,initial:0,updated:null}}}],date:'2026-11-24',contract:null});assert.equal(financial.offer,null);assert.equal(financial.initial.total_cost,0);assert.equal(financial.forecast,null);assert.equal(financial.currentSale,null);
console.log('PASS: worksheet totals feed margins and K once, canonical sale, preserved approved baseline, and partial totals stay unknown');
const weights=require('./economic-weights.js'),versions=require('./gantt-version-model.js');
const costPlan={reference_scope:'S1',phases:[{id:'a',weight:50,weight_source:'duration'},{id:'b',weight:50,weight_source:'duration'}]},costSheet={...worksheet,worksheet_meta:{...worksheet.worksheet_meta,planning:{reference_scope:'S1'},totals:{offer:100,initial:200,updated:300},input:{...input,rows:[{id:'a',activity_id:'a',name:'A',offer:30,initial:50,updated:100},{id:'b',activity_id:'b',name:'B',offer:70,initial:150,updated:200}]}}};
assert.deepEqual(weights.derive(costPlan,[],[costSheet],'2026-11-24').weights,[33.33,66.67]);assert.equal(versions.weightSource(costPlan.phases,[costSheet],[],'2026-11-24','S1').kind,'forecast');
assert.equal(versions.weightSource(costPlan.phases,[costSheet],[],'2026-11-24','S2'),null,'Do not transfer worksheet weights between different scopes');
const partialSheet={...costSheet,id:'partial',created_at:'2026-11-24T13:00Z',worksheet_meta:{...costSheet.worksheet_meta,totals:{offer:100,initial:200,updated:null},input:{...costSheet.worksheet_meta.input,rows:costSheet.worksheet_meta.input.rows.map((r,i)=>({...r,updated:i?null:50}))}}};
assert.equal(versions.weightSource(costPlan.phases,[costSheet,partialSheet],[],'2026-11-24','S1').id,costSheet.id,'New incomplete column preserves the older complete higher-priority source');
const manualPlan={...costPlan,phases:costPlan.phases.map(p=>({...p,weight_source:'manual'}))};assert.deepEqual(weights.derive(manualPlan,[],[costSheet],'2026-11-24').weights,[50,50]);
console.log('PASS: worksheet weight priority, prior complete source, scope compatibility and preservation of manual weights');

// A single forecast uses real accruals exactly once plus the contract balance and reviewed additional costs.
{
 const date='2026-12-07',rows=[{id:'g:a',activity_id:'a',name:'A',offer:11000,initial:11500,updated:13000},{id:'g:b',activity_id:'b',name:'B',offer:9000,initial:9500,updated:9000},{id:'g:c',activity_id:'c',name:'C',offer:100000,initial:104000,updated:107000}];
 const input={rows,actual_mode:'records',manual_actual:null},prior=JSON.stringify(input);
 const make=(key,activity,amount,covered=false,coveredBy=null,previous=null,day=date)=>({id:key,kind:'accrual',activity_id:activity,amount,entry_date:day,valuation:{input:{assignment_id:'contract',covered,covered_by:coveredBy,previous_id:previous,void:false},snapshot:{mode:'fixed'}}});
 const a=make('a','a',5000,true,'invoice'),old=make('old','b',2000),revision=make('newB','b',3000,false,null,'old');
 const entries=[{id:'invoice',kind:'actual',activity_id:'a',amount:5000,entry_date:date},{kind:'contract',amount:150000,entry_date:date},a,old,revision];
 const assignments=[{id:'contract',economic_terms:[{mode:'fixed',valid_from:'2026-11-25',price:20000,activity_allocations:[{activity_id:'a',amount:12000},{activity_id:'b',amount:8000}]}]}];
 const balances=sheet.contractBalances({assignments,entries,rows,date});
 assert.deepEqual(balances,[{id:'a',name:'A',actual:5000,pending:7000},{id:'b',name:'B',actual:3000,pending:5000}]);
 assert.equal(JSON.stringify(input),prior);
 const projected=sheet.withContractBalances(input,balances,{a:'0',b:'0'});
 const totals=sheet.calculation(projected,entries,date);
 assert.equal(totals.actual_cost,5000,'Open Part valuations do not count as actual costs');assert.equal(totals.remaining_cost,122000);
 assert.deepEqual(totals.totals,{offer:120000,initial:125000,updated:127000});
 assert.equal(totals.sale_total-totals.totals.updated,23000);
 assert.deepEqual(['offer','initial','updated'].map(key=>((totals.sale_total-totals.totals[key])/totals.sale_total*100).toFixed(2)),['20.00','16.67','15.33']);
 const unclear=sheet.contractBalances({assignments,entries:[...entries,{id:'unreconciled',kind:'actual',activity_id:'b',amount:100,entry_date:date}],rows,date});
 assert.equal(unclear[1].pending,null);
 assert.throws(()=>sheet.withContractBalances(input,unclear,{b:0}),/conciliación/);
 assert.throws(()=>sheet.withContractBalances({...input,actual_mode:'manual'},balances,{b:0}),/registros/);
 assert.equal(sheet.contractBalances({assignments,entries,rows,date:'2026-11-01'}).length,0);
 assert.equal(sheet.contractBalances({assignments,entries:[...entries,make('future','b',7000,false,null,'newB','2026-12-12')],rows,date})[1].pending,5000);
}

{
 const rows=[{activity_id:'a',name:'A'}],entries=[];
 const assignments=[{id:'a',unlinked_at:'2026-07-01T22:30:00Z',economic_terms:[{mode:'fixed',valid_from:'2026-07-01',price:1000,activity_allocations:[{activity_id:'a',amount:1000}]}]}];
 assert.equal(sheet.contractBalances({assignments,entries,rows,date:'2026-07-02'})[0]?.pending,1000);
 assert.equal(sheet.contractBalances({assignments,entries,rows,date:'2026-07-03'}).length,0);
}

{
 const date='2026-12-07',day='2026-12-05',stamp='2026-12-05T10:00:00Z',rows=[{activity_id:'a',name:'A',offer:800,initial:900,updated:123}];
 const rate={id:'rate-1',mode:'unit',unit:'h',price:10,valid_from:'2026-12-01'};
 const a={id:'x',activity_id:'a',contractor_id:'co',concept_id:'res',concept_unit:'h',planned_quantity:100,entry_date:'2026-12-01',planned_end:'2026-12-31',economic_terms:[rate]};
 const report={id:'r',report_date:day,updated_at:stamp,activities:[{activity_id:'a',contractor_id:'co',concept_id:'res',concept_unit:'h',actual_quantity:40}]};
 const valuation={id:'v',entry_date:day,kind:'accrual',activity_id:'a',amount:400,valuation:{input:{report_id:'r',terms_id:'rate-1',expected_report:stamp,assignment_id:'x',activity_key:['g','a','co','res'],void:false,covered:false},snapshot:{quantity:40,unit:'h',price:10}}};
 const args={assignments:[a],entries:[valuation],rows,date,reports:[report]},get=(patch={})=>sheet.contractBalances({...args,...patch})[0];
 assert.deepEqual(get(),{id:'a',name:'A',actual:400,pending:600});
 assert.deepEqual(sheet.withContractBalances({rows,actual_mode:'records'},[get()],{a:'25'}).rows[0],{...rows[0],updated:1025});
 const invoice={id:'i',kind:'actual',activity_id:'a',amount:400,entry_date:day},covered={...valuation,valuation:{...valuation.valuation,input:{...valuation.valuation.input,covered:true,covered_by:'i'}}};
 assert.deepEqual(get({entries:[invoice,covered]}),get(),'An exact confirmed invoice counts once');
 for(const patch of [
  {entries:[]},{entries:[covered]},{entries:[{...invoice,amount:300},covered]},
  {entries:[invoice,valuation]},
  {reports:[{...report,updated_at:'2026-12-05T11:00:00Z'}]},
  {reports:[report,{...report,id:'unvalued'}]},
  {reports:[{...report,activities:[{...report.activities[0],actual_quantity:40.001}]}]},
  {assignments:[{...a,planned_quantity:39}]},
  {assignments:[{...a,unlinked_at:date}]},
  {assignments:[{...a,economic_terms:[rate,{...rate,id:'future',valid_from:'2026-12-18',price:11}]}]},
 ])assert.equal(get(patch)?.pending,null,'An ambiguous unit commitment does not become an amount');
 assert.equal(get({reports:[report,{...report,id:'future',report_date:'2026-12-08'}]}).pending,600);
 console.log('PASS: unit balance needs exact valued quantities, period and rate; exact invoice counts once');
}

// A single-activity fixed contract can contribute an exact remaining balance, never a second invoice.
{
 const date='2026-12-07',day='2026-12-05',stamp=day+'T10:00:00Z',rows=[{activity_id:'a',name:'A',offer:800,initial:900,updated:123}];
 const first={id:'fixed-1',mode:'fixed',unit:'contrato',price:1000,valid_from:'2026-12-01'};
 const updated={...first,id:'fixed-2',price:1200,valid_from:'2026-12-07'};
 const assignment={id:'x',activity_id:'a',contractor_id:'co',concept_id:'res',economic_terms:[first,updated]};
 const report={id:'r',report_date:day,updated_at:stamp,activities:[{activity_id:'a',contractor_id:'co',concept_id:'res',concept_unit:'h'}]};
 const valuation={id:'v',entry_date:day,kind:'accrual',activity_id:'a',amount:400,valuation:{input:{report_id:'r',terms_id:first.id,expected_report:stamp,assignment_id:'x',activity_key:['g','a','co','res'],void:false,covered:false,fixed_percent:40},snapshot:{mode:'fixed',quantity:40,unit:'%',price:1000}}};
 const args={assignments:[assignment],entries:[valuation],rows,date,reports:[report]};
 const get=(patch={})=>sheet.contractBalances({...args,...patch})[0];
 assert.deepEqual(get(),{id:'a',name:'A',actual:400,pending:800},'The revised ceiling less the amount valued under the original contract');
 assert.equal(sheet.withContractBalances({rows,actual_mode:'records'},[get()],{a:'25'}).rows[0].updated,1225);
 const invoice={id:'i',kind:'actual',activity_id:'a',amount:400,entry_date:day};
 const covered={...valuation,valuation:{...valuation.valuation,input:{...valuation.valuation.input,covered:true,covered_by:'i'}}};
 assert.deepEqual(get({entries:[invoice,covered]}),get(),'An exactly matched invoice is not counted twice');
 assert.equal(get({entries:[invoice,valuation]}).pending,null,'An unmatched invoice needs review');
 assert.equal(get({entries:[covered]}).pending,null,'A missing covered invoice needs review');
 assert.equal(get({entries:[]}).pending,null,'An unvalued report needs review');
 assert.equal(get({reports:[]}).pending,null,'A historic value without the matching part needs review');
 assert.equal(get({reports:[{...report,updated_at:day+'T11:00:00Z'}]}).pending,null);
 assert.equal(get({entries:[{...valuation,amount:401}]}).pending,null,'A valuation must match its fixed percentage and historical amount');
 assert.equal(get({assignments:[{...assignment,economic_terms:[first,{...updated,price:399}]}]}).pending,null);
 assert.equal(get({entries:[],reports:[]}).pending,1200);
 assert.equal(get({entries:[],reports:[],assignments:[{...assignment,economic_terms:[{...first,price:0}]}]}).pending,0);
}
{
 const {cutoffVariance}=require('./cost-sheet.js');
 const rows=[{activity_id:'a',updated:'2000'},{activity_id:'b',updated:'2000'},{activity_id:'c',updated:'4000'},{activity_id:'d',updated:null},{activity_id:'group',updated:'40000'},{activity_id:null,updated:'9999'}];
 const dates=[{id:'a',end:'2026-12-09',parent_id:'group'},{id:'b',end:'2026-12-11'},{id:'c',end:'2026-12-12'},{id:'d',end:'2026-12-10'},{id:'group',end:'2026-12-11'}];
 assert.deepEqual(cutoffVariance(rows,dates,'2026-12-11',3800),{actual:3800,planned:4000,shortfall:200,partial:true});
 assert.equal(cutoffVariance(rows,dates,'2026-12-11',4000),null);
 assert.equal(cutoffVariance(rows,dates,'2026-12-11',null),null);
 assert.equal(cutoffVariance(rows,dates,'2026-12-09',3800),null);
 assert.equal(cutoffVariance(rows,dates,'2026-02-31',3800),null);
 assert.deepEqual(cutoffVariance([{activity_id:'a',updated:'0.29'}],[dates[0]],'2026-12-11','0.28'),{actual:.28,planned:.29,shortfall:.01,partial:false});
 console.log('PASS cutoff warning: 3,800 vs 4,000 including the cut day, future excluded, partial rows and cents.');
}

{
 const source=weights.derive(costPlan,[],[costSheet,partialSheet],'2026-11-24');
 assert.equal(weights.sourceLabel(source),'Plan actualizado · 24/11/2026 · Último desglose completo');
 const mismatched=structuredClone(costSheet);
 mismatched.worksheet_meta.totals.updated=345;
 const result=weights.derive(costPlan,[],[mismatched],'2026-11-24');
 assert.deepEqual(result.weights,[25,75]);
 assert.equal(weights.sourceLabel(result),'Planificado · 24/11/2026 · Último desglose completo');
 assert.equal(weights.sourceLabel({source:'budget'}),'Oferta');
 assert.equal(weights.sourceLabel({source:'manual'}),'Ajuste manual');
}
