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
return {selectOne,inspect};
});
