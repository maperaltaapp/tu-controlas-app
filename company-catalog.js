(function(root){
'use strict';
const TYPES={machine:'Máquina',service:'Servicio',supply:'Suministro',labor:'Cuadrilla'};
const UNITS=['h','día','servicio','ud','m³','kg','m²','ml','t','jornal'];
const sameCatalog=(expected,actual)=>Array.isArray(actual)&&actual.length===expected.length&&expected.every((item,i)=>Object.keys(item).every(key=>item[key]===actual[i]?.[key]));
root.tcOpenCompanyCatalog=function(id){
 const company=CONTRACTORS.find(row=>row.id===id);
 if(!company||!session?.access_token||!session?.user?.id)return;
 const list=company.catalog||[];
 const entries=rows=>rows.map(item=>`<button class="tc-catalog-row light" type="button" data-catalog-item="${esc(item.id)}"><b>${esc(item.name)}</b><span>${esc(TYPES[item.kind])} · ${esc(item.unit)}</span></button>`).join('');
 const inactive=list.filter(item=>!item.active);
 const dialog=dialogForm(`<div class="tc-catalog"><div class="top"><h2>Catálogo de ${esc(company.name)}</h2><button id="closeTask" aria-label="Volver a la empresa" class="light" type="button">✕</button></div><div class="tc-catalog-list">${entries(list.filter(item=>item.active))||'<p class="small">Sin conceptos activos.</p>'}</div>${inactive.length?`<details><summary>Conceptos inactivos (${inactive.length})</summary><div class="tc-catalog-list">${entries(inactive)}</div></details>`:''}<button id="catalogNew" class="dark" type="button">+ Concepto</button></div>`);
 dialog.querySelector('#closeTask').onclick=()=>editContractor(id);
 dialog.querySelector('#catalogNew').onclick=()=>editCatalogItem(company);
 dialog.querySelectorAll('[data-catalog-item]').forEach(button=>button.onclick=()=>editCatalogItem(company,list.find(item=>item.id===button.dataset.catalogItem)));
};
function editCatalogItem(company,currentItem){
 const owner=session?.user?.id,epoch=sessionEpoch;
 const item=currentItem||{id:crypto.randomUUID(),name:'',kind:'service',unit:'servicio',active:true};
 const dialog=dialogForm(`<form id="catalogForm" class="tc-catalog"><div class="top"><h2>${currentItem?'Editar concepto':'Nuevo concepto'}</h2><button id="closeTask" aria-label="Volver al catálogo" class="light" type="button">✕</button></div><label>Nombre<input id="catalogName" required maxlength="120" value="${esc(item.name)}"></label><div class="form-pair"><label>Tipo<select id="catalogKind">${fieldOptions(TYPES,item.kind)}</select></label><label>Unidad<select id="catalogUnit">${fieldOptions(Object.fromEntries(UNITS.map(unit=>[unit,unit])),item.unit)}</select></label></div><div id="catalogError" class="status err" role="status"></div><div class="form-actions"><button class="dark" id="catalogSave" type="submit">Guardar concepto</button>${currentItem?`<button id="catalogActive" type="button" class="light">${item.active?'Retirar concepto':'Reactivar concepto'}</button>`:''}</div></form>`);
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
  if(updated.length>100){field('catalogError').textContent='El catálogo admite hasta 100 conceptos.';return}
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
})(window);
