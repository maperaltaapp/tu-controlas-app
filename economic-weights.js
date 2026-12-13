/* TU CONTROLAS · Cost-derived progress weights with exact 0.01%-point accounting.
   This module never writes budgets, approved cost baselines or planning snapshots. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCWeights=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const validAmount=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0&&n<=1e10;
const confirmedAmount=n=>(typeof n==='number'||typeof n==='string'&&n.trim()!=='')&&validAmount(Number(n));
const matchesTotal=(amounts,total)=>confirmedAmount(total)&&amounts.every(confirmedAmount)&&
 amounts.reduce((sum,value)=>sum+Math.round(Number(value)*100),0)===Math.round(Number(total)*100);
const leaves=rows=>{const children=new Set((rows||[]).map(r=>r.parent_id).filter(Boolean));return (rows||[]).filter(r=>r?.id&&!r.is_group&&!r.milestone&&!children.has(r.id))};
function allocate(costs){
 if(!Array.isArray(costs)||!costs.length||costs.length>100||costs.some(n=>!validAmount(n)))throw Error('Indica los costes previstos de todas las partidas.');
 const total=costs.reduce((a,b)=>a+b,0);
 if(!Number.isFinite(total)||total<=0)throw Error('El coste previsto total debe ser mayor que cero.');
 const shares=costs.map((v,i)=>({i,raw:v/total*10000}));
 const cents=shares.map(x=>Math.floor(x.raw+1e-10));
 let remaining=10000-cents.reduce((a,b)=>a+b,0);
 if(remaining<0||remaining>costs.length)throw Error('No se pudo redondear el reparto.');
 for(const item of [...shares].sort((a,b)=>(b.raw-Math.floor(b.raw))-(a.raw-Math.floor(a.raw))||a.i-b.i).slice(0,remaining))cents[item.i]++;
 return cents.map(v=>v/100);
}
function equalAdjust(current,index,desired){
 if(!Array.isArray(current)||!current.length||current.length>100||!Number.isInteger(index)||index<0||index>=current.length)throw Error('Selecciona una partida válida.');
 const toCents=n=>{if(typeof n!=='number'||!Number.isFinite(n)||n<0||n>100)throw Error('Ponderación no válida: debe estar entre 0 % y 100 %.');return Math.round(n*100)};
 const originalSum=current.reduce((a,b)=>a+b,0);
 if(Math.abs(originalSum-100)>.01)throw Error('Primero ajusta la ponderación total al 100 %.');
 const now=allocate(current).map(toCents);
 const wanted=toCents(desired);if(now.length===1){if(wanted!==10000)throw Error('La única partida debe pesar 100 %.');return [100];}
 const diff=wanted-now[index],others=now.map((_,i)=>i).filter(i=>i!==index);
 if(diff>0){
  let toRemove=diff,available=others.filter(i=>now[i]>0);
  while(toRemove>0){
   if(!available.length)throw Error('No se pueden reducir más la ponderación de las otras partidas.');
   const equal=Math.max(1,Math.floor(toRemove/available.length));
   for(const i of available){
    if(!toRemove)break;
    const take=Math.min(equal,now[i],toRemove);now[i]-=take;toRemove-=take;
   }
   available=available.filter(i=>now[i]>0);
  }
 }else if(diff<0){
  let give=-diff;
  const each=Math.floor(give/others.length);
  for(const i of others)now[i]+=each;
  give-=each*others.length;
  for(let i=0;i<give;i++)now[others[i]]++;
 }
 now[index]=wanted;
 if(now.reduce((a,b)=>a+b,0)!==10000)throw Error('La ponderación total no es 100,00 %.');
 return now.map(v=>v/100);
}
function proportionalAdjust(current,index,desired){
 if(!Array.isArray(current)||!current.length||current.length>100||!Number.isInteger(index)||index<0||index>=current.length||current.some(n=>!validAmount(n)||n>100)||!Number.isFinite(desired)||desired<0||desired>100||Math.abs(current.reduce((n,x)=>n+x,0)-100)>.01)throw Error('Revisa la ponderación y el importe: la suma debe ser 100 %.');
 if(current.length===1){if(desired!==100)throw Error('La única partida debe pesar 100 %.');return [100]}
 const target=Math.round(desired*100),others=current.map((n,i)=>({n,i})).filter(x=>x.i!==index),sum=others.reduce((n,x)=>n+x.n,0),raw=others.map(x=>({...x,cents:(10000-target)*(sum?x.n/sum:1/others.length)})),out=current.map(()=>0);out[index]=target;
 for(const row of raw)out[row.i]=Math.floor(row.cents+1e-8);
 let remainder=10000-out.reduce((n,x)=>n+x,0);
 for(const row of [...raw].sort((a,b)=>(b.cents-Math.floor(b.cents))-(a.cents-Math.floor(a.cents))||a.i-b.i).slice(0,remainder))out[row.i]++;
 return out.map(n=>n/100);
}
function worksheetSources(records,on,scope=undefined){
 const snapshots=[];
 for(const row of records.filter(r=>r.snapshot_type==='worksheet'&&r.as_of<=on&&r.worksheet_meta?.input)){
  const meta=row.worksheet_meta;if(scope!==undefined&&String(meta.planning?.reference_scope||'')!==String(scope||''))continue;
  for(const [key,kind] of [['updated','forecast'],['initial','pm_initial'],['offer','offer']]){
   const total=meta.totals?.[key],input=meta.input.rows;
   const complete=total!==null&&total!==undefined&&Number(total)>0&&Array.isArray(input)&&matchesTotal(input.map(r=>r[key]),total)&&!input.some(r=>r.activity_id===null&&Number(r[key])>0);
   snapshots.push({...row,snapshot_type:kind,total_cost:total,activity_costs:complete?input.filter(r=>r.activity_id!==null).map(r=>({activity_id:r.activity_id,amount:Number(r[key])})):[],_worksheet:true});
  }
 }
 return snapshots;
}
function sourceLabel(snapshot){
 const labels={forecast:'Plan actualizado',approved:'Planificado',budget:'Oferta',worksheet_forecast:'Plan actualizado',worksheet_planned:'Planificado',worksheet_offer:'Oferta',duration:'Duración laboral',manual:'Ajuste manual'};
 const label=labels[snapshot.source];
 if(!label)return 'Sin ponderación automática';
 const date=snapshot.sourceDate?.split('-').reverse().join('/');
 return [label,date,snapshot.pending?'Último desglose completo':''].filter(Boolean).join(' · ');
}
function derive(plan,entries=[],snapshots=[],date='9999-12-31',respectManual=true){
 const rows=leaves(plan?.phases);if(!rows.length)return {rows:[],weights:[],source:'none',reason:'No hay partidas ejecutables en el Gantt.',costs:[]};
 const stored=rows.map(r=>Number(r.weight));
 const validStored=stored.every(n=>validAmount(n)&&n<=100)&&Math.abs(stored.reduce((a,b)=>a+b,0)-100)<.005;
 const manualSaved=respectManual&&rows.every(r=>r.weight_source==='manual')&&validStored;
 const unavailable=(reason,costs=[])=>manualSaved?{rows,weights:stored,source:'manual',reason:'Ponderación manual guardada. '+reason,costs}:{rows,weights:validStored?stored:null,source:'unavailable',reason,costs};
 if(snapshots.some(r=>r.snapshot_type==='worksheet')){
  const versions=typeof window!=='undefined'?window.TCGanttVersions:require('./gantt-version-model.js');
  const source=versions?.weightSource(plan.phases,snapshots,entries,date,versions.activePlan(plan,date).reference_scope??null);
  if(source){
   const costs=source.amounts,weights=allocate(costs),label={forecast:'Plan actualizado',planned:'Plan inicial',offer:'Oferta'}[source.kind];
   if(manualSaved)return {rows,weights:stored,source:'manual',costs,reason:'Ponderación manual guardada. '+label+' disponible para recalcular.'};
   return {rows,weights,source:'worksheet_'+source.kind,sourceDate:source.date,pending:source.pending,costs,reason:label+' · '+source.date+(source.pending?' · Se conserva la fuente completa anterior.':'')};
  }
 }
 const baselines=(snapshots||[]).filter(s=>s.snapshot_type==='baseline'&&s.as_of<=date).sort((a,b)=>a.as_of.localeCompare(b.as_of)||String(a.created_at||'').localeCompare(String(b.created_at||'')));
 const forecast=(snapshots||[]).filter(s=>s.snapshot_type==='forecast'&&s.as_of<=date).sort((a,b)=>a.as_of.localeCompare(b.as_of)||String(a.created_at||'').localeCompare(String(b.created_at||''))).at(-1);
 const lines=forecast?.activity_costs;
 const completeForecast=Number(forecast?.total_cost)>0&&Array.isArray(lines)&&lines.length===rows.length&&new Set(lines.map(l=>l.activity_id)).size===rows.length&&rows.every(r=>lines.some(l=>l.activity_id===r.id&&confirmedAmount(l.amount)))&&matchesTotal(lines.map(l=>l.amount),forecast.total_cost);
 const approved=completeForecast?forecast:baselines.at(-1),byId=new Map(),costs=[];
 if(approved){
  const approvedLines=approved.activity_costs||[];
  if(!Array.isArray(approvedLines)||approvedLines.length!==rows.length)return unavailable('El coste planificado de referencia no coincide con las partidas del Gantt. Revisar antes de calcular.');
  for(const l of approvedLines)if(!l||!l.activity_id||byId.has(l.activity_id)||!confirmedAmount(l.amount))return unavailable('Costes planificados de referencia incompletos o duplicados.');else byId.set(l.activity_id,Number(l.amount));
  for(const p of rows)costs.push(byId.get(p.id));
  if(Object.hasOwn(approved,'total_cost')&&!matchesTotal(costs,approved.total_cost))return unavailable('El desglose no coincide con el coste de referencia.');
  if(costs.some(n=>n===undefined))return unavailable('Falta una partida en los costes planificados de referencia.');
 }else{
  const budget=(entries||[]).filter(e=>e.kind==='budget'&&e.entry_date<=date&&rows.some(row=>row.id===e.activity_id));
  if(budget.some(e=>!confirmedAmount(e.amount)))return unavailable('Revisa los importes de oferta.');
  for(const entry of budget)byId.set(entry.activity_id,(byId.get(entry.activity_id)||0)+Number(entry.amount));
  for(const p of rows)costs.push(byId.get(p.id));
  if(costs.some(n=>n===undefined))return unavailable('Completa el coste previsto de todas las partidas para calcular la ponderación automática.');
 }
 try {
  const weights=allocate(costs);
  if(manualSaved)return {rows,weights:stored,source:'manual',reason:'Ponderación manual de Gantt.',costs};
  return {rows,weights,sourceDate:approved?.as_of,source:completeForecast?'forecast':approved?'approved':'budget',reason:completeForecast?'Ponderación calculada sobre la previsión completa al cierre por actividad.':approved?'Ponderación calculada sobre los costes planificados de referencia.':'Ponderación provisional calculada sobre costes de oferta por partida, hasta registrar los costes planificados de referencia.',costs};
 }catch(e){return unavailable(e.message,costs);}
}
function apply(plan,rows,weights,mode){
 if(!['manual','cost','duration'].includes(mode))throw Error('Método de ponderación no válido.');
 if(rows.length!==weights.length)throw Error('Las partidas no coinciden.');
 const cents=weights.map(w=>Math.round(Number(w)*100));
 if(cents.some(n=>!Number.isFinite(n)||n<0||n>10000)||cents.reduce((a,b)=>a+b,0)!==10000)throw Error('La ponderación total debe sumar exactamente 100,00 %.');
 const copy=structuredClone(plan?.phases||[]),map=new Map(rows.map((p,i)=>[p.id,weights[i]]));
 if(map.size!==rows.length||leaves(copy).length!==rows.length||leaves(copy).some(p=>!map.has(p.id)))throw Error('Las partidas cambiaron durante la edición.');
 for(const p of copy)if(map.has(p.id)){p.weight=map.get(p.id);p.weight_source=mode;if(mode!=='cost')p.weight_reference=null;}
 return copy;
}
return {validAmount,confirmedAmount,matchesTotal,leaves,allocate,equalAdjust,proportionalAdjust,worksheetSources,sourceLabel,derive,apply};
});
