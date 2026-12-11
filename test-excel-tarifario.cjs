const assert=require('node:assert/strict');
const {batchPrices}=require('./company-contract-import.js');
const {validate}=require('./company-contract-terms.js');
const company={id:'a',name:'Bombeos QA'},defaults={date:'2026-12-11',kind:'machine'};
const headers=['Empresa','Recurso','Unidad','Precio unitario','Vigente desde','Referencia'];
const rows=[headers,['Bombeos QA','Grúa','€/h','85,125','12/12/2026','C-1'],['','Plataforma','día',0,'',''],['Otro','Intruso','h',30],['','Total','','115,125'],['','Recurso con fórmula','h',45]];
const result=batchPrices({rows,formulaRows:[{},{},{},{},{},{3:{amount:45}}]},company,defaults,validate);
assert.deepEqual(result.map(x=>[x.name,x.term?.price,x.term?.valid_from,x.error]),[
 ['Grúa',85.125,'2026-12-12',null],['Plataforma',0,'2026-12-11',null],['Intruso',undefined,undefined,'Empresa distinta.'],
 ['Recurso con fórmula',undefined,undefined,'Sustituye las fórmulas por valores.']
]);
const duplicate=batchPrices({rows:[headers,['','Grúa','h',20],['','Grua','día',25]]},company,defaults,validate);
assert(duplicate.every(x=>x.error?.includes('repetido')));
assert.throws(()=>batchPrices({rows:[['Concepto','Unidad','Precio','Importe']]},company,defaults,validate),/repetidas/);
console.log('PASS Excel tariff preview: scoped company, multiple units, zero, validity, formula and duplicate detection, no writes.');
for(const [date1904,serial] of [[false,46367],[true,44905]]){
 const row=batchPrices({rows:[headers,['','Grúa','h',20,serial]],date1904},company,defaults,validate)[0];
 assert.equal(row.term?.valid_from,'2026-12-11');
}
