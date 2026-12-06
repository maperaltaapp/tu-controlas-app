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
