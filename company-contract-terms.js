/* Owner-scoped, append-only economic conditions. No automatic ledger entries. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCCompanyTerms=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const root=typeof window==='undefined'?globalThis:window,UNITS=['h','día','servicio','ud','m³','kg','m²','ml','t','jornal'];
function validate(item){
 if(!['unit','fixed'].includes(item.mode)||!Number.isFinite(item.price)||item.price<0||item.price>1e10||Math.abs(item.price*1e4-Math.round(item.price*1e4))>.001)throw Error('Indica un importe válido con un máximo de cuatro decimales.');
 const d=new Date(item.valid_from+'T00:00:00Z');
 if(!/^\d{4}-\d{2}-\d{2}$/.test(item.valid_from)||!Number.isFinite(+d)||d.toISOString().slice(0,10)!==item.valid_from||item.valid_from<'1990-01-01'||item.valid_from>'2100-12-31')throw Error('Indica una fecha de vigencia válida.');
 if(item.mode==='fixed'&&(item.unit!=='contrato'||Math.abs(item.price*100-Math.round(item.price*100))>.001)||item.mode==='unit'&&!UNITS.includes(item.unit))throw Error('Revisa la unidad y el importe del contrato.');
 if(!item.note.trim()||item.note.length>300||item.reference.length>160)throw Error('Indica el motivo de la revisión.');
 return item;
}
function forDate(items,date){return (items||[]).map((item,i)=>({item,i})).filter(({item})=>item.valid_from<=date).sort((a,b)=>a.item.valid_from.localeCompare(b.item.valid_from)||a.i-b.i).at(-1)?.item||null}
function open(assignment,{guard=()=>true,onBack=null}={}){
 const owner=session?.user?.id,epoch=sessionEpoch,work=NATIVE_WORKS.find(w=>w.id===assignment.work_id);
 if(!owner||!session?.access_token||!work||work.user_id!==owner||assignment.user_id!==owner||!guard())return;
 const terms=assignment.economic_terms||[],editable=!work.archived_at&&!assignment.unlinked_at,esc=root.esc||((s)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])));
 const money=n=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4}).format(n),last=forDate(terms,planningToday());
 const description=item=>(item.mode==='fixed'?'Precio cerrado: ':'Tarifa: ')+money(item.price)+(item.mode==='fixed'?'':' / '+item.unit);
 const history=terms.map((item,i)=>`<li><strong>V${i+1} · ${esc(description(item))}</strong><p class="small">Vigente desde ${esc(workDateLabel(item.valid_from))}${item.reference?' · '+esc(item.reference):''}</p><p>${esc(item.note)}</p></li>`).reverse().join('');
 const dialog=dialogForm(`<div class="tc-catalog"><div class="top"><h2>Contrato y tarifas</h2><button id="closeTask" type="button" class="light" aria-label="Volver a empresas asignadas">Volver</button></div><p>${esc(assignment.name)}${assignment.concept_name?' · '+esc(assignment.concept_name):''}</p><p class="small">${esc(work.name)}</p><p>${last?esc(description(last)):'Sin condiciones vigentes'}</p><p class="small">Importes en euros sin IVA recuperable. Registrar condiciones no genera gastos ni cambia partes o costes anteriores.</p>${history?`<details><summary>Revisiones (${terms.length})</summary><ol>${history}</ol></details>`:''}${editable?`<form id="tcTermsForm"><h3>${terms.length?'Nueva revisión':'Condiciones económicas'}</h3><label>Modalidad<select id="tcTermsMode"><option value="unit">Tarifa por unidad</option><option value="fixed">Precio cerrado</option></select></label><div class="form-pair"><label>Importe (€)<input id="tcTermsPrice" type="number" min="0" max="10000000000" step="0.0001" required></label><label id="tcTermsUnitLabel">Unidad<select id="tcTermsUnit">${UNITS.map(unit=>`<option value="${unit}">${unit}</option>`).join('')}</select></label></div><label>Vigente desde<input id="tcTermsDate" type="date" min="1990-01-01" max="2100-12-31" required value="${planningToday()}"></label><label>Referencia del contrato · opcional<input id="tcTermsReference" maxlength="160"></label><label>Motivo / alcance<textarea id="tcTermsNote" maxlength="300" required></textarea></label><button class="dark" id="tcTermsSave">Guardar revisión</button><p class="status err" id="tcTermsError" role="status"></p></form>`:''}</div>`);
 const field=id=>dialog.querySelector('#'+id);let saving=false;
 const current=()=>dialog.isConnected&&dialog===document.getElementById('taskDialog')&&session?.user?.id===owner&&sessionEpoch===epoch&&!!session?.access_token&&guard();
 const back=()=>{if(current()){if(!saving){if(onBack)onBack();else dialog.remove()}}else dialog.remove()};
 field('closeTask').onclick=back;dialog.addEventListener('cancel',e=>{e.preventDefault();back()});
 if(!editable)return;
 if(UNITS.includes(assignment.concept_unit))field('tcTermsUnit').value=assignment.concept_unit;
 field('tcTermsMode').onchange=()=>{field('tcTermsUnitLabel').hidden=field('tcTermsMode').value==='fixed';field('tcTermsPrice').step=field('tcTermsMode').value==='fixed'?'0.01':'0.0001'};
 field('tcTermsForm').onsubmit=async e=>{
  e.preventDefault();if(!current()||saving)return;
  let item;
  try{const raw=field('tcTermsPrice').value.trim();if(!raw)throw Error('Indica el importe.');item=validate({id:crypto.randomUUID(),mode:field('tcTermsMode').value,unit:field('tcTermsMode').value==='fixed'?'contrato':field('tcTermsUnit').value,price:Number(raw),valid_from:field('tcTermsDate').value,reference:field('tcTermsReference').value.trim(),note:field('tcTermsNote').value.trim()});if(terms.length>=50)throw Error('La asignación admite hasta 50 revisiones.');}catch(error){field('tcTermsError').textContent=error.message;return}
  saving=true;const controls=[...field('tcTermsForm').querySelectorAll('input,select,textarea,button')];controls.forEach(c=>c.disabled=true);
  try{
   const next=[...terms,item],rows=await eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+encodeURIComponent(assignment.id)+'&updated_at=eq.'+encodeURIComponent(assignment.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({economic_terms:next})});
   if(!current())return;
   if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==assignment.id||rows[0].user_id!==owner||(!Array.isArray(rows[0].economic_terms)||rows[0].economic_terms.length!==next.length||!next.every((item,i)=>Object.keys(item).every(k=>item[k]===rows[0].economic_terms[i]?.[k]))))throw Error('La asignación cambió. Vuelve a abrirla antes de guardar.');
   WORK_CONTRACTORS=WORK_CONTRACTORS.map(row=>row.id===assignment.id?rows[0]:row);
   open(rows[0],{guard,onBack});
  }catch(error){if(current())field('tcTermsError').textContent=error.message}finally{saving=false;if(current())controls.forEach(c=>c.disabled=false)}
 };
}
return {UNITS,validate,forDate,open};
});
