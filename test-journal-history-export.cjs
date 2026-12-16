const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const script=path.join(__dirname,'journal-history-export.js'),exp=require(script);
const note='Inicio de comprobación.\n'+('Material en revisión, conexión y café. '.repeat(350))+'\nÚltima línea: grúa, señalización y 125 € (completo).';
const rows=[['Fecha','Empresa','Cantidad','Observaciones'],['12/12/2026','Grúas Alve & Levante',5.75,note],['13/12/2026','=1+1',0,'@sum(foo) <texto> _x0041_'],['14/12/2026','12',null,'+12\r\nóptimo']];
const payload=(format)=>({format,rows,title:'Historial de incidencias – revisión',filename:'Incidencias'});
function members(bytes){
 const b=Buffer.from(bytes),entries={};let p=0;
 while(b.readUInt32LE(p)===0x04034b50){
  assert.equal(b.readUInt16LE(p+8),0);
  const size=b.readUInt32LE(p+18),n=b.readUInt16LE(p+26),x=b.readUInt16LE(p+28);
  const name=b.toString('utf8',p+30,p+30+n);p+=30+n+x;
  entries[name]=b.toString('utf8',p,p+size);p+=size;
 }
 assert.equal(b.readUInt32LE(p),0x02014b50);assert.equal(b.readUInt32LE(b.length-22),0x06054b50);
 return entries;
}
const x=exp.build(payload('xlsx')),membersFound=members(x),sheet=membersFound['xl/worksheets/sheet1.xml'];
assert.equal(Object.keys(membersFound).length,5);
assert.match(sheet,/<c r="C2"><v>5\.75<\/v><\/c>/);
assert.match(sheet,/<c r="C3"><v>0<\/v><\/c>/);
assert.match(sheet,/<c r="C4"\/>/);
assert.match(sheet,/<c r="B4" t="inlineStr"><is><t xml:space="preserve">12<\/t>/);
assert.match(sheet,/<t xml:space="preserve">=1\+1<\/t>/);
assert.doesNotMatch(sheet,/<f[ >]/);
assert.match(sheet,/Grúas Alve &amp; Levante/);
assert.match(sheet,/@sum\(foo\) &lt;texto&gt; _x005F_x0041_/);
assert.match(sheet,/\+12&#13;\nóptimo/);
assert(sheet.includes(note));
const pdf=exp.build(payload('pdf')),pdfText=Buffer.from(pdf).toString('ascii');
assert(pdfText.startsWith('%PDF-1.4'));
assert(Number(pdfText.match(/\/Type \/Pages \/Count (\d+)/)[1])>1);
const offset=Number(pdfText.match(/startxref\n(\d+)/)[1]);assert.equal(pdfText.slice(offset,offset+4),'xref');
assert.throws(()=>exp.build({format:'csv',rows}),/Formato no disponible/);
assert.throws(()=>exp.build({format:'pdf',rows:[['A'],[Infinity]]}),/datos no válidos/);
assert.throws(()=>exp.build({format:'xlsx',rows:[['A'],[]]}),/datos no válidos/);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-journal-export-'));
try{
 const pdfPath=path.join(dir,'historial.pdf'),xlsPath=path.join(dir,'historial.xlsx');
 fs.writeFileSync(pdfPath,pdf);fs.writeFileSync(xlsPath,x);
 const p=spawnSync('pdftotext',['-layout',pdfPath,'-'],{encoding:'utf8'});
 if(p.error?.code!=='ENOENT'){
  assert.equal(p.status,0,p.stderr);assert.match(p.stdout,/Grúas Alve & Levante/);
  assert.match(p.stdout,/Última línea: grúa, señalización y 125 € \(completo\)\./);
 }
 const z=spawnSync('unzip',['-t',xlsPath],{encoding:'utf8'});
 if(z.error?.code!=='ENOENT')assert.equal(z.status,0,z.stdout+z.stderr);
}finally{fs.rmSync(dir,{recursive:true,force:true});}
(async()=>{
 const downloads=[],revocations=[];
 let lastBlob=null;
 const sandbox={
  TextEncoder,Blob,
  URL:{createObjectURL(blob){lastBlob=blob;return 'blob:local';},revokeObjectURL(href){revocations.push(href);}},
  setTimeout(fn){fn();},
  document:{body:{appendChild(node){assert.equal(node.hidden,true);}},createElement(tag){assert.equal(tag,'a');return {click(){downloads.push([this.href,this.download]);},remove(){}};}}
 };
 vm.runInNewContext(fs.readFileSync(script,'utf8'),sandbox);
 for(const format of ['pdf','xlsx']){
  const name=sandbox.TCJournalHistoryExport.download({...payload(format),filename:'partes/obra.pdf'});
  assert.equal(name,'partes-obra.'+format);
  assert.deepEqual(new Uint8Array(await lastBlob.arrayBuffer()),exp.build(payload(format)));
 }
 assert.deepEqual(downloads,[['blob:local','partes-obra.pdf'],['blob:local','partes-obra.xlsx']]);
 assert.equal(revocations.length,2);
 console.log('PASS exportación historial: PDF real paginado, XLSX numérico y literal, acentos, nota completa y descargas locales.');
})().catch(err=>{console.error(err);process.exitCode=1;});
