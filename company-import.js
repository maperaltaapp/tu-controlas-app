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
 function preview(rows,columns,previous){
  const known=new Set(previous.map(row=>key(row.name))),fileNames=new Set();
  return rows.map((row,index)=>{
   const data=Object.fromEntries(Object.keys(fields).map(field=>[field,trim(row[columns[field]])]));
   const normalized=key(data.name);
   let status='ready';
   if(!normalized||Object.keys(fields).some(field=>data[field].length>max[field])
       ||(data.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)))status='invalid';
   else if(known.has(normalized)||fileNames.has(normalized))status='duplicate';
   if(status!=='invalid')fileNames.add(normalized);
   return {index,data,status};
  });
 }
 return {fields,key,mapping,preview};
});
if(typeof window!=='undefined'){
 window.tcOpenCompanyImport=function(){
  if(!session?.user?.id||mode!=='supplierRegistry')return;
  const epoch=sessionEpoch,owner=session.user.id;
  const dialog=dialogForm(`<form id="companyImport"><div class="top"><h2>Importar empresas</h2><button id="closeTask" type="button" class="light" aria-label="Cerrar">✕</button></div>
   <label>Archivo Excel o CSV<input type="file" id="ciFile" accept=".xlsx,.csv" required></label>
   <label id="ciSheetRow" hidden>Hoja<select id="ciSheet"></select></label>
   <label>Registrar nuevas empresas como<select id="ciKind" required><option value="">Seleccionar</option><option value="supplier">Proveedores</option><option value="subcontractor">Subcontratas</option></select></label>
   <p class="small">Para conservar los ceros iniciales, guarda los teléfonos como texto en Excel.</p>
   <div id="ciMapping" class="form-pair"></div><div id="ciPreview"></div>
   <p id="ciStatus" role="status" aria-live="polite"></p><button id="ciSave" class="dark" type="submit" disabled>Importar empresas</button></form>`);
  const select=id=>dialog.querySelector('#'+id),api=window.TCCompanyImport,reader=window.TCEconomicImport;
  const current=()=>dialog.isConnected&&epoch===sessionEpoch&&owner===session?.user?.id&&mode==='supplierRegistry';
  let source=[],header=[],eligible=[],entries=null,busy=false,sequence=0;
  const names={ready:'Lista para importar',duplicate:'Duplicada · se omite',invalid:'Corrige nombre o correo'};
  function render(rebuild=true){
   const selected=Object.fromEntries(Object.keys(api.fields).map(field=>[field,Number(select('ciMap-'+field)?.value??-1)]));
   const mapped=Object.values(selected).filter(index=>index>=0);
   const rows=api.preview(source,selected,CONTRACTORS);
   eligible=rows.filter(row=>row.status==='ready');
   select('ciSave').disabled=busy||!eligible.length||new Set(mapped).size!==mapped.length;
   select('ciStatus').textContent=new Set(mapped).size!==mapped.length?'Asigna una columna diferente a cada campo.':
    rows.length?`${eligible.length} listas · ${rows.filter(row=>row.status==='duplicate').length} duplicadas · ${rows.filter(row=>row.status==='invalid').length} con errores`:'Sin filas para importar.';
   if(!rebuild){rows.forEach(({index,status})=>select('ciPreview').querySelector('[data-ci-state="'+index+'"]').textContent=names[status]);return}
   select('ciPreview').innerHTML=rows.length?`<div class="tc-company-import-scroll"><table><thead><tr>${Object.values(api.fields).map(label=>'<th>'+label+'</th>').join('')}<th>Estado</th></tr></thead><tbody>${rows.map(({index,data,status})=>`<tr>${Object.keys(api.fields).map(field=>`<td>${selected[field]>=0?`<input aria-label="${api.fields[field]}, fila ${index+2}" data-ci-row="${index}" data-ci-col="${selected[field]}" value="${esc(data[field])}">`:'—'}</td>`).join('')}<td data-ci-state="${index}">${names[status]}</td></tr>`).join('')}</tbody></table></div>`:'';
   select('ciPreview').querySelectorAll('input').forEach(input=>input.onchange=()=>{
    source[Number(input.dataset.ciRow)][Number(input.dataset.ciCol)]=input.value;
    render(false);
   });
  }
  function loadRows(rows){
   if(rows.length<2||rows.length>251)throw Error('Elige una hoja con encabezados y entre 1 y 250 filas.');
   [header,...source]=rows.map(row=>row.slice(0,70).map(value=>typeof value==='string'?value.slice(0,500):value));
   const defaults=api.mapping(header);
   select('ciMapping').innerHTML=Object.entries(api.fields).map(([field,label])=>`<label>${label}<select id="ciMap-${field}"><option value="-1">Elegir columna</option>${header.map((name,i)=>`<option value="${i}" ${defaults[field]===i?'selected':''}>${esc(name||'Columna '+(i+1))}</option>`).join('')}</select></label>`).join('');
   select('ciMapping').querySelectorAll('select').forEach(input=>input.onchange=render);
   render();
  }
  function reset(){
   source=[];header=[];eligible=[];select('ciSave').disabled=true;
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
    }else throw Error('Formatos admitidos: XLSX y CSV.');
   }catch(error){if(current()&&request===sequence)select('ciStatus').textContent=error.message}
  };
  dialog.addEventListener('cancel',event=>{if(busy)event.preventDefault()});
  select('companyImport').onsubmit=async event=>{
   event.preventDefault();
   const kind=select('ciKind').value;
   if(!current()||busy||select('ciSave').disabled||!kind||!eligible.length)return;
   if(!confirm('¿Importar '+eligible.length+' empresas nuevas? Se omitirán las coincidencias.'))return;
   busy=true;
   const controls=[...dialog.querySelectorAll('button,input,select')];
   controls.forEach(control=>control.disabled=true);
   try{
    const result=await eliteRequest('/rest/v1/rpc/tc_import_companies',{method:'POST',body:JSON.stringify({batch:eligible.map(row=>row.data),company_kind:kind})});
    if(!current())return;
    if(!Array.isArray(result?.created)||!Number.isInteger(result?.skipped))throw Error('No se pudo confirmar la importación. Actualiza el registro antes de reintentar.');
    const ids=new Set(result.created.map(row=>row.id));
    CONTRACTORS=CONTRACTORS.filter(row=>!ids.has(row.id)).concat(result.created);
    closeTaskDialog();tcSupplierTab('registry');
    statusMessage(`${result.created.length} empresas importadas. ${result.skipped} coincidencias omitidas al guardar.`);
   }catch(error){if(current()){select('ciStatus').textContent=error.message;controls.forEach(control=>control.disabled=false)}}
   finally{busy=false}
  };
 };
}
