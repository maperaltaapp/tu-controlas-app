(function(root){
'use strict';
const labels={
 'work-already-present':'La obra ya existe. No se sobrescribirá.',
 'existing-record-ids':'La copia contiene identificadores ya usados.',
 'company-dependency-missing':'Falta una empresa vinculada.',
 'company-dependency-different':'Cambió una empresa vinculada.',
 'shared-calendar-different':'Cambió el calendario compartido.',
 'financial-dependency-unverified':'No se pudieron comprobar las referencias económicas.',
 'work-ai-dependency-unplanned':'La obra contiene registros de IA que no se pueden recuperar por separado.'
};
function mount(host,{works,check,current=()=>true}){
 const doc=host.ownerDocument,label=doc.createElement('label'),select=doc.createElement('select'),
  status=doc.createElement('p'),action=doc.createElement('button');
 label.textContent='Verificar una obra de la copia ';
 select.setAttribute('aria-label','Verificar una obra de la copia');
 const add=(id,name)=>{const entry=doc.createElement('option');entry.value=id;entry.textContent=name;select.append(entry)};
 add('','Elegí una obra');
 for(const work of works) add(work.id,work.name||'Obra sin nombre');
 action.type='button';action.textContent='Comprobar obra';action.disabled=true;
 status.setAttribute('role','status');
 label.append(select);host.replaceChildren(label,action,status);
 let sequence=0;
 const live=()=>host.isConnected&&current();
 select.onchange=()=>{sequence++;action.disabled=!live()||!select.value;status.textContent=''};
 action.onclick=async()=>{
  if(!live()||!select.value||action.disabled)return;
  const id=select.value,attempt=++sequence,valid=()=>live()&&attempt===sequence&&select.value===id;
  action.disabled=true;status.textContent='Comprobando…';
  try{
   const result=await check(id,valid);if(!valid())return;
   if(result.workId!==id)throw Error('La comprobación no corresponde a esta obra.');
   const count=Object.values(result.counts).reduce((a,b)=>a+b,0);
   const content=result.checkedSubsetConsistent?
    'Datos comprobados: '+count+(count===1?' registro de esta obra.':' registros de esta obra.'):
    result.reasons.map(x=>labels[x]||'Hay una dependencia sin comprobar.').join(' ');
   status.textContent=content+' No se ha restaurado ningún dato.';
  }catch(error){if(valid())status.textContent='No se pudo comprobar la obra. No se ha restaurado ningún dato.'}
  finally{if(valid())action.disabled=false}
 };
 return {invalidate(){sequence++;action.disabled=true;status.textContent=''}};
}
function mountRecovery(host,{flow,confirm=root.confirm?.bind(root),current=()=>true}){
 host.replaceChildren();
 if(flow?.state!=='ready'||typeof confirm!=='function'||!current())return;
 const doc=host.ownerDocument,recover=doc.createElement('button'),check=doc.createElement('button'),status=doc.createElement('p');
 recover.type=check.type='button';
 recover.textContent='Recuperar esta obra';check.textContent='Comprobar el resultado';check.hidden=true;
 status.setAttribute('role','status');
 host.append(recover,check,status);
 const live=()=>host.isConnected&&current();
 function render(state){
  if(!live())return;
  recover.hidden=state!=='ready';check.hidden=state!=='unconfirmed';
  status.textContent=state==='unconfirmed'?'No se pudo confirmar. Comprobá el resultado antes de volver a intentarlo.':
   state==='confirmed'?'Recuperación verificada.':
   state==='cancelled'?'Recuperación cancelada. No se modificaron datos.':
   state==='blocked'?'La comprobación ya no es válida. Volvé a comprobar esta obra.':'';
 }
 recover.onclick=async()=>{
  if(!live()||recover.disabled)return;
  recover.disabled=true;
  try{
   const result=await flow.confirmAndRecover(p=>live()&&confirm('¿Recuperar «'+p.name+'» de esta copia?\n'+
    p.records+' registros. Copia '+p.sourceHash.slice(0,12)+'. No se sobrescriben otras obras.'));
   render(result.state);
  }catch{render('blocked');}
  finally{if(live())recover.disabled=false;}
 };
 check.onclick=async()=>{
  if(!live()||check.disabled)return;
  check.disabled=true;
  try{render((await flow.verify()).state);}catch{render('unconfirmed');}
  finally{if(live())check.disabled=false;}
 };
}
root.TCWorkRestorePreviewLab={mount,mountRecovery};
})(window);
