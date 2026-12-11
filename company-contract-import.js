/* Preview a single explicit contract/tariff row. No persistence or network writes. */
(function(root,factory){
 const node=typeof module!=='undefined'&&typeof require==='function';
 const api=factory(node?require('./economic-import.js'):root.TCEconomicImport);
 if(node)module.exports=api;else root.TCCompanyContractImport=api;
})(typeof window==='undefined'?globalThis:window,function(readers){
'use strict';
const key=value=>String(value??'').trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
const words={
 company:['empresa','proveedor','subcontrata'],concept:['recurso','concepto'],kind:['tipo de recurso'],conceptUnit:['unidad del recurso'],mode:['modalidad','tipo de precio'],
 unit:['unidad','ud.'],price:['importe','importe (€)','precio','precio (€)','tarifa'],date:['vigente desde','fecha vigencia','fecha de vigencia'],
 reference:['referencia','referencia del contrato','nº contrato'],note:['alcance','motivo','observaciones']
};
const labels=value=>Object.entries(words).find(([,aliases])=>aliases.includes(key(value)))?.[0]||null;
const canonicalUnit=value=>({horas:'h',hora:'h',h:'h',dia:'día',dias:'día',jornal:'jornal',jornales:'jornal',servicio:'servicio',ud:'ud','m³':'m³',m3:'m³',kg:'kg','m²':'m²',m2:'m²',ml:'ml',t:'t',contrato:'contrato'})[key(value)]||null;
function dateValue(value){
 const raw=String(value??'').trim(),iso=/^(\d{4})-(\d{2})-(\d{2})$/.exec(raw),eu=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(raw);
 const candidate=iso?raw:eu?eu[3]+'-'+eu[2]+'-'+eu[1]:null,ms=Date.parse(candidate||'');
 return Number.isFinite(ms)&&new Date(ms).toISOString().slice(0,10)===candidate&&candidate>='1990-01-01'&&candidate<='2100-12-31'?candidate:null;
}
function priceValue(value){
 if(typeof value==='number')return Number.isFinite(value)?value:null;
 const s=String(value??'').trim().replace(/\s*(?:EUR|€)$/i,'');
 if(/^\d+$/.test(s)||/^\d+,\d{1,4}$/.test(s)||/^\d+\.\d{1,2}$/.test(s)||/^\d+\.\d{4}$/.test(s))
  return Number(s.replace(',','.'));
 if(/^\d{1,3}(?:\.\d{3})+,\d{1,4}$/.test(s))return Number(s.replace(/\./g,'').replace(',','.'));
 // One dot and three digits could mean either grouping or a tariff fraction.
 return null;
}
function proposal(row,assignment,validate){
 const company=String(row.company??'').trim(),concept=String(row.concept??'').trim();
 if(!company||key(company)!==key(assignment.name)||concept&&key(concept)!==key(assignment.concept_name)&&!(assignment.accept_resource&&!assignment.concept_name))return null;
 const mod=key(row.mode),mode=['precio cerrado','contrato cerrado','precio fijo'].includes(mod)?'fixed':
  ['tarifa por unidad','precio unitario','unitaria'].includes(mod)?'unit':null;
 const unit=mode==='fixed'?'contrato':canonicalUnit(row.unit);
 if(mode==='fixed'&&String(row.unit??'').trim()&&canonicalUnit(row.unit)!=='contrato')return null;
 const rawPrice=String(row.price??'').trim();
 if(!rawPrice||!mode||!unit)return null;
 const date=dateValue(row.date),price=priceValue(row.price);
 if(!date||!Number.isFinite(price))return null;
 try{
  const item=validate({mode,unit,price,valid_from:date,reference:String(row.reference??'').trim(),note:String(row.note??'').trim()||'Importado para revisar'});
  const kind={maquina:'machine',servicio:'service',suministro:'supply',cuadrilla:'labor'}[key(row.kind)]||'';
  return concept&&assignment.accept_resource&&!assignment.concept_name
   ?{...item,resource:{name:concept,kind,unit:mode==='unit'?unit:(canonicalUnit(row.conceptUnit)||'')}}:item;
 }catch{return null;}
}
function selectOne(tables,assignment,validate){
 let chosen=null;
 for(const table of tables){
  if(table.error)continue;
  const rows=table.rows||[],head=rows.findIndex(row=>{
   const fields=row.map(labels);
   return ['company','mode','price','date'].every(n=>fields.includes(n));
  });
  if(head<0)continue;
  const columns=rows[head].map(labels),known=columns.filter(Boolean);
  if(new Set(known).size!==known.length)throw Error('Hay columnas repetidas en el contrato.');
  for(let i=head+1;i<rows.length;i++){
   const row=rows[i],source=Object.fromEntries(columns.flatMap((k,j)=>k?[[k,row[j]]]:[]));
   if(key(source.company)!==key(assignment.name)||String(source.concept??'').trim()&&key(source.concept)!==key(assignment.concept_name)&&!(assignment.accept_resource&&!assignment.concept_name))continue;
   if(table.formulaRows?.includes(i))throw Error('La fila del contrato tiene fórmulas sin un valor inequívoco.');
   const item=proposal(source,assignment,validate);
   if(!item)throw Error('La condición de esta empresa no es inequívoca. Comprobá modalidad, importe y fecha.');
   if(chosen)throw Error('Hay varias condiciones para esta empresa. Separa una sola revisión para importarla.');
   chosen=item;
  }
 }
 if(!chosen)throw Error('No encontré una revisión inequívoca para esta empresa y recurso. Comprobá modalidad, importe y fecha.');
 return chosen;
}
async function inspect(file,assignment,validate,allowPdf=false){
 if(!file||!readers?.readTables||typeof validate!=='function')throw Error('No se puede leer el archivo de contrato.');
 return selectOne(await readers.readTables(file,allowPdf),assignment,validate);
}
const batchAliases={
 company:words.company,concept:[...words.concept,'maquina','maquinaria','equipo','descripcion'],kind:words.kind,
 unit:[...words.unit,'unidad de precio','unidad de tarifa'],price:[...words.price,'precio unitario','precio unitario (€)'],
 date:words.date,reference:words.reference,note:words.note
};
function batchPrices(table,company,defaults,validate){
 if(!company?.id||!String(company.name||'').trim()||!table||table.error)throw Error('Selecciona una empresa y una hoja válida.');
 const rows=table.rows||[],field=v=>Object.entries(batchAliases).find(([,aliases])=>aliases.includes(key(v)))?.[0];
 const head=rows.findIndex(row=>['concept','unit','price'].every(f=>row.map(field).includes(f)));
 if(head<0)throw Error('La hoja necesita las columnas Recurso, Unidad y Precio.');
 const columns=rows[head].map(field),labels=columns.filter(Boolean);
 if(new Set(labels).size!==labels.length)throw Error('Hay columnas de tarifas repetidas.');
 const out=[],identity=new Map();
 for(let i=head+1;i<rows.length;i++){
  const source=Object.fromEntries(columns.flatMap((f,j)=>f?[[f,rows[i][j]]]:[]));
  if(!Object.values(source).some(v=>String(v??'').trim()))continue;
  const name=String(source.concept??'').trim().replace(/\s+/g,' '),resourceKey=key(name);
  if(/^(?:total(?: general)?|subtotal|iva(?: \d+ ?%)?)$/.test(resourceKey)&&!String(source.unit??'').trim())continue;
  const raw={line:i+1,name,resource:null,term:null,error:null};
  try{
   if(String(source.company??'').trim()&&key(source.company)!==key(company.name))throw Error('Empresa distinta.');
   const formula=table.formulaRows?.[i];
   if(formula&&columns.some((f,j)=>f&&Object.hasOwn(formula,j)))throw Error('Sustituye las fórmulas por valores.');
   if(!name||name.length>120)throw Error('Indica el nombre del recurso.');
   const kind=String(source.kind??'').trim()?({maquina:'machine',equipo:'machine',servicio:'service',suministro:'supply',cuadrilla:'labor'}[key(source.kind)]):defaults.kind;
   const unit=canonicalUnit(String(source.unit??'').trim().replace(/^€\s*\/\s*/,'')),price=priceValue(source.price);
   if(!['machine','service','supply','labor'].includes(kind))throw Error('Indica el tipo de recurso.');
   if(!unit||unit==='contrato')throw Error('Indica una unidad válida.');
   if(!String(source.price??'').trim()||!Number.isFinite(price))throw Error('Indica un precio inequívoco.');
   const numericDate=Number.isInteger(source.date)&&source.date>=0&&source.date<100000&&typeof table.date1904==='boolean';
   const excelDate=numericDate?new Date(Date.UTC(table.date1904?1904:1899,table.date1904?0:11,table.date1904?1:30)+source.date*86400000).toISOString().slice(0,10):null;
   const date=dateValue(excelDate||(String(source.date??'').trim()?source.date:defaults.date));
   if(!date)throw Error('Indica la vigencia como AAAA-MM-DD o DD/MM/AAAA.');
   raw.resource={name,kind,unit};
   raw.term=validate({mode:'unit',unit,price,valid_from:date,reference:String(source.reference??'').trim(),note:String(source.note??'').trim()||'Tarifas de contrato importadas desde Excel'});
   const id=JSON.stringify([resourceKey,kind]);
   const previous=identity.get(id);
   if(previous){previous.error='Recurso repetido. Elige una fila por recurso en la hoja.';raw.error=previous.error;}
   else identity.set(id,raw);
  }catch(e){raw.error=e.message;}
  out.push(raw);
 }
 if(!out.length)throw Error('La hoja no tiene filas de tarifas.');
 return out;
}
async function inspectTariffWorkbook(file){
 if(!file?.name?.toLowerCase().endsWith('.xlsx'))throw Error('Selecciona un archivo Excel .xlsx.');
 return readers.readTables(file);
}
return {selectOne,inspect,batchPrices,inspectTariffWorkbook};
});
