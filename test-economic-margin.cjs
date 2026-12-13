const assert=require('node:assert/strict');
const M=require('./economic-margin.js');
const date='2026-11-26';
const records=[
 {snapshot_type:'offer',as_of:'2026-11-01',total_cost:120000,forecast_revenue:150000,created_at:'2026-11-01T10:00:00Z'},
 {snapshot_type:'pm_initial',as_of:'2026-11-02',total_cost:125000,forecast_revenue:150000,created_at:'2026-11-02T10:00:00Z'},
 {snapshot_type:'forecast',as_of:'2026-11-26',total_cost:127000,actual_cost:54000,remaining_cost:73000,forecast_revenue:150000,created_at:'2026-11-26T10:00:00Z'}
];
const before=JSON.stringify(records),s=M.summary({records,date,offerCost:120000,contract:150000});
assert.equal(s.offerMargin,20);
assert(Math.abs(s.initialMargin-16.6666666666667)<1e-8);
assert(Math.abs(s.currentMargin-15.3333333333333)<1e-8);
assert(Math.abs(s.gapOffer+4.66666666666667)<1e-8);
assert.equal(s.finalCost,127000);
assert.equal(s.benefit,23000);
assert.equal(s.offerCost,120000);
assert.equal(M.margin(0,100),null);
assert.equal(M.summary({records:[],date,offerCost:120000,contract:150000}).offerMargin,null,'Draft cost entries must not become an approved offer automatically.');
assert.equal(M.summary({records:records.slice(0,2),date}).finalCost,125000,'Before the first review use the PM initial estimate.');
assert.equal(M.summary({records,date:'2026-11-10'}).finalCost,125000,'Future reviews must not leak into earlier snapshots.');
assert.equal(JSON.stringify(records),before,'Read-only summaries must not alter history.');
assert.match(M.render({records,date,offerCost:120000,contract:150000}),/Previsión de cierre/);
assert.match(M.chart(records,20,date),/role="img"/);

const p={phases:[
 {id:'a',weight:40,start:'2026-11-01',end:'2026-11-10',observations:[{date:'2026-11-05',percent:50}]},
 {id:'b',weight:60,start:'2026-11-01',end:'2026-11-10',observations:[{date:'2026-11-05',percent:25}]}
],baseline:[
 {id:'a',start:'2026-11-01',end:'2026-11-10'},
 {id:'b',start:'2026-11-01',end:'2026-11-10'}
],baseline_at:'2026-10-31T12:00:00Z'};
const costs=[{kind:'actual',activity_id:'a',amount:300,entry_date:'2026-11-05'},{kind:'actual',activity_id:'b',amount:500,entry_date:'2026-11-05'}];
const approved={snapshot_type:'baseline',total_cost:3000,activity_costs:[{activity_id:'a',amount:1000},{activity_id:'b',amount:2000}]};
const ev=M.evm(p,costs,'2026-11-05',approved);
assert.equal(ev.bac,3000);assert.equal(ev.pv,1500);assert.equal(ev.ev,1000);assert.equal(ev.ac,800);
assert.equal(ev.cpi,1.25);assert.equal(ev.spi,2/3);assert.equal(ev.eacTrend,2400);
assert.equal(M.evm(p,costs,'2026-11-05',null).cpi,null,'Do not report CPI without approved baseline.');
assert.equal(M.evm(p,costs.slice(0,1),'2026-11-05',approved).ac,null,'Partial real costs cannot be assumed zero.');
assert.equal(M.evm(p,costs,'2026-11-05',{...approved,activity_costs:approved.activity_costs.slice(0,1)}).validBaseline,false);
assert.equal(M.evm({...p,baseline:[]},costs,'2026-11-05',approved).validBaseline,false);
console.log('PASS: PM offer/initial/EAC margins, immutable history, approved-baseline EVM, missing-data guards and chart.');
const revisions=[{id:'offer-v0',snapshot_type:'offer',as_of:'2026-01-01',total_cost:20,forecast_revenue:100},{id:'offer-v1',snapshot_type:'offer',as_of:'2026-02-01',total_cost:40,forecast_revenue:100},{id:'plan-v0',snapshot_type:'pm_initial',as_of:'2026-01-01',total_cost:30,forecast_revenue:100},{id:'plan-v1',snapshot_type:'pm_initial',as_of:'2026-02-01',total_cost:50,forecast_revenue:100}];
const linked=M.summary({records:revisions,date:'2026-12-02',offerEconomicId:'offer-v1',referenceEconomicId:'plan-v1'});assert.equal(linked.offerMargin,60);assert.equal(linked.initialMargin,50);
const unlinked=M.summary({records:revisions,date:'2026-12-02',offerEconomicId:null,referenceEconomicId:null});assert.equal(unlinked.offer,null);assert.equal(unlinked.initial,null,'Never replace an unlinked revision with a differently scoped original');

const visible=M.render({records,date,offerReferenceLabel:'Contractual V2 · Aprobada',plannedReferenceLabel:'Planificación V1 · Aprobada',offerScope:'Alcance ampliado',plannedScope:'Alcance inicial'});
assert.match(visible,/Margen de oferta.*\+20 %/);
assert.match(visible,/Contractual V2 · Aprobada · 1\/11\/2026/);
assert.match(visible,/Planificación V1 · Aprobada · 2\/11\/2026/);
assert.match(visible,/Margen actualizado.*\+15,3 %/);
assert.match(visible,/Versión de alcance sin indicar · 26\/11\/2026/);
assert.match(visible,/Cambios de alcance entre referencias/);
assert.match(visible,/puntos porcentuales frente a oferta/);
assert.match(visible,/Coste previsto actualizado/);
assert.match(visible,/Coste real acumulado/);
assert.match(visible,/Coste pendiente estimado/);
assert.doesNotMatch(visible,/\b(?:PM|EAC)\b|línea base/i);

const lossRecords=records.map(record=>record.snapshot_type==='forecast'
 ?{...record,forecast_revenue:100000,cost_includes_indirect:true}
 :record.snapshot_type==='pm_initial'?{...record,forecast_revenue:record.total_cost}:record);
const loss=M.render({records:lossRecords,date});
assert.match(loss,/ec-margin-negative">-27 %/);
assert.match(loss,/ec-margin-neutral">0 %/);
assert.match(loss,/Incluye indirectos de origen/);
assert.match(loss,/Alcance sin confirmar/);

const initialOnly=M.render({records:records.slice(0,2),date});
assert.match(initialOnly,/Margen actualizado<\/span><strong class="ec-margin-missing">Sin datos/);
assert.match(initialOnly,/Coste planificado inicial/);

const forecast={snapshot_type:'forecast',as_of:'2026-11-26',total_cost:'105000',actual_cost:'40000',remaining_cost:'65000',forecast_revenue:150000,source_note:'Revisión <aprobada> & pendiente'};
assert.deepEqual(M.forecastBreakdown(forecast,10),{actual:40000,remaining:65000,total:105000,consistent:true,final:115500,indirect:10500});
assert.equal(M.forecastBreakdown({...forecast,cost_includes_indirect:true},10).final,105000,'Do not add indirects twice');
assert.equal(M.forecastBreakdown({...forecast,actual_cost:0,remaining_cost:105000}).consistent,true,'Explicit zero is valid');
for(const absent of [null,undefined,'',' ',false]){
 const b=M.forecastBreakdown({...forecast,actual_cost:absent});
 assert.equal(b.actual,null,'Missing cost is not zero');assert.equal(b.consistent,false);
 const history=M.marginHistory([ {...forecast,actual_cost:absent} ],date,M.summary({records:[{...forecast,actual_cost:absent}],date}));
 assert.match(history,/Coste real acumulado<\/dt><dd>Sin datos/);
}
assert.equal(M.forecastBreakdown({...forecast,total_cost:106000}).consistent,false,'Report inconsistent saved totals without rewriting them');
assert.equal(M.forecastBreakdown({...forecast,total_cost:105000.01}).consistent,false,'Even a one-cent difference is visible');
assert.equal(M.forecastBreakdown({...forecast,actual_cost:.1,remaining_cost:.2,total_cost:.3}).consistent,true);
assert.match(M.forecastDetail({...forecast,actual_cost:.1,remaining_cost:.2,total_cost:.3}),/0,30/,'The breakdown preserves visible cents');
const frozen=JSON.stringify(forecast),detail=M.forecastDetail(forecast,10);
assert.match(detail,/Previsión al 26\/11\/2026/);assert.match(detail,/105\.000/);assert.match(detail,/115\.500/);
assert.match(detail,/Revisión &lt;aprobada&gt; &amp; pendiente/);assert.doesNotMatch(detail,/<aprobada>/);
assert.match(detail,/no se suma al coste real/);assert.equal(JSON.stringify(forecast),frozen);
assert.match(M.forecastDetail(null),/Sin previsión actualizada guardada/);
const archived=[forecast,{...forecast,as_of:'2026-11-20',source_note:'Anterior'},{...forecast,as_of:'2026-12-01',source_note:'Futuro'}];
const history=M.marginHistory(archived,date,M.summary({records:archived,date}));
assert.equal((history.match(/class="ec-forecast-revision"/g)||[]).length,2);
assert(history.indexOf('Previsión · 26/11/2026')<history.indexOf('Previsión · 20/11/2026'));
assert.doesNotMatch(history,/Futuro/);
console.log('PASS: dated saved forecast breakdown, 40k + 65k = 105k, separate K, missing/zero, immutable revisions and escaped notes.');
{
 const cutoff='2026-11-25';
 const factor=(as_of,created_at,k_indirect_pct)=>({snapshot_type:'k_setting',as_of,created_at,k_indirect_pct});
 const estimate=(as_of,created_at,extra={})=>({...forecast,as_of,created_at,total_cost:100000,forecast_revenue:120000,actual_cost:35000,remaining_cost:65000,...extra});
 const first=estimate('2026-11-15','2026-11-15T12:00Z');
 const zero=estimate('2026-11-18','2026-11-18T12:00Z');
 const removed=estimate('2026-11-20','2026-11-20T12:00Z');
 const newer=estimate('2026-11-24','2026-11-24T12:00Z');
 const includes=estimate('2026-11-23','2026-11-23T12:00Z',{cost_includes_indirect:true});
 const legacy=estimate('2026-11-17',null);
 const rows=[
  first,zero,removed,newer,includes,legacy,
  factor('2026-11-10','2026-11-10T12:00Z',5),
  factor('2026-11-16','2026-11-17T12:00Z',0),
  factor('2026-11-19','2026-11-19T13:00Z',null),
  factor('2026-11-19','2026-11-22T13:00Z',20),
  factor('2026-11-26','2026-11-14T12:00Z',25),
  factor('2026-11-18',undefined,30)
 ];
 const raw=JSON.stringify(rows),current=M.summary({records:rows,date:cutoff}),output=M.marginHistory(rows,cutoff,current);
 const revision=label=>output.split('<summary>Previsión · '+label+'</summary>')[1]?.split('</details>')[0]||'';
 assert.equal(current.kPercent,20);assert.equal(current.finalCost,120000);
 assert.match(revision('15/11/2026'),/K 5 %/);assert.match(revision('15/11/2026'),/105\.000,00/);
 assert.match(revision('18/11/2026'),/K 0 %/);assert.doesNotMatch(revision('18/11/2026'),/K 30 %/);
 assert.match(revision('20/11/2026'),/Sin K histórico verificable/);
 assert.match(revision('17/11/2026'),/Sin K histórico verificable/);
 assert.match(revision('24/11/2026'),/K 20 %/);
 assert.match(revision('23/11/2026'),/ya incluyen indirectos/);assert.doesNotMatch(revision('23/11/2026'),/Indirectos añadidos · K/);
 const plot=output.match(/<svg[\s\S]*?<\/svg>/)?.[0];
 const expected=M.chart(rows,null,cutoff,row=>new Map([[first,5],[zero,0],[newer,20],[includes,20]]).get(row)??null).match(/<svg[\s\S]*?<\/svg>/)?.[0];
 assert.equal(plot,expected,'Historical plot and details use the same factor chronology');
 assert.equal(JSON.stringify(rows),raw);
 console.log('PASS: forecast history uses the factor effective and recorded by each entry, excludes later/backdated settings, and preserves zero, removal, missing metadata and included overhead.');
}


const versions=[
 {id:'p0',kind:'planned',version:0,status:'approved',scope:'Inicial',approved_date:'2026-11-01'},
 {id:'p1',kind:'planned',version:1,status:'approved',scope:'Ampliación',approved_date:'2026-11-15'},
 {id:'p2',kind:'planned',version:2,status:'draft',scope:'Nuevo',approved_date:'2026-11-20'},
 {id:'c1',kind:'contractual',version:1,status:'approved',scope:'Ampliación',approved_date:'2026-11-15'}
];
const saved={snapshot_type:'worksheet',as_of:date,worksheet_meta:{
 input:{rows:[]},planning:{reference_id:'p1',reference_version:1,reference_scope:'Ampliación'},
 totals:{offer:120000,initial:95000,updated:115000}
}};
const original=JSON.stringify(saved),scope=M.worksheetComparison(saved,versions,'Ampliación');
assert.equal(scope.label,'Planificación V1');assert.equal(scope.initialRelation,'different');
assert.equal(scope.allowSchedule,true);assert.match(scope.note,/no equivale.*sobrecoste/);
assert.equal(M.worksheetComparison(saved,versions,'Nuevo').allowSchedule,false);
assert.match(M.worksheetComparison(saved,versions,'Nuevo').note,/Gantt actual/);
const originalScope={...saved,worksheet_meta:{...saved.worksheet_meta,planning:{reference_id:'p0',reference_version:0,reference_scope:'Inicial'}}};
assert.equal(M.worksheetComparison(originalScope,versions,'Inicial').initialRelation,'same');
for(const id of ['p2','c1','no-existe']){
 const invalid={...saved,worksheet_meta:{...saved.worksheet_meta,planning:{...saved.worksheet_meta.planning,reference_id:id}}};
 assert.equal(M.worksheetComparison(invalid,versions,'Ampliación').allowSchedule,false);
 assert.equal(M.worksheetComparison(invalid,versions,'Ampliación').label,null);
}
assert.equal(M.worksheetComparison({...saved,as_of:'2026-11-05'},versions,'Ampliación').label,null);
const legacy={...saved,worksheet_meta:{...saved.worksheet_meta,planning:null}};
assert.equal(M.worksheetComparison(legacy,versions,'Inicial').initialRelation,'unknown');
assert.equal(JSON.stringify(saved),original);
console.log('PASS: worksheet provenance identifies the saved approved version, separates scope changes without rewriting costs, and rejects mismatched or future pointers.');

const initialRef={...versions[0],phases:[{id:'a'},{id:'b'}]};
const initialSheet=(id,as_of,created_at,amountA,amountB,pointer='p0')=>({id,snapshot_type:'worksheet',as_of,created_at,worksheet_meta:{
 planning:{reference_id:pointer,reference_version:0,reference_scope:'Inicial'},
 input:{rows:[{activity_id:'a',initial:amountA,offer:70000,updated:72000},{activity_id:'b',initial:amountB,offer:40000,updated:45000}]},
 totals:{initial:amountA+amountB}
}});
const firstValid=initialSheet('first','2026-11-06','2026-11-06T09:00:00Z',60000,34000);
const laterBackdated=initialSheet('later','2026-11-05','2026-11-12T09:00:00Z',70000,37000);
const noPrice=initialSheet('blank','2026-11-01','2026-11-01T10:00:00Z',null,34000);
const different=initialSheet('v1','2026-11-02','2026-11-02T10:00:00Z',50000,30000,'p1');
const wrongCent=initialSheet('wrong','2026-11-03','2026-11-03T10:00:00Z',50000,30000);
wrongCent.worksheet_meta.totals.initial+=.01;
const testRecords=[laterBackdated,different,noPrice,firstValid,wrongCent];
const snapshot0=JSON.stringify(testRecords);
const initialFromSheet=M.worksheetInitialBaseline(initialRef,testRecords,'2026-11-20');
assert.equal(initialFromSheet.id,'first:initial-v0');
assert.equal(initialFromSheet.total_cost,94000);
assert.deepEqual(initialFromSheet.activity_costs,[{activity_id:'a',amount:60000},{activity_id:'b',amount:34000}]);
assert.equal(JSON.stringify(testRecords),snapshot0);
assert.equal(M.worksheetInitialBaseline({...initialRef,economic_id:'approved'},testRecords,date),null,'Never replace an explicitly approved economic record');
assert.equal(M.worksheetInitialBaseline(initialRef,testRecords,'2026-11-04'),null,'Do not read a later cutoff');
assert.equal(M.worksheetInitialBaseline({...initialRef,phases:[{id:'a'},{id:'c'}]},testRecords,date),null,'No inference from names or a shared total');
console.log('PASS: V0 can read the first complete, explicitly linked worksheet without using offer, updated totals or later revisions.');

const calendarRow={id:'a',start:'2026-11-06',end:'2026-11-09',observations:[{date:'2026-11-06',percent:25}]};
const calendarPlan={phases:[calendarRow],baseline:[calendarRow],baseline_at:'2026-11-06',working_calendar:{weekdays:[1,2,3,4,5],exceptions:[]}};
const approvedCalendar={snapshot_type:'baseline',total_cost:12000,activity_costs:[{activity_id:'a',amount:12000}]};
const realCalendar=[{kind:'actual',activity_id:'a',entry_date:'2026-11-06',amount:2000}];
require('./work-calendar.js');
try{
 const calc=(date,working_calendar=calendarPlan.working_calendar)=>M.evm({...calendarPlan,working_calendar},realCalendar,date,approvedCalendar);
 const frozen=JSON.stringify(calendarPlan);
 assert.deepEqual(['2026-11-06','2026-11-07','2026-11-08','2026-11-09'].map(d=>calc(d).pv),[6000,6000,6000,12000]);
 assert.equal(calc('2026-11-08').spi,0.5);assert.equal(calc('2026-11-08').cpi,1.5);
 const holiday={...calendarPlan.working_calendar,exceptions:[{date:'2026-11-06',working:false}]};
 assert.equal(calc('2026-11-06',holiday).pv,0);
 const extra={...calendarPlan.working_calendar,exceptions:[{date:'2026-11-07',working:true}]};
 assert.equal(calc('2026-11-06',extra).pv,4000);assert.equal(calc('2026-11-07',extra).pv,8000);
 assert.equal(calc('2026-11-07',{weekdays:[],exceptions:[]}).pv,null,'Do not invent PV when no effective days are configured');
 assert.equal(JSON.stringify(calendarPlan),frozen);
}finally{delete global.TCWorkCalendar;}
console.log('PASS: economic PV and SPI use the effective work calendar including weekends, holidays and working exceptions; CPI is unchanged.');

{
 const v0={...versions[0],phases:[{id:'a'},{id:'b'}]},v1={...versions[1],scope:'Inicial'};
 const make=(ref,initial=[100000,250000],updated=365000,basis={initial:false,updated:false})=>({
  id:'sheet-'+ref.id,snapshot_type:'worksheet',as_of:date,created_at:'2026-11-26T1'+ref.version+':00Z',
  worksheet_meta:{input:{rows:initial.map((n,i)=>({activity_id:i?'b':'a',initial:n})),includes_indirect:basis},
   totals:{initial:initial.reduce((x,y)=>x+y,0),updated},planning:{reference_id:ref.id,reference_version:ref.version,reference_scope:ref.scope}}
 });
 const original=make(v0),check=(latest,opts={})=>{
  const all=opts.versions||[v0,v1];
  const records=[opts.original||original,latest,...(opts.k?[{snapshot_type:'k_setting',as_of:date,k_indirect_pct:opts.k}]:[])];
  const snapshot=JSON.stringify(records);
  const result=M.closingCostComparison(latest,all,records,date,M.worksheetComparison(latest,all,v1.scope),M.summary({records,date}));
  assert.equal(JSON.stringify(records),snapshot,'Comparison must not change saved cost history');
  return result;
 };
 assert.deepEqual(check(make(v1)),{reason:null,difference:15000});
 assert.deepEqual(check(make(v1,[100000,250000],350000.01)),{reason:null,difference:.01});
 assert.deepEqual(check(make(v1,[100000,250000],350000)),{reason:null,difference:0});
 assert.deepEqual(check(make(v1,[100000,250000],345000),{k:8}),{reason:null,difference:-5400});
 assert.deepEqual(check(make(v1,[110000,240000])),{reason:'unverified',difference:null},'Equal sum alone does not establish the original per-activity costs');
 const changed={...v1,scope:'Alcance ampliado'};
 assert.deepEqual(check(make(changed),{versions:[v0,changed]}),{reason:'scope',difference:null});
 assert.deepEqual(check(make(v1,[100000,250000],365000,{initial:false,updated:true})),{reason:'basis',difference:null});
 assert.deepEqual(check(make(v1,[100000,250000],365000,{initial:null,updated:null})),{reason:'basis',difference:null});
 assert.deepEqual(check(make(v1,[100000,250000],null)),{reason:null,difference:null});
}

// Work-level actual is counted once, but it does not substitute for missing activity records.
{
 const date='2026-11-15',start='2026-11-01',rows=['a','b'].map(id=>({id,start,end:date,observations:[{date,percent:50}]}));
 const plan={phases:rows,baseline:rows,baseline_at:start},approved={snapshot_type:'baseline',total_cost:100,
  activity_costs:rows.map(row=>({activity_id:row.id,amount:50}))};
 let reads=0;
 const row=(activity_id,amount,entry_date=date)=>({activity_id,amount,entry_date,get kind(){reads++;return 'actual'}});
 const entries=[row('a',0),row('b',10),row(null,40),row('b',20,'2026-11-16'),row('a',-3)];
 assert.deepEqual(M.evm(plan,entries,date,approved),{bac:100,pv:100,ev:50,ac:50,cpi:1,spi:.5,eacTrend:100,validBaseline:true});
 assert.equal(reads,entries.length,'Each posting is examined only once');
 reads=0;
 assert.equal(M.evm(plan,entries,date,approved,0).ac,0,'A documented manual zero remains zero');
 assert.equal(M.evm(plan,entries,date,approved,null).ac,null,'An unknown manual actual remains unknown');
 assert.equal(M.evm(plan,entries,date,approved,25).cpi,2);
 assert.equal(reads,0,'Do not inspect the ledger if the actual was explicitly supplied');
 assert.equal(M.evm(plan,[row('a',10),row(null,40)],date,approved).ac,null);
 assert.equal(M.evm(plan,[],date,approved).cpi,null);
 assert.equal(M.evm({phases:[]},entries,date,approved).validBaseline,false);
}
{
 const cut='2026-11-05',phases=[p.phases[0],{...p.phases[1],observations:[]}],plan={...p,phases};
 const baseline={...approved,total_cost:1000,activity_costs:[approved.activity_costs[0],{activity_id:'b',amount:'0.00'}]};
 const ready=M.evm(plan,costs,cut,baseline);
 assert.equal(ready.ev,500);assert.equal(ready.pv,500);assert.equal(ready.ac,800);
 assert.equal(ready.spi,1);assert.equal(ready.cpi,.625);assert.equal(ready.eacTrend,1600);
 for(const absent of [null,undefined,'',' ',false,'invalid']){
  const invalid={...baseline,activity_costs:[baseline.activity_costs[0],{activity_id:'b',amount:absent}]};
  assert.equal(M.evm(plan,costs,cut,invalid).validBaseline,false);
  const invalidActual=[costs[0],{...costs[1],amount:absent}];
  assert.equal(M.evm(plan,invalidActual,cut,baseline).ac,null);
  const invalidProgress={...plan,phases:[{...phases[0],observations:[{date:cut,percent:absent}]},phases[1]]};
  assert.equal(M.evm(invalidProgress,costs,cut,baseline).ev,null);
 }
 assert.equal(M.evm(plan,costs,cut,approved).ev,null,'An unmeasured positive planned line remains unknown');
 assert.equal(M.evm(plan,[costs[0],{...costs[1],amount:0}],cut,baseline).ac,300,'Explicitly registered zero is valid actual coverage');
}

{
 const date='2026-12-07',approved='2026-12-03';
 const old={id:'v0',version:0,kind:'planned',status:'approved',scope:'Inicial',approved_date:approved,economic_id:'old',phases:[{id:'a'}]};
 const rev={id:'v1',version:1,kind:'planned',status:'approved',scope:'Ampliación',approved_date:approved,economic_id:'rev',phases:[{id:'a'},{id:'b'}]};
 const baseline=(id,lines)=>({id,snapshot_type:'baseline',as_of:approved,cost_includes_indirect:false,total_cost:lines.reduce((n,x)=>n+x.amount,0),activity_costs:lines});
 const r0=baseline('old',[{activity_id:'a',amount:95000}]),r1=baseline('rev',[{activity_id:'a',amount:95000},{activity_id:'b',amount:18000}]);
 const work={as_of:date,worksheet_meta:{planning:{reference_id:'v1',reference_version:1,reference_scope:'Ampliación'},input:{rows:[{activity_id:'a',updated:95000},{activity_id:'b',updated:20000}]}}};
 const forecast={_worksheet:true,total_cost:115000,cost_includes_indirect:false},s={forecast,kPercent:null};
 const bridge=(sheet=work,versions=[old,rev],records=[r0,r1],sum=s)=>M.approvedRevisionComparison(sheet,versions,records,date,M.worksheetComparison(sheet,versions),sum);
 assert.deepEqual(bridge(),{from:0,to:1,revisionDifference:18000,executionDifference:2000});
 assert.deepEqual(bridge(work,[old,rev],[r0,r1],{...s,kPercent:8}),{from:0,to:1,revisionDifference:19440,executionDifference:2160});
 assert.equal(bridge(work,[old,{...rev,status:'draft'}]),null);
 assert.equal(bridge(work,[old,{...rev,approved_date:'2026-12-08'}]),null);
 assert.equal(bridge(work,[old,rev],[r0,{...r1,as_of:'2026-12-08'}]),null);
 assert.equal(bridge(work,[old,rev],[r0,{...r1,cost_includes_indirect:true}]),null);
 assert.equal(bridge(work,[old,rev],[r0,{...r1,activity_costs:[{activity_id:'a',amount:113000}]}]),null);
 assert.equal(bridge(work,[old,rev],[r0,{...r1,total_cost:114000}]),null);
 assert.equal(bridge({...work,worksheet_meta:{...work.worksheet_meta,input:{rows:[{activity_id:'a',updated:95000},{activity_id:'b',updated:null}]}}}),null);
 const reduced={...rev,scope:'Reducción',phases:[{id:'a'}]},cheaper=baseline('rev',[{activity_id:'a',amount:85000}]);
 const reducedSheet={...work,worksheet_meta:{planning:{reference_id:'v1',reference_version:1,reference_scope:'Reducción'},input:{rows:[{activity_id:'a',updated:82000}]}}};
 assert.deepEqual(bridge(reducedSheet,[old,reduced],[r0,cheaper],{...s,forecast:{...forecast,total_cost:82000}}),{from:0,to:1,revisionDifference:-10000,executionDifference:-3000});
 console.log('PASS: approved scope revisions split plan change from expected execution variance only on fully matching, comparable evidence.');
}

{
 const date='2026-11-26',base={id:'v0',snapshot_type:'offer',as_of:'2026-11-02',total_cost:85000,forecast_revenue:100000,cost_includes_indirect:false},review={...base,id:'v1',as_of:'2026-11-19',total_cost:102000,forecast_revenue:120000};
 const later={...review,id:'v2',as_of:'2026-12-01',total_cost:100000,forecast_revenue:150000};
 const sheet={id:'worksheet',snapshot_type:'worksheet',as_of:date,worksheet_meta:{input:{rows:[],includes_indirect:{offer:false,initial:false,updated:false}},totals:{offer:90000,initial:92000,updated:105000}}};
 const sources=[base,review,later,sheet],old=JSON.stringify(sources),input={records:sources,date,contract:130000,offerEconomicId:'v1',offerReferenceLabel:'Contractual V1 · Aprobada'};
 const result=M.summary(input);
 assert.equal(result.offer.id,'v1');assert.equal(result.offerRevenue,120000);assert.equal(result.offerCost,102000);assert.equal(result.offerMargin,15);
 assert.equal(result.currentSale,130000);assert.equal(result.forecast.total_cost,105000);
 assert.match(M.indirectHTML(input,result),/Contractual V1 · Aprobada · 19\/11\/2026/);
 assert.equal(M.summary({...input,offerEconomicId:'v0'}).offerMargin,15);
 for(const id of [null,'unlinked','v2']){
  const missing={...input,offerEconomicId:id},now=M.summary(missing);
  assert.equal(now.offer,null);assert.equal(now.offerMargin,null);
  assert.match(M.indirectHTML(missing,now),/Contractual V1 · Aprobada.*Sin oferta vinculada/);
 }
 assert.equal(M.summary({...input,offerEconomicId:undefined}).offer.total_cost,90000,'Unversioned worksheets keep their existing behavior');
 assert.equal(JSON.stringify(sources),old);
 console.log('PASS: approved offer uses its own sale, cost and date alongside a worksheet; an unlinked revision does not borrow an old offer.');
}

{
 const date='2026-12-05',version={id:'global-v1',kind:'planned',status:'approved',version:1,scope:'Alcance ampliado',approved_date:'2026-11-27'};
 const worksheet={id:'sheet',as_of:date,snapshot_type:'worksheet',worksheet_meta:{planning:{reference_id:version.id,reference_version:1,reference_scope:version.scope},input:{includes_indirect:{updated:false}},sale_total:120000,totals:{updated:115000}}};
 const show=(sheet=worksheet,versions=[version],contract=160000)=>M.summary({records:[sheet],date,contract,planningVersions:versions});
 const initial=JSON.stringify(worksheet),locked=show();
 assert.equal(locked.currentSale,120000);assert.equal(locked.contract,160000);
 assert.equal(locked.benefit,5000);
 assert(Math.abs(locked.currentMargin-100/24)<1e-10);
 assert.equal(show(worksheet,[version],130000).currentMargin,locked.currentMargin,'Backdated changes to current sales do not rewrite the saved forecast margin');
 assert.match(M.forecastDetail(locked.forecast,null,160000),/Venta registrada con la previsión/);
 assert(!M.forecastDetail(locked.forecast,null,120000).includes('Venta registrada con la previsión'),'Do not repeat the same sale');
 for(const versions of [[],[{...version,status:'draft'}],[{...version,approved_date:'2026-12-06'}],[{...version,scope:'Distinto'}],[{...version,approved_date:null}]]){
  assert.equal(show(worksheet,versions).currentSale,null);
  assert.equal(show(worksheet,versions).currentMargin,null);
 }
 const withSale=sale=>({...worksheet,worksheet_meta:{...worksheet.worksheet_meta,sale_total:sale}});
 assert.equal(show(withSale(null)).currentMargin,null);
 assert.equal(show(withSale(0)).currentSale,0);assert.equal(show(withSale(0)).currentMargin,null);
 const unplanned={...worksheet,worksheet_meta:{...worksheet.worksheet_meta,planning:null,totals:{offer:110000,initial:112000,updated:115000}}};
 const unplannedResult=show(unplanned,[],160000);
 assert.equal(unplannedResult.currentSale,120000);
 assert.equal(unplannedResult.contract,160000);assert.equal(unplannedResult.currentMargin,locked.currentMargin);
 for(const price of [null,0]){
  const historical=show({...unplanned,worksheet_meta:{...unplanned.worksheet_meta,sale_total:price}});
  assert.equal(historical.currentSale,price);assert.equal(historical.currentMargin,null);assert.equal(historical.finalCost,115000);
 }
 const {sale_total:ignored,...legacy}=unplanned.worksheet_meta;
 assert.equal(show({...unplanned,worksheet_meta:legacy}).currentSale,160000,'Keep the fallback only when the old payload has no captured sale field');
 assert.equal(JSON.stringify(worksheet),initial);
 console.log('PASS: saved sale stays with the forecast even without Gantt, explicit zero or null is preserved, and version approval still guards a linked sheet.');
}

{
 const cut='2026-11-30',start='2026-11-01',end='2026-12-10';
 const rows=[{id:'a',start,end,observations:[{date:'2026-11-25',percent:50}]}];
 const plan={phases:rows,baseline:rows,baseline_at:start};
 const baseline={snapshot_type:'baseline',as_of:start,total_cost:1000,activity_costs:[{activity_id:'a',amount:1000}]};
 const ledger=[{kind:'actual',activity_id:'a',amount:400,entry_date:'2026-11-25'}];
 const clean=M.evm(plan,ledger,cut,baseline);
 assert.equal(clean.ev,500);assert.equal(clean.ac,400);assert.equal(clean.cpi,1.25);assert.equal(clean.pv,750);
 const corrupt={...plan,phases:[{...rows[0],observations:[...rows[0].observations,{date:'2026-11-28T10:00Z',percent:99},{date:'2026-11-00',percent:85}]}]};
 const withBadPosting=[...ledger,{kind:'actual',activity_id:'a',entry_date:'2026-11-00',amount:1000}];
 assert.deepEqual(M.evm(corrupt,withBadPosting,cut,baseline),clean,'PMI uses the same valid civil dates as Control de Avance');
 const badBaseline={...plan,baseline:[{...rows[0],start:'2026-11-31'}]};
 const unavailable=M.evm(badBaseline,ledger,cut,baseline);
 assert.equal(unavailable.pv,null);assert.equal(unavailable.spi,null);
 assert.equal(unavailable.ev,500);assert.equal(unavailable.ac,400);
 assert.equal(M.evm(plan,ledger,cut,{...baseline,as_of:'2026-12-01'}).validBaseline,false,'Do not use a later cost reference at an earlier cutoff');
}
for(const total_cost of [2999.99,3000.01]){
 assert.equal(M.evm(p,costs,'2026-11-05',{...approved,total_cost}).validBaseline,false,'A one-cent discrepancy invalidates the breakdown');
}
assert.equal(M.evm(p,costs,'2026-11-05',{...approved,total_cost:100.01,activity_costs:[{activity_id:'a',amount:40},{activity_id:'b',amount:60}]}).validBaseline,false);
assert.equal(M.evm(p,costs,'2026-11-05',{...approved,total_cost:1.01,activity_costs:[{activity_id:'a',amount:.1},{activity_id:'b',amount:.91}]}).bac,1.01);
