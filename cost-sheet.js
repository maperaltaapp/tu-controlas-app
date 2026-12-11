/* Unified direct-cost worksheet model. All money is accounted for in cents.
   No allocation, actual expense or missing zero is inferred from progress. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCCostSheet=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const columns=['offer','initial','updated'];
const copy=value=>JSON.parse(JSON.stringify(value));
const leaves=rows=>{const parents=new Set((rows||[]).map(r=>r.parent_id).filter(Boolean));return (rows||[]).filter(r=>r.id&&!r.is_group&&!r.milestone&&!parents.has(r.id))};
function cents(value){if(value===null||value===undefined||String(value).trim()==='')return null;const s=String(value);if(!/^\d+(?:\.\d{1,2})?$/.test(s)||Number(s)>1e10)throw Error('Indica un importe positivo o cero, con hasta dos decimales.');const [whole,fraction='']=s.split('.');return Number(whole)*100+Number(fraction.padEnd(2,'0'))}
function number(value){const n=cents(value);return n===null?null:n/100}
function sum(values){const amounts=values.map(cents);if(!amounts.length||amounts.some(n=>n===null))return null;const total=amounts.reduce((a,b)=>a+b,0);if(total>1e12)throw Error('El total supera el límite permitido.');return total/100}
function totals(rows){return Object.fromEntries(columns.map(k=>[k,sum(rows.map(r=>r[k]))]))}
function registeredActual(entries,date){
 const execution=typeof module==='object'&&module.exports?require('./execution-costs.js'):globalThis.TCExecutionCosts;
 const actual=execution.activeAt(entries,date).filter(row=>row.kind==='actual');
 return sum(actual.map(row=>row.amount));
}
function sale(entries,date){const rows=entries.filter(e=>e.kind==='contract'&&e.entry_date<=date);return rows.length?sum(rows.map(r=>r.amount)):null}
function calculation(input,entries,date){
 const amounts=totals(input.rows),actual=input.actual_mode==='manual'?number(input.manual_actual):registeredActual(entries,date);
 if(actual!==null&&amounts.updated!==null&&amounts.updated<actual)throw Error('El plan actualizado no puede ser menor que el coste real acumulado.');
 return {totals:amounts,actual_cost:actual,remaining_cost:actual===null||amounts.updated===null?null:(cents(amounts.updated)-cents(actual))/100,sale_total:sale(entries,date)};
}
// This is a variance signal, not a required accounting balance. Use only
// explicitly priced leaves whose scheduled end falls on or before the cut.
function cutoffVariance(rows,phases,date,actual){
 const civil=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00Z'))&&new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
 if(!civil(date))return null;
 const actualCents=cents(actual);if(actualCents===null)return null;
 const due=leaves(phases).filter(row=>civil(row.end)&&row.end<=date);
 const byActivity=new Map();for(const row of rows){if(!row.activity_id)continue;if(byActivity.has(row.activity_id)){byActivity.set(row.activity_id,null);continue;}byActivity.set(row.activity_id,row);}
 let known=0,priced=0;const accounted=new Set();
 for(const activity of due){
  if(accounted.has(activity.id))continue;accounted.add(activity.id);
  const amount=cents(byActivity.get(activity.id)?.updated);
  if(amount!==null){known+=amount;priced++;}
 }
 if(!priced||known<=actualCents||known>1e12)return null;
 return {actual:actualCents/100,planned:known/100,shortfall:(known-actualCents)/100,partial:priced<accounted.size};
}
// A unit allowance is not consumed by physical progress or by an unvalued report.
function unitRemaining(a,activity,date,reportGroups,active,execution,terms,past,covered){
 const plan=terms.unitPlan(a,activity);
 if(!plan||date<plan.from||date>plan.to)return null;
 const relevant=active.filter(e=>e.valuation.input.assignment_id===a.id);
 const groups=reportGroups.filter(({group})=>group.key[2]===a.contractor_id&&group.key[3]===a.concept_id&&(group.key[0]==='m'||group.key[1]===a.activity_id));
 // A fallback name, missing valuation, changed report or ambiguous assignment prevents proposing a balance.
 if(!groups.length||groups.length!==relevant.length)return null;
 const matched=new Set();let consumed=0;
 for(const {report,group} of groups){
  if(group.key[0]!=='g'||group.unit!==plan.unit||group.quantity===null||report.report_date<plan.from)return null;
  const valuations=relevant.filter(e=>e.valuation.input.report_id===report.id&&JSON.stringify(e.valuation.input.activity_key)===JSON.stringify(group.key));
  if(valuations.length!==1)return null;
  const e=valuations[0],{input,snapshot}=e.valuation;
  const expected=execution.rateFor(a.economic_terms,report.report_date);
  if(matched.has(e.id)||e.activity_id!==a.activity_id||e.entry_date!==report.report_date||!Number.isFinite(Date.parse(input.expected_report))||Date.parse(input.expected_report)!==Date.parse(report.updated_at)||!expected?.id||expected.id!==input.terms_id||(snapshot?.mode??'unit')!=='unit'||snapshot?.unit!==plan.unit||Number(snapshot.price)!==plan.price||Number(snapshot.quantity)!==group.quantity||![true,false].includes(input.covered))return null;
  if(input.covered){
   const invoice=past.find(row=>row.kind==='actual'&&row.id===input.covered_by&&row.activity_id===a.activity_id);
   if(!invoice||cents(invoice.amount)!==covered.get(invoice.id))return null;
  }
  matched.add(e.id);consumed+=Math.round(group.quantity*1000);
 }
 try{
  execution.amount(plan.quantity,plan.price);
  const remaining=Math.round(plan.quantity*1000)-consumed;
  return remaining<0?null:cents(execution.amount(remaining/1000,plan.price));
 }catch{return null}
}
// A fixed contract explicitly assigned to one activity has one ceiling, not a unit allowance.
function fixedDirectRemaining(a,term,reportGroups,active,execution,past,covered){
 if(!a.id||!a.contractor_id||!a.concept_id||term.unit!=='contrato')return null;
 const ceiling=cents(term.price);if(ceiling===null)return null;
 const related=active.filter(e=>e.valuation.input.assignment_id===a.id);
 const groups=reportGroups.filter(({group})=>group.key[2]===a.contractor_id&&group.key[3]===a.concept_id&&
  (group.key[0]==='m'||group.key[1]===a.activity_id));
 if(related.length!==groups.length)return null;
 const used=new Set();let spent=0;
 for(const {report,group} of groups){
  if(group.key[0]!=='g'||!execution.assignmentActiveOn(a,report.report_date))return null;
  const matches=related.filter(e=>e.valuation.input.report_id===report.id&&JSON.stringify(e.valuation.input.activity_key)===JSON.stringify(group.key));
  if(matches.length!==1)return null;
  const e=matches[0],{input,snapshot}=e.valuation,original=execution.rateFor(a.economic_terms,report.report_date);
  const basis=execution.fixedBasis(original,group.key);
  if(used.has(e.id)||e.activity_id!==a.activity_id||e.entry_date!==report.report_date||!Number.isFinite(Date.parse(input.expected_report))||
     Date.parse(input.expected_report)!==Date.parse(report.updated_at)||!original?.id||original.id!==input.terms_id||basis===null||
     snapshot?.mode!=='fixed'||snapshot.unit!=='%'||snapshot.price!==basis||snapshot.quantity!==input.fixed_percent||
     ![true,false].includes(input.covered))return null;
  try{if(cents(e.amount)!==cents(execution.fixedAmount(input.fixed_percent,basis)))return null}catch{return null}
  if(input.covered){
   const invoice=past.find(row=>row.kind==='actual'&&row.id===input.covered_by&&row.activity_id===a.activity_id);
   if(!invoice||cents(invoice.amount)!==covered.get(invoice.id))return null;
  }
  used.add(e.id);spent+=cents(e.amount);
 }
 return spent<=ceiling?ceiling-spent:null;
}
// Build a pending commitment from each approved split at this cut, never from budget or activity progress.
function contractBalances({assignments=[],entries=[],rows=[],date,activities=[],reports=[]}){
 const execution=typeof module==='object'&&module.exports?require('./execution-costs.js'):window.TCExecutionCosts;
 const terms=typeof module==='object'&&module.exports?require('./company-contract-terms.js'):window.TCCompanyTerms;
 const phases=new Map(activities.map(a=>[a.id,a]));
 const reportGroups=reports.filter(r=>r.report_date<=date).flatMap(report=>execution.groups(report).map(group=>({report,group})));
 const rowIds=new Set(rows.map(r=>r.activity_id).filter(Boolean));
 const past=entries.filter(e=>e.entry_date<=date),replaced=new Set(past.filter(e=>e.kind==='accrual').map(e=>e.valuation?.input?.previous_id).filter(Boolean));
 const active=past.filter(e=>e.kind==='accrual'&&!replaced.has(e.id)&&e.valuation?.input?.void===false);
 const actual=new Map(),covered=new Map(),pending=new Map(),reviews=new Set(),selected=new Set();
 const credit=(map,id,n)=>map.set(id,(map.get(id)||0)+n);
 for(const e of past.filter(e=>e.kind==='actual'))credit(actual,e.activity_id??null,cents(e.amount)||0);
 for(const e of active){
  const n=cents(e.amount)||0,i=e.valuation.input;
  if(i.covered===false)credit(actual,e.activity_id??null,n);
  else if(i.covered&&i.covered_by)credit(covered,i.covered_by,n);
 }
 for(const a of assignments){
  if(selected.has(a.id)||!execution.assignmentActiveOn(a,date))continue;
  selected.add(a.id);
  const t=execution.rateFor(a.economic_terms,date);
  if(t?.mode==='unit'&&rowIds.has(a.activity_id)){
   const id=a.activity_id,n=unitRemaining(a,phases.get(id),date,reportGroups,active,execution,terms,past,covered);
   if(n===null||past.some(e=>e.kind==='actual'&&(e.activity_id==null||e.activity_id===id)&&(cents(e.amount)||0)>(covered.get(e.id)||0)))reviews.add(id);
   else credit(pending,id,n);
   continue;
  }
  if(t?.mode==='fixed'&&!Object.hasOwn(t,'activity_allocations')&&rowIds.has(a.activity_id)){
   const id=a.activity_id,n=fixedDirectRemaining(a,t,reportGroups,active,execution,past,covered);
   if(n===null||past.some(e=>e.kind==='actual'&&(e.activity_id==null||e.activity_id===id)&&(cents(e.amount)||0)>(covered.get(e.id)||0)))reviews.add(id);
   else credit(pending,id,n);
   continue;
  }
  if(t?.mode!=='fixed'||!t.activity_allocations?.length){
   if(rowIds.has(a.activity_id)&&a.concept_id&&a.economic_terms?.length)reviews.add(a.activity_id);
   continue;
  }
  const allocations=new Map(t.activity_allocations.map(r=>[r.activity_id,cents(r.amount)]));
  const settled=active.filter(e=>e.valuation.input.assignment_id===a.id&&e.valuation.snapshot?.mode==='fixed');
  const historic=settled.some(e=>!allocations.has(e.activity_id));
  for(const [id,budget] of allocations){
   if(!rowIds.has(id))continue;
   const spent=settled.filter(e=>e.activity_id===id).reduce((n,e)=>n+(cents(e.amount)||0),0);
   if(historic||budget===null||spent>budget)reviews.add(id);
   else credit(pending,id,budget-spent);
  }
  // An invoice without documented reconciliation may correspond to the same commitment.
  for(const e of past)if(e.kind==='actual'&&(e.activity_id==null||allocations.has(e.activity_id))&&(cents(e.amount)||0)>(covered.get(e.id)||0)){
   if(e.activity_id==null)for(const id of allocations.keys())reviews.add(id);
   else reviews.add(e.activity_id);
  }
 }
 return rows.filter(r=>pending.has(r.activity_id)||rowIds.has(r.activity_id)&&reviews.has(r.activity_id)).map(r=>({id:r.activity_id,name:r.name,actual:(actual.get(r.activity_id)||0)/100,pending:reviews.has(r.activity_id)?null:pending.get(r.activity_id)/100}));
}
function withContractBalances(input,balances,extra){
 if(input.actual_mode!=='records')throw Error('Selecciona el real de los registros para usar contratos.');
 const amounts=new Map();
 for(const row of balances){
  if(!Object.hasOwn(extra,row.id))continue;
  const other=cents(extra[row.id]);
  if(row.pending===null||other===null)throw Error('Revisa la conciliación y completa los otros costes pendientes.');
  const result=cents(row.actual)+cents(row.pending)+other;
  if(result>1e12)throw Error('El importe supera el límite permitido.');
  amounts.set(row.id,result/100);
 }
 if(!amounts.size)throw Error('Indica los otros costes pendientes de al menos una partida.');
 return {...input,rows:input.rows.map(row=>amounts.has(row.activity_id)?{...row,updated:amounts.get(row.activity_id)}:row)};
}
function history(records,date='9999-12-31'){return records.filter(r=>r.snapshot_type==='worksheet'&&r.as_of<=date&&r.worksheet_meta?.input).sort((a,b)=>String(b.created_at||'').localeCompare(String(a.created_at||''))||String(b.id).localeCompare(String(a.id)))}
function approvedInitialSeed(versions,activities,records,date){
 const initial=versions.find(v=>v.version===0);
 const dateInCut=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value<=date;
 if(!initial?.economic_id||!dateInCut(initial.approved_date))return null;
 const record=records.find(r=>r.id===initial.economic_id&&['baseline','pm_initial'].includes(r.snapshot_type)&&dateInCut(r.as_of));
 const historical=leaves(initial.phases),expected=new Set(historical.map(a=>a.id)),current=new Set(activities.map(a=>a.id));
 if(!expected.size||expected.size!==historical.length||current.size!==activities.length||current.size!==expected.size||
  [...current].some(id=>!expected.has(id))||!Array.isArray(record?.activity_costs)||record.activity_costs.length!==expected.size)return null;
 try{
  const amounts=new Map();
  for(const row of record.activity_costs){
   if(!expected.has(row.activity_id)||amounts.has(row.activity_id))return null;
   const amount=cents(row.amount);if(amount===null)return null;
   amounts.set(row.activity_id,amount);
  }
  if(cents(record.total_cost)!==[...amounts.values()].reduce((a,b)=>a+b,0))return null;
  return {record,amounts,availableFrom:initial.approved_date>record.as_of?initial.approved_date:record.as_of};
 }catch{return null;}
}
function seed({plan={},entries=[],records=[],date}){
 const activities=leaves(plan.phases),saved=history(records,date)[0],warnings=[];
 if(saved){
  const input=copy(saved.worksheet_meta.input),byId=new Map(activities.map(a=>[a.id,a]));
  for(const row of input.rows)if(row.activity_id){
   if(byId.has(row.activity_id)){row.name=byId.get(row.activity_id).name;byId.delete(row.activity_id)}
   else{row.activity_id=null;warnings.push('Se conserva una partida retirada del Gantt: '+row.name+'. Revisa su distribución antes de guardar.')}
  }
  for(const activity of byId.values())input.rows.push({id:'g:'+activity.id,activity_id:activity.id,name:activity.name,offer:null,initial:null,updated:null});
  return {input,date:saved.as_of,saved,warnings};
 }
 const ofKind=kind=>records.filter(r=>r.snapshot_type===kind&&r.as_of<=date).sort((a,b)=>String(a.created_at||a.as_of).localeCompare(String(b.created_at||b.as_of))||String(a.id).localeCompare(String(b.id)));
 const versions=(plan.reference_versions||[]).filter(v=>v.kind==='planned'&&v.status==='approved'&&!v.legacy);
 const v0=versions.length?approvedInitialSeed(versions,activities,records,date):null;
 if(versions.length&&!v0)warnings.push('Plan inicial: no se pudo verificar el reparto de V0 para estas partidas.');
 const source={offer:ofKind('offer')[0],initial:versions.length?v0?.record:ofKind('pm_initial')[0],updated:ofKind('forecast').at(-1)};
 const input={rows:activities.map(a=>({id:'g:'+a.id,activity_id:a.id,name:a.name,offer:null,initial:null,updated:null})),actual_mode:'records',manual_actual:null,includes_indirect:Object.fromEntries(columns.map(k=>[k,source[k]?.cost_includes_indirect??null]))};
 if(!activities.length){input.rows=[{id:'custom:whole-work',activity_id:null,name:'Obra completa',...Object.fromEntries(columns.map(k=>[k,source[k]?number(source[k].total_cost):null]))}];return {input,date,saved:null,warnings}}
 const baseline=!versions.length?ofKind('baseline').find(b=>source.initial&&number(b.total_cost)===number(source.initial.total_cost)):null;
 for(const row of input.rows){
  const budget=entries.filter(e=>e.kind==='budget'&&e.activity_id===row.activity_id&&e.entry_date<=date);
  row.offer=budget.length?sum(budget.map(e=>e.amount)):null;
  row.initial=v0?v0.amounts.get(row.activity_id)/100:number((baseline?.activity_costs||[]).find(l=>l.activity_id===row.activity_id)?.amount);
  row.updated=number((source.updated?.activity_costs||[]).find(l=>l.activity_id===row.activity_id)?.amount);
 }
 for(const k of columns){
  const total=sum(input.rows.map(r=>r[k]));
  if(source[k]&&(total===null||total!==number(source[k].total_cost))){
   if(k!=='offer')for(const row of input.rows)row[k]=null;
   warnings.push(({offer:'Oferta',initial:'Plan inicial',updated:'Plan actualizado'})[k]+': existe un total histórico sin distribución completa compatible. Se conserva en el historial; completa las partidas.');
  }
 }
 return {input,date,saved:null,warnings,initialAvailableFrom:v0?.availableFrom??null};
}
function validate(input){
 if(!input||!Array.isArray(input.rows)||!input.rows.length||input.rows.length>200)throw Error('Añade entre una y 200 partidas.');
 const ids=new Set(),activities=new Set();
 for(const row of input.rows){
  if(typeof row.id!=='string'||!row.id||row.id.length>100||ids.has(row.id)||typeof row.name!=='string'||!row.name.trim()||row.name.length>500)throw Error('Revisa los nombres y las partidas duplicadas.');ids.add(row.id);
  if(row.activity_id!==null){if(typeof row.activity_id!=='string'||!row.activity_id||row.activity_id.length>80||activities.has(row.activity_id))throw Error('Revisa las actividades de la planilla.');activities.add(row.activity_id)}
  for(const k of columns)number(row[k]);
 }
 if(!['manual','records'].includes(input.actual_mode)||input.actual_mode==='records'&&input.manual_actual!==null)throw Error('Revisa el origen del coste real acumulado.');
 number(input.manual_actual);for(const k of columns)if(input.includes_indirect?.[k]!==null&&typeof input.includes_indirect?.[k]!=='boolean')throw Error('Revisa el origen de los indirectos.');
 totals(input.rows);return input;
}
return {columns,leaves,cents,number,sum,totals,registeredActual,sale,calculation,cutoffVariance,contractBalances,withContractBalances,history,seed,validate};
});
