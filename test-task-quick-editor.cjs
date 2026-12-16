// The localDateTime test double and expected timestamps below use UTC.
process.env.TZ='UTC';
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/task-quick-editor.js','utf8');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
assert.match(html,/src="task-quick-editor\.js(?:\?[^"]+)?"/);
assert.match(html,/href="task-quick-editor\.css(?:\?[^"]+)?"/);
const tid='00000000-0000-4000-8000-000000000001';
class Node{
 constructor(tag='div'){this.tagName=tag;this.children=[];this.attributes={};this.isConnected=true;this.className='';this.flags=new Set();this.classList={add:v=>this.flags.add(v),remove:v=>this.flags.delete(v),contains:v=>this.flags.has(v)}}
 setAttribute(k,v){this.attributes[k]=v}
 append(node){this.children.push(node)}
 remove(){this.isConnected=false}
 insertAdjacentElement(_pos,node){nodes.push(node)}
}
const nodes=[],hosts=[],listeners={},messages=[],patches=[];
const document={
 querySelectorAll(s){
  if(s.startsWith('.home-row.is-task-selected'))return hosts.filter(x=>x.classList.contains('is-task-selected'));
  if(s==='.tc-task-actions')return nodes.filter(x=>x.className==='tc-task-actions'&&x.isConnected);
  return [];
 },
 querySelector(s){return s.startsWith('.home-row.is-task-selected')?hosts.find(x=>x.classList.contains('is-task-selected'))||null:null},
 createElement:tag=>new Node(tag),
 addEventListener:(type,fn)=>{listeners[type]=fn}
};
let lastDialog=null,renderCount=0,accepted=false,failSave=false;
let task={id:tid,title:'Pedir mallas',due_at:'2026-11-23T18:00:00.000Z',start_at:'2026-11-19T09:00:00.000Z',remind_minutes:null,remind_at:null,extra_remind_at:[],recurrence:'none',stage:'General',completed:false,deleted_at:null,updated_at:'v1',priority:'normal'};
const formControls=()=>({
 title:{value:task.title,focus(){}},
 due:{value:task.due_at.slice(0,16)},
 reminder:{value:'none'},
 custom:{value:''},
 extra0:{value:task.extra_remind_at[0]?.slice(0,16)||''},
 extra1:{value:task.extra_remind_at[1]?.slice(0,16)||''}
});
function modal(content){
 const controls=formControls(),fields=[{disabled:false},{disabled:false}],close={onclick:null},remove={onclick:null},complete={onclick:null},cancel={onclick:null},error={textContent:''},customRow={hidden:true},reminderHint={hidden:true,textContent:''};
 const form={
  elements:controls,onsubmit:null,
  querySelector(s){return ({'[data-delete]':remove,'[data-complete]':content.includes('data-complete')?complete:null,'[data-cancel]':cancel,'#tcQuickError':error,'#tcQuickCustomRow':customRow,'#tcQuickReminderTime':reminderHint})[s]||null},
  querySelectorAll(){return fields},
 };
 const dialog={isConnected:true,querySelector(){return form}};
 lastDialog={content,form,dialog,error,close,remove,complete,cancel,fields,reminderHint};
 return dialog;
}
const sandbox={
 document,window:null,console,Date,Set,Math,Number,String,Array,Object,Error,
 OWN_TASKS:[task],CHECKLIST_ITEMS:[],WORK_PLANS:[],
 sessionEpoch:1,session:{user:{id:'owner-account'}},
 mode:'tasks',G2:{busy:false,draft:null,work:null},
 openTaskForm:()=>42,
 homeRow:()=>'<div class="home-row "><button class="home-open" data-hold-id="'+tid+'" onclick="void 0">Fila</button></div>',
 selectHeldForDelete:()=>99,
 deleteHeldItem:()=>7,
 editChecklistItem:()=>{},statusMessage:(s,err)=>messages.push({s,err}),
 localDateTime:v=>v?new Date(v).toISOString().slice(0,16):'',
 madridDay:v=>String(v).slice(0,10),
 esc:s=>String(s).replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;'),
 dialogForm:modal,closeTaskDialog:()=>{if(lastDialog)lastDialog.dialog.isConnected=false},
 patchNativeTask:async (t,data)=>{if(failSave)throw Error('La tarea cambió en otro dispositivo.');patches.push({...data});Object.assign(t,data,{updated_at:'v'+(patches.length+1)});return t},
 fetchOwnTasks:async()=>{},
 tasks:()=>{renderCount++},
 render:()=>{renderCount++},
 confirm:()=>accepted,
 tcCalendarForWork:()=>null,
 gHydrate:rows=>structuredClone(rows),
 };
sandbox.window=sandbox;sandbox.globalThis=sandbox;
vm.runInNewContext(source,sandbox,{filename:'task-quick-editor.js'});
async function main(){
 let completion;
 sandbox.completeNativeTask=async(row,view)=>{completion={row,view}};
 sandbox.openQuickTaskEditor(tid);
 assert.match(lastDialog.content,/Marcar como completada/);
 assert.match(lastDialog.content,/<label for="tcQuickName">Nombre<\/label><button[^>]+aria-label="Cerrar"/);
 assert.doesNotMatch(lastDialog.content,/<h[1-6]\b|tc-quick-top/);
 assert.match(lastDialog.content,/<summary>Más opciones<\/summary>/);
 await lastDialog.complete.onclick();
 assert.equal(completion.row.id,tid);
 assert.equal(completion.view.status,lastDialog.error);
 sandbox.closeTaskDialog();

 assert.match(sandbox.homeRow({own:true,id:tid}),/openQuickTaskEditor\(this\.dataset\.holdId\)/);
 assert.equal(sandbox.openTaskForm(null),42,'Crear tareas no debe cambiar');
 const row=new Node();row.classList.add('home-row');hosts.push(row);
 sandbox.selectHeldForDelete(row,'task',tid);
 assert.equal(row.classList.contains('is-task-selected'),true);
 let bar=document.querySelectorAll('.tc-task-actions').at(-1);
 assert.deepEqual(bar.children.map(b=>b.textContent),['Editar','Eliminar','Cancelar']);
 let deferredRenders=0;
 sandbox.tcAfterTaskInteraction(()=>deferredRenders++);
 assert.equal(deferredRenders,0,'Completar otra tarea conserva la selección activa');
 await bar.children[2].onclick({stopPropagation(){}});
 assert.equal(deferredRenders,1,'Cerrar la selección aplica el refresco pendiente');
 assert.equal(row.classList.contains('is-task-selected'),false,'Cancelar debe salir de selección');
 sandbox.selectHeldForDelete(row,'task',tid);
 listeners.pointerdown({target:{closest:()=>null}});
 assert.equal(row.classList.contains('is-task-selected'),false,'Pulsar fuera debe salir');
 sandbox.selectHeldForDelete(row,'task',tid);
 listeners.keydown({key:'Escape',preventDefault(){}});
 assert.equal(row.classList.contains('is-task-selected'),false,'Escape debe salir');
 sandbox.selectHeldForDelete(row,'task',tid);
 sandbox.selectHeldForDelete(row,'task',tid);
 assert.equal(row.classList.contains('is-task-selected'),false,'Pulsación repetida debe alternar selección');
 const checklistRow=new Node();checklistRow.classList.add('home-row');hosts.push(checklistRow);
 sandbox.CHECKLIST_ITEMS=[{id:'checklist-test-id',title:'Nuevo elemento',updated_at:'v1'}];
 sandbox.selectHeldForDelete(checklistRow,'task','checklist-test-id');
 const checklistMenu=document.querySelectorAll('.tc-task-actions').at(-1);
 assert.deepEqual(checklistMenu.children.map(b=>b.textContent),['Editar','Eliminar','Cancelar']);
 sandbox.renderTaskResults=()=>{};
 sandbox.eliteRequest=async(path,opts)=>{
  assert.match(path,/elite_work_checklist_items/);
  assert.equal(opts.method,'DELETE');
  return [sandbox.CHECKLIST_ITEMS[0]];
 };
 accepted=false;
 await checklistMenu.children[1].onclick({stopPropagation(){}});
 assert.equal(sandbox.CHECKLIST_ITEMS.length,1);
 accepted=true;
 await checklistMenu.children[1].onclick({stopPropagation(){}});
 assert.equal(sandbox.CHECKLIST_ITEMS.length,0);

 sandbox.tcClearTaskSelection();
 sandbox.openQuickTaskEditor(tid);
 assert.doesNotMatch(lastDialog.content,/<h[1-6][^>]*>\s*Editar/i);
 assert.match(lastDialog.content,/aria-label="Datos de tarea"/);
 assert.match(lastDialog.content,/<label for="tcQuickName">Nombre<\/label>/);
 assert.match(lastDialog.content,/>Vencimiento<input/);
 assert.match(lastDialog.content,/>Recordatorio<select/);
 assert.doesNotMatch(lastDialog.content,/name="status"|name="priority"|name="work_id"/);
 lastDialog.form.elements.title.value='Pedir mallas corregidas';
 lastDialog.form.elements.due.value='2026-11-25T19:30';
 lastDialog.form.elements.reminder.value='60';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.deepEqual(Object.keys(patches.at(-1)).sort(),['due_at','remind_at','remind_minutes','title']);
 assert.equal(task.priority,'normal');
 assert.equal(task.title,'Pedir mallas corregidas');
 assert.equal(renderCount,1);
 sandbox.openQuickTaskEditor(tid);
 lastDialog.form.elements.title.value='Solo nombre';
 // Same minute due date must not spuriously update the timestamp.
 lastDialog.form.elements.due.value='2026-11-25T19:30';
 lastDialog.form.elements.reminder.value='60';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.deepEqual(Object.keys(patches.at(-1)),['title']);
 const future='2099-01-01T09:30';
 sandbox.openQuickTaskEditor(tid);
 lastDialog.form.elements.reminder.value='60';
 lastDialog.form.elements.extra0.value=future;
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.equal(task.extra_remind_at[0],future+':00.000Z','Guarda el aviso adicional');
 sandbox.openQuickTaskEditor(tid);
 lastDialog.form.elements.reminder.value='60';
 lastDialog.form.elements.extra0.value='';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.equal(task.extra_remind_at.length,0,'Quita el aviso adicional sin quitar el principal');
 const realCopy=structuredClone(task);
 sandbox.openQuickTaskEditor(tid);
 let controls=lastDialog.form.elements;
 controls.due.value='2099-01-02T18:30';
 controls.reminder.value='60';controls.reminder.onchange();
 assert.equal(lastDialog.reminderHint.textContent,'Aviso: 02/01/2099 a las 17:30');
 controls.extra0.value='2099-01-02T17:00';
 controls.extra1.value='2099-01-02T17:30';
 let attemptsBefore=patches.length;
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.equal(patches.length,attemptsBefore);
 assert.equal(lastDialog.error.textContent,'Aviso 3 coincide con el recordatorio principal (02/01/2099 a las 17:30). Elige otra hora.');
 controls.extra1.value='2099-01-02T17:00';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.equal(patches.length,attemptsBefore);
 assert.match(lastDialog.error.textContent,/Aviso 3 coincide con el aviso 2/);
 controls.extra1.value='2099-01-02T17:15';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.deepEqual(Array.from(patches.at(-1).extra_remind_at),['2099-01-02T17:00:00.000Z','2099-01-02T17:15:00.000Z']);
 assert.equal(patches.length,attemptsBefore+1);
 Object.assign(task,realCopy);
 const before=patches.length;
 sandbox.openQuickTaskEditor(tid);
 lastDialog.cancel.onclick();
 assert.equal(patches.length,before,'Cancelar formulario no debe escribir');
 sandbox.openQuickTaskEditor(tid);failSave=true;
 lastDialog.form.elements.title.value='Cambio rechazado';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.match(lastDialog.error.textContent,/cambió/);
 assert.equal(lastDialog.dialog.isConnected,true);
 assert.equal(lastDialog.fields.every(f=>f.disabled===false),true,'Se deben recuperar controles tras error');
 failSave=false;
 // A lost response after saving a standalone title can be verified without a second write.
 const originalPatch=sandbox.patchNativeTask,oldRead=sandbox.readAll;
 let serverTitle=task.title,serverRevision=task.updated_at,attempts=0,reads=0;
 const titleField='Nombre sin respuesta QA';
 sandbox.patchNativeTask=async(_row,data)=>{attempts++;serverTitle=data.title;serverRevision='committed';throw Error('Sin conexión');};
 sandbox.readAll=async (table,query)=>{
  reads++;assert.equal(table,'elite_tasks');assert.equal(query,'id=eq.'+tid);
  return [{id:tid,user_id:'owner-account',title:serverTitle,updated_at:serverRevision,deleted_at:null}];
 };
 sandbox.openQuickTaskEditor(tid);
 lastDialog.form.elements.title.value=titleField;
 lastDialog.form.elements.reminder.value='60';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.equal(lastDialog.dialog.isConnected,false,'A verified title closes the editor even when the PATCH response was lost');
 assert.equal(attempts,1);
 assert.equal(reads,1);
 sandbox.patchNativeTask=async()=>{attempts++;throw Error('La tarea cambió en otro dispositivo.');};
 serverTitle='Nombre concurrente';serverRevision='remote-newer';
 sandbox.openQuickTaskEditor(tid);
 lastDialog.form.elements.title.value='No sobrescribir QA';
 lastDialog.form.elements.reminder.value='60';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.equal(lastDialog.dialog.isConnected,true);
 assert.match(lastDialog.error.textContent,/cambió/);
 assert.equal(serverTitle,'Nombre concurrente');assert.equal(attempts,2);assert.equal(reads,2);
 sandbox.patchNativeTask=originalPatch;sandbox.readAll=oldRead;
 accepted=false;
 assert.equal(await sandbox.deleteHeldItem('task',tid),false,'Cancelar borrado no modifica datos');
 assert.equal(patches.length,before);
 accepted=true;
 sandbox.selectHeldForDelete(row,'task',tid);
 sandbox.tcAfterTaskInteraction(()=>deferredRenders++);
 assert.equal(deferredRenders,1,'La respuesta al completar otras tareas no cierra las acciones');
 await document.querySelectorAll('.tc-task-actions').at(-1).children[1].onclick({stopPropagation(){}});
 assert.equal(deferredRenders,2);
 assert.ok(task.deleted_at,'Borrado reversible usa deleted_at');
 assert.deepEqual(Object.keys(patches.at(-1)),['deleted_at']);
 assert.equal(sandbox.OWN_TASKS[0].id,tid,'Nunca modifica otras tareas');
 sandbox.openQuickTaskEditor(tid);
 assert.match(lastDialog.content,/>Restaurar</,'Una tarea archivada tiene acción de recuperación');
 await lastDialog.remove.onclick();
 assert.equal(task.deleted_at,null,'La tarea vuelve a Activas al restaurarla');
 assert.deepEqual(Object.keys(patches.at(-1)),['deleted_at']);
 const gantt={...task,id:'00000000-0000-4000-8000-000000000002',title:'Montaje de arquetas',stage:'Gantt',due_at:'2026-12-05T12:00:00.000Z',start_at:'2026-12-01T12:00:00.000Z',remind_minutes:null,deleted_at:null};
 sandbox.OWN_TASKS.push(gantt);
 sandbox.WORK_PLANS.push({work_id:'obra-prueba',phases:[
  {id:'actividad-a',task_id:gantt.id,name:gantt.title,start:'2026-12-01',end:'2026-12-05',depends_on:[]},
  {id:'actividad-b',task_id:'otra',name:'Actividad sucesora',start:'2026-12-07',end:'2026-12-08',depends_on:['actividad-a']}
 ]});
 sandbox.openQuickTaskEditor(gantt.id);
 lastDialog.form.elements.title.value=gantt.title;
 lastDialog.form.elements.due.value='2026-12-09';
 lastDialog.form.elements.reminder.value='none';
 const beforeGantt=patches.length;
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.match(lastDialog.error.textContent,/sucesoras/,'Debe proteger los vínculos de planificación');
 assert.equal(patches.length,beforeGantt,'No se modifica la tarea al rechazar una fecha Gantt');
 assert.match(lastDialog.content,/5 minutos antes/,'Preservar intervalos existentes de recordatorio');
 // An editor from a previous login must not save anything under a different account.
 sandbox.openQuickTaskEditor(tid);
 const savedEpoch=sandbox.sessionEpoch,savedSession=sandbox.session,oldPatches=patches.length,oldRender=renderCount;
 sandbox.sessionEpoch=2;sandbox.session={user:{id:'second-account'}};
 lastDialog.form.elements.title.value='NO guardar cuenta antigua';
 await lastDialog.form.onsubmit({preventDefault(){}});
 assert.equal(patches.length,oldPatches,'No escribir en otra sesión después de abrir editor');
 assert.equal(renderCount,oldRender,'No renderizar datos de la sesión anterior');
 sandbox.sessionEpoch=savedEpoch;sandbox.session=savedSession;
 // A request already in flight may complete after logout; it cannot reopen or redraw the next account.
 sandbox.openQuickTaskEditor(tid);
 let releaseWrite;
 const previousPatch=sandbox.patchNativeTask;
 let wasCalled;
 const enteredWrite=new Promise(resolve=>wasCalled=resolve);
 sandbox.patchNativeTask=async(task,data)=>{
   wasCalled();
   await new Promise(resolve=>{releaseWrite=resolve});
   return {...task,...data};
 };
 lastDialog.form.elements.title.value='Guardado simultáneo con cierre de sesión';
 const renderedBefore=renderCount,priorMessages=messages.length,dialogAtStart=lastDialog.dialog;
 const request=lastDialog.form.onsubmit({preventDefault(){}});
 await enteredWrite;
 sandbox.sessionEpoch=3;sandbox.session={user:{id:'new-owner'}};
 releaseWrite();
 await request;
 assert.equal(renderCount,renderedBefore,'La respuesta tardía no debe redibujar pantalla ajena');
 assert.equal(messages.length,priorMessages,'No mostrar mensajes de una cuenta diferente');
 assert.equal(dialogAtStart.isConnected,true,'No cerrar involuntariamente el diálogo de otra cuenta');
 sandbox.patchNativeTask=previousPatch;
 sandbox.sessionEpoch=savedEpoch;sandbox.session=savedSession;
 // Deletion started under A must not refresh or redraw B after its write returns.
 const initialPatch=sandbox.patchNativeTask,initialFetch=sandbox.fetchOwnTasks;
 let startDeleting,finishDeleting;
 const deletionStarted=new Promise(resolve=>startDeleting=resolve);
 let unexpectedReads=0;
 sandbox.patchNativeTask=async (row,data)=>{startDeleting();return new Promise(resolve=>{finishDeleting=()=>resolve({...row,...data})});};
 sandbox.fetchOwnTasks=async()=>{unexpectedReads++};
 const beforeDeletionRender=renderCount,beforeDeletionMessages=messages.length;
 const oldTaskSession=sandbox.session,oldTaskEpoch=sandbox.sessionEpoch;
 const slowDelete=sandbox.deleteHeldItem('task',tid);await deletionStarted;
 sandbox.sessionEpoch=oldTaskEpoch+10;sandbox.session={user:{id:'another-account'}};
 finishDeleting();
 assert.equal(await slowDelete,false,'Old-account deletion must stop after session changed');
 assert.equal(unexpectedReads,0,'No data refresh under the new owner');
 assert.equal(renderCount,beforeDeletionRender,'Do not redraw another owner from a late deletion');
 assert.equal(messages.length,beforeDeletionMessages,'No stale success toast');
 sandbox.sessionEpoch=oldTaskEpoch;sandbox.session=oldTaskSession;

 // The same rule applies when the data refresh, rather than the write, is delayed.
 sandbox.patchNativeTask=async(row,data)=>({...row,...data});
 let releaseRead,enteredRead;const readStarted=new Promise(resolve=>enteredRead=resolve);
 sandbox.fetchOwnTasks=async()=>{enteredRead();await new Promise(resolve=>releaseRead=resolve)};
 const readingDelete=sandbox.deleteHeldItem('task',tid);await readStarted;
 const renderWhileReading=renderCount,messagesWhileReading=messages.length;
 sandbox.sessionEpoch=oldTaskEpoch+11;sandbox.session={user:{id:'another-account'}};
 releaseRead();assert.equal(await readingDelete,false);
 assert.equal(renderCount,renderWhileReading);
 assert.equal(messages.length,messagesWhileReading);
 sandbox.sessionEpoch=oldTaskEpoch;sandbox.session=oldTaskSession;
 sandbox.fetchOwnTasks=initialFetch;sandbox.patchNativeTask=initialPatch;

 // A failed reminder write after the Gantt write must retry only the reminder.
 let ganttSaves=0;
 sandbox.gCommit=async rows=>{
  ganttSaves++;
  sandbox.WORK_PLANS[0].phases=rows;
  gantt.title=rows[0].name;
  return true;
 };
 sandbox.openQuickTaskEditor(gantt.id);
 const form=lastDialog.form;
 form.elements.title.value='Montaje de arquetas revisado';
 form.elements.due.value='2026-12-05';
 form.elements.reminder.value='15';
 failSave=true;
 await form.onsubmit({preventDefault(){}});
 assert.match(lastDialog.error.textContent,/Se guardó el Gantt/);
 assert.equal(ganttSaves,1);
 failSave=false;
 await form.onsubmit({preventDefault(){}});
 assert.equal(ganttSaves,1,'El reintento solo debe guardar el aviso pendiente');
 assert.equal(gantt.remind_minutes,15);

 // A delayed Gantt save must not refresh the next account once it finishes.
 sandbox.ElitePlanning={derive:rows=>rows,validate:()=>{}};
 sandbox.TCGantt={removal:(rows,id)=>rows.filter(row=>row.id!==id)};
 let finishCommit,enterCommit;
 const commitStarted=new Promise(resolve=>{enterCommit=resolve});
 sandbox.gCommit=async()=>{enterCommit();await new Promise(resolve=>{finishCommit=resolve});return true};
 let postCommitReads=0;
 sandbox.fetchOwnTasks=async()=>{postCommitReads++};
 const ganttDelete=sandbox.deleteHeldItem('task',gantt.id);await commitStarted;
 sandbox.sessionEpoch=oldTaskEpoch+12;sandbox.session={user:{id:'another-account'}};
 finishCommit();
 assert.equal(await ganttDelete,false);
 assert.equal(postCommitReads,0);
 sandbox.sessionEpoch=oldTaskEpoch;sandbox.session=oldTaskSession;

 console.log('PASS: selección cancelable, editor mínimo, borrado/restauración, Gantt y aislamiento de sesión en guardado y borrado tardío');
}
main().catch(e=>{console.error(e);process.exitCode=1});
