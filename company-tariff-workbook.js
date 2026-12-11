(function(root){
'use strict';
const key=s=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toLocaleLowerCase('es-ES');
const kinds={machine:'Máquina',service:'Servicio',supply:'Suministro',labor:'Cuadrilla'};
root.tcOpenTariffWorkbook=async function(id){
 const owner=session?.user?.id,epoch=sessionEpoch;
 if(!owner||!session?.access_token||!root.TCCompanyContractImport||!root.TCCompanyTerms||!root.tcGenericPricePlan||!root.tcSaveCompanyCatalog)return;
 const quit=()=>root.tcOpenCompanyCatalog(id);
 const dialog=dialogForm(`<div class="tc-catalog"><div class="top"><h2>Importar tarifas</h2><button id="closeTask" type="button" class="light" aria-label="Volver al tarifario">✕</button></div><p id="tariffWorkbookCompany"></p><form id="tariffWorkbookForm" hidden>
 <div class="form-pair"><label>Tipo si no figura en el archivo<select id="tariffWorkbookKind" required>${Object.entries(kinds).map(([v,n])=>`<option value="${v}">${n}</option>`).join('')}</select></label><label>Vigencia si no figura en el archivo<input id="tariffWorkbookDate" type="date" min="1990-01-01" max="2100-12-31" required value="${esc(planningToday())}"></label></div>
 <label>Archivo Excel o PDF<input id="tariffWorkbookFile" type="file" accept=".xlsx,.pdf"></label>
 <div id="tariffPdfOptions" hidden><label class="inline"><input id="tariffPdfConsent" type="checkbox"> Cargar lector PDF (PDF.js desde cdnjs)</label><small>El archivo se lee en este dispositivo.</small></div>
 <label id="tariffPdfUnitLabel" hidden>Unidad si no figura en el PDF<select id="tariffPdfUnit"><option value="">Selecciona la unidad</option><option value="h">Hora</option><option value="día">Día</option><option value="ud">Unidad</option><option value="servicio">Servicio</option><option value="jornal">Jornal</option><option value="ml">Metro lineal</option><option value="t">Tonelada</option></select></label><label id="tariffWorkbookSheetLabel" hidden>Hoja<select id="tariffWorkbookSheet"></select></label>
 <div id="tariffWorkbookPreview"></div><button id="tariffWorkbookApply" type="submit" class="dark" hidden>Guardar tarifas seleccionadas</button></form>
 <p id="tariffWorkbookStatus" class="status" role="status">Cargando tarifario…</p></div>`);
 const $=n=>dialog.querySelector('#'+n);
 const current=()=>dialog.isConnected&&session?.user?.id===owner&&sessionEpoch===epoch&&session?.access_token;
 let reading=0,saving=false,pending=null;
 $('closeTask').onclick=()=>{if(current()&&!saving)quit()};
 dialog.addEventListener('cancel',e=>{e.preventDefault();if(current()&&!saving)quit()});
 const company=CONTRACTORS.find(c=>c.id===id&&c.user_id===owner&&!c.archived_at);
 if(!company){dialog.remove();return;}
 const status=$('tariffWorkbookStatus'),form=$('tariffWorkbookForm'),apply=$('tariffWorkbookApply'),preview=$('tariffWorkbookPreview');
 const money=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4});
 const error=e=>{status.className='status err';status.textContent=e.message;};
 $('tariffWorkbookCompany').textContent=company.name;
 form.hidden=false;status.textContent='Excel o PDF con texto. Revisa las tarifas antes de guardar.';
 let sheets=[],proposals=[];
 const selected=()=>[...preview.querySelectorAll('[data-tariff-row]:checked')].map(n=>proposals[Number(n.dataset.tariffRow)]);
 const update=()=>{const n=selected().length;apply.hidden=proposals.length===0;apply.disabled=saving||!n||n>40;
  apply.textContent=n?`Guardar tarifas seleccionadas (${n})`:'Guardar tarifas seleccionadas';};
 function review(){
  if(!current()||saving||pending)return;
  proposals=[];preview.innerHTML='';apply.hidden=true;status.className='status';
  if(!sheets.length)return;
  const sheet=sheets[Number($('tariffWorkbookSheet').value)];
  try{
   const defaults={kind:$('tariffWorkbookKind').value,date:$('tariffWorkbookDate').value,unit:$('tariffPdfUnit').value};
   proposals=root.TCCompanyContractImport.batchPrices(sheet,company,defaults,root.TCCompanyTerms.validate).map(r=>{
    if(r.error)return r;
    try{
     const existing=(company.catalog||[]).some(x=>key(x.name)===key(r.name)&&x.unit===r.resource.unit);
     const plan=root.tcGenericPricePlan(company.catalog||[],r,()=>crypto.randomUUID());
     if(plan.unchanged)return {...r,error:'Este precio ya está registrado.'};
     return {...r,existing};
    }catch(e){return {...r,error:e.message};}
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
 for(const n of ['tariffWorkbookKind','tariffWorkbookDate','tariffWorkbookSheet','tariffPdfUnit'])$(n).onchange=review;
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
  const chosen=selected();
  if(!pending){
   if(!form.reportValidity()||!chosen.length||chosen.length>40)return;
   try{pending=chosen.reduce((catalog,row)=>root.tcGenericPricePlan(catalog,row,()=>crypto.randomUUID()).catalog,company.catalog||[]);}
   catch(e){error(e);return;}
  }
  saving=true;const controls=[...form.querySelectorAll('input,select,button')];controls.forEach(c=>c.disabled=true);
  status.className='status';status.textContent='Guardando las tarifas seleccionadas…';
  try{
   const result=await root.tcSaveCompanyCatalog(company,pending,owner);
   if(!current())return;
   CONTRACTORS=CONTRACTORS.map(row=>row.id===id?result:row);
   pending=null;saving=false;quit();
  }catch(e){
   if(!current())return;
   saving=false;
   if(e instanceof TypeError||!e.status||e.status>=500){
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
