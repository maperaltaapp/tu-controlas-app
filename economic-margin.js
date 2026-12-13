/* TU CONTROLAS: immutable PM cost forecasts and approved cost baselines.
   No monetary amount is inferred from progress, elapsed days or certification. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCCostMargin=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=10000000000;
const positive=n=>valid(n)&&n>0;
const explicitAmount=value=>{
 const n=typeof value==='number'?value:typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value.trim())?Number(value):NaN;
 return valid(n)?n:null;
};
const money=n=>Number.isFinite(n)?new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(n):'Sin datos';
const pct=n=>Number.isFinite(n)?new Intl.NumberFormat('es-ES',{maximumFractionDigits:1}).format(n)+' %':'Sin datos';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const day=s=>/^\d{4}-\d{2}-\d{2}$/.test(s||'')?Date.parse(s+'T00:00:00Z')/86400000:NaN;
const displayDate=value=>Number.isFinite(day(value))?new Intl.DateTimeFormat('es-ES',{day:'2-digit',month:'2-digit',year:'numeric',timeZone:'UTC'}).format(new Date(value+'T12:00Z')):String(value??'');
const leaves=rows=>{const parents=new Set((rows||[]).map(r=>r.parent_id).filter(Boolean));return (rows||[]).filter(r=>r.id&&!r.is_group&&!r.milestone&&!parents.has(r.id))};
function latest(records,kind,cutoff){
 const rows=(records||[]).filter(x=>x.snapshot_type===kind&&day(x.as_of)<=day(cutoff));
 return rows.sort((a,b)=>a.as_of.localeCompare(b.as_of)||String(a.created_at||'').localeCompare(String(b.created_at||''))).at(-1)||null;
}
function first(records,kind,cutoff){
 const rows=(records||[]).filter(x=>x.snapshot_type===kind&&day(x.as_of)<=day(cutoff));
 return rows.sort((a,b)=>a.as_of.localeCompare(b.as_of)||String(a.created_at||'').localeCompare(String(b.created_at||'')))[0]||null;
}
const margin=(revenue,cost)=>positive(revenue)&&valid(cost)?(revenue-cost)/revenue*100:null;
const validK=k=>typeof k==='number'&&Number.isFinite(k)&&k>=0&&k<=100;
// The worksheet stores this approved planning pointer when it is saved.
// Never attach an old forecast to whatever happens to be the active revision.
function worksheetComparison(worksheet,versions=[],activeScope=null){
 const result={label:null,scope:null,initialScope:null,initialRelation:'unknown',allowSchedule:true,note:null};
 if(!worksheet)return result;
 const saved=worksheet.worksheet_meta?.planning,asOf=worksheet.as_of;
 const approved=versions.filter(v=>v.kind==='planned'&&v.status==='approved'&&(!v.approved_date||v.approved_date<=asOf)&&!v.legacy);
 const original=approved.find(v=>v.version===0);
 const clean=value=>typeof value==='string'?value.trim():'';
 const initialScope=clean(original?.scope),savedId=clean(saved?.reference_id);
 const reference=savedId?approved.find(v=>v.id===savedId):null;
 if(!reference||reference.version!==saved.reference_version||clean(reference.scope)!==clean(saved.reference_scope)){
  return {...result,initialScope:initialScope||null,allowSchedule:!savedId,note:'No se pudo confirmar la versión de planificación de esta previsión guardada.'};
 }
 const scope=clean(saved.reference_scope),current=clean(activeScope);
 const initialRelation=scope&&initialScope?(scope===initialScope?'same':'different'):'unknown';
 const allowSchedule=!scope||!current||scope===current;
 const notes=[];
 if(!allowSchedule)notes.push('La previsión guardada tiene otro alcance que el Gantt actual; no se proyecta con su calendario.');
 if(initialRelation==='different')notes.push('Alcance distinto del plan inicial: la diferencia no equivale por sí sola a un sobrecoste.');
 if(initialRelation==='unknown')notes.push('No se ha podido confirmar que el alcance sea comparable con el plan inicial.');
 const note=notes.join(' ')||null;
 return {label:'Planificación V'+reference.version,scope:scope||null,initialScope:initialScope||null,initialRelation,allowSchedule,note};
}
function worksheetInitialBaseline(v0,records,date){
 if(!v0?.id||v0.legacy||v0.kind!=='planned'||v0.status!=='approved'||v0.version!==0||v0.economic_id)return null;
 const ids=new Set(leaves(v0.phases).map(row=>row.id));
 if(!ids.size)return null;
 const moneyCents=value=>typeof value==='number'&&valid(value)?Math.round(value*100):null;
 const saved=(records||[]).filter(r=>r.snapshot_type==='worksheet'&&r.as_of<=date&&r.as_of>=(v0.approved_date||'')).sort((a,b)=>
  String(a.created_at||a.as_of).localeCompare(String(b.created_at||b.as_of))||a.as_of.localeCompare(b.as_of)||String(a.id).localeCompare(String(b.id)));
 for(const r of saved){
  const m=r.worksheet_meta,ref=m?.planning,lines=m?.input?.rows;
  if(ref?.reference_id!==v0.id||ref.reference_version!==0||String(ref.reference_scope??'').trim()!==String(v0.scope??'').trim()||
   !Array.isArray(lines)||lines.length!==ids.size)continue;
  const expected=moneyCents(m.totals?.initial),found=new Map();
  for(const item of lines){
   const cents=moneyCents(item.initial);
   if(cents===null||!ids.has(item.activity_id)||found.has(item.activity_id))break;
   found.set(item.activity_id,cents);
  }
  if(expected===null||found.size!==ids.size||[...found.values()].reduce((sum,n)=>sum+n,0)!==expected)continue;
  return {id:r.id+':initial-v0',as_of:r.as_of,total_cost:expected/100,forecast_revenue:explicitAmount(m.sale_total),activity_costs:[...found].map(([activity_id,amount])=>({activity_id,amount:amount/100})),cost_includes_indirect:m.input.includes_indirect?.initial??null,_worksheetV0:true};
 }
 return null;
}
// Only label a difference against the original plan when the worksheet's
// initial column can be traced to that plan, not just to a matching total.
function closingCostComparison(worksheet,versions,records,cutoff,scope,summary){
 const {initial,forecast,kPercent}=summary;
 if(!initial||!forecast)return {reason:null,difference:null};
 const unverified={reason:'unverified',difference:null};
 if(!worksheet||!initial._worksheet||!forecast._worksheet)return unverified;
 if(scope.initialRelation==='different')return {reason:'scope',difference:null};
 if(scope.initialRelation!=='same')return unverified;
 const v0=versions.find(v=>v.kind==='planned'&&v.status==='approved'&&v.version===0&&!v.legacy&&v.approved_date&&v.approved_date<=cutoff);
 if(!v0)return unverified;
 const baseline=v0.economic_id
  ?records.find(r=>r.id===v0.economic_id&&['baseline','pm_initial'].includes(r.snapshot_type)&&r.as_of<=cutoff)
  :worksheetInitialBaseline(v0,records,cutoff);
 const lines=baseline?.activity_costs,worksheetLines=worksheet.worksheet_meta?.input?.rows;
 const expected=new Set(leaves(v0.phases).map(row=>row.id));
 if(!expected.size||!Array.isArray(lines)||!Array.isArray(worksheetLines)||
    lines.length!==expected.size||worksheetLines.length!==expected.size)return unverified;
 const cents=n=>(typeof n==='number'||typeof n==='string'&&n.trim())&&Number.isFinite(Number(n))&&Number(n)>=0&&Number(n)<=2e10?Math.round(Number(n)*100):null;
 const amounts=new Map(lines.map(row=>[row.activity_id,cents(row.amount)]));
 const ids=new Set(worksheetLines.map(row=>row.activity_id));
 const initialCents=cents(initial.total_cost);
 if(ids.size!==expected.size||amounts.size!==expected.size||initialCents===null||
    cents(baseline.total_cost)!==initialCents||[...amounts.values()].some(n=>n===null)||
    [...amounts.values()].reduce((sum,n)=>sum+n,0)!==initialCents||
    worksheetLines.some(row=>!expected.has(row.activity_id)||cents(row.initial)===null||cents(row.initial)!==amounts.get(row.activity_id)))return unverified;
 const basis=record=>record.cost_includes_indirect===true?'included':
  validK(kPercent)&&kPercent>0?'factor':record.cost_includes_indirect===false?'direct':null;
 const openingBasis=basis(initial),closingBasis=basis(forecast);
 if(!openingBasis||openingBasis!==closingBasis)return {reason:'basis',difference:null};
 // An approved monetary record and an editable worksheet can use a different
 // inclusion basis even if the sums and all rows happen to match.
 if(basis(baseline)!==openingBasis)return {reason:'basis',difference:null};
 const start=cents(effectiveCost(Number(initial.total_cost),kPercent,isIncluded(initial)));
 const end=cents(effectiveCost(Number(forecast.total_cost),kPercent,isIncluded(forecast)));
 return start===null||end===null?unverified:{reason:null,difference:(end-start)/100};
}
// Split the change only when all three figures are traceable on the reporting cutoff.
function approvedRevisionComparison(worksheet,versions,records,cutoff,scope,summary){
 const saved=worksheet?.worksheet_meta?.planning,forecast=summary.forecast;
 if(scope.initialRelation!=='different'||!saved?.reference_id||!forecast?._worksheet||worksheet.as_of!==cutoff)return null;
 const approved=versions.filter(v=>v.kind==='planned'&&v.status==='approved'&&!v.legacy&&v.approved_date&&v.approved_date<=cutoff);
 const v0=approved.find(v=>v.version===0),revision=approved.find(v=>v.id===saved.reference_id&&v.version===saved.reference_version&&v.version>0);
 const scopeName=v=>typeof v?.scope==='string'?v.scope.trim():'';
 if(!v0||!revision||!scopeName(v0)||!scopeName(revision)||scopeName(revision)!==String(saved.reference_scope??'').trim()||scopeName(v0)===scopeName(revision))return null;
 const approvedCost=v=>v.economic_id?records.find(r=>r.id===v.economic_id&&['baseline','pm_initial'].includes(r.snapshot_type)&&r.as_of&&r.as_of<=cutoff):worksheetInitialBaseline(v,records,cutoff);
 const original=approvedCost(v0),updated=approvedCost(revision);
 if(!original||!updated||original.id===updated.id||![true,false].includes(original.cost_includes_indirect)||updated.cost_includes_indirect!==original.cost_includes_indirect||forecast.cost_includes_indirect!==original.cost_includes_indirect)return null;
 const cents=n=>{const amount=explicitAmount(n);return amount!==null&&amount<=1e10?Math.round(amount*100):null};
 const exactTotal=(version,lines,key,total)=>{
  const leavesOfVersion=leaves(version.phases),expected=new Set(leavesOfVersion.map(r=>r.id));
  if(!expected.size||expected.size!==leavesOfVersion.length||!Array.isArray(lines)||lines.length!==expected.size)return null;
  let amount=0;
  for(const row of lines){
   if(!expected.delete(row?.activity_id))return null;
   const cost=cents(row[key]);if(cost===null)return null;
   amount+=cost;
  }
  return !expected.size&&amount===cents(total)?amount/100:null;
 };
 const values=[
  exactTotal(v0,original.activity_costs,'amount',original.total_cost),
  exactTotal(revision,updated.activity_costs,'amount',updated.total_cost),
  exactTotal(revision,worksheet.worksheet_meta.input?.rows,'updated',forecast.total_cost)
 ];
 if(values.some(n=>n===null))return null;
 const [opening,revised,closing]=values.map(n=>Math.round(effectiveCost(n,summary.kPercent,original.cost_includes_indirect)*100));
 return {from:0,to:revision.version,revisionDifference:(revised-opening)/100,executionDifference:(closing-revised)/100};
}
function effectiveCost(raw,k,included){
 if(!valid(raw))return null;
 return included===true||!validK(k)?raw:Math.round(raw*(1+k/100)*100)/100;
}
function latestK(records,date){
 const record=latest(records,'k_setting',date);
 if(!record)return null;
 const n=record.k_indirect_pct===null||record.k_indirect_pct===undefined?null:Number(record.k_indirect_pct);
 return validK(n)?n:null;
}
const isIncluded=r=>r?.cost_includes_indirect===true;
function calcMargin(r,k){if(!r)return null;return margin(Number(r.forecast_revenue),effectiveCost(Number(r.total_cost),k,isIncluded(r)));}

// A revisioned forecast uses the sale captured with that worksheet, never
// a later edit to the current sale, even if it is backdated to the same cut.
function worksheetSale(worksheet,versions,contract){
 const meta=worksheet.worksheet_meta,ref=meta.planning,id=ref?.reference_id;
 if(typeof id!=='string'||!id.trim()){
  // A worksheet can be committed without a Gantt: its captured selling price
  // is still authoritative. Only old payloads without the field use the legacy fallback.
  return Object.hasOwn(meta,'sale_total')
   ?{amount:explicitAmount(meta.sale_total),basis:'saved'}
   :{amount:valid(contract)?contract:null,basis:null};
 }
 const saved=versions.find(v=>v.id===id&&v.kind==='planned'&&v.status==='approved'&&!v.legacy&&
  v.version===ref.reference_version&&String(v.scope??'').trim()===String(ref.reference_scope??'').trim()&&
  Number.isFinite(day(v.approved_date))&&day(v.approved_date)<=day(worksheet.as_of));
 return {amount:saved?explicitAmount(meta.sale_total):null,basis:saved?'saved':'unverified'};
}
function summary({records=[],date,offerCost=null,contract=null,referenceEconomicId=undefined,offerEconomicId=undefined,planningVersions=[]}){
 const worksheet=records.filter(r=>r.snapshot_type==='worksheet'&&r.as_of<=date&&r.worksheet_meta?.input).sort((a,b)=>String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id).localeCompare(String(b.id))).at(-1);
 let offer=offerEconomicId===undefined?first(records,'offer',date):records.find(r=>r.id===offerEconomicId&&r.snapshot_type==='offer'&&r.as_of<=date)||null,initial=referenceEconomicId===undefined?first(records,'pm_initial',date):records.find(r=>r.id===referenceEconomicId&&['pm_initial','baseline'].includes(r.snapshot_type)&&r.as_of<=date)||null,baseline=referenceEconomicId===undefined?latest(records,'baseline',date):records.find(r=>r.id===referenceEconomicId&&r.snapshot_type==='baseline'&&r.as_of<=date)||null,forecast=latest(records,'forecast',date);
 if(worksheet){
  const meta=worksheet.worksheet_meta,expectedSale=worksheetSale(worksheet,planningVersions,contract);
  const record=key=>{
   const total=meta.totals?.[key];if(total===null||total===undefined||!valid(Number(total)))return null;
   return {id:worksheet.id+':'+key,snapshot_type:{offer:'offer',initial:'pm_initial',updated:'forecast'}[key],as_of:worksheet.as_of,created_at:worksheet.created_at,total_cost:Number(total),forecast_revenue:key==='updated'?expectedSale.amount:valid(contract)?contract:null,
    actual_cost:key==='updated'?meta.actual_cost:null,remaining_cost:key==='updated'?meta.remaining_cost:null,activity_costs:[],cost_includes_indirect:meta.input.includes_indirect?.[key]??null,source_note:null,_worksheet:true,sale_basis:key==='updated'?expectedSale.basis:null};
  };
  // A formal contractual version owns both its sale and offer cost. The
  // worksheet does not link that column to a contractual version, so it
  // cannot replace an explicit offer (or fill an unlinked revision).
  if(offerEconomicId===undefined)offer=record('offer');
  initial=record('initial');forecast=record('updated');
 }
 const kSnapshot=latest(records,'k_setting',date),k=latestK(records,date);
 const amount=value=>value===null||value===undefined?null:Number(value);
 const offerRevenue=offer?amount(offer.forecast_revenue):null,offerBudget=offer?Number(offer.total_cost):null;
 const sale=forecast?amount(forecast.forecast_revenue):initial?amount(initial.forecast_revenue):valid(contract)?contract:null;
 const last=forecast||initial,rawFinalCost=last?Number(last.total_cost):null;
 const finalCost=last?effectiveCost(rawFinalCost,k,isIncluded(last)):null;
 const offerMarg=calcMargin(offer,k),initialMarg=calcMargin(initial,k);
 const currentMarg=margin(sale,finalCost);
 return {offer,initial,baseline,forecast,kSnapshot,kPercent:k,hasK:validK(k),offerMargin:offerMarg,initialMargin:initialMarg,currentMargin:currentMarg,
  offerCost:offerBudget,offerCostWithK:offer?effectiveCost(offerBudget,k,isIncluded(offer)):null,offerRevenue:offerRevenue,liveOfferCost:valid(offerCost)?offerCost:null,
  contract:valid(contract)?contract:null,currentSale:sale,rawFinalCost,finalCost,indirectCharge:valid(rawFinalCost)&&valid(finalCost)?Math.round((finalCost-rawFinalCost)*100)/100:null,
  benefit:positive(sale)&&valid(finalCost)?sale-finalCost:null,
  gapOffer:currentMarg!==null&&offerMarg!==null?currentMarg-offerMarg:null,
  gapInitial:currentMarg!==null&&initialMarg!==null?currentMarg-initialMarg:null};
}
function pmiDay(value){
 if(typeof value!=='string')return NaN;
 const n=day(value);
 return Number.isFinite(n)&&new Date(n*86400000).toISOString().slice(0,10)===value?n:NaN;
}
function measured(row,date){
 let latest=null,value=null;
 for(const observation of row.observations||[]){
  if(!(observation?.date<=date)||latest!==null&&observation.date<latest||!Number.isFinite(pmiDay(observation.date)))continue;
  const percent=explicitAmount(observation.percent);
  if(percent!==null&&percent<=100){latest=observation.date;value=percent;}
 }
 return value;
}
function plannedCostFractions(rows,date,calendar){
 const cut=pmiDay(date),bounds=rows.map(b=>[pmiDay(b.start),pmiDay(b.end)]);
 if(!Number.isFinite(cut)||!bounds.length||bounds.some(([a,b])=>!Number.isFinite(a)||!Number.isFinite(b)||b<a))return null;
 if(!calendar)return bounds.map(([a,b])=>Math.max(0,Math.min(1,(cut-a+1)/(b-a+1))));
 const working=globalThis.TCWorkCalendar?.working,from=Math.min(...bounds.map(b=>b[0])),to=Math.max(...bounds.map(b=>b[1]));
 if(!working||to-from>3660)return null;
 const prefix=[0];
 try{
  for(let n=from;n<=to;n++){
   const active=working(new Date(n*86400000).toISOString().slice(0,10),calendar);
   if(typeof active!=='boolean')return null;
   prefix.push(prefix.at(-1)+Number(active));
  }
 }catch{return null;}
 const proportions=bounds.map(([start,end])=>{
  const first=prefix[start-from],days=prefix[end-from+1]-first;
  if(!days)return null;
  if(cut<start)return 0;
  return (prefix[Math.min(cut,end)-from+1]-first)/days;
 });
 return proportions.some(x=>x===null)?null:proportions;
}
function evm(plan,entries,date,approved,actualOverride=undefined){
 plan=globalThis.TCGanttVersions?.activePlan(plan,date)||plan;
 const empty={bac:null,pv:null,ev:null,ac:null,cpi:null,spi:null,eacTrend:null,validBaseline:false};
 if(Object.hasOwn(plan||{},'reference_economic_id')&&approved?.id!==plan.reference_economic_id)return empty;
 if(!Number.isFinite(pmiDay(date))||!approved||approved.snapshot_type!=='baseline'||!Array.isArray(approved.activity_costs))return empty;
 if(approved.as_of!==undefined&&(!Number.isFinite(pmiDay(approved.as_of))||approved.as_of>date))return empty;
 const now=leaves(plan?.phases),original=leaves(plan?.baseline),lines=approved.activity_costs;
 if(!now.length||lines.length!==now.length||original.length!==now.length)return empty;
 const byId=new Map(lines.map(i=>[i?.activity_id,explicitAmount(i?.amount)])),baseId=new Map(original.map(r=>[r.id,r]));
 if(byId.size!==now.length||now.some(p=>!byId.has(p.id)||!valid(byId.get(p.id))||!baseId.has(p.id)))return empty;
 const bacCents=now.reduce((n,p)=>n+Math.round(byId.get(p.id)*100),0),bac=bacCents/100;
 if(!positive(bac)||explicitAmount(approved.total_cost)===null||bacCents!==Math.round(explicitAmount(approved.total_cost)*100))return empty;
 let ac=null;
 if(actualOverride!==undefined)ac=valid(actualOverride)?actualOverride:null;
 else{
  // Read each posting once. Keep the work-level total separate from activity coverage.
  const accounted=new Set();
  let total=0;
  for(const entry of entries||[]){
   if(entry.kind!=='actual'||!(entry.entry_date<=date)||!Number.isFinite(pmiDay(entry.entry_date)))continue;
   const amount=explicitAmount(entry.amount);
   if(amount===null)continue;
   accounted.add(entry.activity_id);
   total+=amount;
  }
  if(now.every(row=>accounted.has(row.id)))ac=total;
 }
 // A confirmed zero in the approved budget contributes nothing to EV.
 // Every positive approved line still needs a real measurement.
 const earning=now.filter(p=>byId.get(p.id)>0),values=earning.map(p=>measured(p,date));
 const ev=values.every(v=>v!==null)?earning.reduce((n,p,i)=>n+byId.get(p.id)*values[i]/100,0):null;
 const fractions=plan?.baseline_at?plannedCostFractions(earning.map(p=>baseId.get(p.id)),date,plan.baseline_calendar??plan.working_calendar):null;
 const pv=fractions?earning.reduce((n,p,i)=>n+byId.get(p.id)*fractions[i],0):null;
 const cpi=valid(ev)&&positive(ac)?ev/ac:null,spi=valid(ev)&&positive(pv)?ev/pv:null;
 return {bac,pv,ev,ac,cpi,spi,eacTrend:positive(cpi)?bac/cpi:null,validBaseline:true};
}
function recordedTime(value){
 if(typeof value!=='string'||!Number.isFinite(pmiDay(value.slice(0,10)))||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value))return NaN;
 return Date.parse(value);
}
function historicKResolver(records){
 const settings=(records||[]).filter(row=>row.snapshot_type==='k_setting').map(row=>({
  day:pmiDay(row.as_of),time:recordedTime(row.created_at),amount:explicitAmount(row.k_indirect_pct)
 })).filter(row=>Number.isFinite(row.day)&&Number.isFinite(row.time)).sort((a,b)=>b.day-a.day||b.time-a.time);
 return record=>{
  const cut=pmiDay(record?.as_of),time=recordedTime(record?.created_at);
  if(!Number.isFinite(cut)||!Number.isFinite(time))return null;
  let found=null;
  for(const setting of settings){
   // A backdated setting was not available if it was recorded after the forecast.
   if(setting.day>cut||setting.time>=time)continue;
   if(!found){found=setting;continue;}
   if(setting.day!==found.day||setting.time!==found.time)break;
   if(setting.amount!==found.amount)return null;
  }
  return validK(found?.amount)?found.amount:null;
 };
}
function chart(records,offerMargin,date,k){
 const rows=(records||[]).filter(x=>(x.snapshot_type==='forecast'||x.snapshot_type==='pm_initial')&&day(x.as_of)<=day(date))
  .sort((a,b)=>a.as_of.localeCompare(b.as_of)||String(a.created_at||'').localeCompare(String(b.created_at||'')));
 const obs=rows.map(r=>({date:r.as_of,margin:calcMargin(r,typeof k==='function'?k(r):k)})).filter(x=>x.margin!==null);
 if(!obs.length)return '<p class="ec-margin-empty">Sin previsiones registradas. Registra el coste planificado inicial para comenzar el historial.</p>';
 const all=obs.map(x=>x.margin).concat(Number.isFinite(offerMargin)?[offerMargin]:[]),lo=Math.min(0,...all)-4,hi=Math.max(0,...all)+4,span=Math.max(1,hi-lo);
 const xpos=i=>50+(Math.max(1,obs.length)-1?i/Math.max(1,obs.length-1)*590:295);
 const ypos=v=>180-(v-lo)/span*145;
 let out='<svg class="ec-margin-chart" viewBox="0 0 680 218" role="img" aria-label="Evolución del margen previsto al cierre frente al margen de oferta"><title>Comparación de márgenes</title>';
 for(let k=0;k<=4;k++){const v=lo+span*k/4,y=ypos(v);out+='<line x1="44" x2="653" y1="'+y.toFixed(1)+'" y2="'+y.toFixed(1)+'" stroke="#e0e6ea"/><text x="40" y="'+(y+4).toFixed(1)+'" text-anchor="end">'+pct(v)+'</text>';}
 if(Number.isFinite(offerMargin))out+='<path d="M50 '+ypos(offerMargin).toFixed(1)+' L640 '+ypos(offerMargin).toFixed(1)+'" fill="none" stroke="#64748b" stroke-width="2" stroke-dasharray="6 4"/>';
 out+='<path d="'+obs.map((p,i)=>(i?'L':'M')+xpos(i).toFixed(1)+' '+ypos(p.margin).toFixed(1)).join(' ')+'" fill="none" stroke="#16835d" stroke-width="3"/>';
 obs.forEach((p,i)=>{out+='<circle cx="'+xpos(i).toFixed(1)+'" cy="'+ypos(p.margin).toFixed(1)+'" r="4" fill="#16835d"/>';if(i===0||i===obs.length-1||obs.length<5)out+='<text x="'+xpos(i).toFixed(1)+'" y="207" text-anchor="middle">'+p.date.slice(8)+'/'+p.date.slice(5,7)+'</text>';});
 return out+'</svg><div class="ec-margin-legend"><span>━━ Margen previsto al cierre</span><span>┄ Margen de oferta</span></div>';
}
function indirectRows(s){
 return [['Oferta',s.offer],['Plan inicial',s.initial],['Plan actualizado',s.forecast]].map(([label,record])=>{
  const b=forecastBreakdown(record,s.kPercent),rawRevenue=record?.forecast_revenue;
  const revenue=rawRevenue===null||rawRevenue===undefined||String(rawRevenue).trim()===''?null:Number(rawRevenue);
  return {label,record,total:b.final,indirect:isIncluded(record)?null:b.indirect,
   benefit:positive(revenue)&&valid(b.final)?Math.round((revenue-b.final)*100)/100:null,
   margin:margin(revenue,b.final),included:isIncluded(record)};
 });
}
function indirectHTML(inputs,s=summary(inputs)){
 const rows=indirectRows(s),referenceLabels={'Oferta':inputs.offerReferenceLabel,'Plan inicial':inputs.plannedReferenceLabel,'Plan actualizado':inputs.forecastReferenceLabel};
 const scopes=rows.filter(row=>row.record).map(row=>String(({Oferta:inputs.offerScope,'Plan inicial':inputs.plannedScope,'Plan actualizado':inputs.forecastScope})[row.label]||'').trim());
 const warning=new Set(scopes.filter(Boolean)).size>1?'Cambios de alcance entre referencias. Lee cada margen por separado.':scopes.length>1&&scopes.some(scope=>!scope)?'Alcance sin confirmar para alguna referencia. La comparación es orientativa.':'';
 const stages=rows.map(row=>{
  if(!row.record){
   const label=row.label==='Oferta'&&inputs.offerEconomicId!==undefined?referenceLabels[row.label]:null;
   return '<section class="ec-indirect-version"><h3>'+row.label+'</h3>'+(label?'<p class="ec-source">'+esc(label)+'</p>':'')+'<p class="ec-source">'+(label?'Sin oferta vinculada':'Sin datos')+'</p></section>';
  }
  const values=[['Indirectos añadidos',row.included?'Incluidos de origen':!row.record?'Sin datos':s.hasK?money(row.indirect):'Sin K'],['Coste total',money(row.total)],['Beneficio',money(row.benefit)],['Margen',pct(row.margin)]];
  const source=row.record&&!row.record._worksheet?esc(referenceLabels[row.label]||'Versión sin indicar')+' · '+esc(displayDate(row.record.as_of)):'';
  return '<section class="ec-indirect-version"><h3>'+row.label+'</h3>'+(source?'<p class="ec-source">'+source+'</p>':'')+'<dl>'+values.map(([label,value])=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>').join('')+'</dl></section>';
 }).join('');
 return '<details id="ecIndirects" class="ec-indirects"><summary>Costes indirectos</summary><p class="ec-source">'+(s.hasK?'Factor K: '+pct(s.kPercent):'Sin factor K. No se han añadido costes indirectos.')+' · Corte: '+esc(displayDate(inputs.date))+'</p><div class="ec-indirect-versions">'+stages+'</div>'+(warning?'<p class="ec-source">'+warning+'</p>':'')+'</details>';
}
function kFormHTML(records,date){
 const k=latestK(records,date);
 return '<form id="ecMarginForm"><div class="top"><h2>Costes indirectos</h2><button id="closeTask" type="button" class="light">✕</button></div>'+
  '<input id="ecMarginKind" type="hidden" value="k_setting"><input id="ecMarginNote" type="hidden" value="">'+
  '<label>Factor K (%)<input id="ecMarginK" type="number" min="0" max="100" step="0.001" value="'+(k===null?'':k)+'"></label>'+
  '<div id="ecMarginError" class="status err" role="alert"></div><button id="ecMarginSave" class="dark">Guardar</button></form>';
}
function render(inputs, s=summary(inputs)){
 const review=s.forecast||s.initial;
 const dateLabel=record=>new Intl.DateTimeFormat('es-ES',{timeZone:'UTC'}).format(new Date(record.as_of+'T12:00Z'));
 const signedPercent=value=>Number.isFinite(value)
  ?new Intl.NumberFormat('es-ES',{maximumFractionDigits:1,signDisplay:'exceptZero'}).format(value)+' %'
  :'Sin datos';
 const indirectLabel=record=>{
  if(isIncluded(record))return 'Incluye indirectos de origen';
  if(s.hasK)return s.kPercent===0?'Factor K del 0 %':'Factor K del '+pct(s.kPercent)+' al corte';
  return 'Sin indirectos añadidos';
 };
 const rows=[
  {label:'Margen de oferta',value:s.offerMargin,record:s.offer,reference:inputs.offerReferenceLabel,scope:inputs.offerScope},
  {label:'Margen planificado',value:s.initialMargin,record:s.initial,reference:inputs.plannedReferenceLabel,scope:inputs.plannedScope},
  {label:'Margen actualizado',value:s.forecast?s.currentMargin:null,record:s.forecast,reference:inputs.forecastReferenceLabel,scope:inputs.forecastScope}
 ];
 const extent=Math.max(1,...rows.map(({value})=>Number.isFinite(value)?Math.abs(value):0));
 const bars=rows.map(({label,value,record,reference})=>{
  const tone=value>0?'positive':value<0?'negative':value===0?'neutral':'missing';
  const width=Number.isFinite(value)?Math.abs(value)/extent*50:0;
  const source=record?[reference||'Versión de alcance sin indicar',dateLabel(record)].join(' · '):'';
  return `<li class="ec-margin-comparison-row">
   <div class="ec-margin-comparison-label"><span>${label}</span><strong class="ec-margin-${tone}">${signedPercent(value)}</strong></div>
   <div class="ec-margin-rail" aria-hidden="true">${width?`<span class="ec-margin-fill ec-margin-${tone}" style="width:${width}%"></span>`:''}</div>
   ${record?`<small class="ec-source">${esc(source)} · ${indirectLabel(record)}</small>`:''}
  </li>`;
 }).join('');
 const scopes=rows.filter(({value})=>Number.isFinite(value)).map(({scope})=>String(scope||'').trim());
 const knownScopes=new Set(scopes.filter(Boolean));
 const scopeWarning=knownScopes.size>1?'Cambios de alcance entre referencias. Lee cada margen por separado.':
  scopes.length>1&&scopes.some(scope=>!scope)?'Alcance sin confirmar para alguna referencia. La comparación es orientativa.':'';
 const amounts=s.forecast?[
  ['Coste previsto actualizado',s.finalCost],
  ['Coste real acumulado',s.forecast.actual_cost==null?null:Number(s.forecast.actual_cost)],
  ['Coste pendiente estimado',s.forecast.remaining_cost==null?null:Number(s.forecast.remaining_cost)],
  ['Beneficio final previsto',s.benefit]
 ]:s.initial?[[inputs.plannedReferenceLabel?'Coste planificado':'Coste planificado inicial',s.finalCost]]:[['Coste previsto actualizado',null]];
 const indirects=review&&isIncluded(review)?'El importe registrado ya incluye costes indirectos.':
  s.hasK?'Factor K de costes indirectos: '+pct(s.kPercent)+'. Se aplica a los costes que no incluyen indirectos.':
   'Sin factor K. No se han añadido costes indirectos.';
 return `<section class="ec-card ec-margin-section" aria-labelledby="ecReturnTitle">
  <h2 id="ecReturnTitle">Previsión de cierre</h2>
  <ul class="ec-margin-comparison" aria-label="Comparación de márgenes">${bars}</ul>
  ${scopeWarning?`<p class="ec-source">${scopeWarning}</p>`:''}
  ${s.forecast&&s.gapOffer!==null?`<p class="ec-difference">${new Intl.NumberFormat('es-ES',{maximumFractionDigits:1,signDisplay:'exceptZero'}).format(s.gapOffer)} puntos porcentuales frente a oferta${scopeWarning?' · diferencia orientativa':''}</p>`:''}
  <dl class="ec-amounts">${amounts.map(([label,value])=>`<div><dt>${label}</dt><dd>${money(value)}</dd></div>`).join('')}</dl>
  <p class="${s.hasK||isIncluded(review)?'ec-source':'ec-k-warning'}">${indirects}</p>
 </section>`;
}
// Read the saved snapshot only: later ledger entries must not rewrite this breakdown.
function forecastBreakdown(record,k=null){
 const amount=value=>value===null||value===undefined||typeof value==='boolean'||String(value).trim()===''?null:valid(Number(value))?Number(value):null;
 const actual=amount(record?.actual_cost),remaining=amount(record?.remaining_cost),total=amount(record?.total_cost);
 const sum=actual!==null&&remaining!==null?Math.round((actual+remaining)*100)/100:null;
 const consistent=sum!==null&&total!==null&&Math.round(sum*100)===Math.round(total*100);
 const final=total===null?null:effectiveCost(total,k,isIncluded(record));
 return {actual,remaining,total,consistent,final,indirect:final!==null&&total!==null?Math.round((final-total)*100)/100:null};
}
function forecastDetail(record,k=null,currentContract=undefined,historical=false){
 if(!record)return '<p class="ec-source">Sin previsión actualizada guardada. Registra el coste acumulado y el trabajo pendiente desde Costes directos.</p>';
 const b=forecastBreakdown(record,k),dateLabel=new Intl.DateTimeFormat('es-ES',{timeZone:'UTC'}).format(new Date(record.as_of+'T12:00Z'));
 const exactMoney=value=>Number.isFinite(value)?new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',minimumFractionDigits:2,maximumFractionDigits:2}).format(value):'Sin datos';
 const rows=[['Coste real acumulado',b.actual],['Coste pendiente estimado',b.remaining],['Coste previsto actualizado registrado',b.total]];
 if(validK(k)&&!isIncluded(record))rows.push(['Indirectos añadidos · K '+pct(k),b.indirect],['Coste previsto actualizado con K',b.final]);
 if(record.sale_basis==='unverified'||record.sale_basis==='saved'&&(record.forecast_revenue===null||currentContract!==undefined&&record.forecast_revenue!==currentContract)){
  rows.push(['Venta registrada con la previsión',record.forecast_revenue]);
 }

 const registered=record.created_at&&Number.isFinite(Date.parse(record.created_at))?new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',dateStyle:'short',timeStyle:'short'}).format(new Date(record.created_at)):null;
 return `<div class="ec-forecast-detail"><p class="ec-source">Previsión al ${esc(dateLabel)} · Fecha de corte económica.</p>
 <p class="ec-source">${registered?'Registrada el '+esc(registered)+'.':'Fecha de registro no disponible.'} Importes conservados con los datos disponibles al guardar.</p>
 <dl class="ec-amounts">${rows.map(([label,value])=>`<div><dt>${label}</dt><dd>${exactMoney(value)}</dd></div>`).join('')}</dl>
 ${Array.isArray(record.activity_costs)&&record.activity_costs.length?`<div class="ec-table-scroll"><table class="ec-forecast-table"><caption>Previsión por actividad · Importes registrados</caption><thead><tr><th>Actividad</th><th>Acumulado</th><th>Pendiente</th><th>Previsto</th></tr></thead><tbody>${record.activity_costs.map(line=>`<tr><th scope="row">${esc(line.name||line.activity_id||'Sin asignar a actividad')}</th><td>${exactMoney(line.actual_cost)}</td><td>${exactMoney(line.remaining_cost)}</td><td>${exactMoney(line.amount)}</td></tr>`).join('')}</tbody></table></div>`:''}
 <p class="ec-source">${b.consistent?'Acumulado + pendiente = previsión registrada.':'Desglose incompleto o distinto del total registrado. Revisa esta previsión antes de usarla.'}</p>
 <p class="ec-source">${isIncluded(record)?'Los importes registrados ya incluyen indirectos.':validK(k)?(historical?'K vigente al registrar esta previsión.':'K vigente al corte, aplicado una sola vez sobre el total registrado.'):(historical?'Sin K histórico verificable.':'Sin factor K. No se han añadido costes indirectos.')} El pendiente es una estimación; no se suma al coste real ni modifica la planificación inicial.</p>
 ${record.source_note?`<p class="ec-source ec-forecast-note">Justificación: ${esc(record.source_note)}</p>`:''}</div>`;
}
function marginHistory(records,date,s){
 const breakdown=forecastBreakdown(s.forecast,s.kPercent);
 const values=[
  ['Coste de oferta',s.offerCost],['Coste de oferta con indirectos',s.offerCostWithK],
  ['Coste planificado inicial',s.initial?Number(s.initial.total_cost):null],['Venta final prevista',s.currentSale],
  ['Beneficio final previsto',s.benefit],['Coste real acumulado',breakdown.actual],
  ['Coste pendiente estimado',breakdown.remaining],
  ['Indirectos previstos por K',s.hasK?s.indirectCharge:null]
 ];
 const atRegistration=historicKResolver(records);
 return chart(records,calcMargin(s.offer,atRegistration(s.offer)),date,atRegistration)+
  '<dl class="ec-amounts">'+values.map(([label,v])=>'<div><dt>'+label+'</dt><dd>'+money(v)+'</dd></div>').join('')+'</dl>'+
  '<p class="ec-source">El histórico usa el K vigente al registrar cada previsión.</p>'+
  (records||[]).filter(r=>r.snapshot_type==='forecast'&&day(r.as_of)<=day(date)).slice().sort((a,b)=>b.as_of.localeCompare(a.as_of)||String(b.created_at||'').localeCompare(String(a.created_at||''))).map(r=>`<details class="ec-forecast-revision"><summary>Previsión · ${esc(r.as_of.slice(8)+'/'+r.as_of.slice(5,7)+'/'+r.as_of.slice(0,4))}</summary>${forecastDetail(r,atRegistration(r),undefined,true)}</details>`).join('');
}
function formHTML({plan,finance,records,date}){
 const s=summary({records,date,offerCost:finance.bac,contract:finance.contract});
 const phases=leaves(plan?.phases);
 const existing=s.baseline?.activity_costs||[];
 const fromBaseline=new Map(existing.map(v=>[v.activity_id,Number(v.amount)]));
 const offerMap=new Map((finance.rows||[]).map(v=>[v.id,v.budget]));
 const rows=phases.map(p=>'<label class="ec-margin-line">'+esc(p.name)+'<input type="number" step=".01" min="0" max="10000000000" data-ec-baseline="'+esc(p.id)+'" value="'+(valid(fromBaseline.get(p.id))?fromBaseline.get(p.id):valid(offerMap.get(p.id))?offerMap.get(p.id):'')+'" placeholder="Coste aprobado €" required></label>').join('');
 const types='<option value="forecast">Actualizar coste previsto</option><option value="pm_initial">Registrar coste planificado inicial</option><option value="offer">Registrar coste y venta de oferta</option><option value="baseline">Registrar costes planificados de referencia</option><option value="k_setting">Configurar K de indirectos</option>';
 const forecastRows=phases.length?'<label class="ec-k-check"><input type="checkbox" id="ecForecastByActivity"> Desglosar pendiente por actividad</label><div id="ecForecastLines" hidden>'+[...phases,{id:'',name:'Sin asignar a actividad'}].map(p=>`<label class="ec-forecast-line"><span>${esc(p.name)}<small>Acumulado: <b data-ec-forecast-actual="${esc(p.id)}">Sin datos</b></small></span><input type="number" step=".01" min="0" max="10000000000" data-ec-forecast-id="${esc(p.id)}" aria-label="Pendiente de ${esc(p.name)}" placeholder="Pendiente €" ${p.id?'':'value="0"'} disabled></label>`).join('')+'<p class="small">Completa todas las actividades, incluso 0. Los costes sin actividad se mantienen aparte; no afectan a la ponderación de las partidas.</p></div>':'';
 return '<form id="ecMarginForm"><div class="top"><h2>Costes directos</h2><button type="button" id="closeTask" class="light">✕</button></div>'+
 '<p class="small">Cada guardado añade una versión fechada y conserva las referencias anteriores.</p>'+
 '<label>Tipo de registro<select id="ecMarginKind">'+types+'</select></label>'+
 '<div class="ec-margin-field ec-m-offer ec-m-initial"><label>Coste estimado (€)<input id="ecMarginTotal" type="number" step=".01" min="0" max="10000000000" data-offer-default="'+(valid(s.offer?.total_cost)?s.offer.total_cost:valid(finance.bac)?finance.bac:'')+'" data-pm-default="'+(valid(s.initial?.total_cost)?s.initial.total_cost:valid(finance.bac)?finance.bac:'')+'"></label></div>'+
 '<div class="ec-margin-field ec-m-forecast"><label>Fecha de corte económica<input id="ecMarginDate" type="date" min="0001-01-01" max="'+esc(date)+'" value="'+esc(date)+'"></label><p class="small">El acumulado incluye costes con fecha hasta el corte, según los datos disponibles ahora. La fecha de registro se conserva por separado.</p>'+
 '<label>Coste real acumulado al corte (AC)<input id="ecMarginActual" type="number" readonly value="'+(valid(finance.ac)?finance.ac:'')+'" placeholder="Faltan costes por registrar"></label>'+
 forecastRows+'<label>Coste pendiente estimado<input id="ecMarginRemaining" type="number" step=".01" min="0" max="10000000000" placeholder="Pendiente de ejecutar"></label><output id="ecMarginPreview" class="small" aria-live="polite"></output></div>'+
 '<div class="ec-margin-field ec-m-baseline"><p class="small">Distribuye el coste planificado de referencia entre las actividades.</p>'+rows+
 '<label>Referencia de aprobación de la dirección<input id="ecMarginApproval" maxlength="160" placeholder="Acta, correo o autorización"></label></div>'+
 '<div class="ec-margin-field ec-m-k"><p class="small">K es un porcentaje sobre costes directos. Dejalo vacío para desactivar K y mostrar margen sin indirectos añadidos.</p><label>Factor K de costes indirectos (%)<input id="ecMarginK" type="number" step=".001" min="0" max="100" placeholder="Ej. 5" value="'+(s.kPercent===null?'':s.kPercent)+'"></label></div>'+
 '<div class="ec-margin-field ec-m-scope"><label class="ec-k-check"><input id="ecCostIncludesIndirect" type="checkbox"> Los costes introducidos ya incluyen indirectos (no aplicar K de nuevo)</label></div>'+
 '<label>Venta prevista final (€)<input id="ecMarginRevenue" type="number" step=".01" min="0" max="10000000000" value="'+(valid(s.currentSale)?s.currentSale:valid(finance.contract)?finance.contract:'')+'"></label>'+
 '<label>Nota / justificación<input id="ecMarginNote" maxlength="300" placeholder="Motivo de la previsión o revisión"></label>'+
 '<p class="status err" id="ecMarginError" role="alert"></p><button id="ecMarginSave" class="dark" type="submit">Guardar revisión</button></form>';
}
function forecastDate(form,info){
 const value=form.querySelector('#ecMarginDate')?.value??info.date;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(value||'')||value<'0001-01-01'||!Number.isFinite(day(value))||new Date(value+'T00:00:00Z').toISOString().slice(0,10)!==value||value>info.date)throw Error('Indica una fecha de corte válida, hasta el día de hoy.');
 return value;
}
function forecastFinance(form,info){
 const date=forecastDate(form,info);
 if(date!==info.date&&typeof info.financeAt!=='function')throw Error('Actualiza los costes antes de calcular una fecha de corte anterior.');
 return {date,finance:typeof info.financeAt==='function'?info.financeAt(date):info.finance};
}
function activityForecast(plan,finance,values){
 const phases=leaves(plan?.phases);if(!phases.length||phases.length>100||!valid(finance?.ac))throw Error('Completa los costes reales de todas las actividades al corte.');
 const byId=new Map((finance.rows||[]).map(r=>[r.id,r]));
 const cents=value=>{if(value===null||value===undefined||String(value).trim()===''||!valid(Number(value)))throw Error('Completa el pendiente de todas las actividades, incluso 0.');return Math.round(Number(value)*100)};
 const lines=phases.map(p=>{const actual=byId.get(p.id)?.actual;if(!valid(actual))throw Error('Faltan costes reales de '+p.name+' al corte.');const a=Math.round(actual*100),r=cents(values.get(p.id));return {activity_id:p.id,name:p.name,actual_cost:a/100,remaining_cost:r/100,amount:(a+r)/100}});
 const unassigned=Math.round(finance.ac*100)-lines.reduce((n,r)=>n+Math.round(r.actual_cost*100),0),pending=cents(values.get(null)??0);
 if(unassigned<0)throw Error('El acumulado de actividades supera el coste total. Actualiza los datos.');
 if(unassigned||pending)lines.push({activity_id:null,name:'Sin asignar a actividad',actual_cost:unassigned/100,remaining_cost:pending/100,amount:(unassigned+pending)/100});
 if(lines.some(r=>!valid(r.amount))||lines.reduce((n,r)=>n+Math.round(r.amount*100),0)>1000000000000)throw Error('El total supera el importe permitido.');
 return lines;
}
const forecastValues=form=>new Map([...form.querySelectorAll('[data-ec-forecast-id]')].map(el=>[el.dataset.ecForecastId||null,el.value]));
function configureForm(form,info={}){
 const totalInput=form.querySelector('#ecMarginTotal');
 const kToggle=form.querySelector('#ecMarginK');
 const costs={offer:totalInput.dataset.offerDefault||'',pm_initial:totalInput.dataset.pmDefault||''};
 const cutoff=form.querySelector('#ecMarginDate'),remainingInput=form.querySelector('#ecMarginRemaining'),preview=form.querySelector('#ecMarginPreview');
 const byActivity=form.querySelector('#ecForecastByActivity'),lineBox=form.querySelector('#ecForecastLines');let globalRemaining=remainingInput?.value||'';
 const updatePreview=()=>{
  if(!cutoff||!preview)return;
  try{
   const context=forecastFinance(form,{...info,date:info.date||cutoff.max}),ac=context.finance?.ac;
   form.querySelector('#ecMarginActual').value=valid(ac)?Math.round(ac*100)/100:'';
   if(byActivity?.checked){
    const byId=new Map((context.finance?.rows||[]).map(r=>[r.id,r.actual]));
    const known=(context.finance?.rows||[]).every(r=>valid(r.actual));
    for(const el of form.querySelectorAll('[data-ec-forecast-actual]')){const id=el.dataset.ecForecastActual,amount=id?byId.get(id):known&&valid(ac)?Math.round((ac-(context.finance.rows||[]).reduce((n,r)=>n+r.actual,0))*100)/100:null;el.textContent=money(amount)}
    const lines=activityForecast(info.plan,context.finance,forecastValues(form));
    remainingInput.value=String(lines.reduce((n,r)=>n+Math.round(r.remaining_cost*100),0)/100);
   }
   const raw=remainingInput.value.trim(),remaining=Number(raw),total=valid(ac)&&raw&&valid(remaining)?Math.round((ac+Math.round(remaining*100)/100)*100)/100:null;
   preview.textContent=!valid(ac)?'Faltan costes reales al corte; no se asumen importes cero.':total===null?'Indica el coste pendiente para revisar la previsión.':!valid(total)?'El total supera el importe permitido.':'Previsión calculada: '+new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(total)+' (acumulado + pendiente).';
  }catch(error){if(byActivity?.checked)remainingInput.value='';else form.querySelector('#ecMarginActual').value='';preview.textContent=error.message}
 };
 cutoff?.addEventListener('input',updatePreview);remainingInput?.addEventListener('input',updatePreview);
 let previousKind=null;
 const choose=()=>{const kind=form.querySelector('#ecMarginKind').value;
 if(previousKind==='offer'||previousKind==='pm_initial')costs[previousKind]=totalInput.value;
 if(kind==='offer'||kind==='pm_initial')totalInput.value=costs[kind]||'';
 previousKind=kind;
 for(const el of form.querySelectorAll('.ec-margin-field'))el.hidden=!(kind==='offer'&&el.classList.contains('ec-m-offer')||kind==='pm_initial'&&el.classList.contains('ec-m-initial')||kind==='forecast'&&el.classList.contains('ec-m-forecast')||kind==='baseline'&&el.classList.contains('ec-m-baseline'));
 const baseline=kind==='baseline',isK=kind==='k_setting';
 form.querySelector('#ecMarginRevenue').closest('label').hidden=baseline||isK;
 for(const el of form.querySelectorAll('.ec-m-scope'))el.hidden=baseline||isK;
 for(const el of form.querySelectorAll('.ec-m-k'))el.hidden=!isK;
 kToggle.required=false;
 form.querySelector('#ecMarginApproval').required=baseline;
 for(const el of form.querySelectorAll('[data-ec-baseline]'))el.required=baseline;
 if(cutoff){cutoff.required=kind==='forecast';cutoff.disabled=kind!=='forecast'}
 if(remainingInput)remainingInput.disabled=kind!=='forecast';
 const detailed=kind==='forecast'&&byActivity?.checked;
 if(byActivity)byActivity.disabled=kind!=='forecast';
 if(lineBox)lineBox.hidden=!detailed;
 for(const el of form.querySelectorAll('[data-ec-forecast-id]'))el.disabled=!detailed;
 if(remainingInput)remainingInput.readOnly=!!detailed;
 if(kind==='forecast')updatePreview();
 };
 byActivity?.addEventListener('change',()=>{if(byActivity.checked)globalRemaining=remainingInput.value;else remainingInput.value=globalRemaining;choose()});
 for(const el of form.querySelectorAll('[data-ec-forecast-id]'))el.addEventListener('input',updatePreview);
 form.querySelector('#ecMarginKind').addEventListener('change',choose);choose();
}
function parseForm(form,info){
 const kind=form.querySelector('#ecMarginKind').value,amount=id=>{const s=form.querySelector('#'+id).value.trim(),v=Number(s);if(!s||!valid(v))throw Error('Indica un importe válido en los campos necesarios.');return Math.round(v*100)/100};
 let total=null,actual=null,remaining=null,activity_costs=[],approval_reference=null,k_indirect_pct=null,cost_includes_indirect=null;
 let asOf=info.date;
 const revenue=kind==='baseline'||kind==='k_setting'?null:amount('ecMarginRevenue');
 if(kind!=='baseline'&&kind!=='k_setting'&&!positive(revenue))throw Error('Indica una venta prevista mayor que cero.');
 if(kind==='offer'||kind==='pm_initial'||kind==='forecast')cost_includes_indirect=!!form.querySelector('#ecCostIncludesIndirect')?.checked;
 if(kind==='offer'||kind==='pm_initial')total=amount('ecMarginTotal');
 else if(kind==='forecast'){
  const context=forecastFinance(form,info);asOf=context.date;
  if(!valid(context.finance?.ac))throw Error('Completa los costes reales de todas las partidas al corte antes de cerrar una previsión. No asumimos ceros sin confirmar.');
  actual=Math.round(context.finance.ac*100)/100;
  if(form.querySelector('#ecForecastByActivity')?.checked){activity_costs=activityForecast(info.plan,context.finance,forecastValues(form));remaining=activity_costs.reduce((n,r)=>n+Math.round(r.remaining_cost*100),0)/100;}
  else remaining=amount('ecMarginRemaining');
  total=Math.round((actual+remaining)*100)/100;
  if(!valid(total))throw Error('El total supera el importe permitido.');
 } else if(kind==='k_setting'){
  total=0;
  const raw=form.querySelector('#ecMarginK').value.trim();
  if(raw!==''){const n=Number(raw);if(!validK(n))throw Error('K debe estar entre 0 % y 100 %.');k_indirect_pct=Math.round(n*1000)/1000;}
 } else if(kind==='baseline'){
  if(!info.plan?.baseline_at)throw Error('Primero guarda la planificación inicial en el Gantt.');
  const phases=leaves(info.plan.phases);if(!phases.length)throw Error('La obra no tiene actividades con costes.');
  activity_costs=phases.map(p=>{const el=[...form.querySelectorAll('[data-ec-baseline]')].find(x=>x.dataset.ecBaseline===p.id),s=el?.value?.trim(),n=Number(s);if(!s||!valid(n))throw Error('Completa el coste aprobado de todas las actividades, incluso 0.');return {activity_id:p.id,amount:Math.round(n*100)/100}});
  total=Math.round(activity_costs.reduce((n,x)=>n+x.amount,0)*100)/100;
  if(!positive(total))throw Error('El coste planificado de referencia debe ser mayor que cero.');
  approval_reference=form.querySelector('#ecMarginApproval').value.trim();
  if(!approval_reference)throw Error('Indica la referencia de aprobación por la dirección.');
 } else throw Error('Tipo de registro desconocido.');
 const note=form.querySelector('#ecMarginNote').value.trim();
 return {work_id:info.id,snapshot_type:kind,as_of:asOf,total_cost:total,forecast_revenue:revenue,actual_cost:actual,remaining_cost:remaining,activity_costs,approval_reference,source_note:note||null,k_indirect_pct,cost_includes_indirect};
}
return {valid,validK,effectiveCost,latestK,leaves,first,latest,margin,summary,evm,chart,render,indirectRows,indirectHTML,kFormHTML,forecastBreakdown,forecastDetail,activityForecast,marginHistory,formHTML,configureForm,parseForm,worksheetComparison,worksheetInitialBaseline,closingCostComparison,approvedRevisionComparison};
});
