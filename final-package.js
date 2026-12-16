/* Final package: owner-scoped sheet layouts and existing canonical checklist rows. */
(function(root){
'use strict';
const $=id=>document.getElementById(id),clone=x=>structuredClone(x),E=s=>esc(s),work=()=>NATIVE_WORKS.find(w=>w.id===checkWorkId);
let query='',busy=false,loadSequence=0,navSequence=0,sheetObserver=null,checklistSnapshot=null;
const baseSelect=selectSection;selectSection=function(...args){sheetObserver?.disconnect();sheetObserver=null;navSequence++;if(!['checklist','suppliers'].includes(args[0]))checklistSnapshot=null;return baseSelect(...args)};
const pendingChecklistRows=new Map(),pendingChecklistEdits=new Map(),pendingTemplateCopies=new Map();
const checklistRowKey=c=>JSON.stringify([c.owner,c.epoch,c.work,c.section]);
const ctx=()=>({owner:session?.user?.id,epoch:sessionEpoch,work:checkWorkId,section:checkSection,nav:navSequence});
const live=c=>c.owner&&c.owner===session?.user?.id&&c.epoch===sessionEpoch&&c.work===checkWorkId&&c.section===checkSection&&c.nav===navSequence;
const layout=w=>clone(w?.workspace_layout||{});
const customSection=id=>/^custom_(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/.test(id);
function sections(w=work()){const extra=w?.workspace_layout?.checklist_types||{};const overrides=w?.workspace_layout?.checklist_type_labels||{};const builtins=Object.fromEntries(Object.entries(CHECK_SECTIONS).map(([id,name])=>[id,typeof overrides[id]==='string'&&overrides[id].trim()?overrides[id].trim().slice(0,100):name]));return {...builtins,...Object.fromEntries(Object.entries(extra).filter(([id,name])=>customSection(id)&&typeof name==='string'&&name.trim()).slice(0,20))}}
function defaults(){return checkSection==='providers'?[{id:'name',label:'Subcontrata / proveedor'},{id:'entry_date',label:'Entrada prevista'},...Object.entries(CONTROL_STEPS).map(([id,label])=>({id:'stage_'+id,label}))]:[{id:'title',label:'Elemento'},{id:'due_date',label:'Fecha'},{id:'notes',label:'Notas'},{id:'completed_at',label:'Completado'}]}
function config(){const raw=layout(work()).sheets?.[checkSection]||{},valid=c=>c&&typeof c.label==='string'&&(defaults().some(d=>d.id===c.id)||/^col_[a-f0-9-]{36}$/.test(c.id)),clean=rows=>(Array.isArray(rows)?rows:[]).filter(valid).slice(0,40).map(c=>({id:c.id,label:c.label.slice(0,100)})),cols=clean(raw.columns);return {columns:cols.length?cols:defaults(),hidden_columns:clean(raw.hidden_columns),widths:Object.fromEntries(Object.entries(raw.widths||{}).map(([id,width])=>[id,Math.max(90,Math.min(600,Number(width)||180))])),scale:Math.max(.6,Math.min(1.8,Number(raw.scale)||1))}}
const columns=()=>config().columns||defaults();
const minWidth=90,maxWidth=600,actionWidth=48;
const clampWidth=value=>Math.max(minWidth,Math.min(maxWidth,Math.round(value)));
function columnWidth(id,cfg){
 const initial={title:166,name:166,notes:226,due_date:134,entry_date:134,completed_at:136};
 return cfg.widths[id]||initial[id]||(id.startsWith('stage_')?134:154);
}
async function saveLayout(w,next){
 const epoch=sessionEpoch,owner=session?.user?.id;if(!owner||!w)throw Error('Selecciona una obra.');
 const rows=await eliteRequest('/rest/v1/elite_works?id=eq.'+w.id+'&updated_at=eq.'+encodeURIComponent(w.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({workspace_layout:next})});
 if(epoch!==sessionEpoch||owner!==session?.user?.id)return false;
 if(rows?.length!==1)throw Error('La obra cambió. Actualiza antes de guardar el formato.');
 NATIVE_WORKS=NATIVE_WORKS.map(x=>x.id===w.id?rows[0]:x);return true;
}
root.TCFinal={layout,saveLayout};
function sameOwner(c){return c.owner&&c.owner===session?.user?.id&&c.epoch===sessionEpoch}
function lockSheet(value){document.querySelectorAll('.tc-sheet input,.tc-sheet select,.tc-sheet button').forEach(e=>e.disabled=value);const panel=document.querySelector('.tc-sheet');if(panel)panel.setAttribute('aria-busy',String(value));const status=$('sheetSaveStatus');if(status&&value){status.classList.remove('err');status.textContent='Guardando…'}else if(status&&status.textContent==='Guardando…')status.textContent=''}
function sheetError(message){const status=$('sheetSaveStatus');if(status){status.textContent=message;status.classList.add('err')}statusMessage(message,true)}
root.addEventListener?.('online',()=>{
 checklistSnapshot=null;
 if(session?.user?.id&&mode==='checklist'&&!busy&&!document.querySelector('.tc-sheet input[aria-invalid=true]')&&!document.querySelector('dialog[open]')&&!document.activeElement?.matches('input,textarea,select'))void root.tcSheetRefresh();
});
root.tcSheetRefresh=()=>{if(busy)return;checklistSnapshot=null;return openChecklist(checkSection,checkWorkId,mode==='supplierChecklist')};
async function changeConfig(edit, repaint=renderChecklist){
 if(busy||!work())return false;
 const w=work(),context=ctx(),next=layout(w),cfg=config();
 busy=true;lockSheet(true);
 try{
  edit(cfg,next);
  next.sheets={...next.sheets,[context.section]:cfg};
  if(!await saveLayout(w,next)||!live(context))return false;
  repaint(cfg);
  return true;
 }catch(error){
  if(live(context)){
   if(repaint!==renderChecklist)repaint(config());
   const field=$('tcColumnError');
   if(field)field.textContent=error.message;
   else sheetError(error.message);
  }
  return false;
 }finally{if(sameOwner(context)){busy=false;if(live(context))lockSheet(false)}}
}
root.tcSheetAddColumn=()=>{const label=prompt('Nombre de la columna:');if(!label?.trim())return;if(columns().length>=40)return statusMessage('Máximo 40 columnas por planilla.',true);changeConfig(c=>{c.columns=[...(c.columns||defaults()),{id:'col_'+crypto.randomUUID(),label:label.trim().slice(0,100)}]})};
root.tcSheetColumn=id=>{
 const cfg=config(),col=cfg.columns.find(c=>c.id===id);
 if(!col||busy)return;
 const context=ctx();
 const dialog=dialogForm(`<form id="tcColumnForm"><div class="top"><h2>Editar columna</h2><button type="button" id="closeTask" class="light" aria-label="Cerrar">×</button></div><label>Nombre<input id="tcColumnLabel" maxlength="100" required value="${E(col.label)}"></label><label>Ancho en píxeles<input id="tcColumnWidth" type="number" min="${minWidth}" max="${maxWidth}" step="1" required value="${columnWidth(id,cfg)}"></label><div id="tcColumnError" role="status" class="status err"></div><div class="form-actions"><button class="dark" type="submit">Guardar</button><button class="light" id="tcColumnHide" type="button" ${cfg.columns.length===1?'disabled':''}>Ocultar columna</button></div></form>`);
 const finish=async edit=>{
  if(!live(context)||busy)return;
  if(await changeConfig(edit)&&dialog.isConnected)closeTaskDialog();
 };
 $('tcColumnForm').onsubmit=event=>{
  event.preventDefault();
  const label=$('tcColumnLabel').value.trim(),width=Number($('tcColumnWidth').value);
  if(!label||!Number.isInteger(width)||width<minWidth||width>maxWidth)return;
  return finish(c=>{c.columns=c.columns.map(v=>v.id===id?{...v,label}:v);c.widths[id]=width});
 };
 $('tcColumnHide').onclick=()=>finish(c=>{
  c.hidden_columns=[...c.hidden_columns.filter(v=>v.id!==id),col];
  c.columns=c.columns.filter(v=>v.id!==id);
 });
};
root.tcSheetRestoreColumns=()=>changeConfig(c=>{const ids=new Set(columns().map(x=>x.id));c.columns=[...columns(),...(c.hidden_columns||[]).filter(x=>!ids.has(x.id)),...defaults().filter(x=>!ids.has(x.id)&&!(c.hidden_columns||[]).some(h=>h.id===x.id))];c.hidden_columns=[]});
async function changeTypes(edit,sectionAfter){
 if(busy||!work())return false;
 const w=work(),context=ctx(),next=layout(w);
 busy=true;lockSheet(true);
 try{
  edit(next);
  if(!await saveLayout(w,next)||!live(context))return false;
  checkSection=sectionAfter||context.section;renderChecklist();return true;
 }catch(e){if(live(context))statusMessage(e.message,true);return false}
 finally{if(sameOwner(context)){busy=false;if(live(context))lockSheet(false)}}
}
root.tcSheetAddType=async()=>{
 if(busy||!work())return;
 const name=prompt('Nombre de la nueva plantilla:')?.trim();if(!name)return;
 const existing=work().workspace_layout||{};
 if(Object.keys(existing.checklist_types||{}).length+Object.keys(existing.archived_checklist_types||{}).length>=20)return statusMessage('Máximo 20 plantillas adicionales por obra, incluidos los archivados.',true);
 const id='custom_'+crypto.randomUUID();
 await changeTypes(next=>{next.checklist_types={...next.checklist_types,[id]:name.slice(0,100)}},id);
};
root.tcSheetEditType=()=>{
 const id=checkSection,name=sections()[id];if(!name||busy)return;const custom=id.startsWith('custom_');
 const context=ctx();
 const dialog=dialogForm(`<form id="tcTypeForm"><div class="top"><button type="button" class="light" id="closeTask" aria-label="Cerrar">×</button></div><label>Nombre de la plantilla<input id="tcTypeName" maxlength="100" required value="${E(name)}"></label><div class="form-actions"><button type="submit" class="dark">Guardar</button>${custom?'<button type="button" class="light" id="tcTypeArchive">Archivar plantilla</button>':''}</div></form>`);
 $('tcTypeForm').onsubmit=async e=>{e.preventDefault();const label=$('tcTypeName').value.trim();if(label&&live(context)&&await changeTypes(next=>{if(custom)next.checklist_types={...next.checklist_types,[id]:label.slice(0,100)};else next.checklist_type_labels={...next.checklist_type_labels,[id]:label.slice(0,100)}})&&dialog.isConnected)closeTaskDialog()};
 if(custom)$('tcTypeArchive').onclick=async()=>{if(!live(context)||!confirm('¿Archivar esta plantilla? Se conservarán sus filas, columnas y tareas vinculadas.'))return;if(await changeTypes(next=>{next.archived_checklist_types={...next.archived_checklist_types,[id]:name};delete next.checklist_types[id]},'prep')&&dialog.isConnected)closeTaskDialog()};
};
root.tcSheetRestoreTypes=()=>{
 if(busy||!work())return;
 const archived=Object.entries(layout(work()).archived_checklist_types||{}).filter(([id,name])=>customSection(id)&&typeof name==='string');
 if(!archived.length)return;
 const context=ctx(),dialog=dialogForm(`<div class="top"><h2>Plantillas archivadas</h2><button id="closeTask" class="light" type="button">×</button></div><div class="form-actions">${archived.map(([id,name])=>`<button type="button" class="light" data-restore-type="${id}">${E(name)}</button>`).join('')}</div>`);
 dialog.querySelectorAll('[data-restore-type]').forEach(button=>button.onclick=async()=>{const id=button.dataset.restoreType,name=archived.find(([key])=>key===id)?.[1];if(!name||!live(context))return;if(await changeTypes(next=>{next.checklist_types={...next.checklist_types,[id]:name};delete next.archived_checklist_types[id]},id)&&dialog.isConnected)closeTaskDialog()});
};

function templateChoices(){
 const owner=session?.user?.id;
 if(!owner)return [];
 const providersOccupied=WORK_CONTRACTORS.some(row=>row.work_id===checkWorkId)||!!work()?.workspace_layout?.sheets?.providers;
 const freshTemplates=checklistSnapshot?.templates||[];
 const freshProviderWorks=checklistSnapshot?.providerWorks||[];
 const availableSections=new Set((checklistSnapshot?freshTemplates:CHECKLIST_ITEMS).map(row=>row.work_id+'|'+row.section));
 const availableProviders=new Set((checklistSnapshot?freshProviderWorks:WORK_CONTRACTORS).map(row=>row.work_id));
 return NATIVE_WORKS.filter(w=>w.id!==checkWorkId&&w.user_id===owner).flatMap(w=>
  Object.entries(sections(w)).flatMap(([section,name])=>{
   const layoutExists=!!w.workspace_layout?.sheets?.[section];
   const available=section==='providers'
    ?!providersOccupied&&(layoutExists||availableProviders.has(w.id))
    :layoutExists||availableSections.has(w.id+'|'+section);
   return available?[{work:w.id,section,label:name+' — '+w.name}]:[];
  })
 ).sort((a,b)=>a.label.localeCompare(b.label,'es'));
}
function templateOptions(){
 const choices=templateChoices();
 return `<optgroup label="Esta obra">${Object.entries(sections()).map(([id,name])=>`<option value="${id}" ${id===checkSection?'selected':''}>${E(name)}</option>`).join('')}</optgroup>
  ${choices.length?`<optgroup label="Copiar desde otra obra">${choices.map(x=>`<option value="${E(x.work+'|'+x.section)}">${E(x.label)}</option>`).join('')}</optgroup>`:''}`;
}
function templateSelector(){
 return '<select id="tcTemplateSelect" aria-label="Plantilla">'+templateOptions()+'</select><span id="tcTemplateStatus" class="small" role="status" hidden></span>';
}
function readChecklistTemplates(owner){
 const scope='user_id=eq.'+encodeURIComponent(owner)+'&order=';
 let timeout;
 return Promise.race([
  Promise.all([
   readAll('elite_work_checklist_items',scope+'work_id.asc,section.asc,id.asc','user_id,work_id,section'),
   readActiveAssignments(scope+'work_id.asc,id.asc','user_id,work_id')
  ]),
  new Promise(resolve=>{timeout=setTimeout(()=>resolve(null),5000)})
 ]).then(result=>result&&result.every(rows=>Array.isArray(rows)&&rows.every(row=>row.user_id===owner))?result:null)
  .catch(()=>null).finally(()=>clearTimeout(timeout));
}
function updateTemplateStatus(snapshot,replaceOptions=false){
 if(!snapshot||checklistSnapshot!==snapshot||!sameOwner(snapshot)||snapshot.work!==checkWorkId||!['checklist','supplierChecklist'].includes(mode))return;
 const select=$('tcTemplateSelect'),status=$('tcTemplateStatus');
 if(!select||!status)return;
 if(replaceOptions)select.innerHTML=templateOptions();
 status.hidden=snapshot.templateState==='ready';
 status.textContent=snapshot.templateState==='loading'?'Buscando plantillas de otras obras…':'No se pudieron cargar las plantillas de otras obras. ';
 if(snapshot.templateState!=='failed')return;
 const retry=document.createElement('button');retry.type='button';retry.className='light';retry.textContent='Reintentar plantillas';
 retry.onclick=()=>{
  if(checklistSnapshot!==snapshot||!sameOwner(snapshot)||busy||snapshot.templateState!=='failed')return;
  snapshot.templateState='loading';updateTemplateStatus(snapshot);
  void settleChecklistTemplates(snapshot,readChecklistTemplates(snapshot.owner));
 };
 status.append(retry);
}
async function settleChecklistTemplates(snapshot,pending){
 const result=await pending;
 if(checklistSnapshot!==snapshot||!sameOwner(snapshot))return;
 if(result)[snapshot.templates,snapshot.providerWorks]=result;
 snapshot.templateState=result?'ready':'failed';
 updateTemplateStatus(snapshot,!!result);
}
const templateCopyKey=c=>JSON.stringify([c.owner,c.epoch,c.work]);
const templateJSON=value=>Array.isArray(value)?value.map(templateJSON):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,templateJSON(value[key])])):value;
const templateEqual=(left,right)=>JSON.stringify(templateJSON(left))===JSON.stringify(templateJSON(right));
const templateNulls=value=>Array.isArray(value)?value.map(templateNulls):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).filter(([,child])=>child!=null).map(([key,child])=>[key,templateNulls(child)])):value;
async function templateWork(id,owner){
 const rows=await readAll('elite_works','id=eq.'+encodeURIComponent(id)+'&user_id=eq.'+encodeURIComponent(owner));
 if(!Array.isArray(rows)||rows.length!==1||rows[0].id!==id||rows[0].user_id!==owner||!rows[0].updated_at)throw Error('No se pudo identificar la obra de la copia.');
 return rows[0];
}
function templateRows(id,section,owner,columns='*'){
 const filter='work_id=eq.'+encodeURIComponent(id)+'&section=eq.'+encodeURIComponent(section)+'&user_id=eq.'+encodeURIComponent(owner);
 return readAll('elite_work_checklist_items',filter+'&order=position.asc,created_at.asc,id.asc',columns);
}
function showTemplateCopy(c,attempt){
 sheetError(attempt.unclear?'No se pudo identificar una única copia. Actualiza y revisa el selector antes de copiar otra vez.':'Copia sin confirmar. Comprueba el resultado antes de copiar otra vez.');
 const button=document.createElement('button');button.id='sheetCheckCopy';button.type='button';button.className='light';
 button.textContent=attempt.unclear?'Actualizar plantillas':'Comprobar copia';
 button.onclick=()=>{
  if(!live(c)||busy)return;
  if(attempt.unclear){pendingTemplateCopies.delete(templateCopyKey(c));return root.tcSheetRefresh();}
  return finishTemplateCopy(c,attempt,true);
 };
 $('sheetSaveStatus')?.append(' ',button);
}
async function finishTemplateCopy(c,attempt,checkFirst){
 const slot=templateCopyKey(c),{before,source,providers,expectedSheet,titles,label}=attempt;
 const cacheWork=row=>{NATIVE_WORKS=NATIVE_WORKS.map(w=>w.id===row.id?row:w)};
 const eligible=(row,section,rows)=>{
  if(!row||row.id!==c.work||row.user_id!==c.owner||row.archived_at||!row.updated_at||row.updated_at===before.updated_at||!Array.isArray(rows))return false;
  const old=layout(before),actual=layout(row);
  if(providers){
   if(section!=='providers'||Object.hasOwn(old.sheets||{},'providers')||rows.length)return false;
  }else if(!customSection(section)||Object.hasOwn(old.checklist_types||{},section)||Object.hasOwn(old.sheets||{},section))return false;
  const expected={...old,sheets:{...old.sheets,[section]:expectedSheet}};
  if(!providers)expected.checklist_types={...old.checklist_types,[section]:label};
  if(!templateEqual(actual,expected))return false;
  return rows.length===titles.length&&new Set(rows.map(item=>item.id)).size===rows.length&&rows.every((item,i)=>item.id&&item.user_id===c.owner&&item.work_id===c.work&&item.section===section&&item.title===titles[i]&&Number(item.position)===i&&!item.notes&&!item.due_date&&!item.completed_at&&!Object.keys(item.cell_values||{}).length);
 };
 const confirm=(row,section,rows)=>{
  pendingTemplateCopies.delete(slot);cacheWork(row);
  if(!providers)CHECKLIST_ITEMS=CHECKLIST_ITEMS.filter(item=>item.work_id!==c.work||item.section!==section).concat(rows);
  checklistSnapshot=null;checkSection=section;query='';renderChecklist();statusMessage(providers?'Formato de proveedores copiado.':'Plantilla copiada.');
 };
 const verify=async()=>{
  const latest=await templateWork(c.work,c.owner);
  if(!live(c))return false;
  if(latest.updated_at===before.updated_at)return true;
  const recent=layout(latest),old=layout(before);
  const added=Object.keys(recent.checklist_types||{}).filter(id=>!Object.hasOwn(old.checklist_types||{},id));
  const section=providers?'providers':added.length===1?added[0]:'';
  const rows=section&&!providers?await templateRows(c.work,section,c.owner):[];
  if(!live(c))return false;
  if(section&&eligible(latest,section,rows)){confirm(latest,section,rows);return false;}
  attempt.unclear=true;cacheWork(latest);checklistSnapshot=null;showTemplateCopy(c,attempt);
  return false;
 };
 busy=true;lockSheet(true);
 try{
  if(checkFirst&&!await verify())return;
  if(!live(c))return;
  pendingTemplateCopies.set(slot,attempt);
  let failure=null;
  try{
   const result=await eliteRequest('/rest/v1/rpc/tc_copy_checklist_template',{method:'POST',body:JSON.stringify({source_work:source.work,source_section:source.section,target_work:c.work,target_section:providers?'providers':null,expected_updated_at:before.updated_at})});
   if(!live(c))return;
   if(eligible(result?.work,result?.section,result?.rows)){confirm(result.work,result.section,result.rows);return;}
  }catch(error){failure=error;}
  if(!live(c)||!await verify())return;
  if(failure?.status>=400&&failure.status<500&&![408,409,429].includes(failure.status)){
   pendingTemplateCopies.delete(slot);sheetError(failure.message);return;
  }
  showTemplateCopy(c,attempt);
 }catch(error){if(live(c))showTemplateCopy(c,attempt);}
 finally{if(sameOwner(c)){busy=false;if(live(c))lockSheet(false)}}
}
async function applyTemplate(value){
 if(busy||!work())return;
 if(Object.hasOwn(sections(),value)){query='';return openChecklist(value,checkWorkId)}
 const source=templateChoices().find(x=>x.work+'|'+x.section===value);
 const select=$('tcTemplateSelect');
 if(select)select.value=checkSection;
 if(!source)return;
 const c=ctx(),before=work(),providers=source.section==='providers',waiting=pendingTemplateCopies.get(templateCopyKey(c));
 if(waiting){showTemplateCopy(c,waiting);return;}
 if(!confirm(providers?'¿Copiar el formato de Subcontratas y Proveedores?':'¿Crear una plantilla independiente con los nombres de filas y las columnas de «'+source.label+'»?'))return;
 busy=true;lockSheet(true);
 let attempt;
 try{
  const [origin,rows]=await Promise.all([templateWork(source.work,c.owner),providers?[]:templateRows(source.work,source.section,c.owner,'user_id,work_id,section,title')]);
  if(!live(c))return;
  if(!Array.isArray(rows)||rows.some(item=>item.user_id!==c.owner||item.work_id!==source.work||item.section!==source.section||typeof item.title!=='string'))throw Error('No se pudo comprobar la plantilla de origen. No se inició la copia.');
  const actual=layout(origin),sheet=actual.sheets?.[source.section]||{};
  const label=String(actual.checklist_type_labels?.[source.section]||'').trim()||String(actual.checklist_types?.[source.section]||'').trim()||CHECK_SECTIONS[source.section]||'Checklist';
  const expectedSheet=templateNulls(Object.fromEntries(['columns','hidden_columns','widths','scale'].map(key=>[key,sheet[key]])));
  attempt={before,source,providers,expectedSheet,titles:rows.map(item=>item.title),label:label.slice(0,100),unclear:false};
 }catch(e){if(live(c))sheetError(e.message)}
 finally{if(sameOwner(c)){busy=false;if(live(c))lockSheet(false)}}
 if(live(c)&&attempt)return finishTemplateCopy(c,attempt,false);
}
function defaultSection(w){
 return ({execution:'execution',closing:'close'})[w?.execution_state]||'prep';
}

let registryQuery='',registryArchived=false,registrySession=null;
function registryRenderer(body,owner,epoch,archived){
 let source=null,entries=[],shown=null;
 const alphabet=new Intl.Collator('es',{sensitivity:'base',numeric:true});
 const current=()=>owner===session?.user?.id&&epoch===sessionEpoch&&mode==='supplierRegistry'&&$('supplierBody')===body;
 return ()=>{
  if(!current())return;
  if(source!==CONTRACTORS){
   source=CONTRACTORS;
   entries=source.filter(company=>!!company.archived_at===archived)
    .sort((a,b)=>alphabet.compare(a.name,b.name)||a.id.localeCompare(b.id))
    .map(company=>({company,search:null}));
   // Invalidate even if the row identifiers are identical: contact data may have changed.
   shown=null;
  }
  const words=tcSearchWords(registryQuery);
  const rows=words.length?entries.filter(entry=>{
   entry.search??=tcSearchIndex(entry.company.name,entry.company.trade,entry.company.phone);
   return tcSearchIndexMatches(entry.search,words);
  }):entries;
  if(shown&&shown.length===rows.length&&rows.every((row,i)=>row===shown[i]))return;
  shown=rows;
  body.innerHTML=rows.map(({company:c})=>`<tr data-company="${E(c.id)}"><th scope="row"><button type="button" class="tc-company-name">${E(c.name)}</button></th><td>${E(c.trade||'—')}</td><td class="tc-company-phone">${E(c.phone||'')}</td></tr>`).join('')
   ||'<tr><td colspan="3">Sin empresas para esta selección.</td></tr>';
  body.querySelectorAll('[data-company]').forEach(row=>row.onclick=()=>{if(current())return editContractor(row.dataset.company)});
 };
}
function renderRegistry(){
 $('title').textContent='Registro de empresas';
 $('content').innerHTML=`<section class="panel tc-companies"><div class="tc-company-controls">
 <label class="tc-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input id="supplierSearch" type="search" aria-label="Buscar empresa, especialidad o teléfono" placeholder="Buscar…" value="${E(registryQuery)}"></label>
 <button type="button" class="dark" onclick="editContractor()">+ Empresa</button>
 <details class="tc-company-options"><summary aria-label="Opciones de empresas">Opciones</summary><div class="tc-company-options-menu"><button type="button" class="light" onclick="tcOpenCompanyImport()">Importar Excel, CSV o PDF</button>${root.tcHasCompanyUndo?.()?'<button type="button" class="light" onclick="tcOpenCompanyUndo()">Deshacer última importación</button>':''}<button type="button" class="light" id="supplierState" aria-pressed="${registryArchived}">${registryArchived?'Volver a empresas activas':'Empresas inactivas'}</button></div></details>
 </div>
 ${registryArchived?'<h2 class="tc-company-view-title">Empresas inactivas</h2>':''}
 <div class="tc-company-scroll" tabindex="0" aria-label="Registro de empresas"><table><thead><tr><th scope="col">Empresa</th><th scope="col">Especialidad</th><th scope="col">Teléfono</th></tr></thead><tbody id="supplierBody"></tbody></table></div></section>`;
 const owner=session?.user?.id,epoch=sessionEpoch,search=$('supplierSearch');
 const draw=registryRenderer($('supplierBody'),owner,epoch,registryArchived);
 const active=()=>owner===session?.user?.id&&epoch===sessionEpoch&&mode==='supplierRegistry'&&$('supplierSearch')===search;
 search.oninput=e=>{if(active()){registryQuery=e.target.value;draw()}};
 $('supplierState').onclick=()=>{if(active()){registryArchived=!registryArchived;renderRegistry();document.querySelector('.tc-company-options summary')?.focus()}};
 draw();
}
root.tcSupplierTab=function(tab='registry'){
 if(!session?.user?.id||!nativeReady||busy||tab!=='registry')return;
 if(!registrySession||!sameOwner(registrySession)){
  registrySession=ctx();registryQuery='';registryArchived=false;
 }
 mode='supplierRegistry';workDetailId=null;selectSection('suppliers');
 renderRegistry();
};
const previousRender=render;render=function(...args){
 if(mode==='supplierRegistry')return tcSupplierTab('registry');
 if(mode==='supplierChecklist')return openChecklist('providers',checkWorkId);
 return previousRender(...args);
};

function header(){return `<div class="tc-filter-bar"><label class="tc-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/></svg><input id="sheetSearch" type="search" aria-label="Buscar tarea u obra" placeholder="Buscar tarea u obra…" value="${E(query)}"></label><select id="sheetWork" aria-label="Obra del checklist">${NATIVE_WORKS.filter(w=>!w.archived_at).map(w=>`<option value="${w.id}" ${w.id===checkWorkId?'selected':''}>${E(w.name)}</option>`).join('')}</select></div>${templateSelector()}`}
openChecklist=async function(section=checkSection,workId=checkWorkId,supplier=false){
 // Keep an in-flight write on its originating view until its confirmed response.
 if(busy)return;
 const owner=session?.user?.id,epoch=sessionEpoch;
 const recentRegistryReturn=selectedSection==='suppliers'&&mode==='supplierRegistry'
  &&Date.now()-(checklistSnapshot?.confirmedAt||0)<20000;
 const nextWork=workId||NATIVE_WORKS.find(w=>!w.archived_at)?.id||'';
 const reuse=!!owner&&nativeReady&&(selectedSection===(supplier?'suppliers':'checklist')||recentRegistryReturn)
  &&checklistSnapshot?.owner===owner&&checklistSnapshot?.epoch===epoch&&checklistSnapshot?.work===nextWork;
 checkWorkId=nextWork;checkSection=section;const names=sections();if(!Object.hasOwn(names,section))checkSection=defaultSection(work());mode=supplier?'supplierChecklist':'checklist';workDetailId=null;selectSection(supplier?'suppliers':'checklist');const c=ctx(),sequence=++loadSequence;
 // A confirmed snapshot can be reused between types for the same work, not across works.
 if(reuse||!c.work){renderChecklist();return}
 checklistSnapshot=null;
 $('content').innerHTML='<p role="status">Cargando planilla…</p>';
 try{
  const filter='work_id=eq.'+encodeURIComponent(c.work)+'&';
  const templateRead=readChecklistTemplates(owner);
  const [rows,providers,tasks]=await Promise.all([
   readAll('elite_work_checklist_items',filter+'order=position.asc,created_at.asc,id.asc'),
   readActiveAssignments(filter+'order=created_at.asc,id.asc'),
   readAll('elite_tasks',filter+'order=position.asc,created_at.asc,id.asc')
  ]);
  if(!live(c)||sequence!==loadSequence)return;
  if([...rows,...providers,...tasks].some(row=>row.work_id!==c.work||row.user_id!==owner))throw Error('No se pudieron comprobar los datos de esta obra.');
  const mergeWork=(cache,confirmed)=>cache.filter(row=>row.work_id!==c.work).concat(confirmed);
  const originalOrder=(a,b)=>Number(a.position??Infinity)-Number(b.position??Infinity)||String(a.created_at||'').localeCompare(String(b.created_at||''))||String(a.id).localeCompare(String(b.id));
  CHECKLIST_ITEMS=mergeWork(CHECKLIST_ITEMS,rows).sort(originalOrder);
  WORK_CONTRACTORS=mergeWork(WORK_CONTRACTORS,providers);
  OWN_TASKS=mergeWork(OWN_TASKS,tasks).sort(originalOrder);
  const snapshot={owner,epoch,work:c.work,templates:[],providerWorks:[],templateState:'loading',confirmedAt:Date.now()};
  checklistSnapshot=snapshot;renderChecklist();
  void settleChecklistTemplates(snapshot,templateRead);
 }catch(e){
  if(live(c)&&sequence===loadSequence){checklistSnapshot=null;$('content').innerHTML='<p class="err">'+E(e.message)+'</p><button onclick="tcSheetRefresh()">Reintentar</button>'}
 }
};
function cells(row,col,providers,stages){
 const id=row.id,key=col.id;
 if(providers&&key.startsWith('stage_')){const step=key.slice(6);return controlCell(row,step,stages?.get(id)?.get(step)??null)}
 if(providers&&key==='name')return `<button class="control-name" onclick="editWorkContractor('${id}')">${E(row.name)}${row.concept_name||row.scope||row.activity_name?`<small class="control-activity">${E(row.concept_name||row.scope||'')}${row.planned_quantity!=null?` · ${E(row.planned_quantity)} ${E(row.concept_unit)}`:''}${row.activity_name?' · '+E(row.activity_name):''}</small>`:''}</button>`;
 const custom=key.startsWith('col_'),attempt=!providers&&pendingChecklistEdits.get(checklistRowKey(ctx()));
 const pending=attempt?.id===id&&attempt.key===key;
 const value=pending?attempt.value:custom?row.cell_values?.[key]:row[key];
 const state=pending?' aria-invalid="true"':'';

 if(key==='completed_at'){
  return `<label class="control-cell tc-completion control-${value?'done':'pending'}"><input type="checkbox" data-sheet-field="${key}"${state} aria-label="Completar ${E(row.title)}" ${value?'checked':''} onchange="tcSheetCell('${id}','${key}',this.checked,this)"><span>${pending?'Sin confirmar':value?'Completado':'Pendiente'}</span></label>`;
 }
 return `<input class="tc-sheet-field" data-sheet-field="${key}"${state} aria-label="${E(col.label)} · ${E(row.title||row.name)}" type="${['due_date','entry_date'].includes(key)?'date':'text'}" value="${E(value||'')}" placeholder="—" maxlength="${key==='notes'?5000:custom?2000:240}" onchange="tcSheetCell('${id}','${key}',this.value,this)">`;
}
function sheetMatrix(rows,cfg,providers){
 const cols=cfg.columns,widths=cols.map(c=>columnWidth(c.id,cfg));
 const stages=providers?indexControlStages():null;
 const head=cols.map((c,i)=>`<th scope="col"><button type="button" data-column-menu="${c.id}" title="Editar columna · ${E(c.label)}">${E(c.label)}</button><span role="separator" tabindex="0" aria-orientation="vertical" aria-valuemin="${minWidth}" aria-valuemax="${maxWidth}" aria-valuenow="${widths[i]}" aria-label="Ancho de ${E(c.label)}" data-column-resize="${c.id}"></span></th>`).join('');
 const body=rows.map(row=>{
  const values=cols.map((col,i)=>i===0?`<th scope="row">${cells(row,col,providers,stages)}</th>`:`<td>${cells(row,col,providers,stages)}</td>`).join('');
  return `<tr data-checklist-row="${E(row.id)}">${values}<td><button type="button" class="tc-row-remove" data-sheet-delete="${row.id}" aria-label="${providers?'Retirar asignación de':'Eliminar fila'} ${E(row.title||row.name)}">×</button></td></tr>`;
 }).join('');
 const width=widths.reduce((sum,w)=>sum+w,actionWidth);
 return `<div class="control-scroll tc-sheet-scroll" role="region" tabindex="0" aria-label="Cuadro de ${E(sections()[checkSection])}"><table class="control-table tc-sheet-table" style="width:${width}px;--sheet-scale:${cfg.scale}"><colgroup>${widths.map(w=>`<col style="width:${w}px">`).join('')}<col style="width:${actionWidth}px"></colgroup><thead><tr>${head}<th scope="col" aria-label="Acciones de fila">Fila</th></tr></thead><tbody>${body}</tbody></table></div>`;
}
renderChecklist=function(){
 const supplier=mode==='supplierChecklist';selectSection(supplier?'suppliers':'checklist');if(!supplier)mode='checklist';const w=work();if(!w){$('content').innerHTML='<section class="panel">'+(supplier?supplierTabs('checklist'):'')+'<p>Crea una obra para usar sus checklists.</p></section>';return}
 const providers=checkSection==='providers',q=query.trim().toLocaleLowerCase('es'),rows=(providers?WORK_CONTRACTORS:CHECKLIST_ITEMS).filter(r=>r.work_id===w.id&&(providers||r.section===checkSection)).filter(r=>tcSearchMatches(q,w.name,r.title,r.name,r.notes,r.scope,r.concept_name,r.activity_name,Object.values(r.cell_values||{}))),cfg=config(),cols=columns();planningWork=w.id;
 const previous=document.querySelector('.tc-sheet-scroll');
 const left=previous?.scrollLeft||0,top=previous?.scrollTop||0;
 const matches=q?NATIVE_WORKS.filter(other=>!other.archived_at&&other.id!==w.id&&tcSearchMatches(q,other.name)):[];
 const retryRow=!providers&&pendingChecklistRows.has(checklistRowKey(ctx()));
 const recover=cfg.hidden_columns.length||defaults().some(col=>!cols.some(c=>c.id===col.id));
 $('content').innerHTML=`<section class="panel control-panel tc-sheet"><div class="tc-tool-sticky">${supplier?supplierTabs('checklist'):''}${header()}</div>
 ${matches.length?`<div class="tc-sheet-tools">${matches.map(other=>`<button class="light" data-found-work="${other.id}">${E(other.name)}</button>`).join('')}</div>`:''}
 <div class="tc-sheet-tools"><button class="dark" id="sheetAddRow">${retryRow?'Comprobar fila':'+ Fila'}</button><button class="light" onclick="tcSheetAddColumn()">+ Columna</button>${supplier?'':`<button class="light" onclick="tcSheetAddType()">+ Plantilla</button><button type="button" class="light" onclick="tcSheetEditType()">Editar plantilla</button>${Object.keys(layout(w).archived_checklist_types||{}).length?'<button class="light" onclick="tcSheetRestoreTypes()">Recuperar plantillas</button>':''}` }${recover?'<button class="light" onclick="tcSheetRestoreColumns()">Recuperar columnas</button>':''}</div>
 <details id="sheetExport"><summary>Exportar planilla</summary><button type="button" class="light" data-format="pdf">PDF</button><button type="button" class="light" data-format="xlsx">Excel (.xlsx)</button></details>
 <p class="tc-sheet-save-status" id="sheetSaveStatus" role="status" aria-live="polite"></p>${sheetMatrix(rows,cfg,providers)}
</section>`;

 $('tcTemplateSelect').onchange=e=>applyTemplate(e.target.value);updateTemplateStatus(checklistSnapshot);
 $('sheetWork').onchange=e=>{query='';openChecklist(null,e.target.value,supplier)};
 $('sheetSearch').oninput=e=>{const pos=e.target.selectionStart;query=e.target.value;renderChecklist();$('sheetSearch').focus();$('sheetSearch').setSelectionRange(pos,pos)};
 document.querySelectorAll('[data-found-work]').forEach(b=>b.onclick=()=>{query='';openChecklist(null,b.dataset.foundWork,supplier)});document.querySelectorAll('[data-column-menu]').forEach(b=>b.onclick=()=>tcSheetColumn(b.dataset.columnMenu));document.querySelectorAll('[data-sheet-delete]').forEach(b=>b.onclick=()=>removeRow(b.dataset.sheetDelete));$('sheetAddRow').onclick=()=>providers?editWorkContractor():addRow();bindTable(cfg,left,top);
 const exportScope=ctx(),exportMenu=$('sheetExport'),table=document.querySelector('.tc-sheet-table');
 for(const control of exportMenu.querySelectorAll('summary,button'))control.addEventListener('mousedown',event=>event.preventDefault());
 for(const button of exportMenu.querySelectorAll('button[data-format]'))button.onclick=()=>{
  if(!live(exportScope)||!table.isConnected||!['checklist','supplierChecklist'].includes(mode))return;
  try{
   const header=Array.from(table.tHead.rows[0].cells).slice(0,-1).map(cell=>cell.querySelector('[data-column-menu]').textContent);
   const rows=Array.from(table.tBodies[0].rows,row=>Array.from(row.cells).slice(0,-1).map(cell=>{
    const input=cell.querySelector('input[data-sheet-field]');
    if(input?.type==='checkbox')return cell.querySelector('label span')?.textContent||'';
    if(input)return input.type==='date'?input.value.split('-').reverse().join('/'):input.value;
    return Array.from(cell.querySelector('button').childNodes,node=>node.textContent.trim()).filter(Boolean).join(' · ');
   }));
   const title=sections()[checkSection]+' · '+w.name;
   root.TCJournalHistoryExport.download({format:button.dataset.format,title,filename:'Planilla - '+title,rows:[header,...rows]});
   exportMenu.open=false;
  }catch(error){statusMessage(error.message||'No se pudo exportar la planilla.',true);}
 };
 const pendingCopy=pendingTemplateCopies.get(templateCopyKey(ctx())),pending=!providers&&pendingChecklistEdits.get(checklistRowKey(ctx()));if(pendingCopy)showTemplateCopy(ctx(),pendingCopy);else if(pending)showPendingChecklistEdit(ctx(),pending);
};
function sheetRevisionConflict(){const error=Error('La fila cambió en otro dispositivo. Actualiza antes de guardar.');error.code='TC_CHECKLIST_REVISION';return error}
async function writeRow(row,payload,providers,c){const table=providers?'elite_work_contractors':'elite_work_checklist_items',rows=await eliteRequest('/rest/v1/'+table+'?id=eq.'+row.id+'&updated_at=eq.'+encodeURIComponent(row.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)});if(!live(c))return;if(rows?.length!==1)throw sheetRevisionConflict();if(providers)WORK_CONTRACTORS=WORK_CONTRACTORS.map(x=>x.id===row.id?rows[0]:x);else CHECKLIST_ITEMS=CHECKLIST_ITEMS.map(x=>x.id===row.id?rows[0]:x);renderChecklist()}
function sameChecklistValue(key,left,right){
 if(key==='completed_at')return left==null||right==null?left==null&&right==null:Date.parse(left)===Date.parse(right);
 return (left??null)===(right??null);
}
function showPendingChecklistEdit(c,attempt,field=null){
 const input=field||document.querySelector('[data-checklist-row="'+attempt.id+'"] [data-sheet-field="'+attempt.key+'"]');
 if(input?.isConnected){
  if(attempt.key==='completed_at'){input.checked=attempt.value;const label=input.nextElementSibling;if(label)label.textContent='Sin confirmar';}
  else input.value=attempt.value;
  input.setAttribute('aria-invalid','true');
 }
 sheetError('Guardado sin confirmar. Reintenta para comprobar el cambio.');
 const status=$('sheetSaveStatus'),retry=document.createElement('button');
 retry.id='sheetRetryCell';retry.type='button';retry.className='light';retry.textContent='Comprobar cambio';
 retry.onclick=()=>live(c)?root.tcSheetCell(attempt.id,attempt.key,attempt.value,input,attempt.version):undefined;
 status?.append(' ',retry);
}
async function saveChecklistEdit(row,key,value,c,field){
 const slot=checklistRowKey(c),waiting=pendingChecklistEdits.get(slot);
 if(waiting&&(waiting.id!==row.id||waiting.key!==key||waiting.value!==value)){
  renderChecklist();return;
 }
 const custom=key.startsWith('col_'),requested=key==='completed_at'?(value?new Date().toISOString():null):custom?String(value):key==='due_date'?value||null:value||'';
 const attempt=waiting||{id:row.id,key,value,version:row.updated_at,requested,payload:custom?{cell_values:{...row.cell_values,[key]:requested}}:{[key]:requested}};
 const query='id=eq.'+encodeURIComponent(attempt.id)+'&work_id=eq.'+encodeURIComponent(c.work)+'&section=eq.'+encodeURIComponent(c.section)+'&user_id=eq.'+encodeURIComponent(c.owner);
 const table='elite_work_checklist_items';
 const exact=rows=>{
  if(!Array.isArray(rows)||rows.length>1||rows.some(item=>item.id!==attempt.id||item.work_id!==c.work||item.section!==c.section||item.user_id!==c.owner||!item.updated_at))throw Error('No se pudo identificar la edición.');
  return rows[0]??null;
 };
 const matches=item=>item&&item.updated_at!==attempt.version&&sameChecklistValue(key,custom?item.cell_values?.[key]:item[key],attempt.requested);
 const confirmed=item=>{
  pendingChecklistEdits.delete(slot);
  CHECKLIST_ITEMS=CHECKLIST_ITEMS.map(x=>x.id===item.id?item:x);
  renderChecklist();
 };
 const verify=async()=>{
  const actual=exact(await readAll(table,query));
  if(!live(c))return false;
  if(matches(actual)){confirmed(actual);return false;}
  if(!actual||actual.updated_at!==attempt.version){pendingChecklistEdits.delete(slot);throw sheetRevisionConflict();}
  return true;
 };
 if(waiting){
  let unchanged=false;try{unchanged=await verify()}catch(error){if(error.code==='TC_CHECKLIST_REVISION')throw error;if(live(c))showPendingChecklistEdit(c,attempt,field);return;}
  if(!unchanged)return;
 }
 if(!live(c))return;
 pendingChecklistEdits.set(slot,attempt);
 try{
  const result=await eliteRequest('/rest/v1/'+table+'?'+query+'&updated_at=eq.'+encodeURIComponent(attempt.version),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(attempt.payload)});
  if(!live(c))return;
  const actual=exact(result);
  if(!actual){pendingChecklistEdits.delete(slot);throw sheetRevisionConflict();}
  if(!matches(actual))throw Error('Respuesta de guardado incompleta.');
  confirmed(actual);return;
 }catch(error){
  if(!live(c))return;
  if(error.code==='TC_CHECKLIST_REVISION'||error.status>=400&&error.status<500&&![408,409,429].includes(error.status)){pendingChecklistEdits.delete(slot);throw error;}
  try{if(!await verify())return;}catch(failure){if(failure.code==='TC_CHECKLIST_REVISION')throw failure;}
  if(live(c))showPendingChecklistEdit(c,attempt,field);
 }
}
root.tcSheetCell=async(id,key,value,field=null,revision=undefined)=>{if(busy)return;const providers=checkSection==='providers',row=(providers?WORK_CONTRACTORS:CHECKLIST_ITEMS).find(r=>r.id===id&&r.work_id===checkWorkId);if(!row)return;const c=ctx();
 // A date on a resource assignment changes its reservation. Keep the inline
 // proposal, but confirm it through the same review as Control de Avance.
 if(providers&&key==='entry_date'&&row.concept_id){
  if(value===String(row.entry_date||'').slice(0,10))return;
  renderChecklist();
  editWorkContractor(row.id,null,{entryProposal:{value,original:String(row.entry_date||'').slice(0,10)}});
  return;
 }
 busy=true;lockSheet(true);try{if(revision!==undefined&&revision!==row.updated_at&&!pendingChecklistEdits.has(checklistRowKey(c)))throw sheetRevisionConflict();if(key==='title'&&!value.trim())throw Error('El elemento necesita nombre.');if(!providers&&(['title','notes','due_date','completed_at'].includes(key)||key.startsWith('col_'))){await saveChecklistEdit(row,key,value,c,field);return;}if(key.startsWith('col_'))await writeRow(row,{cell_values:{...row.cell_values,[key]:String(value)}},providers,c);else if(['title','notes','due_date','entry_date'].includes(key))await writeRow(row,{[key]:value||(['due_date','entry_date'].includes(key)?null:'')},providers,c)}catch(e){
  if(live(c)){
   if(field?.isConnected&&field.type==='text'&&(['title','notes'].includes(key)||key.startsWith('col_'))){
    // Leave the typed value in its cell. A manual retry uses the same guarded save.
    field.setAttribute('aria-invalid','true');
    if(e.code==='TC_CHECKLIST_REVISION'){
     field.readOnly=true;
     sheetError('Sin guardar. La fila cambió en otro dispositivo. Copia el borrador antes de actualizar.');
     return;
    }
    sheetError('Sin guardar. '+e.message);
    const status=$('sheetSaveStatus'),retry=document.createElement('button');
    retry.id='sheetRetryCell';retry.type='button';retry.className='light';retry.textContent='Reintentar';
    retry.onclick=()=>live(c)&&field.isConnected?root.tcSheetCell(id,key,field.value,field,row.updated_at):undefined;
    status?.append(' ',retry);
   }else{renderChecklist();sheetError(e.message)}
  }
 }finally{if(sameOwner(c)){busy=false;if(live(c))lockSheet(false)}}};
async function addRow(){
 if(busy)return;
 const c=ctx(),key=checklistRowKey(c),button=$('sheetAddRow'),waiting=pendingChecklistRows.get(key);
 if(!c.owner||!c.work||c.section==='providers')return;
 const draft=waiting||{id:crypto.randomUUID(),work_id:c.work,section:c.section,title:'Nuevo elemento',position:itemsPosition(c.work,c.section)};
 const scope='id=eq.'+encodeURIComponent(draft.id)+'&work_id=eq.'+encodeURIComponent(c.work)+'&section=eq.'+encodeURIComponent(c.section)+'&user_id=eq.'+encodeURIComponent(c.owner);
 // A response can be lost after the insert. Only the exact row can settle that attempt.
 const checked=rows=>{
  if(!Array.isArray(rows)||rows.length>1||rows.some(row=>row.id!==draft.id||row.user_id!==c.owner||row.work_id!==c.work||row.section!==c.section||!row.updated_at))throw Error('No se pudo identificar la fila. No se añadió otra.');
  return rows[0]??null;
 };
 const confirmRow=row=>{
  pendingChecklistRows.delete(key);
  CHECKLIST_ITEMS=CHECKLIST_ITEMS.filter(previous=>previous.id!==row.id).concat(row);
  renderChecklist();
  const field=document.querySelector('[data-checklist-row="'+draft.id+'"] input');
  (field||$('sheetAddRow'))?.focus();
  statusMessage('Fila añadida.');
 };
 busy=true;lockSheet(true);pendingChecklistRows.set(key,draft);
 try{
  if(waiting){
   const existing=checked(await readAll('elite_work_checklist_items',scope));
   if(!live(c))return;
   if(existing){confirmRow(existing);return;}
  }
  let saved=null;
  try{
   saved=checked(await eliteRequest('/rest/v1/elite_work_checklist_items',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(draft)}));
   if(!live(c))return;
   if(!saved)throw Error('Respuesta de guardado incompleta.');
  }catch(e){
   if(!live(c))return;
   if(e?.status>=400&&e.status<500&&![408,409,429].includes(e.status)){
    pendingChecklistRows.delete(key);throw e;
   }
   saved=checked(await readAll('elite_work_checklist_items',scope));
   if(!live(c))return;
   if(!saved)throw Error('No se confirmó el guardado.');
  }
  confirmRow(saved);
 }catch(e){
  if(live(c)){
   if(pendingChecklistRows.has(key)){
    if(button)button.textContent='Comprobar fila';
    sheetError('Guardado sin confirmar. Usa «Comprobar fila» antes de añadir otra.');
   }else{
    if(button)button.textContent='+ Fila';
    sheetError(e.message);
   }
  }
 }finally{if(sameOwner(c)){busy=false;if(live(c))lockSheet(false)}}
}
async function removeRow(id){
 if(busy)return;
 const providers=checkSection==='providers',row=(providers?WORK_CONTRACTORS:CHECKLIST_ITEMS).find(r=>r.id===id&&r.work_id===checkWorkId),c=ctx();
 if(!row||!(providers?confirmUnlinkAssignment():confirm('¿Eliminar esta fila y sus datos?')))return;
 busy=true;lockSheet(true);
 try{
  if(providers){
   await unlinkWorkAssignment(row);
   if(!live(c))return;
   await refreshControls(c.work);
  }else{
   const result=await eliteRequest('/rest/v1/elite_work_checklist_items?id=eq.'+id+'&updated_at=eq.'+encodeURIComponent(row.updated_at),{method:'DELETE',headers:{Prefer:'return=representation'}});
   if(!live(c))return;
   if(result?.length!==1)throw Error('La fila cambió. Actualiza antes de eliminar.');
   CHECKLIST_ITEMS=CHECKLIST_ITEMS.filter(x=>x.id!==id);renderChecklist();
  }
 }catch(e){if(live(c))sheetError(e.message)}finally{if(sameOwner(c)){busy=false;if(live(c))lockSheet(false)}}
}
function bindTable(cfg,left,top){
 const host=document.querySelector('.tc-sheet-scroll'),table=host.querySelector('table');
 const handles=[...table.querySelectorAll('[data-column-resize]')],cols=[...table.querySelectorAll('col')];
 let widths,scale,drag=null,pinch=null;
 function draw(){
  table.style.width=widths.reduce((sum,w)=>sum+w,actionWidth)+'px';
  table.style.setProperty('--sheet-scale',scale);
  // Keep other cells reachable when the first column is expanded on a narrow screen.
  host.classList.toggle('tc-unpin',widths[0]*scale>host.clientWidth*.58);
 }
 function apply(saved){
  scale=saved.scale;widths=saved.columns.map(c=>columnWidth(c.id,saved));
  widths.forEach((w,i)=>{cols[i].style.width=w+'px';handles[i].setAttribute('aria-valuenow',w)});
  draw();
 }
 apply(cfg);host.scrollLeft=left;host.scrollTop=top;
 if(typeof ResizeObserver!=='undefined'){
  sheetObserver=new ResizeObserver(()=>host.classList.toggle('tc-unpin',widths[0]*scale>host.clientWidth*.58));
  sheetObserver.observe(host);
 }
 function setWidth(i,value){
  const width=clampWidth(value);
  widths[i]=width;cols[i].style.width=width+'px';handles[i].setAttribute('aria-valuenow',width);draw();
 }
 function stopDrag(commit){
  if(!drag)return;
  const d=drag;drag=null;
  d.handle.classList.remove('is-resizing');
  if(d.handle.hasPointerCapture?.(d.pointer))d.handle.releasePointerCapture(d.pointer);
  if(!commit||!live(d.context)){setWidth(d.index,d.before);return}
  const width=widths[d.index];
  if(width!==d.before)changeConfig(c=>{c.widths[d.id]=width},apply);
 }
 handles.forEach((handle,i)=>{
  const id=handle.dataset.columnResize;
  handle.onkeydown=event=>{
   if(!['ArrowLeft','ArrowRight'].includes(event.key)||busy)return;
   event.preventDefault();
   const width=clampWidth(widths[i]+(event.key==='ArrowRight'?16:-16));
   if(width!==widths[i])changeConfig(c=>{c.widths[id]=width},apply);
  };
  handle.onpointerdown=event=>{
   if(busy||pinch||drag||event.button!==0||event.isPrimary===false)return;
   event.preventDefault();
   drag={context:ctx(),index:i,id,handle,pointer:event.pointerId,start:event.clientX,before:widths[i]};
   handle.setPointerCapture(event.pointerId);handle.classList.add('is-resizing');
  };
  handle.onpointermove=event=>{
   if(drag?.pointer===event.pointerId)setWidth(i,drag.before+(event.clientX-drag.start)/scale);
  };
  handle.onpointerup=event=>{if(drag?.pointer===event.pointerId)stopDrag(true)};
  handle.onlostpointercapture=handle.onpointercancel=event=>{if(drag?.pointer===event.pointerId)stopDrag(false)};
 });
 const distance=(a,b)=>Math.hypot(b.clientX-a.clientX,b.clientY-a.clientY);
 host.addEventListener('touchstart',event=>{
  if(event.touches.length!==2||busy)return;
  const [a,b]=event.touches;
  if(!host.contains(a.target)||!host.contains(b.target))return;
  event.preventDefault();stopDrag(false);
  const rect=host.getBoundingClientRect(),x=(a.clientX+b.clientX)/2-rect.left,y=(a.clientY+b.clientY)/2-rect.top;
  pinch={context:ctx(),distance:Math.max(1,distance(a,b)),scale,left:host.scrollLeft,top:host.scrollTop,x:(host.scrollLeft+x)/scale,y:(host.scrollTop+y)/scale};
 },{passive:false});
 host.addEventListener('touchmove',event=>{
  if(!pinch||event.touches.length!==2)return;
  event.preventDefault();
  const [a,b]=event.touches,rect=host.getBoundingClientRect();
  scale=Math.max(.6,Math.min(1.8,pinch.scale*distance(a,b)/pinch.distance));draw();
  host.scrollLeft=pinch.x*scale-((a.clientX+b.clientX)/2-rect.left);
  host.scrollTop=pinch.y*scale-((a.clientY+b.clientY)/2-rect.top);
 },{passive:false});
 host.addEventListener('touchend',event=>{
  if(!pinch||event.touches.length>=2)return;
  const previous=pinch;pinch=null;
  if(live(previous.context)&&Math.abs(previous.scale-scale)>.005){
   const value=Math.round(scale*1000)/1000;
   changeConfig(c=>{c.scale=value},apply);
  }else{scale=previous.scale;draw()}
 });
 host.addEventListener('touchcancel',()=>{
  if(!pinch)return;
  scale=pinch.scale;draw();host.scrollLeft=pinch.left;host.scrollTop=pinch.top;pinch=null;
 });
}
const oldControls=renderControlTable;renderControlTable=function(){if(['checklist','supplierChecklist'].includes(mode)&&checkSection==='providers'){checkWorkId=planningWork||checkWorkId;return renderChecklist()}return oldControls()};
const oldEnd=sessionViewEnded;sessionViewEnded=function(...args){sheetObserver?.disconnect();sheetObserver=null;query='';registryQuery='';registryKind='';registryArchived=false;loadSequence++;checklistSnapshot=null;pendingChecklistRows.clear();pendingChecklistEdits.clear();pendingTemplateCopies.clear();busy=false;return oldEnd(...args)};
})(window);
