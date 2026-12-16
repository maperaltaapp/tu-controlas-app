(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.TCCompanyImport=api;
})(typeof window==='undefined'?globalThis:window,function(){
 'use strict';
 const fields={name:'Empresa',trade:'Especialidad',phone:'Teléfono',email:'Correo'};
 const aliases={name:['empresa','nombre','razon social','proveedor','subcontrata','nombre de empresa'],trade:['especialidad','actividad','suministro','oficio'],phone:['telefono','telefonos','tel','movil','telefono principal','whatsapp'],email:['correo','email','e mail','correo electronico']};
 const trim=value=>String(value??'').trim();
 const key=value=>trim(value).toLowerCase().replace(/[áéíóúüñç]/g,c=>'aeiouunc'['áéíóúüñç'.indexOf(c)]).replace(/[^a-z0-9]+/g,' ').trim();
 const max={name:160,trade:240,phone:80,email:254};
 function mapping(header){
  return Object.fromEntries(Object.keys(fields).map(field=>[field,header.findIndex(value=>aliases[field].includes(key(value)))]));
 }
 // Only structured, unambiguous tables; PDF text coordinates are not a spreadsheet.
 function pdfCompanyRows(pages){
  const fail=()=>Error('El PDF debe contener una tabla de empresas con texto seleccionable y encabezados claros. Si no, usa Excel o CSV.');
  let header;
  const records=[];
  const names=['empresa','nombre de empresa','razon social'];
  for(const page of pages){
   let columns=null,found=0;
   for(const line of page){
    const cells=line.filter(cell=>trim(cell.str)).sort((a,b)=>a.x-b.x);
    if(!cells.length)continue;
    const values=cells.map(cell=>trim(cell.str));
    const kinds=values.map(value=>Object.keys(fields).find(field=>(field==='name'?names:aliases[field]).includes(key(value))));
    if(kinds.includes('name')){
     if(columns||cells.length<2||kinds.some(field=>!field)||new Set(kinds).size!==cells.length)throw fail();
     if(header&&header.join()!==kinds.join())throw fail();
     header=kinds;
     columns=cells;
     if(cells.some((cell,i)=>i>0&&cell.x<cells[i-1].x+cells[i-1].width+4))throw fail();
     continue;
    }
    if(!columns)continue;
    const row=columns.map(()=>null);
    for(const cell of cells){
     const idx=columns.findIndex((column,i)=>cell.x>=column.x-3&&(!columns[i+1]||cell.x+cell.width<columns[i+1].x-3));
     if(idx<0||row[idx]!==null||Math.abs(cell.x-columns[idx].x)>8)throw fail();
     row[idx]=trim(cell.str);
    }
    const name=row[header.indexOf('name')],email=row[header.indexOf('email')],phone=row[header.indexOf('phone')];
    if(!name||row.filter(Boolean).length<2||/^(?:total(?:es)?|subtotal(?:es)?|página|pagina)\b/i.test(name)||
       (email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))||
       (phone&&(!/^[+0-9().\s-]+$/.test(phone)||phone.replace(/\D/g,'').length<5)))throw fail();
    records.push(row);
    found++;
    if(records.length>250)throw fail();
   }
   if(!found)throw fail();
  }
  if(!records.length)throw fail();
  return [header.map(field=>fields[field]),...records];
 }
 function preview(rows,columns,previous){
  const known=new Map(),fileNames=new Set();
  for(const company of previous){
   const normalized=key(company.name);
   if(!known.has(normalized))known.set(normalized,[]);
   known.get(normalized).push(company);
  }
  return rows.map((row,index)=>{
   const data=Object.fromEntries(Object.keys(fields).map(field=>[field,trim(row[columns[field]])]));
   const normalized=key(data.name),matches=known.get(normalized)||[];
   let status='ready',match=null,patch=null;
   if(!normalized||Object.keys(fields).some(field=>data[field].length>max[field])
       ||(data.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)))status='invalid';
   else if(fileNames.has(normalized))status='duplicate';
   else if(matches.length){
    const [existing]=matches;
    if(matches.length===1&&existing.id&&existing.updated_at&&!existing.archived_at){
     const changes=Object.fromEntries(['trade','phone','email'].filter(field=>data[field]&&data[field]!==existing[field]).map(field=>[field,data[field]]));
     if(Object.keys(changes).length){
      status='match';match=existing;
      patch={id:existing.id,expected_updated_at:existing.updated_at,name:data.name,...changes};
     }else status='duplicate';
    }else status='duplicate';
   }
   if(status!=='invalid')fileNames.add(normalized);
   return {index,data,status,match,patch};
  });
 }
 return {fields,key,mapping,preview,pdfCompanyRows};
});
if(typeof window!=='undefined'){
 let lastImport=null;
 const endSession=sessionViewEnded;
 sessionViewEnded=function(...args){lastImport=null;return endSession(...args)};
 window.tcHasCompanyUndo=function(){
  return !!lastImport&&lastImport.owner===session?.user?.id&&lastImport.epoch===sessionEpoch;
 };
 window.tcOpenCompanyUndo=function(){
  if(!tcHasCompanyUndo()||mode!=='supplierRegistry')return;
  const saved=lastImport;
  const dialog=dialogForm(`<form id="companyUndo"><div class="top"><h2>Deshacer última importación</h2><button id="closeTask" type="button" class="light" aria-label="Cerrar">✕</button></div><p>Se restaurarán ${saved.updated} fichas y ${saved.created} altas pasarán a Empresas inactivas. Si alguna ficha cambió o alguna alta tiene vínculos, se conservará el lote completo.</p><div id="ciUndoStatus" class="status err" role="status"></div><button id="ciUndoSave" type="submit" class="dark">Deshacer importación</button></form>`);
  const current=()=>dialog.isConnected&&tcHasCompanyUndo()&&lastImport===saved&&mode==='supplierRegistry';
  const button=dialog.querySelector('#ciUndoSave'),close=dialog.querySelector('#closeTask');
  dialog.addEventListener('cancel',event=>{if(button.disabled)event.preventDefault()});
  dialog.querySelector('form').onsubmit=async event=>{
   event.preventDefault();
   if(!current()||button.disabled)return;
   button.disabled=true;close.disabled=true;
   try{
    const result=await eliteRequest('/rest/v1/rpc/tc_undo_company_import',{method:'POST',body:JSON.stringify({receipt:saved.receipt})});
    if(!current())return;
    if(!Array.isArray(result?.affected)||result.affected.length!==saved.receipt.length)throw Error('No se pudo verificar el deshacer. Actualiza el registro.');
    const actual=new Map(result.affected.map(company=>[company.id,company]));
    CONTRACTORS=CONTRACTORS.map(company=>actual.get(company.id)||company);
    lastImport=null;closeTaskDialog();tcSupplierTab('registry');
    statusMessage(`${result.restored} fichas restauradas. ${result.archived} altas pasaron a Empresas inactivas.`);
   }catch(error){if(current()){dialog.querySelector('#ciUndoStatus').textContent=error.message;button.disabled=false;close.disabled=false}}
  };
 };
 window.tcOpenCompanyImport=function(){
  if(!session?.user?.id||mode!=='supplierRegistry')return;
  const epoch=sessionEpoch,owner=session.user.id;
  const dialog=dialogForm(`<form id="companyImport"><div class="top"><h2>Importar empresas</h2><button id="closeTask" type="button" class="light" aria-label="Cerrar">✕</button></div>
   <label>Archivo Excel, CSV o PDF con texto<input type="file" id="ciFile" accept=".xlsx,.csv,.pdf" required></label>
   <label id="ciSheetRow" hidden>Hoja<select id="ciSheet"></select></label>
   <label>Registrar nuevas empresas como<select id="ciKind" required><option value="">Seleccionar</option><option value="supplier">Proveedores</option><option value="subcontractor">Subcontratas</option></select></label>
   <p class="small">Para conservar los ceros iniciales, guarda los teléfonos como texto en Excel.</p>
   <div id="ciMapping" class="form-pair"></div><div id="ciPreview"></div>
   <p id="ciStatus" role="status" aria-live="polite"></p><button id="ciSave" class="dark" type="submit" disabled>Importar empresas</button></form>`);
  const select=id=>dialog.querySelector('#'+id),api=window.TCCompanyImport,reader=window.TCEconomicImport;
  const current=()=>dialog.isConnected&&epoch===sessionEpoch&&owner===session?.user?.id&&mode==='supplierRegistry';
  let source=[],header=[],eligible=[],updates=[],entries=null,busy=false,sequence=0,rows=[];
  const approved=new Map();
  const names={ready:'Lista para importar',duplicate:'Duplicada · se omite',invalid:'Corrige nombre o correo'};
  const signature=row=>JSON.stringify(row.patch);
  const accepted=row=>approved.get(row.index)===signature(row);
  function state(row){
   if(!row.patch)return names[row.status];
   const changes=Object.keys(row.patch).filter(field=>field in api.fields&&field!=='name');
   return `<details class="tc-company-import-match"><summary>${accepted(row)?'Actualización elegida':'Coincidencia · se omite'}</summary><b>${esc(row.match.name)}</b><ul>${changes.map(field=>`<li>${api.fields[field]}: ${esc(row.match[field]||'—')} → ${esc(row.patch[field])}</li>`).join('')}</ul><button class="light" type="button" data-ci-approve="${row.index}">${accepted(row)?'Omitir esta fila':'Actualizar datos'}</button></details>`;
  }
  function render(rebuild=true){
   const selected=Object.fromEntries(Object.keys(api.fields).map(field=>[field,Number(select('ciMap-'+field)?.value??-1)]));
   const mapped=Object.values(selected).filter(index=>index>=0);
   rows=api.preview(source,selected,CONTRACTORS);
   for(const [index,saved] of approved)if(!rows[index]?.patch||saved!==signature(rows[index]))approved.delete(index);
   eligible=rows.filter(row=>row.status==='ready');
   updates=rows.filter(row=>row.patch&&accepted(row));
   select('ciKind').required=eligible.length>0;
   select('ciSave').disabled=busy||!eligible.length&&!updates.length||new Set(mapped).size!==mapped.length;
   select('ciStatus').textContent=new Set(mapped).size!==mapped.length?'Asigna una columna diferente a cada campo.':
    rows.length?`${eligible.length} listas · ${rows.filter(row=>row.status==='duplicate'||row.status==='match'&&!accepted(row)).length} duplicadas · ${rows.filter(row=>row.status==='invalid').length} con errores${updates.length?' · '+updates.length+' actualizaciones elegidas':''}`:'Sin filas para importar.';
   if(!rebuild){
    for(const row of rows){
     const cell=select('ciPreview').querySelector('[data-ci-state="'+row.index+'"]');
     const open=cell.querySelector('details')?.open;
     cell.innerHTML=state(row);
     if(open&&row.patch)cell.querySelector('details').open=true;
    }
    return;
   }
   select('ciPreview').innerHTML=rows.length?`<div class="tc-company-import-scroll"><table><thead><tr>${Object.values(api.fields).map(label=>'<th>'+label+'</th>').join('')}<th>Estado</th></tr></thead><tbody>${rows.map(row=>`<tr>${Object.keys(api.fields).map(field=>`<td>${selected[field]>=0?`<input aria-label="${api.fields[field]}, fila ${row.index+2}" data-ci-row="${row.index}" data-ci-col="${selected[field]}" value="${esc(row.data[field])}">`:'—'}</td>`).join('')}<td data-ci-state="${row.index}">${state(row)}</td></tr>`).join('')}</tbody></table></div>`:'';
   select('ciPreview').querySelectorAll('input').forEach(input=>input.onchange=()=>{
    source[Number(input.dataset.ciRow)][Number(input.dataset.ciCol)]=input.value;
    render(false);
   });
  }
  select('ciPreview').onclick=event=>{
   const button=event.target.closest('[data-ci-approve]');
   const row=button&&rows[Number(button.dataset.ciApprove)];
   if(!row?.patch||busy)return;
   if(accepted(row))approved.delete(row.index);else approved.set(row.index,signature(row));
   render(false);
   select('ciPreview').querySelector('[data-ci-approve="'+row.index+'"]').focus();
  };
  function loadRows(rows){
   if(rows.length<2||rows.length>251)throw Error('Elige una hoja con encabezados y entre 1 y 250 filas.');
   [header,...source]=rows.map(row=>row.slice(0,70).map(value=>typeof value==='string'?value.slice(0,500):value));
   const defaults=api.mapping(header);
   select('ciMapping').innerHTML=Object.entries(api.fields).map(([field,label])=>`<label>${label}<select id="ciMap-${field}"><option value="-1">Elegir columna</option>${header.map((name,i)=>`<option value="${i}" ${defaults[field]===i?'selected':''}>${esc(name||'Columna '+(i+1))}</option>`).join('')}</select></label>`).join('');
   select('ciMapping').querySelectorAll('select').forEach(input=>input.onchange=render);
   render();
  }
  function reset(){
   source=[];header=[];eligible=[];updates=[];rows=[];approved.clear();select('ciSave').disabled=true;
   select('ciMapping').replaceChildren();select('ciPreview').replaceChildren();
  }
  function fromSheet(){
   reset();
   try{loadRows(reader.rowsFromSheet(entries,select('ciSheet').value,DOMParser,{skipFormulas:true}));}
   catch(error){select('ciStatus').textContent=error.message}
  }
  select('ciSheet').onchange=fromSheet;
  select('ciFile').onchange=async()=>{
   const request=++sequence,file=select('ciFile').files[0];
   reset();select('ciSheetRow').hidden=true;entries=null;select('ciStatus').textContent='';
   if(!file)return;
   try{
    if(!file.size||file.size>8*1024*1024)throw Error('Selecciona un archivo de hasta 8 MB.');
    if(/\.xlsx$/i.test(file.name)){
     const workbook=await reader.zipEntries(await file.arrayBuffer());
     if(!current()||request!==sequence)return;
     const sheets=reader.workbookSheets(workbook,DOMParser);
     if(!sheets.length)throw Error('No se encontraron hojas compatibles.');
     entries=workbook;
     select('ciSheet').replaceChildren(...sheets.map(sheet=>new Option(sheet.label||'Hoja',sheet.id)));
     select('ciSheetRow').hidden=sheets.length===1;
     fromSheet();
    }else if(/\.csv$/i.test(file.name)){
     const content=await file.text();
     if(current()&&request===sequence)loadRows(reader.csvRows(content));
    }else if(/\.pdf$/i.test(file.name)){
     if(!confirm('¿Cargar PDF.js desde cdnjs? El PDF se procesa en este navegador.'))throw Error('No se leyó el PDF. Puedes usar Excel o CSV.');
     select('ciStatus').textContent='Leyendo PDF…';
     const pages=await reader.readPdfPages(file,true);
     if(current()&&request===sequence)loadRows(api.pdfCompanyRows(pages));
    }else throw Error('Formatos admitidos: XLSX, CSV y PDF con texto.');
   }catch(error){if(current()&&request===sequence)select('ciStatus').textContent=error.message}
  };
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault()});
  select('companyImport').onsubmit=async event=>{
   event.preventDefault();
   const kind=select('ciKind').value;
   if(!current()||busy||select('ciSave').disabled||eligible.length&&!kind)return;
   const actions=[eligible.length&&`${eligible.length} altas`,updates.length&&`${updates.length} actualizaciones`].filter(Boolean).join(' y ');
   if(!confirm(`¿Confirmar ${actions}?`))return;
   busy=true;
   const controls=[...dialog.querySelectorAll('button,input,select')].filter(control=>!control.disabled);
   controls.forEach(control=>control.disabled=true);
   try{
    const result=await eliteRequest('/rest/v1/rpc/tc_company_import_with_receipt',{method:'POST',body:JSON.stringify({batch:eligible.map(row=>row.data),company_kind:kind||null,changes:updates.map(row=>row.patch)})});
    if(!current())return;
    if(!Array.isArray(result?.created)||!Array.isArray(result?.updated)||!Number.isInteger(result?.skipped)||!Array.isArray(result?.receipt)||result.updated.length!==updates.length)
     throw Error('No se pudo confirmar la importación. Actualiza el registro antes de reintentar.');
    const saved=[...result.created,...result.updated],ids=new Set(saved.map(row=>row.id));
    CONTRACTORS=CONTRACTORS.filter(row=>!ids.has(row.id)).concat(saved);
    if(result.receipt.length)lastImport={owner,epoch,receipt:result.receipt,created:result.created.length,updated:result.updated.length};
    closeTaskDialog();tcSupplierTab('registry');
    statusMessage(`${result.created.length} empresas importadas. ${result.updated.length} actualizadas. ${result.skipped} coincidencias omitidas al guardar.`);
   }catch(error){if(current()){select('ciStatus').textContent=error.message;controls.forEach(control=>control.disabled=false)}}
   finally{busy=false}
  };
 };
}
