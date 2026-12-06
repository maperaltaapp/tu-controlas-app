// Economic cutoff UI with synthetic costs; no network or production data.
const assert=require('node:assert/strict'),{parseHTML}=require('linkedom');
const M=require('./economic-margin.js'),E=require('./economic-v1.js');
const date='2026-12-06',plan={phases:[]},entries=[
 {kind:'actual',activity_id:null,entry_date:'2026-11-20',amount:40000},
 {kind:'actual',activity_id:null,entry_date:'2026-12-01',amount:5000}
];
const info={id:'work-1',date,plan,finance:E.finance(plan,entries,date),financeAt:cutoff=>E.finance(plan,entries,cutoff)};
const {window}=parseHTML(M.formHTML({plan,finance:info.finance,records:[],date})),form=window.document.querySelector('form'),get=id=>form.querySelector('#'+id);
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value||this.querySelector('option')?.value||''},set(v){for(const option of this.querySelectorAll('option'))option.toggleAttribute('selected',option.value===v)}});
M.configureForm(form,info);
const input=(id,value)=>{get(id).value=value;get(id).dispatchEvent(new window.Event('input'))};
input('ecMarginRemaining','65000');get('ecMarginRevenue').value='150000';
assert.equal(get('ecMarginActual').value,'45000');assert.match(get('ecMarginPreview').textContent,/110\.000,00/);
input('ecMarginDate','2026-11-26');assert.equal(get('ecMarginActual').value,'40000');assert.match(get('ecMarginPreview').textContent,/105\.000,00/);
get('ecMarginActual').value='999999'; // Readonly display is never used as the source.
const saved=M.parseForm(form,info);assert.equal(saved.as_of,'2026-11-26');assert.equal(saved.actual_cost,40000);assert.equal(saved.remaining_cost,65000);assert.equal(saved.total_cost,105000);
for(const bad of ['','2026-02-30','2026-13-01','2026-12-07','0000-01-01']){
 input('ecMarginDate',bad);assert.equal(get('ecMarginActual').value,'');assert.throws(()=>M.parseForm(form,info),/fecha de corte/);
}
input('ecMarginDate','2026-10-01');assert.match(get('ecMarginPreview').textContent,/Faltan costes reales/);assert.throws(()=>M.parseForm(form,info),/costes reales/);
input('ecMarginDate','2026-11-26');input('ecMarginRemaining','0');assert.equal(M.parseForm(form,info).total_cost,40000);
input('ecMarginRemaining','');assert.throws(()=>M.parseForm(form,info),/importe válido/);
input('ecMarginRemaining','10000000000');assert.match(get('ecMarginPreview').textContent,/supera/);assert.throws(()=>M.parseForm(form,info),/supera/);
input('ecMarginRemaining','65000');get('ecMarginKind').value='k_setting';get('ecMarginKind').dispatchEvent(new window.Event('change'));assert.equal(get('ecMarginDate').required,false);assert.equal(get('ecMarginDate').disabled,true);assert.equal(get('ecMarginRemaining').disabled,true);
get('ecMarginK').value='5';assert.equal(M.parseForm(form,info).as_of,date,'Changing the forecast cutoff cannot backdate K');
get('ecMarginKind').value='forecast';get('ecMarginKind').dispatchEvent(new window.Event('change'));assert.equal(get('ecMarginDate').value,'2026-11-26');assert.equal(get('ecMarginRemaining').value,'65000');assert.equal(get('ecMarginDate').disabled,false);
const historical=M.forecastDetail({...saved,created_at:'2026-12-06T17:00:00Z'});
assert.match(historical,/26\/11\/2026/);assert.match(historical,/Registrada el 6\/12\/26, 18:00/);assert.match(historical,/datos disponibles al guardar/);
assert.throws(()=>M.parseForm(form,{...info,financeAt:undefined}),/Actualiza los costes/);
assert.deepEqual(entries.map(row=>row.amount),[40000,5000]);
console.log('PASS: economic cutoff recalculates known costs, excludes later dates, preserves registration time, validates dates/totals and keeps forecast drafts across modes.');

const activityPlan={phases:[{id:'p1',name:'Primera <prueba>',weight:40},{id:'p2',name:'Segunda',weight:60}]};
const activityEntries=[{kind:'actual',activity_id:'p1',entry_date:'2026-11-20',amount:10000},{kind:'actual',activity_id:'p2',entry_date:'2026-11-20',amount:30000}];
const activityInfo={...info,plan:activityPlan,finance:E.finance(activityPlan,activityEntries,date),financeAt:cutoff=>E.finance(activityPlan,activityEntries,cutoff)};
const dom=parseHTML(M.formHTML({plan:activityPlan,finance:activityInfo.finance,records:[],date})),af=dom.document.querySelector('form'),ag=id=>af.querySelector('#'+id);
M.configureForm(af,activityInfo);ag('ecMarginRemaining').value='9';ag('ecMarginRevenue').value='150000';
ag('ecForecastByActivity').checked=true;ag('ecForecastByActivity').dispatchEvent(new dom.window.Event('change'));
const forecastInputs=[...af.querySelectorAll('[data-ec-forecast-id]')];
forecastInputs[0].value='20000';forecastInputs[1].value='45000';forecastInputs[1].dispatchEvent(new dom.window.Event('input'));
assert.equal(ag('ecMarginRemaining').readOnly,true);assert.equal(ag('ecMarginRemaining').value,'65000');assert.match(ag('ecMarginPreview').textContent,/105\.000,00/);
ag('ecMarginRemaining').value='999';const activitySaved=M.parseForm(af,activityInfo);assert.equal(activitySaved.total_cost,105000);assert.equal(activitySaved.remaining_cost,65000);assert.equal(activitySaved.activity_costs.length,2);
const rendered=M.forecastDetail(activitySaved);assert.match(rendered,/Previsión por actividad/);assert.match(rendered,/Primera &lt;prueba&gt;/);assert.doesNotMatch(rendered,/<prueba>/);
const W=require('./economic-weights.js'),weighted=W.derive(activityPlan,[],[{...activitySaved,created_at:'2026-12-06T10:00:00Z'}],date);
assert.equal(weighted.source,'forecast');assert.deepEqual(weighted.costs,[30000,75000]);assert.deepEqual(weighted.weights,[28.57,71.43]);
const manualPlan={phases:activityPlan.phases.map(p=>({...p,weight_source:'manual'}))};assert.deepEqual(W.derive(manualPlan,[],[activitySaved],date).weights,[40,60]);
forecastInputs[1].value='';forecastInputs[1].dispatchEvent(new dom.window.Event('input'));assert.throws(()=>M.parseForm(af,activityInfo),/todas las actividades/);
forecastInputs[1].value='45000';forecastInputs[1].dispatchEvent(new dom.window.Event('input'));
const unassigned=M.activityForecast(activityPlan,{...activityInfo.finance,ac:40500},new Map([['p1','20000'],['p2','45000'],[null,'500']]));
assert.equal(unassigned.length,3);assert.equal(unassigned.at(-1).amount,1000);assert.equal(W.derive(activityPlan,[],[{...activitySaved,total_cost:106000,activity_costs:unassigned}],date).source,'unavailable','Unassigned costs must not generate activity weights');
ag('ecForecastByActivity').checked=false;ag('ecForecastByActivity').dispatchEvent(new dom.window.Event('change'));assert.equal(ag('ecMarginRemaining').value,'9');assert(forecastInputs.every(el=>el.disabled));
assert.equal(M.parseForm(af,activityInfo).activity_costs.length,0,'Global mode remains backward compatible');
assert.deepEqual(activityEntries.map(r=>r.amount),[10000,30000]);
console.log('PASS: complete activity forecasts, exact totals, explicit zero/missing, unassigned work costs, escaped historical names, forecast weights/manual override and unchanged ledger.');
