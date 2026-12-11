const assert=require('node:assert/strict'),{companyJornalPrices}=require('./company-catalog.js');
const company={id:'co',catalog:[{id:'cg',name:'Cuadrilla'}]},owner='A';
const works=[{id:'A1',name:'Primera obra',user_id:owner},{id:'A2',name:'Segunda obra',user_id:owner},{id:'B1',name:'Obra ajena',user_id:'B'}];
const terms=[{mode:'unit',unit:'jornal',price:80,valid_from:'2026-10-25'},{mode:'unit',unit:'jornal',price:85,valid_from:'2026-12-01'}];
const assignments=[{user_id:owner,work_id:'A1',contractor_id:'co',concept_id:'cg',economic_terms:terms}];
const reports=[{id:'R1',user_id:owner,work_id:'A1',report_date:'2026-12-05',jornal_estimates:[{activity_key:['m','Tarea','co','cg'],basis:'manual',price:80},{activity_key:['m','Tarea','co','cg'],basis:'pendiente',price:999}]},{id:'R2',user_id:owner,work_id:'A2',report_date:'2026-12-07'},
{id:'R3',user_id:'B',work_id:'B1',report_date:'2026-12-08',jornal_estimates:[{activity_key:['m','Tarea','co','cg'],basis:'manual',price:1000}]}];
const valuations=[{id:'V1',user_id:owner,work_id:'A2',kind:'accrual',entry_date:'2026-12-10',valuation:{input:{report_id:'R2',activity_key:['m','Tarea','co','cg'],void:false},snapshot:{unit:'jornal',price:80}}}];
let prices=companyJornalPrices({company,owner,works,assignments,reports,valuations});
assert.deepEqual(prices.map(r=>r.price),[80,85]);assert.deepEqual(prices[0].lastUse,{work:'A2',workName:'Segunda obra',date:'2026-12-07',kind:'Valoración'});
assert.equal(prices[0].lastRegistered.date,'2026-10-25');assert.equal(prices[1].lastUse,null);
valuations.push({...valuations[0],id:'V2',valuation:{...valuations[0].valuation,input:{...valuations[0].valuation.input,previous_id:'V1',void:true}}});
prices=companyJornalPrices({company,owner,works,assignments,reports,valuations});
assert.deepEqual(prices[0].lastUse,{work:'A1',workName:'Primera obra',date:'2026-12-05',kind:'Estimación'});
console.log('PASS company journal prices: real latest use by work and day, contract date separate, excludes voided/foreign prices');
