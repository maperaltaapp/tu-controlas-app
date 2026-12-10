/* Reviewed Gantt save. This candidate is not yet a beta release. */
(function(root){
'use strict';
const rpc='/rest/v1/rpc/';
const endpoints={
 gantt:['tc_save_gantt_reviewed','elite_save_gantt'],
 workCalendar:['tc_save_work_calendar_reviewed','elite_save_work_calendar'],
 commonCalendar:['tc_save_shared_holidays_reviewed','elite_save_shared_holidays']
};
const json=fields=>({method:'POST',body:JSON.stringify(fields)});
const date=/^\d{4}-\d{2}-\d{2}$/;
function details(error){
 let issues;
 try{issues=JSON.parse(error.details)}catch{return null;}
 return Array.isArray(issues)&&issues.length&&issues.every(item=>item&&typeof item.contractor_id==='string'&&
  date.test(item.from)&&date.test(item.to)&&Array.isArray(item.activities)&&item.activities.length===2&&
  item.activities.every(a=>a&&typeof a.work_id==='string'&&typeof a.id==='string'&&date.test(a.start)&&date.test(a.end)))?issues:null;
}
async function send(payload,{request=eliteRequest,review=ask,current=()=>true,entry='gantt',initialReview=null,incidentContext=null}={}){
 const [reviewed,legacy]=endpoints[entry];
 const guarded=entry==='gantt'&&incidentContext!==null;
 const next=guarded?'tc_save_gantt_assignments_reviewed':reviewed;
 let accepted=initialReview;
 while(current()){
  try{
   await request(rpc+next,json({...payload,accepted_overlaps:accepted,...(guarded?{incident_context:incidentContext}:{})}));
   return current();
  }catch(error){
   if(!current())return false;
   // Compatibility only for a definitively missing endpoint, never a network
   // error, denied call, review challenge or ambiguous response after writing.
   if(!guarded&&accepted===initialReview&&error.code==='PGRST202'&&error.status===404&&error.message.includes('public.'+next)){
    await request(rpc+legacy,json(entry==='commonCalendar'?{...payload,simulate:false}:payload));
    return current();
   }
   if(error.message!=='GANTT_AVAILABILITY_REVIEW')throw error;
   const issues=details(error);
   if(!issues)throw Error('No se pudieron leer las coincidencias de disponibilidad. No se guardó el cambio.');
   if(accepted&&JSON.stringify(accepted)===JSON.stringify(issues))throw Error('No se pudo confirmar la disponibilidad. Actualiza antes de reintentar.');
   if(!await review(issues,payload,entry)||!current())return false;
   accepted=issues;
  }
 }
 return false;
}
function ask(issues,payload,entry,incidentGroups=[]){
 const work=id=>NATIVE_WORKS.find(w=>w.id===id)?.name||'Obra';
 const company=id=>CONTRACTORS.find(c=>c.id===id)?.name||'Empresa';
 const phase=(a)=>((a.work_id===payload.target_work&&payload.new_phases?payload.new_phases:planOf(a.work_id).phases)||[]).find(p=>p.id===a.id)?.name||'Actividad';
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');
  dialog.className='task-dialog';
  dialog.id='tcGanttOverlapReview';
  dialog.setAttribute('aria-labelledby','tcGanttOverlapTitle');
  const history=incidentGroups.length&&incidentGroups.every(g=>g.rows.every(row=>row.status==='resolved'));
  const incidents=incidentGroups.length?'<section class="tc-assignment-incidents"><h3>'+
   (history?'Antecedentes resueltos':'Incidencias detectadas')+'</h3>'+
   incidentGroups.map(g=>'<strong>'+esc(g.name)+' ('+g.rows.length+')</strong>'+root.tcAssignmentIncidentList(g.rows)).join('')+'</section>':'';
  const availability=issues.length?'<p>Estas actividades coinciden. La empresa puede contar con equipos distintos.</p>'+
   '<ul>'+issues.map(i=>'<li><b>'+esc(company(i.contractor_id))+'</b>: '+esc(workDateLabel(i.from))+
    (i.from===i.to?'':' a '+esc(workDateLabel(i.to)))+'<br>'+
    i.activities.map(a=>esc(work(a.work_id)+' · '+phase(a))).join(' / ')+'</li>').join('')+'</ul>':'';
  dialog.innerHTML='<h2 id="tcGanttOverlapTitle">'+(issues.length?'Conflicto de disponibilidad':'Revisar asignaciones')+'</h2>'+incidents+availability+
   '<div class="top"><button type="button" class="light" data-overlap-edit autofocus>Modificar</button>'+
   '<button type="button" class="dark" data-overlap-accept>'+(entry==='gantt'?'Asignar igualmente':'Aplicar igualmente')+'</button></div>';
  const finish=value=>{dialog.remove();resolve(value);};
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false);},{once:true});
  dialog.addEventListener('close',()=>finish(false),{once:true});
  dialog.querySelector('[data-overlap-edit]').onclick=()=>finish(false);
  dialog.querySelector('[data-overlap-accept]').onclick=()=>finish(true);
  document.body.append(dialog);
  dialog.showModal();
 });
}
root.TCGanttOverlapSave={send,ask};
if(typeof sessionViewEnded==='function'){
 const previous=sessionViewEnded;
 sessionViewEnded=function(...args){
  document.getElementById('tcGanttOverlapReview')?.close();
  return previous(...args);
 };
}
if(typeof module!=='undefined')module.exports=root.TCGanttOverlapSave;
})(typeof window==='undefined'?globalThis:window);
