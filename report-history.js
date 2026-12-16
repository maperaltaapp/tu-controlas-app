/* Daily-report history. Filtering never changes stored reports. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
const PAGE_SIZE=50;
let filters={kind:'all',day:'',from:'',to:'',company:''},query='',generation=0,navigation=0,historyPage=0,pageKey='',reportedWorks=new Set(),companyLabel='',loadedScope='',filtersOpen=false;
function bounds(f){
 const start=f.kind==='day'?f.day:f.kind==='range'?f.from:'',end=f.kind==='day'?f.day:f.kind==='range'?f.to:'';
 if(start&&end&&start>end)return {error:'La fecha Desde debe ser anterior o igual a Hasta.'};
 return {start,end};
}
function historyScope(work,filter){
 const date=bounds(filter);
 if(date.error)return {...date,key:'invalid'};
 const query=[];
 if(work)query.push('work_id=eq.'+encodeURIComponent(work));
 if(date.start&&date.start===date.end)query.push('report_date=eq.'+encodeURIComponent(date.start));
 else{
  if(date.start)query.push('report_date=gte.'+encodeURIComponent(date.start));
  if(date.end)query.push('report_date=lte.'+encodeURIComponent(date.end));
 }
 return {...date,query:query.join('&'),key:JSON.stringify([work,date.start,date.end])};
}
function filterReports(rows,work,f){const b=bounds(f);if(b.error)return [];return rows.filter(r=>(!work||r.work_id===work)&&(!b.start||r.report_date>=b.start)&&(!b.end||r.report_date<=b.end)&&(!f.company||r.activities?.some(a=>a.contractor_id===f.company))).slice().sort((a,b)=>b.report_date.localeCompare(a.report_date)||String(b.created_at||'').localeCompare(String(a.created_at||''))||a.id.localeCompare(b.id));}
function companiesInReports(rows){
 const companies=new Map();
 for(const row of filterReports(rows,'',{kind:'all'})){
  for(const activity of row.activities||[]){
   if(activity.contractor_id&&activity.contractor_name&&!companies.has(activity.contractor_id))
    companies.set(activity.contractor_id,activity.contractor_name);
  }
 }
 return [...companies].sort((a,b)=>a[1].localeCompare(b[1],'es',{sensitivity:'base'})||a[0].localeCompare(b[0]));
}
function reportActivities(report,company){
 const activities=report.activities||[];
 return company?activities.filter(a=>a.contractor_id===company):activities;
}
// Original report resources were not attributed to an activity or company.
function historicalResources(report,company){
 if(company)return [];
 const items=[];
 for(const [rows,kind] of [[report.labor,'operario'],[report.machines,'máquina']]){
  if(!Array.isArray(rows))continue;
  for(const row of rows){
   const name=typeof row?.name==='string'?row.name.trim():'',count=row?.quantity,duration=row?.duration,unit=row?.unit==='hour'?'h':row?.unit==='day'?'día':null;
   if(!name||!Number.isInteger(count)||count<=0||count>500||!unit||!Number.isFinite(duration)||duration<=0||duration>(unit==='h'?24:1))continue;
   items.push({name,kind,count,duration,unit});
  }
 }
 return items;
}
const durationLabel=({duration,unit})=>String(duration).replace('.',',')+' '+unit;
const hasRecordedResource=activity=>!!(activity.concept_id||activity.concept_name||activity.concept_unit);
function reportExportRows(rows,works,company=''){
 const byWork=new Map(works.map(work=>[work.id,work.name]));
 const table=[['Fecha','Obra','Actividad','Empresa ejecutora','Avance acumulado (%)','Operarios de la actividad','Máquinas de la actividad','Recurso utilizado','Cantidad real','Unidad','Observaciones','Notas generales del parte']];
 for(const row of rows){
  const base=[row.report_date,byWork.get(row.work_id)||'Obra'];
  const activities=reportActivities(row,company);
  const reportNotes=[row.notes,row.progress_note].filter(Boolean).join(' · ');
  const historical=historicalResources(row,company);
  const oldProgress=!company&&Number.isFinite(row.progress_pct)&&row.progress_pct>=0&&row.progress_pct<=100?row.progress_pct:'';
  if(!company&&!activities.length&&(!historical.length||reportNotes||oldProgress!==''))
   table.push([...base,'','',oldProgress,'','','','','','',reportNotes]);
  for(const activity of activities){
   table.push([...base,activity.activity_name,activity.contractor_name,activity.progress_pct,hasRecordedResource(activity)?'':activity.workers,'',activity.concept_name,activity.actual_quantity,activity.concept_unit,activity.observations,reportNotes]);
  }
  // Keep the original grouping and duration; do not turn it into an activity, usage sum or contractor valuation.
  for(const item of historical)
   table.push([...base,'','','','','',item.name,item.count,item.kind,'Registro anterior · '+durationLabel(item)+' por '+item.kind,'']);
 }
 return table.map(row=>row.map(value=>value??null));
}
function reportsCsv(rows,works,company=''){
 const table=reportExportRows(rows,works,company);
 const quote=value=>{
  const raw=typeof value==='number'?String(value).replace('.',','):String(value??'');
  const safe=typeof value!=='number'&&/^[\s\u200b\ufeff]*[=+@-]/.test(raw)?"'"+raw:raw;
  return '"'+safe.replace(/"/g,'""')+'"';
 };
 return '\ufeff'+table.map(row=>row.map(quote).join(';')).join('\r\n')+'\r\n';
}
function resourceTotals(rows,company=''){
 const groups=new Map();
 for(const row of rows){
  for(const activity of row.activities||[]){
   const {contractor_id,contractor_name,concept_id,concept_name,concept_unit,actual_quantity}=activity;
   if(!contractor_id||!concept_id||!concept_unit||company&&contractor_id!==company||!Number.isFinite(actual_quantity)||actual_quantity<0||actual_quantity>999999999.999)continue;
   const key=JSON.stringify([contractor_id,concept_id,concept_unit]);
   if(!groups.has(key))groups.set(key,{company:contractor_name||'Empresa',resource:concept_name||'Recurso',unit:concept_unit,milli:0n});
   groups.get(key).milli+=BigInt(actual_quantity.toFixed(3).replace('.',''));
  }
 }
 const integer=new Intl.NumberFormat('es-ES');
 return [...groups.values()].sort((a,b)=>a.company.localeCompare(b.company,'es')||a.resource.localeCompare(b.resource,'es')||a.unit.localeCompare(b.unit,'es')).map(({company,resource,unit,milli})=>{
  const decimals=(milli%1000n).toString().padStart(3,'0').replace(/0+$/,'');
  return {company,resource,unit,quantity:integer.format(milli/1000n)+(decimals?','+decimals:'')};
 });
}

function shortDate(day){return /^\d{4}-\d{2}-\d{2}$/.test(day||'')?day.slice(8,10)+'/'+day.slice(5,7)+'/'+day.slice(2,4):String(day||'');}
const resourceNumber=new Intl.NumberFormat('es-ES',{maximumFractionDigits:3});
const jornalUnit=unit=>/^jornal(?:es)?$/i.test(String(unit||'').trim());
const jornalLabel=count=>count===1?'jornal':'jornales';
const conciseLaborName=name=>/^mano de obra$/i.test(String(name||'').trim())?'':name;
function reportResources(report,company='',showCompany=false,includeLegacy=true){
 const current=reportActivities(report,company).map(a=>{
  const parts=[];
  if(Number.isFinite(a.actual_quantity)&&a.actual_quantity>=0&&a.concept_unit){
   const jornal=jornalUnit(a.concept_unit),name=jornal?conciseLaborName(a.concept_name):a.concept_name;
   parts.push(resourceNumber.format(a.actual_quantity)+' '+(jornal?jornalLabel(a.actual_quantity):a.concept_unit)+(name?' · '+name:''));
  }
  if(!hasRecordedResource(a)&&Number.isFinite(a.workers)&&a.workers>0)
   parts.push(resourceNumber.format(a.workers)+' '+(a.workers===1?'operario':'operarios'));
  const activity=showCompany?[a.contractor_name,a.activity_name].filter(Boolean).join(' · '):a.activity_name||'';
  return {activity,text:parts.join(' · ')};
 }).filter(row=>row.text);
 return current.concat((includeLegacy?historicalResources(report,company):[]).map(item=>{
  if(item.kind==='operario'&&item.unit==='día'&&item.duration===1){
   const name=conciseLaborName(item.name);
   return {activity:'',text:resourceNumber.format(item.count)+' '+jornalLabel(item.count)+(name?' · '+name:'')+' (registro anterior)'};
  }
  const label=item.count===1?item.kind:item.kind==='máquina'?'máquinas':'operarios';
  return {activity:'',text:resourceNumber.format(item.count)+' '+label+' × '+durationLabel(item)+' · '+item.name+' (registro anterior)'};
 }));
}
function reportTable(rows,works,workId,company){
 const workById=new Map(works.map(work=>[work.id,work]));
 return '<table class="tc-report-table"><thead><tr><th scope="col">Fecha</th><th scope="col">Descripción</th><th scope="col">Recursos</th></tr></thead><tbody>'+rows.map(r=>{
  const work=workById.get(r.work_id),activities=reportActivities(r,company);
  const groups=new Map();
  for(const a of activities){
   const key=a.contractor_id||a.contractor_name||'';
   if(!groups.has(key))groups.set(key,{name:a.contractor_name||'',activities:[]});
   const group=groups.get(key);
   if(!group.name&&a.contractor_name)group.name=a.contractor_name;
   group.activities.push(a);
  }
  const note=String(r.notes||'').trim()||String(r.progress_note||'').trim();
  const workDone=activities.map(a=>String(a.activity_name||'').trim());
  const description=[...new Set(workDone.filter(Boolean))].join(' · ')||'Parte de obra';
  const summary=description;
  const known=new Set(workDone.filter(Boolean).map(text=>text.replace(/\s+/g,' ')));
  const notes=[];
  for(const value of [note,...activities.map(activity=>activity.observations)]){
   const text=String(value??'').trim().replace(/\s+/g,' ');
   if(!text||known.has(text))continue;
   known.add(text);notes.push(text);
  }
  const noteText=notes.join(' · ');
  const observations=noteText?'<small class="tc-report-observations">'+esc(noteText)+'</small>':'';
  const resourceGroup=({name,activities})=>{
   const resources=reportResources({activities},'',false,false);
   if(!name&&!resources.length)return '';
   return '<div class="tc-journal-resource-group">'+(name?'<b>'+esc(name)+'</b>':'')+resources.map(item=>'<div>'+esc(item.text)+'</div>').join('')+'</div>';
  };
  const legacy=reportResources({...r,activities:[]},company);
  const resourceView=([...groups.values()].map(resourceGroup).join('')+legacy.map(item=>'<div>'+esc(item.text)+'</div>').join(''))||'—';
  return '<tr data-hold-kind="report" data-hold-id="'+esc(r.id)+'" data-report-id="'+esc(r.id)+'" tabindex="0" aria-label="'+esc('Abrir parte del '+shortDate(r.report_date)+' de '+(work?.name||'Obra'))+'"><td><time datetime="'+esc(r.report_date)+'">'+shortDate(r.report_date)+'</time></td><td>'+(!workId?'<b class="tc-report-work">'+esc(work?.name||'Obra')+'</b>':'')+'<span>'+esc(summary)+'</span>'+observations+'</td><td class="tc-report-resources">'+resourceView+'</td></tr>';
 }).join('')+'</tbody></table>'+(rows.length?'':'<p class="small">No hay partes para estos filtros.</p>');
}

root.TCReportHistory={bounds,historyScope,filter:filterReports,companies:companiesInReports,csv:reportsCsv,resourceTotals,resources:reportResources,shortDate};
const previousSelect=selectSection;selectSection=function(...args){navigation++;return previousSelect(...args)};
const previousEnd=sessionViewEnded;sessionViewEnded=function(...args){generation++;followWork='';query='';historyPage=0;pageKey='';reportedWorks.clear();companyLabel='';loadedScope='';filtersOpen=false;filters={kind:'all',day:'',from:'',to:'',company:''};return previousEnd(...args)};
openFollowup=async function({focusWork=false,keepFilters=false,focusDate='',refreshControls=false}={}){
 if(!session?.access_token||!nativeReady)return;
 const epoch=sessionEpoch,owner=session?.user?.id||null,request=++generation;
 if(selectedSection!=='followup'&&!keepFilters)filtersOpen=false;
 mode='followup';workDetailId=null;selectSection('followup');
 const nav=navigation,current=()=>!!owner&&!!session?.access_token&&owner===session?.user?.id&&epoch===sessionEpoch&&request===generation&&nav===navigation&&mode==='followup'&&selectedSection==='followup';
 $('title').textContent='Partes';
 const work=NATIVE_WORKS.some(row=>row.id===followWork)?followWork:'';
 if(work!==followWork)followWork=work;
 const scope=historyScope(work,filters),between=!!(scope.start||scope.end);
 const existing=keepFilters&&$('reportHistoryContent');
 const liveRender=()=>{
  const active=existing?document.activeElement:null;
  const keepId=['reportWork','reportDateKind','reportDay','reportFrom','reportTo','reportCompany','reportSearch'].includes(active?.id)?active.id:null;
  const cursor=keepId==='reportSearch'?[active.selectionStart,active.selectionEnd]:null;
  renderFollowup();
  const control=$(keepId||(focusWork?'reportWork':focusDate));
  control?.focus();
  if(cursor)control?.setSelectionRange(...cursor);
 };
 if(scope.error){DAILY_REPORTS=[];loadedScope=scope.key;liveRender();return}
 loadedScope=''; // A different request cannot reuse the last loaded data.
 if(existing){
  if(refreshControls){
   renderFollowup({pending:true});
   $(focusDate)?.focus();
  }
  $('reportResults').innerHTML='';$('reportExport').hidden=true;$('reportExportMenu').hidden=true;$('reportExport').setAttribute?.('aria-expanded','false');$('reportPages').hidden=true;
  const stat=$('followError');stat.className='status';stat.textContent='Cargando partes…';
 }else $('content').innerHTML=`<section class="panel">${root.tcJournalNav?.('partes')??''}<p role="status">Cargando partes…</p></section>`;
 try{
  const reports=await readAll('elite_daily_reports',(scope.query?scope.query+'&':'')+'order=report_date.desc,id.asc');
  if(!current())return;
  const listed=new Set(reports.map(row=>row.work_id));
  if(work||between){
   const archived=NATIVE_WORKS.filter(row=>row.archived_at&&row.id!==work).map(row=>row.id);
   for(let start=0;start<archived.length;start+=40){
    const ids=archived.slice(start,start+40);
    const matches=await readAll('elite_daily_reports','work_id=in.('+ids.map(encodeURIComponent).join(',')+')&order=work_id.asc,id.asc','work_id');
    if(!current())return;
    for(const row of matches)listed.add(row.work_id);
   }
  }
  reportedWorks=listed;DAILY_REPORTS=reports;loadedScope=scope.key;liveRender();
 }
 catch(error){
  if(!current())return;
  if(existing){
   const stat=$('followError');stat.className='status err';stat.innerHTML=`No se pudieron cargar los partes: ${esc(error.message)} <button id="reportRetry" class="light">Reintentar</button>`;
   $('reportRetry').onclick=()=>openFollowup({keepFilters:true,focusDate});return;
  }
  $('content').innerHTML=`<section class="panel">${root.tcJournalNav?.('partes')??''}<p class="err" role="alert">No se pudieron cargar los partes: ${esc(error.message)}</p><button id="reportRetry" class="light">Reintentar</button></section>`;$('reportRetry').onclick=()=>openFollowup();
 }
};
root.tcNewDailyReport=function(){
 const day=filters.kind==='day'&&filters.day?filters.day:planningToday();
 const work=NATIVE_WORKS.some(row=>row.id===followWork&&!row.archived_at)?followWork:'';
 return editDailyReport(null,work,day);
};
renderFollowup=function({pending=false}={}){
 // Repainting results in the same section must not invalidate an open editor.
 if(selectedSection!=='followup')selectSection('followup');
 const companies=companiesInReports(DAILY_REPORTS);
 if(filters.company&&!companies.some(([id])=>id===filters.company))companies.push([filters.company,companyLabel||'Empresa seleccionada']);
 const works=NATIVE_WORKS.filter(w=>!w.archived_at||reportedWorks.has(w.id)||w.id===followWork),workById=new Map(works.map(work=>[work.id,work]));
 const work=followWork,candidates=filterReports(DAILY_REPORTS,work,filters),error=bounds(filters).error,company=filters.company;
 let index=null,shown=candidates,rendered=null;
 $('content').innerHTML=`<section class="panel tc-parts tc-parts-history tc-journal-history"><div id="reportHistoryContent" tabindex="-1">${root.tcJournalNav?.('partes')??''}
  <div class="tc-tool-sticky">
   <div class="tc-journal-toolbar"><label class="tc-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input id="reportSearch" type="search" aria-label="Buscar obra o parte" placeholder="Buscar…" value="${esc(query)}"></label><button id="reportFilter" class="light" type="button" aria-controls="reportFilters" aria-expanded="${filtersOpen}">Filtrar</button><div class="tc-journal-export"><button id="reportExport" type="button" class="light" aria-label="Exportar historial" aria-controls="reportExportMenu" aria-expanded="false" hidden>Exportar</button><div id="reportExportMenu" class="tc-journal-export-menu" hidden><button type="button" id="reportExportPdf" class="light">PDF</button><button type="button" id="reportExportXlsx" class="light">Excel (.xlsx)</button></div></div></div>
   <div id="reportFilters" class="tc-journal-filter-fields" ${filtersOpen?'':'hidden'}>
    <label>Obra<select id="reportWork" aria-label="Filtrar por obra"><option value="">Todas las obras</option>${works.map(w=>'<option value="'+esc(w.id)+'">'+esc(w.name)+'</option>').join('')}</select></label>
    <label>Fechas<select id="reportDateKind" aria-label="Filtrar fechas"><option value="all">Todas las fechas</option><option value="day">Un día</option><option value="range">Intervalo</option></select></label>
    ${companies.length?`<label>Empresa<select id="reportCompany" aria-label="Filtrar por empresa ejecutora"><option value="">Todas las empresas</option>${companies.map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select></label>`:''}
    ${filters.kind==='day'?`<label>Día<input id="reportDay" type="date" value="${filters.day}"></label>`:filters.kind==='range'?`<label>Desde<input id="reportFrom" type="date" value="${filters.from}"></label><label>Hasta<input id="reportTo" type="date" value="${filters.to}"></label>`:''}
   </div>
   <div id="followError" role="status" class="status tc-journal-status ${error?'err':''}"></div>
  </div>
  <nav id="reportPages" aria-label="Páginas del historial" hidden><div class="form-actions"><button type="button" class="light" id="reportPrevious">Anteriores</button><button type="button" class="light" id="reportNext">Siguientes</button></div></nav><div class="tc-report-history" id="reportResults"></div></div></section>`;
 const results=$('reportResults'),exportButton=$('reportExport'),status=$('followError'),search=$('reportSearch');
 const pager=$('reportPages'),previous=$('reportPrevious'),next=$('reportNext');
 const owner=session?.user?.id,epoch=sessionEpoch,renderedGeneration=generation;
 const alive=()=>epoch===sessionEpoch&&owner===session?.user?.id&&$('reportResults')===results;
 const current=()=>alive()&&renderedGeneration===generation;
 const reselect=(field,refreshControls=false)=>{
  if(historyScope(followWork,filters).key===loadedScope&&current()){renderFollowup();$(field)?.focus();return;}
  return openFollowup({keepFilters:true,focusDate:field,refreshControls});
 };
 function draw(){
  if(pending||!current())return;
  const words=journalSearchWords(query);
  if(words.length){
   // Normalize each row only once for this work/company/date selection.
   index??=candidates.map(row=>{
    const resources=reportResources(row,company).map(item=>item.text);
    const date=shortDate(row.report_date);
    const entry=tcSearchIndex(workSearchTerms(workById.get(row.work_id)),row.notes,row.progress_note,
     row.report_date,date,date.slice(0,6)+row.report_date.slice(0,4),
     resources,resources.map(label=>label.replace(/(\d),(\d)/g,'$1.$2')),
     reportActivities(row,company).map(a=>[a.activity_name,a.contractor_name,a.concept_name,a.observations]));
    return {row,entry};
   });
   shown=index.filter(({entry})=>tcSearchIndexMatches(entry,words)).map(({row})=>row);
  }else shown=candidates;
  const key=JSON.stringify([work,filters.kind,filters.day,filters.from,filters.to,company,words]);
  if(key!==pageKey){pageKey=key;historyPage=0}
  const last=Math.max(0,Math.ceil(shown.length/PAGE_SIZE)-1);
  historyPage=Math.min(historyPage,last);
  const start=historyPage*PAGE_SIZE,visible=shown.slice(start,start+PAGE_SIZE);
  pager.hidden=last===0;previous.disabled=historyPage===0;next.disabled=historyPage>=last;
  exportButton.hidden=!shown.length;
  if(exportButton.hidden)closeExport();
  status.textContent=error||(last?((start+1)+'–'+(start+visible.length)+' de '+shown.length+' partes'):(shown.length+' '+(shown.length===1?'parte':'partes')));
  if(rendered&&rendered.length===visible.length&&visible.every((row,i)=>row===rendered[i]))return;
  results.innerHTML=reportTable(visible,works,work,company);rendered=visible;
 }
 function move(step){
  if(!current()||pager.hidden||(step<0?previous.disabled:next.disabled))return;
  historyPage+=step;draw();
  const control=step<0?previous:next;
  if(control.disabled)results.querySelector?.('[data-report-id]')?.focus();else control.focus();
 }
 previous.onclick=()=>move(-1);
 next.onclick=()=>move(1);
 $('reportWork').value=followWork;
 $('reportWork').onchange=e=>{const workId=e.target.value;if(workId===followWork)return;followWork=workId;return openFollowup({focusWork:true,keepFilters:true})};
 $('reportDateKind').value=filters.kind;
 const closeExport=()=>{const menu=$('reportExportMenu');if(menu)menu.hidden=true;exportButton.setAttribute?.('aria-expanded','false')};
 $('reportFilter').onclick=()=>{
  if(!alive())return;
  filtersOpen=!filtersOpen;$('reportFilters').hidden=!filtersOpen;$('reportFilter').setAttribute('aria-expanded',String(filtersOpen));closeExport();
 };
 root.tcBindJournalExport?.({button:exportButton,menu:$('reportExportMenu'),pdf:$('reportExportPdf'),xlsx:$('reportExportXlsx'),container:$('reportHistoryContent'),
  canExport:()=>!!owner&&!pending&&current()&&!!session?.access_token&&!!shown.length&&!exportButton.hidden,
  data:()=>({title:'Historial de partes',filename:'TU-CONTROLAS-partes-'+planningToday(),rows:reportExportRows(shown,works,company)})});
 draw();
 if($('reportCompany')){
  $('reportCompany').value=filters.company;
  $('reportCompany').onchange=e=>{if(!alive())return;filters.company=e.target.value;companyLabel=companies.find(([id])=>id===filters.company)?.[1]||'';if(!pending&&current()){renderFollowup();$('reportCompany')?.focus()}};
 }
 search.oninput=e=>{if(alive()){query=e.target.value;draw()}};
 $('reportDateKind').onchange=e=>{if(!alive())return;filters.kind=e.target.value;return reselect('reportDateKind',true)};
 for(const [id,key]of [['reportDay','day'],['reportFrom','from'],['reportTo','to']])if($(id))$(id).onchange=e=>{if(!alive())return;filters[key]=e.target.value;return reselect(id)};

 const openRow=event=>{const row=event.target.closest('[data-report-id]');if(!row||pending||!current())return;event.preventDefault();editDailyReport(row.dataset.reportId)};
 results.onclick=openRow;
 results.onkeydown=event=>{if(event.key==='Enter'||event.key===' ')openRow(event)};
};
})(window);
