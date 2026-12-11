const assert=require('node:assert/strict'),{companyJornalPrices,companyTariffRows}=require('./company-catalog.js');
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

const tariffAssignments=[
 {...assignments[0],id:'one',economic_terms:terms.map((t,i)=>({...t,id:'t'+i}))},
 {...assignments[0],id:'two',work_id:'A2',economic_terms:[{id:'three',price:80,mode:'unit',unit:'jornal',valid_from:'2026-11-02'}]},
 {...assignments[0],id:'three',contractor_id:'another',economic_terms:[{id:'wrong',price:80,mode:'unit',unit:'jornal',valid_from:'2026-11-03'}]},
 {...assignments[0],id:'fixed',economic_terms:[{id:'fixed',price:80,mode:'fixed',unit:'contrato',valid_from:'2026-11-04'}]},
];
const merged=companyTariffRows({company,owner,works,assignments:tariffAssignments,reports,valuations});
assert.equal(merged.length,3);
const common=merged.find(r=>r.price===80&&r.mode==='unit');
assert.equal(common.resource,'Cuadrilla');assert.deepEqual(common.conditions.map(c=>[c.workId,c.date]),[['A2','2026-11-02'],['A1','2026-10-25']]);
assert.equal(common.lastUse.date,'2026-12-05');assert.equal(common.lastUse.work,'A1');
const useOnly=companyTariffRows({company,owner,works,reports,valuations});
assert.equal(useOnly.length,1);assert.equal(useOnly[0].conditions.length,0);assert.equal(useOnly[0].price,80);
console.log('PASS tariff rows combine contract and latest use by stable resource/unit/price, retain both works and effective dates, and separate fixed from unit prices');
