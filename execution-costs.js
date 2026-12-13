/* Immutable report valuations. Existing manual expenses stay separate. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCExecutionCosts=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const root=typeof window==='undefined'?globalThis:window;
const key=a=>[a.activity_id?'g':'m',a.activity_id||a.activity_name,a.contractor_id?.toLowerCase()||null,a.concept_id?.toLowerCase()||null],same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function latest(rows){const replaced=new Set(rows.filter(r=>r.kind==='accrual').map(r=>r.valuation?.input?.previous_id).filter(Boolean));return rows.filter(r=>r.kind==='accrual'&&!replaced.has(r.id))}
function active(rows){const covered=new Set(latest(rows).filter(r=>r.valuation?.input?.covered&&!r.valuation?.input?.void).map(r=>r.valuation.input.covered_by));return [...rows.filter(r=>r.kind!=='accrual').map(r=>covered.has(r.id)?{...r,_covered:true}:r),...latest(rows).filter(r=>r.valuation?.input?.covered===false&&r.valuation?.input?.void===false).map(r=>({...r,kind:'actual',_derived:true}))]}
// The operational ledger still shows the latest revisions. A financial cut
// needs both the revision chain at that date and the full linked-invoice index.
function validPostingDay(day){
 if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return false;
 const utc=new Date(day+'T00:00Z');return Number.isFinite(utc.getTime())&&utc.toISOString().slice(0,10)===day;
}
const sameScope=(left,right)=>left.user_id===right.user_id&&left.work_id===right.work_id;
function scheduledAccruals(rows,cut){
 const exact=new Map(rows.filter(r=>r.id).map(r=>[r.id,r]));
 const superseded=new Map();
 for(const child of rows){
  if(child.kind!=='accrual'||!validPostingDay(child.entry_date)||child.entry_date>cut)continue;
  const prior=exact.get(child.valuation?.input?.previous_id);
  if(!prior||prior.kind!=='accrual'||!sameScope(prior,child))continue;
  const priorEnd=superseded.get(prior.id);
  if(!priorEnd||child.entry_date<priorEnd)superseded.set(prior.id,child.entry_date);
 }
 const schedule=[];
 for(const row of rows){
  if(row.kind!=='accrual'||!validPostingDay(row.entry_date)||row.entry_date>cut)continue;
  const input=row.valuation?.input;
  if(input?.void!==false)continue;
  const replaced=superseded.get(row.id);
  let stop=replaced??null,invoice=null;
  if(input.covered===true){
   const linked=exact.get(input.covered_by);
   // Match the database guard: a work-level accrual can use an invoice
   // assigned to an activity, but an activity-specific accrual cannot.
   if(!linked||linked.kind!=='actual'||linked.valuation||!row.work_id||!row.user_id||!sameScope(row,linked)||
    (row.activity_id!=null&&linked.activity_id!==row.activity_id)||!validPostingDay(linked.entry_date))continue;
   invoice=linked;
   if(!stop||invoice.entry_date<stop)stop=invoice.entry_date;
  }else if(input.covered!==false)continue;
  schedule.push({row,stop,replaced,invoice});
 }
 return schedule;
}
function activeAt(rows,cut){
 if(!validPostingDay(cut))return [];
 const schedule=scheduledAccruals(rows,cut),covered=new Set(schedule.filter(({invoice,replaced})=>invoice&&invoice.entry_date<=cut&&(!replaced||replaced>cut)).map(({invoice})=>invoice.id));
 // Valuations from daily reports remain estimates. Only posted expense rows
 // participate in the work's actual cost and PMI calculations.
 return rows.filter(r=>r.kind!=='accrual'&&validPostingDay(r.entry_date)&&r.entry_date<=cut)
  .map(r=>covered.has(r.id)?{...r,_covered:true}:r);
}
function actualTimeline(rows,cut){
 const cents=new Map();
 if(!validPostingDay(cut))return cents;
 const add=(date,delta)=>cents.set(date,(cents.get(date)??0)+delta);
 const amount=row=>row.amount!==null&&row.amount!==undefined&&String(row.amount).trim()!==''&&Number.isFinite(Number(row.amount))&&Number(row.amount)>=0?Math.round(Number(row.amount)*100):null;
 for(const row of rows){
  if(row.kind!=='actual'||!validPostingDay(row.entry_date)||row.entry_date>cut)continue;
  const n=amount(row);if(n!==null)add(row.entry_date,n);
 }
 return new Map([...cents].sort(([a],[b])=>a.localeCompare(b)).map(([date,n])=>[date,n/100]));
}
function estimatedPartsTimeline(rows,cut,reports=[]){
 const centsByCompany=new Map();
 if(!validPostingDay(cut))return centsByCompany;
 const add=(company,date,delta,contractor,nameDate=date)=>{
  if(typeof company!=='string'||!company.trim()||!validPostingDay(date))return;
  // Historical names may change. Never join separate contractors by their display name.
  const name=company.trim(),id=typeof contractor==='string'&&contractor.trim()?'id:'+contractor.trim().toLowerCase():'legacy:'+name;
  if(!centsByCompany.has(id))centsByCompany.set(id,{id,name,latest:date,series:new Map()});
  const group=centsByCompany.get(id);
  if(nameDate>group.latest){group.name=name;group.latest=nameDate;}
  group.series.set(date,(group.series.get(date)??0)+delta);
 };
 // A confirmed valuation takes precedence over the suggestion for that report and resource.
 const identity=input=>JSON.stringify([input.report_id,input.activity_key]);
 const valued=new Set(rows.filter(r=>r.kind==='accrual'&&r.entry_date<=cut&&r.valuation?.input).map(r=>identity(r.valuation.input)));
 for(const report of reports){
  if(!validPostingDay(report.report_date)||report.report_date>cut)continue;
  for(const group of groups(report)){
   if(valued.has(identity({report_id:report.id,activity_key:group.key})))continue;
   const estimate=savedJornalEstimate(report,group);
   if(Number.isFinite(estimate?.amount))add(group.company,report.report_date,Math.round(estimate.amount*100),group.key[2]);
  }
 }
 for(const {row,stop} of scheduledAccruals(rows,cut)){
  if(stop&&stop<=row.entry_date)continue;
  const amountCents=row.amount!==null&&row.amount!==undefined&&String(row.amount).trim()!==''&&Number.isFinite(Number(row.amount))&&Number(row.amount)>=0?Math.round(Number(row.amount)*100):null;
  const company=row.valuation?.snapshot?.company;
  if(amountCents===null||typeof company!=='string'||!company.trim())continue;
  const contractor=row.valuation.input.activity_key?.[2];
  add(company,row.entry_date,amountCents,contractor);
  if(stop&&stop<=cut&&stop>row.entry_date)add(company,stop,-amountCents,contractor,row.entry_date);
 }
 const result=new Map(),groupsByName=[...centsByCompany.values()].sort((a,b)=>a.name.localeCompare(b.name,'es')||a.id.localeCompare(b.id));
 const names=new Set(groupsByName.map(group=>group.name));
 for(const {name,series} of groupsByName){
  let label=name,n=1;
  while(result.has(label)||(n>1&&names.has(label)))label=name+' ('+(++n)+')';
  result.set(label,new Map([...series].sort(([a],[b])=>a.localeCompare(b)).map(([date,n])=>[date,n/100])));
 }
 return result;
}
function scaled(value,places){const text=String(value);if(!new RegExp('^\\d+(?:\\.\\d{1,'+places+'})?$').test(text))throw Error('Revisa los decimales de cantidad o tarifa.');const [whole,fraction='']=text.split('.');return BigInt(whole)*10n**BigInt(places)+BigInt(fraction.padEnd(places,'0'))}
function amount(quantity,price){const q=Number(quantity),p=Number(price);if(!Number.isFinite(q)||!Number.isFinite(p)||q<0||p<0||q>1e11||p>1e10)throw Error('Cantidad o tarifa no válida.');const cents=(scaled(q,3)*scaled(p,4)+50000n)/100000n;if(cents>1000000000000n)throw Error('El importe supera el límite permitido.');return Number(cents)/100}
function fixedAmount(percent,price){const value=Number(percent),cost=Number(price);if(percent===null||percent===undefined||String(percent).trim()===''||!Number.isFinite(value)||value<0||value>100||!Number.isFinite(cost)||cost<0||cost>1e10)throw Error('Indica un porcentaje aprobado entre 0 % y 100 %.');const cents=(scaled(value,3)*scaled(cost,4)+5000000n)/10000000n;return Number(cents)/100}
function fixedBalance(assignment,rows,date,exclude=null){const terms=(assignment.economic_terms||[]).filter(t=>t.mode==='fixed'),current=rateFor(terms,date),ceiling=current?fixedAmount(100,current.price):null,spent=latest(rows).filter(r=>r.id!==exclude&&r.valuation?.input?.assignment_id===assignment.id&&r.valuation?.snapshot?.mode==='fixed'&&!r.valuation.input.void).reduce((n,r)=>n+Math.round(Number(r.amount)*100),0)/100;return {ceiling,spent,remaining:ceiling===null?null:Math.round((ceiling-spent)*100)/100}}
function fixedBasis(term,key){
 if(term?.mode!=='fixed')return null;
 if(!Object.hasOwn(term,'activity_allocations'))return Number.isFinite(term.price)?term.price:null;
 return key?.[0]==='g'?term.activity_allocations.find(r=>r.activity_id===key[1])?.amount??null:null;
}
function fixedActivityRemaining(assignment,rows,date,key,originalTerm,exclude=null){
 const current=rateFor((assignment.economic_terms||[]).filter(t=>t.mode==='fixed'),date);
 const room=fixedBalance(assignment,rows,date,exclude).remaining,basis=fixedBasis(originalTerm,key);
 if(room===null||basis===null)return null;
 const split=Object.hasOwn(current||{},'activity_allocations')?current:(Object.hasOwn(originalTerm,'activity_allocations')?originalTerm:null);
 if(!split)return room;
 const activityCeiling=fixedBasis(split,key);if(activityCeiling===null||key?.[0]!=='g')return null;
 const used=latest(rows).filter(r=>r.id!==exclude&&r.valuation?.input?.assignment_id===assignment.id&&r.valuation?.snapshot?.mode==='fixed'&&!r.valuation.input.void&&r.valuation.input.activity_key?.[0]==='g'&&r.valuation.input.activity_key[1]===key[1]).reduce((n,r)=>n+Math.round(Number(r.amount)*100),0);
 return Math.min(room,(Math.round(activityCeiling*100)-used)/100);
}
function groups(report){const map=new Map();for(const a of report.activities||[]){if(!a.contractor_id||!a.concept_id)continue;const k=key(a),id=JSON.stringify(k);if(!map.has(id))map.set(id,{key:k,name:a.activity_name,company:a.contractor_name,concept:a.concept_name,unit:a.concept_unit,milli:0n,valid:true});const g=map.get(id);if(typeof a.actual_quantity!=='number'||!Number.isFinite(a.actual_quantity)||a.actual_quantity<0||a.actual_quantity>999999999.999||g.unit!==a.concept_unit)g.valid=false;else try{g.milli+=scaled(a.actual_quantity,3)}catch{g.valid=false}}return [...map.values()].map(g=>({...g,quantity:g.valid?Number(g.milli)/1000:null}))}
function rateFor(terms,date){return (terms||[]).map((t,i)=>({t,i})).filter(({t})=>t.valid_from<=date).sort((a,b)=>a.t.valid_from.localeCompare(b.t.valid_from)||a.i-b.i).at(-1)?.t||null}
// Match the civil day used by report valuations and worksheet cutoffs, independent of the device zone.
const workDayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
function assignmentActiveOn(assignment,date){
 if(!assignment.unlinked_at)return true;
 const retired=new Date(assignment.unlinked_at);
 return Number.isFinite(retired.getTime())&&date<=workDayFormat.format(retired);
}
function preview(report,group,assignments){return assignments.filter(a=>a.work_id===report.work_id&&a.contractor_id===group.key[2]&&a.concept_id===group.key[3]&&assignmentActiveOn(a,report.report_date)&&(!a.activity_id||a.activity_id===(group.key[0]==='g'?group.key[1]:null))).map(a=>{const term=rateFor(a.economic_terms,report.report_date);let error='',total=null;if(!term)error='Sin tarifa vigente';else if(term.mode==='fixed'){const basis=fixedBasis(term,group.key);return {assignment:a,term,basis,total:null,error:basis===null?'Partida sin importe asignado.':''}}else if(group.quantity===null)error='Falta cantidad real en el parte';else if(term.unit!==group.unit)error='La unidad del parte no coincide con la tarifa';else try{total=amount(group.quantity,term.price)}catch(e){error=e.message}return {assignment:a,term,total,error}})}
// An estimate never becomes a ledger entry; only a human-approved valuation does.
function jornalEstimate(report,group,assignments,valuations,{saved=null,override=null}={}){
 if(!report?.user_id||!report.work_id||!validPostingDay(report.report_date)||group?.unit!=='jornal'||typeof group.quantity!=='number'||group.quantity<0||!group.key?.[2]||!group.key?.[3])return null;
 const matches=(a,b)=>a?.report_id===b.id&&a?.work_id===b.work_id&&a?.user_id===b.user_id&&same(a.activity_key,group.key);
 let rate=null,source=null,sourceId=null;
 if(override!==null){rate=override;source='manual';}
 else if(saved&&matches(saved,report)){rate=saved.price;source=saved.source;sourceId=saved.sourceId;}
 else{
  // Require a genuine earlier valuation of the same company's same resource
  // on this work. Do not copy isolated overrides or estimates to later parts.
  const history=latest(valuations.filter(row=>row.user_id===report.user_id&&row.work_id===report.work_id&&validPostingDay(row.entry_date)&&row.entry_date<report.report_date))
   .filter(row=>{
    const v=row.valuation,identity=v?.input?.activity_key;
    return identity?.[2]===group.key[2]&&identity?.[3]===group.key[3]&&v.input.void===false&&v.snapshot?.unit==='jornal'&&(v.snapshot.mode??'unit')==='unit'
      &&typeof v.snapshot.price==='number'&&v.snapshot.price>=0&&v.snapshot.price<=1e10;
   });
  if(!history.length)return null;
  const eligible=assignments.filter(a=>a.user_id===report.user_id&&a.work_id===report.work_id&&a.contractor_id===group.key[2]&&a.concept_id===group.key[3]
   &&assignmentActiveOn(a,report.report_date)&&(!a.activity_id||group.key[0]==='g'&&a.activity_id===group.key[1]));
  const scoped=eligible.filter(a=>a.activity_id);
  const candidates=(scoped.length?scoped:eligible).map(a=>rateFor(a.economic_terms,report.report_date)).filter(Boolean);
  if(candidates.some(x=>x.mode!=='unit'||x.unit!=='jornal'||typeof x.price!=='number'||!Number.isFinite(x.price)||x.price!==candidates[0].price))return null;
  if(candidates.length){rate=candidates[0].price;source='tarifa vigente';sourceId=candidates[0].id;}
  else{
   const newest=history.reduce((date,row)=>row.entry_date>date?row.entry_date:date,'');
   const recent=history.filter(row=>row.entry_date===newest);
   if(recent.some(row=>row.valuation.snapshot.price!==recent[0].valuation.snapshot.price))return null;
   rate=recent[0].valuation.snapshot.price;source='valoración anterior';sourceId=recent[0].id;
  }
 }
 if(typeof rate!=='number'||!Number.isFinite(rate)||rate<0||rate>1e10||!['manual','tarifa vigente','valoración anterior'].includes(source))return null;
 try{return {user_id:report.user_id,work_id:report.work_id,report_id:report.id,activity_key:[...group.key],quantity:group.quantity,price:rate,amount:amount(group.quantity,rate),source,sourceId};}
 catch{return null;}
}
function historicLink(report,group,prior,assignments){
 const {input,snapshot}=prior?.valuation||{};
 if(group.key[0]!=='m'||!input||input.void||!snapshot)return false;
 const assignment=assignments.find(row=>row.id===input.assignment_id);
 if(!assignment?.activity_id||!assignmentActiveOn(assignment,report.report_date))return false;
 const term=rateFor(assignment.economic_terms,report.report_date);
 // Existing unit valuations omit mode; fixed-price snapshots mark it explicitly.
 if(!term||term.id!==input.terms_id||term.mode!==(snapshot.mode??'unit')||Number(term.price)!==Number(snapshot.price))return false;
 if(term.mode==='unit')return group.quantity===Number(snapshot.quantity)&&group.unit===term.unit&&term.unit===snapshot.unit;
 if(term.mode==='fixed')return !Object.hasOwn(term,'activity_allocations')&&Number.isFinite(Date.parse(input.expected_report))&&Date.parse(report.updated_at)===Date.parse(input.expected_report);
 return false;
}
function savedJornalEstimate(report,group){
 if(!Array.isArray(report.jornal_estimates))return null;
 const matches=report.jornal_estimates.filter(row=>same(row?.activity_key,group.key));
 if(matches.length!==1)return null;
 const item=matches[0];
 if(item.basis==='tarifario de empresa'?item.unit!==group.unit:group.unit!=='jornal')return null;
 if(item.basis==='pendiente'&&item.quantity===group.quantity&&item.price===null&&item.amount===null&&Array.isArray(item.choices)&&item.choices.length&&item.choices.every(c=>Number.isFinite(c?.price)&&c.price>=0&&c.price<=1e10&&typeof c.work_id==='string'&&validPostingDay(c.date)))return item;
 if(item.quantity!==group.quantity||typeof item.amount!=='number'||typeof item.price!=='number'||!['manual','tarifa vigente','valoración anterior','tarifario de empresa'].includes(item.basis))return null;
 try{return amount(item.quantity,item.price)===item.amount?item:null;}catch{return null;}
}
function valuationRows(reports,assignments,raw){
 const byResource=new Map(),byReport=new Map();
 const resourceKey=(work,company,concept)=>JSON.stringify([work,company,concept]);
 for(const assignment of assignments){
  const k=resourceKey(assignment.work_id,assignment.contractor_id,assignment.concept_id);
  if(!byResource.has(k))byResource.set(k,[]);
  byResource.get(k).push(assignment);
 }
 for(const valuation of latest(raw)){
  const input=valuation.valuation.input;
  if(!byReport.has(input.report_id))byReport.set(input.report_id,{first:new Map(),all:[]});
  const group=byReport.get(input.report_id),k=JSON.stringify(input.activity_key);
  if(!group.first.has(k))group.first.set(k,valuation);
  group.all.push({valuation,k});
 }
 const rows=[];
 for(const report of reports){
  const found=byReport.get(report.id),present=new Set();
  for(const group of groups(report)){
   const k=JSON.stringify(group.key),resource=resourceKey(report.work_id,group.key[2],group.key[3]);
   present.add(k);
   const candidates=byResource.get(resource)||[],prior=found?.first.get(k);
   rows.push({report,group,options:preview(report,group,candidates),prior,historicalLink:historicLink(report,group,prior,candidates)});
  }
  for(const {valuation:prior,k} of found?.all||[])if(!prior.valuation.input.void&&!present.has(k)){
   const {input,snapshot}=prior.valuation;
   rows.push({report,group:{key:input.activity_key,name:snapshot.activity,company:snapshot.company,concept:snapshot.resource},options:[],prior,orphan:true});
  }
 }
 return rows;
}
async function valuationSources(work,owner,read,current,{estimates=false}={}){
 const scope='work_id=eq.'+encodeURIComponent(work), columns='id,user_id,work_id,report_date,updated_at,activities';
 const reportRead=async filter=>{
  if(estimates)try{return await read('elite_daily_reports',scope+filter,columns+',jornal_estimates');}
  catch(error){if(!['42703','PGRST204'].includes(error?.code)||!current())throw error;estimates=false;}
  return read('elite_daily_reports',scope+filter,columns);
 };
 const [reports,assignments,raw]=await Promise.all([
  reportRead('&activities=neq.[]&order=report_date.desc,id.asc'),
  read('elite_work_contractors',scope),read('elite_work_economic_entries',scope)
 ]);
 if(!current())return null;
 const candidates=new Map();
 function add(rows){
  for(const row of rows){
   if(row.work_id!==work||row.user_id!==owner)throw Error('No se pudieron comprobar los partes de la obra.');
   candidates.set(row.id,row);
  }
 }
 add(reports);
 // A report may no longer list any activities but still have a valuation that needs to be cancelled.
 const missing=[...new Set(latest(raw).filter(row=>!row.valuation?.input?.void)
  .map(row=>row.valuation?.input?.report_id).filter(id=>id&&!candidates.has(id)))];
 for(let offset=0;offset<missing.length;offset+=40){
  const ids=missing.slice(offset,offset+40);
  const related=await reportRead('&id=in.('+ids.map(encodeURIComponent).join(',')+')&order=report_date.desc,id.asc');
  if(!current())return null;
  add(related);
 }
 return {reports:[...candidates.values()].sort((a,b)=>b.report_date.localeCompare(a.report_date)||a.id.localeCompare(b.id)),assignments,raw};
}
async function open(workId,{guard=()=>true,onSaved=()=>{},reportId=null}={}){
 const owner=session?.user?.id,epoch=sessionEpoch,work=NATIVE_WORKS.find(w=>w.id===workId&&w.user_id===owner);if(!owner||!session?.access_token||!work||!guard())return;
 const dialog=dialogForm('<div class="tc-catalog"><div class="top"><h2>Costes de partes</h2><button id="closeTask" type="button" class="light">Volver</button></div><div id="costReportBody" role="status">Cargando partes y tarifas…</div></div>');
 const live=()=>dialog.isConnected&&dialog===document.getElementById('taskDialog')&&owner===session?.user?.id&&epoch===sessionEpoch&&guard(),host=dialog.querySelector('#costReportBody');
 const back=()=>{if(live())onSaved();dialog.remove()};dialog.querySelector('#closeTask').onclick=back;dialog.addEventListener('cancel',e=>{e.preventDefault();back()});
 try{
 const sources=await valuationSources(workId,owner,readAll,live,{estimates:true});if(!sources||!live())return;
 const {reports,assignments,raw}=sources,rows=valuationRows(reports,assignments,raw).filter(row=>!reportId||row.report.id===reportId);
 const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 const eur=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format;
 const rateEuro=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4}).format;
 const num=new Intl.NumberFormat('es-ES',{maximumFractionDigits:3}).format;
 const estimateFor=r=>!r.prior||r.prior.valuation.input.void?savedJornalEstimate(r.report,r.group):null;
 const estimateView=(r,i)=>{
  const item=estimateFor(r);if(!item)return '';
  const pending=item.basis==='pendiente';
  return (pending?`<p class="small" data-jornal-choose>Precio por elegir</p>`:`<p class="small" data-jornal-total>Coste estimado: <strong>${eur(item.amount)}</strong> · ${rateEuro(item.price)} / ${esc(r.group.unit)}</p>`)
   +(work.archived_at||item.basis==='tarifario de empresa'?'':`<button class="light" type="button" data-jornal-edit="${i}">${pending?'Elegir precio':'Editar precio estimado'}</button>`);
 };
 host.innerHTML=''+rows.map((r,i)=>`<section class="tc-report-cost-row"><h3>${esc(workDateLabel(r.report.report_date))} · ${esc(r.group.name)}</h3><p>${esc(r.group.company)} · ${esc(r.group.concept)}</p>${r.group.quantity!=null?`<p class="small">${num(r.group.quantity)} ${esc(r.group.unit)} reales</p>`:''}${estimateView(r,i)}${r.prior&&!r.prior.valuation.input.void&&!r.orphan&&!r.historicalLink&&((r.prior.valuation.snapshot.mode==='fixed'?Date.parse(r.report.updated_at)!==Date.parse(r.prior.valuation.input.expected_report):r.group.quantity!==Number(r.prior.valuation.snapshot.quantity))||!r.options.some(o=>!o.error&&o.assignment.id===r.prior.valuation.input.assignment_id&&o.term?.id===r.prior.valuation.input.terms_id))?'<p class="status err">El parte o la tarifa cambió. Revisa su valoración.</p>':''}${r.prior?`<p class="small">Última valoración: ${eur(Number(r.prior.amount))}${r.prior.valuation.input.void?' · Anulada':r.prior.valuation.input.covered?' · Ya incluida en costes registrados':' · Coste incurrido estimado'}</p>`:''}${work.archived_at?'':`<button class="light" type="button" data-cost-value="${i}" ${r.options.some(o=>!o.error)?'':'disabled'}>${r.prior?'Revisar valoración':'Valorar'}</button>${r.prior&&!r.prior.valuation.input.void?`<button class="light" type="button" data-cost-void="${i}">Anular valoración</button>`:''}`}<p class="small">${esc(r.orphan?'El recurso cambió en el parte. Anula su valoración anterior antes de añadir el nuevo.':r.options.length?r.options.filter(o=>o.error).map(o=>o.error).join(' · '):r.historicalLink?'Asignación vinculada al Gantt · Valoración histórica conservada.':'Asigna este recurso a la obra y registra su tarifa para valorarlo.')}</p></section>`).join('');if(!rows.length)host.innerHTML+='<p>No hay recursos con cantidades para valorar.</p>';
 host.querySelectorAll('[data-cost-value]').forEach(b=>b.onclick=()=>edit(rows[+b.dataset.costValue],false));host.querySelectorAll('[data-cost-void]').forEach(b=>b.onclick=()=>edit(rows[+b.dataset.costVoid],true));
 host.querySelectorAll('[data-jornal-edit]').forEach(b=>b.onclick=()=>editEstimate(rows[+b.dataset.jornalEdit]));
 function editEstimate(row){
  const item=estimateFor(row);if(!item||!live()||work.archived_at)return;
  const waiting=item.basis==='pendiente';
  const options=Array.isArray(item.choices)?item.choices:[];
  const selection=options.length?`<label>Precios registrados<select id="jornalKnownPrice"><option value="">Elige un precio</option>${options.map((entry,i)=>{
   const origin=NATIVE_WORKS.find(w=>w.user_id===owner&&w.id===entry.work_id);
   return `<option value="${i}">${esc(rateEuro(entry.price))} / jornal · ${esc(origin?.name||'Otra obra')} · ${esc(workDateLabel(entry.date))} · ${esc(entry.source)}</option>`;
  }).join('')}</select></label>`:'';
  const form=dialogForm(`<form id="jornalPriceForm"><div class="top"><h2>${waiting?'Elegir precio estimado':'Editar precio estimado'}</h2><button id="closeTask" type="button" class="light">Volver</button></div><p>${esc(row.group.company)} · ${esc(row.group.concept)} · ${esc(workDateLabel(row.report.report_date))}</p>${selection}<label>Precio por jornal (€)<input id="jornalUnitPrice" readonly inputmode="decimal" type="number" min="0" max="10000000000" step="0.0001" required value="${item.price??''}"></label><p id="jornalPreview" role="status"></p><button id="jornalPriceSave" class="dark" type="submit">Guardar precio de este parte</button><p id="jornalPriceError" class="status err" role="status"></p></form>`);
  const field=id=>form.querySelector('#'+id),input=field('jornalUnitPrice'),save=field('jornalPriceSave'),err=field('jornalPriceError');
  const current=()=>form.isConnected&&form===document.getElementById('taskDialog')&&owner===session?.user?.id&&epoch===sessionEpoch&&guard();
  let busy=false,pending=null;
  const back=()=>{if(current()&&!busy)open(workId,{guard,onSaved,reportId});};field('closeTask').onclick=back;
  form.addEventListener('cancel',e=>{e.preventDefault();back()});
  const price=()=>{
   const value=input.value===''?NaN:Number(input.value);
   if(!Number.isFinite(value)||value<0||value>1e10||Math.abs(value*1e4-Math.round(value*1e4))>.001)throw Error('Indica un precio válido de hasta cuatro decimales.');
   return value;
  };
  const display=()=>{try{field('jornalPreview').textContent='Coste estimado: '+eur(amount(item.quantity,price()));}catch{field('jornalPreview').textContent='';}};
  const optionsInput=field('jornalKnownPrice');
  if(optionsInput)optionsInput.onchange=()=>{
   const value=optionsInput.value;
   if(value==='manual')input.focus();
   else if(value!=='')input.value=String(options[+value].price);
   else if(waiting)input.value='';
   display();
  };
  input.oninput=display;display();
  field('jornalPriceForm').onsubmit=async e=>{
   e.preventDefault();if(!current()||busy)return;
   let rate;try{rate=price();amount(item.quantity,rate);}catch(error){err.textContent=error.message;return;}
   if(pending!==null&&rate!==pending){err.textContent='Vuelve a usar el precio pendiente para comprobar el guardado anterior.';return;}
   busy=true;pending=rate;save.disabled=true;input.disabled=true;err.textContent='';
   try{
    const reply=await eliteRequest('/rest/v1/rpc/tc_set_jornal_estimate',{method:'POST',body:JSON.stringify({p_report:row.report.id,p_work:workId,p_expected:row.report.updated_at,p_activity_key:row.group.key,p_price:rate,p_previous_price:item.price,p_previous_basis:item.basis})});
    if(!current())return;
    const updated=reply?.id===row.report.id&&reply.user_id===owner&&reply.work_id===workId?savedJornalEstimate(reply,row.group):null;
    if(updated?.basis!=='manual'||updated.price!==rate)throw Error('No se pudo confirmar el precio. Vuelve a guardar para comprobarlo.');
    open(workId,{guard,onSaved,reportId});
   }catch(error){if(current()){if(error?.status>=400&&error.status<500)pending=null;err.textContent=error instanceof TypeError?'Guardado sin confirmar. Vuelve a pulsar Guardar.':error.message;}}
   finally{busy=false;if(current()){save.disabled=false;input.disabled=false;}}
  };
 }
 function edit(row,cancel){if(!live())return;const options=row.options.filter(o=>!o.error),prior=row.prior,manualSources=raw.filter(r=>r.kind==='actual'&&!r.valuation&&(row.group.key[0]!=='g'||r.activity_id===row.group.key[1]));let operation=crypto.randomUUID(),busy=false;const payloadBase={operation_id:operation,target_report:row.report.id,activity_key:row.group.key,expected_report:row.report.updated_at,previous_id:prior?.id||null,cancel_valuation:cancel};
 const formDialog=dialogForm(`<form id="costValueForm"><div class="top"><h2>${cancel?'Anular valoración':'Valorar recurso'}</h2><button id="closeTask" type="button" class="light">Volver</button></div><p>${esc(row.group.company)} · ${esc(row.group.concept)}</p>${cancel?'':`<label>Asignación y tarifa<select id="costValueAssignment">${options.length>1?'<option value="">Elige asignación</option>':''}${options.map((o,i)=>`<option value="${i}">${esc(o.assignment.concept_name)} · ${rateEuro(o.term.mode==='fixed'?o.basis:o.term.price)}${o.term.mode==='fixed'?' · Precio cerrado':' / '+esc(o.term.unit)} · ${esc(o.term.valid_from)}</option>`).join('')}</select></label><label id="costFixedPercentLabel" hidden>Porcentaje aprobado para este parte (%)<input id="costFixedPercent" type="number" min="0" max="100" step=".001" value="${prior?.valuation.snapshot.mode==='fixed'?esc(prior.valuation.snapshot.quantity):''}" disabled></label><p id="costFixedInfo" class="small" hidden></p><p id="costValueTotal"></p><label>Tratamiento del importe<select id="costValueCovered" required><option value="">Elige una opción</option><option value="false">Añadir como coste incurrido estimado</option><option value="true" ${manualSources.length?'':'disabled'}>Ya incluido en costes registrados: no sumar de nuevo</option></select></label><label id="costValueExistingLabel" hidden>Coste registrado que incluye este importe<select id="costValueExisting"><option value="">Selecciona un coste</option>${manualSources.map(r=>`<option value="${esc(r.id)}">${esc(r.source_name)} · ${eur(Number(r.amount))} · ${esc(r.entry_date)}</option>`).join('')}</select></label>`}<label>${cancel?'Motivo de anulación':'Nota / aprobación (obligatoria en precio cerrado)'}<textarea id="costValueNote" maxlength="300" ${cancel?'required':''}></textarea></label><button class="dark" id="costValueSave">${cancel?'Confirmar anulación':'Confirmar valoración'}</button><p id="costValueError" class="status err" role="status"></p></form>`),field=id=>formDialog.querySelector('#'+id);
 const current=()=>formDialog.isConnected&&formDialog===document.getElementById('taskDialog')&&owner===session?.user?.id&&epoch===sessionEpoch&&guard();
 const goBack=()=>{if(current()&&!busy)open(workId,{guard,onSaved,reportId});else if(!current())formDialog.remove()};field('closeTask').onclick=goBack;formDialog.addEventListener('cancel',e=>{e.preventDefault();goBack()});
 if(!cancel){const render=()=>{const chosen=field('costValueAssignment').value===''?null:options[+field('costValueAssignment').value],fixed=chosen?.term.mode==='fixed';field('costFixedPercentLabel').hidden=!fixed;field('costFixedInfo').hidden=!fixed;field('costFixedPercent').disabled=!fixed;field('costFixedPercent').required=!!fixed;field('costValueNote').required=!!fixed;if(!chosen){field('costValueTotal').textContent='Elige la asignación y su tarifa.';return}if(fixed){const remaining=fixedActivityRemaining(chosen.assignment,raw,planningToday(),row.group.key,chosen.term,prior?.id);field('costFixedInfo').textContent=remaining===null?'Sin importe disponible para esta partida.':'Disponible: '+eur(remaining);try{const total=fixedAmount(field('costFixedPercent').value,chosen.basis);field('costValueTotal').textContent=remaining===null||total>remaining?'Supera el importe disponible.':num(Number(field('costFixedPercent').value))+' % de '+rateEuro(chosen.basis)+' = '+eur(total)}catch(e){field('costValueTotal').textContent=e.message}}else field('costValueTotal').textContent=num(row.group.quantity)+' '+row.group.unit+' × '+rateEuro(chosen.term.price)+' = '+eur(chosen.total)};field('costValueAssignment').onchange=render;field('costFixedPercent').oninput=render;field('costValueCovered').onchange=()=>field('costValueExistingLabel').hidden=field('costValueCovered').value!=='true';render()}
 field('costValueForm').onsubmit=async e=>{e.preventDefault();if(!current()||busy)return;const chosen=cancel?{assignment:assignments.find(a=>a.id===prior.valuation.input.assignment_id),term:{id:prior.valuation.input.terms_id}}:(field('costValueAssignment').value===''?null:options[+field('costValueAssignment').value]);if(!chosen?.assignment||!cancel&&!['true','false'].includes(field('costValueCovered').value)){field('costValueError').textContent='Indica si el coste ya está registrado.';return}const payload={...payloadBase,target_assignment:chosen.assignment.id,expected_assignment:chosen.assignment.updated_at,terms_id:chosen.term.id,covered:cancel?prior.valuation.input.covered:field('costValueCovered').value==='true',covered_by:cancel?(prior.valuation.input.covered_by||null):(field('costValueCovered').value==='true'?field('costValueExisting').value||null:null),reason:field('costValueNote').value.trim()};if(!cancel&&chosen.term.mode==='fixed'){try{const total=fixedAmount(field('costFixedPercent').value,chosen.basis),remaining=fixedActivityRemaining(chosen.assignment,raw,planningToday(),row.group.key,chosen.term,prior?.id);if(!payload.reason)throw Error('Indica la referencia o justificación del porcentaje aprobado.');if(remaining===null||total>remaining)throw Error('Supera el importe disponible.');payload.fixed_percent=Number(field('costFixedPercent').value);if(Object.hasOwn(chosen.term,'activity_allocations'))payload.activity_cost_basis=chosen.basis}catch(error){field('costValueError').textContent=error.message;return}}else if(cancel&&prior?.valuation.snapshot.mode==='fixed')payload.fixed_percent=Number(prior.valuation.snapshot.quantity);if(payload.covered&&!cancel&&!payload.covered_by){field('costValueError').textContent='Selecciona el coste registrado que incluye este importe.';return}if(cancel&&!payload.reason){field('costValueError').textContent='Indica el motivo de anulación.';return}busy=true;const controls=[...field('costValueForm').querySelectorAll('input,select,textarea,button')];controls.forEach(c=>c.disabled=true);try{const saved=await eliteRequest('/rest/v1/rpc/'+(Object.hasOwn(payload,'activity_cost_basis')?'tc_value_split_report_resource':'tc_value_report_resource'),{method:'POST',body:JSON.stringify(payload)});if(!current())return;if(saved?.id!==operation||saved.user_id!==owner)throw Error('No se pudo verificar la valoración. Reintenta sin cambiar los datos.');onSaved();open(workId,{guard,onSaved,reportId})}catch(error){if(current())field('costValueError').textContent=error.message}finally{busy=false;if(current()){controls.forEach(c=>c.disabled=false);if(!cancel)field('costValueAssignment').onchange()}}};
 }
 }catch(e){if(live()){host.textContent='No se pudieron cargar los costes. '+e.message;const retry=document.createElement('button');retry.type='button';retry.className='light';retry.textContent='Reintentar';retry.onclick=()=>{if(live())open(workId,{guard,onSaved,reportId})};host.append(retry)}}
}
return {key,latest,active,activeAt,actualTimeline,estimatedPartsTimeline,amount,fixedAmount,fixedBalance,fixedBasis,fixedActivityRemaining,groups,preview,jornalEstimate,savedJornalEstimate,rateFor,assignmentActiveOn,valuationRows,valuationSources,open};
});
