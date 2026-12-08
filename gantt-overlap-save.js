/* Reviewed Gantt save. This candidate is not yet a beta release. */
(function(root){
'use strict';
const newRoute='/rest/v1/rpc/tc_save_gantt_reviewed';
const legacyRoute='/rest/v1/rpc/elite_save_gantt';
const json=fields=>({method:'POST',body:JSON.stringify(fields)});
const date=/^\d{4}-\d{2}-\d{2}$/;
function details(error){
 let issues;
 try{issues=JSON.parse(error.details)}catch{return null;}
 return Array.isArray(issues)&&issues.length&&issues.every(item=>item&&typeof item.contractor_id==='string'&&
  date.test(item.from)&&date.test(item.to)&&Array.isArray(item.activities)&&item.activities.length===2&&
  item.activities.every(a=>a&&typeof a.work_id==='string'&&typeof a.id==='string'&&date.test(a.start)&&date.test(a.end)))?issues:null;
}
async function send(payload,{request=eliteRequest,review=ask,current=()=>true}={}){
 let accepted=null;
 while(current()){
  try{
   await request(newRoute,json({...payload,accepted_overlaps:accepted}));
   return current();
  }catch(error){
   if(!current())return false;
   // Compatibility only for a definitively missing endpoint, never a network
   // error, denied call, review challenge or ambiguous response after writing.
   if(accepted===null&&error.code==='PGRST202'&&error.status===404&&error.message.includes('tc_save_gantt_reviewed')){
    await request(legacyRoute,json(payload));
    return current();
   }
   if(error.message!=='GANTT_AVAILABILITY_REVIEW')throw error;
   const issues=details(error);
   if(!issues)throw Error('No se pudieron leer las coincidencias de disponibilidad. No se guardó el cambio.');
   if(accepted&&JSON.stringify(accepted)===JSON.stringify(issues))throw Error('No se pudo confirmar la disponibilidad. Actualiza antes de reintentar.');
   if(!await review(issues,payload)||!current())return false;
   accepted=issues;
  }
 }
 return false;
}
function ask(issues,payload){
 const work=id=>NATIVE_WORKS.find(w=>w.id===id)?.name||'Obra';
 const company=id=>CONTRACTORS.find(c=>c.id===id)?.name||'Empresa';
 const phase=(a)=>((a.work_id===payload.target_work?payload.new_phases:planOf(a.work_id).phases)||[]).find(p=>p.id===a.id)?.name||'Actividad';
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');
  dialog.className='task-dialog';
  dialog.id='tcGanttOverlapReview';
  dialog.setAttribute('aria-labelledby','tcGanttOverlapTitle');
  dialog.innerHTML='<h2 id="tcGanttOverlapTitle">Conflicto de disponibilidad</h2><p>Estas actividades coinciden. La empresa puede contar con equipos distintos.</p>'+
   '<ul>'+issues.map(i=>'<li><b>'+esc(company(i.contractor_id))+'</b>: '+esc(workDateLabel(i.from))+
    (i.from===i.to?'':' a '+esc(workDateLabel(i.to)))+'<br>'+
    i.activities.map(a=>esc(work(a.work_id)+' · '+phase(a))).join(' / ')+'</li>').join('')+'</ul>'+
   '<div class="top"><button type="button" class="light" data-overlap-edit autofocus>Modificar</button>'+
   '<button type="button" class="dark" data-overlap-accept>Asignar igualmente</button></div>';
  const finish=value=>{dialog.remove();resolve(value);};
  dialog.addEventListener('cancel',e=>{e.preventDefault();finish(false);},{once:true});
  dialog.addEventListener('close',()=>finish(false),{once:true});
  dialog.querySelector('[data-overlap-edit]').onclick=()=>finish(false);
  dialog.querySelector('[data-overlap-accept]').onclick=()=>finish(true);
  document.body.append(dialog);
  dialog.showModal();
 });
}
root.TCGanttOverlapSave={send};
if(typeof sessionViewEnded==='function'){
 const previous=sessionViewEnded;
 sessionViewEnded=function(...args){
  document.getElementById('tcGanttOverlapReview')?.close();
  return previous(...args);
 };
}
if(typeof module!=='undefined')module.exports=root.TCGanttOverlapSave;
})(typeof window==='undefined'?globalThis:window);
