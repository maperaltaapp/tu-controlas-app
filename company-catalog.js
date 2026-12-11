(function(root){
'use strict';
const TYPES={machine:'Máquina',service:'Servicio',supply:'Suministro',labor:'Cuadrilla'};
const UNITS=['h','día','servicio','ud','m³','kg','m²','ml','t','jornal'];
const sameCatalog=(expected,actual)=>Array.isArray(actual)&&actual.length===expected.length&&expected.every((item,i)=>Object.keys(item).every(key=>item[key]===actual[i]?.[key]));
function catalogOriginPlan(catalog,concept,{mode='unit'}={}){
 // Fixed-price contracts without an explicit resource are history only.
 if(!concept&&mode==='fixed')return {state:'reference-only'};
 const name=typeof concept?.name==='string'?concept.name.trim().replace(/\s+/g,' '):'';
 const kind=concept?.kind,unit=concept?.unit;
 if(!name||name.length>120||!Object.hasOwn(TYPES,kind)||!UNITS.includes(unit))return {state:'needs-confirmed-resource'};
 const key=s=>String(s??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ').toLocaleLowerCase('es-ES');
 const same=catalog.filter(item=>item.kind===kind&&key(item.name)===key(name));
 if(same.length>1)return {state:'conflict'};
 const match=same[0];
 if(match?.unit!==undefined&&match.unit!==unit)return {state:'conflict'};
 if(match)return {state:match.active?'reuse':'inactive',id:match.id};
 return {state:'new',resource:{name,kind,unit,active:true}};
}
function companyConditionHistory(rows,works,company,owner){
 const expected=new Map(works.filter(w=>w.user_id===owner).map(w=>[w.id,w]));
 const seen=new Set(),out=[];
 for(const row of rows){
  if(row.user_id!==owner||row.contractor_id!==company||!row.id)continue;
  for(const term of Array.isArray(row.economic_terms)?row.economic_terms:[]){
   if(!term?.id||!Number.isFinite(term.price)||term.price<0||!/^\d{4}-\d{2}-\d{2}$/.test(term.valid_from||'')||
    !['fixed','unit'].includes(term.mode)||term.mode==='unit'&&!UNITS.includes(term.unit))continue;
   const key=row.id+':'+term.id;if(seen.has(key))continue;seen.add(key);
   out.push({assignment:row.id,concept:row.concept_id||null,workId:row.work_id,work:expected.get(row.work_id)?.name||'Obra no disponible',editable:!!expected.get(row.work_id)&&!expected.get(row.work_id).archived_at&&!row.unlinked_at,resource:row.concept_name||(term.mode==='fixed'?'Contrato':'Tarifa'),
    mode:term.mode,unit:term.unit,price:term.price,date:term.valid_from,reference:term.reference||''});
  }
 }
 return out.sort((a,b)=>b.date.localeCompare(a.date)||a.work.localeCompare(b.work,'es'));
}
// Dates of use come from saved parts, not the contract's effective date.
function companyJornalPrices({company,owner,works,assignments=[],reports=[],valuations=[]}){
 const worksById=new Map(works.filter(w=>w.user_id===owner).map(w=>[w.id,w]));
 const own=row=>row.user_id===owner&&worksById.has(row.work_id);
 const names=new Map((company.catalog||[]).map(row=>[row.id,row.name]));
 const result=new Map(),records=new Map(reports.filter(own).map(row=>[row.id,row]));
 const civil=date=>{
  if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date))return false;
  const d=new Date(date+'T00:00:00Z');return Number.isFinite(+d)&&d.toISOString().slice(0,10)===date;
 };
 const register=(work,concept,price,date,kind,resource)=>{
  if(!concept||!worksById.has(work)||!Number.isFinite(price)||price<0||price>1e10||!civil(date))return;
  const id=JSON.stringify([concept,price]);let row=result.get(id);
  if(!row){row={concept,resource:names.get(concept)||resource||'Recurso',unit:'jornal',price,lastUse:null,lastRegistered:null};result.set(id,row);}
  const entry={work,workName:worksById.get(work).name,date,kind};
  const field=kind==='Tarifa'?'lastRegistered':'lastUse',current=row[field];
  if(!current||date>current.date||date===current.date&&((kind==='Valoración'&&current.kind!=='Valoración')||kind===current.kind&&work.localeCompare(current.work)<0))row[field]=entry;
 };
 for(const a of assignments.filter(own)){
  if(a.contractor_id!==company.id)continue;
  for(const term of a.economic_terms||[])if(term?.mode==='unit'&&term.unit==='jornal')register(a.work_id,a.concept_id,term.price,term.valid_from,'Tarifa',a.concept_name);
 }
 for(const r of records.values()){
  for(const e of r.jornal_estimates||[]){
   const key=e?.activity_key;
   if(!Array.isArray(key)||key.length!==4||key[2]!==company.id||!['manual','tarifa vigente','valoración anterior'].includes(e.basis))continue;
   register(r.work_id,key[3],e.price,r.report_date,'Estimación',null);
  }
 }
 const inScope=valuations.filter(row=>own(row)&&row.kind==='accrual');
 const replaced=new Set(inScope.map(row=>row.valuation?.input?.previous_id).filter(Boolean));
 for(const e of inScope){
  const v=e.valuation,k=v?.input?.activity_key,r=records.get(v?.input?.report_id);
  if(replaced.has(e.id)||!r||r.work_id!==e.work_id||k?.[2]!==company.id||v.input.void!==false||v.snapshot?.unit!=='jornal'||(v.snapshot.mode??'unit')!=='unit')continue;
  register(e.work_id,k[3],v.snapshot.price,r.report_date,'Valoración',v.snapshot.resource);
 }
 return [...result.values()].sort((a,b)=>a.resource.localeCompare(b.resource,'es')||(b.lastUse?.date||b.lastRegistered?.date||'').localeCompare(a.lastUse?.date||a.lastRegistered?.date||'')||a.price-b.price);
}
function companyTariffRows(input){
 const {company,owner,works,assignments=[]}=input;
 const names=new Map((company.catalog||[]).map(item=>[item.id,item.name]));
 const group=new Map(),route=(identity,mode,unit,price)=>JSON.stringify([identity,mode,unit,price]);
 for(const term of companyConditionHistory(assignments,works,company.id,owner)){
  const id=route(term.concept||['assignment',term.assignment],term.mode,term.unit,term.price);
  let row=group.get(id);
  if(!row){row={concept:term.concept,resource:names.get(term.concept)||term.resource,mode:term.mode,unit:term.unit,price:term.price,conditions:[],lastUse:null};group.set(id,row);}
  if(!row.conditions.some(c=>c.workId===term.workId&&c.date===term.date&&c.reference===term.reference))row.conditions.push(term);
 }
 for(const usage of companyJornalPrices(input)){
  if(!usage.lastUse)continue; // Registered prices already appear with their precise contract scope.
  const id=route(usage.concept,'unit','jornal',usage.price);
  const known=group.get(id);
  if(known)known.lastUse=usage.lastUse;
  else group.set(id,{...usage,mode:'unit',conditions:[]});
 }
 return [...group.values()].sort((a,b)=>a.resource.localeCompare(b.resource,'es')||
  (b.conditions[0]?.date||b.lastUse?.date||'').localeCompare(a.conditions[0]?.date||a.lastUse?.date||'')||a.price-b.price);
}
root.tcOpenCompanyCatalog=function(id){
 const company=CONTRACTORS.find(row=>row.id===id);
 const owner=session?.user?.id,epoch=sessionEpoch;
 if(!company||company.user_id!==owner||!session?.access_token||!owner)return;
 const list=company.catalog||[];
 const entries=rows=>rows.map(item=>`<button class="tc-catalog-row light" type="button" data-catalog-item="${esc(item.id)}"><b>${esc(item.name)}</b><span>${esc(TYPES[item.kind])} · ${esc(item.unit)}</span></button>`).join('');
 const inactive=list.filter(item=>!item.active);
 const dialog=dialogForm(`<div class="tc-catalog"><div class="top"><h2>Tarifario de ${esc(company.name)}</h2><button id="closeTask" aria-label="Volver a la empresa" class="light" type="button">✕</button></div><div id="catalogTariffStatus" role="status"></div><p id="tariffEditStatus" class="status err" role="status"></p><ul id="catalogTariffRows" class="tc-tariff-list" aria-label="Precios"></ul><div id="catalogUnpriced" class="tc-catalog-list">${entries(list.filter(item=>item.active))}</div>${inactive.length?`<p class="small">Conceptos inactivos (${inactive.length})</p><div class="tc-catalog-list">${entries(inactive)}</div>`:''}<div class="form-actions"><button id="catalogNew" class="dark" type="button">+ Concepto</button>${root.tcOpenTariffWorkbook?`<button id="catalogWorkbook" class="light" type="button">Importar tarifas de Excel</button>`:''}</div></div>`);
 const control=id=>dialog.querySelector('#'+id);
 control('closeTask').onclick=()=>editContractor(id);
 control('catalogNew').onclick=()=>editCatalogItem(company);
 if(control('catalogWorkbook'))control('catalogWorkbook').onclick=()=>root.tcOpenTariffWorkbook(id);
 const bind=()=>dialog.querySelectorAll('[data-catalog-item]').forEach(button=>button.onclick=()=>{
  const item=list.find(row=>row.id===button.dataset.catalogItem);
  if(item)editCatalogItem(company,item);
 });
 bind();
 let request=0,editRequest=0;
 const money=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:4});
 const status=control('catalogTariffStatus'),rows=control('catalogTariffRows');
 const signedIn=()=>session?.user?.id===owner&&sessionEpoch===epoch&&session?.access_token;
 async function updatePrice(target,button){
  const ticket=++editRequest;
  const live=()=>dialog.isConnected&&signedIn()&&ticket===editRequest;
  if(!live()||!root.TCCompanyTerms)return;
  button.disabled=true;
  const error=control('tariffEditStatus');error.textContent='';
  try{
   const result=await readAll('elite_work_contractors','id=eq.'+encodeURIComponent(target.assignment)+'&work_id=eq.'+
    encodeURIComponent(target.workId)+'&contractor_id=eq.'+encodeURIComponent(id)+'&user_id=eq.'+encodeURIComponent(owner));
   if(!live())return;
   const exact=result.length===1&&result[0];
   if(!exact||exact.id!==target.assignment||exact.work_id!==target.workId||exact.contractor_id!==id||exact.user_id!==owner||
      exact.concept_id!==target.concept||exact.concept_unit!==target.unit||exact.unlinked_at||
      !NATIVE_WORKS.some(w=>w.id===target.workId&&w.user_id===owner&&!w.archived_at))throw Error('La asignación ya no está disponible. Vuelve a abrir el tarifario.');
   root.TCCompanyTerms.open(exact,{guard:()=>!!signedIn(),onBack:()=>root.tcOpenCompanyCatalog(id),newUnitPrice:true});
  }catch(e){if(live())error.textContent=e.message;}
  finally{if(dialog.isConnected&&signedIn())button.disabled=false;}
 }
 async function loadTariffs(){
  const ticket=++request;
  const live=()=>dialog.isConnected&&ticket===request&&session?.user?.id===owner&&sessionEpoch===epoch&&session?.access_token;
  if(!live())return;
  status.textContent='Cargando precios…';
  const uid='user_id=eq.'+encodeURIComponent(owner),companyFilter='contractor_id=eq.'+encodeURIComponent(id);
  const reportScope=uid+'&activities=cs.'+encodeURIComponent(JSON.stringify([{contractor_id:id}]))+'&order=report_date.desc,id.asc';
  const readReports=async()=>{
   try{return await readAll('elite_daily_reports',reportScope,'id,user_id,work_id,report_date,jornal_estimates');}
   catch(e){if(!['42703','PGRST204'].includes(e?.code)||!live())throw e;return readAll('elite_daily_reports',reportScope,'id,user_id,work_id,report_date');}
  };
  const retry=label=>{
   status.innerHTML=`${esc(label)} <button type="button" class="light" id="tariffRetry">Reintentar</button>`;
   control('tariffRetry').onclick=loadTariffs;
  };
  const [terms,used,accrual]=await Promise.allSettled([
   readAll('elite_work_contractors',uid+'&'+companyFilter+'&order=id.asc','id,user_id,work_id,contractor_id,concept_id,concept_name,unlinked_at,economic_terms'),
   readReports(),
   readAll('elite_work_economic_entries',uid+'&kind=eq.accrual&valuation->input->activity_key->>2=eq.'+encodeURIComponent(id)+'&order=id.asc','id,user_id,work_id,kind,valuation'),
  ]);
  if(!live())return;
  if(terms.status!=='fulfilled'){retry('No se pudieron cargar los precios.');return;}
  const complete=used.status==='fulfilled'&&accrual.status==='fulfilled';
  const data=companyTariffRows({company,owner,works:NATIVE_WORKS,assignments:terms.value,reports:complete?used.value:[],valuations:complete?accrual.value:[]});
  const priced=new Set(),editable=new Set(list.filter(item=>item.active).map(item=>item.id));
  const updateTargets=[],alreadyUpdated=new Set();
  rows.innerHTML=data.map(row=>{
   const title=`<strong>${esc(row.resource)}</strong><span>${esc(money.format(row.price)+(row.mode==='unit'?'/'+row.unit:''))}</span>`;
   const editableHere=row.mode==='unit'&&row.concept?row.conditions.filter(term=>term.editable):[];
   const assignmentsToEdit=new Set(editableHere.map(term=>term.assignment));
   const target=assignmentsToEdit.size===1&&!alreadyUpdated.has(editableHere[0].assignment)&&editableHere[0];
   if(target)alreadyUpdated.add(target.assignment);
   const button=target?`<button class="light" type="button" data-tariff-update="${updateTargets.push(target)-1}" aria-label="Actualizar precio de ${esc(row.resource)} en ${esc(target.work)}">Actualizar precio</button>`:'';
   const contracts=row.conditions.map(term=>`<small>${esc(term.work)} · Vigente desde ${esc(workDateLabel(term.date))}${term.reference?' · '+esc(term.reference):''}</small>`).join('');
   const used=row.lastUse?`<small>Último uso: ${esc(workDateLabel(row.lastUse.date))} · ${esc(row.lastUse.workName)} · ${esc(row.lastUse.kind)}</small>`:'';
   const edit=editable.has(row.concept)&&!priced.has(row.concept)?`<button class="light" type="button" data-catalog-item="${esc(row.concept)}" aria-label="Editar concepto: ${esc(row.resource)}">Editar concepto</button>`:'';
   if(row.concept)priced.add(row.concept);
   return `<li><div class="tc-tariff-price">${title}</div>${contracts}${used}${button}${edit}</li>`;
  }).join('');
  control('catalogUnpriced').innerHTML=entries(list.filter(item=>item.active&&!priced.has(item.id)));
  bind();
  rows.querySelectorAll('[data-tariff-update]').forEach(button=>button.onclick=()=>updatePrice(updateTargets[Number(button.dataset.tariffUpdate)],button));
  if(!complete)retry('No se pudo consultar el último uso.');
  else status.textContent=data.length?'':'Sin precios registrados.';
 }
 void loadTariffs();
};
function editCatalogItem(company,currentItem){
 const owner=session?.user?.id,epoch=sessionEpoch;
 const item=currentItem||{id:crypto.randomUUID(),name:'',kind:'service',unit:'servicio',active:true};
 const dialog=dialogForm(`<form id="catalogForm" class="tc-catalog"><div class="top"><h2>${currentItem?'Editar concepto':'Nuevo concepto'}</h2><button id="closeTask" aria-label="Volver al tarifario" class="light" type="button">✕</button></div><label>Nombre<input id="catalogName" required maxlength="120" value="${esc(item.name)}"></label><div class="form-pair"><label>Tipo<select id="catalogKind">${fieldOptions(TYPES,item.kind)}</select></label><label>Unidad<select id="catalogUnit">${fieldOptions(Object.fromEntries(UNITS.map(unit=>[unit,unit])),item.unit)}</select></label></div><div id="catalogError" class="status err" role="status"></div><div class="form-actions"><button class="dark" id="catalogSave" type="submit">Guardar concepto</button>${currentItem?`<button id="catalogActive" type="button" class="light">${item.active?'Retirar concepto':'Reactivar concepto'}</button>`:''}</div></form>`);
 const field=id=>dialog.querySelector('#'+id),form=field('catalogForm');
 const active=()=>dialog.isConnected&&session?.user?.id===owner&&!!session?.access_token&&epoch===sessionEpoch;
 let saving=false;
 field('closeTask').onclick=()=>{if(!saving&&active())root.tcOpenCompanyCatalog(company.id)};
 dialog.addEventListener('cancel',event=>{event.preventDefault();if(!saving&&active())root.tcOpenCompanyCatalog(company.id)});
 async function save(next){
  if(!active()||saving)return;
  const catalog=company.catalog||[];
  const updated=currentItem?catalog.map(row=>row.id===item.id?next:row):[...catalog,next];
  if(!next.name||!Object.hasOwn(TYPES,next.kind)||!UNITS.includes(next.unit)){field('catalogError').textContent='Escribe un nombre y elige tipo y unidad.';return}
  if(updated.length>100){field('catalogError').textContent='El tarifario admite hasta 100 conceptos.';return}
  saving=true;
  const controls=[...form.querySelectorAll('button,input,select')];
  controls.forEach(control=>control.disabled=true);
  try{
   const rows=await eliteRequest('/rest/v1/elite_contractors?id=eq.'+encodeURIComponent(company.id)+'&updated_at=eq.'+encodeURIComponent(company.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({catalog:updated})});
   if(!active())return;
   if(rows.length!==1||rows[0].id!==company.id||!sameCatalog(updated,rows[0].catalog))throw Error('La empresa cambió. Actualiza el registro antes de guardar.');
   CONTRACTORS=CONTRACTORS.map(row=>row.id===company.id?rows[0]:row);
   root.tcOpenCompanyCatalog(company.id);
  }catch(error){if(active())field('catalogError').textContent=error.message}
  finally{if(active()){saving=false;controls.forEach(control=>control.disabled=false)}}
 }
 form.onsubmit=event=>{event.preventDefault();void save({...item,name:field('catalogName').value.trim(),kind:field('catalogKind').value,unit:field('catalogUnit').value})};
 if(currentItem)field('catalogActive').onclick=()=>save({...item,active:!item.active});
}
if(typeof module!=='undefined')module.exports={companyConditionHistory,catalogOriginPlan,companyJornalPrices,companyTariffRows};
})(typeof window==='undefined'?globalThis:window);
