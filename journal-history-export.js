(function(root,factory){
 const api=factory();
 if(typeof module==='object'&&module.exports)module.exports=api;
 else root.TCJournalHistoryExport=api;
})(typeof globalThis==='undefined'?this:globalThis,function(){
 'use strict';
 const encoder=new TextEncoder();
 const mime={pdf:'application/pdf',xlsx:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'};
 const xmlHead='<?xml version="1.0" encoding="UTF-8" standalone="yes"?>';
 function xml(value){
  return String(value).replace(/_x[0-9a-f]{4}_/gi,c=>'_x005F_'+c.slice(1)).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFFE\uFFFF]/g,'\uFFFD').replace(/[<>&"'\r]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&apos;','\r':'&#13;'})[c]);
 }
 function col(index){
  let s='';for(let i=index+1;i>0;i=Math.floor((i-1)/26))s=String.fromCharCode(65+(i-1)%26)+s;return s;
 }
 function rowsValid(rows){
  if(!Array.isArray(rows)||!rows.length||!Array.isArray(rows[0])||!rows[0].length||rows[0].length>16384||rows.length>1048576)throw Error('El historial no tiene un formato exportable.');
  if(rows.some(row=>!Array.isArray(row)||row.length!==rows[0].length||row.some(v=>v!==null&&typeof v!=='string'&&!Number.isFinite(v))))throw Error('El historial contiene datos no válidos.');
 }
 const crcTable=Uint32Array.from({length:256},(_,n)=>{for(let i=0;i<8;i++)n=n&1?0xedb88320^(n>>>1):n>>>1;return n>>>0;});
 const crc32=bytes=>{let c=0xffffffff;for(const b of bytes)c=crcTable[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;};
 function concat(parts){
  const total=parts.reduce((sum,p)=>sum+p.length,0);
  const bytes=new Uint8Array(total);let offset=0;
  for(const p of parts){bytes.set(p,offset);offset+=p.length;}return bytes;
 }
 function zip(files){
  const locals=[],central=[];let offset=0,directorySize=0;
  for(const [path,value] of Object.entries(files)){
   const name=encoder.encode(path),data=encoder.encode(value),crc=crc32(data);
   const header=new Uint8Array(30),h=new DataView(header.buffer);
   h.setUint32(0,0x04034b50,true);h.setUint16(4,20,true);h.setUint16(12,33,true);
   h.setUint32(14,crc,true);h.setUint32(18,data.length,true);h.setUint32(22,data.length,true);h.setUint16(26,name.length,true);
   const c=new Uint8Array(46),d=new DataView(c.buffer);
   d.setUint32(0,0x02014b50,true);d.setUint16(4,20,true);d.setUint16(6,20,true);d.setUint16(14,33,true);
   d.setUint32(16,crc,true);d.setUint32(20,data.length,true);d.setUint32(24,data.length,true);d.setUint16(28,name.length,true);d.setUint32(42,offset,true);
   locals.push(header,name,data);central.push(c,name);offset+=header.length+name.length+data.length;directorySize+=c.length+name.length;
  }
  const end=new Uint8Array(22),d=new DataView(end.buffer);
  d.setUint32(0,0x06054b50,true);d.setUint16(8,Object.keys(files).length,true);d.setUint16(10,Object.keys(files).length,true);d.setUint32(12,directorySize,true);d.setUint32(16,offset,true);
  return concat([...locals,...central,end]);
 }
 const worksheetNS='http://schemas.openxmlformats.org/spreadsheetml/2006/main';
 const relNS='http://schemas.openxmlformats.org/package/2006/relationships';
 const officeNS='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
 function xlsx(rows){
  const data=rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map((v,j)=>{
   const ref=col(j)+(i+1);
   if(v===null)return '<c r="'+ref+'"/>';
   if(typeof v==='number')return '<c r="'+ref+'"><v>'+String(v)+'</v></c>';
   // Inline strings cannot execute as formulas, regardless of what the text starts with.
   return '<c r="'+ref+'" t="inlineStr"><is><t xml:space="preserve">'+xml(v)+'</t></is></c>';
  }).join('')+'</row>').join('');
  return zip({
   '[Content_Types].xml':xmlHead+'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
   '_rels/.rels':xmlHead+'<Relationships xmlns="'+relNS+'"><Relationship Id="rId1" Type="'+officeNS+'/officeDocument" Target="xl/workbook.xml"/></Relationships>',
   'xl/workbook.xml':xmlHead+'<workbook xmlns="'+worksheetNS+'" xmlns:r="'+officeNS+'"><sheets><sheet name="Historial" sheetId="1" r:id="rId1"/></sheets></workbook>',
   'xl/_rels/workbook.xml.rels':xmlHead+'<Relationships xmlns="'+relNS+'"><Relationship Id="rId1" Type="'+officeNS+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
   'xl/worksheets/sheet1.xml':xmlHead+'<worksheet xmlns="'+worksheetNS+'"><sheetData>'+data+'</sheetData></worksheet>'
  });
 }
 // PDF Standard 14 Courier with WinAnsi supports Spanish accents and common punctuation.
 const cp1252=new Map(Array.from('€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ').map((c,i)=>[c,[128,130,131,132,133,134,135,136,137,138,139,140,142,145,146,147,148,149,150,151,152,153,154,155,156,158,159][i]]));
 function literal(s){
  const bytes=[];
  for(const c of String(s).normalize('NFC')){
   const n=c.codePointAt(0),b=(n>=32&&n<=126||n>=160&&n<=255)?n:(cp1252.get(c)||63);
   bytes.push(b<127&&b!==40&&b!==41&&b!==92?String.fromCharCode(b):'\\'+b.toString(8).padStart(3,'0'));
  }
  return '('+bytes.join('')+')';
 }
 function wrap(value,limit){
  const lines=[];
  for(const line of String(value??'').replace(/\r\n?/g,'\n').replace(/\t/g,'    ').split('\n')){
   let run=Array.from(line);
   while(run.length>limit){
    let end=run.slice(0,limit+1).lastIndexOf(' ');
    if(end<Math.floor(limit/2))end=limit;
    lines.push(run.slice(0,end).join(''));
    run=run.slice(end+(run[end]===' '?1:0));
   }
   lines.push(run.join(''));
  }
  return lines;
 }
 function pdf(title,rows){
  const width=595,height=842,left=39,right=556,step=14;
  const sheets=[];let elements,y;
  function text(value,size=10,bold=false,x=left){
   elements.push('BT /'+(bold?'FB':'FR')+' '+size+' Tf 1 0 0 1 '+x+' '+y+' Tm '+literal(value)+' Tj ET\n');
  }
  function page(){
   elements=[];sheets.push(elements);y=801;
   for(const line of wrap(title,49).slice(0,3)){text(line,17,true);y-=21;}
   y-=9;
  }
  function nextLine(line,bold=false,x=left){
   if(y<55)page();
   text(line,10,bold,x);y-=step;
  }
  page();
  if(rows.length===1)nextLine('No hay registros.');
  rows.slice(1).forEach((row,i)=>{
   if(y<110)page();
   nextLine('Registro '+(i+1),true);
   row.forEach((v,j)=>{
    if(v===null||v==='')return;
    if(y<83)page();
    for(const label of wrap(rows[0][j],85))nextLine(label,true);
    for(const line of wrap(v,84))nextLine(line,false,left+7);
    y-=3;
   });
   if(y>70){y-=3;elements.push('0.78 G '+left+' '+y+' m '+right+' '+y+' l S 0 G\n');y-=15;}
  });
  const doc=[];
  const ids=sheets.map((_,i)=>5+2*i);
  doc[1]='<< /Type /Catalog /Pages 2 0 R >>';
  doc[2]='<< /Type /Pages /Count '+ids.length+' /Kids ['+ids.map(i=>i+' 0 R').join(' ')+'] >>';
  doc[3]='<< /Type /Font /Subtype /Type1 /BaseFont /Courier /Encoding /WinAnsiEncoding >>';
  doc[4]='<< /Type /Font /Subtype /Type1 /BaseFont /Courier-Bold /Encoding /WinAnsiEncoding >>';
  sheets.forEach((els,i)=>{
   const p=ids[i],stream=els.join('')+'BT /FR 9 Tf 1 0 0 1 490 32 Tm '+literal((i+1)+' / '+sheets.length)+' Tj ET\n';
   doc[p]='<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' '+height+'] /Resources << /Font << /FR 3 0 R /FB 4 0 R >> >> /Contents '+(p+1)+' 0 R >>';
   doc[p+1]='<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream';
  });
  let main='%PDF-1.4\n';const offsets=[];
  for(let i=1;i<doc.length;i++){offsets.push(main.length);main+=i+' 0 obj\n'+doc[i]+'\nendobj\n';}
  const xref=main.length;
  main+='xref\n0 '+doc.length+'\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+doc.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';
  return encoder.encode(main);
 }
 function build({format,title='Historial',rows}){
  if(format!=='pdf'&&format!=='xlsx')throw Error('Formato no disponible.');
  rowsValid(rows);
  return format==='pdf'?pdf(title,rows):xlsx(rows);
 }
 function download({format,title,filename='historial',rows}){
  const bytes=build({format,title,rows});
  const base=String(filename).replace(/[\\/:*?"<>|\x00-\x1f]/g,'-').replace(/\.(?:pdf|xlsx)$/i,'').trim()||'historial';
  const file=base+'.'+format,blob=new Blob([bytes],{type:mime[format]});
  const href=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=href;link.download=file;link.hidden=true;
  document.body.appendChild(link);
  try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(href),30000);}
  return file;
 }
 return {download,build};
});
