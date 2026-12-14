const assert=require('node:assert/strict'),fs=require('node:fs');
const E=require('./economic-v1.js'),I=require('./economic-import.js');
const marginForCurve=require('./economic-margin.js');
{
 const costs=require('./execution-costs.js');globalThis.TCExecutionCosts=costs;
 const invoice='invoice-1',scope={user_id:'owner',work_id:'work'},ledger=[
  {id:'p1',...scope,kind:'accrual',amount:120.38,entry_date:'2026-11-10',valuation:{input:{void:false,covered:true,covered_by:invoice},snapshot:{company:'Empresa A'}}},
  {id:'p2',...scope,kind:'accrual',amount:49.62,entry_date:'2026-11-12',valuation:{input:{void:false,covered:true,covered_by:invoice},snapshot:{company:'Empresa A'}}},
  {id:invoice,...scope,kind:'actual',amount:170,entry_date:'2026-11-20'}
 ];
 const card=E.partsEstimateCard(ledger,'2026-11-19');
 assert(card.includes('Costes estimados de Partes por empresa'));
 assert(card.includes('Empresa A')&&card.includes('170'));
 assert(card.includes('excluidas del coste real acumulado'));
 assert.deepEqual([...costs.actualTimeline(ledger,'2026-11-19')],[],'Part estimates render separately and do not enter actual cost before the invoice');
 assert.deepEqual([...costs.actualTimeline(ledger,'2026-11-21')],[['2026-11-20',170]],'Only the posted invoice enters actual cost');
 const activity={activity_id:'a',contractor_id:'co',concept_id:'c',contractor_name:'Grúas & Co',concept_unit:'h',actual_quantity:3};
 const key=costs.key(activity),report={id:'r',activities:[activity],report_date:'2026-11-12',jornal_estimates:[{activity_key:key,basis:'tarifario de empresa',unit:'h',quantity:3,price:100,amount:300}]};
 assert.match(E.partsEstimateCard([],report.report_date,[report]),/Grúas &amp; Co.*300,00/);
 const confirmed={...ledger[0],entry_date:report.report_date,valuation:{input:{void:false,covered:false,activity_key:key,report_id:'r'},snapshot:{company:'Grúas & Co'}}};
 assert.deepEqual([...costs.estimatedPartsTimeline([confirmed],report.report_date,[report]).get('Grúas & Co')],[[report.report_date,120.38]]);
 const valuation=(id,company,contractor,entry_date,amount)=>({...confirmed,id,entry_date,amount,valuation:{input:{void:false,covered:false,report_id:id,activity_key:['g','a',contractor,'c']},snapshot:{company}}});
 const cases=[valuation('a','Antes','CO','2026-11-11',10),confirmed,valuation('b','Grúas & Co','other','2026-11-12',20),valuation('c','Futura','co','2027-01-12',100)];
 const byCompany=costs.estimatedPartsTimeline(cases,'2027-01-01',[report]);
 assert.deepEqual([...byCompany.keys()],['Grúas & Co','Grúas & Co (2)']);
 assert.deepEqual([...byCompany.values()].map(m=>[...m.values()]),[[10,120.38],[20]]);
 const plot=E.partsEstimateCard(cases,'2027-01-01',[report]);
 assert.match(plot,/11\/11\/26/);assert.match(plot,/01\/01\/27/);
 assert.doesNotMatch(plot,/12\/11\/26/,'omit overlapping middle date');
 assert.match(plot,/H[0-9.]+ V[0-9.]+/,'amounts stay constant until the next event');
 delete globalThis.TCExecutionCosts;
 console.log('PASS Part estimates remain in a separate company chart; actual cost contains only the posted invoice.');
}
{
 const previous=(f,meta,ac)=>{
  f.ac=ac;f.bac=meta.totals.offer;
  for(const row of f.rows){
   const line=meta.input.rows.find(l=>l.activity_id===row.id);
   row.budget=line?.offer??null;
   if(meta.input.actual_mode==='manual')row.actual=null;
  }
  return f;
 };
 let visits=0;
 // Count the source accesses, not timings that depend on the CI machine.
 const many=Array.from({length:1200},(_,i)=>({get activity_id(){visits++;return 'part-'+i},offer:i?i/100:0}));
 const large={totals:{offer:7194},input:{actual_mode:'records',rows:many}};
 const f={rows:Array.from({length:1200},(_,i)=>({id:'part-'+i,actual:i%5?7:null}))};
 const before=previous(structuredClone(f),large,0),beforeVisits=visits;
 visits=0;
 assert.deepEqual(E.applyWorksheetAmounts(structuredClone(f),large,0),before);
 assert.equal(beforeVisits,720600);assert.equal(visits,many.length);
 for(let i=0;i<48;i++){
  const rows=[{activity_id:'a',offer:i%2?0:null},{activity_id:'a',offer:99},{activity_id:'c',offer:i},{activity_id:null,offer:120}];
  const meta={totals:{offer:i%3===0?0:null},input:{actual_mode:i%2?'manual':'records',rows}};
  const sample={rows:[{id:'a',actual:0},{id:'b',actual:39},{id:'c',actual:null}],ac:39,bac:100,contract:58};
  const ac=i%3===0?i:null;
  assert.deepEqual(E.applyWorksheetAmounts(structuredClone(sample),meta,ac),previous(structuredClone(sample),meta,ac));
 }
 console.log('PASS cost worksheet summary: first matching row, missing/zero, manual/records and linear source traversal.');
}
{
 const date='2026-12-01',phase={id:'a',start:'2026-11-02',end:'2026-12-20'};
 const v0={id:'v0',kind:'planned',version:0,status:'approved',scope:'Inicial',approved_date:'2026-11-03',economic_id:'base0',phases:[phase]};
 const v1={...v0,id:'v1',version:1,scope:'Ampliado',approved_date:'2026-11-18',economic_id:'base1'};
 const plan={reference_versions:[v0,v1]};
 const original={id:'base0',snapshot_type:'baseline',as_of:'2026-11-03',forecast_revenue:118000,total_cost:94000,activity_costs:[{activity_id:'a',amount:94000}],cost_includes_indirect:false};
 const revised={...original,id:'base1',as_of:'2026-11-18',total_cost:113000,forecast_revenue:140000,activity_costs:[{activity_id:'a',amount:113000}]};
 const table={id:'sheet1',snapshot_type:'worksheet',as_of:date,created_at:'2026-12-01T10:00:00Z',worksheet_meta:{planning:{reference_id:v1.id,reference_version:1,reference_scope:v1.scope},sale_total:140000,totals:{initial:113000,updated:115000},input:{includes_indirect:{initial:false,updated:false}}}};
 const records=[original,revised,table],margin=marginForCurve.summary({date,records,contract:150000,referenceEconomicId:'base1',planningVersions:plan.reference_versions});
 const opening=E.initialBarReference(plan,E.costInitialReference(plan,records,date,marginForCurve),margin,marginForCurve);
 assert.equal(opening.total,94000);
 assert.equal(opening.percent,24000/118000*100);
 assert.equal(opening.record.id,'base0');
 assert.equal(margin.forecast.total_cost,115000);
 assert.equal(margin.initial.total_cost,113000);
 assert.equal(margin.baseline.id,'base1','Do not change the active baseline for PMI');
 const noInitial=E.initialBarReference(plan,E.costInitialReference(plan,[revised,table],date,marginForCurve),margin,marginForCurve);
 assert.equal(noInitial.total,null);assert.equal(noInitial.percent,null);
 const noSale=[{...original,forecast_revenue:null},revised,table];
 const costOnly=E.initialBarReference(plan,E.costInitialReference(plan,noSale,date,marginForCurve),margin,marginForCurve);
 assert.equal(costOnly.total,94000);assert.equal(costOnly.percent,null);
 const sheet0={...table,id:'sheet0',as_of:'2026-11-15',created_at:'2026-11-15T10:00:00Z',worksheet_meta:{planning:{reference_id:v0.id,reference_version:0,reference_scope:v0.scope},sale_total:118000,totals:{initial:94000},input:{rows:[{activity_id:'a',initial:94000}]}}};
 const implicit={reference_versions:[{...v0,economic_id:null},v1]};
 const linked=E.initialBarReference(implicit,E.costInitialReference(implicit,[sheet0,revised,table],date,marginForCurve),margin,marginForCurve);
 assert.equal(linked.percent,opening.percent);assert.equal(linked.record.id,'sheet0:initial-v0');
 const legacy=E.initialBarReference({},null,margin,marginForCurve);
 assert.equal(legacy.total,113000);
 console.log('PASS Plan inicial comparisons keep V0 cost and sale, no V1/unknown substitution or change to the active PMI baseline.');
}
{
 const phase={id:'a',name:'QA',start:'2026-11-20',end:'2026-12-08'};
 const oldCost={id:'historic',snapshot_type:'baseline',as_of:'2026-11-25',total_cost:94000,activity_costs:[{activity_id:'a',amount:94000}]};
 const costs=[oldCost,{...oldCost,id:'replacement',as_of:'2026-12-02'}];
 const legacy={baseline_at:'2026-11-30T23:30:00Z',baseline:[phase]};
 assert.equal(E.costInitialReference(legacy,costs,'2026-11-30',marginForCurve),null,'Madrid approval was December 1');
 assert.equal(E.costInitialReference(legacy,costs,'2026-12-01',marginForCurve).initial.id,'historic');
 const v0={id:'v0',kind:'planned',version:0,status:'approved',approved_date:'2026-12-03',economic_id:'historic',phases:[phase]};
 const exact={...legacy,baseline_at:'2026-11-25T10:00:00Z',reference_versions:[v0]};
 assert.equal(E.costInitialReference(exact,costs,'2026-12-02',marginForCurve),null,'do not replace a future explicit V0 with a legacy copy');
 assert.equal(E.costInitialReference(exact,costs,'2026-12-03',marginForCurve).initial.id,'historic');
 assert.equal(E.costInitialReference({...legacy,baseline_at:'not a date'},costs,'2026-12-10',marginForCurve),null);
 const v1={...v0,id:'v1',version:1,economic_id:'historic'};
 const at=(plan,records)=>E.costInitialReference(plan,records,'2026-12-10',marginForCurve).initial;
 const unlinked={...exact,reference_versions:[{...v0,economic_id:null},v1]};
 assert.equal(at(unlinked,[oldCost]),null,'A V1 cost must not become a V0 cost, even for the same activities');
 assert.equal(at({...legacy,reference_versions:[v1]},[oldCost]),null,'Legacy V0 cannot use an explicitly linked later cost');
 assert.equal(at(exact,[{...oldCost,snapshot_type:'offer'}]),null,'Offer is not Plan inicial');
 assert.equal(at(exact,[{...oldCost,activity_costs:[{activity_id:'a',amount:null}],total_cost:0}]),null,'Missing amounts are not zero');
 assert.equal(at(exact,[{...oldCost,total_cost:95000}]),null,'Amounts must match the stored reference total');
 assert.equal(at(exact,[{...oldCost,activity_costs:[{activity_id:'a',amount:0}],total_cost:0}]).total_cost,0,'Explicit zero stays valid');
 const worksheet={id:'ws',snapshot_type:'worksheet',as_of:'2026-12-05',worksheet_meta:{planning:{reference_id:v0.id,reference_version:0,reference_scope:''},input:{rows:[{activity_id:'a',initial:94000}]},totals:{initial:94000}}};
 assert.equal(at(unlinked,[oldCost,worksheet]).id,'ws:initial-v0','A complete sheet explicitly tied to V0 is accepted');

}

// One nonworking day in the approved reference is unaffected by revisions
// to the working calendar. The live calendar remains the legacy fallback.
{
 const model=require('./gantt-version-model.js');
 const row={id:'a',name:'QA',start:'2026-11-23',end:'2026-11-27',weight:100,observations:[{date:'2026-11-26',percent:50}]};
 const live={anchor:'2026-11-23',weekdays:[2,4],exceptions:[]};
 const approved={anchor:'2026-11-23',weekdays:[1,2,3,4,5],exceptions:[{date:'2026-11-25',name:'No laborable',working:false}]};
 const version={id:'V0',kind:'planned',version:0,status:'approved',approved_date:'2026-11-22',calendar:approved,economic_id:'cost',phases:[row]};
 const plan={phases:[row],baseline:[],baseline_at:null,working_calendar:live,reference_versions:[version]};
 const cost={id:'cost',snapshot_type:'baseline',as_of:'2026-11-22',total_cost:100000,activity_costs:[{activity_id:'a',amount:100000}]};
 const previous=global.TCWorkCalendar;
 global.TCWorkCalendar=require('./work-calendar.js');
 try{
  const date='2026-11-26',reference=model.activePlan(plan,date);
  assert.equal(reference.working_calendar,live);
  assert.equal(E.costInitialReference(plan,[cost],date,marginForCurve).calendar,approved);
  assert.equal(E.planned(reference,date),75);
  assert.equal(E.curve(reference,date).points.find(p=>p.date===date).planned,75);
  assert.equal(marginForCurve.evm(reference,[],date,cost,40000).pv,75000);
  assert.equal(E.planned({...reference,baseline_calendar:null},date),100);
 }finally{if(previous===undefined)delete global.TCWorkCalendar;else global.TCWorkCalendar=previous;}
}

const d=E.example(),m=E.finance(d.plan,d.entries,d.date),chart=E.curve(d.plan,d.date);
assert.equal(d.work.name,'Prueba');assert.equal(d.demo,true);
assert.equal(E.physical(d.plan,d.date),57);
assert.equal(E.planned(d.plan,d.date),68.125);
assert.equal(m.bac,90000);assert.equal(m.ac,63500);assert.equal(m.ev,49800);assert.equal(m.pv,61125);
assert(Math.abs(m.spi-49800/61125)<1e-10);
assert(Math.abs(m.cpi-49800/63500)<1e-10);
assert(Math.abs(m.eac-90000/(49800/63500))<1e-8);
assert.equal(m.contract,118000);assert.equal(m.certified,42000);
assert.equal(m.rows.length,4);assert.equal(m.rows.reduce((s,x)=>s+x.weight,0),100);
assert(chart.points.length>30);assert(chart.points.some(x=>x.date===d.date&&x.real===57));
assert(chart.trend.some(p=>p.date===d.date&&p.real===57));
assert.equal(chart.trend.at(-1).date,'2026-12-27');
assert.equal(chart.trend.at(-1).real,100);
assert(chart.projection);
const costPoints=[0,0,0,10,50,80,100,100,100].map((planned,i)=>({date:'2026-11-'+String(i+1).padStart(2,'0'),planned}));
const snapshot=JSON.stringify(costPoints),rounded=E.approximateSeries(costPoints,'planned');
assert.equal(JSON.stringify(costPoints),snapshot,'The visual approximation preserves source values');
assert.equal(rounded[0][1],0);assert.equal(rounded.at(-1)[1],100);
assert.equal(rounded.at(-1)[0],Date.parse(costPoints[6].date)/86400000,'Do not extend planned work to the graph end');
assert(rounded.every(([,v],i)=>!i||v>=rounded[i-1][1]),'Cumulative planned costs remain monotone');
const pause=[0,5,50,50,50,75,82,100,100].map((planned,i)=>({date:'2026-11-'+String(i+1).padStart(2,'0'),planned}));
const visualPause=E.approximateSeries(pause,'planned');
assert.equal(pause[2].planned,pause[4].planned,'Exact calendar points keep their pauses');
assert.equal(visualPause[0][1],0);assert.equal(visualPause.at(-1)[1],100);
assert(visualPause.every(([,v],i)=>!i||v>visualPause[i-1][1]),'The display does not impose artificial plateaus');
{
 const exactDay=Date.parse(d.date)/86400000;
 const line=E.approximateSeries(chart.points,'planned',d.date);
 assert.equal(line.find(([x])=>x===exactDay)[1],68.125,'Physical plan crosses the cut at its reported value');
 assert.equal(line.filter(([x])=>x===exactDay).length,1);
 const costs=[0,5,50,53.35,61,75,82,100,100].map((planned,i)=>({date:pause[i].date,planned}));
 const cut=costs[3].date,source=JSON.stringify(costs);
 const fit=E.approximateSeries(costs,'planned',cut);
 assert.equal(fit.find(([x])=>x===Date.parse(cut)/86400000)[1],53.35);
 assert(fit.every(([x,y],i)=>!i||x>fit[i-1][0]&&y>=fit[i-1][1]));
 assert.equal(JSON.stringify(costs),source);
 assert.match(E.graph({points:costs,cut,trend:[]},10000),/data-series="planned" d="[^"]* 37\.5 46\.65 C/,'Cost graph includes the exact cut');
 assert.deepEqual(E.approximateSeries(costs,'planned','2026-12-01'),E.approximateSeries(costs,'planned'));
}
const svg=E.graph({...chart,cut:d.date});
assert.match(svg,/aria-label="Curva de avance previsto y real/);
assert.match(svg,/stroke="#246c9e"/);assert.match(svg,/stroke="#16835d"/);
assert.doesNotMatch(svg,/<circle/,'No historical markers on the physical chart');
assert.match(svg,/data-cut/);
assert.match(svg,/stroke-dasharray/);
const lone={date:'2026-11-08',real:12};
assert.deepEqual(E.approximateSeries([lone],'real'),[[Date.parse(lone.date)/86400000,12]],'Never invent the beginning or end of a single measurement');
const loneGraph=E.graph({points:[{date:'2026-11-01'},lone,{date:'2026-11-15'}],trend:[]});
assert.match(loneGraph,/<svg x="50%" y="88%"[^>]+><line data-series="recorded" data-single-measurement/);
assert.match(loneGraph,/<title>2026-11-08 · 12 %<\/title>/);
assert.doesNotMatch(loneGraph,/<circle|<path data-series="recorded"|data-series="cpi"/);
const prev=JSON.stringify(d.plan),costs=JSON.stringify(d.entries);
E.curve(d.plan,d.date);E.finance(d.plan,d.entries,d.date);
assert.equal(JSON.stringify(d.plan),prev,'Read-only chart never alters the Gantt');
assert.equal(JSON.stringify(d.entries),costs,'Calculations never alter cost entries');
// No source fields: do not create PV, EV, AC or SPI/CPI from ambiguous Gantt budget.
let absent=E.finance(d.plan,[],d.date);assert.equal(absent.bac,null);assert.equal(absent.ac,null);assert.equal(absent.ev,null);assert.equal(absent.cpi,null);
const partial=E.finance(d.plan,d.entries.filter(x=>!(x.kind==='budget'&&x.activity_id==='prueba-2')),d.date);
assert.equal(partial.bac,null);assert.equal(partial.ev,null);assert.equal(partial.spi,null);
const unknown=E.physical({...d.plan,phases:d.plan.phases.map((p,i)=>i? p:{...p,observations:[]})},d.date);assert.equal(unknown,null,'No observations must not become 0%');
const group={...d.plan.phases[0],id:'group-1',weight:0,is_group:true,observations:[]};
const nested={...d.plan,phases:[group,...d.plan.phases.map((p,i)=>i? p:{...p,parent_id:'group-1'})]};
assert.equal(E.physical(nested,d.date),57,'Do not double-count parent phases');
const sample=[['Partida','Coste previsto'],['Preparación','12.000,00'],['Cimentación','36.000,00'],['Estructura','30.000,00'],['TOTAL','78.000,00'],['Sin asignar','1.234,56']];
const p=I.detect(sample,'budget',d.plan.phases);
assert.equal(p.entries.length,4);
assert.equal(p.entries[0].activity_id,'prueba-0');assert.equal(p.entries[0].amount,12000);
assert.equal(p.entries[3].activity_id,null);assert.equal(p.entries[3].amount,1234.56);
assert(p.warnings.some(x=>x.includes('sin actividad')));
assert.equal(I.number('12.345,67'),12345.67);
assert.equal(I.number('12,345.67'),12345.67);
assert.equal(I.number('0,00'),0);
assert.equal(I.number('-100'),null);
assert.equal(I.number('1.234'),1234);
for(const value of ['1..2','12,34,56','1.234.56','12,34.56','1,234.567,89','100 EUR 2','12 34','12,'])assert.equal(I.number(value),null,value);
assert.equal(I.number('1 234 567,89 €'),1234567.89);
assert.equal(I.number('1.234.567'),1234567);
const broken=I.detect([['Partida','Importe','Cantidad'],['Primera','1..2','800'],['Segunda','','900'],['Tercera','2.000,00','500']]);
assert.deepEqual(broken.entries.map(row=>[row.description,row.amount]),[['Tercera',2000]]);
assert(broken.warnings.some(w=>w.includes('una fila con importes')));


const csv=I.csvRows('Partida;Importe\n"Preparación";"12.000,00"\n"Estructura";"30.000,00"\n');
assert.equal(I.detect(csv,'budget',d.plan.phases).entries.length,2);
const commaHeavy='Partida;Oferta;Plan inicial;Plan actualizado\n"Montaje, traslado, ajuste, control, limpieza";"1.000,25";"0,00";"1.200,50"\n';
assert.deepEqual(I.csvRows(commaHeavy),[['Partida','Oferta','Plan inicial','Plan actualizado'],['Montaje, traslado, ajuste, control, limpieza','1.000,25','0,00','1.200,50']]);
const {DOMParser}=require('linkedom'),sheetPath='xl/worksheets/sheet1.xml';
const numericSample=new Map([[sheetPath,`<worksheet><row><c r="A1" t="inlineStr"><is>Demo</is></c><c r="B1"><v>1234.567</v></c><c r="C1" t="n"><v>1.005</v></c><c r="D1" t="n"><v>2.5e2</v></c><c r="E1" t="inlineStr"><is>1.234</is></c><c r="F1" t="n"><f>SUM(1,2)</f><v>3</v></c><c r="G1"><v>0</v></c></row></worksheet>`]]);
// Financial CSV rejects damaged or truncated imports before a preview can be applied.
(async()=>{
 const file=text=>({size:Buffer.byteLength(text),name:'costes.csv',text:async()=>text}),header='Partida;Plan inicial\n';
 for(const malformed of ['Excavación;1"25"', '"Excavación;125\nHormigón;300','Excavación;"125"fuera']){
  await assert.rejects(I.readTables(file(header+malformed)),/comillas/);
  await assert.rejects(I.read(file(header+malformed)),/comillas/);
 }
 const rows=n=>Array.from({length:n},(_,i)=>'Actuación '+i+';'+i).join('\n');
 assert.equal((await I.readTables(file(header+rows(274))))[0].rows.length,275,'Keep every record at the limit');
 await assert.rejects(I.readTables(file(header+rows(275))),/275 filas/);
 const [table]=await I.readTables(file('\uFEFFPartida;Plan inicial\r\n"Montaje; fase ""A""\r\nacceso";"1.250,50"\r\n'));
 assert.deepEqual(table.rows,[['Partida','Plan inicial'],['Montaje; fase "A"\r\nacceso','1.250,50']]);
 assert.equal(I.number(table.rows[1][1]),1250.5);
 assert.equal(I.csvRows(header+'Excavación;1"25"')[1][1],'125','Unchanged generic reader used by company imports');
})().catch(err=>{console.error(err);process.exitCode=1;});
{
 const data=n=>new Map([[sheetPath,'<worksheet>'+Array.from({length:n},(_,i)=>'<row><c r="A'+(i+1)+'" t="inlineStr"><is><t>Partida</t></is></c><c r="B'+(i+1)+'"><v>100</v></c></row>').join('')+'</worksheet>']]);
 assert.equal(I.rowsFromSheet(data(275),sheetPath,DOMParser,{complete:true}).length,275);
 assert.throws(()=>I.rowsFromSheet(data(276),sheetPath,DOMParser,{complete:true}),/275 filas/);
 const tooWide=new Map([[sheetPath,'<worksheet><row><c r="A1"><v>12</v></c><c r="BS1"><v>100</v></c></row></worksheet>']]);
 assert.throws(()=>I.rowsFromSheet(tooWide,sheetPath,DOMParser,{complete:true}),/columna 70/);
 assert.equal(I.rowsFromSheet(tooWide,sheetPath,DOMParser).length,1,'Company parser remains unchanged');
 assert.throws(()=>I.detect([['Partida','Importe'],...Array.from({length:251},()=>['Prueba','1'])]),/250 filas/);
}
const typed=I.rowsFromSheet(numericSample,sheetPath,DOMParser,{skipFormulas:true,typedNumbers:true})[0];
assert.deepEqual(typed,['Demo',1234.567,1.005,250,'1.234','',0]);
assert.deepEqual(typed.slice(1).map(I.number),[1234.57,1.01,250,1234,null,0]);
assert.equal(I.rowsFromSheet(numericSample,sheetPath,DOMParser)[0][1],'1234.567','non-economic XLSX import preserves raw fields');
const quotedSemicolons='Partida,Importe\n"Montaje; control; limpieza","1234.56"\n';
assert.deepEqual(I.csvRows(quotedSemicolons),[['Partida','Importe'],['Montaje; control; limpieza','1234.56']]);
const tabbed='Partida\tImporte\n"Montaje, control; limpieza"\t"1234,56"\n';
assert.deepEqual(I.csvRows(tabbed),[['Partida','Importe'],['Montaje, control; limpieza','1234,56']]);

assert.equal(I.detect([['Concepto','Coste real'],['Cimentación','35000']],'budget',d.plan.phases).entries[0].kind,'actual');
assert.match(fs.readFileSync('economic-v1.js','utf8'),/confirm\('¿Incorporar/);
assert.match(fs.readFileSync('economic-v1.js','utf8'),/confirmed|Confirmar importes/);
assert.match(fs.readFileSync('economic-v1.js','utf8'),/if\(pdf&&!consent\)return/);
assert.doesNotMatch(fs.readFileSync('economic-v1.js','utf8'),/localStorage\.setItem|service_role|https:\/\/api\.openai\.com/);
console.log('PASS: isolated Prueba sample, 57 vs 68.125 physical curve, weighted cost EVM, missing-data guards, source preview/CSV and no live file storage');

// A dense calendar must not reparse each date separately for every activity.
const longRows=Array.from({length:100},(_,i)=>({id:String(i),start:'2026-01-01',end:'2026-12-31',weight:1,observations:[]}));
const longPlan={baseline_at:'2026-01-01',baseline:longRows,phases:longRows},parseDate=Date.parse;let parses=0,longCurve;
try{Date.parse=s=>{parses++;return parseDate(s)};longCurve=E.curve(longPlan,'2026-06-30')}finally{Date.parse=parseDate}
assert(parses<5000,'Calendar dates should be parsed once per day/row, rather than for every pair');
for(const point of longCurve.points){
 const elapsed=Math.max(0,Math.min(365,(parseDate(point.date+'T00:00:00Z')-parseDate('2026-01-01T00:00:00Z'))/86400000+1));
 assert(Math.abs(point.planned-elapsed/365*100)<1e-10);
}
global.TCWorkCalendar={working:(date,calendar)=>calendar.weekdays.includes(new Date(date+'T00:00:00Z').getUTCDay())};
try{
 const rows=[{id:'one',start:'2026-11-02',end:'2026-11-06',weight:100,observations:[]}];
 const plan={baseline_at:'2026-11-01',baseline:rows,phases:rows,working_calendar:{weekdays:[1,2,3,4,5]}};
 const curve=E.curve(plan,'2026-11-08');
 assert.equal(curve.points.find(p=>p.date==='2026-11-03').planned,40);
 assert.equal(curve.points.find(p=>p.date==='2026-11-07').planned,100);
}finally{delete global.TCWorkCalendar}

// An estimated completion date is not a recorded measurement.
const trendRows=[{id:'one',start:'2026-11-01',end:'2026-11-10',weight:100,observations:[{date:'2026-11-01',percent:0},{date:'2026-11-03',percent:20},{date:'2026-11-05',percent:40}]}];
const trendPlan={phases:trendRows,baseline:trendRows,baseline_at:'2026-11-01'};
const trendBefore=JSON.stringify(trendPlan),projection=E.curve(trendPlan,'2026-11-05');
assert.equal(projection.trend.at(-1).date,'2026-11-11');
assert.equal(projection.trend.at(-1).real,100);
assert.equal(projection.trend.at(-2).real,90,'Estimate follows observed rate instead of forcing planned completion');
assert.equal(projection.points.at(-1).date,'2026-11-11','Extend the chart domain when the estimate exceeds the plan');
assert.equal(projection.points.filter(p=>p.date>'2026-11-05'&&p.real!==null).length,0);
assert.equal(E.physical(trendPlan,'2026-11-10'),40,'Estimate cannot change actual progress');
assert.equal(JSON.stringify(trendPlan),trendBefore);
const two=structuredClone(trendPlan);two.phases[0].observations.pop();
assert.equal(E.curve(two,'2026-11-05').projection,null,'Two observations do not support the estimate');
const decrease=structuredClone(trendPlan);decrease.phases[0].observations=[{date:'2026-11-01',percent:50},{date:'2026-11-03',percent:40},{date:'2026-11-05',percent:30}];
assert.equal(E.curve(decrease,'2026-11-05').projection,null,'A downward correction is not projected as future negative execution');
const future=structuredClone(trendPlan);future.phases[0].observations.push({date:'2026-11-09',percent:99});
assert.deepEqual(E.curve(future,'2026-11-05').trend,projection.trend,'Later observations must not enter earlier estimates');
const capped=structuredClone(trendPlan);capped.phases[0].end='2026-12-31';
assert(E.curve(capped,'2026-11-05').trend.every(p=>p.real>=0&&p.real<=100));
assert.match(E.graph(projection),/stroke="#16835d"/,'Real measurements are connected in green');
assert.equal(E.curve(trendPlan,'2026-11-11').projection,null,'Do not display an already elapsed projection as a future finish');
console.log('PASS: physical trend estimates completion based on three measured points, preserves actual values, rejects insufficient/decreasing rates and remains within 0–100%.');

const correction=structuredClone(trendPlan);correction.phases[0].observations=[{date:'2026-11-01',percent:0},{date:'2026-11-03',percent:80},{date:'2026-11-05',percent:70}];
assert.equal(E.curve(correction,'2026-11-05').projection,null,'Do not extrapolate a recent downward correction even if the overall rate is positive');

// Keep measured cost, original budget and future disbursement separate.
const cutoff='2026-11-06',a='actividad-a',b='actividad-b';
const costPlan={working_calendar:{weekdays:[1,2,3,4,5]},phases:[
 {id:a,start:'2026-11-05',end:'2026-11-10'},
 {id:b,start:'2026-11-12',end:'2026-11-13'}
]};
const spending=[{kind:'actual',activity_id:a,entry_date:cutoff,amount:246000},
 {kind:'actual',activity_id:b,entry_date:'2026-11-12',amount:900000}];
const worksheet={worksheet_meta:{input:{actual_mode:'records',rows:[
 {activity_id:a,updated:306000},{activity_id:b,updated:59000}
]}}};
const ctx={plan:costPlan,date:cutoff,actual:246000,forecast:{total_cost:365000},worksheet,entries:spending};
global.TCWorkCalendar={working:(date,calendar)=>calendar.weekdays.includes(new Date(date+'T00:00:00Z').getUTCDay())};
try{
 const frozen=JSON.stringify(ctx),p=E.costProjection(ctx),at=d=>p.points.find(x=>x.date===d).value;
 assert.equal(at(cutoff),246000);assert.equal(at('2026-11-07'),246000);assert.equal(at('2026-11-08'),246000);
 assert.equal(at('2026-11-09'),276000);assert.equal(at('2026-11-11'),306000);
 assert.equal(at('2026-11-13'),365000);assert.equal(p.total,365000);assert.equal(JSON.stringify(ctx),frozen);
 assert.match(E.graph({points:[{date:cutoff,real:60},{date:p.end,forecast:100}],updated:p.points.map(q=>({date:q.date,updated:q.value/3650})),trend:[]},365000),/data-series="updated"[^>]+stroke="#7540a5"/);
 const manual=structuredClone(ctx);manual.worksheet.worksheet_meta.input.actual_mode='manual';
 assert.deepEqual(E.costProjection(manual),{end:p.end,total:365000,points:[]});
 const unassigned=structuredClone(ctx);unassigned.worksheet.worksheet_meta.input.rows[1].activity_id=null;
 assert.equal(E.costProjection(unassigned).points.length,0);
 const wrong=structuredClone(ctx);wrong.forecast.total_cost+=.01;
 assert.equal(E.costProjection(wrong).points.length,0,'No allocation for a mismatch, even one cent');
 assert.deepEqual(E.costProjection({...ctx,actual:null}),{end:p.end,total:365000,points:[]},'An estimate may show its known endpoint, never a zero-cost anchor');
 const legacy={...ctx,worksheet:null,forecast:{total_cost:365000,actual_cost:246000,remaining_cost:119000,activity_costs:[{activity_id:a,remaining_cost:60000},{activity_id:b,remaining_cost:59000}]}};
 assert.deepEqual(E.costProjection(legacy),p);
 assert.equal(E.costProjection({...legacy,forecast:{...legacy.forecast,activity_costs:[]}}).points.length,0);
}finally{delete global.TCWorkCalendar}
console.log('PASS: forecast joins the recorded cut, distributes only reconciled costs on operational working days, and falls back to one closing point without evidence.');

const pace=projection.projection;
const pmi={validBaseline:true,ac:80,cpi:80/100,eacTrend:125.1294};
const cpiCtx={actual:80,pmi,physicalAtCut:pace,displayedPhysical:pace,date:'2026-11-05',sameBaseline:true};
const estimate=E.rateCostProjection(cpiCtx);
assert.deepEqual(estimate,{end:'2026-11-11',total:125.1294,points:[{date:'2026-11-05',real:80},{date:'2026-11-11',real:125.1294}]});
assert.equal(E.rateCostProjection({...cpiCtx,displayedPhysical:{...pace,from:'2026-11-06'}}),null);
assert.equal(E.rateCostProjection({...cpiCtx,sameBaseline:false}),null);
assert.equal(E.rateCostProjection({...cpiCtx,actual:79.99}),null);
assert.equal(E.rateCostProjection({...cpiCtx,pmi:{...pmi,eacTrend:79}}),null);
assert.equal(E.rateCostProjection({...cpiCtx,physicalAtCut:null}),null);
console.log('PASS: the CPI forecast uses the same physically estimated date, unchanged precision and compatible original cost basis.');

const partialRows=Array.from({length:26},(_,i)=>({id:'partial-'+i,start:'2026-12-01',end:'2026-12-18',weight:i===25?5:3.8,observations:i<14?[
 {date:'2026-12-04',percent:40},{date:'2026-12-07',percent:50}
]:[]}));
const partialPlan={phases:partialRows,baseline:partialRows,baseline_at:'2026-12-01'};
const originalPartial=JSON.stringify(partialPlan),mPart=E.physicalMeasurement(partialPlan,'2026-12-07');
assert.equal(mPart.count,14);assert.equal(mPart.total,26);assert.equal(mPart.complete,false);
assert(Math.abs(mPart.coverage-53.2)<1e-8);
assert(Math.abs(mPart.value-26.6)<1e-8,'Known weighted contribution, not normalized to measured rows or a guessed total');
assert.equal(E.physical(partialPlan,'2026-12-07'),null,'Do not silently replace the official full-coverage metric');
assert.equal(E.physicalMeasurement(partialPlan,'2026-12-01').value,null);
const partPlot=E.curve(partialPlan,'2026-12-07');
assert.equal(partPlot.trend.length,0);assert.equal(partPlot.projection,null);
assert.equal(partPlot.points.filter(p=>p.partial&&p.real!==null).length,2);
assert.match(E.graph(partPlot),/stroke="#16835d"/);
assert.doesNotMatch(E.graph(partPlot),/<circle|stroke="#bf610f"/,'Partial observations do not produce markers or a future line');
assert.equal(JSON.stringify(partialPlan),originalPartial);
const actualFit=E.approximateSeries(partPlot.points,'real');
assert.equal(actualFit.length,2,'Only two known dates do not produce unmeasured slopes');
assert.equal(actualFit[1][0],Date.parse('2026-12-07')/86400000);
console.log('PASS: weighted 14/26 coverage, honest observed time range, continuous approximation and no green circles in physical chart.');

assert.equal(E.costAxisLimit(113264),125000,'Cost ticks are readable rounded figures above all endpoints');
const pdfToken=(str,x,width)=>({str,x,width});
const pdfHead=[pdfToken('Partida',52,36),pdfToken(' ',88,207),pdfToken('Oferta',295,33),pdfToken('Plan inicial',457,56),pdfToken('Plan actualizado',615,81)];
const pdfBody=[
 [pdfToken('Excavación de zanja',52,112),pdfToken('124.000,25',295,63),pdfToken('125.000,50',457,63),pdfToken('130.000,75',615,63)],
 [pdfToken('Instalación de protección',52,131),pdfToken(' ',183,274),pdfToken('0,00',457,22),pdfToken('1.800,50',615,44)],
 [pdfToken('Total',52,30),pdfToken('130.000,75',615,63)]
];
assert.deepEqual(I.pdfColumnTable([[pdfHead,...pdfBody]]),[
 ['Partida','Oferta','Plan inicial','Plan actualizado'],
 ['Excavación de zanja','124.000,25','125.000,50','130.000,75'],
 ['Instalación de protección','','0,00','1.800,50']
]);
assert.deepEqual(I.pdfColumnTable([[pdfHead,pdfBody[0]],[pdfHead,pdfBody[1]]]).at(-1),['Instalación de protección','','0,00','1.800,50']);
const realSubtotal=[pdfToken('Suma de horas de grúa',52,117),pdfToken('250,00',457,42)];
const subtotalReview=[pdfToken('Subtotal cimentación',52,113),pdfToken('900,00',457,40)];
const taxFooter=[pdfToken('IVA 21 %',52,47),pdfToken('189,00',457,40)];
assert.deepEqual(I.pdfColumnTable([[pdfHead,realSubtotal,subtotalReview,taxFooter]]).slice(1),[
 ['Suma de horas de grúa','','250,00',''],['Subtotal cimentación','','900,00','']
]);
assert.throws(()=>I.pdfColumnTable([[pdfHead,[pdfToken('Partida ambigua',52,91),pdfToken('100,00',385,52)]]]),/con seguridad/);
const leftPDFHead=[pdfToken('Partida',50,34),pdfToken('Oferta',245,28),pdfToken('Plan inicial',342,50),pdfToken('Plan actualizado',439,80)];
const rightPDFRows=[
 [pdfToken('Excavación',50,51),pdfToken('900,00',299,31),pdfToken('1.000,00',389,37),pdfToken('1.125,00',505,37)],
 [pdfToken('Instalación auxiliar',50,84),pdfToken('0,00',406,20),pdfToken('125,00',511,31)],
 [pdfToken('Montaje',50,34),pdfToken('200,00',299,31),pdfToken('275,00',511,31)]
];
assert.deepEqual(I.pdfColumnTable([[leftPDFHead,...rightPDFRows.slice(0,2)],[leftPDFHead,rightPDFRows[2]]]).slice(1),[
 ['Excavación','900,00','1.000,00','1.125,00'],['Instalación auxiliar','','0,00','125,00'],['Montaje','200,00','','275,00']
]);
assert.throws(()=>I.pdfColumnTable([[leftPDFHead,rightPDFRows[0]]]),/con seguridad/,'A single wide amount is not proof of column alignment');
const ambiguousRight=[pdfToken('Otro formato',50,55),pdfToken('250,00',292,31),pdfToken('375,00',385,31)];
assert.throws(()=>I.pdfColumnTable([[leftPDFHead,rightPDFRows[0],ambiguousRight],[leftPDFHead,rightPDFRows[2]]]),/con seguridad/,'One offset must not be used to guess a different alignment');

assert.throws(()=>I.pdfColumnTable([[pdfBody[0],pdfBody[1]]]),/con seguridad/);
assert.throws(()=>I.pdfColumnTable([[pdfHead,pdfBody[0]],[pdfBody[1]]]),/con seguridad/);
assert.throws(()=>I.pdfColumnTable([[pdfHead,[pdfToken('Coste de instalación 1.800,50',52,122)]]]),/con seguridad/);

// Work summaries scan the ledger once, and keep zero, missing and out-of-scope costs distinct.
{
 const date='2026-11-24',before='2026-11-01',after='2026-11-25';
 const phases=Array.from({length:120},(_,i)=>({id:'qa-'+i,weight:100/120,start:before,end:date,observations:[{date:before,percent:50}]}));
 let kindReads=0;
 const row=(entryKind,activity_id,amount,entry_date=before)=>({activity_id,amount,entry_date,get kind(){kindReads++;return entryKind}});
 const entries=phases.flatMap(p=>[row('budget',p.id,'2'),row('actual',p.id,0),row('actual',p.id,'1.25')]);
 entries.push(row('actual',null,'10.23'),row('actual','outside',0),row('actual',phases[0].id,'40',after),row('actual',phases[0].id,'-5'),
  row('actual',phases[0].id,'desconocido'),row('contract',null,'0'),row('certified',null,'3.21'),row('certified',null,'20',after));
 const plan={phases,baseline:phases,baseline_at:before},value=E.finance(plan,entries,date);
 assert(kindReads<=entries.length,'The ledger is not rescanned per activity');
 assert.deepEqual({bac:value.bac,ac:value.ac,ev:value.ev,pv:value.pv,contract:value.contract,certified:value.certified},
  {bac:240,ac:150,ev:120,pv:240,contract:0,certified:3.21});
 assert.equal(value.rows[0].actual,1.25);
 assert.equal(E.finance({phases:[]},entries,date).ac,160.23,'Without Gantt, actual includes entries at work level');
 const missing=E.finance(plan,[row('actual',phases[0].id,0)],date);
 assert.equal(missing.ac,null);
 assert.equal(missing.rows[0].actual,0);
 assert.equal(missing.rows[1].actual,null);
 assert.equal(missing.certified,null);
}

// The curve walks each observation history chronologically, without changing its tied-day semantics.
{
 const date='2026-11-12',start='2026-11-01',end='2026-11-30';
 const obs=(day,percent)=>({date:'2026-11-'+String(day).padStart(2,'0'),percent});
 const phases=[
  {id:'a',weight:60,start,end,observations:[obs(10,55),obs(3,10),obs(10,50),obs(30,99),obs(11,101)]},
  {id:'b',weight:40,start,end,observations:[obs(8,25),obs(12,40),obs(3,-1)]}
 ];
 const plan={phases,baseline:[],baseline_at:null},copy=JSON.stringify(plan),chart=E.curve(plan,date);
 const got=chart.points.filter(p=>p.real!==null).map(p=>[p.date,p.real,p.partial]);
 assert.deepEqual(got,[['2026-11-03',6,true],['2026-11-08',16,false],['2026-11-10',40,false],['2026-11-12',46,false]]);
 for(const [date,value,partial] of got){const m=E.physicalMeasurement(plan,date);assert.equal(value,m.value);assert.equal(partial,!m.complete)}
 assert.equal(JSON.stringify(plan),copy,'Never sort the stored observations in place');
 const withZero={phases:[{...phases[0],weight:100,observations:[obs(3,0)]}]};
 assert.equal(E.curve(withZero,date).points.find(p=>p.real!==null).real,0);
}
{
 const row={id:'physical',weight:100,start:'2026-11-01',end:'2026-12-30',
  observations:[{date:'2026-11-11',percent:20},{date:'2026-11-18',percent:35},{date:'2026-11-25',percent:50}]};
 const extra={id:'noncontributing',weight:0,start:row.start,end:row.end,observations:[]};
 const plan={phases:[row,extra],baseline:[]},asOf='2026-11-27';
 const metric=E.physicalMeasurement(plan,asOf);
 assert.equal(metric.count,1);assert.equal(metric.total,2);assert.equal(metric.coverage,100);
 assert.equal(metric.complete,true);assert.equal(E.physical(plan,asOf),50);
 const without=E.curve({phases:[row],baseline:[]},asOf);
 assert(without.projection);assert.deepEqual(E.curve(plan,asOf),without);
 extra.observations.push({date:'2026-11-26',percent:95});
 assert.deepEqual(E.curve(plan,asOf),without,'A zero-contribution measurement must not prolong or flatten the observed trend');
 const partial={...plan,phases:[{...row,weight:90},{...extra,weight:10,observations:[]}]};
 assert.equal(E.physical(partial,asOf),null);
 assert.equal(E.physicalMeasurement(partial,asOf).complete,false);
}

{
 // Friday and Monday are the only working days. The confirmed zero line is
 // scheduled on Sunday and must not suppress the other line's progress or PV.
 const row={id:'priced',weight:100,start:'2026-12-04',end:'2026-12-07',observations:[{date:'2026-12-04',percent:50}]};
 const neutral={id:'neutral',weight:0,start:'2026-12-06',end:'2026-12-06',observations:[]};
 const phases=[row,neutral],calendar={anchor:row.start,weekdays:[1,2,3,4,5],exceptions:[]};
 const snapshot={id:'b',snapshot_type:'baseline',total_cost:1000,activity_costs:[{activity_id:row.id,amount:1000},{activity_id:neutral.id,amount:0}]};
 const days=['2026-12-04','2026-12-05','2026-12-06','2026-12-07'];
 const before=global.TCWorkCalendar;
 global.TCWorkCalendar=require('./work-calendar.js');
 try{
  for(const [exceptions,expected] of [
   [[],[50,50,50,100]],
   [[{date:days[3],working:false,name:'Festivo'}],[100,100,100,100]],
   [[{date:days[1],working:true,name:'Excepción'}],[100/3,200/3,200/3,100]],
  ]){
   const plan={phases,baseline:phases,baseline_at:days[0],baseline_calendar:{...calendar,exceptions}};
   const points=E.curve(plan,days[3]).points;
   for(const [i,date] of days.entries()){
    const physical=E.planned(plan,date),curve=points.find(p=>p.date===date).planned;
    assert(Math.abs(physical-expected[i])<1e-8);
    assert.equal(curve,physical);
    const pmi=marginForCurve.evm(plan,[],date,snapshot,400);
    assert(Math.abs(pmi.pv-expected[i]*10)<1e-8);
    assert.equal(pmi.ev,500);assert.equal(pmi.cpi,1.25);
   }
  }
  const bad=[{...row,weight:80},{...neutral,weight:20}];
  const plan={phases:bad,baseline:bad,baseline_at:days[0],baseline_calendar:calendar};
  assert.equal(E.planned(plan,days[0]),null,'A positive line without a workday is undefined, even before its start');
  const positive={...snapshot,activity_costs:[{activity_id:row.id,amount:800},{activity_id:neutral.id,amount:200}]};
  assert.equal(marginForCurve.evm(plan,[],days[0],positive,400).pv,null);
 }finally{if(before===undefined)delete global.TCWorkCalendar;else global.TCWorkCalendar=before;}
 console.log('PASS: approved Friday–Monday calendar, holiday and working exception; zero lines do not suppress a valid planned curve or PV');
}

{
 const rows=[
  {report_date:'2026-11-18',progress_pct:'30.50'},
  {report_date:'2026-11-19',progress_pct:null,activities:[{progress_pct:77}]},
  {report_date:'2026-11-20',progress_pct:0},
  {report_date:'2026-11-21',progress_pct:''},
  {report_date:'2026-11-22',progress_pct:-1},
  {report_date:'2026-11-23',progress_pct:101},
  {report_date:'2026-11-24',progress_pct:85},
  {report_date:'2026-11-31',progress_pct:85},
  {report_date:'2026-11-17',progress_pct:20},
  {report_date:'2026-11-17',progress_pct:25},
 ];
 const before=JSON.stringify(rows);
 const points=E.reportMeasurements(rows,'2026-11-23');
 assert.deepEqual(points,[{date:'2026-11-18',real:30.5},{date:'2026-11-20',real:0}]);
 assert.equal(JSON.stringify(rows),before);
 assert(E.lacksActivities({phases:[],baseline:[]}));
 assert(!E.lacksActivities({phases:[],baseline:[{id:'p',weight:100}]}));
 assert(!E.lacksActivities({phases:[{id:'p',weight:100}]}));
 assert.match(E.graph({points,trend:[],workMeasurements:true}),/Curva de avance real de la obra/);
 console.log('PASS: only explicit whole-work report measurements; exact date, zero, conflict handling and no accidental activity percentages');
}

{
 const measured=[
  {date:'2026-11-18',real:0},
  {date:'2026-11-20',real:20},
  {date:'2026-11-22',real:40},
 ];
 const look=E.reportProgressCurve(measured,'2026-11-24');
 assert.deepEqual(look.projection,{from:'2026-11-22',to:'2026-11-28'});
 assert.deepEqual(look.points,[...measured,{date:'2026-11-28',real:null}],'Projected day does not count as a measurement');
 assert.deepEqual(look.trend[0],measured[2]);
 assert.deepEqual(look.trend.at(-1),{date:'2026-11-28',real:100});
 assert.match(E.graph(look),/data-series="recorded" d="M[^"]+ C/);
 assert.match(E.graph(look),/data-series="cpi"[^>]+stroke-dasharray="5 5"/);
 assert.doesNotMatch(E.graph(look),/data-series="planned"|<circle/);
 for(const rows of [[],measured.slice(1),measured.map(p=>({...p,real:20})),[...measured.slice(0,2),{date:'2026-11-22',real:15}],[...measured.slice(0,2),{date:'2026-11-22',real:100}]]){
  assert.equal(E.reportProgressCurve(rows,'2026-11-24').projection,null);
 }
 assert.equal(E.reportProgressCurve(measured,'2026-12-01').projection,null,'Do not show a projected completion already in the past');
 console.log('PASS: whole-work advance estimates a finish without Gantt, separately from measured progress.');
}

// A multi-year baseline must not re-read and revalidate every weight for every chart date.
{
 let reads=0;
 const total=1200,each=100/total,start='2026-01-01',end='2027-12-31',cutoff='2026-11-06';
 const baseline=Array.from({length:total},(_,i)=>({id:'currency-'+i,start,end,get weight(){reads++;return each}}));
 const result=E.curve({phases:[],baseline,baseline_at:start},cutoff);
 assert.equal(reads,total,'The plan verifies every weight only once per curve');
 assert.equal(result.points[0].planned,0);
 assert(Math.abs(result.points.at(-1).planned-100)<1e-8);
 const elapsed=(Date.parse(cutoff)-Date.parse(start))/86400000+1,days=(Date.parse(end)-Date.parse(start))/86400000+1;
 assert(Math.abs(result.points.find(p=>p.date===cutoff).planned-100*elapsed/days)<1e-8);
 assert(result.points.every(p=>p.real===null&&!p.partial),'An optimization must not invent real progress');
}
console.log('PASS: large planned curve validates each approved weight once, preserving exact dates and original contribution.');

// Compare the optimized date scan against the cent-by-cent formula, keeping the original half-cent rounding.
{
 const dayAt=n=>new Date(Date.parse('2026-01-01T00:00:00Z')+n*86400000).toISOString().slice(0,10);
 const weekdays=[1,2,3,4,5],calendar={weekdays,exceptions:[{date:dayAt(9),working:true}]};
 const working=(date,cal)=>cal.exceptions.find(row=>row.date===date)?.working??cal.weekdays.includes(new Date(date+'T00:00:00Z').getUTCDay());
 global.TCWorkCalendar={working};
 try{
  const cmp=(rows,cal)=>{
   const actual=246000,date=dayAt(0),to=Math.max(...rows.map(r=>r.to));
   const phases=rows.map(({from,to},i)=>({id:String(i),start:dayAt(from),end:dayAt(to)}));
   const activity_costs=rows.map(({cents},i)=>({activity_id:String(i),remaining_cost:cents/100}));
   const total=rows.reduce((n,r)=>n+r.cents,0),forecast={activity_costs,actual_cost:actual,remaining_cost:total/100,total_cost:actual+total/100};
   const actualPoints=E.costProjection({plan:{phases,working_calendar:cal},date,actual,forecast})?.points;
   const known=rows.map(row=>({...row,days:Array.from({length:row.to-row.from+1},(_,i)=>row.from+i).filter(n=>!cal||working(dayAt(n),cal))}));
   const expected=known.some(row=>!row.days.length)?[]:Array.from({length:to+1},(_,i)=>({date:dayAt(i),value:(actual*100+Math.round(known.reduce((sum,row)=>sum+row.cents*(row.days.filter(n=>n<=i).length/row.days.length),0)))/100}));
   assert.deepEqual(actualPoints,expected);
  };
  cmp([{from:1,to:2,cents:1}],null);
  cmp([{from:1,to:2,cents:3},{from:1,to:7,cents:1},{from:2,to:11,cents:19},{from:6,to:13,cents:118725}],calendar);
  cmp([{from:2,to:3,cents:100}],calendar);
  for(let i=1;i<=38;i++){
   const changing=Array.from({length:i},(_,j)=>({from:j%8+1,to:j%8+8+(j+i)%7,cents:(3*j+11)*i%71+1}));
   cmp(changing,i%2?calendar:null);
  }
 }finally{delete global.TCWorkCalendar}
}
console.log('PASS: prepared cost distribution matches original daily cents, half-cent ties and non-working periods.');

{
 const at=n=>new Date(Date.UTC(2026,0,n+1)).toISOString().slice(0,10);
 const dates=Array.from({length:705},(_,i)=>at(i-1)),cut=at(350);
 const cal={holidays:[at(20)],exceptions:[at(24)]};
 const working=(date,c)=>c.exceptions.includes(date)||(!c.holidays.includes(date)&&![0,6].includes(new Date(date).getUTCDay()));
 const oldCalendar=global.TCWorkCalendar;
 global.TCWorkCalendar={working};
 try{
  let reads=0;
  const rows=Array.from({length:1200},(_,i)=>({id:i,start:at(i%300),end:at(300+i%403)}));
  const amounts=new Map(rows.map(r=>[r.id,r.id%13===0?0:1000+r.id*.31]));
  const costs={get:id=>{reads++;return amounts.get(id)}};
  const ms=()=>performance.now();
  function previous(rows,costs,calendar,dates){
   const started=Date.parse(dates[0])/86400000,idx=d=>Date.parse(d)/86400000-started;
   const prefix=[0];
   for(const date of dates)prefix.push(prefix.at(-1)+Number(!calendar||working(date,calendar)));
   const prepared=rows.filter(r=>costs.get(r.id)>0).map(r=>({...r,a:idx(r.start),b:idx(r.end)+1}));
   return dates.map((date,i)=>prepared.reduce((sum,r)=>{
    const duration=prefix[r.b]-prefix[r.a];
    return sum+costs.get(r.id)*(duration<=0?NaN:date<r.start?0:date>=r.end?1:(prefix[i+1]-prefix[r.a])/duration);
   },0));
  }
  const t0=ms(),expected=previous(rows,costs,cal,dates),t1=ms(),oldReads=reads;
  reads=0;
  const actual=E.initialCostSeries(rows,costs,cal,dates,cut),t2=ms();
  assert.equal(actual[dates.indexOf(cut)],expected[dates.indexOf(cut)],'Cut retains original arithmetic');
  assert.equal(actual.at(-1),expected.at(-1),'Closing amount remains exact');
  actual.forEach((value,i)=>{
   assert(Math.abs(value-expected[i])<1e-6,`Unexpected drift at ${dates[i]}`);
   assert(!i||value>=actual[i-1]-1e-8,'Cumulative curve cannot decrease');
  });
  assert.equal(reads,rows.length);
  assert(oldReads>700000);
  const plotted=values=>E.graph({cut,points:values.map((planned,i)=>({planned:planned/20000,date:dates[i],real:null})),trend:[]},2000000);
  assert.equal(plotted(actual),plotted(expected),'Rounded chart geometry is unchanged');
  const short=[{id:'one',start:at(1),end:at(3)},{id:'two',start:at(48),end:at(50)}], balances=new Map([['one',0.15],['two',5.31]]);
  for(const sample of [dates,dates.slice(0,5),dates.slice(0,75)]){
   const fixed=E.initialCostSeries(short,balances,null,sample,cut);
   const comparison=previous(sample.length===5?short.slice(0,1):short,balances,null,sample);
   if(sample.length===5)assert.deepEqual(fixed,comparison);
   else fixed.forEach((x,i)=>assert(Math.abs(x-comparison[i])<1e-12));
  }
  assert(E.initialCostSeries([{id:'one',start:at(2),end:at(3)}],balances,cal,dates,cut).every(Number.isNaN),'Weekend-only positive cost does not become zero');
  assert(E.initialCostSeries(short,new Map(),cal,dates,cut).every(v=>v===0),'Explicit zero-only initial plan stays zero');
  assert(E.initialCostSeries([{id:'one',start:'invalid',end:at(3)}],balances,cal,dates,cut).every(Number.isNaN));
  console.log(`PASS: initial S curve, ${rows.length} lines × ${dates.length} dates, ${oldReads}->${reads} amount reads, ${(t1-t0).toFixed(2)}->${(t2-t1).toFixed(2)} ms locally; identical rendered geometry.`);
 }finally{if(oldCalendar===undefined)delete global.TCWorkCalendar;else global.TCWorkCalendar=oldCalendar}
}

{
 const scope={id:'w',owner:'u',cut:'2026-12-09'};
 const row=(id,amount,extra={})=>({id,amount,work_id:'w',user_id:'u',kind:'contract',activity_id:null,source_name:'Entrada manual',entry_date:'2026-12-08',...extra});
 const before=[row('a',52000),row('b',50)];
 assert.equal(E.saleSaveState(before,before,52500,scope),'unchanged');
 assert.equal(E.saleSaveState(before,[row('b',0),row('a',52500)],52500,scope),'saved');
 assert.equal(E.saleSaveState(before,[row('a',50000),row('b',2500)],52500,scope),'conflict','Same total is not same update');
 assert.equal(E.saleSaveState(before,[row('x',52500)],52500,scope),'conflict','Different record is not a confirmed write');
 assert.equal(E.saleSaveState([],[],0,scope),'unchanged');
 assert.equal(E.saleSaveState([],[row('a',0)],0,scope),'saved');
 assert.equal(E.saleSaveState([],[row('a',0,{user_id:'other'})],0,scope),'conflict');
 assert.equal(E.saleSaveState([],[row('a',0,{source_name:'Documento'})],0,scope),'conflict');
 assert.equal(E.saleSaveState([],[row('a',0,{entry_date:'2026-12-10'})],0,scope),'conflict');
 console.log('PASS price save identity: updated row IDs, exact cents, source and cutoff, and explicit zero.');
}

{
 const date='2026-11-30',phase={id:'qa',name:'Excavación',start:'2026-11-01',end:'2026-12-20',weight:100};
 const readings=[{date:'2026-11-03',percent:0},{date:'2026-11-10',percent:20},{date:'2026-11-20',percent:55}];
 const normal={baseline_at:'2026-11-01',baseline:[phase],phases:[{...phase,observations:readings}]};
 const damaged={...normal,phases:[{...phase,observations:[{date:'',percent:91},...readings,{date:'2026-11-29T08:00:00Z',percent:99},{date:'2026-11-31',percent:96}]}]};
 assert.equal(E.physical(damaged,date),55,'An invalid observation cannot replace the last valid measurement');
 assert.deepEqual(E.curve(damaged,date),E.curve(normal,date),'An invalid date cannot suppress physical or planned curves');
 const noReadings={...normal,phases:[{...phase,observations:[{date:'2026-02-30',percent:44},{date:'!',percent:0}]}]};
 assert.equal(E.physical(noReadings,date),null);
 assert(E.curve(noReadings,date).points.some(p=>p.planned>0));
 assert(!E.curve(noReadings,date).points.some(p=>p.real!==null));
}

{
 const cut='2026-11-30',phase={id:'qa',name:'Excavación',start:'2026-11-01',end:'2026-12-20',weight:100};
 const observations=[{date:'2026-11-03',percent:0},{date:'2026-11-10',percent:20},{date:'2026-11-20',percent:55}];
 const validPlan={baseline_at:'2026-11-01',baseline:[phase],phases:[{...phase,observations}]};
 const invalid={...phase,start:'2026-11-31'};
 const series=E.curve({...validPlan,baseline:[invalid]},cut);
 assert.deepEqual(series.points.filter(p=>p.real!==null).map(p=>[p.date,p.real]),observations.map(p=>[p.date,p.percent]),'A damaged planning range must not hide confirmed actual measurements');
 assert(series.points.every(p=>p.planned===null),'Never infer a plan from an invalid date');
 assert.equal(E.planned({...validPlan,baseline:[invalid]},cut),null);
 const badActual={...validPlan,phases:[{...phase,start:'',end:'',observations}]};
 assert.deepEqual(E.curve(badActual,cut),E.curve(validPlan,cut),'Actual measurements are independent of the editable Gantt dates');
}

{
 const measured=[{date:'2026-11-01',real:10},{date:'2026-11-10',real:45},{date:'2026-11-20',real:45}];
 const part={id:'part',weight:100,start:'2026-11-01',end:'2027-01-20'},cut='2026-11-20';
 const make=points=>({phases:[{...part,observations:points.map(p=>({date:p.date,percent:p.real}))}]});
 const stalled=E.reportProgressCurve(measured,cut),physical=E.curve(make(measured),cut);
 assert.equal(stalled.projection,null,'A stall in the latest measured interval cannot estimate a completion date from older momentum');
 assert.equal(physical.projection,null,'The same rule applies to Gantt measurements');
 assert.equal(E.physical(make(measured),cut),45);
 assert.deepEqual(physical.points.filter(p=>p.real!==null).map(({date,real})=>({date,real})),measured);
 assert.equal(E.reportProgressCurve([...measured,{date:'2026-11-25',real:51}],cut).projection,null,'Ignore a later measurement at an earlier cut');
 const resumed=[...measured,{date:'2026-11-25',real:51}];
 assert(E.reportProgressCurve(resumed,'2026-11-25').projection);
 assert(E.curve(make(resumed),'2026-11-25').projection);
}
