/* TU CONTROLAS economic file interpretation. No file is uploaded automatically. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCEconomicImport=api})(typeof window==='undefined'?this:window,function(){
'use strict';
const MAX_BYTES=8*1024*1024,MAX_ROWS=250;
const clean=s=>String(s??'').replace(/\u00a0/g,' ').trim();
function roundAmount(n){
 if(!Number.isFinite(n)||n<0||n>1e10)return null;
 const [digits,exponent='0']=String(n).split('e');
 return Math.round(Number(digits+'e'+(+exponent+2)))/100;
}
function number(value){
 if(typeof value==='number')return roundAmount(value);
 let s=clean(value).replace(/[\u202f\u2009]/g,' ');
 s=/^(?:EUR|€)/i.test(s)?s.replace(/^(?:EUR|€)\s*/i,''):s.replace(/\s*(?:EUR|€)$/i,'');
 if(/^\d+$/.test(s)||/^\d*[.,]\d{1,2}$/.test(s))s=s.replace(',','.');
 else if(/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(s))s=s.replace(/\./g,'').replace(',','.');
 else if(/^\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?$/.test(s))s=s.replace(/,/g,'');
 else if(/^\d{1,3}(?: \d{3})+(?:[.,]\d{1,2})?$/.test(s))s=s.replace(/ /g,'').replace(',','.');
 else return null;
 return roundAmount(Number(s));
}
const key=s=>clean(s).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('es-ES').replace(/[^a-z0-9]+/g,' ').trim();
// A prefix is not proof: «Suma de horas de grúa» can be a real task.
function summaryRow(label){
 const name=key(label);
 if(/^(total|total general|total presupuesto|total del presupuesto|subtotal|iva(?: [0-9]{1,2})?|base imponible|suma|suma total)$/.test(name))return 'summary';
 return /^(total|subtotal|iva|base imponible|suma)( |$)/.test(name)?'review':null;
}
function csvDelimiter(text){
 const delimiters=[';',',','\t'],records=[];
 const cap=Math.min(text.length,16000);
 let counts=[0,0,0],quoted=false,content=false;
 for(let i=0;i<cap&&records.length<32;i++){
  const ch=text[i];
  if(ch==='"'){content=true;if(quoted&&text[i+1]==='"')i++;else quoted=!quoted;continue}
  if(quoted)continue;
  const col=delimiters.indexOf(ch);
  if(col!==-1){counts[col]++;content=true;continue}
  if(ch==='\r'||ch==='\n'){
   if(ch==='\r'&&text[i+1]==='\n')i++;
   if(content)records.push(counts);
   counts=[0,0,0];content=false;
  }else if(!/\s/.test(ch))content=true;
 }
 if(cap===text.length&&content&&!quoted&&records.length<32)records.push(counts);
 const best=delimiters.map((v,col)=>{
  const groups=new Map();
  records.forEach((cols,i)=>{
   const count=cols[col];if(!count)return;
   if(!groups.has(count))groups.set(count,{rows:0,first:i});
   groups.get(count).rows++;
  });
  const consistent=[...groups.values()].sort((a,b)=>b.rows-a.rows||a.first-b.first)[0]||{rows:0,first:Infinity};
  return {v,rows:consistent.rows,first:consistent.first,noise:records.filter(cols=>cols[col]>0).length-consistent.rows};
 }).sort((a,b)=>b.rows-a.rows||a.first-b.first||a.noise-b.noise);
 return best[0].v;
}
function csvRows(text){
 text=text.replace(/^\uFEFF/,'');const delimiter=csvDelimiter(text);
 const rows=[];let row=[],current='',quote=false;
 for(let i=0;i<text.length;i++){const ch=text[i];if(ch==='"'){if(quote&&text[i+1]==='"'){current+='"';i++}else quote=!quote;}else if(ch===delimiter&&!quote){row.push(current);current=''}else if((ch==='\n'||ch==='\r')&&!quote){if(ch==='\r'&&text[i+1]==='\n')i++;row.push(current);if(row.some(x=>clean(x)))rows.push(row);row=[];current='';if(rows.length>MAX_ROWS+25)break}else current+=ch}
 row.push(current);if(row.some(x=>clean(x)))rows.push(row);return rows;
}
// Financial imports must never reinterpret bad quotes or return a partial file.
// The company importer keeps its existing reader and compatibility behavior.
function costCsvRows(text){
 text=text.replace(/^\uFEFF/,'');const delimiter=csvDelimiter(text),rows=[];
 const max=MAX_ROWS+25,tooMany=()=>Error('El archivo supera '+max+' filas con datos. Divídelo antes de importar.');
 const invalid=()=>Error('El CSV tiene comillas mal cerradas o fuera de sitio. Corrige el archivo y vuelve a importarlo.');
 let row=[],value='',quoted=false,closed=false;
 const pushValue=()=>{row.push(value);value='';closed=false};
 const pushRow=()=>{pushValue();if(row.some(x=>clean(x))){if(rows.length===max)throw tooMany();rows.push(row)}row=[]};
 for(let i=0;i<text.length;i++){
  const ch=text[i];
  if(quoted){
   if(ch==='"'&&text[i+1]==='"'){value+='"';i++}
   else if(ch==='"'){quoted=false;closed=true}
   else value+=ch;
  }else if(ch===delimiter)pushValue();
  else if(ch==='\r'||ch==='\n'){pushRow();if(ch==='\r'&&text[i+1]==='\n')i++}
  else if(closed){if(ch!==' '&&ch!=='\t')throw invalid()}
  else if(ch==='"'){if(value.trim())throw invalid();value='';quoted=true}
  else value+=ch;
 }
 if(quoted)throw invalid();
 pushRow();
 return rows;
}
async function zipEntries(buffer){
 const view=new DataView(buffer),bytes=new Uint8Array(buffer),decode=new TextDecoder();
 let end=-1;for(let n=bytes.length-22;n>=Math.max(0,bytes.length-65557);n--)if(view.getUint32(n,true)===0x06054b50){end=n;break}
 if(end<0)throw Error('No es un archivo XLSX válido.');
 const count=view.getUint16(end+10,true),offset=view.getUint32(end+16,true);if(count>300||offset>=bytes.length)throw Error('Planilla demasiado grande o no compatible.');
 let pos=offset,totalText=0;const entries=new Map();
 for(let i=0;i<count;i++){
  if(view.getUint32(pos,true)!==0x02014b50)throw Error('Estructura XLSX no válida.');
  const method=view.getUint16(pos+10,true),compressed=view.getUint32(pos+20,true),plain=view.getUint32(pos+24,true),nLen=view.getUint16(pos+28,true),eLen=view.getUint16(pos+30,true),cLen=view.getUint16(pos+32,true),at=view.getUint32(pos+42,true);
  const name=decode.decode(bytes.slice(pos+46,pos+46+nLen));pos+=46+nLen+eLen+cLen;
  if(!/^xl\/(sharedStrings\.xml|workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/sheet\d+\.xml)$/.test(name))continue;
  if(plain>5e6||compressed>MAX_BYTES||at+30>bytes.length)throw Error('Hoja demasiado grande.');
  const dataAt=at+30+view.getUint16(at+26,true)+view.getUint16(at+28,true),part=bytes.slice(dataAt,dataAt+compressed);
  if(part.length!==compressed)throw Error('Archivo XLSX incompleto.');
  let raw;
  if(method===0)raw=part;
  else if(method===8){if(typeof DecompressionStream==='undefined')throw Error('Este navegador no permite leer XLSX. Guarda como CSV.');const stream=new Blob([part]).stream().pipeThrough(new DecompressionStream('deflate-raw'));const reader=stream.getReader(),chunks=[];let total=0;try{for(;;){const {value,done}=await reader.read();if(done)break;total+=value.length;if(total>5e6)throw Error('Hoja XLSX demasiado grande.');chunks.push(value)}raw=new Uint8Array(total);let start=0;for(const chunk of chunks){raw.set(chunk,start);start+=chunk.length}}finally{await reader.cancel();reader.releaseLock()}}
  else throw Error('Compresión XLSX no admitida.');
  if(raw.length>5e6)throw Error('Hoja XLSX demasiado grande.');
  totalText+=raw.length;if(totalText>16e6)throw Error('El libro contiene demasiados datos.');
  entries.set(name,decode.decode(raw));
 }
 return entries;
}
const parseSheetXML=(source,DOM)=>{
 const xml=new DOM().parseFromString(source,'application/xml');
 if(xml.getElementsByTagName('parsererror').length)throw Error('XML de planilla no válido.');
 return xml;
};
function workbookSheets(entries,DOM){
 const workbook=entries.get('xl/workbook.xml'),rels=entries.get('xl/_rels/workbook.xml.rels');
 if(workbook&&rels){
  const paths=new Map(Array.from(parseSheetXML(rels,DOM).getElementsByTagName('Relationship'),node=>{
   const target=node.getAttribute('Target')||'';
   return [node.getAttribute('Id'),target.startsWith('/')?target.slice(1):'xl/'+target];
  }));
  const declared=Array.from(parseSheetXML(workbook,DOM).getElementsByTagName('sheet'),node=>({
   id:paths.get(node.getAttribute('r:id')),label:node.getAttribute('name'),state:node.getAttribute('state')
  }));
  const visible=declared.filter(sheet=>(sheet.state==null||sheet.state==='visible')&&/^xl\/worksheets\/sheet\d+\.xml$/.test(sheet.id||'')&&entries.has(sheet.id));
  // Do not fall back to archive order when the workbook declares hidden calculation sheets.
  if(!visible.length)throw Error('No se encontraron hojas visibles para importar.');
  return visible.map(({id,label})=>({id,label}));
 }
 return [...entries.keys()].filter(k=>/^xl\/worksheets\/sheet\d+\.xml$/.test(k))
  .sort((a,b)=>a.localeCompare(b,undefined,{numeric:true})).map((id,i)=>({id,label:'Hoja '+(i+1)}));
}
async function xlsxRows(buffer,DOM){
 const entries=await zipEntries(buffer);
 const sheet=workbookSheets(entries,DOM)[0]?.id;
 return rowsFromSheet(entries,sheet,DOM,{typedNumbers:true,complete:true});
}
function rowsFromSheet(entries,sheet,DOM,{skipFormulas=false,typedNumbers=false,complete=false,formulaRows=null}={}){
 if(!sheet||!entries.has(sheet))throw Error('No se encontraron celdas en la planilla.');
 const parse=source=>parseSheetXML(source,DOM);
 const shared=entries.has('xl/sharedStrings.xml')?[...parse(entries.get('xl/sharedStrings.xml')).getElementsByTagName('si')].map(x=>[...x.getElementsByTagName('t')].map(t=>t.textContent).join('')):[];
 const xml=parse(entries.get(sheet)),out=[];
 for(const row of xml.getElementsByTagName('row')){
  const values=[],formulas={};for(const c of row.getElementsByTagName('c')){
   const formula=(skipFormulas||formulaRows)&&c.getElementsByTagName('f').length>0;
   if(skipFormulas&&formula)continue;
   const address=c.getAttribute('r')||'',letters=address.match(/^[A-Z]+/)?.[0]||'A';let col=0;for(const ch of letters)col=col*26+ch.charCodeAt(0)-64;col--;
   const kind=c.getAttribute('t'),v=c.getElementsByTagName('v')[0]?.textContent??'',inline=c.getElementsByTagName('is')[0];
   if(complete&&col>=70){
    if(formula||clean(v)||clean(inline?.textContent))throw Error('Esta hoja contiene datos después de la columna 70. Reduce sus columnas antes de importar.');
    continue;
   }
   if(col>70)continue;
   const numeric=typedNumbers&&(!kind||kind==='n')&&/^[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?$/.test(v)&&Number.isFinite(Number(v));
   if(formula&&formulaRows){
    const amount=numeric?roundAmount(Number(v)):null;
    formulas[col]={address,amount};
    values[col]=amount??'';
    continue;
   }
   values[col]=numeric?Number(v):kind==='s'?shared[Number(v)]??'':kind==='inlineStr'?inline?.textContent??'':v;
  }
  if(values.some(x=>clean(x))||Object.keys(formulas).length){
   out.push(Array.from({length:Math.min(values.length,70)},(_,i)=>values[i]??''));
   formulaRows?.push(formulas);
  }
  if(out.length>MAX_ROWS+25){
   if(complete)throw Error('Esta hoja supera '+(MAX_ROWS+25)+' filas con datos. Divídela antes de importar.');
   break;
  }
 }
 return out;
}
function detect(rows,kind='budget',names=[]){
 const list=[],warnings=[],normalized=new Map(names.map(a=>[key(a.name),a.id]));
 let header=-1,labelCol=0,amountCol=-1,actualKind=kind,invalidAmounts=0;
 for(let i=0;i<Math.min(rows.length,12);i++){
  const cells=rows[i].map(key),description=cells.findIndex(v=>/(partida|descripcion|concepto|actividad|trabajo|capitulo|denominacion)/.test(v));
  const amount=cells.findLastIndex(v=>/(coste real|importe|total|presupuesto|coste previsto|cantidad monetaria|base imponible)/.test(v));
  if(description>=0&&amount>=0&&description!==amount){header=i;labelCol=description;amountCol=amount;if(/coste real|coste ejecutado/.test(cells[amount]))actualKind='actual';break}
 }
 const start=header>=0?header+1:0;
 if(rows.length-start>MAX_ROWS)throw Error('Divide la tabla para importar como máximo '+MAX_ROWS+' filas después del encabezado.');
 for(let i=start;i<rows.length;i++){
  const row=rows[i],description=clean(row[labelCol]||row[0]);if(!description||/^(total|subtotal|iva|base imponible|suma)(\s|$)/i.test(key(description)))continue;
  let amount=amountCol>=0?number(row[amountCol]):null;
  if(amountCol>=0&&amount===null&&clean(row[amountCol]))invalidAmounts++;
  if(amountCol<0&&amount===null&&row.length>1){for(let j=row.length-1;j>0;j--){amount=number(row[j]);if(amount!==null)break}}
  if(amount===null&&row.length===1){
   const match=description.match(/^(.*?)\s+([0-9][0-9\s.,]*[,.][0-9]{2})\s*(?:EUR|€)?$/i);
   if(match){amount=number(match[2]);if(amount!==null)row[0]=match[1]}
  }
  const concept=clean(row[labelCol]||row[0]);if(amount===null||!concept)continue;
  list.push({line:i+1,description:concept.slice(0,160),amount,kind:actualKind,activity_id:normalized.get(key(concept))||null});
 }
 if(invalidAmounts)warnings.push((invalidAmounts===1?'Hay una fila':'Hay '+invalidAmounts+' filas')+' con importes no interpretables. Revisa la columna de importes.');
 if(header<0)warnings.push('No se detectaron columnas de concepto e importe. Verifica cada fila.');
 if(!list.length)warnings.push('No se detectaron partidas e importes interpretables; revisa el formato.');
 if(list.some(x=>!x.activity_id))warnings.push('Hay partidas sin actividad asignada: debes vincularlas manualmente antes de guardar.');
 warnings.push('Comprueba moneda, IVA, descuentos, subtotales y duplicados. No se aceptan importes automáticamente.');
 return {entries:list,warnings,header:header>=0?rows[header]:null};
}
// Preserve empty cells by using the PDF's visible heading positions, not the
// ordinal position of each extracted token. Reject uncertain layouts.
function pdfColumnTable(pages,columns={}){
 const invalid=()=>Error('No se pudieron distinguir con seguridad las columnas del PDF. Usa Excel o CSV, o introduce los importes en la planilla.');
 const cells=items=>{
  const out=[];
  for(const item of items.filter(x=>clean(x.str)).sort((a,b)=>a.x-b.x)){
   const end=item.x+item.width,last=out.at(-1);
   if(last&&item.x-last.end<=14){last.str+=' '+item.str.trim();last.end=Math.max(last.end,end)}
   else out.push({x:item.x,end,str:item.str.trim()});
  }
  return out;
 };
 const nameColumn=c=>columns.name?columns.name(c.str):/^(partida|descripcion|actividad|concepto)( |$)/.test(key(c.str));
 const costColumn=c=>columns.amount?columns.amount(c.str):/^(oferta|contractual|plan inicial|planificacion inicial|coste planificado|planificado|plan actualizado|actualizado|prevision|previsto actualizado)( |$)/.test(key(c.str));
 let headings=null,labels=[],nameIndex=-1;
 const records=[];
 const place=(cell,edges)=>{
  const center=(cell.x+cell.end)/2,slot=edges.filter(edge=>center>=edge).length;
  return cell.x<(edges[slot-1]??-Infinity)-3||cell.end>(edges[slot]??Infinity)+3?-1:slot;
 };
 const assign=(row,edges)=>{
  const values=Array(headings.length).fill(''),slots=Array(headings.length).fill(null);
  for(const cell of row){
   const slot=place(cell,edges);
   if(slot<0||slots[slot])return null;
   values[slot]=cell.str;slots[slot]=cell;
  }
  return !values[nameIndex]||number(values[nameIndex])!==null?null:{values,slots};
 };
 for(const rawPage of pages){
  const page=rawPage.map(cells).filter(row=>row.length);
  const headerIndex=page.findIndex(row=>row.length>=2&&row.some(nameColumn)&&row.some(costColumn));
  if(headerIndex<0){
   if(headings&&page.length)throw invalid();
   continue; // Cover pages before the first cost table.
  }
  const header=page[headerIndex],keys=header.map(c=>key(c.str));
  if(headings&&keys.join('|')!==headings.join('|'))throw invalid();
  if(!headings){headings=keys;labels=header.map(c=>c.str);nameIndex=header.findIndex(nameColumn);}
  const centered=header.slice(1).map((cell,i)=>(header[i].x+header[i].end+cell.x+cell.end)/4);
  const leftAligned=header.slice(1).map(cell=>cell.x-3);
  for(const row of page.slice(headerIndex+1)){
   if(summaryRow(row[0].str)==='summary')continue;
   if(row.length===1){
    if(/^(pagina|page) [0-9]+( (de|of) [0-9]+)?$/.test(key(row[0].str)))continue;
    if(number(row[0].str)!==null||/\d+[,.]\d{1,2}(?:\s*(?:€|EUR))?\s*$/i.test(row[0].str))throw invalid();
    continue;
   }
   records.push({header,centered,center:assign(row,centered),left:assign(row,leftAligned)});
   if(records.length>MAX_ROWS+25)throw Error('El PDF contiene más de '+(MAX_ROWS+25)+' filas. Divídelo antes de importar.');
  }
 }
 if(!headings||!records.length)throw invalid();
 if(records.every(r=>r.center)&&records.every(r=>!r.left||r.left.values.every((value,i)=>value===r.center.values[i])))return [labels,...records.map(r=>r.center.values)];
 if(records.some(r=>!r.left))throw invalid();
 // Some tables left-align the heading but right-align the amounts. Moving a
 // value is safe only with repeated alignment evidence (not a single token in
 // the gap). At least one number in that column must cross the centered edge.
 const alignments=headings.map((_,slot)=>records.flatMap(r=>{
  const c=r.left.slots[slot];
  if(!c||!costColumn(r.header[slot])||number(c.str)===null)return [];
  const crosses=r.centered.some(x=>c.x<x-3&&c.end>x+3);
  return [{c,right:c.end-r.header[slot].x,crosses}];
 }));
 for(const r of records){
  for(const [slot,cell] of r.left.slots.entries()){
   if(!cell||place(cell,r.centered)===slot)continue;
   const right=cell.end-r.header[slot].x;
   const matches=alignments[slot].filter(anchor=>Math.abs(anchor.right-right)<=2.5);
   if(number(cell.str)===null||matches.length<2||!matches.some(anchor=>anchor.crosses))throw invalid();
  }
 }
 return [labels,...records.map(r=>r.left.values)];
}
async function readPdfPages(file,consent){
 if(!file||file.size>MAX_BYTES||!file.name.toLowerCase().endsWith('.pdf'))throw Error('Selecciona un PDF de hasta 8 MB.');
 if(!consent)throw Error('Autoriza la carga de PDF.js para procesar el archivo en este navegador.');
 const url='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs';
 const module=await import(url);
 module.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs';
 const document=await module.getDocument({data:new Uint8Array(await file.arrayBuffer()),isEvalSupported:false}).promise;
 const pages=[];
 try{
  if(document.numPages>30)throw Error('PDF demasiado extenso (máximo 30 páginas).');
  for(let pageIndex=1;pageIndex<=document.numPages;pageIndex++){
   const page=await document.getPage(pageIndex),content=await page.getTextContent(),grouped=new Map();
   for(const item of content.items){if(!item.str||!item.transform)continue;const y=Math.round(item.transform[5]/4)*4;const arr=grouped.get(y)||[];arr.push({x:item.transform[4],width:item.width||0,str:item.str});grouped.set(y,arr)}
   pages.push([...grouped.entries()].sort((a,b)=>b[0]-a[0]).map(([,items])=>items));
  }
  return pages;
 }finally{await document.destroy();}
}
async function pdfRows(file,columns=false){
 const pages=await readPdfPages(file,true);
 return columns?pdfColumnTable(pages):pages.flatMap(page=>page.map(items=>[items.sort((a,b)=>a.x-b.x).map(i=>i.str).join(' ')]));
}
async function read(file,kind='budget',names=[],consent=false){
 if(!file||file.size>MAX_BYTES)throw Error('Archivo no válido o mayor de 8 MB.');
 const name=file.name.toLowerCase();let rows;
 if(name.endsWith('.csv')||name.endsWith('.tsv')||name.endsWith('.txt'))rows=costCsvRows(await file.text());
 else if(name.endsWith('.xlsx'))rows=await xlsxRows(await file.arrayBuffer(),DOMParser);
 else if(name.endsWith('.pdf')){if(!consent)throw Error('Para interpretar PDF debes autorizar la carga de PDF.js desde cdnjs. El archivo se procesa en el navegador, no se almacena.');rows=await pdfRows(file);}
 else throw Error('Formatos admitidos: PDF con texto, CSV y XLSX. Guarda XLS como XLSX o CSV.');
 const out=detect(rows,kind,names);
 if(name.endsWith('.pdf'))out.warnings.push('PDF con texto: la extracción puede alterar columnas. PDF escaneados no cuentan con OCR.');
 return {...out,filename:file.name};
}
async function readTables(file,consent=false){
 if(!file||file.size>MAX_BYTES)throw Error('Archivo no válido o mayor de 8 MB.');
 const filename=file.name.toLowerCase();
 if(/\.(csv|tsv|txt)$/.test(filename))return [{label:file.name,rows:costCsvRows(await file.text())}];
 if(filename.endsWith('.xlsx')){
  const entries=await zipEntries(await file.arrayBuffer());
  const workbook=entries.get('xl/workbook.xml');
  const flag=workbook?parseSheetXML(workbook,DOMParser).getElementsByTagName('workbookPr')[0]?.getAttribute('date1904'):null;
  const date1904=flag==='1'||flag==='true';
  return workbookSheets(entries,DOMParser).map(sheet=>{
   try{
    // Preview only the numeric result stored by Excel. Never run formulas or follow links.
    const formulaRows=[];
    const rows=rowsFromSheet(entries,sheet.id,DOMParser,{typedNumbers:true,complete:true,formulaRows});
    return {label:sheet.label,rows,formulaRows,date1904};
   }
   catch(error){return {label:sheet.label,rows:[],error:error.message};}
  });
 }
 if(filename.endsWith('.pdf')){
  if(!consent)throw Error('Autoriza la carga de PDF.js para procesar el archivo en este navegador.');
  return [{label:file.name,rows:await pdfRows(file,true)}];
 }
 throw Error('Formatos admitidos: XLSX, CSV y PDF con texto.');
}
return {number,key,summaryRow,csvRows,detect,zipEntries,xlsxRows,workbookSheets,rowsFromSheet,pdfColumnTable,readPdfPages,read,readTables};
});
