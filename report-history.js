/* Daily-report history. Filtering never changes stored reports. */
(function(root){
'use strict';
const $=id=>document.getElementById(id);
let filters={kind:'all',day:'',from:'',to:'',company:''},query='',generation=0,navigation=0;
function bounds(f){
 const start=f.kind==='day'?f.day:f.kind==='range'?f.from:'',end=f.kind==='day'?f.day:f.kind==='range'?f.to:'';
 if(start&&end&&start>end)return {error:'La fecha Desde debe ser anterior o igual a Hasta.'};
 return {start,end};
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
function reportsCsv(rows,works,company=''){
 const byWork=new Map(works.map(work=>[work.id,work.name]));
 const table=[['Fecha','Obra','Actividad','Empresa ejecutora','Avance acumulado (%)','Operarios de la actividad','Máquinas de la actividad','Recurso utilizado','Cantidad real','Unidad','Observaciones']];
 for(const row of rows){
  const base=[row.report_date,byWork.get(row.work_id)||'Obra'];
  const activities=row.activities||[];
  if(!activities.length&&!company)table.push([...base,'','','','','','','','',[row.notes,row.progress_note].filter(Boolean).join(' · ')]);
  for(const activity of activities){
   if(company&&activity.contractor_id!==company)continue;
   table.push([...base,activity.activity_name,activity.contractor_name,activity.progress_pct,activity.workers,activity.machines,activity.concept_name,activity.actual_quantity,activity.concept_unit,activity.observations]);
  }
 }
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
root.TCReportHistory={bounds,filter:filterReports,companies:companiesInReports,csv:reportsCsv,resourceTotals};
const previousSelect=selectSection;selectSection=function(...args){navigation++;return previousSelect(...args)};
const previousEnd=sessionViewEnded;sessionViewEnded=function(...args){generation++;query='';filters={kind:'all',day:'',from:'',to:'',company:''};return previousEnd(...args)};
openFollowup=async function(){
 if(!session?.access_token||!nativeReady)return;
 const epoch=sessionEpoch,owner=session?.user?.id||null,request=++generation;
 mode='followup';workDetailId=null;followWork='';selectSection('followup');
 const nav=navigation,current=()=>!!owner&&!!session?.access_token&&owner===session?.user?.id&&epoch===sessionEpoch&&request===generation&&nav===navigation&&mode==='followup'&&selectedSection==='followup';
 $('title').textContent='Partes';$('content').innerHTML='<section class="panel"><p role="status">Cargando partes…</p></section>';
 try{const reports=await readAll('elite_daily_reports','order=report_date.desc,id.asc');if(!current())return;DAILY_REPORTS=reports;renderFollowup();}
 catch(error){if(!current())return;$('content').innerHTML=`<section class="panel"><p class="err" role="alert">No se pudieron cargar los partes: ${esc(error.message)}</p><button id="reportRetry" class="light">Reintentar</button></section>`;$('reportRetry').onclick=()=>openFollowup();}
};
root.tcNewDailyReport=function(){
 const day=filters.kind==='day'&&filters.day?filters.day:planningToday();
 const existing=DAILY_REPORTS.find(r=>r.work_id===followWork&&r.report_date===day);
 editDailyReport(existing?.id||null,followWork,day);
};
renderFollowup=function(){
 selectSection('followup');
 const companies=companiesInReports(DAILY_REPORTS);
 if(filters.company&&!companies.some(([id])=>id===filters.company))filters.company='';
 const works=NATIVE_WORKS.filter(w=>!w.archived_at||DAILY_REPORTS.some(r=>r.work_id===w.id)),shown=filterReports(DAILY_REPORTS,followWork,filters).filter(r=>tcSearchMatches(query,works.find(w=>w.id===r.work_id)?.name,r.notes,r.progress_note,(r.activities||[]).map(a=>[a.activity_name,a.contractor_name,a.concept_name,a.observations]))),error=bounds(filters).error;
 const totals=resourceTotals(shown,filters.company);
 const totalsView=totals.length?`<details class="tc-report-resource-totals"><summary>Totales de recursos</summary><ul>${totals.map(row=>`<li><span><b>${esc(row.resource)}</b><small>${esc(row.company)}</small></span><strong>${esc(row.quantity)} ${esc(row.unit)}</strong></li>`).join('')}</ul></details>`:'';
 $('content').innerHTML=`<section class="panel tc-parts tc-parts-history"><div id="reportHistoryContent" tabindex="-1"><div class="tc-tool-sticky"><div class="tc-filter-bar"><label class="tc-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input id="reportSearch" type="search" aria-label="Buscar obra o parte" placeholder="Buscar obra o parte…" value="${esc(query)}"></label><select id="reportDateKind" aria-label="Filtrar fechas"><option value="all">Todas las fechas</option><option value="day">Un día</option><option value="range">Intervalo</option></select>${companies.length?`<select id="reportCompany" aria-label="Filtrar por empresa ejecutora"><option value="">Todas las empresas</option>${companies.map(([id,name])=>`<option value="${esc(id)}">${esc(name)}</option>`).join('')}</select>`:''}</div><div class="tc-report-dates">${filters.kind==='day'?`<label>Día<input id="reportDay" type="date" value="${filters.day}"></label>`:filters.kind==='range'?`<label>Desde<input id="reportFrom" type="date" value="${filters.from}"></label><label>Hasta<input id="reportTo" type="date" value="${filters.to}"></label>`:''}</div><div class="tc-report-export-row">${shown.length?'<button id="reportExportCsv" type="button" class="light">Descargar CSV</button>':''}<div id="followError" role="status class="status ${error?'err':''}">${error?esc(error):shown.length+' '+(shown.length===1?'parte':'partes')}</div></div></div>${totalsView}<div class="tc-report-history">${shown.map(r=>{const work=works.find(w=>w.id===r.work_id),companies=[...new Set((r.activities||[]).map(a=>a.contractor_name).filter(Boolean))].join(', '),activitySummary=(r.notes||r.progress_note||r.activities?.map(a=>a.activity_name).filter(Boolean).join(' · ')||'Parte de obra').trim(),summary=[companies,activitySummary].filter(Boolean).join(' · ');return `<button class="tc-report-item" data-hold-kind="report" data-hold-id="${r.id}" data-report-id="${r.id}"><b>${esc(work?.name||'Obra')}</b><time>${workDateLabel(r.report_date)}</time><span>${esc(summary.slice(0,120))}</span><i aria-hidden="true">›</i></button>`}).join('')||(!error?'<p class="small">No hay partes para estos filtros.</p>':'')}</div><button class="light" type="button" onclick="openIncidents()">Incidencias</button></div></section>`;
 $('reportDateKind').value=filters.kind;
 const exportButton=$('reportExportCsv'),owner=session?.user?.id,epoch=sessionEpoch,company=filters.company;
 if(exportButton)exportButton.onclick=()=>{
  if(!owner||session?.user?.id!==owner||sessionEpoch!==epoch||!session?.access_token||$('reportExportCsv')!==exportButton)return;
  const url=URL.createObjectURL(new Blob([reportsCsv(shown,works,company)],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');
  link.href=url;link.download='TU-CONTROLAS-partes-'+planningToday()+'.csv';
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
 };

 if($('reportCompany')){
  $('reportCompany').value=filters.company;
  $('reportCompany').onchange=e=>{filters.company=e.target.value;renderFollowup();$('reportCompany')?.focus()};
 }
 $('reportSearch').oninput=e=>{const position=e.target.selectionStart;query=e.target.value;followWork='';renderFollowup();const input=$('reportSearch');input.focus();input.setSelectionRange?.(position,position)};
 $('reportDateKind').onchange=e=>{filters.kind=e.target.value;renderFollowup()};
 for(const [id,key]of [['reportDay','day'],['reportFrom','from'],['reportTo','to']])if($(id))$(id).onchange=e=>{filters[key]=e.target.value;renderFollowup()};

 document.querySelectorAll('[data-report-id]').forEach(button=>button.onclick=()=>editDailyReport(button.dataset.reportId));
};
})(window);
