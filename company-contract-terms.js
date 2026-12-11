/* Owner-scoped, append-only economic conditions. No automatic ledger entries. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCCompanyTerms=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const root=typeof window==='undefined'?globalThis:window,UNITS=['h','día','servicio','ud','m³','kg','m²','ml','t','jornal'];
function cents(amount){
 if(typeof amount!=='number'||!Number.isFinite(amount)||amount<0||amount>1e10||Math.abs(amount*100-Math.round(amount*100))>.001)throw Error('Indica un importe válido con dos decimales como máximo.');
 return Math.round(amount*100);
}
function allocationTotals(price,rows){
 const total=cents(price),ids=new Set();let assigned=0;
 if(!Array.isArray(rows)||rows.length>100)throw Error('Revisa el reparto entre partidas.');
 for(const row of rows){
  if(!row||typeof row.activity_id!=='string'||!row.activity_id.length||row.activity_id.length>160||ids.has(row.activity_id))throw Error('Cada partida solo puede aparecer una vez.');
  ids.add(row.activity_id);const n=cents(row.amount);if(!n)throw Error('Indica un importe mayor que cero.');
  assigned+=n;if(assigned>total)throw Error('El reparto supera el importe contratado.');
 }
 return {total:total/100,assigned:assigned/100,unassigned:(total-assigned)/100};
}
const sameAllocation=(a,b)=>Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((r,i)=>r.activity_id===b[i]?.activity_id&&r.amount===b[i]?.amount);
function sameTerm(a,b,excludeId=false){
 if(!a||!b)return false;
 const keys=o=>Object.keys(o).filter(k=>!excludeId||k!=='id').sort();
 const fields=keys(a);
 return fields.join()===keys(b).join()&&fields.every(k=>k==='activity_allocations'?sameAllocation(a[k],b[k]):a[k]===b[k]);
}
const sameTerms=(a,b)=>a.length===b.length&&a.every((item,i)=>sameTerm(item,b[i]));
function validate(item){
 if(!['unit','fixed'].includes(item.mode)||!Number.isFinite(item.price)||item.price<0||item.price>1e10||Math.abs(item.price*1e4-Math.round(item.price*1e4))>.001)throw Error('Indica un importe válido con un máximo de cuatro decimales.');
 const d=new Date(item.valid_from+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(item.valid_from)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==item.valid_from||item.valid_from<'1990-01-01'||item.valid_from>'2100-12-31')throw Error('Indica una fecha de vigencia válida.');
 if(item.mode==='fixed'&&(item.unit!=='contrato'||Math.abs(item.price*100-Math.round(item.price*100))>.001)||item.mode==='unit'&&!UNITS.includes(item.unit))throw Error('Revisa la unidad y el importe del contrato.');
 if(!item.note.trim()||item.note.length>300||item.reference.length>160)throw Error('Indica el motivo de la revisión.');
 if(Object.hasOwn(item,'activity_allocations')){
  if(item.mode!=='fixed'||!item.activity_allocations?.length)throw Error('El reparto solo se admite para un precio cerrado con partidas.');
  allocationTotals(item.price,item.activity_allocations);
 }
 return item;
}
function forDate(items,date){return (items||[]).map((item,i)=>({item,i})).filter(({item})=>item.valid_from<=date).sort((a,b)=>a.item.valid_from.localeCompare(b.item.valid_from)||a.i-b.i).at(-1)?.item||null}
const civilDay=value=>{const match=typeof value==='string'&&value.match(/^(\d{4}-\d{2}-\d{2})(?:T00:00:00(?:\.000)?Z)?$/);if(!match)return null;const date=match[1],d=new Date(date+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===date?date:null};
function intervalTerms(assignment,activity){
 const terms=assignment.economic_terms||[];
 const from=civilDay(assignment.entry_date||activity?.start),to=civilDay(assignment.planned_end||activity?.end);
 if(!from||!to||from>to)return null;
 const dates=[from,...new Set(terms.map(term=>term.valid_from).filter(date=>date>from&&date<=to))];
 return dates.map(date=>forDate(terms,date));
}
function unitPlan(assignment,activity){
 // Quantities have no day-by-day split. A change of rate or unit inside the interval cannot be priced safely.
 const unit=assignment.concept_unit,quantity=assignment.planned_quantity;
 if(assignment.unlinked_at||!assignment.concept_id||!UNITS.includes(unit)||quantity==null||String(quantity).trim()===''||Number(quantity)<=0||Number(quantity)>999999999.999)return null;
 const phase=assignment.activity_id&&assignment.activity_id===activity?.id?activity:null;
 const from=civilDay(assignment.entry_date||phase?.start),to=civilDay(assignment.planned_end||phase?.end);
 const effective=intervalTerms(assignment,phase),first=effective?.[0];
 if(first?.mode!=='unit'||first.unit!==unit||!Number.isFinite(first.price))return null;
 if(effective.some(rate=>rate?.mode!=='unit'||rate.unit!==unit||rate.price!==first.price))return null;
 return {unit,quantity:Number(quantity),price:first.price,from,to};
}
function plannedCost(assignment,activity){
 // A contract explicitly linked to one activity has a fixed total, not a unit rate.
 if(!assignment.unlinked_at&&assignment.concept_id&&activity?.id&&assignment.activity_id===activity.id&&!activity.milestone){
  const terms=intervalTerms(assignment,activity);
  if(terms?.[0]?.mode==='fixed'){
   const amount=term=>term?.mode==='fixed'&&term.unit==='contrato'
    ?Object.hasOwn(term,'activity_allocations')?term.activity_allocations?.find(row=>row.activity_id===activity.id)?.amount:term.price:null;
   const total=amount(terms[0]);
   if(!Number.isFinite(total)||terms.some(term=>amount(term)!==total))return null;
   try{return cents(total)/100}catch{return null}
  }
 }
 const plan=unitPlan(assignment,activity);if(!plan)return null;
 const pricing=typeof module==='object'&&module.exports?require('./execution-costs.js'):root.TCExecutionCosts;
 try{return pricing.amount(plan.quantity,plan.price)}catch{return null}
}
function plannedActivityCost(assignments,workId,activity){
 if(!workId||!activity?.id||activity.milestone)return null;
 const seen=new Set();let total=0;
 for(const row of assignments){
  if(row.work_id!==workId||row.unlinked_at||row.activity_id&&row.activity_id!==activity.id)continue;
  let cost;
  if(row.activity_id===activity.id)cost=plannedCost(row,activity);
  else{
   const allocated=term=>term?.mode==='fixed'?term.activity_allocations?.find(r=>r.activity_id===activity.id)?.amount:null;
   const effective=intervalTerms(row,activity);
   if(!(effective||row.economic_terms||[]).some(term=>allocated(term)!=null))continue;
   cost=effective?.length?allocated(effective[0]):null;
   // Only the explicit, unchanged allocation for this activity counts, not the whole contract.
   if(!Number.isFinite(cost)||cost<0||effective.some(term=>allocated(term)!==cost))return null;
  }
  if(!row.id)return null;
  if(seen.has(row.id))continue;
  seen.add(row.id);
  if(cost===null)return null;
  total+=cents(cost);
  if(total>1e12)return null;
 }
 return seen.size?total/100:null;
}
function open(assignment,{guard=()=>true,onBack=null,splitReady=false,newUnitPrice=false,readOnly=false}={}){
 const owner=session?.user?.id,epoch=sessionEpoch,work=NATIVE_WORKS.find(w=>w.id===assignment.work_id);
 if(!owner||!session?.access_token||!work||work.user_id!==owner||assignment.user_id!==owner||!guard())return;
 const terms=assignment.economic_terms||[],editable=!readOnly&&!work.archived_at&&!assignment.unlinked_at,esc=root.esc||((s)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
 const today=planningToday(),money=n=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4}).format(n),last=forDate(terms,today);
 const nextDate=terms.map(item=>item.valid_from).filter(date=>date>today).sort()[0],next=nextDate?forDate(terms,nextDate):null;
 const phases=typeof planOf==='function'?planOf(work.id)?.phases||[]:[];
 const parents=new Set(phases.map(p=>p.parent_id).filter(Boolean));
 const parts=assignment.activity_id?[]:phases.filter(p=>!p.milestone&&!parents.has(p.id));
 const savedAllocations=last?.activity_allocations||[],savedAmounts=new Map(savedAllocations.map(r=>[r.activity_id,r.amount]));
 const partNames=new Map(phases.map(p=>[p.id,p.name]));
 const editableRows=[...parts,...savedAllocations.filter(r=>!parts.some(p=>p.id===r.activity_id)).map(r=>({id:r.activity_id,name:'Partida retirada'}))];
 const allocationPanel=splitReady&&editableRows.length?`<details id="tcAllocationPanel" hidden><summary>Repartir entre partidas</summary><div class="tc-allocation-rows">${editableRows.map(p=>`<label class="form-pair"><span>${esc(p.name)}</span><input type="number" min="0" max="10000000000" step="0.01" inputmode="decimal" aria-label="Importe de ${esc(p.name)}" data-tc-allocation="${esc(p.id)}" value="${savedAmounts.get(p.id)??''}"></label>`).join('')}</div><dl class="tc-allocation-totals"><div><dt>Contratado</dt><dd id="tcAllocationTotal">—</dd></div><div><dt>Asignado</dt><dd id="tcAllocationAssigned">—</dd></div><div><dt>Sin asignar</dt><dd id="tcAllocationRemaining">—</dd></div></dl><p id="tcAllocationError" class="status err" role="status"></p></details>`:'';
 const amount=item=>money(item.price)+(item.mode==='fixed'?'':'/'+item.unit);
 const description=item=>(item.mode==='fixed'?'Precio cerrado: ':'Tarifa: ')+amount(item);
 const effective=(item,label,key)=>`<div class="tc-terms-rate" data-terms-rate="${key}"><dt>${label}</dt><dd><strong>${esc(amount(item))}</strong><time datetime="${esc(item.valid_from)}">Desde ${esc(workDateLabel(item.valid_from))}</time></dd></div>`;
 const activity=assignment.activity_id?partNames.get(assignment.activity_id):null;
 const planned=!work.archived_at?plannedCost(assignment,phases.find(p=>p.id===assignment.activity_id)):null;
 const plannedSummary=planned===null?'':`<div class="tc-terms-rate" data-terms-planned><dt>Coste previsto del recurso</dt><dd><strong>${esc(money(planned))}</strong></dd></div>`;
 const history=terms.map((item,i)=>`<li><strong>V${i+1} · ${esc(description(item))}</strong><p class="small">Vigente desde ${esc(workDateLabel(item.valid_from))}${item.reference?' · '+esc(item.reference):''}</p><p>${esc(item.note)}</p>${item.activity_allocations?.length?`<details><summary>Reparto</summary><ul>${item.activity_allocations.map(r=>`<li>${esc(partNames.get(r.activity_id)||'Partida retirada')} · ${esc(money(r.amount))}</li>`).join('')}</ul></details>`:''}</li>`).reverse().join('');
 const canAddResource=!!(assignment.contractor_id&&!assignment.concept_id&&!assignment.activity_id);
 const resourcePanel=canAddResource?`<fieldset id="tcTermsResource"><legend>Recurso de la empresa</legend><label>Nombre del recurso<input id="tcTermsResourceName" maxlength="120"></label><label>Tipo<select id="tcTermsResourceKind"><option value="">Selecciona el tipo</option><option value="labor">Cuadrilla</option><option value="service">Servicio</option><option value="supply">Suministro</option><option value="machine">Equipo</option></select></label><label id="tcTermsResourceUnitLabel">Unidad del recurso<select id="tcTermsResourceUnit"><option value="">Selecciona la unidad</option>${UNITS.map(unit=>`<option value="${unit}">${unit}</option>`).join('')}</select></label></fieldset>`:'';
 const importPanel=editable&&!newUnitPrice&&root.TCCompanyContractImport?`<details class="tc-terms-import"><summary>Importar contrato</summary><label>Archivo de contrato<input id="tcTermsImportFile" type="file" accept=".pdf,.xlsx,.csv,.tsv"></label><p class="small" role="status" id="tcTermsImportStatus"></p><button class="light" type="button" id="tcTermsImportApply" hidden>Aplicar a la revisión</button></details>`:'';
 const dialog=dialogForm(`<div class="tc-catalog tc-terms"><div class="top"><h2>${readOnly?'Historial de precios':'Contratos y tarifas'}</h2><button id="closeTask" type="button" class="light" aria-label="Volver a empresas asignadas">Volver</button></div><p>${esc(assignment.name)}${assignment.concept_name?' · '+esc(assignment.concept_name):''}</p><p class="small">${esc(work.name)}${activity?' · '+esc(activity):''}</p><dl class="tc-terms-rates">${last?effective(last,last.mode==='fixed'?'Precio cerrado vigente':'Tarifa vigente','current'):'<div class="tc-terms-rate"><dt>Sin condiciones vigentes</dt></div>'}${next?effective(next,next.mode==='fixed'?'Próximo precio cerrado':'Próxima tarifa','future'):''}${plannedSummary}</dl>${history?`<details class="tc-terms-history"><summary>Revisiones (${terms.length})</summary><ol>${history}</ol></details>`:''}${editable?`<details id="tcTermsEditor"${terms.length&&!newUnitPrice?'':' open'}><summary>${terms.length?'Nueva revisión':'Añadir condiciones'}</summary><form id="tcTermsForm">${importPanel}<label>Modalidad<select id="tcTermsMode"><option value="unit">Tarifa por unidad</option><option value="fixed">Precio cerrado</option></select></label><div class="form-pair"><label>Importe (€)<input id="tcTermsPrice" type="number" min="0" max="10000000000" step="0.0001" required></label><label id="tcTermsUnitLabel">Unidad<select id="tcTermsUnit">${UNITS.map(unit=>`<option value="${unit}">${unit}</option>`).join('')}</select></label></div>${resourcePanel}${allocationPanel}<label>Vigente desde<input id="tcTermsDate" type="date" min="1990-01-01" max="2100-12-31" required value="${today}"></label><label>Referencia del contrato · opcional<input id="tcTermsReference" maxlength="160"></label><label>Motivo / alcance<textarea id="tcTermsNote" maxlength="300" required></textarea></label><button class="dark" id="tcTermsSave">Guardar revisión</button><p class="status err" id="tcTermsError" role="status"></p></form></details>`:''}</div>`);
 const field=id=>dialog.querySelector('#'+id);let saving=false,pending=null;
 const current=()=>dialog.isConnected&&dialog===document.getElementById('taskDialog')&&session?.user?.id===owner&&sessionEpoch===epoch&&!!session?.access_token&&guard();
 const back=()=>{if(current()){if(!saving){if(onBack)onBack();else dialog.remove()}}else dialog.remove()};
 field('closeTask').onclick=back;dialog.addEventListener('cancel',e=>{e.preventDefault();back()});
 if(!editable)return;
 if(UNITS.includes(assignment.concept_unit))field('tcTermsUnit').value=assignment.concept_unit;
 const inputs=[...field('tcTermsForm').querySelectorAll('[data-tc-allocation]')];
 const allocations=()=>inputs.flatMap(input=>input.value.trim()&&Number(input.value)!==0?[{activity_id:input.dataset.tcAllocation,amount:Number(input.value)}]:[]);
 const summary=()=>{
  if(!field('tcAllocationPanel'))return;
  const raw=field('tcTermsPrice').value.trim(),rows=allocations();
  let total=null,err='';
  try{if(raw)total=allocationTotals(Number(raw),rows)}catch(error){err=error.message}
  for(const [id,key] of [['tcAllocationTotal','total'],['tcAllocationAssigned','assigned'],['tcAllocationRemaining','unassigned']])field(id).textContent=total?money(total[key]):'—';
  field('tcAllocationError').textContent=err;
 };
 field('tcTermsMode').onchange=()=>{
  const fixed=field('tcTermsMode').value==='fixed',panel=field('tcAllocationPanel');
  field('tcTermsUnitLabel').hidden=fixed;field('tcTermsPrice').step=fixed?'0.01':'0.0001';
  if(panel)panel.hidden=!fixed;
  if(canAddResource)field('tcTermsResourceUnitLabel').hidden=!fixed;
  inputs.forEach(input=>input.disabled=!fixed);summary();
 };
 field('tcTermsPrice').oninput=summary;inputs.forEach(input=>input.oninput=summary);
 if(!newUnitPrice&&splitReady&&savedAllocations.length&&last?.mode==='fixed'){field('tcTermsMode').value='fixed';field('tcTermsPrice').value=String(last.price);field('tcTermsReference').value=last.reference;}
 if(newUnitPrice){
  field('tcTermsMode').value='unit';field('tcTermsMode').disabled=true;
  field('tcTermsUnit').disabled=true;
  field('tcTermsPrice').focus();
 }
 field('tcTermsMode').onchange();
 const importFile=field('tcTermsImportFile');
 if(importFile){
  const importStatus=field('tcTermsImportStatus'),apply=field('tcTermsImportApply');
  let attempt=0,proposed=null;
  importFile.onchange=async()=>{
   const ticket=++attempt,file=importFile.files?.[0];proposed=null;apply.hidden=true;importStatus.textContent='';
   if(!file||!current()||saving)return;
   const pdf=/\.pdf$/i.test(file.name);
   if(pdf&&!root.confirm('¿Cargar el lector PDF para revisar el archivo en este navegador? El contrato no se sube.')){importFile.value='';return;}
   importStatus.textContent='Comprobando archivo…';
   try{
    const item=await root.TCCompanyContractImport.inspect(file,{...assignment,accept_resource:canAddResource},validate,pdf);
    if(!current()||ticket!==attempt||saving)return;
    proposed=item;apply.hidden=false;
    importStatus.textContent=description(item)+(item.resource?' · '+item.resource.name:'')+' · '+workDateLabel(item.valid_from)+(item.reference?' · '+item.reference:'')+'. Sin guardar.';
   }catch(error){if(current()&&ticket===attempt&&!saving)importStatus.textContent=error.message;}
   finally{if(current()&&ticket===attempt)importFile.value='';}
  };
  apply.onclick=()=>{
   if(!current()||saving||!proposed)return;
   if(inputs.some(input=>input.value.trim()&&Number(input.value)!==0)){
    importStatus.textContent='Revisa el reparto ingresado antes de aplicar el contrato.';return;
   }
   field('tcTermsMode').value=proposed.mode;field('tcTermsPrice').value=String(proposed.price);
   if(proposed.mode==='unit')field('tcTermsUnit').value=proposed.unit;
   field('tcTermsDate').value=proposed.valid_from;field('tcTermsReference').value=proposed.reference;
   field('tcTermsNote').value=proposed.note;
   if(canAddResource){
    field('tcTermsResourceName').value=proposed.resource?.name||'';
    field('tcTermsResourceKind').value=proposed.resource?.kind||'';
    field('tcTermsResourceUnit').value=proposed.resource?.unit||'';
   }
   field('tcTermsMode').onchange();
   proposed=null;apply.hidden=true;importStatus.textContent='Revisión preparada. Todavía no se guardó.';
  };
 }
 field('tcTermsForm').onsubmit=async e=>{
  e.preventDefault();if(!current()||saving)return;
  let item,resource=null;
  try{if(newUnitPrice&&(field('tcTermsMode').value!=='unit'||field('tcTermsUnit').value!==assignment.concept_unit))throw Error('Conserva la unidad del recurso.');const raw=field('tcTermsPrice').value.trim();if(!raw)throw Error('Indica el importe.');const fixed=field('tcTermsMode').value==='fixed',rows=fixed?allocations():[];
   if(fixed&&savedAllocations.length&&!rows.length)throw Error('Conserva al menos una partida en el reparto.');
   if(rows.some(r=>!parts.some(p=>p.id===r.activity_id)))throw Error('Quita las partidas retiradas del nuevo reparto.');
   if(canAddResource){
    const name=field('tcTermsResourceName').value.trim().replace(/\s+/g,' '),kind=field('tcTermsResourceKind').value,unit=fixed?field('tcTermsResourceUnit').value:field('tcTermsUnit').value;
    if(name||kind||fixed&&unit){
     if(!name||!kind||!UNITS.includes(unit))throw Error('Indica el nombre, tipo y unidad del recurso.');
     if(fixed&&savedAllocations.length)throw Error('Conserva este contrato con su reparto y registra el otro recurso por separado.');
     resource={name,kind,unit};
    }else if(!fixed&&!terms.some(row=>row.mode==='unit'))throw Error('Indica qué recurso tiene esta tarifa.');
   }
   item=validate({id:crypto.randomUUID(),mode:fixed?'fixed':'unit',unit:fixed?'contrato':field('tcTermsUnit').value,price:Number(raw),valid_from:field('tcTermsDate').value,reference:field('tcTermsReference').value.trim(),note:field('tcTermsNote').value.trim(),...(rows.length?{activity_allocations:rows}:{})});if(terms.length>=50)throw Error('La asignación admite hasta 50 revisiones.');}catch(error){field('tcTermsError').textContent=error.message;return}
  saving=true;const controls=[...field('tcTermsForm').querySelectorAll('input,select,textarea,button')];controls.forEach(c=>c.disabled=true);
  try{
   const changed='La asignación cambió. Vuelve a abrirla antes de guardar.';
   if(pending?.resource&&!resource)throw Error('Mantén el recurso de la revisión sin confirmar antes de volver a guardar.');
   if(resource){
    if(pending){
     if(!pending.resource||!sameTerm(pending.item,item,true)||JSON.stringify(pending.resource)!==JSON.stringify(resource))throw Error('Mantén la misma revisión para comprobar el guardado anterior.');
     item=pending.item;
    }
    pending={item,resource};
    let saved;
    try{saved=await eliteRequest('/rest/v1/rpc/tc_save_contract_resource',{method:'POST',body:JSON.stringify({p_work:assignment.work_id,p_assignment:assignment.id,p_expected:assignment.updated_at,p_resource:resource,p_term:item})});}
    catch(error){if(!(error instanceof TypeError))pending=null;throw error;}
    if(!current())return;
    const updated=saved?.assignment,company=saved?.company;
    if(!updated?.id||updated.user_id!==owner||updated.work_id!==assignment.work_id||updated.contractor_id!==assignment.contractor_id
      ||!company?.id||company.id!==updated.contractor_id||company.user_id!==owner||!updated.concept_id||updated.concept_unit!==resource.unit
      ||!company.catalog?.some(entry=>entry.active&&entry.id===updated.concept_id)||!sameTerms([item],updated.economic_terms||[]))throw Error('No se pudo confirmar la revisión. Vuelve a guardar para comprobarla.');
    CONTRACTORS=CONTRACTORS.map(row=>row.id===company.id?company:row);
    WORK_CONTRACTORS=[...WORK_CONTRACTORS.filter(row=>row.id!==updated.id),updated];
    open(updated,{guard,onBack,splitReady});return;
   }
   const selected=rows=>Array.isArray(rows)&&rows.length===1&&rows[0].id===assignment.id&&rows[0].user_id===owner&&rows[0].work_id===assignment.work_id&&!rows[0].unlinked_at?rows[0]:null;
   const confirmed=(row,expected)=>row?.updated_at&&row.updated_at!==assignment.updated_at&&Array.isArray(row.economic_terms)&&sameTerms(expected,row.economic_terms);
   let saved=null;
   if(pending){
    const stored=selected(await readAll('elite_work_contractors','id=eq.'+encodeURIComponent(assignment.id)+'&work_id=eq.'+encodeURIComponent(assignment.work_id)));
    if(!current())return;
    if(!stored)throw Error(changed);
    if(confirmed(stored,pending.next)){
     if(!sameTerm(pending.item,item,true))throw Error('La revisión anterior quedó guardada. Vuelve a abrir la asignación para guardar otros cambios.');
     saved=stored;
    }else{
     if(stored.updated_at!==assignment.updated_at||!sameTerms(terms,stored.economic_terms||[]))throw Error(changed);
     if(sameTerm(pending.item,item,true))item=pending.item;
    }
   }
   if(!saved){
    const next=[...terms,item];pending={item,next};
    const rows=await eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+encodeURIComponent(assignment.id)+'&updated_at=eq.'+encodeURIComponent(assignment.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({economic_terms:next})});
    if(!current())return;
    saved=selected(rows);
    if(!confirmed(saved,next))throw Error(changed);
   }
   WORK_CONTRACTORS=WORK_CONTRACTORS.map(row=>row.id===assignment.id?saved:row);
   open(saved,{guard,onBack,splitReady});
  }catch(error){if(current())field('tcTermsError').textContent=error instanceof TypeError&&pending?'Guardado sin confirmar. Vuelve a guardar para comprobar la revisión.':error.message}finally{saving=false;if(current()){controls.forEach(c=>c.disabled=newUnitPrice&&(c.id==='tcTermsMode'||c.id==='tcTermsUnit'));field('tcTermsMode').onchange()}}
 };
}
return {UNITS,validate,forDate,unitPlan,plannedCost,plannedActivityCost,allocationTotals,open};
});
