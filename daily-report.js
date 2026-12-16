/* Compact physical daily report. One server transaction saves report and Gantt. */
(function(root){
'use strict';
const $=id=>document.getElementById(id),suggestedCompany=Symbol('suggestedCompany');
let plan=null,draft=null,original=null,priorReport=null,priorUnavailable=false,busy=false,request=0,navigation=0,initialActivities='[]',copyNotice='',pendingSave=null;
let partBookings,batchUnavailable=false;
async function readReportBatch(saved,owner){
 const work=saved.work_id,batch=saved.batch_id;
 let timeout;
 try{
  const rows=await Promise.race([
   readAll('elite_daily_reports','work_id=eq.'+encodeURIComponent(work)+'&batch_id=eq.'+encodeURIComponent(batch)+'&order=report_date.desc,id.asc'),
   new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),2500)})
  ]);
  if(!Array.isArray(rows)||rows.some(row=>row.work_id!==work||row.batch_id!==batch||row.user_id!==owner)||
    new Set(rows.map(row=>row.report_date)).size!==rows.length||
    !rows.some(row=>row.id===saved.id&&row.report_date===saved.report_date))return null;
  return rows;
 }catch{return null;}finally{clearTimeout(timeout);}
}
function cacheReportBatch(saved,rows){
 DAILY_REPORTS=DAILY_REPORTS.filter(row=>row.id!==saved.id&&(row.work_id!==saved.work_id||row.batch_id!==saved.batch_id)).concat(rows);
}
const reportBookings=()=>partBookings===undefined?(typeof WORK_CONTRACTORS==='undefined'?[]:WORK_CONTRACTORS):(partBookings??[]);
function rememberReportLink(work,company){
 if(!Array.isArray(partBookings)||typeof WORK_CONTRACTORS==='undefined')return;
 const link=WORK_CONTRACTORS.find(row=>row.work_id===work&&row.contractor_id===company&&!row.unlinked_at&&!row.activity_id);
 if(link&&!partBookings.some(row=>row.id===link.id))partBookings=partBookings.concat(link);
}
const leaves=p=>(p?.phases||[]).filter(a=>!a.is_group&&!(p.phases||[]).some(child=>child.parent_id===a.id));
// Hitos señalan una fecha; no son trabajos que ejecutar en un nuevo parte.
const reportable=p=>leaves(p).filter(a=>!a.milestone);
function scheduled(p,day,shared=null){
 const calendar=p?.working_calendar,C=root.TCWorkCalendar;
 if(calendar&&C){
  try{
   const effective=root.TCHolidays?.compose(calendar,shared)??calendar;
   if(!C.working(day,effective))return [];
  }catch{/* Old or incomplete calendars keep the previous date-based suggestions. */}
 }
 return reportable(p).filter(a=>a.start<=day&&a.end>=day);
}
const scheduledInWork=(p,day)=>scheduled(p,day,typeof SHARED_HOLIDAYS==='undefined'?null:SHARED_HOLIDAYS);
const progress=(a,day)=>(a.observations||[]).filter(o=>o.date<=day).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)?.percent??null;
function reusable(report,currentPlan,companies){
 const historic=leaves(currentPlan),milestones=new Set(historic.filter(a=>a.milestone).map(a=>a.id));
 return (report.activities||[]).filter(row=>!milestones.has(row.activity_id)).map(row=>{
  const activity=historic.find(a=>a.id===row.activity_id);
  const company=companies.find(c=>c.id===row.contractor_id&&!c.archived_at);
  const resource=company?.catalog?.find(c=>c.id===row.concept_id&&c.active&&c.unit===row.concept_unit);
  return {activity_id:activity?.id||null,activity_name:activity?.name||row.activity_name||'',progress_pct:'',observations:'',workers:0,machines:0,
   ...(company?{contractor_id:company.id}:{}),...(resource?{concept_id:resource.id,concept_name:resource.name,concept_unit:resource.unit,actual_quantity:null}:{})};
 }).filter(row=>row.activity_name.trim());
}
root.TCDailyActivities={leaves,scheduled,progress,reusable};
function draftSignature(rows){
 const number=value=>value==null||value===''?'':Number(value);
 return JSON.stringify(rows.map(row=>[row.activity_id||null,String(row.activity_name||'').trim(),number(row.progress_pct),row.observations||'',
  number(row.workers??0),number(row.machines??0),row.contractor_id||null,row.concept_id||null,number(row.actual_quantity)]));
}
function confirmDraftExit(dialog,leave){
 // Intercept the native cancel event before the default dialog handler removes it.
 dialog.addEventListener('cancel',event=>{
  event.preventDefault();event.stopImmediatePropagation();leave();
 },true);
 // A backdrop tap must start and end outside the dialog; dragging from a
 // form control or selecting text must not trigger the discard prompt.
 const isOutside=event=>{
  if(event.target!==dialog)return false;
  const r=dialog.getBoundingClientRect();
  return event.clientX<r.left||event.clientX>r.right||event.clientY<r.top||event.clientY>r.bottom;
 };
 let outsideStart=false;
 dialog.addEventListener('pointerdown',event=>{outsideStart=event.isPrimary&&event.button===0&&isOutside(event)});
 dialog.addEventListener('pointercancel',()=>{outsideStart=false});
 dialog.addEventListener('click',event=>{
  const dismiss=outsideStart&&isOutside(event);outsideStart=false;
  if(dismiss)leave();
 });
}
const oldSection=selectSection;selectSection=function(...args){navigation++;return oldSection(...args)};
const oldEnd=sessionViewEnded;sessionViewEnded=function(...args){request++;draft=plan=original=followDraft=pendingSave=priorReport=null;partBookings=undefined;batchUnavailable=priorUnavailable=false;busy=followBusy=false;return oldEnd(...args)};
editDailyReport=async function(id=null,workId=null,day=planningToday()){
 if(!session?.access_token||!nativeReady||busy)return;
 const epoch=sessionEpoch,owner=session?.user?.id||null,nav=navigation,token=++request;
 dialogForm('<div id="dailyLoading"><p role="status">Cargando parte y actividades…</p><button id="closeTask" type="button" class="light">Cerrar</button></div>');
 const loading=$('dailyLoading'),current=()=>!!owner&&!!session?.access_token&&owner===session?.user?.id&&epoch===sessionEpoch&&nav===navigation&&token===request&&$('dailyLoading')===loading;
 try{
  const chosen=workId??followWork??'';
  const baseOrder='order=report_date.desc,id.asc',reportsTable='elite_daily_reports';
  const byWork=work=>'work_id=eq.'+encodeURIComponent(work);
  const readPlan=work=>work?readAll('elite_work_plans',byWork(work)):Promise.resolve([]);
  // When entering by work/date, a saved part needs no download of the work history.
  // Read its plan in parallel; the full history is still used for new batches and Copy last.
  const [dayRows,knownPlans]=id?[await readAll(reportsTable,'id=eq.'+encodeURIComponent(id)),null]:
   chosen?await Promise.all([readAll(reportsTable,byWork(chosen)+'&report_date=eq.'+encodeURIComponent(day)),readPlan(chosen)]):[[],[]];
  if(!current())return;
  let saved=id?dayRows.find(r=>r.id===id):dayRows.find(r=>r.work_id===chosen&&r.report_date===day);
  if(id&&!saved)throw Error('El parte ya no está disponible. Actualiza el historial.');
  if(saved&&saved.user_id!==owner)throw Error('El parte ya no está disponible. Actualiza el historial.');
  const target=saved?.work_id??chosen,batch=saved?.batch_id;
  const prior=async()=>{
   if(saved||!target)return {rows:[],unavailable:false};
   // Only the most recent reusable prior report is relevant to the editor.
   let timeout;
   try{
    const rows=await Promise.race([
     eliteRequest('/rest/v1/'+reportsTable+'?select=id,work_id,user_id,report_date,format_version,activities&'+byWork(target)+
      '&report_date=lt.'+encodeURIComponent(day)+'&format_version=eq.2&activities=neq.'+encodeURIComponent('[]')+'&'+baseOrder+'&limit=1'),
     new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),2500)})
    ]);
    if(!Array.isArray(rows)||rows.some(row=>row.user_id!==owner||row.work_id!==target))throw Error('Respuesta inesperada');
    return {rows,unavailable:false};
   }catch{return {rows:[],unavailable:true};}finally{clearTimeout(timeout);}
  };
  const bookings=async()=>{
   if(saved||!target||typeof readActiveAssignments!=='function')return undefined;
   let timeout;
   try{
    // Suggestions are optional. A late read cannot replace a manually started draft.
    const records=await Promise.race([
     readActiveAssignments(byWork(target)+'&user_id=eq.'+encodeURIComponent(owner),'id,user_id,work_id,contractor_id,activity_id,concept_id,entry_date,planned_end,unlinked_at'),
     new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),2500)})
    ]);
    if(!Array.isArray(records)||records.some(row=>row.user_id!==owner||row.work_id!==target))return null;
    return records.filter(row=>!row.unlinked_at);
   }catch{return null;}finally{clearTimeout(timeout);}
  };
  const [rows,plans,previous,recentBookings]=await Promise.all([
   batch?readReportBatch(saved,owner):Promise.resolve(dayRows),
   knownPlans??readPlan(target),prior(),bookings()
  ]);
  if(!current())return;
  batchUnavailable=!!batch&&!rows;
  if(batch){
   if(rows)saved=rows.find(row=>row.id===saved.id);
   cacheReportBatch(saved,rows||[saved]);
  }else if(saved)DAILY_REPORTS=DAILY_REPORTS.filter(row=>row.id!==saved.id).concat(saved);
  priorReport=previous.rows.filter(row=>row.work_id===target&&row.report_date<day&&row.format_version===2&&row.activities?.length).sort((a,b)=>b.report_date.localeCompare(a.report_date)||a.id.localeCompare(b.id))[0]||null;
  priorUnavailable=previous.unavailable;
  original=saved||null;plan=plans[0]||null;copyNotice='';pendingSave=null;partBookings=recentBookings;
  draft=saved?structuredClone(saved):{id:crypto.randomUUID(),work_id:target,report_date:day,activities:[]};
  draft.activities??=[];
  // Only a single unambiguous planned activity is preselected; never invent one.
  const suggestions=scheduledInWork(plan,draft.report_date);if(!saved&&suggestions.length===1)draft.activities.push(newEntry(suggestions[0]));
  initialActivities=draftSignature(draft.activities);
  followDraft=draft;renderFollowEditor();
 }catch(error){if(current()){loading.innerHTML=`<p class="err" role="alert">${esc(error.message)}</p><button id="dailyLoadRetry" class="light">Reintentar</button><button id="closeTask" type="button" class="light">Cerrar</button>`;$('dailyLoadRetry').onclick=()=>editDailyReport(id,workId,day);$('closeTask').onclick=closeTaskDialog;}}
};
function activeBooking(row,work,date){
 return row.work_id===work&&!row.unlinked_at&&(!row.entry_date||String(row.entry_date).slice(0,10)<=date)&&(!row.planned_end||String(row.planned_end).slice(0,10)>=date);
}
function suggestedContractor(activity,date){
 const companies=typeof CONTRACTORS==='undefined'?[]:CONTRACTORS,assignments=reportBookings();
 const unplanned=!activity&&!reportable(plan).length;
 const linked=assignments.filter(row=>(activity?row.activity_id===activity.id:unplanned&&!row.activity_id)&&activeBooking(row,draft.work_id,date));
 const candidates=new Set([activity?.contractor_id,...linked.map(row=>row.contractor_id)].filter(id=>id&&companies.some(c=>c.id===id&&!c.archived_at)));
 return partBookings!==null&&candidates.size===1?[...candidates][0]:null;
}
function newEntry(activity){
 const assigned=suggestedContractor(activity,draft.report_date);
 // A suggested company does not imply a resource was used or a quantity was executed.
 return {activity_id:activity?.id||null,activity_name:activity?.name||'',progress_pct:null,observations:'',workers:0,machines:0,...(assigned?{contractor_id:assigned,[suggestedCompany]:true}:{})};
}
const expandedCompanyRows=Symbol('expandedCompanyRows'),expandCompaniesOption="__expand_companies__";
function companyOptions(activity,date){
 const context=partBookings===undefined?null:{plan:partBookings===null?null:plan,assignments:reportBookings()};
 const groups=root.tcWorkCompanyGroups?.(draft.work_id,activity.contractor_id,date,context)||[];
 const expanded=activity[expandedCompanyRows]===true;
 const other=groups.slice(1).some(([,companies])=>companies.some(company=>company.id!==activity.contractor_id));
 const active=groups.map(([label,companies],index)=>[label,companies.filter(company=>expanded||index===0||company.id===activity.contractor_id)]).filter(([,companies])=>companies.length);
 const selected=activity.contractor_id;
 const known=active.some(([,companies])=>companies.some(company=>company.id===selected));
 return `<option value="">Sin empresa indicada</option>${active.map(([label,companies])=>`<optgroup label="${label}">${companies.map(company=>`<option value="${esc(company.id)}" ${company.id===selected?'selected':''}>${esc(company.id===selected&&activity.contractor_name?activity.contractor_name:company.name)}</option>`).join('')}</optgroup>`).join('')}${other&&!expanded?`<option value="${expandCompaniesOption}">Asignar otra empresa del registro…</option>`:''}${selected&&!known?`<option value="${esc(selected)}" selected>${esc(activity.contractor_name||'Empresa histórica')}</option>`:''}`;
}
function canLinkCompany(activity){
 const id=activity.contractor_id,work=draft.work_id,owner=session?.user?.id;
 if(!id||!work||!owner||partBookings===null||typeof CONTRACTORS==='undefined'||!root.tcConfirmGeneralCompanyLink)return false;
 return NATIVE_WORKS.some(w=>w.id===work&&w.user_id===owner&&!w.archived_at)&&
  CONTRACTORS.some(c=>c.id===id&&c.user_id===owner&&!c.archived_at)&&
  !reportBookings().some(a=>a.work_id===work&&a.contractor_id===id&&!a.unlinked_at);
}
const registryOption='__company_registry__';
function canOpenRegistry(){
 const owner=session?.user?.id;
 return !!owner&&typeof editContractor==='function'&&NATIVE_WORKS.some(w=>w.id===draft.work_id&&w.user_id===owner&&!w.archived_at);
}
function companyField(activity,index,locked){
 if(locked)return activity.contractor_name?`<p class="small">Empresa ejecutora: ${esc(activity.contractor_name)}</p>`:'';
 const options=companyOptions(activity,draft.report_date);
 const registry=canOpenRegistry()?`<option value="${registryOption}">Dar de alta en el Registro…</option>`:'';
 return options||registry?`<label>Empresa ejecutora<select id="daCompany${index}">${options||'<option value="">Sin empresa indicada</option>'}${registry}</select></label>${canLinkCompany(activity)?`<button type="button" class="light" data-link-company="${index}">Vincular a obra</button>`:''}`:'';
}
const storedLabels=new Set(['contractor_name','concept_name','concept_unit']);
function resourceOptions(row,date=draft.report_date){
 if(!row.contractor_id||typeof CONTRACTORS==='undefined')return [];
 const company=CONTRACTORS.find(item=>item.id===row.contractor_id);
 const options=(company?.catalog||[]).filter(item=>!company.archived_at&&item.active&&item.id!==row.concept_id);
 if(row.concept_id){
  const known=company?.catalog?.find(item=>item.id===row.concept_id);
  options.push({id:row.concept_id,name:row.concept_name||known?.name||'Recurso histórico',unit:row.concept_unit||known?.unit||''});
 }
 const preferred=new Map();
 for(const item of reportBookings()){
  if(item.contractor_id!==row.contractor_id||!item.concept_id||item.activity_id&&item.activity_id!==row.activity_id||!activeBooking(item,draft.work_id,date))continue;
  const rank=item.activity_id?2:1;
  preferred.set(item.concept_id,Math.max(rank,preferred.get(item.concept_id)||0));
 }
 return options.sort((a,b)=>(preferred.get(b.id)||0)-(preferred.get(a.id)||0)||a.name.localeCompare(b.name,'es'));
}
const usesCompanyResources=(row,date)=>!!row.concept_id||resourceOptions(row,date).length>0;
const money=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4});
function displayResourceRate(row,item,date,storedReport){
 if(!item||!row.contractor_id)return null;
 const match=storedReport?.jornal_estimates?.find(e=>Array.isArray(e.activity_key)&&e.activity_key[1]===(row.activity_id||row.activity_name)&&e.activity_key[2]===row.contractor_id&&e.activity_key[3]===item.id);
 if(match&&Number.isFinite(match.price))return {price:match.price,amount:match.amount};
 if(storedReport)return null; // Never show a later price as an already-saved estimate.
 const company=CONTRACTORS.find(c=>c.id===row.contractor_id&&c.user_id===session?.user?.id&&!c.archived_at);
 const live=company?.catalog?.find(i=>i.id===item.id&&i.active&&i.unit===item.unit);
 return live?root.tcCompanyRateAt?.(live,date):null;
}
function rateNote(row,item,date,storedReport,control,shortcut=false){
 const rate=displayResourceRate(row,item,date,storedReport);
 if(!rate)return shortcut&&!storedReport?`<button class="light" type="button" data-part-tariff="${control}">Añadir en Tarifario</button>`:'';
 return `<p class="small" data-part-rate="${esc(control)}" data-rate-price="${rate.price}" data-rate-unit="${esc(item.unit)}">${esc(money.format(rate.price)+' / '+item.unit)}${Number.isFinite(rate.amount)?' · Estimado: '+esc(money.format(rate.amount)):''}</p>`;
}
function bindRateNotes(form){
 for(const note of form.querySelectorAll('[data-part-rate]')){
  const field=[...form.querySelectorAll('input')].find(input=>input.id===note.dataset.partRate||(input.dataset.rateField&&input.dataset.rateField===note.dataset.partRate));
  if(!field)continue;
  const price=Number(note.dataset.ratePrice),unit=note.dataset.rateUnit;
  const update=()=>{const quantity=field.valueAsNumber,amount=quantity*price;note.textContent=money.format(price)+' / '+unit+
   (Number.isFinite(amount)&&quantity>=0&&amount<=1e10?' · Estimado: '+money.format(Math.round((amount+Number.EPSILON)*100)/100):'');};
  if(!note.textContent.includes('Estimado:'))update();
  field.addEventListener('input',update);
 }
}
function resourceField(row,index,locked){
 const options=resourceOptions(row),selected=options.find(item=>item.id===row.concept_id);
 if(locked)return selected?`<p class="small">${esc(selected.name)}${row.actual_quantity!=null?' · '+esc(row.actual_quantity)+' '+esc(selected.unit):''}</p>`:'';
 if(!options.length)return '';
 return `<label>Recurso utilizado<select id="daConcept${index}"><option value="">Sin recurso indicado</option>${options.map(item=>`<option value="${esc(item.id)}" ${item.id===row.concept_id?'selected':''}>${esc(item.name)} · ${esc(item.unit)}</option>`).join('')}</select></label>${selected?`<label>Cantidad ejecutada (${esc(selected.unit)})<input id="daQuantity${index}" type="number" min="0" max="999999999.999" step="0.001" value="${esc(row.actual_quantity??'')}"></label>${rateNote(row,selected,draft.report_date,original,'daQuantity'+index,!original)}`:''}`;
}
function collect(){
 draft.activities=draft.activities.map((a,i)=>{
  if(!a.activity_id&&$('daName'+i))a.activity_name=$('daName'+i).value.trim();
  const company=$('daCompany'+i);
  if(company&&typeof company.value==='string'&&(company.value||null)!==(a.contractor_id||null)){
   a.contractor_id=company.value||null;
   delete a[suggestedCompany];
   delete a.contractor_name;
   if(a.concept_id){a.concept_id=null;delete a.concept_name;delete a.concept_unit;delete a.actual_quantity;}
  }else{
   const resource=$('daConcept'+i),quantity=$('daQuantity'+i);
   if(resource&&typeof resource.value==='string'&&(resource.value||null)!==(a.concept_id||null)){
    a.concept_id=resource.value||null;if(a.concept_id)delete a[suggestedCompany];delete a.concept_name;delete a.concept_unit;delete a.actual_quantity;
   }else if(quantity&&typeof quantity.value==='string'){
    a.actual_quantity=quantity.value===''?null:Number(quantity.value);
   }
  }
  const stored=recovered(a),worker=$('daWorkers'+i);
  const workers=usesCompanyResources(a)?stored?.workers??0:worker?Number(worker.value):a.workers??0;
  // Keep old stored figures for existing records, without collecting a new
  // generic machine count or a second set of labour quantities.
  return {...a,progress_pct:$('daPercent'+i).value===''?null:Number($('daPercent'+i).value),observations:$('daNote'+i).value,workers,machines:stored?.machines??0};
 });followDraft=draft;
}
const sameActivity=(a,b)=>a.activity_id===b.activity_id&&a.activity_name===b.activity_name;
function recovered(activity){return original?.activities?.find(row=>sameActivity(row,activity))}
const validProgress=value=>value===null||Number.isFinite(value)&&value>=0&&value<=100;
function entryEditor(a,i){const stored=recovered(a),archived=stored&&a.activity_id&&!leaves(plan).some(p=>p.id===a.activity_id);return `<section class="tc-daily-activity"><h3>${esc(a.activity_name||'Trabajo sin Gantt')}</h3>${!a.activity_id?`<label>Actividad<input id="daName${i}" required maxlength="160" value="${esc(a.activity_name)}" ${stored?'readonly':''}></label>`:''}${archived?'<p class="small">Actividad histórica: se conserva sin modificar.</p>':''}<fieldset ${archived?'disabled':''}><label>Avance acumulado · %<input id="daPercent${i}" ${Number.isFinite(stored?.progress_pct)?'required':''} type="number" min="0" max="100" step="0.01" value="${a.progress_pct??''}"></label><label>Observaciones<textarea id="daNote${i}" maxlength="10000">${esc(a.observations)}</textarea></label>${!usesCompanyResources(a)?`<label>Operarios<input id="daWorkers${i}" required type="number" min="0" max="500" step="1" value="${a.workers}"></label>`:''}${companyField(a,i,archived)}${resourceField(a,i,archived)}</fieldset>${!stored?`<button type="button" class="light" data-remove-activity="${i}">Quitar actividad</button>`:''}</section>`;}
const dateMs=date=>Date.parse(date+'T00:00:00Z');
function weekDates(from,to){
 const start=dateMs(from),end=dateMs(to),length=(end-start)/86400000+1;
 if(!Number.isInteger(length)||length<1||length>7)return [];
 return Array.from({length},(_,index)=>new Date(start+index*86400000).toISOString().slice(0,10));
}
function openDailyBatch(){
 if(busy||!draft?.work_id||!draft.activities.length)return;
 const editing=!!original?.batch_id;
 if(original&&!editing)return;
 const batchReports=editing?DAILY_REPORTS.filter(report=>report.batch_id===original.batch_id&&report.work_id===original.work_id):[];
 if(editing&&batchReports.length<2){$('dailyError').textContent='El lote tiene una sola jornada disponible. Puedes editarla en este parte.';return}
 collect();
 if(draft.activities.some(entry=>!entry.activity_name.trim())){$('dailyError').textContent='Escribe el nombre de cada actividad antes de repetir el parte.';return}
 const owner=session?.user?.id,epoch=sessionEpoch,nav=navigation,token=request,batchDraft=draft,work=draft.work_id,initialDate=draft.report_date;
 const start=new Date(Math.max(dateMs('2000-01-01'),dateMs(initialDate)-6*86400000)).toISOString().slice(0,10);
 const occupied=new Set(),omitted=new Map(),localRows=new WeakSet();let availabilityReady=editing,availabilityTicket=0;
 const selected=new Set([initialDate]),batchId=original?.batch_id||crypto.randomUUID();
 const entries=new Map(batchReports.map(report=>[report.report_date,{id:report.id,date:report.report_date,updated_at:report.updated_at,activities:structuredClone(report.id===original.id?draft.activities:report.activities)}]));
 const calendar=root.tcCalendarForWork?.(work);
 const dialog=dialogForm(`<form id="dailyBatchForm"><div class="top"><h2>${editing?'Editar jornadas del lote':'Partes para varios días'}</h2><button id="closeTask" aria-label="Volver al parte" class="light" type="button">✕</button></div>
 ${editing?'':`<div class="form-pair"><label>Desde<input id="dailyBatchFrom" type="date" min="2000-01-01" max="${planningToday()}" value="${start}" required></label><label>Hasta<input id="dailyBatchTo" type="date" min="2000-01-01" max="${planningToday()}" value="${initialDate}" required></label></div>`}
 <div id="dailyBatchDates" class="tc-daily-batch-dates" aria-label="Días del lote"></div><button id="dailyBatchRetryDates" type="button" class="light" hidden>Volver a comprobar fechas</button><div id="dailyBatchDays"></div><div id="dailyBatchLinks" hidden></div><div id="dailyBatchError" class="status err" role="status"></div>
 <button id="dailyBatchSave" type="submit" class="dark">${editing?'Guardar jornadas elegidas':'Guardar lote'}</button></form>`);
 const form=$('dailyBatchForm'),save=$('dailyBatchSave'),error=$('dailyBatchError'),close=$('closeTask'),linkPanel=$('dailyBatchLinks');
 const previousReports=new Map(batchReports.map(row=>[row.id,row]));
 let pendingBatch=null;
 const sameActivities=(submitted,saved,exact=true)=>Array.isArray(saved)&&submitted.length===saved.length&&submitted.every((activity,i)=>{
  const row=saved[i],keys=exact?new Set([...Object.keys(activity),...Object.keys(row)]):Object.keys(activity);
  return [...keys].every(key=>storedLabels.has(key)||(activity[key]??null)===(row[key]??null));
 });
 const belongs=(row,day)=>row?.id===day.id&&row.batch_id===batchId&&row.work_id===work&&row.report_date===day.date&&row.format_version===2;
 const readDays=days=>Promise.all(days.map(day=>readAll('elite_daily_reports','id=eq.'+day.id)));
 const retryConflict='El lote guardado no coincide con este borrador. Consulta el historial antes de volver a guardar.';
 const sameDraft=()=>!!owner&&session?.user?.id===owner&&!!session?.access_token&&epoch===sessionEpoch&&nav===navigation&&token===request&&draft===batchDraft&&draft.work_id===work;
 const current=()=>sameDraft()&&$('dailyBatchForm')===form;
 const batchSignature=()=>JSON.stringify([$('dailyBatchFrom')?.value??null,$('dailyBatchTo')?.value??null,
  [...selected].sort().map(date=>[date,draftSignature(entries.get(date)?.activities||[]),[...(omitted.get(date)??[])].sort((a,b)=>a-b)])]);
 let initialBatch;
 const leaveBatch=()=>{
  if(!current()||busy)return;
  collectDays();
  if(batchSignature()!==initialBatch&&!confirm('¿Descartar los cambios de las jornadas?'))return;
  if(current())renderFollowEditor();
 };
 close.onclick=leaveBatch;
 confirmDraftExit(dialog,leaveBatch);
 function collectDays(){
  for(const field of form.querySelectorAll('[data-batch-field]:not(select)')){
   const {batchDate,batchIndex,batchField}=field.dataset;
   const row=entries.get(batchDate).activities[Number(batchIndex)];
   row[batchField]=batchField==='activity_name'?field.value.trim():field.type==='number'&&field.value!==''?Number(field.value):['actual_quantity','progress_pct'].includes(batchField)?null:field.value;
  }
  for(const field of form.querySelectorAll('select[data-batch-field]')){
   const {batchDate,batchIndex,batchField}=field.dataset;
   const row=entries.get(batchDate).activities[Number(batchIndex)],value=field.value||null;
   if(value===(row[batchField]||null))continue;
   row[batchField]=value;
   if(batchField==='contractor_id'){
    delete row.contractor_name;
    // The following resource select still belongs to the previous company.
    const resource=form.querySelector('select[data-batch-date="'+batchDate+'"][data-batch-index="'+batchIndex+'"][data-batch-field="concept_id"]');
    if(resource)resource.value='';
    row.concept_id=null;
   }
   delete row.concept_name;delete row.concept_unit;row.actual_quantity=null;
  }
  for(const date of selected){
   const entry=entries.get(date);
   if(!entry)continue;
   for(const row of entry.activities){
    const stored=previousReports.get(entry.id)?.activities?.find(old=>sameActivity(old,row));
    if(usesCompanyResources(row,date))row.workers=stored?.workers??0;
    row.machines=stored?.machines??0;
   }
  }
 }
 function linkCandidates(){
  const found=new Map();
  for(const field of form.querySelectorAll('select[data-batch-field="contractor_id"]:enabled')){
   const row=entries.get(field.dataset.batchDate)?.activities[Number(field.dataset.batchIndex)];
   if(row&&selected.has(field.dataset.batchDate)&&row.contractor_id===field.value&&canLinkCompany(row))found.set(field.value,CONTRACTORS.find(c=>c.id===field.value));
  }
  return found;
 }
 function refreshLinks(){
  const found=pendingBatch?new Map():linkCandidates();
  linkPanel.hidden=!found.size;
  linkPanel.innerHTML=[...found.values()].map(company=>`<button type="button" class="light" data-batch-link-company="${esc(company.id)}">Vincular a obra: ${esc(company.name)}</button>`).join('');
 }
 linkPanel.onclick=event=>{
  const company=event.target.closest('[data-batch-link-company]')?.dataset.batchLinkCompany;
  if(!company||!current()||busy||pendingBatch||!linkCandidates().has(company))return;
  const guard=()=>sameDraft()&&!busy&&!pendingBatch;
  const scroll=dialog.scrollTop;
  if(!root.tcConfirmGeneralCompanyLink(work,company,{guard,returnLabel:'Volver al lote',onReturn:linked=>{
   if(!guard()||$('taskDialog'))return;
   if(linked)rememberReportLink(work,company);
   document.body.appendChild(dialog);dialog.showModal();
   if(linked)for(const field of form.querySelectorAll('select[data-batch-field="contractor_id"]:enabled')){
    if(field.value!==company)continue;
    const row=entries.get(field.dataset.batchDate).activities[Number(field.dataset.batchIndex)];
    field.innerHTML=companyOptions(row,field.dataset.batchDate);field.value=company;
   }
   refreshLinks();
   const target=linked?save:linkPanel.querySelector('[data-batch-link-company="'+CSS.escape(company)+'"]');
   target?.focus({preventScroll:true});dialog.scrollTop=scroll;
   if(linked)statusMessage('Empresa vinculada. El lote sigue sin guardar.');
  }}))error.textContent='No se pudo abrir la vinculación de la empresa.';
 };
 const availableDates=()=>editing?[...entries.keys()].sort():weekDates($('dailyBatchFrom').value,$('dailyBatchTo').value).filter(date=>date<=planningToday());
 function renderDays({preserveEditors=false}={}){
  const dates=availableDates();
  for(const date of selected)if(!dates.includes(date))selected.delete(date);
  const label=date=>new Intl.DateTimeFormat('es-ES',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'}).format(new Date(dateMs(date)));
  $('dailyBatchDates').innerHTML=dates.map(date=>{
   const working=calendar?TCWorkCalendar.working(date,calendar):true;
   const unavailable=!editing&&occupied.has(date);
   return `<button type="button" class="light" data-batch-date-button="${date}" aria-pressed="${selected.has(date)}" ${unavailable||!availabilityReady?'disabled':''}>${esc(label(date))}${unavailable?' · Ya tiene parte':working?'':' · No laborable'}</button>`;
  }).join('');
  if(!dates.length)error.textContent='Elige un intervalo de hasta siete días.';
  const editors=$('dailyBatchDays');
  // Server confirmation can disable dates or remove occupied ones, never add editors.
  // Leave the surviving controls mounted so typing and cursor position are unaffected.
  if(preserveEditors){
   let removed=false;
   for(const editor of [...editors.children]){
    if(!selected.has(editor.dataset.batchEditorDate)){editor.remove();removed=true;}
   }
   save.disabled=!availabilityReady||selected.size<2;
   if(removed)refreshLinks();
   return;
  }
  editors.innerHTML=[...selected].sort().map(date=>{
   if(!entries.has(date))entries.set(date,{id:crypto.randomUUID(),date,activities:draft.activities.map(({[suggestedCompany]:onlySuggested,...row})=>{
    // Keep an explicit choice, but never carry the source day's automatic assignment across dates.
    if(onlySuggested){
     const activity=row.activity_id&&reportable(plan).find(item=>item.id===row.activity_id);
     row.contractor_id=activity?suggestedContractor(activity,date):null;
    }
    return {...row,progress_pct:null,...(row.concept_id?{actual_quantity:null}:{})};
   })});
   const rows=entries.get(date).activities,skip=omitted.get(date);
   const manualId=!editing&&rows.some(r=>!r.activity_id&&!r.contractor_id)?suggestedContractor(null,date):null;
   const manualSuggestion=manualId?CONTRACTORS.find(c=>c.id===manualId):null;
   const fields=rows.map((row,index)=>{
    const isOmitted=!!skip?.has(index),name=row.activity_name||'Trabajo puntual';
    const toggle=!editing&&rows.length>1?`<button type="button" class="light" data-batch-toggle-date="${date}" data-batch-toggle-index="${index}" aria-label="${isOmitted?'Volver a incluir':'Quitar'} ${esc(name)} ${isOmitted?'en':'de'} esta jornada" ${!isOmitted&&rows.length-(skip?.size||0)===1?'disabled':''}>${isOmitted?'Volver a incluir':'Quitar de esta jornada'}</button>`:'';
    if(isOmitted)return `<fieldset><legend>${esc(name)}</legend>${toggle}</fieldset>`;
    const field=key=>`data-batch-date="${date}" data-batch-index="${index}" data-batch-field="${key}"`;
    const description=localRows.has(row)?`<label>Actividad<input required maxlength="160" value="${esc(row.activity_name)}" ${field('activity_name')}></label>`:'';
    const locked=editing&&row.activity_id&&!leaves(plan).some(item=>item.id===row.activity_id);
    const resources=resourceOptions(row,date),used=resources.find(item=>item.id===row.concept_id),companies=locked?'':companyOptions(row,date);
    const suggestion=!row.activity_id&&!row.contractor_id&&!row.workers?manualSuggestion:null;
    const companyField=companies?`<label>Empresa ejecutora${suggestion?'<small data-batch-suggestion> Sugerida · '+esc(suggestion.name)+'</small>':''}<select ${field('contractor_id')}>${companies}</select></label>`:'';
    const resourceField=!locked&&resources.length?`<label>Recurso utilizado<select ${field('concept_id')}><option value="">Sin recurso indicado</option>${resources.map(item=>`<option value="${esc(item.id)}" ${item.id===row.concept_id?'selected':''}>${esc(item.name)} · ${esc(item.unit)}</option>`).join('')}</select></label>`:'';

    const company=row.contractor_name||(row.contractor_id?CONTRACTORS.find(c=>c.id===row.contractor_id)?.name:'');
    return `<fieldset ${locked?'disabled':''}><legend>${esc(name)}${company?' · '+esc(company):''}${used?' · '+esc(used.name):''}</legend>${description}<div class="form-pair"><label>Avance acumulado (%)<input type="number" ${Number.isFinite(previousReports.get(entries.get(date).id)?.activities?.find(old=>sameActivity(old,row))?.progress_pct)?'required':''} min="0" max="100" step="0.01" value="${row.progress_pct??''}" ${field('progress_pct')}></label>${!usesCompanyResources(row,date)?`<label>Operarios<input type="number" required min="0" max="500" step="1" value="${row.workers}" ${field('workers')}></label>`:''}</div>${companyField}${resourceField}${used?`<label>Cantidad ejecutada (${esc(used.unit)})<input type="number" min="0" max="999999999.999" step="0.001" value="${esc(row.actual_quantity??'')}" data-rate-field="${esc(date+':'+index)}" ${field('actual_quantity')}></label>${rateNote(row,used,date,previousReports.get(entries.get(date).id),date+':'+index)}`:''}<label>Observaciones<textarea maxlength="10000" ${field('observations')}>${esc(row.observations)}</textarea></label>${toggle}</fieldset>`;
   }).join('');
   return `<details class="tc-daily-batch-day" data-batch-editor-date="${date}" open><summary>${esc(label(date))}</summary>${fields}${editing?'':`<button type="button" class="light" data-batch-add-manual="${date}" ${rows.length>=100?'disabled':''}>Añadir trabajo puntual</button>`}</details>`;
  }).join('');
  bindRateNotes(editors);
  save.disabled=!availabilityReady||selected.size<2;
  refreshLinks();
 }
 async function pickDates(initial=false){
  if(!current()||busy)return;
  if(!initial)collectDays();
  const dates=availableDates(),ticket=++availabilityTicket,retry=form.querySelector('#dailyBatchRetryDates');
  availabilityReady=false;occupied.clear();retry.hidden=true;renderDays({preserveEditors:true});
  if(!dates.length)return;
  error.textContent='Comprobando días…';
  try{
   const first=dates[0],last=dates.at(-1),rows=await readAll('elite_daily_reports',
    'work_id=eq.'+encodeURIComponent(work)+'&report_date=gte.'+first+'&report_date=lte.'+last,'report_date');
   if(!current()||ticket!==availabilityTicket)return;
   collectDays();const unchanged=batchSignature()===initialBatch,windowDates=new Set(dates);
   for(const row of rows)if(windowDates.has(row.report_date)){occupied.add(row.report_date);selected.delete(row.report_date);}
   availabilityReady=true;error.textContent='';renderDays({preserveEditors:true});
   if(initial&&unchanged)initialBatch=batchSignature();
  }catch{
   if(!current()||ticket!==availabilityTicket)return;
   error.textContent='No se pudieron comprobar las fechas.';retry.hidden=false;
  }
 }
 if(!editing){
  $('dailyBatchFrom').onchange=$('dailyBatchTo').onchange=()=>pickDates();
  $('dailyBatchRetryDates').onclick=()=>pickDates();
 }
 $('dailyBatchDays').onclick=event=>{
  if(!current()||busy||editing)return;
  const add=event.target.closest('button[data-batch-add-manual]');
  if(add){
   const date=add.dataset.batchAddManual,rows=entries.get(date)?.activities;
   if(add.disabled||!selected.has(date)||!rows||rows.length>=100)return;
   collectDays();
   const row={activity_id:null,activity_name:'',progress_pct:null,observations:'',workers:0,machines:0};
   localRows.add(row);rows.push(row);
   const scroll=dialog.scrollTop;error.textContent='';renderDays();
   dialog.scrollTop=scroll;
   form.querySelector(`[data-batch-date="${date}"][data-batch-index="${rows.length-1}"][data-batch-field="activity_name"]`)?.focus();
   return;
  }
  const button=event.target.closest('button[data-batch-toggle-date]');
  if(!button||button.disabled)return;
  const date=button.dataset.batchToggleDate,index=Number(button.dataset.batchToggleIndex),rows=entries.get(date)?.activities;
  if(!selected.has(date)||!rows?.[index]||rows.length<2)return;
  const skip=omitted.get(date)??new Set();
  const including=skip.has(index);
  if(!including&&rows.length-skip.size<=1)return;
  collectDays();
  if(including)skip.delete(index);else skip.add(index);
  omitted.set(date,skip);
  const scroll=dialog.scrollTop;error.textContent='';renderDays();
  const toggle=form.querySelector(`button[data-batch-toggle-date="${date}"][data-batch-toggle-index="${index}"]`);
  const target=toggle?.disabled?toggle.closest('fieldset')?.querySelector('input'):toggle;
  target?.focus({preventScroll:true});
  dialog.scrollTop=scroll;
 };
 $('dailyBatchDates').onclick=event=>{
  const date=event.target.closest('[data-batch-date-button]')?.dataset.batchDateButton;
  if(!date||!availabilityReady||!editing&&occupied.has(date)||busy)return;
  collectDays();error.textContent='';
  if(selected.has(date))selected.delete(date);else selected.add(date);
  renderDays();
  $('dailyBatchDates').querySelector('[data-batch-date-button="'+date+'"]')?.focus();
 };
 form.addEventListener('change',event=>{
  const field=event.target;
  if(!current()||busy||!field.matches('select[data-batch-field]'))return;
  const {batchDate,batchIndex,batchField}=field.dataset;
  if(batchField==='contractor_id'&&field.value===expandCompaniesOption){const row=entries.get(batchDate).activities[Number(batchIndex)];field.value=row.contractor_id||'';collectDays();row[expandedCompanyRows]=true;renderDays();form.querySelector('select[data-batch-date="'+batchDate+'"][data-batch-index="'+batchIndex+'"][data-batch-field="contractor_id"]')?.focus({preventScroll:true});return;}
  collectDays();error.textContent='';renderDays();
  form.querySelector('select[data-batch-date="'+batchDate+'"][data-batch-index="'+batchIndex+'"][data-batch-field="'+batchField+'"]')?.focus({preventScroll:true});
 });
 form.addEventListener('invalid',event=>{const day=event.target.closest('details');if(day)day.open=true},true);
 form.onsubmit=async event=>{
  event.preventDefault();
  if(!current()||busy||!availabilityReady||selected.size<2||!form.reportValidity())return;
  collectDays();
  const days=structuredClone([...selected].sort().map(date=>{
   const entry=entries.get(date),skip=omitted.get(date);
   return skip?.size?{...entry,activities:entry.activities.filter((_,index)=>!skip.has(index))}:entry;
  }));
  if(!editing&&days.some(day=>day.activities.some(row=>!row.activity_name.trim()))){
   error.textContent='Escribe el nombre del trabajo de cada jornada.';return;
  }
  if(days.some(day=>day.activities.some(row=>!validProgress(row.progress_pct)))){error.textContent='Revisa el avance de cada jornada.';return}
  busy=followBusy=true;error.textContent='';
  let released=false;
  const release=()=>{if(released)return;released=true;if(owner&&epoch===sessionEpoch&&owner===session?.user?.id)busy=followBusy=false;};
  const controls=[...form.querySelectorAll('button,input,textarea,select')].filter(el=>!el.disabled);
  controls.forEach(el=>el.disabled=true);
  try{
   let result=null,recoveredBatch=false;
   // If the previous response was lost, verify only that exact submitted set before any further write.
   if(pendingBatch){
    const checked=await readDays(pendingBatch);if(!current())return;
    const untouched=checked.every((rows,i)=>{
     const day=pendingBatch[i];
     return editing?rows.length===1&&belongs(rows[0],day)&&rows[0].updated_at===day.updated_at:rows.length===0;
    });
    if(!untouched){
     const identical=days.length===pendingBatch.length&&days.every((day,i)=>day.id===pendingBatch[i].id&&day.date===pendingBatch[i].date&&sameActivities(day.activities,pendingBatch[i].activities));
     recoveredBatch=identical&&checked.every((rows,i)=>{
      const day=pendingBatch[i],row=rows[0];
      return rows.length===1&&belongs(row,day)&&(!editing||row.updated_at!==day.updated_at)&&sameActivities(day.activities,row.activities);
     });
     if(!recoveredBatch)throw Error(retryConflict);
    }
   }
   if(!recoveredBatch){
    pendingBatch=days;
    const endpoint=editing?'tc_update_daily_report_batch':'tc_create_daily_report_batch';
    result=await eliteRequest('/rest/v1/rpc/'+endpoint,{method:'POST',body:JSON.stringify({target_work:work,target_batch:batchId,days,expected_plan_revision:plan?.revision||0})});
    if(!current())return;
   }
   const [actual,plans,tasks]=await Promise.all([readDays(days),readAll('elite_work_plans','work_id=eq.'+work),readAll('elite_tasks','work_id=eq.'+work)]);
   if(!current())return;
   if((!recoveredBatch&&result?.batch_id!==batchId)||actual.some((rows,i)=>rows.length!==1||!belongs(rows[0],days[i])||!sameActivities(days[i].activities,rows[0].activities,recoveredBatch)))throw Error('No se pudo verificar el lote. Consulta el historial antes de reintentar.');
   const actualPlan=plans[0];
   if(!recoveredBatch&&(actualPlan?.revision??0)!==result.plan_revision)throw Error('El Gantt cambió durante la comprobación. Consulta el historial.');
   if(recoveredBatch&&days.some(day=>day.activities.some(activity=>{
    if(!activity.activity_id||activity.progress_pct===null||previousReports.get(day.id)?.activities?.some(row=>row.activity_id===activity.activity_id&&row.progress_pct===activity.progress_pct))return false;
    const phase=actualPlan?.phases?.find(row=>row.id===activity.activity_id);
    return !phase?.observations?.some(row=>row.date===day.date&&row.report_id===day.id&&Number(row.percent)===activity.progress_pct);
   })))throw Error('El lote está guardado, pero sus mediciones no coinciden con el Gantt. Revisa el historial antes de reintentar.');
   if(recoveredBatch&&actualPlan?.phases?.some(phase=>phase.task_id&&!tasks.some(task=>task.id===phase.task_id&&!task.deleted_at&&task.status===(phase.activity_status||'pending')&&Number(task.progress_pct??-1)===Number((phase.activity_status==='done'?100:progress(phase,planningToday()))??-1))))throw Error('No se pudo verificar el avance de las tareas. Actualiza el historial.');
   pendingBatch=null;
   WORK_PLANS=WORK_PLANS.filter(row=>row.work_id!==work).concat(plans);
   OWN_TASKS=OWN_TASKS.filter(row=>row.work_id!==work).concat(tasks);
   followWork=work;closeTaskDialog();release();
   statusMessage(editing?`${days.length} jornadas actualizadas.`:`${days.length} partes guardados en el mismo lote.`);
   await openFollowup();
  }catch(failure){if(current())error.textContent=failure instanceof TypeError&&pendingBatch?'Guardado sin confirmar. Cuando vuelva la conexión, vuelve a guardar para comprobar el lote.':failure.message}
  finally{release();if(current()){controls.forEach(el=>el.disabled=false);refreshLinks()}}
 };
 renderDays();initialBatch=batchSignature();if(!editing)void pickDates(true);
}
renderFollowEditor=function(){
 if(!draft)return;
 const works=NATIVE_WORKS.filter(w=>!w.archived_at||w.id===draft.work_id),options=reportable(plan).filter(p=>!draft.activities.some(a=>a.activity_id===p.id)),suggestions=scheduledInWork(plan,draft.report_date),suggestedIds=new Set(suggestions.map(p=>p.id));
 const option=p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`,suggested=options.filter(p=>suggestedIds.has(p.id)),others=options.filter(p=>!suggestedIds.has(p.id));
 const replaceable=draft.activities.map((entry,index)=>({entry,index})).filter(({entry})=>!recovered(entry));
 const previous=!original?priorReport:null;
 const picker=options.length?`<details class="tc-daily-picker"><summary>${draft.activities.length?'Elegir otra actividad':'Elegir actividad'}</summary>
  <label>Actividad del Gantt<select id="dailyActivity"><option value="">Seleccionar</option>${suggested.length?`<optgroup label="Previstas para este día">${suggested.map(option).join('')}</optgroup>`:''}${others.length?`<optgroup label="Otras actividades">${others.map(option).join('')}</optgroup>`:''}</select></label>
  ${replaceable.length?`<label>Acción<select id="dailyActivityAction"><option value="add">Añadir al parte</option>${replaceable.map(({entry,index})=>`<option value="${index}">Sustituir ${esc(entry.activity_name||'trabajo manual')}</option>`).join('')}</select></label>`:''}
  <button id="dailyAdd" type="button" class="light" disabled>Añadir actividad</button></details>`:'';
 const journalRows=Array.isArray(original?.jornal_estimates)?original.jornal_estimates.filter(row=>row.basis!=='tarifario de empresa'):[];
 const journalPending=journalRows.some(row=>row.basis==='pendiente');
 const journalButton=journalRows.length?`<button id="dailyJornalPrices" type="button" class="light">${journalPending?'Elegir precio de jornales':'Coste estimado de jornales'}</button>`:'';
 const dialog=dialogForm(`<form id="dailyForm" class="tc-daily-form"><div class="top"><h2>${original?'Editar':'Nuevo'} parte diario</h2><button id="closeTask" aria-label="Cerrar" type="button" class="light">✕</button></div><div class="form-pair"><label>Obra<select id="dailyWork" required ${original?'disabled':''}><option value="">Elige obra</option>${works.map(w=>`<option value="${w.id}" ${w.id===draft.work_id?'selected':''}>${esc(w.name)}</option>`).join('')}</select></label><label>Fecha<input id="dailyDate" type="date" min="2000-01-01" max="${planningToday()}" required value="${draft.report_date}" ${original?'readonly':''}></label></div>
 ${original?.format_version!==2&&original?`<details class="tc-daily-legacy"><summary>Información anterior conservada</summary><p>${esc(original.notes||'Sin observaciones generales.')}</p>${original.progress_note?`<p>${esc(original.progress_note)}</p>`:''}<p class="small">Los datos y recursos del parte anterior se conservan íntegros. Su porcentaje global no se convierte en avance de una actividad.</p></details>`:''}
 ${previous?`<button id="dailyCopyLast" type="button" class="light">Reutilizar trabajos del ${esc(previous.report_date.split('-').reverse().join('/'))}</button>`:''}
 ${copyNotice?`<p class="small" role="status">${esc(copyNotice)}</p>`:''}
 ${!original&&priorUnavailable?'<p class="small" role="status">No se pudo consultar el parte anterior.</p>':''}
 <div id="dailyActivities">${draft.activities.map(entryEditor).join('')}</div>${picker}
 ${draft.work_id?'<button id="dailyManual" type="button" class="light">Añadir trabajo manual</button>':''}
 <div id="dailyError" class="status err" role="status"></div><div class="form-actions"><button id="dailySave" class="dark" ${draft.activities.length?'':'disabled'}>Guardar parte</button>${!original&&draft.activities.length&&draft.work_id?'<button id="dailyBatch" type="button" class="light">Repetir en otros días</button>':''}${original?.batch_id&&batchUnavailable?'<button id="dailyBatchRetry" type="button" class="light">Comprobar lote</button><span id="dailyBatchStatus" role="status">No se pudo cargar el lote. Puedes editar esta jornada.</span>':''}${!batchUnavailable&&original?.batch_id&&DAILY_REPORTS.filter(report=>report.batch_id===original.batch_id&&report.work_id===original.work_id).length>1?'<button id="dailyBatch" type="button" class="light">Editar jornadas del lote</button>':''}<button id="dailyHistory" type="button" class="light">Historial</button></div></form>`);
 if(journalButton)dialog.querySelector('#dailyForm')?.insertAdjacentHTML('beforeend',journalButton);
 const form=$('dailyForm'),owner=session?.user?.id,epoch=sessionEpoch,nav=navigation,token=request;
 const current=()=>!!owner&&session?.user?.id===owner&&!!session?.access_token&&epoch===sessionEpoch&&nav===navigation&&token===request&&$('dailyForm')===form;
 bindRateNotes(form);
 for(const button of form.querySelectorAll('[data-part-tariff]'))button.onclick=()=>{
  if(!current()||busy)return;
  collect();
  const context=draft,row=draft.activities[Number(button.dataset.partTariff.replace('daQuantity',''))];
  if(!row?.concept_id||!row.contractor_id)return;
  root.tcOpenGenericPrice?.(row.contractor_id,row.concept_id,{onBack:()=>{
   if(session?.user?.id===owner&&sessionEpoch===epoch&&nav===navigation&&token===request&&draft===context&&!busy)renderFollowEditor();
  }});
 };
 if($('dailyJornalPrices'))$('dailyJornalPrices').onclick=()=>{
  if(!current()||busy||!original?.id)return;
  collect();
  if(draftSignature(draft.activities)!==initialActivities){
   $('dailyError').textContent='Guarda los cambios del parte antes de elegir el precio.';return;
  }
  const id=original.id,work=draft.work_id;
  const keepsScope=()=>!!owner&&owner===session?.user?.id&&epoch===sessionEpoch&&nav===navigation&&token===request;
  root.TCExecutionCosts?.open(work,{reportId:id,guard:keepsScope,onSaved:()=>{if(keepsScope())void editDailyReport(id);}});
 };
 if($('dailyCopyLast'))$('dailyCopyLast').onclick=()=>{
  if(!current()||busy||original||!previous)return;
  collect();
  const rows=reusable(previous,plan,typeof CONTRACTORS==='undefined'?[]:CONTRACTORS);
  if(!rows.length){$('dailyError').textContent='El parte anterior no contiene trabajos reutilizables.';return}
  if(draftSignature(draft.activities)!==initialActivities&&!confirm('Sustituir los trabajos de este borrador por los del parte anterior. ¿Continuar?'))return;
  if(!current())return;
  draft.activities=rows;followDraft=draft;
  copyNotice='Trabajos reutilizados sin ejecución ni costes. Completa los datos de esta jornada.';
  renderFollowEditor();
 };
 if(NATIVE_WORKS.find(w=>w.id===draft.work_id)?.archived_at){form.querySelectorAll('input,select,textarea,button:not(#closeTask):not(#dailyHistory)').forEach(el=>el.disabled=true);$('dailyError').textContent='Obra archivada: parte disponible para consulta.';}
 form.onsubmit=saveDailyReport;
 for(const field of form.querySelectorAll('select[id^=daCompany],select[id^=daConcept]'))field.onchange=()=>{
  if(!current()||busy)return;
  if(field.id.startsWith('daCompany')&&field.value===expandCompaniesOption){
   const row=draft.activities[Number(field.id.slice('daCompany'.length))];
   field.value=row?.contractor_id||'';collect();if(row)draft.activities[Number(field.id.slice('daCompany'.length))][expandedCompanyRows]=true;renderFollowEditor();$(field.id)?.focus();return;
  }
  if(field.id.startsWith('daCompany')&&field.value===registryOption){
   const index=Number(field.id.slice('daCompany'.length)),context=draft,work=draft.work_id;
   field.value=draft.activities[index]?.contractor_id||'';
   if(!canOpenRegistry())return;
   collect();
   const row=draft.activities[index];
   if(!row)return;
   const restore=company=>{
    if(session?.user?.id!==owner||!session?.access_token||epoch!==sessionEpoch||nav!==navigation||token!==request||draft!==context||draft.work_id!==work||draft.activities[index]!==row||busy)return;
    if(company?.user_id===owner&&!company.archived_at){
     row.contractor_id=company.id;delete row[suggestedCompany];delete row.contractor_name;
     row.concept_id=null;delete row.concept_name;delete row.concept_unit;delete row.actual_quantity;
    }
    renderFollowEditor();$(field.id)?.focus();
    if(company)statusMessage('Empresa registrada. El parte sigue sin guardar.');
   };
   editContractor(null,{onSaved:restore,onCancel:()=>restore(null)});
   return;
  }
  collect();renderFollowEditor();$(field.id)?.focus();
 };
 form.querySelectorAll('[data-link-company]').forEach(button=>button.onclick=()=>{
  if(!current()||busy)return;
  collect();
  const index=Number(button.dataset.linkCompany),row=draft.activities[index];
  if(!row||!canLinkCompany(row)){renderFollowEditor();return}
  const originalDraft=draft,work=draft.work_id,company=row.contractor_id;
  const guard=()=>session?.user?.id===owner&&!!session?.access_token&&epoch===sessionEpoch&&nav===navigation&&token===request&&draft===originalDraft&&draft.work_id===work&&!busy;
  if(!root.tcConfirmGeneralCompanyLink(work,company,{guard,onReturn:linked=>{
   if(!guard())return;
   if(linked)rememberReportLink(work,company);
   renderFollowEditor();
   $('daCompany'+index)?.focus();
   if(linked)statusMessage('Empresa vinculada. El parte sigue sin guardar.');
  }}))$('dailyError').textContent='No se pudo abrir la vinculación de la empresa.';
 });
 if($('dailyBatch'))$('dailyBatch').onclick=openDailyBatch;
 if($('dailyBatchRetry'))$('dailyBatchRetry').onclick=async()=>{
  if(!current()||busy)return;
  const button=$('dailyBatchRetry'),status=$('dailyBatchStatus'),saved=original;
  button.disabled=true;status.textContent='Comprobando el lote…';
  const reports=await readReportBatch(saved,owner);
  if(!current()||busy)return;
  button.disabled=false;
  if(!reports){status.textContent='No se pudo cargar el lote. Puedes editar esta jornada.';return}
  if(reports.find(row=>row.id===saved.id).updated_at!==saved.updated_at){
   status.textContent='Esta jornada cambió. Vuelve a abrir el parte antes de editar el lote.';return;
  }
  collect();cacheReportBatch(saved,reports);batchUnavailable=false;renderFollowEditor();
 };
 const add=$('dailyAdd'),activity=$('dailyActivity'),action=$('dailyActivityAction');
 if(add&&activity){
  const syncPicker=()=>{
   add.disabled=!activity.value;
   add.textContent=action?.value&&action.value!=='add'?'Sustituir actividad':'Añadir actividad';
  };
  activity.onchange=syncPicker;
  if(action)action.onchange=syncPicker;
  add.onclick=()=>{
   const selected=options.find(p=>p.id===activity.value);
   if(!current()||busy||!selected)return;
   collect();
   const replacement=replaceable.find(row=>String(row.index)===action?.value);
   const next=newEntry(selected);
   if(replacement){
    const row=draft.activities[replacement.index];
    if(!row||recovered(row))return;
    const hasExecution=row.progress_pct!=null||row.workers>0||row.machines>0||!!row.contractor_id||!!row.concept_id||row.actual_quantity!=null;
    if(hasExecution){
     if(!confirm('¿Cambiar a «'+selected.name+'» y conservar el avance, el personal y los recursos de esta fila?'))return;
     if(!current()||busy)return;
     delete next[suggestedCompany];
     for(const key of ['progress_pct','workers','machines','contractor_id','contractor_name','concept_id','concept_name','concept_unit','actual_quantity']){
      if(Object.hasOwn(row,key))next[key]=row[key];else delete next[key];
     }
    }
    next.observations=row.observations;
    draft.activities[replacement.index]=next;
   }else draft.activities.push(next);
   renderFollowEditor();
  };
 }
 if($('dailyManual'))$('dailyManual').onclick=()=>{collect();draft.activities.push(newEntry(null));renderFollowEditor()};
 form.querySelectorAll('[data-remove-activity]').forEach(b=>b.onclick=()=>{collect();draft.activities.splice(Number(b.dataset.removeActivity),1);renderFollowEditor()});
 const changeContext=()=>{
  const work=$('dailyWork').value,date=$('dailyDate').value;
  if(!date||!$('dailyDate').validity.valid){$('dailyError').textContent='Elige una fecha válida.';return}
  collect();
  if(draftSignature(draft.activities)!==initialActivities&&!confirm('Cambiar obra o fecha descartará los cambios del parte. ¿Continuar?')){renderFollowEditor();return}
  editDailyReport(null,work,date);
 };
 $('dailyWork').onchange=changeContext;$('dailyDate').onchange=changeContext;
 const leavePart=history=>{
  if(!current()||busy)return;
  collect();
  if(draftSignature(draft.activities)!==initialActivities&&!confirm('¿Descartar los cambios del parte?'))return;
  if(!current())return;
  closeTaskDialog();
  if(history){followWork=draft.work_id;openFollowup();}
 };
 $('closeTask').onclick=()=>leavePart(false);
 $('dailyHistory').onclick=()=>leavePart(true);
 confirmDraftExit(dialog,()=>leavePart(false));
};
saveDailyReport=async function(event){
 event.preventDefault();if(busy||!draft||!session?.access_token)return;
 const form=$('dailyForm'),epoch=sessionEpoch,owner=session?.user?.id||null,nav=navigation,active=()=>!!owner&&!!session?.access_token&&owner===session?.user?.id&&epoch===sessionEpoch&&nav===navigation&&$('dailyForm')===form;
 let released=false;
 const release=()=>{if(released)return;released=true;if(owner&&epoch===sessionEpoch&&owner===session?.user?.id)busy=followBusy=false;};
 try{
  if(!active())return;
  collect();
  if(!draft.work_id||!draft.report_date||!draft.activities.length)throw Error('Elige obra, fecha y al menos una actividad.');
  if(!NATIVE_WORKS.some(w=>w.id===draft.work_id&&!w.archived_at))throw Error('Selecciona una obra activa antes de guardar.');
  const date=draft.report_date,parsed=new Date(date+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||date>planningToday())
   throw Error('La fecha del parte debe ser válida y no posterior a hoy.');
  const linked=new Set();
  for(const activity of draft.activities){
   if(!activity.activity_id)continue;
   if(linked.has(activity.activity_id))throw Error('No repitas una misma actividad del Gantt en el parte.');
   linked.add(activity.activity_id);
   if(!leaves(plan).some(p=>p.id===activity.activity_id)&&!original?.activities?.some(p=>p.activity_id===activity.activity_id))
    throw Error('La actividad ya no existe en este Gantt. Actualiza antes de guardar.');
  }
  // Las máquinas dejaron de ser un campo editable. Se conserva el valor legado
  // para no alterar partes antiguos, pero el parte actual se valida con operarios.
  for(const a of draft.activities){if(!a.activity_name.trim()||!validProgress(a.progress_pct)||!Number.isInteger(a.workers)||a.workers<0||a.workers>500)throw Error('Revisa el avance y el número de operarios.');}
  if(!active())return;
  const expected=structuredClone(draft),originalStamp=original?.updated_at??null;
  busy=followBusy=true;form.querySelectorAll('button,input,select,textarea').forEach(el=>el.disabled=true);
  const matches=(saved,exact=false)=>saved?.id===expected.id&&saved.work_id===expected.work_id&&saved.report_date===expected.report_date&&saved.format_version===2&&
   saved.activities?.length===expected.activities.length&&expected.activities.every((a,i)=>{
    const row=saved.activities[i],keys=exact?new Set([...Object.keys(a),...Object.keys(row)]):Object.keys(a);
    return [...keys].every(k=>storedLabels.has(k)||(row[k]??null)===(a[k]??null));
   });
  let recoveredSave=false,result;
  // A cut after commit can hide the response. Read this exact ID before trying another write.
  if(pendingSave===expected.id){
   const rows=await readAll('elite_daily_reports','id=eq.'+expected.id);if(!active())return;
   const candidate=rows[0];
   if(rows.length>1||(candidate&&candidate.updated_at!==originalStamp)){
    if(rows.length!==1||!matches(candidate,true))throw Error('El parte que quedó guardado no coincide con este borrador. Consulta el historial antes de volver a guardar.');
    recoveredSave=true;
   }
  }
  if(!recoveredSave){
   pendingSave=expected.id;
   result=await eliteRequest('/rest/v1/rpc/elite_save_daily_activities',{method:'POST',body:JSON.stringify({target_report:expected.id,target_work:expected.work_id,report_day:expected.report_date,new_activities:expected.activities,expected_updated_at:originalStamp,expected_plan_revision:plan?.revision||0})});
   if(!active())return;
  }
  const [reports,plans,tasks]=await Promise.all([readAll('elite_daily_reports','id=eq.'+expected.id),readAll('elite_work_plans','work_id=eq.'+expected.work_id),readAll('elite_tasks','work_id=eq.'+expected.work_id)]);if(!active())return;
  const saved=reports[0];
  if(reports.length!==1||!matches(saved,recoveredSave)||(!recoveredSave&&(expected.activities.some((_,i)=>[...storedLabels].some(k=>(saved.activities[i][k]??null)!==(result?.report?.activities?.[i]?.[k]??null)))||Date.parse(result?.report?.updated_at)!==Date.parse(saved.updated_at))))throw Error('No se pudo confirmar este parte. Consulta el historial antes de reintentar.');
  if(!recoveredSave&&(result.plan?.revision??0)!==(plans[0]?.revision??0))throw Error('El Gantt cambió durante la verificación. Actualiza antes de continuar.');
  const actualPlan=plans[0];
  if(recoveredSave&&expected.activities.some(a=>{
   if(!a.activity_id||a.progress_pct===null||original?.activities?.some(row=>row.activity_id===a.activity_id&&row.progress_pct===a.progress_pct))return false;
   const activity=actualPlan?.phases?.find(row=>row.id===a.activity_id);
   return !activity?.observations?.some(row=>row.date===expected.report_date&&row.report_id===expected.id&&Number(row.percent)===a.progress_pct);
  }))throw Error('El parte está guardado, pero su avance no coincide con el Gantt. Revisa la medición antes de reintentar.');
  if(actualPlan&&(actualPlan.phases||[]).some(p=>p.task_id&&(!tasks.some(t=>t.id===p.task_id&&!t.deleted_at&&t.status===(p.activity_status||'pending')&&Number(t.progress_pct??-1)===Number((p.activity_status==='done'?100:progress(p,planningToday()))??-1)))))throw Error('No se pudo verificar el avance de las tareas. Actualiza.');
  pendingSave=null;
  DAILY_REPORTS=DAILY_REPORTS.filter(r=>r.id!==saved.id).concat(saved);WORK_PLANS=WORK_PLANS.filter(p=>p.work_id!==expected.work_id).concat(plans);OWN_TASKS=OWN_TASKS.filter(t=>t.work_id!==expected.work_id).concat(tasks);
  followWork=expected.work_id;closeTaskDialog();release();
  const requestedPrice=Array.isArray(saved.jornal_estimates)&&saved.jornal_estimates.some(row=>row.basis==='pendiente');
  statusMessage(requestedPrice?'Parte guardado. Falta elegir el precio de los jornales.':expected.activities.some(a=>Number.isFinite(a.progress_pct))?'Parte y avance guardados y verificados.':'Parte guardado y verificado.');
  await openFollowup();
  if(requestedPrice&&session?.user?.id===saved.user_id&&mode==='followup'&&followWork===saved.work_id){
   const reportEpoch=sessionEpoch,reportNav=navigation;
   const keepsSelection=()=>session?.user?.id===saved.user_id&&sessionEpoch===reportEpoch&&navigation===reportNav&&followWork===saved.work_id;
   void root.TCExecutionCosts?.open(saved.work_id,{reportId:saved.id,guard:keepsSelection,onSaved:()=>{}});
  }
 }catch(error){if(active()){renderFollowEditor();$('dailyError').textContent=error instanceof TypeError&&pendingSave===draft.id?'Guardado sin confirmar. El borrador sigue abierto. Cuando vuelva la conexión, toca Guardar parte.':error.message;}}
 finally{release();}
};
})(window);
