(function(root){
'use strict';
const key=s=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toLocaleLowerCase('es-ES');
const identity=(kind,name)=>JSON.stringify([kind,key(name)]);
const kinds={machine:'Máquina',service:'Servicio',supply:'Suministro',labor:'Cuadrilla'};
root.tcOpenTariffWorkbook=async function(id){
 const owner=session?.user?.id,epoch=sessionEpoch;
 if(!owner||!session?.access_token||!root.TCCompanyContractImport||!root.TCCompanyTerms)return;
 const quit=()=>root.tcOpenCompanyCatalog(id);
 const dialog=dialogForm(`<div class="tc-catalog"><div class="top"><h2>Importar tarifas</h2><button id="closeTask" type="button" class="light" aria-label="Volver al tarifario">✕</button></div><p id="tariffWorkbookCompany"></p><form id="tariffWorkbookForm" hidden>
 <label>Obra<select id="tariffWorkbookWork" required></select></label>
 <div class="form-pair"><label>Tipo si no figura en el archivo<select id="tariffWorkbookKind" required>${Object.entries(kinds).map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></label><label>Vigencia si no figura en el archivo<input id="tariffWorkbookDate" type="date" min="1990-01-01" max="2100-12-31" required value="${esc(planningToday())}"></label></div>
 <label>Archivo Excel o PDF<input id="tariffWorkbookFile" type="file" accept=".xlsx,.pdf"></label>
 <div id="tariffPdfOptions" hidden><label class="inline"><input id="tariffPdfConsent" type="checkbox"> Cargar lector PDF (PDF.js desde cdnjs)</label><small>El archivo se lee en este dispositivo.</small></div>
 <label id="tariffPdfUnitLabel" hidden>Unidad si no figura en el PDF<select id="tariffPdfUnit"><option value="">Selecciona la unidad</option><option value="h">Hora</option><option value="día">Día</option><option value="ud">Unidad</option><option value="servicio">Servicio</option><option value="jornal">Jornal</option><option value="ml">Metro lineal</option><option value="t">Tonelada</option></select></label><label id="tariffWorkbookSheetLabel" hidden>Hoja<select id="tariffWorkbookSheet"></select></label>
 <div id="tariffWorkbookPreview"></div><button id="tariffWorkbookApply" type="submit" class="dark" hidden>Guardar tarifas seleccionadas</button></form>
 <p id="tariffWorkbookStatus" class="status" role="status">Cargando obras de la empresa…</p></div>`);
 const $=n=>dialog.querySelector('#'+n);
 const current=()=>dialog.isConnected&&session?.user?.id===owner&&sessionEpoch===epoch&&session?.access_token;
 let reading=0,saving=false,pending=null;
 $('closeTask').onclick=()=>{if(current()&&!saving)quit()};
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(current()&&!saving)quit()});
 const scope='user_id=eq.'+encodeURIComponent(owner),companyScope=scope+'&contractor_id=eq.'+encodeURIComponent(id);
 const status=$('tariffWorkbookStatus'),form=$('tariffWorkbookForm'),apply=$('tariffWorkbookApply'),preview=$('tariffWorkbookPreview');
 const money=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4});
 const error=e=>{status.className='status err';status.textContent=e.message;};
 let company,assignments,anchors,works;
 try{
  const result=await Promise.all([
   readAll('elite_contractors',scope+'&id=eq.'+encodeURIComponent(id)),
   readAll('elite_work_contractors',companyScope+'&unlinked_at=is.null&activity_id=is.null&order=id.asc','id,user_id,work_id,contractor_id,activity_id,concept_id,concept_unit,unlinked_at,updated_at,economic_terms')
  ]);
  if(!current())return;
  [company]=result[0].filter(c=>c.id===id&&c.user_id===owner&&!c.archived_at);
  if(!company)throw Error('La empresa ya no está disponible.');
  assignments=result[1].filter(a=>a.user_id===owner&&a.contractor_id===id&&!a.unlinked_at&&!a.activity_id);
  const candidates=new Map();
  for(const a of assignments.filter(a=>!a.concept_id)){
   if(candidates.has(a.work_id))candidates.set(a.work_id,null);else candidates.set(a.work_id,a);
  }
  works=NATIVE_WORKS.filter(w=>w.user_id===owner&&!w.archived_at&&candidates.get(w.id)).sort((a,b)=>a.name.localeCompare(b.name,'es'));
  anchors=new Map(works.map(w=>[w.id,candidates.get(w.id)]));
  $('tariffWorkbookCompany').textContent=company.name;
  if(!works.length)throw Error('Vincula la empresa a una obra activa para importar su contrato. No se asignarán tarifas a otras obras.');
  $('tariffWorkbookWork').innerHTML='<option value="">Selecciona la obra</option>'+works.map(w=>`<option value="${esc(w.id)}">${esc(w.name)}</option>`).join('');
  form.hidden=false;status.textContent='Excel o PDF con texto. Revisa las tarifas antes de guardar.';
 }catch(e){if(current())error(e);return;}
 let sheets=[],proposals=[];
 const selected=()=>[...preview.querySelectorAll('[data-tariff-row]:checked')].map(n=>proposals[Number(n.dataset.tariffRow)]);
 const update=()=>{const n=selected().length;apply.hidden=proposals.length===0;apply.disabled=saving||!n||n>40;
  apply.textContent=n?`Guardar tarifas seleccionadas (${n})`:'Guardar tarifas seleccionadas';};
 function review(){
  if(!current()||saving||pending)return;
  proposals=[];preview.innerHTML='';apply.hidden=true;status.className='status';
  if(!sheets.length)return;
  const anchor=anchors.get($('tariffWorkbookWork').value),sheet=sheets[Number($('tariffWorkbookSheet').value)];
  if(!anchor){status.textContent='Selecciona la obra a la que corresponde el contrato.';return;}
  try{
   const defaults={kind:$('tariffWorkbookKind').value,date:$('tariffWorkbookDate').value,unit:$('tariffPdfUnit').value};
   const catalog=new Map(),linked=new Map();
   for(const resource of company.catalog||[]){
    const id=identity(resource.kind,resource.name);
    catalog.set(id,catalog.has(id)?null:resource);
   }
   for(const a of assignments.filter(a=>a.work_id===anchor.work_id&&a.concept_id)){
    linked.set(a.concept_id,linked.has(a.concept_id)?null:a);
   }
   proposals=root.TCCompanyContractImport.batchPrices(sheet,company,defaults,root.TCCompanyTerms.validate).map(r=>{
    if(r.error)return r;
    const id=identity(r.resource.kind,r.resource.name),concept=catalog.get(id),existing=concept&&linked.get(concept.id);
    if(catalog.has(id)&&(!concept?.active||concept.unit!==r.resource.unit))return {...r,error:'El recurso está retirado, repetido o tiene otra unidad.'};
    if(existing===null)return {...r,error:'Hay varias asignaciones para este recurso.'};
    if(existing?.economic_terms?.some(t=>t.mode==='unit'&&t.unit===r.term.unit&&t.price===r.term.price&&t.valid_from===r.term.valid_from))return {...r,error:'Este precio ya está registrado con esa vigencia.'};
    return {...r,existing:existing||null};
   });
   preview.innerHTML='<ul class="tc-tariff-list" aria-label="Vista previa">'+proposals.map((r,i)=>{
    const label=`${typeof r.line==='number'?'Fila '+r.line:r.line} · ${r.name||'Sin nombre'}`;
    if(r.error)return `<li><strong>${esc(label)}</strong><small>${esc(r.error)}</small></li>`;
    return `<li><label class="inline"><input type="checkbox" data-tariff-row="${i}"${i<40?' checked':''}> <strong>${esc(label)}</strong></label><small>${esc(money.format(r.term.price)+'/'+r.term.unit)} · Vigente desde ${esc(workDateLabel(r.term.valid_from))} · ${r.existing?'Nueva revisión':'Nuevo precio'}</small></li>`;
   }).join('')+'</ul>';
   status.textContent=sheet.source==='PDF'?'Comprueba descripción, precio y unidad con el PDF. Selecciona hasta 40. Todavía no se guardó nada.':'Revisa las filas y selecciona hasta 40. Todavía no se guardó nada.';
   update();
  }catch(e){error(e);}
 }
 preview.onchange=update;
 for(const n of ['tariffWorkbookWork','tariffWorkbookKind','tariffWorkbookDate','tariffWorkbookSheet','tariffPdfUnit'])$(n).onchange=review;
 async function readTariffFile(){
  if(!current()||saving||pending)return;
  const ticket=++reading,file=$('tariffWorkbookFile').files?.[0];
  sheets=[];proposals=[];preview.innerHTML='';apply.hidden=true;$('tariffWorkbookSheetLabel').hidden=true;
  const pdf=/\.pdf$/i.test(file?.name||'');
  $('tariffPdfOptions').hidden=!pdf;$('tariffPdfUnitLabel').hidden=true;status.className='status';
  if(!file){status.textContent='Selecciona un Excel o PDF.';return;}
  if(pdf&&!$('tariffPdfConsent').checked){status.textContent='Activa el lector PDF para revisar el archivo.';return;}
  status.textContent='Leyendo el archivo en este dispositivo…';
  try{
   const data=await root.TCCompanyContractImport.inspectTariffFile(file,$('tariffPdfConsent').checked);
   if(!current()||ticket!==reading)return;
   sheets=data.filter(t=>!t.error);
   if(!sheets.length)throw Error('No se pudo leer el archivo de tarifas.');
   $('tariffWorkbookSheet').innerHTML=sheets.map((t,i)=>`<option value="${i}">${esc(t.label)}</option>`).join('');
   $('tariffWorkbookSheetLabel').hidden=sheets.length<2;
   $('tariffPdfUnitLabel').hidden=!pdf||!sheets[0].rows.slice(1).some((r,i)=>!r[1]&&!sheets[0].errors?.[i+1]);review();
  }catch(e){if(current()&&ticket===reading)error(e);}
 }
 $('tariffWorkbookFile').onchange=()=>{$('tariffPdfUnit').value='';readTariffFile();};
 $('tariffPdfConsent').onchange=readTariffFile;
 form.onsubmit=async e=>{
  e.preventDefault();if(!current()||saving)return;
  const chosen=selected(),anchor=anchors.get($('tariffWorkbookWork').value);
  if(!pending){
   if(!form.reportValidity()||!anchor||!chosen.length||chosen.length>40)return;
   pending={p_work:anchor.work_id,p_company:id,p_anchor:anchor.id,p_anchor_revision:anchor.updated_at,p_company_revision:company.updated_at,
    p_rows:chosen.map(r=>({resource:r.resource,term:{...r.term,id:crypto.randomUUID()},...(r.existing?{assignment:r.existing.id,expected:r.existing.updated_at}:{})}))};
  }
  saving=true;const controls=[...form.querySelectorAll('input,select,button')];controls.forEach(c=>c.disabled=true);
  status.className='status';status.textContent='Guardando las tarifas seleccionadas…';
  try{
   const result=await eliteRequest('/rest/v1/rpc/tc_import_company_tariffs',{method:'POST',body:JSON.stringify(pending)});
   if(!current())return;
   if(result?.company?.id!==id||result.company.user_id!==owner||!Array.isArray(result.assignments)||result.assignments.length!==pending.p_rows.length||
    pending.p_rows.some((row,i)=>{
     const saved=result.assignments[i];
     const term=saved?.economic_terms?.find(t=>t.id===row.term.id);
     return saved?.user_id!==owner||saved?.work_id!==pending.p_work||saved?.contractor_id!==id||
      (row.assignment&&saved?.id!==row.assignment)||!term||Object.keys(row.term).some(k=>row.term[k]!==term[k]);
    }))throw new TypeError('Guardado sin confirmar.');
   CONTRACTORS=CONTRACTORS.map(row=>row.id===id?result.company:row);
   const ids=new Set(result.assignments.map(row=>row.id));
   WORK_CONTRACTORS=[...WORK_CONTRACTORS.filter(row=>!ids.has(row.id)),...result.assignments];
   pending=null;saving=false;quit();
  }catch(e){
   if(!current())return;
   saving=false;
   if(e instanceof TypeError){
    error(Error('Guardado sin confirmar. Usa «Comprobar importación» para verificarlo sin duplicar precios.'));
    apply.textContent='Comprobar importación';apply.disabled=false;
   }else{
    pending=null;controls.forEach(c=>c.disabled=false);update();
    error(e);
   }
  }
 };
};
})(window);
