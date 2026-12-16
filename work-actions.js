/* Compact creation actions and independent incidents; existing report data is retained. */
(function(root){
'use strict';
const $=id=>document.getElementById(id),SEVERITY={info:'Informativa',warning:'Incidencia',critical:'Crítica'},STATES={open:'Abierta',doing:'En seguimiento',resolved:'Resuelta'};
let incidents=[],incidentWorks=new Set(),requestGeneration=0,navigationGeneration=0,incidentWork='',incidentCompany='',incidentState='all';
let incidentQuery='',incidentFrom='',incidentTo='',incidentFiltersOpen=false;
let renderedGanttWork=null;
const beforeSection=selectSection;
selectSection=function(name,options){
 const work=name==='gantts'&&options?.ganttRedraw?G2.work:null;
 // A refresh of the current Gantt is not navigation. A different work or screen still is.
 if(!work||name!==selectedSection||work!==renderedGanttWork)navigationGeneration++;
 renderedGanttWork=work;
 return beforeSection(name,options);
};
const context=()=>{const id=selectedSection==='gantts'?G2.work:selectedSection==='checklist'?checkWorkId:selectedSection==='contractors'?planningWork:selectedSection==='followup'?followWork:selectedSection==='incidents'?incidentWork:selectedSection==='works'?workDetailId:selectedSection==='tasks'&&taskWork!=='all'?taskWork:null;return NATIVE_WORKS.some(w=>w.id===id&&!w.archived_at)?id:null};
root.tcActionContext=context;
const beforeRender=render;render=function(...args){if(mode==='incidents')return openIncidents(incidentWork,incidentCompany);return beforeRender(...args)};
const actions=document.createElement('nav');actions.id='tcCreateActions';actions.className='tc-create-actions';actions.setAttribute('aria-label','Crear');actions.hidden=!session?.access_token;actions.innerHTML='<button type="button" data-create="task">+ Tarea</button><button type="button" data-create="part">+ Parte</button><button type="button" data-create="incident">+ Incidencia</button>';document.querySelector('.elite-header').append(actions);
const menuButton=document.createElement('button');menuButton.textContent='Incidencias';menuButton.type='button';menuButton.onclick=()=>{const id=context();$('eliteMenu').hidden=true;openIncidents(id)};$('eliteMenu').append(menuButton);
const beforeShow=show;show=function(...args){beforeShow(...args);actions.hidden=false};const beforeEnd=sessionViewEnded;sessionViewEnded=function(...args){requestGeneration++;incidents=[];incidentWorks.clear();incidentWork='';incidentCompany='';incidentState='all';incidentQuery=incidentFrom=incidentTo='';incidentFiltersOpen=false;DAILY_REPORTS=[];followDraft=null;followWork='';actions.hidden=true;beforeEnd(...args)};
root.tcQuickCreate=async function(kind){if(!session?.access_token||!nativeReady)return;const id=context(),epoch=sessionEpoch,owner=session?.user?.id||null,generation=++requestGeneration,nav=navigationGeneration;const current=()=>!!owner&&owner===session?.user?.id&&!!session?.access_token&&epoch===sessionEpoch&&generation===requestGeneration&&nav===navigationGeneration;try{if(kind==='task')return openTaskForm(null,id);if(kind==='company')return tcCreateCompany(id);if(kind==='incident')return tcEditIncident(null,id,selectedSection==='incidents'?incidentCompany:null,selectedSection==='gantts'?G2.selected:null);if(kind!=='part'||!current())return;if(selectedSection==='followup'&&root.tcNewDailyReport)return await root.tcNewDailyReport();if(id)followWork=id;return await editDailyReport(null,id||'')}catch(e){if(current())statusMessage(e.message,true)}};
actions.querySelectorAll('button').forEach(b=>b.onclick=()=>tcQuickCreate(b.dataset.create));
root.tcJournalNav=current=>`<nav class="tc-journal-nav" aria-label="Partes e incidencias"><button type="button" class="${current==='partes'?'dark':'light'}" aria-pressed="${current==='partes'}" onclick="tcSwitchJournal('partes')">Partes</button><button type="button" class="${current==='incidencias'?'dark':'light'}" aria-pressed="${current==='incidencias'}" onclick="tcSwitchJournal('incidencias')">Incidencias</button></nav>`;
root.tcSwitchJournal=next=>{
 if(next==='partes'&&selectedSection==='incidents'){followWork=incidentWork;return openFollowup();}
 if(next==='incidencias'&&selectedSection==='followup')return openIncidents(followWork);
};

root.openIncidents=async function(workId=null,companyId=null){
 if(!session?.access_token||!session?.user?.id)return;
 const epoch=sessionEpoch,owner=session.user.id,generation=++requestGeneration;
 incidentWork=workId||'';
 incidentCompany=CONTRACTORS.some(company=>company.id===companyId)?companyId:'';
 mode='incidents';selectSection('incidents');
 const nav=navigationGeneration;
 const current=()=>epoch===sessionEpoch&&owner===session?.user?.id&&!!session?.access_token&&generation===requestGeneration&&nav===navigationGeneration&&mode==='incidents';
 $('eliteSection').textContent='Incidencias';$('title').textContent='Incidencias';
 $('content').innerHTML=`<section class="panel">${root.tcJournalNav('incidencias')}<p role="status">Cargando incidencias…</p></section>`;
 try{
  const companyFilter=incidentCompany?'contractor_id=eq.'+encodeURIComponent(incidentCompany)+'&':'';
  const scope=incidentWork?'work_id=eq.'+encodeURIComponent(incidentWork)+'&':'';
  const rows=await readAll('elite_incidents',companyFilter+scope+'order=incident_date.desc,created_at.desc,id.asc');
  if(!current())return;
  const listed=new Set(rows.map(row=>row.work_id));
  // Preserve the choice of archived works without downloading their incident contents.
  if(incidentWork){
   const archived=NATIVE_WORKS.filter(work=>work.archived_at&&work.id!==incidentWork).map(work=>work.id);
   for(let start=0;start<archived.length;start+=40){
    const ids=archived.slice(start,start+40);
    const matches=await readAll('elite_incidents',companyFilter+'work_id=in.('+ids.map(encodeURIComponent).join(',')+')&order=work_id.asc,id.asc','work_id');
    if(!current())return;
    for(const row of matches)listed.add(row.work_id);
   }
  }
  incidents=rows;incidentWorks=listed;renderIncidents();
 }catch(error){
  if(!current())return;
  $('content').innerHTML=`<section class="panel">${root.tcJournalNav('incidencias')}<p class="err" role="alert">${esc(error.message)}</p><button class="light" id="incRetry">Reintentar</button></section>`;
  $('incRetry').onclick=()=>openIncidents(incidentWork,incidentCompany);
 }
};
root.tcOpenCompanyIncidents=function(companyId){
 if(!CONTRACTORS.some(company=>company.id===companyId))return;
 closeTaskDialog();
 incidentState='all';
 return openIncidents(null,companyId);
};
function incidentExportRows(rows,workNames,companyNames){
 const lines=[['Fecha','Obra','Empresa','Actividad','Descripción','Seguimiento','Estado','Gravedad']];
 for(const row of rows)lines.push([row.incident_date,workNames.get(row.work_id)||(row.work_id?'Obra':'Sin obra'),companyNames.get(row.contractor_id)||'',row.activity_name,row.description,row.followup,STATES[row.status],SEVERITY[row.severity]]);
 return lines.map(row=>row.map(value=>value??null));
}
root.tcBindJournalExport=function({button,menu,pdf,xlsx,container,canExport,data}){
 const setOpen=(open,focus=false)=>{
  menu.hidden=!open;button.setAttribute?.('aria-expanded',String(open));
  if(focus)(open?pdf:button).focus?.();
 };
 button.onclick=()=>{if(canExport())setOpen(menu.hidden,menu.hidden)};
 for(const [item,format] of [[pdf,'pdf'],[xlsx,'xlsx']])item.onclick=()=>{
  if(!canExport())return;
  setOpen(false,true);
  try{root.TCJournalHistoryExport.download({format,...data()})}
  catch(error){statusMessage(error.message||'No se pudo exportar el historial.',true)}
 };
 container?.addEventListener?.('keydown',event=>{
  if(event.key!=='Escape'||menu.hidden||(!menu.contains(event.target)&&event.target!==button))return;
  event.preventDefault();event.stopPropagation();setOpen(false,true);
 });
 container?.addEventListener?.('focusout',event=>{
  if(!menu.hidden&&(menu.contains(event.target)||event.target===button)&&event.relatedTarget&&(!menu.contains(event.relatedTarget)&&event.relatedTarget!==button))setOpen(false);
 });
 container?.addEventListener?.('click',event=>{if(!menu.hidden&&event.target!==button&&!menu.contains(event.target)&&!button.contains(event.target))setOpen(false)});
 return ()=>setOpen(false);
};
function renderIncidents(){
 const owner=session?.user?.id,epoch=sessionEpoch,nav=navigationGeneration;
 const company=CONTRACTORS.find(c=>c.id===incidentCompany);
 const works=NATIVE_WORKS.filter(w=>!w.archived_at||incidentWorks.has(w.id)||w.id===incidentWork);
 const workNames=new Map(works.map(w=>[w.id,w.name]));
 const companyNames=new Map(CONTRACTORS.map(c=>[c.id,c.name]));
 const workTerms=new Map(works.map(w=>[w.id,workSearchTerms(w)]));
 const indexed=incidents.filter(row=>row.user_id===owner&&(!incidentWork||row.work_id===incidentWork)&&(!incidentCompany||row.contractor_id===incidentCompany)).map(row=>({row,entry:tcSearchIndex(row.incident_date,row.description,row.followup,row.activity_name,workTerms.get(row.work_id),companyNames.get(row.contractor_id),STATES[row.status],SEVERITY[row.severity])}));
 const renderRow=i=>{
  const workName=workNames.get(i.work_id)||(i.work_id?'Obra':'Sin obra');
  const details=[!company&&companyNames.get(i.contractor_id),workName,i.activity_name].filter(Boolean).join(' · ');
  const date=root.TCReportHistory?.shortDate(i.incident_date)??workDateLabel(i.incident_date);
  return `<tr data-incident="${esc(i.id)}"><td><time datetime="${esc(i.incident_date)}">${esc(date)}</time></td><td><button class="tc-incident-open" type="button"><b class="tc-incident-preview">${esc(i.description)}</b></button><small>${esc(details)}</small>${i.followup?`<small class="tc-incident-preview">${esc(i.followup)}</small>`:''}</td><td class="tc-journal-incident-state"><b data-state="${esc(i.status)}">${esc(STATES[i.status])}</b><small>${esc(SEVERITY[i.severity])}</small></td></tr>`;
 };
 const table=rows=>`<table class="tc-incident-table"><thead><tr><th scope="col">Fecha</th><th scope="col">Descripción</th><th scope="col">Estado</th></tr></thead><tbody>${rows.map(renderRow).join('')}</tbody></table>`;
 $('content').innerHTML=`<section id="tcIncidentHistory" class="panel tc-journal-history">
  ${root.tcJournalNav('incidencias')}
  ${company?`<div class="tc-journal-company-scope"><b>${esc(company.name)}</b><button type="button" class="light" id="incCompanies">Volver a Empresas</button></div>`:''}
  <div class="tc-tool-sticky">
   <div class="tc-journal-toolbar"><label class="tc-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input type="search" id="incSearch" aria-label="Buscar incidencias" placeholder="Buscar…" value="${esc(incidentQuery)}"></label><button id="incFilter" class="light" type="button" aria-controls="incFilters" aria-expanded="${incidentFiltersOpen}">Filtrar</button><div class="tc-journal-export"><button id="incExport" type="button" class="light" aria-label="Exportar historial" aria-controls="incExportMenu" aria-expanded="false" hidden>Exportar</button><div id="incExportMenu" class="tc-journal-export-menu" hidden><button type="button" id="incExportPdf" class="light">PDF</button><button type="button" id="incExportXlsx" class="light">Excel (.xlsx)</button></div></div></div>
   <div id="incFilters" class="tc-journal-filter-fields" ${incidentFiltersOpen?'':'hidden'}>
    <label>Obra<select id="incWork"><option value="">Todas</option>${works.map(w=>`<option value="${esc(w.id)}" ${incidentWork===w.id?'selected':''}>${esc(w.name)}</option>`).join('')}</select></label>
    <label>Estado<select id="incState">${fieldOptions({all:'Todos',...STATES},incidentState)}</select></label>
    <label>Desde<input id="incFrom" type="date" value="${esc(incidentFrom)}"></label>
    <label>Hasta<input id="incTo" type="date" value="${esc(incidentTo)}"></label>
   </div>
   <p id="incSummary" role="status" class="small tc-journal-status"></p>
  </div>
  <div id="incResults"></div>
 </section>`;
 const results=$('incResults'),summary=$('incSummary'),exportButton=$('incExport');
 const current=()=>!!owner&&epoch===sessionEpoch&&owner===session?.user?.id&&!!session?.access_token&&nav===navigationGeneration&&$('incResults')===results;
 let shown=[];
 function draw(){
  if(!current())return;
  const invalid=incidentFrom&&incidentTo&&incidentFrom>incidentTo;
  const words=journalSearchWords(incidentQuery);
  shown=invalid?[]:indexed.filter(({row,entry})=>(incidentState==='all'||row.status===incidentState)&&(!incidentFrom||row.incident_date>=incidentFrom)&&(!incidentTo||row.incident_date<=incidentTo)&&(!words.length||tcSearchIndexMatches(entry,words))).map(({row})=>row);
  const grouping=!!company&&incidentState==='all',activeRows=grouping?shown.filter(row=>row.status!=='resolved'):shown;
  const resolved=grouping?shown.filter(row=>row.status==='resolved'):[];
  const expanded=results.querySelector('.tc-incident-history')?.open;
  summary.classList.toggle('err',!!invalid);
  summary.textContent=invalid?'La fecha Desde debe ser anterior o igual a Hasta.':shown.length+' '+(shown.length===1?'incidencia':'incidencias');
  exportButton.hidden=!shown.length;
  if(exportButton.hidden)closeExport();
  results.innerHTML=`${activeRows.length?table(activeRows):invalid?'':resolved.length?'<p>Sin incidencias pendientes.</p>':'<p>Sin incidencias para estos filtros.</p>'}
   ${resolved.length?`<details class="tc-incident-history" ${expanded?'open':''}><summary>Historial resuelto (${resolved.length})</summary>${table(resolved)}</details>`:''}`;
  results.querySelectorAll('[data-incident]').forEach(row=>row.onclick=()=>{if(current())return tcEditIncident(row.dataset.incident)});
 }
 $('incFilter').onclick=()=>{
  if(!current())return;
  incidentFiltersOpen=!incidentFiltersOpen;$('incFilters').hidden=!incidentFiltersOpen;$('incFilter').setAttribute('aria-expanded',String(incidentFiltersOpen));closeExport();
 };
 if(company)$('incCompanies').onclick=()=>openContractorDirectory();
 $('incWork').onchange=e=>openIncidents(e.target.value,incidentCompany);
 $('incState').onchange=e=>{if(current()){incidentState=e.target.value;draw()}};
 $('incSearch').oninput=e=>{if(current()){incidentQuery=e.target.value;draw()}};
 $('incFrom').onchange=e=>{if(current()){incidentFrom=e.target.value;draw()}};
 $('incTo').onchange=e=>{if(current()){incidentTo=e.target.value;draw()}};
 const closeExport=root.tcBindJournalExport({button:exportButton,menu:$('incExportMenu'),pdf:$('incExportPdf'),xlsx:$('incExportXlsx'),container:$('tcIncidentHistory'),
  canExport:()=>current()&&!!shown.length&&!exportButton.hidden,
  data:()=>({title:'Historial de incidencias',filename:'TU-CONTROLAS-incidencias-'+planningToday(),rows:incidentExportRows(shown,workNames,companyNames)})});
 draw();
}
root.tcEditIncident=async function(id=null,workId=null,companyId=null,activityId=null){
 if(!session?.access_token||!session?.user?.id)return;
 const listed=id?incidents.find(i=>i.id===id):null;
 if(id&&!listed)return;
 const epoch=sessionEpoch,owner=session.user.id,generation=++requestGeneration,nav=navigationGeneration;
 const current=()=>!!session?.access_token&&owner===session?.user?.id&&epoch===sessionEpoch&&generation===requestGeneration&&nav===navigationGeneration;
 const previousDialog=$('taskDialog');
 let old=null;
 if(id){
  // The list may be open for hours. Start editing from the current revision, not the list copy.
  try{
   const found=await readAll('elite_incidents','id=eq.'+encodeURIComponent(id));
   if(!current()||$('taskDialog')!==previousDialog)return;
   if(found.length!==1||found[0].id!==id||found[0].user_id!==owner||!found[0].updated_at){
    statusMessage('La incidencia ya no está disponible. Actualiza la lista.',true);return;
   }
   old=found[0];
  }catch{
   if(current()&&$('taskDialog')===previousDialog)statusMessage('No se pudo comprobar la incidencia. Vuelve a abrirla.',true);
   return;
  }
 }
 const initialWork=old?old.work_id||'':workId||'';
 const reportsFor=work=>readAll('elite_daily_reports','work_id=eq.'+encodeURIComponent(work)+'&order=report_date.desc,id.asc','id,work_id,report_date');
 let reports=[],reportsUnavailable=false,reportsLoading=false,reportSequence=0;
 const emptyPlanning=work=>({work,plan:null,assignments:[],unavailable:false});
 async function planningFor(work){
  if(!work)return emptyPlanning(work);
  const scope='work_id=eq.'+encodeURIComponent(work), columns='work_id,user_id,activity_id,contractor_id,entry_date,planned_end,unlinked_at';
  try{
   const [plans,assignments]=await Promise.all([
    readAll('elite_work_plans',scope,'work_id,user_id,phases,working_calendar'),
    typeof readActiveAssignments==='function'?readActiveAssignments(scope,columns):Promise.resolve([])
   ]);
   if(!Array.isArray(plans)||plans.length>1||plans.some(row=>row.work_id!==work||row.user_id!==owner||!Array.isArray(row.phases))||
    !Array.isArray(assignments)||assignments.some(row=>row.work_id!==work||row.user_id!==owner))throw Error('Planificación no disponible.');
   return {work,plan:plans[0]??null,assignments:assignments.filter(row=>!row.unlinked_at),unavailable:false};
  }catch{return {...emptyPlanning(work),unavailable:true};}
 }
 const initialPlanning=planningFor(initialWork);
 let planContext=emptyPlanning(initialWork),planningSequence=0,planningLoading=false;

 try{
  if(initialWork)reports=await reportsFor(initialWork);
 }catch(error){
  if(!current()||$('taskDialog')!==previousDialog)return;
  // A report is optional, but never silently remove an existing link.
  if(old?.report_id){statusMessage(error.message,true);return}
  reportsUnavailable=true;
 }
 planContext=await initialPlanning;
 if(!current()||$('taskDialog')!==previousDialog)return;
 const incidentId=old?.id||crypto.randomUUID();
 const d=old||{work_id:workId||null,contractor_id:companyId||null,report_id:null,incident_date:planningToday(),severity:'warning',status:'open',description:'',followup:''};
 const works=NATIVE_WORKS.filter(w=>!w.archived_at||w.id===d.work_id);
 const companies=CONTRACTORS.filter(c=>!c.archived_at||c.id===d.contractor_id);
 const workPlan=work=>planContext.work===work?planContext.plan:null;
 const activities=work=>root.TCDailyActivities?.leaves(workPlan(work))||[];
 function suggestedActivity(work,date,selected=null){
  const explicit=selected&&activities(work).find(activity=>activity.id===selected);
  if(selected)return explicit||null;
  const shared=typeof SHARED_HOLIDAYS==='undefined'?null:SHARED_HOLIDAYS;
  const scheduled=root.TCDailyActivities?.scheduled(workPlan(work),date,shared)||[];
  return scheduled.length===1?scheduled[0]:null;
 }
 function suggestedCompany(work,date,activity){
  if(!work||!activity)return '';
  const day=value=>String(value).slice(0,10);
  const links=planContext.assignments.filter(row=>row.work_id===work&&row.activity_id===activity.id&&
   (!row.entry_date||day(row.entry_date)<=date)&&(!row.planned_end||day(row.planned_end)>=date));
  const candidates=new Set([activity.contractor_id,...links.map(row=>row.contractor_id)].filter(id=>id&&companies.some(c=>c.id===id&&!c.archived_at)));
  return candidates.size===1?[...candidates][0]:'';
 }
 const suggestion=old?null:suggestedActivity(d.work_id,d.incident_date,activityId);
 const initialCompany=d.contractor_id||suggestedCompany(d.work_id,d.incident_date,suggestion);
 function companyOptions(work,date,selected){
  const option=c=>`<option value="${esc(c.id)}" ${c.id===selected?'selected':''}>${esc(c.name)}${c.archived_at?' (inactiva)':''}</option>`;
  const groups=work&&root.tcWorkCompanyGroups?.(work,selected,date,{plan:workPlan(work),assignments:planContext.assignments});
  const options=groups?groups.filter(([,entries])=>entries.length).map(([label,entries])=>`<optgroup label="${label}">${entries.map(option).join('')}</optgroup>`).join(''):companies.map(option).join('');
  return '<option value="">Sin empresa</option>'+options;
 }


 const returnCompany=selectedSection==='incidents'?incidentCompany:'';
 const incidentDialog=dialogForm(`<form id="incForm"><div class="top"><h2>${old?'Editar incidencia':'Nueva incidencia'}</h2><button id="closeTask" aria-label="Cerrar" class="light" type="button">✕</button></div>
  <div class="form-pair"><div><label>Empresa<select id="incCompany">${companyOptions(d.work_id,d.incident_date,initialCompany)}</select></label><button id="incLinkCompany" class="light" type="button" hidden>Vincular a obra</button></div>
  <label>Obra<select id="incFormWork"><option value="">Sin obra</option>${works.map(w=>`<option value="${w.id}" ${w.id===d.work_id?'selected':''}>${esc(w.name)}</option>`).join('')}</select></label></div>
  <div class="form-pair"><label>Fecha<input id="incDate" type="date" min="2000-01-01" max="${planningToday()}" required value="${d.incident_date}"></label>
  <label id="incActivityField">Actividad del Gantt<select id="incActivity"></select></label></div>
  <div class="form-pair"><label>Gravedad<select id="incSeverity">${fieldOptions(SEVERITY,d.severity)}</select></label><label>Estado<select id="incStatus">${fieldOptions(STATES,d.status)}</select></label></div>
  <label>Descripción<textarea id="incDescription" required maxlength="10000">${esc(d.description)}</textarea></label>
  <label>Seguimiento<textarea id="incFollowup" maxlength="10000">${esc(d.followup)}</textarea></label>
  <label id="incReportField">Parte vinculado · opcional<select id="incReport"></select></label>
  ${d.legacy_index?'<p class="small">Procede de un parte anterior. Su registro original se conserva.</p>':''}
  <p id="incPlanningStatus" class="small" role="status"></p><div id="incError" role="status" class="status err"></div><button id="incSave" class="dark">Guardar incidencia</button></form>`);
 const form=$('incForm'),active=()=>current()&&$('incForm')===form;
 const linkButton=$('incLinkCompany'),companyField=$('incCompany'),workField=$('incFormWork'),save=$('incSave'),error=$('incError');
 let incidentEdited=false,incidentSaving=false,outsidePress=false;
 form.addEventListener('input',()=>{incidentEdited=true});
 form.addEventListener('change',()=>{incidentEdited=true});
 const leaveIncident=()=>{
  if(!active()||incidentSaving)return;
  if(incidentEdited&&!confirm('¿Descartar los cambios de la incidencia?'))return;
  closeTaskDialog();
 };
 incidentDialog.querySelector('#closeTask').onclick=leaveIncident;
 incidentDialog.addEventListener('cancel',event=>{
  event.preventDefault();
  event.stopImmediatePropagation();
  leaveIncident();
 },true);
 const outsideIncident=event=>{
  const bounds=incidentDialog.getBoundingClientRect();
  return event.target===incidentDialog&&(event.clientX<bounds.left||event.clientX>bounds.right||
    event.clientY<bounds.top||event.clientY>bounds.bottom);
 };
 incidentDialog.addEventListener('pointerdown',event=>{outsidePress=outsideIncident(event)});
 incidentDialog.addEventListener('click',event=>{
  const outside=outsidePress&&outsideIncident(event);
  outsidePress=false;
  if(outside)leaveIncident();
 });
 const canLink=()=>!reportsLoading&&!planningLoading&&!planContext.unavailable&&!save.disabled&&
  works.some(w=>w.id===workField.value&&w.user_id===owner&&!w.archived_at)&&
  companies.some(c=>c.id===companyField.value&&c.user_id===owner&&!c.archived_at)&&
  !planContext.assignments.some(r=>r.work_id===workField.value&&r.contractor_id===companyField.value);
 const refreshLink=()=>{linkButton.hidden=!canLink()};
 linkButton.onclick=()=>{
  if(!active()||!canLink())return;
  const work=workField.value,company=companyField.value;
  const guard=()=>current()&&!save.disabled&&workField.value===work&&companyField.value===company;
  if(!root.tcConfirmGeneralCompanyLink(work,company,{guard,returnLabel:'Volver a la incidencia',onReturn:linked=>{
   if(!guard()||$('taskDialog'))return;
   // Restore the original form and selections; linking does not save the incident.
   document.body.appendChild(incidentDialog);
   incidentDialog.showModal();
   if(linked){
    const confirmed=WORK_CONTRACTORS.find(row=>row.work_id===work&&row.contractor_id===company&&!row.unlinked_at);
    if(confirmed&&!planContext.assignments.some(row=>row.work_id===work&&row.contractor_id===company))planContext.assignments.push(confirmed);
    companyField.innerHTML=companyOptions(work,$('incDate').value,company);
    companyField.value=company;
    statusMessage('Empresa vinculada. La incidencia sigue sin guardar.');
   }
   refreshLink();
   companyField.focus();
  }}))error.textContent='No se pudo abrir la vinculación de la empresa.';
 };
 function reportOptions(value){
  const work=$('incFormWork').value;
  $('incReportField').hidden=!work;
  const report=$('incReport');
  report.disabled=reportsLoading||reportsUnavailable;
  if(reportsLoading){report.innerHTML='<option value="">Cargando partes…</option>';return}
  if(reportsUnavailable){report.innerHTML='<option value="">No se pudieron cargar los partes</option>';return}
  report.innerHTML='<option value="">Sin parte vinculado</option>'+reports.filter(r=>r.work_id===work).map(r=>`<option value="${r.id}" ${r.id===value?'selected':''}>${workDateLabel(r.report_date)}</option>`).join('');
 }
 async function loadReportOptions(){
  const work=$('incFormWork').value,sequence=++reportSequence;
  const sameWork=()=>active()&&sequence===reportSequence&&$('incFormWork').value===work;
  reports=[];reportsUnavailable=false;reportsLoading=!!work;reportOptions(null);refreshLink();
  if(!work)return;
  try{
   const rows=await reportsFor(work);
   if(!sameWork())return;
   reports=rows;
  }catch(error){if(!sameWork())return;reportsUnavailable=true;}
  if(sameWork()){
   reportsLoading=false;
   reportOptions(work===old?.work_id?old.report_id:null);
   refreshLink();
  }
 }
 function activityOptions(selected){
  const work=$('incFormWork').value;
  const options=activities(work);
  const historical=old?.work_id===work&&old.activity_id&&!options.some(activity=>activity.id===old.activity_id);
  const historicalOption=historical?`<option value="${esc(old.activity_id)}">${esc(old.activity_name)} (histórica)</option>`:'';
  $('incActivityField').hidden=!options.length&&!historical;
  $('incActivity').innerHTML='<option value="">Sin actividad</option>'+options.map(activity=>`<option value="${esc(activity.id)}">${esc(activity.name)}</option>`).join('')+historicalOption;
  $('incActivity').value=selected||'';
 }
 reportOptions(d.report_id);
 activityOptions(old?.activity_id||suggestion?.id);
 refreshLink();
 let activityChosen=!!activityId&&activityId===suggestion?.id,companyChosen=!!old||!!d.contractor_id;
 function refreshCompanyOptions(activity){
  const field=$('incCompany'),work=$('incFormWork').value,date=$('incDate').value;
  const company=companyChosen?field.value:suggestedCompany(work,date,activity);
  field.innerHTML=companyOptions(work,date,company);
  field.value=company||'';
  refreshLink();
 }
 const chosenActivity=()=>activities($('incFormWork').value).find(activity=>activity.id===$('incActivity').value);
 const planningStatus=()=>{const el=$('incPlanningStatus');el.textContent=planningLoading?'Consultando planificación…':planContext.unavailable?'No se pudo consultar la planificación. Puedes registrar la incidencia sin actividad.':'';if(el.dataset)el.dataset.state=planningLoading?'loading':planContext.unavailable?'unavailable':'ready';};
 planningStatus();
 async function refreshPlanning(){
  const work=$('incFormWork').value,date=$('incDate').value,ticket=++planningSequence;
  const unchanged=()=>active()&&ticket===planningSequence&&$('incFormWork').value===work&&$('incDate').value===date;
  planContext=emptyPlanning(work);planningLoading=!!work;planningStatus();
  activityOptions(work===old?.work_id?old.activity_id:null);
  $('incActivity').disabled=planningLoading;save.disabled=planningLoading;
  refreshCompanyOptions(null);
  const context=await planningFor(work);
  if(!unchanged())return;
  planContext=context;planningLoading=false;planningStatus();$('incActivity').disabled=false;save.disabled=false;
  const candidate=old?null:suggestedActivity(work,date);
  activityOptions(candidate?.id||(work===old?.work_id?old.activity_id:null));
  refreshCompanyOptions(candidate);
 }
 $('incCompany').onchange=()=>{companyChosen=true;refreshLink();};
 $('incFormWork').onchange=()=>{
  activityChosen=false;
  void loadReportOptions();
  void refreshPlanning();
 };
 $('incActivity').onchange=()=>{
  if(planningLoading)return;
  activityChosen=true;
  refreshCompanyOptions(chosenActivity());
 };
 $('incDate').onchange=()=>{
  if(!planningLoading&&(old||activityChosen)){refreshCompanyOptions(chosenActivity());return;}
  void refreshPlanning();
 };
 const incidentDraft=()=>({work_id:$('incFormWork').value||null,contractor_id:$('incCompany').value||null,activity_id:$('incActivity').value||null,report_id:$('incReport').value||null,incident_date:$('incDate').value,severity:$('incSeverity').value,status:$('incStatus').value,description:$('incDescription').value.trim(),followup:$('incFollowup').value});
 const sameIncident=(row,data)=>Object.keys(data).every(key=>(row[key]??null)===(data[key]??null));
 let pendingIncident=null;
 async function checkIncident(data){
  let rows;
  try{rows=await readAll('elite_incidents','id=eq.'+encodeURIComponent(incidentId));}
  catch{throw Error('No se pudo confirmar el guardado. Reintenta para comprobarlo; se conserva el borrador.')}
  if(!active())return null;
  if(!rows.length&&!old)return null;
  const row=rows[0];
  if(rows.length!==1||row.id!==incidentId||row.user_id!==owner||!row.updated_at)
   throw Error('No se pudo comprobar la incidencia. Actualiza la lista.');
  if(old&&row.updated_at===old.updated_at)return null;
  if(!sameIncident(row,data))throw Error('La incidencia guardada tiene datos distintos. Actualiza antes de continuar.');
  return row;
 }
 form.onsubmit=async e=>{
  e.preventDefault();
  if($('incSave').disabled||!active())return;
  const data=incidentDraft();
  const error=$('incError');
  if(!data.description){error.textContent='Escribe una descripción.';return}
  if(planningLoading){error.textContent='Espera a que se compruebe la planificación.';return;}
  const date=new Date(data.incident_date+'T00:00:00Z');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(data.incident_date)||!Number.isFinite(date.getTime())||date.toISOString().slice(0,10)!==data.incident_date||data.incident_date<'2000-01-01'||data.incident_date>planningToday()||!Object.hasOwn(SEVERITY,data.severity)||!Object.hasOwn(STATES,data.status)){
   error.textContent='Revisa la fecha, gravedad y estado de la incidencia.';return;
  }
  if(!data.work_id&&!data.contractor_id){error.textContent='Selecciona una empresa o una obra.';return}
  if(data.work_id&&!works.some(w=>w.id===data.work_id)){error.textContent='Selecciona una obra disponible.';return}
  if(data.contractor_id&&!companies.some(c=>c.id===data.contractor_id)){error.textContent='Selecciona una empresa del registro.';return}
  if(old?.report_id&&data.work_id===old.work_id&&(reportsLoading||reportsUnavailable)){
   error.textContent='No se pudo comprobar el parte vinculado. Reabre la incidencia antes de guardar.';return;
  }
  if(data.report_id&&!reports.some(r=>r.id===data.report_id&&r.work_id===data.work_id)){
   error.textContent='El parte vinculado no pertenece a esta obra. Actualiza la selección.';return;
  }
  incidentSaving=true;save.disabled=true;refreshLink();
  try{
   let confirmed=null;
   if(pendingIncident){
    confirmed=await checkIncident(pendingIncident);if(!active())return;
    if(!sameIncident(data,pendingIncident))throw Error(confirmed?'La revisión anterior se guardó. Reabre la incidencia antes de guardar otros cambios.':'Comprueba el guardado anterior antes de enviar cambios distintos.');
   }
   if(!confirmed){
    const filter=old?'?id=eq.'+encodeURIComponent(old.id)+'&updated_at=eq.'+encodeURIComponent(old.updated_at):'';
    pendingIncident=data;
    let saved,interrupted=false;
    try{saved=await eliteRequest('/rest/v1/elite_incidents'+filter,{method:old?'PATCH':'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(old?data:{...data,id:incidentId})});}
    catch(failure){
     if(!active())return;
     if(!(failure instanceof TypeError)&&failure?.status!==408&&!(failure?.status>=500)&&failure?.message!=='Respuesta no válida del servidor'){
      pendingIncident=null;throw failure;
     }
     interrupted=true;
    }
    if(!active())return;
    if(!interrupted&&(saved?.length!==1||saved[0].id!==incidentId)){
     pendingIncident=null;throw Error('La incidencia cambió en otro dispositivo. Actualiza antes de guardar.');
    }
    confirmed=await checkIncident(data);if(!active())return;
    if(!confirmed)throw Error('No se pudo confirmar el guardado. Reintenta para comprobarlo; se conserva el borrador.');
   }
   if(!sameIncident(incidentDraft(),data))throw Error('La revisión anterior se guardó. Reabre la incidencia antes de guardar otros cambios.');
   pendingIncident=null;
   closeTaskDialog();
   incidentState='all';
   await openIncidents(returnCompany?null:data.work_id,returnCompany);
  }catch(failure){if(active()){error.textContent=failure.message;save.disabled=false;refreshLink()}}
  finally{incidentSaving=false}
 };
};
async function loadCompanyIncidents(companies){
 if(!companies.length)return [];
 const ids=companies.map(encodeURIComponent).join(',');
 return readAll('elite_incidents','contractor_id=in.('+ids+')&order=incident_date.desc,id.asc','id,contractor_id,incident_date,updated_at,description,work_id,status');
}
function workingOverlap(from,to,a,b){
 const C=root.TCWorkCalendar;
 if(!a||!b||!C)return {from,to};
 try{
  const lo=C.day(from),hi=C.day(to);
  if(hi-lo>3660)return {from,to};
  const ranges=[];
  let run=null;
  for(let n=lo;n<=hi;n++){
   const date=C.date(n);
   if(!C.working(date,a)||!C.working(date,b)){run=null;continue;}
   if(run)run[1]=date;
   else {run=[date,date];ranges.push(run);}
  }
  return ranges.length?{from:ranges[0][0],to:ranges.at(-1)[1],calendarKey:JSON.stringify(ranges)}:null;
 }catch{return {from,to};}
}
function resourceOverlaps(rows,{id,work,activity,concept,from,to}={},calendarFor=()=>null){
 const date=value=>String(value||'').slice(0,10);
 from=date(from);to=date(to)||from;
 if(!concept||!from||from>to)return [];
 const ownCalendar=work&&activity?calendarFor(work,activity):null;
 return rows.flatMap(row=>{
  // An indicated start without an end proves only the date of entry.
  const start=date(row.entry_date),end=date(row.planned_end)||start;
  if(row.id===id||row.concept_id!==concept||!start||start>end||start>to||end<from)return [];
  const otherCalendar=ownCalendar&&row.activity_id?calendarFor(row.work_id,row.activity_id):null;
  const overlap=workingOverlap(start>from?start:from,end<to?end:to,ownCalendar,otherCalendar);
  return overlap?[{id:row.id,updated_at:row.updated_at,work_id:row.work_id,activity_name:row.activity_name,...overlap}]:[];
 }).sort((a,b)=>a.from.localeCompare(b.from)||a.id.localeCompare(b.id));
}
root.tcResourceOverlaps=resourceOverlaps;
function overlapDatesHTML(overlap){
 const ranges=overlap.calendarKey?JSON.parse(overlap.calendarKey):[[overlap.from,overlap.to]];
 const time=date=>`<time datetime="${esc(date)}">${esc(workDateLabel(date))}</time>`;
 const period=([from,to])=>from===to?time(from):time(from)+' → '+time(to);
 const name=overlap.calendarKey?'Días laborables coincidentes':'Coincidencia por fechas';
 if(ranges.length<=3)return `<span data-tc-overlap-dates aria-label="${name}">${ranges.map(period).join(' · ')}</span>`;
 const days=ranges.map(([from,to])=>from===to?1:root.TCWorkCalendar.day(to)-root.TCWorkCalendar.day(from)+1).reduce((a,b)=>a+b,0);
 return `<details data-tc-overlap-dates><summary>${days} días laborables coincidentes</summary><ul>${ranges.map(range=>'<li>'+period(range)+'</li>').join('')}</ul></details>`;
}
async function currentResourceCalendars(works,owner,read,current){
 const availability=new Map();
 if(!owner||!works.length||!root.TCHolidays?.compose||!current())return availability;
 try{
  const base=await read('elite_holiday_calendars','user_id=eq.'+encodeURIComponent(owner),'user_id,revision,exceptions');
  if(base.length>1||base.some(row=>row.user_id!==owner||!Array.isArray(row.exceptions)))throw Error();
  for(let offset=0;offset<works.length;offset+=40){
   if(!current())return new Map();
   const ids=works.slice(offset,offset+40),group=new Set(ids);
   const plans=await read('elite_work_plans','work_id=in.('+ids.map(encodeURIComponent).join(',')+')&order=work_id.asc','work_id,user_id,working_calendar,phases');
   for(const plan of plans){
    if(!group.has(plan.work_id)||plan.user_id!==owner||availability.has(plan.work_id)||!Array.isArray(plan.phases))throw Error();
    if(!plan.working_calendar)continue;
    availability.set(plan.work_id,{calendar:root.TCHolidays.compose(plan.working_calendar,base[0]||null),activities:new Set(plan.phases.map(row=>row.id))});
   }
  }
  return availability;
 }catch{return new Map()}
}
async function currentResourceWorks(ids,owner,read,current){
 const works=new Map();
 if(!owner||!current())return works;
 try{
  for(let offset=0;offset<ids.length;offset+=40){
   if(!current())return new Map();
   const batch=ids.slice(offset,offset+40),scope=new Set(batch);
   const rows=await read('elite_works','id=in.('+batch.map(encodeURIComponent).join(',')+')&user_id=eq.'+encodeURIComponent(owner)+'&order=id.asc','id,user_id,name,archived_at');
   for(const work of rows){
    if(!scope.has(work.id)||work.user_id!==owner||works.has(work.id)||!Object.hasOwn(work,'archived_at'))throw Error();
    works.set(work.id,work);
   }
  }
  return works;
 }catch{return new Map()}
}
async function assignmentOverlaps(company,resource){
 if(!resource?.concept||!resource.from||resource.to&&resource.from>resource.to)return [];
 const owner=session?.user?.id,epoch=sessionEpoch;
 const rows=await readActiveAssignments('contractor_id=eq.'+encodeURIComponent(company),'id,work_id,activity_id,activity_name,concept_id,entry_date,planned_end,planned_quantity,concept_unit');
 const current=()=>epoch===sessionEpoch&&owner===session?.user?.id;
 if(!current())return [];
 const initial=resourceOverlaps(rows,resource);
 if(!initial.length)return [];
 const ids=[...new Set(initial.map(row=>row.work_id))].filter(id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id));
 const freshWorks=await currentResourceWorks(ids,owner,readAll,current);
 if(!current())return [];
 // An incomplete work list is not proof that the reservation was retired.
 const attached=rows.filter(row=>!freshWorks.get(row.work_id)?.archived_at),byId=new Map(attached.map(row=>[row.id,row]));
 const withBooking=items=>items.map(row=>{
  const booking=byId.get(row.id);
  const date=value=>value?String(value).slice(0,10):null;
  // Only reservation fields affect confirmation, not a note or an unrelated edit on that row.
  const bookingKey=[booking.work_id,booking.activity_id??null,booking.concept_id,booking.concept_unit??null,
   date(booking.entry_date),date(booking.planned_end),booking.planned_quantity==null?null:String(Number(booking.planned_quantity))];
  return {...row,workName:freshWorks.get(row.work_id)?.name,bookingKey};
 });
 const dates=resourceOverlaps(attached,resource);
 const candidates=dates.flatMap(row=>{const booking=byId.get(row.id);return booking?.activity_id?[booking.work_id]:[]});
 if(!resource.activity||!candidates.length)return withBooking(dates);
 const scoped=[...new Set([resource.work,...candidates])],fresh=await currentResourceCalendars(scoped,owner,readAll,current);
 const calendarFor=(work,activity)=>{
  const checked=fresh.get(work);
  return checked?.activities.has(activity)?checked.calendar:null;
 };
 // When the server calendar cannot be verified, keep the possible conflict by dates.
 return current()?withBooking(resourceOverlaps(attached,resource,calendarFor)):[];
}
async function assignmentReview(company,target,rows,overlaps=[]){
 if(!rows.length&&!overlaps.length)return null;
 const parts=[company,target,rows.map(row=>[row.id,row.updated_at])];
 if(overlaps.length)parts.push(overlaps.map(row=>[row.id,row.bookingKey,row.from,row.to,...(row.calendarKey?[row.calendarKey]:[])]));
 const bytes=new TextEncoder().encode(JSON.stringify(parts));
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 const fingerprint=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
 return {count:rows.length,fingerprint,company_id:company,reviewed_at:new Date().toISOString(),...(overlaps.length?{availability_count:overlaps.length}:{})};
}
function assignmentIncidentList(rows){
 const list=records=>records.map(row=>{
  const work=NATIVE_WORKS.find(w=>w.id===row.work_id)?.name;
  const details=[workDateLabel(row.incident_date),work,STATES[row.status]].filter(Boolean).join(' · ');
  return `<li><small>${esc(details)}</small><span>${esc(row.description)}</span></li>`;
 }).join('');
 const pending=rows.filter(row=>row.status!=='resolved'),resolved=rows.filter(row=>row.status==='resolved');
 return `${pending.length?`<ul>${list(pending.slice(0,3))}</ul>`:''}
  ${pending.length>3?`<details><summary>Ver las ${pending.length-3} incidencias pendientes restantes</summary><ul>${list(pending.slice(3))}</ul></details>`:''}
  ${resolved.length?`<details><summary>Historial resuelto (${resolved.length})</summary><ul>${list(resolved)}</ul></details>`:''}`;
}
function assignmentScheduleKey(row){
 return JSON.stringify([row?.contractor_id||null,row?.start||null,row?.end||null]);
}
function assignmentScheduleChanged(before,after){
 const company=after?.contractor_id||null;
 return company?(assignmentScheduleKey(before)!==assignmentScheduleKey(after)):!!before?.contractor_id;
}
root.tcAssignmentScheduleChanged=assignmentScheduleChanged;
root.tcAssignmentScheduleTarget=(work,row)=>JSON.stringify([work,row.id,row.start||null,row.end||null]);
function changedPlanAssignments(payload,previous){
 const original=new Map(previous.map(row=>[row.id,row]));
 return payload.new_phases.filter(row=>assignmentScheduleChanged(original.get(row.id),row));
}
root.tcPlanAssignmentReview=async function(payload,previous){
 const changed=changedPlanAssignments(payload,previous);
 const companyIds=[...new Set(changed.map(row=>row.contractor_id).filter(Boolean))];
 const rows=await loadCompanyIncidents(companyIds);
 const incidentGroups=companyIds.map(company=>({company,name:CONTRACTORS.find(c=>c.id===company)?.name||'Empresa',rows:rows.filter(row=>row.contractor_id===company)})).filter(group=>group.rows.length);
 const incidentsByCompany=new Map(incidentGroups.map(group=>[group.company,group.rows]));
 const changes=await Promise.all(changed.map(async row=>({id:row.id,review:await assignmentReview(row.contractor_id,root.tcAssignmentScheduleTarget(payload.target_work,row),incidentsByCompany.get(row.contractor_id)||[])})));
 return {incidentGroups,changes,signature:JSON.stringify(changes.map(({id,review})=>[id,review?.fingerprint||null]))};
};
root.tcPrepareGanttIncidentContext=async function(payload,previous,current){
 const changes=changedPlanAssignments(payload,previous);
 const ids=[...new Set(changes.map(row=>row.contractor_id).filter(Boolean))].sort();
 if(!ids.length)return null;
 const name='tc_gantt_incident_review_context';
 const read=async()=>{
  try{
   const v=await eliteRequest('/rest/v1/rpc/'+name,{method:'POST',
    body:JSON.stringify({target_work:payload.target_work,target_companies:ids})});
   if(typeof v!=='string'||!/^[a-f0-9]{64}$/.test(v))throw Error('No se pudo comprobar la revisión de la planificación.');
   return v;
  }catch(error){
   if(error?.status===404&&error.code==='PGRST202'&&error.message.includes('public.'+name))return null;
   throw error;
  }
 };
 const context=await read();
 if(!current())return false;
 if(context===null)return null;
 const review=await root.tcPlanAssignmentReview(payload,previous);
 if(!current())return false;
 const byId=new Map(changes.map(row=>[row.id,row]));
 const needsReview=review.changes.some(change=>change.review&&byId.get(change.id)?.company_incident_review?.fingerprint!==change.review.fingerprint);
 if(needsReview){
  if(!await root.TCGanttOverlapSave.ask([],payload,'gantt',review.incidentGroups)||!current())return false;
 }
 if(await read()!==context)throw Error('Las incidencias de la planificación cambiaron. Revisa antes de guardar.');
 if(!current())return false;
 for(const {id,review:confirmed} of review.changes){
  const row=byId.get(id);
  if(confirmed)row.company_incident_review=confirmed;
  else delete row.company_incident_review;
 }
 return context;
};
// Confirm the exact original write after a response is lost. No second write
// is sent unless the stable ID has been checked and is absent or at its original revision.
root.tcNewAssignmentSaver=function({current,read,write,previous=null,onConfirmed=()=>{}}){
 let pending=false;
 const identity=['id','work_id','contractor_id','concept_id','activity_id'];
 const textFields=['name','scope','kind','notes'];
 const dates=['entry_date','planned_end'];
 const date=value=>value?String(value).slice(0,10):null;
 const quantity=value=>value==null||value===''?null:Number(value);
 function matches(row,requested){
  return !row.unlinked_at&&identity.every(key=>(row[key]??null)===(requested[key]??null))&&
   textFields.every(key=>String(row[key]??'')===String(requested[key]??''))&&
   dates.every(key=>date(row[key])===date(requested[key]))&&quantity(row.planned_quantity)===quantity(requested.planned_quantity);
 }
 function checked(rows,requested){
  if(!Array.isArray(rows))throw Error('No se pudo confirmar la asignación. Reintenta.');
  if(!rows.length){
   if(previous)throw Error('La asignación ya no está disponible. Vuelve a abrir la lista.');
   return false;
  }
  if(rows.length===1){
   const row=rows[0];
   if(previous&&row.id===previous.id&&row.work_id===previous.work_id&&!row.unlinked_at&&row.updated_at===previous.updated_at)return false;
   if(matches(row,requested)&&(!previous||typeof row.updated_at==='string'&&row.updated_at!==previous.updated_at))return true;
  }
  throw Error('La asignación ya se guardó con datos distintos. Vuelve a abrirla antes de cambiarla.');
 }
 return async requested=>{
  if(!current())return false;
  if(pending){
   const rows=await read(requested);if(!current())return false;
   if(checked(rows,requested)){onConfirmed(rows[0]);return true;}
  }
  try{
   const result=await write(requested);
   if(!current()||result===false)return false;
   if(result?.length===1&&result[0].id===requested.id){onConfirmed(result[0]);return true;}
   throw Error('No se pudo confirmar la asignación. Reintenta.');
  }catch(error){
   if(!current())return false;
   if(error?.status!=null&&error.status<500&&error.status!==408&&error.status!==409)throw error;
   pending=true;
   let rows;try{rows=await read(requested)}catch{if(!current())return false;throw error}
   if(!current())return false;
   if(checked(rows,requested)){onConfirmed(rows[0]);return true;}
   throw error;
  }
 };
};
root.tcAssignmentIncidentList=assignmentIncidentList;
async function assignmentReviewContext(data){
 const name='tc_assignment_review_context',fields={
  target_work:data.work_id,target_company:data.contractor_id,target_assignment:data.id,
  target_activity:data.activity_id??null,target_concept:data.concept_id??null,
  target_start:data.entry_date??null,target_end:data.planned_end??null
 };
 try{
  const result=await eliteRequest('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(fields)});
  if(typeof result!=='string'||!/^[a-f0-9]{64}$/.test(result))throw Error('No se pudo comprobar la revisión de la asignación.');
  return result;
 }catch(error){
  if(error?.status===404&&error.code==='PGRST202'&&error.message.includes('public.'+name))return null;
  throw error;
 }
}
root.tcReviewedAssignment=async function(data,review,current){
 if(!current())return {ok:false};
 const starting=await assignmentReviewContext(data);
 if(!current())return {ok:false};
 const shown=await review();
 if(!shown?.ok||!current())return {ok:false};
 if(starting===null)return shown;
 const latest=await assignmentReviewContext(data);
 if(!current())return {ok:false};
 if(latest!==starting)throw Error('La disponibilidad o las incidencias cambiaron. Revisa antes de guardar.');
 return {ok:true,review:{...(shown.review??{}),context_v1:latest}};
};
root.tcWriteReviewedAssignment=function(data,review,legacy,expectedUpdatedAt=null){
 if(!review?.context_v1)return legacy();
 // Never fall back after reading a supported server context. This includes a rollback
 // between the final check and the write from an older tab.
 return eliteRequest('/rest/v1/rpc/tc_save_assignment_reviewed',{method:'POST',
  body:JSON.stringify({record_input:{...data,incident_review:review},expected_updated_at:expectedUpdatedAt})});
};
root.tcCompanyAssignmentNotice=function(select,originalCompany,{target=()=>'',related=[],changed=()=>false,resource=()=>null,panelParent=null}={}){
 const panel=document.createElement('section');
 panel.className='tc-assignment-incidents';
 panel.hidden=true;
 panel.setAttribute('aria-live','polite');
 if(panelParent)panelParent.prepend(panel);else select.closest('label').after(panel);
 const owner=session?.user?.id,epoch=sessionEpoch;
 let generation=0,displayed=null;
 const live=()=>!!owner&&session?.user?.id===owner&&!!session?.access_token&&sessionEpoch===epoch&&select.isConnected;
 const isNew=()=>!!select.value&&(select.value!==originalCompany||changed());
 // Rates are displayed for reference, never entered in the assignment.
 const form=select.closest('form'),quantity=form?.querySelector('#controlQuantity');
 if(quantity&&typeof root.tcCompanyRateAt==='function'){
  const output=document.createElement('p');output.className='small';output.dataset.assignmentTariff='';output.hidden=true;
  quantity.closest('label').after(output);
  const fmt=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4});
  const refreshRate=()=>{
   if(!live())return;
   const source=resource(),company=CONTRACTORS.find(c=>c.id===select.value&&c.user_id===owner&&!c.archived_at);
   const item=company?.catalog?.find(i=>i.id===source?.concept&&i.active),rate=item&&root.tcCompanyRateAt(item,source?.from||planningToday());
   output.hidden=!rate;
   if(!rate){output.textContent='';return;}
   const sum=quantity.valueAsNumber*rate.price;
   output.textContent=fmt.format(rate.price)+' / '+item.unit+(Number.isFinite(sum)&&sum>=0&&sum<=1e10?' · Estimado: '+fmt.format(Math.round((sum+Number.EPSILON)*100)/100):'');
  };
  for(const field of new Set([select,...related,quantity]))if(field){field.addEventListener('change',refreshRate);field.addEventListener('input',refreshRate);}
  refreshRate();
 }
 async function refresh(){
  const request=++generation,company=select.value,assignment=target();
  if(!live())return;
  if(!isNew()){displayed=null;panel.hidden=true;return {count:0}}
  const current=()=>live()&&request===generation&&company===select.value&&assignment===target();
  try{
   const [rows,overlaps]=await Promise.all([loadCompanyIncidents([company]),assignmentOverlaps(company,resource())]);
   if(!current())return;
   if(!rows.length&&!overlaps.length){panel.hidden=true;displayed=null;return {count:0}}
   const review=await assignmentReview(company,assignment,rows,overlaps);
   if(!current())return;
   if(displayed!==review.fingerprint){
    const resolvedOnly=rows.every(row=>row.status==='resolved');
    panel.classList.toggle('tc-assignment-history',resolvedOnly&&!overlaps.length);
    const incidents=rows.length?`<strong>${resolvedOnly?'Antecedentes resueltos':'Incidencias detectadas'} (${rows.length})</strong>${assignmentIncidentList(rows)}`:'';
    const availability=overlaps.length?`<strong>Posible conflicto de disponibilidad</strong><ul>${overlaps.map(row=>{
     const work=row.workName||NATIVE_WORKS.find(item=>item.id===row.work_id)?.name||'Otra obra';
     return `<li>${esc([work,row.activity_name].filter(Boolean).join(' · '))} <div>${overlapDatesHTML(row)}</div></li>`;
    }).join('')}</ul><p class="small">El mismo recurso coincide en estas fechas. Confirma la disponibilidad con la empresa.</p>`:'';
    panel.innerHTML=`${incidents}${availability}`;
   }
   displayed=review.fingerprint;panel.hidden=false;
   return review;
  }catch(error){
   if(!current())return;
   displayed=null;panel.hidden=false;
   panel.textContent='No se pudieron comprobar los avisos. Pulsa Guardar para reintentar.';
  }
 }
 for(const field of [select,...related])field?.addEventListener('change',()=>{displayed=null;panel.hidden=true;void refresh()});
 void refresh();
 return async function reviewBeforeSave(){
  if(!isNew())return {ok:true,review:null};
  const seen=displayed;
  const result=await refresh();
  if(!result||result.fingerprint&&seen!==result.fingerprint)return {ok:false};
  return {ok:true,review:result.fingerprint?result:null};
 };
};
// Creating a general link from another form is a separate, explicit operation.
async function generalLinkId(owner,work,company,previous){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(['tc-general-link-v1',owner,work,company,previous.slice().sort()]))));
 bytes[6]=(bytes[6]&15)|128;bytes[8]=(bytes[8]&63)|128;
 const hex=[...bytes.slice(0,16)].map(x=>x.toString(16).padStart(2,'0')).join('');
 return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
root.tcConfirmGeneralCompanyLink=function(workId,companyId,{guard=()=>true,onReturn=()=>{},returnLabel='Volver al parte'}={}){
 const owner=session?.user?.id,epoch=sessionEpoch;
 const work=NATIVE_WORKS.find(w=>w.id===workId&&w.user_id===owner&&!w.archived_at);
 const company=CONTRACTORS.find(c=>c.id===companyId&&c.user_id===owner&&!c.archived_at);
 if(!owner||!work||!company||!guard())return false;
 const dialog=dialogForm(`<form id="tcGeneralCompanyLink"><div class="top"><h2>Vincular empresa a obra</h2><button id="closeTask" type="button" class="light">${esc(returnLabel)}</button></div><p>${esc(company.name)} · ${esc(work.name)}</p><label hidden><input type="hidden" id="tcGeneralCompany" value="${esc(company.id)}"></label><p class="status err" role="status" id="tcGeneralLinkError"></p><button class="dark" type="submit" id="tcGeneralLinkSave">Vincular a obra</button></form>`);
 const form=dialog.querySelector('form'),save=form.querySelector('#tcGeneralLinkSave'),error=form.querySelector('#tcGeneralLinkError');
 const live=()=>guard()&&owner===session?.user?.id&&epoch===sessionEpoch&&dialog.isConnected&&dialog===document.getElementById('taskDialog');
 const leave=()=>{if(live()&&!save.disabled){closeTaskDialog();onReturn()}};
 dialog.querySelector('#closeTask').onclick=leave;
 dialog.addEventListener('cancel',e=>{e.preventDefault();e.stopImmediatePropagation();leave()},true);
 const key='work_id=eq.'+encodeURIComponent(work.id)+'&contractor_id=eq.'+encodeURIComponent(company.id);
 const scopeRow=r=>r?.user_id===owner&&r.work_id===work.id&&r.contractor_id===company.id;
 const remember=row=>{
  if(live()&&scopeRow(row)&&!row.unlinked_at)
   WORK_CONTRACTORS=WORK_CONTRACTORS.filter(r=>r.id!==row.id).concat(row);
 };
 const review=root.tcCompanyAssignmentNotice(form.querySelector('#tcGeneralCompany'),null,{target:()=>JSON.stringify([work.id,null,null,null,null,null]),resource:()=>({work:work.id})});
 const saver=root.tcNewAssignmentSaver({
  current:live,onConfirmed:remember,
  read:async data=>{
   const rows=await readAll('elite_work_contractors','id=eq.'+encodeURIComponent(data.id)+'&'+key);
   if(rows.some(r=>!scopeRow(r)))throw Error('No se pudo confirmar la empresa vinculada.');
   return rows;
  },
  write:async data=>{
   const checked=await root.tcReviewedAssignment(data,review,live);
   if(!checked.ok||!live())return false;
   const rows=await root.tcWriteReviewedAssignment(data,checked.review,()=>eliteRequest('/rest/v1/elite_work_contractors',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({...data,incident_review:checked.review})}));
   if(!Array.isArray(rows)||rows.length!==1||!scopeRow(rows[0])||rows[0].unlinked_at)throw Error('No se pudo confirmar la empresa vinculada.');
   return rows;
  }
 });
 form.onsubmit=async e=>{
  e.preventDefault();if(!live()||save.disabled)return;
  save.disabled=true;error.textContent='';
  try{
   const rows=await readAll('elite_work_contractors',key);
   if(!live())return;
   if(rows.some(r=>!scopeRow(r)))throw Error('No se pudo comprobar el vínculo de esta empresa.');
   const existing=rows.find(r=>!r.unlinked_at);
   if(existing)remember(existing);
   else{
    const id=await generalLinkId(owner,work.id,company.id,rows.map(r=>r.id));
    if(!live()||!await saver({id,work_id:work.id,contractor_id:company.id,name:company.name,scope:company.trade||'',kind:company.kind,notes:'',entry_date:null,planned_end:null,activity_id:null,concept_id:null,planned_quantity:null}))return;
   }
   if(live()){closeTaskDialog();onReturn(true)}
  }catch(e){if(live())error.textContent=e.message}
  finally{if(live())save.disabled=false}
 };
 return true;
};
root.tcCreateCompany=function(workId){openContractorDirectory(workId);editContractor()};
const oldCollect=collectFollowRows;collectFollowRows=function(kind,...args){return kind==='incidents'?structuredClone(followDraft.incidents||[]):oldCollect(kind,...args)};
const oldEditor=renderFollowEditor;renderFollowEditor=function(...args){oldEditor(...args);const form=$('dailyForm');if(!form)return;const section=[...form.querySelectorAll('.task-form-section')].find(s=>s.querySelector('h3')?.textContent==='Incidencias');section?.remove()};
})(window);
