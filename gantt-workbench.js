/* Planning-only workbench. Server owns records; views never clone task data. */
(function(root){
'use strict';
const subtree=(rows,id)=>{const ids=new Set([id]);let changed=true;while(changed){changed=false;for(const r of rows)if(ids.has(r.parent_id)&&!ids.has(r.id)){ids.add(r.id);changed=true}}return ids};
const isGroup=(rows,p)=>rows.some(r=>r.parent_id===p.id);
function leaves(rows){
 const parents=new Set(rows.map(row=>row.parent_id));
 return rows.filter(row=>!row.is_group&&!parents.has(row.id));
}
function criticalFloat(rows,day){
 const final=leaves(rows),entries=new Map(),rowById=new Map(),days=new Map();
 const date=value=>{if(!days.has(value))days.set(value,day(value));return days.get(value);};
 for(const row of rows)if(!rowById.has(row.id))rowById.set(row.id,row);
 let finish=0;
 final.forEach((row,index)=>{
  const deps=[...new Set(row.depends_on||[])],end=date(row.end),start=date(row.start);
  finish=Math.max(finish,end);
  entries.set(row.id,{row,index,deps,end,start,outgoing:[],pending:deps.length,lag:row.lag_days});
 });
 for(const entry of entries.values()){
  let last=-Infinity,found=false;
  for(const id of entry.deps){
   entries.get(id)?.outgoing.push(entry);
   const predecessor=rowById.get(id);
   if(entry.lag==null&&predecessor){found=true;last=Math.max(last,date(predecessor.end));}
  }
  if(entry.lag==null)entry.lag=found?Math.max(0,entry.start-last-1):0;
 }
 let layer=[...entries.values()].filter(entry=>entry.pending===0);
 const order=[];
 while(layer.length){
  const next=[];
  for(const entry of layer){
   order.push(entry);
   for(const successor of entry.outgoing)if(--successor.pending===0)next.push(successor);
  }
  layer=next.sort((a,b)=>a.index-b.index);
 }
 const result=new Map();
 for(let i=order.length-1;i>=0;i--){
  const entry=order[i];
  let end=entry.outgoing.length?Infinity:finish;
  for(const successor of entry.outgoing)end=Math.min(end,successor.latest-1-successor.lag);
  entry.latest=end-(entry.end-entry.start);
  result.set(entry.row.id,Math.max(0,entry.latest-entry.start));
 }
 return result;
}
const linkKind=(rows,p,task)=>isGroup(rows,p)||p.is_group?'group':!p.task_id?'unlinked':!task?'unavailable':'linked';
function reorder(rows,id,targetId,after=false){const a=rows.find(r=>r.id===id),b=rows.find(r=>r.id===targetId);if(!a||!b||id===targetId||(a.parent_id||null)!==(b.parent_id||null))return rows;const moving=subtree(rows,id);if(moving.has(targetId))return rows;const other=subtree(rows,targetId),block=rows.filter(p=>moving.has(p.id)),rest=rows.filter(p=>!moving.has(p.id));let at=rest.findIndex(p=>p.id===targetId);if(after)at=Math.max(...rest.map((p,i)=>other.has(p.id)?i:-1))+1;rest.splice(at,0,...block);return rest}
function removal(rows,id){const item=rows.find(p=>p.id===id);if(!item)throw Error('Actividad no encontrada.');const copy=structuredClone(rows),ids=subtree(rows,id),kids=copy.filter(p=>p.parent_id===id);if(item.parent_id&&copy.filter(p=>p.parent_id===item.parent_id).length===1&&!kids.length)throw Error('Es la última actividad de su contenedor. Elimina primero el contenedor para conservar sus actividades.');const next=copy.filter(p=>p.id!==id);for(const p of next){p.depends_on=(p.depends_on||[]).filter(x=>x!==id);if(p.dependency_links)p.dependency_links=p.dependency_links.filter(e=>e.id!==id);if(p.parent_id===id)p.parent_id=item.parent_id||null;if(ids.has(p.id))p.level=Math.max(1,Number(p.level||1)-1)}if(!kids.length&&!item.milestone){const final=leaves(next).filter(p=>!p.milestone),total=final.reduce((s,p)=>s+Number(p.weight||0),0);if(final.length){for(const p of final)p.weight=total?p.weight*100/total:100/final.length;final.at(-1).weight+=100-final.reduce((s,p)=>s+p.weight,0)}}return next}
function measurements(rows,ids,on){const selected=new Set(ids.flatMap(id=>[...subtree(rows,id)])),final=leaves(rows).filter(p=>selected.has(p.id)&&!p.milestone),observed=final.map(p=>({p,o:(p.observations||[]).filter(o=>o.date<=on).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)}));const total=final.reduce((s,p)=>s+Number(p.weight||0),0);return {rows:final,progress:total>0&&observed.every(x=>x.o)?observed.reduce((s,x)=>s+Number(x.p.weight||0)*x.o.percent/total,0):null}}
function contractual(current,items,on,day){return items.map(item=>{const ids=item.activity_ids||[],missing=ids.filter(id=>!current.some(p=>p.id===id)),m=measurements(current,ids,on),linked=current.filter(p=>ids.includes(p.id)),start=linked.length?linked.map(p=>p.start).sort()[0]:null,end=linked.length?linked.map(p=>p.end).sort().at(-1):null;return {...item,current_start:start,current_end:end,progress:missing.length?null:item.milestone?(linked[0]?.activity_status==='done'?100:(linked[0]?.observations||[]).filter(o=>o.date<=on).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)?.percent??null):m.progress,missing,delay:end?day(end)-day(item.end):null}})}
function preserveUnchangedLinks(rows,original,engine){const signature=p=>JSON.stringify(engine.links(p).sort((a,b)=>a.id.localeCompare(b.id)));for(const p of rows){const old=original.find(q=>q.id===p.id);if(!old||signature(p)!==signature(old))continue;for(const field of ['depends_on','dependency_links','lag_days']){if(Object.hasOwn(old,field))p[field]=structuredClone(old[field]);else delete p[field]}}return rows}
function timingSignature(rows,calendar,engine){return JSON.stringify(rows.map(p=>[p.id,Number(p.level||1),p.parent_id||null,p.start,p.end,engine.duration(p,calendar),!!p.calendar_anchor,engine.links(p).sort((a,b)=>a.id.localeCompare(b.id))]))}
function companyGroups(companies,linked,selected){
 const sorted=companies.filter(company=>!company.archived_at||company.id===selected)
  .sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base'})||a.id.localeCompare(b.id));
 return [
  ['Empresas vinculadas a esta obra',sorted.filter(company=>!company.archived_at&&linked.has(company.id))],
  ['Otras empresas del registro',sorted.filter(company=>!company.archived_at&&!linked.has(company.id))],
  ['Empresas inactivas',sorted.filter(company=>company.archived_at)]
 ];
}
function capacitySignature(c,plans){const relevant=plans.filter(p=>c.works.includes(p.work_id)).flatMap(plan=>(plan.phases||[]).filter(p=>p.contractor_id===c.contractor_id&&p.start<=c.end&&p.end>=c.start).map(p=>[plan.work_id,p.id,p.start,p.end])).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b)));return JSON.stringify([c.contractor_id,c.capacity,[...c.works].sort(),c.start,c.end,relevant])}
function ticks(lo,hi,px,scale,date,day){
 const out=[],min=Math.max(1,Math.ceil(72/px));
 if(scale==='month'){
  let d=new Date(date(lo)+'T00:00:00Z');d.setUTCDate(1);
  if(day(d.toISOString().slice(0,10))<lo)d.setUTCMonth(d.getUTCMonth()+1);
  let next=lo;
  while(day(d.toISOString().slice(0,10))<hi){
   const n=day(d.toISOString().slice(0,10));
   if(n>=next){out.push(n);next=n+min}
   d.setUTCMonth(d.getUTCMonth()+1);
  }
 }else if(scale==='week'){
  const dayOfWeek=new Date(date(lo)+'T00:00:00Z').getUTCDay();
  const monday=lo-((dayOfWeek+6)%7);
  const step=Math.ceil(min/7)*7;
  for(let n=monday+Math.ceil((lo-monday)/7)*7;n<hi;n+=step)out.push(n);
 }else{
  for(let n=lo;n<hi;n+=min)out.push(n);
 }
 if(!out.length)out.push(lo);
 return out;
}
function lagForStart(rows,item,start,day){if(root.tcCalendarForWork?.(G2.work))return TCWorkCalendar.lag(rows,item,start,root.tcCalendarForWork(G2.work));if(!item.depends_on?.length)return Number(item.lag_days||0);const predecessors=item.depends_on.map(id=>rows.find(p=>p.id===id));if(predecessors.some(p=>!p))throw Error('Revisa las predecesoras.');const minimum=Math.max(...predecessors.map(p=>day(p.end)))+1,lag=day(start)-minimum;if(!Number.isFinite(lag)||lag<0)throw Error('El inicio debe respetar las predecesoras.');return lag}
// Preserve the visible calendar date (not raw pixels) when scale, zoom or column
// width changes. Only the timeline width counts; the fixed activity panel does not zoom.
function timelineAnchor(scrollLeft,viewportWidth,tableWidth,px,startDay){
 if(![scrollLeft,viewportWidth,tableWidth,px,startDay].every(Number.isFinite)||px<=0)return null;
 return startDay+(Math.max(0,scrollLeft)+Math.max(0,viewportWidth-tableWidth)/2)/px;
}
function timelineOffset(day,viewportWidth,tableWidth,px,startDay){
 if(![day,viewportWidth,tableWidth,px,startDay].every(Number.isFinite)||px<=0)return 0;
 return Math.max(0,(day-startDay)*px-Math.max(0,viewportWidth-tableWidth)/2);
}
// Never carry a selected work from another owner into the new owner's Gantt.
function chooseGanttWork(works,currentId,rememberedId,sameOwner){
 return (sameOwner?works.find(w=>w.id===currentId):null)||works.find(w=>w.id===rememberedId)||works[0]||null;
}
root.TCGantt={subtree,isGroup,leaves,criticalFloat,reorder,removal,measurements,contractual,ticks,companyGroups,capacitySignature,lagForStart,timingSignature,preserveUnchangedLinks,linkKind,timelineAnchor,timelineOffset,chooseGanttWork};
if(typeof document==='undefined')return;
const $g=id=>document.getElementById(id),owner=()=>session?.user?.id||session?.user_id||'anonymous',key=k=>'tc_gantt_'+owner()+'_'+k;
const pref=(k,fallback)=>{try{return JSON.parse(localStorage.getItem(key(k)))??fallback}catch{return fallback}},savePref=(k,value)=>localStorage.setItem(key(k),JSON.stringify(value));
let holdOrigin=null,preferenceOwner=null,alerts=[],alertsError='',widths=null,contractVersions=[],contractDraft=null,contractError='',selectedVersion=null,capacityReviews=[],mobileActivityWidth=null,fittedTimelineWidth=null;
function columnWidths(){const base=Math.max(230,Math.min(360,Math.round((document.documentElement.clientWidth||1024)*.29)));return (widths??=pref('columns',[base,108,108,52])).slice(0,4)}
function mobileColumns(){return document.documentElement.clientWidth<=700}
function activityWidth(){mobileActivityWidth??=Number(pref('mobile-activity-width',168))||168;return Math.max(120,Math.min(Math.max(120,document.documentElement.clientWidth-96),mobileActivityWidth))}
function sizeBoard(){const nav=$g('tcNav');if(nav?.getBoundingClientRect)document.body.style?.setProperty('--g-bottom-space',nav.getBoundingClientRect().height+'px')}
function resizeColumn(index,width){width=Math.max(index?44:120,Math.min(mobileColumns()?Math.max(120,document.documentElement.clientWidth-96):500,width));if(mobileColumns()&&index===0)mobileActivityWidth=width;else columnWidths()[index]=width}
function updateActivityLabels(){document.querySelectorAll('.g-name[data-inline-edit]').forEach(el=>{const p=gRows().find(p=>p.id===el.dataset.inlineEdit);if(!p)return;el.querySelector('b').textContent=(isGroup(gRows(),p)?'▾ ':p.milestone?'◆ ':'')+label(p)})}
function persistColumns(){if(mobileColumns())savePref('mobile-activity-width',activityWidth());else savePref('columns',columnWidths())}
function selected(){return gRows().find(p=>p.id===G2.selected)}
function clearSelection(){G2.selected=null;document.querySelectorAll('.g-grid-row').forEach(r=>{r.classList.remove('is-delete-selected');r.setAttribute('aria-selected','false');r.querySelectorAll('input').forEach(n=>n.disabled=true)});$g('gSelection')?.replaceChildren();sizeBoard();gConnect()}
function select(id,toggle=false){if(G2.busy)return;const item=gRows().find(p=>p.id===id),row=document.querySelector('.g-grid-row[data-row="'+id+'"]');if(!item||!row){clearSelection();return}if(toggle&&G2.selected===id){clearSelection();return}clearSelection();G2.selected=id;row.classList.add('is-delete-selected');row.setAttribute('aria-selected','true');const group=isGroup(gRows(),item);row.querySelectorAll('input').forEach(n=>n.disabled=root.tcGanttEditable?.()===false||group||!!item.milestone&&n.type==='number');const panel=$g('gSelection');panel.innerHTML=`<b title="${esc(item.name)}">${esc(item.name)}</b><button data-g-action="edit">Editar</button>${root.tcGanttVersionDetail?'<button data-g-action="compare">Comparar fechas</button>':''}${!group?'<button data-g-action="dependencies">Dependencias</button>':''}${!group&&!item.is_group&&!G2.draft&&root.tcGanttViewIdentity?.().startsWith('updated:')?'<button data-g-action="resources">Recursos</button>':''}${!group&&Number(item.level||1)<3?'<button data-g-action="group">Agrupar</button>':''}<button data-g-action="move" aria-pressed="false">Mover</button><button data-g-action="delete" class="g-remove">Eliminar</button><button data-g-action="cancel" aria-label="Cancelar selección">✕</button>`;if(root.tcGanttEditable?.()===false)panel.innerHTML='<b>'+esc(item.name)+'</b><button data-g-action="compare">Comparar fechas</button><button data-g-action="cancel" aria-label="Cancelar selección">✕</button>';sizeBoard();gConnect()}
gSelectRow=function(id){select(id,true)};
const originalSelect=selectHeldForDelete;
selectHeldForDelete=function(host,kind,id){if(kind==='activity')select(id);else originalSelect(host,kind,id)};
gSetZoom=function(delta){G2.zoom=Math.max(.25,Math.min(4,Math.round((G2.zoom+delta)*100)/100));savePref('zoom',G2.zoom);gRender()};gResetZoom=function(){fittedTimelineWidth=null;G2.fit=true;G2.zoom=1;savePref('zoom',1);gRender()};gSetScale=function(value){G2.fit=false;G2.scale=value;savePref('scale',value);gRender()};
function allowedWorks(){return NATIVE_WORKS.filter(w=>!w.archived_at&&gCanPlan(w))}
const baseRender=render;render=function(){if(mode==='gantts')return openPlanningWorks();return baseRender()};
const baseOpen=openPlanning;
openPlanning=function(id){if(G2.busy)return;if(G2.draft&&G2.work!==id&&!confirm('Hay cambios sin guardar. ¿Descartarlos y cambiar de obra?'))return;const changed=G2.work!==id;if(changed){fittedTimelineWidth=null;contractVersions=[];contractDraft=null;contractError='';selectedVersion=null}savePref('last-work',id);if(preferenceOwner!==owner()){preferenceOwner=owner();widths=null;mobileActivityWidth=null;G2.zoom=pref('zoom',1);G2.scale=pref('scale','week')}G2.selected=null;baseOpen(id)};
openPlanningWorks=function(){const works=allowedWorks(),choice=chooseGanttWork(works,G2.work,pref('last-work',null),preferenceOwner===owner());if(choice)return openPlanning(choice.id);selectSection('gantts');$g('content').innerHTML='<section class="panel"><p>No hay obras en Planificación o Ejecución.</p></section>'};
function label(p){const parent=gRows().find(q=>q.id===p.parent_id);return parent?.name===p.name?'Ejecución principal':p.name}
gTimeline=function(rows,critical){if(!rows.length)return '<div class="g-empty"><p>Añade la primera actividad para planificar esta obra.</p><button class="dark" onclick="gNew()">+ Actividad</button></div>';const baseline=root.tcGanttViewIdentity?[]:planOf(G2.work).baseline||[],all=[...rows,...baseline,...(root.tcGanttReferenceRows?.()||[])],lo=Math.min(...all.map(p=>gDay(p.start)))-1,hi=Math.max(...all.map(p=>gDay(p.end)))+2,span=hi-lo,table=columnWidths().reduce((s,n)=>s+n,0),mobile=document.documentElement.clientWidth<=700,tableSize=mobile?activityWidth():table,available=Math.max(130,document.documentElement.clientWidth-tableSize-40),width=Math.max(130,Math.min(40000,(G2.fit!==false?(fittedTimelineWidth??=available):span*(G2.scale==='day'?32:G2.scale==='month'?4:12))*G2.zoom)),px=width/span,pos=d=>(gDay(d)-lo)*px;
 const axis=ticks(lo,hi,px,G2.scale,gDate,gDay).map((n,i,a)=>{const d=new Date(gDate(n)+'T12:00:00Z'),text=d.toLocaleDateString('es-ES',G2.scale==='month'?{month:'short',year:'2-digit',timeZone:'UTC'}:{day:'numeric',month:'short',timeZone:'UTC'}),w=Math.min((a[i+1]??hi)-n,hi-n)*px;return `<span style="left:${(n-lo)*px}px;width:${Math.max(0,w)}px" title="${gDate(n)}">${text}</span>`}).join('');
 const seen=new Map(rows.map(p=>[p.id,p])),shown=rows.filter(p=>!G2.criticalOnly||critical.get(p.id)===0);
 const head=['N.º · Actividad','Inicio','Fin','Días'].map((name,i)=>`<span>${name}<i class="g-column-resize" data-column="${i}" role="separator" aria-label="Ancho ${name}" tabindex="0" aria-orientation="vertical"></i></span>`).join('');
 let html=`<div id="gBoard" class="g-desktop g-board" data-work-id="${esc(G2.work)}" tabindex="0" aria-label="Cronograma desplazable, horizontal y vertical"><div class="g-sheet" style="--timeline:${width}px;--grid-step:${Math.max(72,px*7)}px" data-px="${px}" data-start-day="${lo}"><div class="g-grid-head"><div class="g-table g-table-head">${head}</div><div class="g-axis">${axis}</div></div>`;
 for(const p of shown){const group=isGroup(rows,p),progress=gProgress(p),contractor=CONTRACTORS.find(c=>c.id===p.contractor_id),duration=root.tcCalendarForWork?.(G2.work)?(group?TCWorkCalendar.count(p.start,p.end,root.tcCalendarForWork(G2.work)):TCWorkCalendar.duration(p,root.tcCalendarForWork(G2.work))):gDay(p.end)-gDay(p.start)+1,original=baseline.find(r=>r.id===p.id),state=gState(p),isSelected=G2.selected===p.id;html+=`<div class="g-grid-row ${contractor?'has-contractor ':''}${group?'g-container ':''}${isSelected?'is-delete-selected':''}" data-row="${p.id}" role="row" tabindex="0" aria-label="${esc(p.name)}" aria-selected="${isSelected}"><div class="g-table"><div class="g-activity-cell"><div class="g-title-line"><button type="button" class="g-drag-handle" aria-label="Mover ${esc(p.name)}" title="Arrastrar actividad completa">⠿</button><button type="button" class="g-name" data-inline-edit="${p.id}" title="${esc(p.name)}" style="padding-left:${Math.max(0,(Number(p.level||1)-1)*9)}px"><b>${group?'▾ ':p.milestone?'◆ ':''}${esc(label(p))}</b></button></div></div><input ${!isSelected||group?'disabled':''} aria-label="Inicio de ${esc(p.name)}" type="date" value="${p.start}" onchange="gChange('${p.id}','start',this.value)"><input ${!isSelected||group?'disabled':''} aria-label="Fin de ${esc(p.name)}" type="date" value="${p.end}" onchange="gChange('${p.id}','end',this.value)"><input ${!isSelected||group||p.milestone?'disabled':''} aria-label="Duración de ${esc(p.name)}" type="number" min="1" value="${duration}" onchange="gChange('${p.id}','duration',this.value)"></div><div class="g-track" data-track="${p.id}" style="width:${width}px">${original?`<div class="g-original" style="left:${pos(original.start)}px;width:${(gDay(original.end)-gDay(original.start)+1)*px}px" title="Original: ${original.start} → ${original.end}"></div>`:''}<button class="g-bar ${state} ${group?'g-summary-bar':''} ${p.milestone?'milestone':''}" data-bar="${p.id}" style="left:${pos(p.start)}px;width:${p.milestone?16:Math.max(6,(gDay(p.end)-gDay(p.start)+1)*px)}px" title="${esc(p.name)} · ${p.start} → ${p.end}" aria-label="${esc(p.name)}" onkeydown="gBarKey(event,'${p.id}')">${!group&&!p.milestone?'<i data-edge="start" class="g-handle start"></i><i data-edge="end" class="g-handle end"></i>':''}</button>${pos(planningToday())>=0&&pos(planningToday())<=width?`<i class="g-today" style="left:${pos(planningToday())}px"></i>`:''}</div></div>`}
 return html+'</div></div>';
};
function columnStyle(){const w=mobileColumns()?[activityWidth()]:columnWidths();return `--table-width:${w.reduce((a,b)=>a+b,0)}px;--g-columns:${w.map(n=>n+'px').join(' ')};`}
gRender=function(){
 const previous=$g('gBoard'),sameWork=previous?.dataset?.workId===String(G2.work);
 const scroll=sameWork?[previous.scrollLeft,previous.scrollTop]:[0,0],oldSheet=sameWork?previous.querySelector?.('.g-sheet'):null;
 const previousTable=Number.parseFloat(previous?.closest?.('.g-clean')?.style?.getPropertyValue?.('--table-width'))||(mobileColumns()?activityWidth():columnWidths().reduce((sum,n)=>sum+n,0));
 const visibleDate=sameWork&&oldSheet?timelineAnchor(previous.scrollLeft,previous.clientWidth,previousTable,Number(oldSheet.dataset?.px),Number(oldSheet.dataset?.startDay)):null;
 const work=NATIVE_WORKS.find(w=>w.id===G2.work);if(!work||!gCanPlan(work))return openPlanningWorks();selectSection('gantts',{ganttRedraw:true});mode='gantts';$g('title').textContent=work.name;const rows=gRows(),critical=gCritical(rows),storedMissing=leaves(planOf(G2.work).phases||[]).filter(p=>!p.task_id).length;$g('content').innerHTML=`<section class="g-workbench g-clean mobile-timeline" style="${columnStyle()}"><div class="g-heading"><label class="g-work-select"><span class="sr-only">Obra</span><select id="gWorkSelect" aria-label="Obra del Gantt">${allowedWorks().map(w=>`<option value="${w.id}" ${w.id===work.id?'selected':''}>${esc(w.name)}</option>`).join('')}</select></label><span class="g-stage">${esc(WORK_STATES[workState(work)]||'')}</span><div class="g-top-actions"><button class="light" onclick="gRefresh()" title="Actualizar">↻</button><button class="dark" onclick="gNew()">+ Actividad</button></div></div><div class="g-tools"><select aria-label="Escala temporal" onchange="gSetScale(this.value)">${fieldOptions({day:'Días',week:'Semanas',month:'Meses'},G2.scale)}</select><button class="light" id="gAutoColumns">Columnas</button><button class="light" id="gContract">Cliente</button></div><div id="gSelection" class="g-selection" aria-live="polite"></div>${storedMissing?`<p class="g-link-warning" role="status">${storedMissing} actividades guardadas no tienen tarea vinculada. Guardar podría crear tareas nuevas: revisa los vínculos antes de confirmar.</p>`:""}<div id="gSaveState" role="status" class="g-save ${G2.error?'error':''}">${esc(G2.message||'Sin cambios pendientes')}</div>${G2.error&&G2.draft?'<button id="gRetryDraft" class="light" onclick="gRetryOperationalDraft()">Reintentar guardado</button>':''}<fieldset class="g-editable" ${G2.busy?'disabled':''}>${gTimeline(rows,critical)}</fieldset><div class="g-footer"><span>Azul: previsto · Gris: planificación inicial · Rojo: hoy</span><button class="light" onclick="${planOf(G2.work).baseline_at?'gBaselineView()':'gFreeze()'}">${planOf(G2.work).baseline_at?'Planificación inicial':'Guardar planificación inicial'}</button></div></section>`;
 $g('gWorkSelect').onchange=e=>openPlanning(e.target.value);$g('gAutoColumns').onclick=()=>{widths=[Math.min(280,Math.max(160,...rows.map(p=>label(p).length*7+40))),108,108,52,48];savePref('columns',widths);gRender()};$g('gContract').onclick=gContractView;
 sizeBoard();gConnect();const board=$g('gBoard');if(board){
  const sheet=board.querySelector?.('.g-sheet');
  const fixedWidth=mobileColumns()?activityWidth():columnWidths().reduce((sum,n)=>sum+n,0);
  board.scrollLeft=visibleDate!=null&&sheet?timelineOffset(visibleDate,board.clientWidth,fixedWidth,Number(sheet.dataset?.px),Number(sheet.dataset?.startDay)):scroll[0];
  board.scrollTop=scroll[1];
 }
 if(G2.selected)select(G2.selected);
};
// Leaves are topologically sorted before calculating float; containers never consume float.
gCritical=function(rows){return criticalFloat(rows,gDay)};
root.tcWorkCompanyGroups=function(work,selected,date=null,context=null){
 const sameDay=value=>String(value).slice(0,10);
 const links=(context?context.assignments:WORK_CONTRACTORS).filter(row=>row.work_id===work&&!row.unlinked_at&&(!date||
  ((!row.entry_date||sameDay(row.entry_date)<=date)&&(!row.planned_end||sameDay(row.planned_end)>=date))));
 const activities=(context?context.plan?.phases||[]:planOf(work).phases).filter(row=>!date||row.start<=date&&row.end>=date);
 const linked=new Set([...links.map(row=>row.contractor_id),...activities.map(row=>row.contractor_id)]);
 return companyGroups(CONTRACTORS,linked,selected);
};
root.tcGanttCompanyOptions=function(work,selected){
 const options=tcWorkCompanyGroups(work,selected).filter(([,companies])=>companies.length);
 return '<option value="">Sin asignar</option>'+options.map(([label,companies])=>`<optgroup label="${label}">${companies.map(company=>`<option value="${esc(company.id)}" ${company.id===selected?'selected':''}>${esc(company.name)}</option>`).join('')}</optgroup>`).join('');
};
async function showGanttResources(id){
 const work=G2.work,epoch=sessionEpoch,owner=session?.user?.id,view=root.tcGanttViewIdentity?.(),plan=planOf(work);
 const activity=leaves(plan.phases).find(row=>row.id===id);
 if(!owner||!session?.access_token||!activity||G2.draft||!view?.startsWith('updated:'))return;
 const dialog=dialogForm(`<div class="tc-catalog"><div class="top"><h2>Recursos de ${esc(activity.name)}</h2><button id="closeTask" aria-label="Cerrar" class="light" type="button">✕</button></div><div id="ganttResourceList"><p role="status">Cargando asignaciones…</p></div></div>`);
 const panel=dialog.querySelector('#ganttResourceList');
 const ownsDialog=()=>dialog.isConnected&&dialog===$g('taskDialog');
 const sameView=()=>sessionEpoch===epoch&&session?.user?.id===owner&&!!session?.access_token&&G2.work===work&&mode==='gantts'&&root.tcGanttViewIdentity?.()===view;
 const current=()=>ownsDialog()&&sameView()&&!G2.draft&&planOf(work).revision===plan.revision;
 const ready=()=>{
  if(current())return true;
  if(!ownsDialog())return false;
  if(!sameView()){dialog.remove();return false}
  if(G2.draft){panel.innerHTML='<p role="status">Guarda o descarta los cambios del Gantt y vuelve a abrir Recursos.</p>';return false}
  if(!leaves(planOf(work).phases).some(row=>row.id===id)){
   panel.innerHTML='<p role="status">La actividad ya no está disponible en esta planificación.</p>';return false;
  }
  panel.innerHTML='<p role="status">La planificación cambió.</p><button class="light" type="button">Actualizar recursos</button>';
  panel.querySelector('button').onclick=()=>{if(ownsDialog()&&sameView()&&!G2.draft)void showGanttResources(id);else ready()};
  return false;
 };
 let loaded=false;
 const close=()=>{const refresh=loaded&&current();dialog.remove();if(refresh)gRender();};
 dialog.querySelector('#closeTask').onclick=close;
 dialog.addEventListener('cancel',event=>{event.preventDefault();event.stopImmediatePropagation();close()},true);
 try{
  const active=await readActiveAssignments('work_id=eq.'+encodeURIComponent(work)+'&order=created_at.asc,id.asc');
  if(!ready())return;
  if(active.some(row=>row.work_id!==work||row.user_id!==owner||row.unlinked_at))throw Error('No se pudieron comprobar las asignaciones.');
  WORK_CONTRACTORS=WORK_CONTRACTORS.filter(row=>row.work_id!==work).concat(active);
  loaded=true;
  const linked=active.filter(row=>row.activity_id===id);
  const available=active.filter(row=>!row.activity_id),names=new Map(CONTRACTORS.map(company=>[company.id,company.name]));
  const estimate=root.TCCompanyTerms?.plannedActivityCost(active,work,activity);
  const forecast=estimate==null?'':`<p class="small" data-gantt-resource-estimate>Coste previsto de los recursos: <strong>${esc(new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(estimate))}</strong></p>`;
  const list=rows=>rows.map(row=>`<button type="button" class="light" data-gantt-resource="${esc(row.id)}">${esc(assignmentDisplayName(row,names))}${row.concept_name?' · '+esc(row.concept_name):''}${row.planned_quantity!=null?' · '+esc(row.planned_quantity)+' '+esc(row.concept_unit):''}</button>`).join('');
  panel.innerHTML=`<div class="tc-catalog-list">${list(linked)||'<p class="small">Sin recursos asignados.</p>'}</div>${forecast}${available.length?`<details><summary>Vincular una asignación de la obra</summary><div class="tc-catalog-list">${list(available)}</div></details>`:''}<button type="button" class="dark" id="ganttNewResource">+ Asignar recurso</button>`;
  panel.querySelector('#ganttNewResource').onclick=()=>{if(ready())editWorkContractor(null,activity.contractor_id,{workId:work,activityId:id})};
  panel.querySelectorAll('[data-gantt-resource]').forEach(button=>button.onclick=()=>{if(ready())editWorkContractor(button.dataset.ganttResource,null,{workId:work,activityId:id})});
 }catch{
  if(!ready())return;
  panel.innerHTML='<p class="err" role="alert">No se pudieron cargar las asignaciones.</p><button class="light" type="button">Reintentar</button>';
  panel.querySelector('button').onclick=()=>{if(ready())void showGanttResources(id)};
 }
}
root.tcGanttActivityResources=showGanttResources;
function activityAvailabilityReview(work,form){
 const panel=form.querySelector('#gaAvailability');
 const reason=form.querySelector('#gaReason');
 let shown=null;
 const check=async function(rows,previous,reschedule,current,force=false){
  check.accepted=null;
  const view=root.tcGanttViewIdentity?.();
  if(view&&!view.startsWith('updated:'))return true;
  const projected=reschedule?ElitePlanning.derive(scheduleLinked(rows)):rows;
  const signature=source=>JSON.stringify(source.filter(row=>row.contractor_id).map(row=>[row.id,row.contractor_id,row.start,row.end]));
  if(!force&&signature(projected)===signature(previous))return true;
  const [stored,works]=await Promise.all([readAll('elite_work_plans'),readAll('elite_works','','id,name,archived_at')]);
  if(!current())return false;
  const worksById=new Map(works.map(row=>[row.id,row]));
  const plans=stored.filter(plan=>plan.work_id!==work).map(plan=>({...plan,archived:!!worksById.get(plan.work_id)?.archived_at}));
  plans.push({work_id:work,phases:projected});
  const conflicts=ElitePlanning.capacity(plans,CONTRACTORS).filter(conflict=>conflict.works.includes(work));
  if(!conflicts.length){panel.hidden=true;shown=null;return true}
  const original=stored.map(plan=>({...plan,archived:!!worksById.get(plan.work_id)?.archived_at}));
  const proposed={work_id:work,phases:projected,working_calendar:stored.find(plan=>plan.work_id===work)?.working_calendar??null};
  // This is a preview only. The save independently checks the exact set.
  const pairs=root.TCGanttOverlapPreview?.newlyIntroduced(original,CONTRACTORS,work,proposed)||[];
  const latest=JSON.stringify([conflicts.map(issue=>capacitySignature(issue,plans)),pairs]);
  panel.innerHTML=`<strong>Conflicto de disponibilidad</strong><ul>${conflicts.map(issue=>{
   const names=issue.works.map(id=>worksById.get(id)?.name||'Obra').join(', ');
   return `<li><b>${esc(issue.name)}</b> · ${workDateLabel(issue.start)} → ${workDateLabel(issue.end)}<br>${esc(names)} · ${issue.works.length} obras simultáneas, disponibilidad para ${issue.capacity}.</li>`;
  }).join('')}</ul>`+(pairs.length?'<ul>'+pairs.map(pair=>'<li>'+pair.activities.map(a=>{
   const snapshot=a.work_id===work?proposed:original.find(p=>p.work_id===a.work_id);
   return esc((worksById.get(a.work_id)?.name||'Obra')+' · '+(snapshot?.phases.find(p=>p.id===a.id)?.name||'Actividad'));
  }).join(' / ')+' · '+esc(workDateLabel(pair.from))+' → '+esc(workDateLabel(pair.to))+'</li>').join('')+'</ul>':'');
  panel.hidden=false;
  reason.closest('details').open=true;
  const acknowledged=shown===latest;
  shown=latest;
  if(!acknowledged){$g('gaError').textContent='Revisa el conflicto y confirma con un motivo para guardar.';return false}
  if(!reason.value.trim()){$g('gaError').textContent='Indica el motivo de la excepción para guardar.';return false}
  if(pairs.length)check.accepted=pairs;
  return true;
 };
 check.invalidate=()=>{panel.hidden=true;shown=null;check.accepted=null};
 return check;
}
function propagatedAssignmentReview(form,work,source,selectedId){
 const panel=form.querySelector('#gaPropagatedIncidents');
 let displayed=null;
 const clear=()=>{displayed=null;panel.hidden=true;panel.textContent=''};
 const before=source.filter(row=>row.id!==selectedId),original=new Map(before.map(row=>[row.id,row]));
 const check=async (projected,current)=>{
  const changes=projected.filter(row=>row.id!==selectedId&&root.tcAssignmentScheduleChanged(original.get(row.id),row));
  if(!changes.length){clear();return {ok:true,review:null}}
  const review=await root.tcPlanAssignmentReview({target_work:work,new_phases:changes},before);
  if(!current())return {ok:false};
  if(!review.incidentGroups.length){clear();return {ok:true,review}}
  const names=new Map(changes.map(row=>[row.id,row])),shown=displayed===review.signature;
  panel.innerHTML='<strong>Incidencias de otras actividades que cambian de fecha</strong>'+review.incidentGroups.map(group=>{
   const affected=review.changes.filter(x=>x.review?.company_id===group.company).map(x=>names.get(x.id)?.name).filter(Boolean);
   return '<div><b>'+esc(group.name)+' ('+group.rows.length+')</b><small>'+esc(affected.join(' · '))+'</small>'+root.tcAssignmentIncidentList(group.rows)+'</div>';
  }).join('');
  displayed=review.signature;panel.hidden=false;
  return {ok:shown,review};
 };
 check.invalidate=clear;
 return check;
}
// Full planning editor; economic and historic amounts remain untouched.
gEdit=function(id,{reviewDraft=false}={}){const p=selected()&&id===G2.selected?selected():gRows().find(p=>p.id===id);if(!p)return;const work=G2.work,epoch=sessionEpoch,revision=planOf(work).revision,rows=gRows(),group=isGroup(rows,p),desc=subtree(rows,id),parents=rows.filter(q=>!desc.has(q.id)&&isGroup(rows,q)&&Number(q.level||1)<3);dialogForm(`<form id="gActivityForm"><div class="top"><h2>${group?'Fase contenedora':p.milestone?'Hito':'Actividad'}</h2><button id="closeTask" type="button" class="light">✕</button></div><label>Nombre<input id="gaName" maxlength="160" required value="${esc(p.name)}"></label><div class="form-pair"><label>Nivel<select id="gaLevel">${levelOptions(p.level)}</select></label><label>Elemento superior<select id="gaParent"><option value="">Sin elemento superior</option>${parents.map(q=>`<option value="${q.id}" ${p.parent_id===q.id?'selected':''}>${esc(q.name)}</option>`).join('')}</select></label></div>${!group&&root.tcCalendarForWork?.(G2.work)?`<label>Duración · días laborables<input id="gaDuration" type="number" min="${p.milestone?0:1}" max="3660" step="1" value="${TCWorkCalendar.duration(p,root.tcCalendarForWork(G2.work))}" ${p.milestone?'disabled':''}></label>`:''}<div class="form-pair"><label>Inicio<input id="gaStart" type="date" required value="${p.start}" ${group?'disabled':''}></label><label>Fin<input id="gaEnd" type="date" required value="${p.end}" ${group?'disabled':''}></label></div>${group?'<p class="small">Fechas y avance calculados desde sus actividades.</p>':`<div class="form-pair"><label>Estado<select id="gaStatus">${fieldOptions({pending:'Pendiente',doing:'En curso',blocked:'Bloqueada',done:'Completada'},p.activity_status||'pending')}</select></label><label>Avance acumulado %<input id="gaProgress" type="number" min="0" max="100" step="0.1" value="${gProgress(p)??''}" placeholder="Sin medición"></label></div><label>Empresa<select id="gaContractor">${tcGanttCompanyOptions(work,p.contractor_id)}</select></label>${tcDependencyFields(rows,p)}`}<div id="gaAssignmentReview" role="group" aria-label="Avisos para esta asignación"><section id="gaPropagatedIncidents" class="capacity-alert" aria-live="polite" hidden></section><section id="gaAvailability" class="capacity-alert" aria-live="polite" hidden></section></div><details><summary>Excepción de disponibilidad</summary><label>Motivo · solo si hay un solapamiento autorizado<textarea id="gaReason" maxlength="2000"></textarea></label></details><div id="gaError" role="status" class="status err"></div><button class="dark" type="submit">Guardar</button></form>`);
 if($g('gaDuration')){const calendar=root.tcCalendarForWork(G2.work);$g('gaDuration').onchange=()=>{try{$g('gaEnd').value=TCWorkCalendar.add($g('gaStart').value,Math.max(0,Number($g('gaDuration').value)-1),calendar)}catch(e){$g('gaError').textContent=e.message}};$g('gaStart').onchange=$g('gaDuration').onchange;$g('gaEnd').onchange=()=>{try{$g('gaDuration').value=p.milestone?0:TCWorkCalendar.count($g('gaStart').value,$g('gaEnd').value,calendar)}catch(e){$g('gaError').textContent=e.message}};}
 if(!group)$g('gaStatus').onchange=()=>{if($g('gaStatus').value==='done')$g('gaProgress').value=100;else if(p.activity_status==='done'){$g('gaProgress').value=gReopenProgress(p)??'';$g('gaProgress').placeholder='Indica el avance actual'}};
 $g('gaParent').onchange=()=>{const parent=rows.find(q=>q.id===$g('gaParent').value);if(parent)$g('gaLevel').value=Number(parent.level||1)+1};const form=$g('gActivityForm'),sameForm=()=>epoch===sessionEpoch&&G2.work===work&&$g('gActivityForm')===form;const checkAvailability=activityAvailabilityReview(work,form),availabilityBefore=reviewDraft?planOf(work).phases:rows,priorAssignment=availabilityBefore.find(row=>row.id===id);let submittedAssignment=null;const visibleAssignment=()=>submittedAssignment||{id,contractor_id:$g('gaContractor')?.value,start:$g('gaStart').value,end:$g('gaEnd').value};const operational=()=>root.tcGanttViewIdentity?.().startsWith('updated:')??true;const assignmentScopeChanged=row=>operational()?root.tcAssignmentScheduleChanged(priorAssignment,row):(priorAssignment?.contractor_id||null)!==(row?.contractor_id||null);const review=!group&&root.tcCompanyAssignmentNotice?.($g('gaContractor'),priorAssignment?.contractor_id,{target:()=>operational()?root.tcAssignmentScheduleTarget(work,visibleAssignment()):work+':'+id,related:[$g('gaStart'),$g('gaEnd'),$g('gaDuration')],changed:()=>assignmentScopeChanged(visibleAssignment()),panelParent:form.querySelector('#gaAssignmentReview')});
 const checkPropagated=propagatedAssignmentReview(form,work,availabilityBefore,id);
 form.addEventListener('change',event=>{if(event.target.id==='gaReason')return;checkAvailability.invalidate();checkPropagated.invalidate()});
 if(reviewDraft)Promise.all([checkAvailability(rows,availabilityBefore,false,sameForm,true),checkPropagated(rows,sameForm)]).catch(error=>{if(sameForm())$g('gaError').textContent=error.message});
 let saving=false;form.onsubmit=async e=>{e.preventDefault();if(saving||!sameForm())return;try{if(planOf(work).revision!==revision)throw Error('La planificación cambió. Cierra y vuelve a abrir la actividad antes de guardar.');let next=gHydrate(rows),item=next.find(q=>q.id===id),oldLevel=Number(item.level||1),newLevel=Number($g('gaLevel').value),parent=$g('gaParent').value||null;Object.assign(item,{name:$g('gaName').value.trim(),level:newLevel,parent_id:parent});for(const child of next)if(child.id!==id&&desc.has(child.id)){child.level=Number(child.level||1)+newLevel-oldLevel;if(child.level>3)throw Error('Máximo tres niveles.');}if(!group){Object.assign(item,{start:$g('gaStart').value,end:$g('gaEnd').value,activity_status:$g('gaStatus').value,contractor_id:$g('gaContractor').value||null,lag_days:0});tcCollectDependencies(next,id);preserveUnchangedLinks(next,rows,TCWorkCalendar);if($g('gaStart').value!==p.start)TCWorkCalendar.moveStart(next,item,$g('gaStart').value,root.tcCalendarForWork(G2.work));if($g('gaDuration')&&(p.duration_days!=null||Number($g('gaDuration').value)!==TCWorkCalendar.duration(p,root.tcCalendarForWork(G2.work))))item.duration_days=Number($g('gaDuration').value);if(item.start!==p.start)item.calendar_anchor=false;const progress=$g('gaProgress').value;if(p.activity_status==='done'&&item.activity_status!=='done'&&(progress===''||Number(progress)>=100))throw Error('Indica un avance entre 0 y 99,99 para reabrir esta actividad.');if(item.activity_status==='done'||progress!==''&&Number(progress)!==gProgress(p)){next=gProgressDraft(next,id,item.activity_status==='done'?100:Number(progress));}}if(parent!==(p.parent_id||null)){const block=next.filter(q=>desc.has(q.id)),rest=next.filter(q=>!desc.has(q.id)),siblings=parent?subtree(rest,parent):null,at=parent?Math.max(...rest.map((q,i)=>siblings.has(q.id)?i:-1))+1:rest.length;rest.splice(at,0,...block);next=rest;}next=ElitePlanning.derive(next);ElitePlanning.validate(next);const calendar=root.tcCalendarForWork(G2.work),reschedule=timingSignature(rows,calendar,TCWorkCalendar)!==timingSignature(next,calendar,TCWorkCalendar);saving=true;form.querySelectorAll('input,select,textarea,button').forEach(n=>n.disabled=true);const projected=reschedule?ElitePlanning.derive(scheduleLinked(next)):next;submittedAssignment=projected.find(row=>row.id===id);const assignmentChanged=review&&assignmentScopeChanged(submittedAssignment);const [checked,propagated,available]=await Promise.all([assignmentChanged?review():{ok:true},operational()?checkPropagated(projected,sameForm):{ok:true},checkAvailability(next,availabilityBefore,reschedule,sameForm)]);if(!sameForm())return;if(!propagated.ok&&available)$g('gaError').textContent='Revisa las incidencias de las actividades que cambian antes de guardar.';if(!checked.ok||!propagated.ok||!available)return;if(propagated.review)applyPlanAssignmentReview({new_phases:next},propagated.review);if(assignmentChanged){const assignment=next.find(row=>row.id===id);if(checked.review)assignment.company_incident_review=checked.review;else delete assignment.company_incident_review;}const ok=await gCommit(next,{reason:$g('gaReason').value.trim(),reschedule,initialReview:checkAvailability.accepted});if(!sameForm())return;if(ok)closeTaskDialog();else{$g('gaError').textContent=G2.message;if(G2.message.startsWith('Conflicto de disponibilidad'))await checkAvailability(next,availabilityBefore,reschedule,sameForm,true)}}catch(error){if(sameForm())$g('gaError').textContent=error.message}finally{submittedAssignment=null;saving=false;if(sameForm())form.querySelectorAll('input,select,textarea,button').forEach(n=>n.disabled=false)}};
};
gDependencies=function(id){const p=gRows().find(r=>r.id===id);if(!p||isGroup(gRows(),p))return;gEdit(id)};
async function removeSelected(){
 const item=selected();
 if(!item||G2.busy)return;
 if(G2.draft){gMessage('Guarda o descarta los cambios pendientes antes de eliminar.',true);return}
 const work=G2.work,epoch=sessionEpoch,account=owner(),revision=planOf(work).revision;
 const sameContext=()=>sessionEpoch===epoch&&owner()===account&&G2.work===work;
 const unchanged=()=>sameContext()&&G2.selected===item.id&&!G2.busy&&!G2.draft&&planOf(work).revision===revision;
 const rows=gRows(),descendants=subtree(rows,item.id).size-1;
 const successors=rows.filter(p=>p.id!==item.id&&(p.depends_on?.includes(item.id)||p.dependency_links?.some(link=>link.id===item.id)));
 const measured=(item.observations||[]).length>0||item.activity_status==='done';
 const details=[
  descendants?descendants+' subactividades se conservan, pero pueden cambiar de nivel.':'',
  successors.length?successors.length+' actividades perderán su dependencia; revisa el resultado antes de continuar.':'',
  measured?'La actividad contiene avance registrado; revisa su historial antes de eliminar.':'',
  item.task_id?'La tarea vinculada se archivará.':'',
  'La planificación inicial y la revisión anterior se conservan.'
 ].filter(Boolean).join('\n');
 if(!confirm('¿Eliminar «'+item.name+'»?\n'+details))return;
 if(!unchanged())return;
 try{
  const next=ElitePlanning.derive(removal(gHydrate(rows),item.id));
  ElitePlanning.validate(next);
  if(!unchanged())return;
  const saved=await gCommit(next,{reschedule:false,removeId:item.id});
  if(saved&&sameContext()&&G2.selected===item.id)clearSelection();
 }catch(e){if(sameContext())gMessage(e.message,true)}
}
// One transactional endpoint creates/link tasks: no provisional client inserts.
gNew=function(){const rows=gRows(),chosen=selected(),parent=chosen&&Number(chosen.level||1)<3?chosen:null;dialogForm(`<form id="gNewForm"><div class="top"><h2>Nueva actividad</h2><button class="light" id="closeTask" type="button">✕</button></div><label>Nombre<input id="gnName" required maxlength="160"></label><label>Incluir en<select id="gnParent"><option value="">Nivel principal</option>${rows.filter(p=>isGroup(rows,p)&&Number(p.level||1)<3).map(p=>`<option value="${p.id}" ${p.id===parent?.id?'selected':''}>${esc(p.name)}</option>`).join('')}</select></label><div class="form-pair"><label>Inicio<input id="gnStart" type="date" required value="${planningToday()}"></label><label>Duración · días<input id="gnDuration" type="number" min="1" max="3660" step="1" value="1"></label></div><label><input id="gnMilestone" type="checkbox">Hito</label><label>Ponderación (%)<input id="gnWeight" type="number" min="0.01" max="100" step="0.01" value="${rows.length?10:100}"></label><div id="gnError" class="status err" role="status"></div><button class="dark" type="submit">Crear actividad</button></form>`);$g('gnMilestone').onchange=()=>{$g('gnWeight').disabled=$g('gnMilestone').checked;$g('gnDuration').disabled=$g('gnMilestone').checked};$g('gNewForm').onsubmit=async e=>{e.preventDefault();try{const next=gHydrate(rows),final=leaves(next).filter(p=>!p.milestone),milestone=$g('gnMilestone').checked,weight=milestone?0:Number($g('gnWeight').value),duration=milestone?1:Number($g('gnDuration').value),parent=next.find(p=>p.id===$g('gnParent').value);if(!milestone&&(!Number.isFinite(weight)||weight<=0||weight>100||final.length&&weight>=100))throw Error('Revisa la ponderación.');if(!final.length&&milestone)throw Error('Añade primero una actividad.');if(!Number.isInteger(duration)||duration<1||duration>3660)throw Error('Duración no válida.');if(!milestone&&final.length){const total=final.reduce((s,p)=>s+p.weight,0);final.forEach(p=>p.weight=p.weight/total*(100-weight));final.at(-1).weight+=100-weight-final.reduce((s,p)=>s+p.weight,0)}const previous=next.filter(p=>!isGroup(next,p)&&(p.parent_id||null)===(parent?.id||null)).at(-1),start=$g('gnStart').value;next.push({id:crypto.randomUUID(),name:$g('gnName').value.trim(),level:parent?Number(parent.level||1)+1:1,parent_id:parent?.id||null,start,end:gDate(gDay(start)+duration-1),weight:final.length?weight:100,milestone,section:parent?.section||'',depends_on:previous?[previous.id]:[],lag_days:0,observations:[],economic_observations:[],budget:null,request_status:'pending',activity_status:'pending'});if(parent){const created=next.pop(),ids=subtree(next,parent.id),at=Math.max(...next.map((p,i)=>ids.has(p.id)?i:-1))+1;next.splice(at,0,created)}const candidate=ElitePlanning.derive(next);ElitePlanning.validate(candidate);if(await gCommit(candidate))closeTaskDialog();else $g('gnError').textContent=G2.message}catch(error){$g('gnError').textContent=error.message}}};
// Project the canonical plan into the standard task groups without writing on navigation.
const baseHomeCards=homeCards;
homeCards=function(){const cards=baseHomeCards(),works=new Map(NATIVE_WORKS.filter(w=>!w.archived_at).map(w=>[w.id,w])),linked=new Set(),projected=[];
 for(const plan of WORK_PLANS){const work=works.get(plan.work_id);if(!work)continue;for(const p of plan.phases||[]){const group=isGroup(plan.phases,p)||p.is_group,task=cards.find(c=>c.id===p.task_id&&c.work_id===work.id&&!c.closed);if(p.task_id)linked.add(p.task_id);const reference=group||!task;projected.push({...task,id:reference?'gantt-reference-'+p.id:task.id,name:p.name,title:p.name,stage:'Gantt',category:'work',work_id:work.id,board:work,start:p.start,start_at:p.start+'T12:00:00Z',due_at:p.end+'T12:00:00Z',due:p.end+'T12:00:00Z',closed:false,ganttReference:reference,ganttLinkKind:linkKind(plan.phases,p,task),activity_id:p.id,priority:task?.priority||'normal',completed:reference?false:task.completed,status:reference?'pending':task.status})}}
 return [...cards.filter(c=>!linked.has(c.id)),...projected]};
root.homeGanttReference=function(c){return `<div class="home-row"><span aria-label="Referencia de Gantt" title="Referencia de Gantt">▾</span><button class="home-open" onclick="openGanttReference('${c.work_id}','${c.activity_id}')"><span class="home-copy"><span class="home-name">${esc(c.name)}</span><span class="home-work">${esc(c.board.name)} · Gantt · ${esc(c.ganttLinkKind==='group'?'Grupo':c.ganttLinkKind==='unlinked'?'Sin vincular':'Tarea no disponible')}</span></span><span class="home-date"><small>Inicio ${workDateLabel(c.start)}</small><small>Fin ${workDateLabel(c.due_at.slice(0,10))}</small></span><span class="home-chevron" aria-hidden="true">›</span></button></div>`};
root.openGanttReference=function(work,id){openPlanning(work);if(G2.work!==work)return;G2.criticalOnly=false;gRender();select(id);document.querySelector('.g-grid-row[data-row="'+id+'"]')?.scrollIntoView({block:'nearest',inline:'nearest'})};
// Preserve old bookmarks while rendering the normal task screen.
const baseTasks=tasks;tasks=function(filter=taskFilter){return baseTasks(filter==='gantt'?'all':filter)};
root.gBaselineView=function(){const plan=planOf(G2.work);dialogForm(`<div class="top"><h2>Planificación inicial</h2><button id="closeTask" class="light" type="button">✕</button></div><p class="small">Referencia fijada ${plan.baseline_at?esc(new Date(plan.baseline_at).toLocaleDateString('es-ES')):''}. Las revisiones contractuales se consultan desde «Cliente».</p><div class="gc-items">${(plan.baseline||[]).map(p=>`<article><b>${esc(p.name)}</b><span>${workDateLabel(p.start)} → ${workDateLabel(p.end)}</span></article>`).join('')}</div>`)};
// Contract planning and operational capacity reviews load only when explicitly opened.
root.gContractView=async function(){const work=G2.work,epoch=sessionEpoch;contractError='';try{const [versions,drafts]=await Promise.all([readAll('elite_contract_plan_versions','work_id=eq.'+work+'&order=revision.desc'),readAll('elite_contract_plan_drafts','work_id=eq.'+work)]);if(epoch!==sessionEpoch||G2.work!==work||mode!=='gantts')return;contractVersions=versions;contractDraft=drafts[0]||null;selectedVersion??=contractVersions[0]?.id;renderContract()}catch(e){if(epoch!==sessionEpoch||G2.work!==work||mode!=='gantts')return;contractError=e.message;renderContract()}};
function renderContract(){const version=contractVersions.find(v=>v.id===selectedVersion)||contractVersions[0],items=version?contractual(gRows(),version.items,planningToday(),gDay):[];dialogForm(`<div class="top"><h2>Planificación de cliente</h2><button id="closeTask" type="button" class="light">✕</button></div>${contractError?`<p class="err">No se pudieron cargar las versiones: ${esc(contractError)}</p>`:''}<select id="gcVersion" aria-label="Versión contractual">${contractVersions.map(v=>`<option value="${v.id}" ${v.id===version?.id?'selected':''}>Revisión ${v.revision} · ${esc(v.title)} · ${workDateLabel(v.approved_date)}</option>`).join('')}</select>${version?`<section class="gc-document"><h3>${esc(NATIVE_WORKS.find(w=>w.id===G2.work)?.name||'')}</h3><p>${esc(version.title)} · Revisión ${version.revision} · Aprobada ${workDateLabel(version.approved_date)}</p><p>${esc(version.approval_reason||'')}</p></section>`:''}<div class="gc-items">${items.map(p=>`<article><b>${esc(p.name)}</b><span>Aprobado: ${workDateLabel(p.start)} → ${workDateLabel(p.end)}</span><span>Actual: ${p.current_end?workDateLabel(p.current_start)+' → '+workDateLabel(p.current_end):'Sin actividad vinculada'}</span><span>${p.progress==null?'Sin mediciones suficientes':Math.round(p.progress)+' %'} · ${p.delay==null?'Sin comparación':p.delay>0?p.delay+' días de retraso':p.delay<0?-p.delay+' días de adelanto':'En plazo'}</span>${p.missing.length?'<small class="err">Hay vínculos retirados; revisar sin alterar la versión aprobada.</small>':''}</article>`).join('')||'<p>No hay planificación contractual aprobada.</p>'}</div><div class="form-actions"><button class="dark" id="gcNew" ${contractError?'disabled':''}>${contractDraft&&(!version||new Date(contractDraft.updated_at)>new Date(version.created_at))?'Editar propuesta':'Nueva revisión'}</button><button class="light" id="gcPrint" ${version?'':'disabled'}>Descargar PDF</button></div>`);$g('gcVersion').onchange=e=>{selectedVersion=e.target.value;renderContract()};$g('gcNew').onclick=contractEditor;$g('gcPrint').onclick=()=>{const bytes=TCContractPdf(NATIVE_WORKS.find(w=>w.id===G2.work),version,items,planningToday()),url=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'})),a=document.createElement('a');a.href=url;a.download='TU-CONTROLAS-planificacion-R'+version.revision+'.pdf';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000)};}
function contractEditor(){
 const rows=structuredClone(gRows()),work=G2.work,epoch=sessionEpoch,planRevision=planOf(work).revision,contractRevision=contractVersions[0]?.revision||0,draftRevision=contractDraft?.revision||0;
 const pendingDraft=contractDraft&&(!contractVersions[0]||new Date(contractDraft.updated_at)>new Date(contractVersions[0].created_at))?contractDraft:null;
 const saved=pendingDraft?.items||contractVersions[0]?.items?.map(p=>({...p,activity_ids:[p.source_activity_id]}))||[],byId=new Map(saved.map(p=>[p.activity_ids[0],p]));
 dialogForm(`<form id="gcForm"><div class="top"><h2>Propuesta de cliente</h2><button id="closeTask" type="button" class="light">✕</button></div><label>Referencia / título<input id="gcTitle" required maxlength="160" value="${esc(pendingDraft?.title||'')}"></label><p>Las fechas del cliente son independientes. Guardar una propuesta no la aprueba ni mueve el Gantt interno.</p><div class="gc-items">${rows.map(p=>{const item=byId.get(p.id);return `<article><label><input type="checkbox" name="gcRow" value="${p.id}" ${item||!saved.length&&!p.parent_id?'checked':''}>${esc(p.name)}${p.milestone?' · Hito':''}</label><small>Interno: ${workDateLabel(p.start)} → ${workDateLabel(p.end)}</small><div class="form-pair"><label>${p.milestone?'Fecha del hito':'Inicio cliente'}<input id="gcStart-${p.id}" type="date" required value="${item?.start||p.start}"></label>${p.milestone?'':`<label>Fin cliente<input id="gcEnd-${p.id}" type="date" required value="${item?.end||p.end}"></label>`}</div></article>`}).join('')}</div><label>Fecha de aprobación<input id="gcDate" type="date" max="${planningToday()}"></label><label>Motivo / referencia documental<textarea id="gcReason" maxlength="2000" placeholder="Correo, acta o documento con la aprobación del cliente"></textarea></label><label><input id="gcConfirmed" type="checkbox">El cliente ha aprobado estas fechas</label><div id="gcError" class="status err" role="status"></div><div class="form-actions"><button class="light" type="submit" value="draft">Guardar propuesta</button><button class="dark" type="submit" value="approve">Registrar aprobación · R${contractRevision+1}</button></div></form>`);
 let busy=false;const form=$g('gcForm');form.onsubmit=async e=>{e.preventDefault();if(busy)return;const live=()=>epoch===sessionEpoch&&G2.work===work&&mode==='gantts'&&$g('gcForm')===form;try{
 if(!live())return;const ids=[...document.querySelectorAll('input[name="gcRow"]:checked')].map(n=>n.value),items=rows.filter(p=>ids.includes(p.id)).map(p=>({name:p.name,start:$g('gcStart-'+p.id).value,end:p.milestone?$g('gcStart-'+p.id).value:$g('gcEnd-'+p.id).value,activity_ids:[p.id],milestone:!!p.milestone}));
 if(!items.length)throw Error('Selecciona al menos una actividad.');if(items.some(p=>!p.start||!p.end||p.end<p.start))throw Error('Revisa inicio y fin del cliente.');
 const approve=e.submitter?.value==='approve',title=$g('gcTitle').value,date=$g('gcDate').value,reason=$g('gcReason').value.trim();
 if(approve&&(!$g('gcConfirmed').checked||!date||!reason))throw Error('Registra la fecha, la referencia documental y la aprobación del cliente.');
 busy=true;form.querySelectorAll('input,textarea,button').forEach(n=>n.disabled=true);
 const result=await eliteRequest('/rest/v1/rpc/'+(approve?'elite_approve_contract_plan':'elite_save_contract_draft'),{method:'POST',body:JSON.stringify({target_work:work,expected_plan_revision:planRevision,...(approve?{expected_contract_revision:contractRevision,approval_date:date,approval_reason:reason}:{expected_draft_revision:draftRevision}),plan_title:title,plan_items:items})});
 if(!live())return;if(!approve){contractDraft=Array.isArray(result)?result[0]:result;contractEditor();$g('gcError').textContent='Propuesta guardada. Pendiente de aprobación del cliente.';return}
 closeTaskDialog();selectedVersion=null;await gContractView();
 }catch(error){if(live())$g('gcError').textContent=error.message}finally{busy=false;if(live())form.querySelectorAll('input,textarea,button').forEach(n=>n.disabled=false)}};
}
const rootContent=$g('content');let hold=null,drag=null,pinch=null,frame=null,suppress=0,resize=null;
// Keep the device search menu out of the board while preserving native editing.
rootContent.addEventListener('contextmenu',e=>{const target=e.target;if(!target.closest?.('.g-clean .g-board'))return;if(target.isContentEditable||target.closest('textarea,select,input:not([type=range]):not([type=checkbox]):not([type=radio]):not([type=button])'))return;e.preventDefault()});
function stop(){clearTimeout(hold);hold=null;cancelAnimationFrame(frame);drag?.ghost?.remove();document.querySelectorAll('.tc-dragging,.tc-drop-before,.tc-drop-after').forEach(n=>n.classList.remove('tc-dragging','tc-drop-before','tc-drop-after'));drag=null;resize=null}
function targetAt(){if(!drag?.active)return;const source=gRows().find(p=>p.id===drag.id),options=[...document.querySelectorAll('.g-grid-row')].filter(n=>{const p=gRows().find(p=>p.id===n.dataset.row);return p&&p.id!==drag.id&&(p.parent_id||null)===(source?.parent_id||null)});document.querySelectorAll('.tc-drop-before,.tc-drop-after').forEach(n=>n.classList.remove('tc-drop-before','tc-drop-after'));const best=options.reduce((a,n)=>!a||Math.abs(n.getBoundingClientRect().top+n.offsetHeight/2-drag.y)<Math.abs(a.getBoundingClientRect().top+a.offsetHeight/2-drag.y)?n:a,null);if(best){drag.target=best.dataset.row;drag.after=drag.y>best.getBoundingClientRect().top+best.offsetHeight/2;best.classList.add(drag.after?'tc-drop-after':'tc-drop-before')}}
function autoScroll(time){if(!drag?.active)return;const board=$g('gBoard'),box=board.getBoundingClientRect(),step=drag.lastScrollAt==null?12:Math.max(1,Math.min(180,(time-drag.lastScrollAt)*.72));drag.lastScrollAt=time;if(drag.y<box.top+45)board.scrollTop-=step;else if(drag.y>box.bottom-45)board.scrollTop+=step;targetAt();frame=requestAnimationFrame(autoScroll)}
rootContent.addEventListener('pointerdown',e=>{const row=e.target.closest('.g-grid-row'),handle=e.target.closest('.g-drag-handle'),column=e.target.closest('.g-column-resize');if(column){e.preventDefault();e.stopImmediatePropagation();resize={pointer:e.pointerId,index:Number(column.dataset.column),x:e.clientX,width:mobileColumns()?activityWidth():columnWidths()[Number(column.dataset.column)]};column.setPointerCapture(e.pointerId);return}if(!row||e.target.closest('input,select')||G2.busy||pinch)return;if(e.target.closest('.g-bar')&&G2.selected===row.dataset.row)return;e.stopImmediatePropagation();stop();if(handle){select(row.dataset.row);e.preventDefault();handle.setPointerCapture(e.pointerId);drag={view:root.tcGanttViewIdentity?.(),id:row.dataset.row,row,pointer:e.pointerId,epoch:sessionEpoch,owner:owner(),work:G2.work,revision:planOf(G2.work).revision,x:e.clientX,y:e.clientY,startY:e.clientY,active:false};return}if(e.button===0){holdOrigin={x:e.clientX,y:e.clientY};hold=setTimeout(()=>{select(row.dataset.row);gEdit(row.dataset.row);suppress=Date.now()+600;hold=null},500)}},true);
rootContent.addEventListener('pointermove',e=>{if(resize){if(e.pointerId!==resize.pointer)return;resizeColumn(resize.index,resize.width+e.clientX-resize.x);const workbench=document.querySelector('.g-clean'),w=mobileColumns()?[activityWidth()]:columnWidths();workbench.style.setProperty('--table-width',w.reduce((a,b)=>a+b,0)+'px');workbench.style.setProperty('--g-columns',w.map(n=>n+'px').join(' '));updateActivityLabels();gConnect();return}if(!drag){if(hold&&Math.hypot(e.clientX-holdOrigin.x,e.clientY-holdOrigin.y)>9){clearTimeout(hold);hold=null}return}if(e.pointerId!==drag.pointer)return;drag.y=e.clientY;if(!drag.active&&Math.abs(drag.y-drag.startY)>=7){drag.active=true;drag.row.classList.add('tc-dragging');drag.ghost=drag.row.cloneNode(true);drag.ghost.removeAttribute('data-row');drag.ghost.querySelectorAll('input').forEach(n=>n.removeAttribute('id'));drag.ghost.classList.add('tc-floating-row','g-clean');drag.ghost.style.cssText=columnStyle()+'display:grid;grid-template-columns:var(--table-width) 1fr;';const box=drag.row.getBoundingClientRect();Object.assign(drag.ghost.style,{left:box.left+'px',width:box.width+'px',top:(drag.y-24)+'px'});document.body.append(drag.ghost);frame=requestAnimationFrame(autoScroll)}if(drag.active){e.preventDefault();e.stopImmediatePropagation();drag.ghost.style.top=(drag.y-24)+'px';targetAt()}},true);
rootContent.addEventListener('pointerup',async e=>{if(resize&&e.pointerId!==resize.pointer)return;if(drag&&e.pointerId!==drag.pointer)return;clearTimeout(hold);hold=null;if(resize){persistColumns();resize=null;gRender();return}const d=drag;if(!d)return;stop();if(d.active){suppress=Date.now()+600;e.preventDefault();e.stopImmediatePropagation();if(d.target){if(d.view!==root.tcGanttViewIdentity?.()||d.epoch!==sessionEpoch||d.owner!==owner()||d.work!==G2.work||d.revision!==planOf(G2.work).revision||G2.busy||G2.draft)return;const rows=gHydrate(gRows()),next=reorder(rows,d.id,d.target,d.after);if(next!==rows)await gCommit(next,{reschedule:false})}}},true);
rootContent.addEventListener('pointercancel',e=>{if(resize&&e.pointerId!==resize.pointer)return;if(drag&&e.pointerId!==drag.pointer)return;if(resize){resizeColumn(resize.index,resize.width);stop();gRender();return}stop()},true);
rootContent.addEventListener('click',e=>{if(Date.now()<suppress&&e.target.closest('.g-clean')){e.preventDefault();e.stopImmediatePropagation();return}const action=e.target.closest('[data-g-action]');if(action){e.stopPropagation();const id=G2.selected;switch(action.dataset.gAction){case'edit':gEdit(id);break;case'compare':root.tcGanttVersionDetail?.(id);break;case'dependencies':gDependencies(id);break;case'resources':showGanttResources(id);break;case'group':showGanttGroupEditor(id,document.querySelector('.g-grid-row[data-row="'+id+'"]'));break;case'move':action.setAttribute('aria-pressed','true');document.querySelector('.g-grid-row[data-row="'+id+'"] .g-drag-handle')?.focus();gMessage('Arrastra el asa ⠿ de la fila hasta la posición deseada.');break;case'delete':removeSelected();break;default:clearSelection()}return}const row=e.target.closest('.g-grid-row');if(row&&!e.target.closest('input,select,.g-handle,.g-drag-handle')){e.preventDefault();e.stopImmediatePropagation();if(e.pointerType!=='touch'||e.target.closest('.g-bar'))select(row.dataset.row,true);return}if(!e.target.closest('.g-selection,.g-grid-row,.task-dialog'))clearSelection()},true);
// Escape exits selection and abandons drag without persisting a new order.
document.addEventListener('keydown',e=>{if(e.key==='Escape'){stop();clearSelection()}const row=e.target.closest?.('.g-grid-row');if(row&&row===e.target&&['Enter',' '].includes(e.key)){e.preventDefault();select(row.dataset.row,true);return}const column=e.target.closest?.('.g-column-resize');if(column&&['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();const i=Number(column.dataset.column);resizeColumn(i,(mobileColumns()?activityWidth():columnWidths()[i])+(e.key==='ArrowRight'?8:-8));persistColumns();gRender();document.querySelector('.g-column-resize[data-column="'+i+'"]')?.focus({preventScroll:true})}});
// Only the timeline accepts pinch zoom; the fixed activity column is outside that gesture.
function timelineTouch(host,x){const box=host.getBoundingClientRect(),table=host.querySelector('.g-table');return x>=box.left+(table?.getBoundingClientRect().width||0)&&x<=box.right}
function applyTimelinePinch(p,zoom,center){const sheet=p.host.querySelector('.g-sheet'),ratio=zoom/p.zoom,width=p.width*ratio;sheet.style.setProperty('--timeline',width+'px');sheet.style.setProperty('--grid-step',Math.max(72,p.px*ratio*7)+'px');sheet.dataset.px=p.px*ratio;for(const g of p.geometry){if(g.left!=null)g.el.style.left=g.left*ratio+'px';if(g.width!=null)g.el.style.width=g.width*ratio+'px'}p.host.scrollLeft=Math.max(0,p.day*p.px*ratio-(center-p.left-p.table));gConnect()}
rootContent.addEventListener('touchstart',e=>{if(e.touches.length!==2)return;const host=e.target.closest('.g-board');if(!host||![...e.touches].every(t=>timelineTouch(host,t.clientX)))return;e.preventDefault();stop();const box=host.getBoundingClientRect(),table=host.querySelector('.g-table').getBoundingClientRect().width,sheet=host.querySelector('.g-sheet'),center=(e.touches[0].clientX+e.touches[1].clientX)/2,px=Number(sheet.dataset.px);pinch={host,zoom:G2.zoom,distance:Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY),value:null,width:parseFloat(sheet.style.getPropertyValue('--timeline')),px,left:box.left,table,day:(host.scrollLeft+center-box.left-table)/px,geometry:[...host.querySelectorAll('.g-track,.g-axis span,.g-bar,.g-original,.g-today,.g-nonworking')].map(el=>({el,left:Number.isFinite(parseFloat(el.style.left))?parseFloat(el.style.left):null,width:el.classList.contains('milestone')?null:Number.isFinite(parseFloat(el.style.width))?parseFloat(el.style.width):null}))}}, {passive:false});
rootContent.addEventListener('touchmove',e=>{if(!pinch||e.touches.length!==2)return;e.preventDefault();pinch.value=Math.max(.25,Math.min(4,pinch.zoom*Math.hypot(e.touches[0].clientX-e.touches[1].clientX,e.touches[0].clientY-e.touches[1].clientY)/Math.max(1,pinch.distance)));applyTimelinePinch(pinch,pinch.value,(e.touches[0].clientX+e.touches[1].clientX)/2);$g('gSaveState').textContent='Escala '+Math.round(pinch.value*100)+' %'},{passive:false});
rootContent.addEventListener('touchend',e=>{if(!pinch||e.touches.length>=2)return;const p=pinch;pinch=null;if(p.value!=null){G2.zoom=p.value;savePref('zoom',p.value);gRender()}});
rootContent.addEventListener('touchcancel',()=>{const active=pinch;pinch=null;stop();if(active)gRender()});
rootContent.addEventListener('wheel',e=>{const board=e.target.closest('.g-board');if(!e.ctrlKey||!board||!timelineTouch(board,e.clientX))return;e.preventDefault();gSetZoom(e.deltaY<0?.1:-.1)},{passive:false});
// A touch swipe on a bar pans the timeline; dates are changed through the activity editor.
const desktopBarDrag=gDrag;gDrag=function(e,el){if(e.pointerType==='touch')return;return desktopBarDrag(e,el)};
// Add operational alerts alongside the existing Calendar action.
root.tcRefreshCapacity=async function(){const account=owner();try{const conflicts=ElitePlanning.capacity(capacityPlans(),CONTRACTORS).filter(c=>c.end>=planningToday());const next=await Promise.all(conflicts.map(async c=>{const encoded=new TextEncoder().encode(capacitySignature(c,WORK_PLANS)),hash=await crypto.subtle.digest('SHA-256',encoded);return {...c,key:'capacity-v1-'+[...new Uint8Array(hash)].map(b=>b.toString(16).padStart(2,'0')).join('')}}));const reviews=await readAll('elite_capacity_reviews','order=approved_at.desc');if(account!==owner())return;alerts=next;capacityReviews=reviews;alertsError='';updateBell()}catch(e){if(account!==owner())return;alertsError=e.message;updateBell()}};
function updateBell(){ $g('tcBell')?.remove(); }
root.tcShowCapacity=()=>capacityDialog();
function capacityDialog(){
 if(!session?.access_token)return;
 const dialog=dialogForm('<div class="top"><h2>Conflictos de disponibilidad</h2><button id="closeTask" class="light" type="button">✕</button></div><div id="gCapacityBody"></div>');
 tcRenderCapacity(dialog.querySelector('#gCapacityBody'));
}
root.tcRenderCapacity=function(target){
 const account=owner(),epoch=sessionEpoch,current=()=>target.isConnected&&account===owner()&&epoch===sessionEpoch;
 target.innerHTML=`${alertsError?'<p class="err">No se pudieron comprobar los avisos.</p><button class="light" id="gCapacityRetry">Reintentar</button>':alerts.map((c,i)=>{const acknowledged=capacityReviews.some(r=>r.alert_key===c.key);return `<article class="capacity-alert"><b>${esc(c.name)}</b><p>${c.works.map(id=>esc(NATIVE_WORKS.find(w=>w.id===id)?.name||'Obra')).join(' · ')}</p><p>${workDateLabel(c.start)} → ${workDateLabel(c.end)} · ${c.works.length} obras / capacidad ${c.capacity}</p>${acknowledged?'<small>Revisado · Está OK</small>':`<button data-capacity-ok="${i}" class="light">Está OK</button>`}</article>`}).join('')||'<p>Sin conflictos de disponibilidad pendientes.</p>'}<p class="small">Si cambian las actividades, fechas o capacidad implicadas, se solicitará una nueva revisión.</p><div id="gCapacityError" class="status err"></div>`;
 const retry=target.querySelector('#gCapacityRetry');if(retry)retry.onclick=async()=>{retry.disabled=true;await tcRefreshCapacity();if(current())tcRenderCapacity(target)};
 target.querySelectorAll('[data-capacity-ok]').forEach(button=>{
  const conflict=alerts[Number(button.dataset.capacityOk)];
  button.onclick=async()=>{
   if(!current()||button.disabled)return;
   button.disabled=true;
   try{
    await eliteRequest('/rest/v1/elite_capacity_reviews?on_conflict=user_id,alert_key',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({alert_key:conflict.key})});
    if(!current())return;
    await tcRefreshCapacity();
    if(!current())return;
    if(!capacityReviews.some(r=>r.alert_key===conflict.key))throw Error('No se pudo verificar la revisión.');
    tcRenderCapacity(target);
   }catch(e){if(current()){target.querySelector('#gCapacityError').textContent=e.message;button.disabled=false}}
  };
 });
};
let availabilityDraft=null;
function renderAvailabilityAction(){
 $g('gReviewAvailability')?.remove();
 const pending=availabilityDraft,status=$g('gSaveState');
 const current=()=>pending===availabilityDraft&&pending?.draft===G2.draft&&pending.work===G2.work&&pending.epoch===sessionEpoch&&pending.revision===planOf(pending.work).revision&&mode==='gantts'&&root.tcGanttViewIdentity?.().startsWith('updated:');
 const show=!!pending&&!!status&&current(),retry=$g('gRetryDraft');
 if(retry)retry.hidden=show;
 if(!show)return;
 const button=document.createElement('button');
 button.id='gReviewAvailability';button.type='button';button.className='light';
 button.textContent='Revisar disponibilidad';
 button.onclick=()=>{if(!current())return;if(pending.incidentReview)void gCommit(pending.draft,{reschedule:false,reviewActivity:pending.activity});else gEdit(pending.activity,{reviewDraft:true})};
 status.after(button);
}
const renderBeforeAvailability=gRender;
gRender=function(...args){const result=renderBeforeAvailability(...args);renderAvailabilityAction();return result};
root.tcClearOperationalState=function(){availabilityDraft=null;alerts=[];capacityReviews=[];contractVersions=[];contractDraft=null;selectedVersion=null;contractError='';alertsError='';updateBell()};
const baseLoad=load;load=async function(){await baseLoad();if(nativeReady)await tcRefreshCapacity()};
async function reviewQuickAssignment(rows,{work,epoch,revision,activity,reschedule}){
 const original=planOf(work),projected=reschedule?ElitePlanning.derive(scheduleLinked(gHydrate(rows))):rows;
 const previous=original.phases,byId=new Map(previous.map(row=>[row.id,row]));
 // Unchanged reservations and ordinary edits need no incident reads.
 if(!projected.some(row=>row.contractor_id&&root.tcAssignmentScheduleChanged(byId.get(row.id),row)))return {rows};
 const owner=session?.user?.id,view=root.tcGanttViewIdentity?.(),previousDraft=G2.draft;
 const current=()=>epoch===sessionEpoch&&owner===session?.user?.id&&work===G2.work&&mode==='gantts'&&
  view===root.tcGanttViewIdentity?.()&&revision===planOf(work).revision&&G2.draft===previousDraft;
 const payload={target_work:work,new_phases:projected};
 const hold=message=>{
  if(!current())return false;
  G2.draft=projected;availabilityDraft={activity,work,epoch,revision,draft:projected,incidentReview:true};
  gMessage(message,true);
  return false;
 };
 G2.busy=true;
 try{
  let review=await root.tcPlanAssignmentReview(payload,previous);
  if(!current())return false;
  if(!review.incidentGroups.length)return {rows};
  const known=capacityPlans();
  const proposed={work_id:work,phases:projected,working_calendar:original.working_calendar??null};
  // Keep the existing capacity/motive editor when a known limit is exceeded.
  if(ElitePlanning.capacity([...known.filter(p=>p.work_id!==work),proposed],CONTRACTORS).some(issue=>issue.works.includes(work)&&review.incidentGroups.some(g=>g.company===issue.contractor_id)))return {rows};
  const pairs=root.TCGanttOverlapPreview?.newlyIntroduced(known,CONTRACTORS,work,proposed)||[];
  for(let tries=0;tries<3;tries++){
   if(!await root.TCGanttOverlapSave.ask(pairs,payload,'gantt',review.incidentGroups))return hold('Asignación sin guardar. Se conserva el borrador.');
   if(!current())return false;
   const fresh=await root.tcPlanAssignmentReview(payload,previous);
   if(!current())return false;
   if(fresh.signature!==review.signature&&fresh.incidentGroups.length){review=fresh;continue;}
   const validated=structuredClone(projected),candidate={...payload,new_phases:validated};
   applyPlanAssignmentReview(candidate,fresh);
   return {rows:validated,initialReview:pairs.length?pairs:null,reschedule:false};
  }
  return hold('Las incidencias cambiaron. Revisa las asignaciones antes de guardar.');
 }catch{return hold('No se pudieron comprobar las asignaciones. Se conserva el borrador.')}
 finally{if(epoch===sessionEpoch&&work===G2.work){G2.busy=false;if(mode==='gantts')gRender()}}
}
const baseCommit=gCommit;
gCommit=async function(rows,options){
 const work=G2.work,epoch=sessionEpoch,revision=planOf(work).revision;
 availabilityDraft=null;
 if(options?.reviewActivity&&!G2.busy&&!G2.unconfirmed.has(work)&&root.tcGanttViewIdentity?.().startsWith('updated:')){
  const prepared=await reviewQuickAssignment(rows,{work,epoch,revision,activity:options.reviewActivity,reschedule:options.reschedule!==false});
  if(!prepared||work!==G2.work||epoch!==sessionEpoch||revision!==planOf(work).revision)return false;
  rows=prepared.rows;
  if(prepared.reschedule===false)options={...options,reschedule:false,initialReview:prepared.initialReview};
 }
 const ok=await baseCommit(rows,options);
 if(ok)await tcRefreshCapacity();
 else if(options?.reviewActivity&&G2.draft&&work===G2.work&&epoch===sessionEpoch&&revision===planOf(work).revision&&G2.message.startsWith('Conflicto de disponibilidad')){
  availabilityDraft={activity:options.reviewActivity,work,epoch,revision,draft:G2.draft};
 }
 renderAvailabilityAction();
 return ok;
};
window.addEventListener('resize',()=>{fittedTimelineWidth=null;if(mode==='gantts'&&document.querySelector('.g-clean'))gRender();else sizeBoard()});
updateBell();
})(typeof window==='undefined'?globalThis:window);
