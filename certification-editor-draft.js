/* Integration prototype: activated by the isolated test configuration only. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCCertificationDraft=api;})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const rpc=(request,name,body)=>request('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(body)});
const money=raw=>{
 if(raw===null)return null;
 const value=typeof raw==='number'||typeof raw==='string'?String(raw):'';
 if(!/^\d{1,11}(?:\.\d{1,2})?$/.test(value)||Number(value)>1e10)throw Error('Importe certificado no válido.');
 return Number(value);
};
function dateOk(value){return typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&value>='2000-01-01'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;}
async function features(request){
 const response=await rpc(request,'tc_certification_features',{});
 const reading=response?.certification_checkpoint===1&&response?.backup_version===5;
 return {reading,writing:reading&&response.certification_write===true};
}
const availability=async request=>(await features(request)).reading;
async function at(request,work,cut){
 if(!dateOk(cut))throw Error('Fecha de corte no válida.');
 return money(await rpc(request,'tc_certified_at_cut',{target_work:work,target_cutoff:cut}));
}
async function revision(request,work,owner){
 const rows=await request('/rest/v1/tc_certification_checkpoints?select=work_id,user_id,revision&work_id=eq.'+encodeURIComponent(work)+'&order=revision.desc&limit=1');
 if(!Array.isArray(rows)||rows.length>1||rows.some(r=>r.work_id!==work||r.user_id!==owner||!Number.isSafeInteger(r.revision)||r.revision<1))throw Error('No se pudo verificar el historial de certificación.');
 return rows[0]?.revision??0;
}
function sameCheckpoint(row,work,owner,attempt){
 return row?.id===attempt.id&&row.user_id===owner&&row.work_id===work&&row.cutoff===attempt.cut
  &&row.revision===attempt.version+1&&money(row.amount)===attempt.total;
}
async function confirmCheckpoint(request,work,owner,attempt){
 const q=new URLSearchParams({select:'id,user_id,work_id,cutoff,revision,amount',id:'eq.'+attempt.id,user_id:'eq.'+owner,work_id:'eq.'+work,limit:'2'});
 const rows=await request('/rest/v1/tc_certification_checkpoints?'+q);
 if(!Array.isArray(rows)||rows.length>1)throw Error('No se pudo verificar el guardado.');
 if(!rows.length)return null;
 if(!sameCheckpoint(rows[0],work,owner,attempt)){
  const error=Error('Ese guardado no coincide. Vuelve a abrir la obra sin guardar de nuevo.');error.status=409;throw error;
 }
 return rows[0];
}
async function save(request,work,owner,attempt){
 const {cut,total,id,version}=attempt;
 if(!dateOk(cut)||money(total)===null||typeof id!=='string'||!Number.isSafeInteger(version)||version<0)throw Error('Revisa la fecha y el importe.');
 const row=await rpc(request,'tc_record_certification_checkpoint',{target_work:work,target_cutoff:cut,total,request_id:id,expected_revision:version});
 if(!sameCheckpoint(row,work,owner,attempt))throw Error('No se pudo confirmar la certificación.');
 return row;
}
function mount(host,{request,work,owner,today,cut,guard=()=>host.isConnected,onBusy=()=>{},onSaved=()=>{},newId=()=>crypto.randomUUID()}){
 host.innerHTML='<div class="ec-contract-fields"><label>Fecha de cierre<input type="date" data-cert-date min="2000-01-01"></label>'+
  '<label>Certificado acumulado (€)<input type="number" step="0.01" min="0" max="10000000000" data-cert-amount></label></div>'+
  '<button type="button" class="dark" data-cert-save disabled>Guardar certificación</button><p role="status" data-cert-status></p>';
 const day=host.querySelector('[data-cert-date]'),amount=host.querySelector('[data-cert-amount]'),button=host.querySelector('[data-cert-save]'),status=host.querySelector('[data-cert-status]');
 day.max=today;day.value=dateOk(cut)&&cut<=today?cut:today;
 let loaded=false,saving=false,sequence=0,expected=0,pending=null;
 const ui=()=>{day.disabled=saving||!!pending;amount.disabled=!loaded||saving||!!pending;button.disabled=!loaded||saving;};
 async function load(){
  const ticket=++sequence,on=day.value;if(!guard()||saving||pending)return;
  loaded=false;ui();status.textContent='Consultando certificación…';
  let can;
  try{can=await features(request);if(!guard()||ticket!==sequence)return;
   if(!can.reading)throw Error('Historial no disponible.');
   // Bracket the amount with revisions. Parallel reads can leave a stale amount
   // paired with a newer revision if another editor commits between requests.
   for(let tries=0;tries<2;tries++){
    const before=await revision(request,work,owner);
    if(!guard()||ticket!==sequence)return;
    const value=await at(request,work,on);
    if(!guard()||ticket!==sequence)return;
    const after=await revision(request,work,owner);
    if(!guard()||ticket!==sequence)return;
    if(before!==after)continue;
    expected=after;amount.value=value===null?'':String(value);loaded=can.writing;status.textContent=can.writing?'':'Registro de certificaciones temporalmente en solo lectura.';return;
   }
   amount.value='';status.textContent='La certificación está cambiando. Vuelve a seleccionar la fecha.';
  }catch{if(guard()&&ticket===sequence){amount.value='';status.textContent='No se pudo consultar la certificación.';}}
  finally{if(guard()&&ticket===sequence)ui();}
 }
 day.onchange=()=>void load();
 button.onclick=async()=>{
  if(!guard()||!loaded||saving)return;
  const retry=!!pending;
  if(!pending){
   try{
    const total=money(amount.value);
    if(!dateOk(day.value)||day.value>today||total===null)throw Error('Revisa la fecha y el importe.');
    pending={cut:day.value,total,id:newId(),version:expected};
   }catch(error){status.textContent=error.message;return;}
  }
  saving=true;ui();onBusy(true);status.textContent='Guardando certificación…';
  const attempt=pending;
  try{
   // Recover an exact committed row using only SELECT. This still works
   // if an already-open editor loses write access before retrying.
   let row;
   if(retry){
    row=await confirmCheckpoint(request,work,owner,attempt);
    if(!guard())return;
    if(!row){
     const can=await features(request);
     if(!guard())return;
     if(!can.writing){
      status.textContent='Registro en solo lectura. No se encontró un guardado confirmado.';return;
     }
    }
   }
   if(!row)row=await save(request,work,owner,attempt);
   if(!guard())return;
   expected=row.revision;pending=null;status.textContent='Certificación guardada.';
   await onSaved(row);
  }catch(error){
   if(!guard())return;
   const definitive=error?.status>=400&&error.status<500&&error.status!==408;
   if(!definitive){
    // Leave the original date and amount intact until the readback is available.
    status.textContent='Guardado sin confirmar. Vuelve a pulsar Guardar para comprobarlo.';
   }else{
    status.textContent=error.message||'No se pudo guardar. Vuelve a abrir la obra.';
    pending=null;loaded=false;
   }
  }finally{saving=false;onBusy(false);if(guard())ui();}
 };
 return load();
}
return {availability,at,revision,save,mount,money,dateOk};
});
