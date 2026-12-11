const assert=require('node:assert/strict');
const {pdfTariffTable,batchPrices}=require('./company-contract-import.js');
const {validate}=require('./company-contract-terms.js');
const row=(...fields)=>fields.map(([x,str])=>({x,str,width:str.length*4}));
const company={name:'Grúas QA',id:'example'},defaults={date:'2026-12-11',kind:'machine'};
const prices=(pages,settings=defaults)=>batchPrices(pdfTariffTable(pages,'Grúas QA.pdf'),company,settings,validate);
const table=[
 row([40,'Alquiler de maquinaria']),
 row([40,'Descripción'],[265,'Unidad'],[330,'Precio unitario (€)'],[470,'Importe total']),
 row([40,'Grúa móvil 60 t'],[265,'hora'],[357,'125,50 €'],[485,'1.255,00 €']),
 row([40,'Subtotal'],[476,'1.255,00 €']),
 row([40,'Plataforma telescópica'],[265,'día'],[356,'240,00'],[485,'720,00 €']),
 row([40,'Equipo sin precio'],[265,'día'],[480,'200,00']),
 row([357,'90,00 €']),
 row([40,'Total general'],[478,'3.000,00 €'])
];
const actual=prices([table,[row([40,'Descripción'],[330,'Tarifa €/día']),row([40,'Grúa 120 t'],[345,'1.250,00'])]]);
assert.deepEqual(actual.filter(x=>!x.error).map(x=>[x.name,x.term.unit,x.term.price]),[
 ['Grúa móvil 60 t','h',125.5],['Plataforma telescópica','día',240],['Grúa 120 t','día',1250]
]);
assert.equal(actual.filter(x=>x.error).length,1);
assert.match(actual[0].term.note,/PDF/);
assert.match(actual[0].line,/Pág\. 1/);
const missing=[[row([40,'Equipo'],[330,'Precio']),row([40,'Grua compacta'],[350,'0,00'])]];
assert.match(prices(missing)[0].error,/unidad/);
assert.equal(prices(missing,{...defaults,unit:'h'})[0].term.price,0);
const multi=[[row([40,'Descripción'],[330,'Tarifa €/h'],[455,'Tarifa €/día']),row([40,'Grua mixta'],[350,'125,00'],[476,'650,00'])]];
assert.match(prices(multi)[0].error,/ambiguo/);
const inline=[[row([40,'Grúa 80 t 175,50 €/hora']),row([40,'Equipo doble 90 €/h 650 €/día']),row([40,'Total 175,50 €/hora'])]];
assert.deepEqual(prices(inline).map(x=>[x.term?.price??null,!!x.error]),[[175.5,false],[null,true]]);
assert.throws(()=>prices([[]]),/escaneados/);
assert.throws(()=>prices([[row([40,'Grúa 60 t'],[330,'900,00'])]]),/No encontré/);
console.log('PASS PDF Tarifario: geometría, dos páginas, precio unitario no total, cero, unidad y ambigüedad.');
