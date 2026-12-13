const assert=require('node:assert/strict'),W=require('./economic-weights.js');
const sum=a=>a.reduce((x,y)=>x+y,0);
assert.deepEqual(W.allocate([20000,30000,50000]),[20,30,50]);
assert.deepEqual(W.equalAdjust([20,30,50],0,30),[30,25,45]);
assert.deepEqual(W.equalAdjust([20,30,50],0,10),[10,35,55]);
assert.deepEqual(W.equalAdjust([20,30,50],0,90),[90,0,10],'Water filling caps smaller others at zero.');
assert.deepEqual(W.equalAdjust([50,50],0,100),[100,0]);
assert.deepEqual(W.equalAdjust([100],0,100),[100]);
assert.throws(()=>W.equalAdjust([100],0,50),/100/);
assert.throws(()=>W.equalAdjust([30,30,30],0,50),/100/);
assert.throws(()=>W.allocate([0,0]),/mayor que cero/);
assert.deepEqual(W.allocate([0,500,500]),[0,50,50]);
assert.deepEqual(W.allocate([1,1,1]),[33.34,33.33,33.33]);
assert.deepEqual(W.equalAdjust([33.333,33.333,33.334],0,40),[40,29.99,30.01],'Legacy float weights normalize correctly before manual adjustment.');
for(let n=2;n<=100;n++){
 const costs=Array.from({length:n},(_,i)=>((i+1)*117)%193+1);
 const weights=W.allocate(costs);
 assert.equal(sum(weights.map(x=>Math.round(x*100))),10000);
 for(const index of [0,Math.floor(n/2),n-1]){
  const target=Math.min(100,Math.max(0,weights[index]+(index%2?7.53:-2.17)));
  const adjusted=W.equalAdjust(weights,index,target);
  assert.equal(sum(adjusted.map(x=>Math.round(x*100))),10000);
  assert(adjusted.every(x=>x>=0&&x<=100));
  assert.equal(adjusted[index],Math.round(target*100)/100);
 }
}
const phases=[{id:'p',is_group:true,weight:0},{id:'a',parent_id:'p',weight:20},{id:'b',parent_id:'p',weight:30},{id:'c',weight:50}];
const plan={phases,baseline:[{id:'a',weight:30},{id:'b',weight:70}]};
const budget=[{kind:'budget',activity_id:'a',amount:20000,entry_date:'2026-11-01'},{kind:'budget',activity_id:'b',amount:30000,entry_date:'2026-11-01'},{kind:'budget',activity_id:'c',amount:50000,entry_date:'2026-11-01'}];
const raw=W.derive(plan,budget,[],'2026-11-26');
assert.equal(raw.source,'budget');assert.deepEqual(raw.weights,[20,30,50]);
const approved=[{snapshot_type:'baseline',as_of:'2026-11-02',total_cost:120000,activity_costs:[{activity_id:'a',amount:60000},{activity_id:'b',amount:36000},{activity_id:'c',amount:24000}]}];
const cost=W.derive(plan,budget,approved,'2026-11-26');
assert.deepEqual(cost.weights,[50,30,20]);assert.equal(cost.source,'approved');
const wrong=W.derive(plan,budget,[{...approved[0],activity_costs:[{activity_id:'a',amount:1}]}],'2026-11-26');
assert.equal(wrong.source,'unavailable','Never silently fall back to cost of offer when approved execution baseline has mismatched activity IDs.');
const moved=W.apply(plan,cost.rows,[40,35,25],'manual');
assert.deepEqual(W.leaves(moved).map(x=>x.weight),[40,35,25]);assert.equal(moved[0].weight,0);
assert.equal(phases[1].weight,20);assert.equal(plan.baseline[0].weight,30);
assert.equal(W.derive({...plan,phases:moved},budget,approved,'2026-11-26').source,'manual');
assert.deepEqual(W.derive({...plan,phases:moved},budget,approved,'2026-11-26').costs,[60000,36000,24000],'Keep costs visible while preserving manual weights.');
assert.throws(()=>W.apply(plan,cost.rows,[40,34,25],'manual'),/100/);
console.log('PASS: auto cost weights, hierarchical leaves, exact 100.00%, equitably redistributed points, rounding, saturation, manual override and unchanged original baseline');

// FUT-001: duration weights must ignore groups and milestones and sum exactly 100.00%.
const model=require('./gantt-version-model.js');
const duration=(p)=>p.duration_days;
const fixture=[{id:'empty-group',is_group:true,weight:0,duration_days:10},{id:'milestone',milestone:true,weight:0,duration_days:0},...Array.from({length:3},(_,i)=>({id:'duration-'+i,duration_days:1,weight:0}))];
const weighted=model.durationWeights(fixture,{duration},null);
assert.deepEqual(weighted.map(p=>p.weight),[0,0,33.34,33.33,33.33]);
assert.deepEqual(fixture.map(p=>p.weight),[0,0,0,0,0],'original rows unchanged');
const many=Array.from({length:99},(_,i)=>({id:'row-'+i,duration_days:i===98?0:1,weight:0}));
const exact=model.durationWeights(many,{duration},null);
assert.equal(sum(exact.map(p=>Math.round(p.weight*100))),10000);
assert(exact.every(p=>p.weight>=0));
assert.equal(exact.at(-1).weight,0);
assert.deepEqual(model.durationWeights([{id:'zero',duration_days:0,weight:100}],{duration},null),[{id:'zero',duration_days:0,weight:100}],'no invented duration for empty source');

// Duration is a persisted automatic source; zero-cost leaves remain valid.
const durationSaved=W.apply(plan,W.leaves(plan.phases),[0,40,60],'duration');
assert.deepEqual(W.leaves(durationSaved).map(p=>p.weight),[0,40,60]);
assert(W.leaves(durationSaved).every(p=>p.weight_source==='duration'&&p.weight_reference===null));
assert.deepEqual(W.leaves(plan.phases).map(p=>p.weight),[20,30,50]);


/* Missing values must not silently become confirmed zero in automatic weights. */
for(const missing of [null,undefined,'','   ',false]){
 const badBaseline={...approved[0],activity_costs:[{activity_id:'a',amount:missing},{activity_id:'b',amount:36000},{activity_id:'c',amount:24000}]};
 assert.equal(W.derive(plan,budget,[badBaseline],'2026-11-26').source,'unavailable');
 const badBudget=budget.map(e=>e.activity_id==='a'?{...e,amount:missing}:e);
 assert.equal(W.derive(plan,badBudget,[],'2026-11-26').source,'unavailable');
 const badForecast={snapshot_type:'forecast',as_of:'2026-11-25',total_cost:60000,activity_costs:badBaseline.activity_costs};
 assert.equal(W.derive(plan,budget,[approved[0],badForecast],'2026-11-26').source,'approved');
}
const zeroBudget=budget.map(e=>e.activity_id==='a'?{...e,amount:0}:e);
assert.deepEqual(W.derive(plan,zeroBudget,[],'2026-11-26').weights,[0,37.5,62.5]);
assert.deepEqual(W.proportionalAdjust([15,10,50,25],2,40),[18,12,40,30]);
assert.deepEqual(W.proportionalAdjust([100,0,0],0,50),[50,25,25]);
assert.deepEqual(W.derive({...plan,phases:moved},zeroBudget,[],'2026-11-26').weights,[40,35,25]);
console.log('PASS: confirmed zero vs missing costs, proportional redistribution and saved manual override');
// Plan V1: reproduce the exact four activities, then revise without changing approved data.
{
 const phases=[5,10,15,10].map((duration_days,i)=>({id:'job-'+i,duration_days,weight:0}));
 const plan={phases:model.durationWeights(phases,{duration},null),reference_scope:'S1'};
 assert.deepEqual(plan.phases.map(p=>p.weight),[12.5,25,37.5,25]);
 const checkpoints=[],examples={offer:[15,10,50,25],initial:[16,14,45,25],updated:[18,17,40,25]};
 const lines=phases.map(p=>({activity_id:p.id,offer:null,initial:null,updated:null}));
 const totals={offer:null,initial:null,updated:null};
 let manual;
 for(const [column,expected] of Object.entries(examples)){
  const as_of='2026-11-0'+(checkpoints.length+1);
  lines.forEach((r,i)=>r[column]=expected[i]*1000);totals[column]=100000;
  checkpoints.push({snapshot_type:'worksheet',as_of,worksheet_meta:structuredClone({input:{rows:lines},totals,planning:{reference_scope:'S1'}})});
  const auto=W.derive(plan,[],checkpoints,as_of);
  assert.deepEqual(auto.weights,expected);
  if(column==='offer')manual={...plan,phases:W.apply(plan,auto.rows,W.proportionalAdjust(auto.weights,2,40),'manual')};
  assert.deepEqual(W.derive(manual,[],checkpoints,as_of).weights,[18,12,40,30]);
  assert.deepEqual(W.derive(manual,[],checkpoints,as_of,false).weights,expected);
 }
 assert.deepEqual(W.derive(plan,[],checkpoints,'2026-11-01').weights,examples.offer);
 assert.equal(model.weightSource(plan.phases,checkpoints,[],'2026-11-04','S2'),null);
 const invalid={...approved[0],total_cost:120000.01};
 assert.equal(W.derive({phases:cost.rows},[],[invalid],'2026-11-26').source,'unavailable');
 assert.equal(model.weightSource(cost.rows,[invalid]),null);
 for(const value of [false,null,undefined,'  ']){
  const incomplete=budget.map((e,i)=>i===1?{...e,amount:value}:e);
  assert.equal(model.weightSource(cost.rows,[],incomplete),null);
  const snapshot={...approved[0],activity_costs:approved[0].activity_costs.map((e,i)=>i===1?{...e,amount:value}:e)};
  assert.equal(model.weightSource(cost.rows,[snapshot]),null);
 }
 console.log('PASS Plan V1: duration, offer, initial, updated, preserved manual, recalculation, scope, date, exact cents');
}
