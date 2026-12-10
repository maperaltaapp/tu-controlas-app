(function(root){
'use strict';
const dateTime=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',dateStyle:'short',timeStyle:'short'});
const shortDate=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit',year:'2-digit'});
const formats=(at,formatter)=>at&&Number.isFinite(Date.parse(at))?formatter.format(new Date(at)):'Sin fecha registrada';
function events(card){
 return Array.isArray(card.completion_log)?card.completion_log.filter(event=>event&&typeof event.at==='string'):[];
}
function closing(card){
 if(card.checklistItem)return card.completed_at?{at:card.completed_at}:null;
 const event=events(card).at(-1);
 return event?.event==='completed'?event:null;
}
root.tcTaskClosing=closing;
root.tcTaskResolutionDialog=function(id){
 const card=homeCards().find(row=>row.id===id&&!row.closed&&taskDone(row));
 if(!card)return;
 const current=closing(card),history=events(card).slice(0,-1).reverse();
 const canAdd=!card.checklistItem&&current?.at&&!current.comment;
 const dialog=dialogForm(`<div class="top"><h2>Resolución</h2><button class="light" type="button" id="closeTask" aria-label="Cerrar">✕</button></div>
  <b>${esc(card.name)}</b><p class="small">${esc(formats(current?.at,dateTime))}</p>
  <p class="tc-resolution-comment">${esc(current?.comment||'Sin comentario registrado.')}</p>
  ${canAdd?'<form id="tcAddResolution"><label>Añadir resolución<textarea name="resolution" rows="3" maxlength="2000" required></textarea></label><div class="status err" role="status"></div><button class="light" type="submit">Guardar resolución</button></form>':''}
  ${history.length?`<details><summary>Historial de cierres y reaperturas</summary><ul>${history.map(event=>`<li>${event.event==='reopened'?'Reapertura':'Cierre'} · ${esc(formats(event.at,dateTime))}${event.comment?`<div class="tc-resolution-comment">${esc(event.comment)}</div>`:''}</li>`).join('')}</ul></details>`:''}`);
 dialog.setAttribute('aria-label','Resolución de tarea');
 if(canAdd){
  const form=dialog.querySelector('#tcAddResolution'),owner=session?.user?.id,epoch=sessionEpoch;
  const active=()=>!!owner&&owner===session?.user?.id&&epoch===sessionEpoch&&!!session?.access_token&&dialog.isConnected&&document.getElementById('taskDialog')===dialog;
  const field=form.elements.resolution,button=form.querySelector('button'),status=form.querySelector('[role=status]');
  const scope='id=eq.'+encodeURIComponent(id)+'&user_id=eq.'+encodeURIComponent(owner);
  let pending=null,stale=false;
  async function check(note){
   const rows=await readAll('elite_tasks',scope);
   if(!active())return 'inactive';
   const row=rows.length===1?rows[0]:null,last=row&&closing(row);
   if(!row||row.id!==id||row.user_id!==owner||(row.work_id??null)!==(card.work_id??null)||row.deleted_at||row.completed!==true||
      !row.updated_at||!last||last.at!==current.at||events(row).length!==events(card).length)return 'changed';
   if(row.updated_at!==card.updated_at&&last.comment===note){
    OWN_TASKS=OWN_TASKS.map(task=>task.id===id?row:task);
    DATA=nativeBoards();
    if(mode==='tasks')renderTaskResults();
    root.tcTaskResolutionDialog(id);
    return 'saved';
   }
   return row.updated_at===card.updated_at&&!last.comment?'unchanged':'changed';
  }
  const changed=()=>{
   stale=true;
   status.textContent='La tarea cambió. Vuelve a abrir la resolución antes de añadir otro comentario.';
  };
  const unconfirmed=()=>{
   field.readOnly=true;
   button.textContent='Comprobar';
   status.textContent='Guardado sin confirmar. Comprueba el comentario antes de repetir.';
  };
  form.onsubmit=async event=>{
   event.preventDefault();
   const note=pending??field.value.trim();
   if(!note||button.disabled||stale||!active())return;
   button.disabled=true;
   try{
    if(pending!==null){
     let state;
     try{state=await check(note)}catch{if(active())unconfirmed();return;}
     if(state==='changed'){changed();return;}
     if(state!=='unchanged')return;
    }
    pending=note;
    let failure=null;
    try{await eliteRequest('/rest/v1/rpc/tc_add_task_resolution',{method:'POST',body:JSON.stringify({task_id:id,expected_updated_at:card.updated_at,resolution:note})});}
    catch(error){failure=error;}
    if(!active())return;
    let state;
    try{state=await check(note)}catch{if(active())unconfirmed();return;}
    if(state==='changed'){changed();return;}
    if(state!=='unchanged')return;
    if(failure?.status>=400&&failure.status<500&&![408,409,429].includes(failure.status)){
     pending=null;field.readOnly=false;button.textContent='Guardar resolución';status.textContent=failure.message;return;
    }
    unconfirmed();
   }finally{if(active())button.disabled=stale;}
  };
 }
};
root.tcCompletedTaskRow=function(card){
 const close=closing(card),shown=close?formats(close.at,shortDate):'Sin fecha';
 const descriptor=formats(close?.at,dateTime);
 const button=`<button type="button" class="tc-resolution-icon${close?.comment?' has-comment':''}" aria-label="Ver resolución" title="Ver resolución" data-resolution="${esc(card.id)}" onclick="tcTaskResolutionDialog(this.dataset.resolution)"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M5 5h14v11h-8l-4 3v-3H5zM8 9h8m-8 3h6"/></svg></button>`;
 return homeRow(card).replace(/(<span class="home-date"[^>]*>).*?(<\/span><span class="home-state")/,(_,start,end)=>start+`<span title="${esc(descriptor)}">${esc(shown)}</span>`+end).replace(/<\/div>$/,button+'</div>');
};
root.tcAskTaskResolution=function(task){
 return new Promise(resolve=>{
  const dialog=document.createElement('dialog');
  dialog.className='task-dialog tc-resolution-modal';
  dialog.setAttribute('aria-label','Completar tarea');
  dialog.innerHTML=`<form><div class="top"><h2>Completar tarea</h2><button type="button" class="light" data-cancel aria-label="Cerrar">✕</button></div>
   <p class="small">${esc(task.title)}</p><label>Resolución opcional<textarea name="resolution" rows="3" maxlength="2000"></textarea></label>
   <div class="form-actions"><button class="dark" type="submit">Completar</button><button type="button" class="light" data-cancel>Cancelar</button></div></form>`;
  let resolution=null;
  dialog.querySelector('form').onsubmit=event=>{event.preventDefault();resolution=event.currentTarget.elements.resolution.value.trim();dialog.close()};
  dialog.querySelectorAll('[data-cancel]').forEach(button=>button.onclick=()=>dialog.close());
  dialog.addEventListener('close',()=>{dialog.remove();resolve(resolution)},{once:true});
  document.body.appendChild(dialog);
  dialog.showModal();
 });
};
})(window);
