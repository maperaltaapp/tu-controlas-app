const assert=require('node:assert/strict');
const {fields,mapping,preview}=require('./company-import.js');
const {csvRows}=require('./economic-import.js');
const [header,...data]=csvRows('Razón social;Actividad;Teléfono;Correo\nÁridos;Obra;00125;qa@example.test\nAridos;Grúa;+34 000 123;\nMetal;Vigas;0041;mal\nActivo;Excavación;0030;');
assert.deepEqual(Object.keys(fields),['name','trade','phone','email']);
const columns=mapping(header);
assert.deepEqual(columns,{name:0,trade:1,phone:2,email:3});
const result=preview(data,columns,[{name:'Áctivo',archived_at:'2026-02-01'}]);
assert.deepEqual(result.map(row=>row.status),['ready','duplicate','invalid','duplicate']);
assert.equal(result[0].data.phone,'00125');
assert.equal(result[1].data.phone,'+34 000 123');
const existing={id:'a',updated_at:'2026-11-01T10:00:00Z',name:'Áridos',phone:'000',email:'anterior@example.test',trade:'Obra'};
const [matching,repeated]=preview(data,columns,[existing]);
assert.equal(matching.status,'match');
assert.deepEqual(matching.patch,{id:'a',expected_updated_at:existing.updated_at,name:'Áridos',phone:'00125',email:'qa@example.test'});
assert.equal(repeated.status,'duplicate');
assert.equal(preview(data,columns,[existing,{...existing,id:'b'}])[0].status,'duplicate');
console.log('PASS company import: header mapping, leading zeros, duplicate detection and invalid email.');

{
 const {pdfCompanyRows,preview,mapping}=require('./company-import.js');
 const a=require('node:assert/strict');
 const line=(...cells)=>cells.map(([x,str,width=str.length*5])=>({x,str,width}));
 const header=line([35,'Empresa'],[220,'Teléfono'],[350,'Correo']);
 const alfa=line([35,'Obra Ficticia SL'],[220,'001234567'],[350,'obra@example.test']);
 const beta=line([35,'Empresa Beta'],[350,'beta@example.test']);
 const rows=pdfCompanyRows([[header,alfa],[header,beta]]);
 a.deepEqual(rows,[['Empresa','Teléfono','Correo'],['Obra Ficticia SL','001234567','obra@example.test'],['Empresa Beta',null,'beta@example.test']]);
 a.equal(preview(rows.slice(1),mapping(rows[0]),[])[0].data.phone,'001234567');
 for(const pages of [[[]],[[alfa]],[[header,alfa],[]],[[header,alfa,line([35,'Total'],[220,'12345'])]],
 [[header,line([35,'Mezcla',380],[220,'001234567'])]],[[header,line([35,'Fila sin contactos'])]],
 [[line([35,'Empresa'],[220,'Importe']),alfa]],[[header,alfa,line([220,'001234567'])]],
 [[header,alfa,line([35,'Contoso'],[220,'1234AABC'])]],[[header,alfa,line([35,'Contoso'],[350,'No es correo'])]]]){
   a.throws(()=>pdfCompanyRows(pages),/tabla de empresas/,JSON.stringify(pages));
 }
 console.log('PASS company PDF: explicit columns, repeated page header, leading zeros and ambiguous or scanned PDFs rejected.');
}
