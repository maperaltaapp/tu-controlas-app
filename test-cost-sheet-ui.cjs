const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{parseHTML}=require('linkedom'),crypto=require('node:crypto').webcrypto;
const {window}=parseHTML('<html><body><main id="host"></main></body></html>'),document=window.document;
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value||this.querySelector('option')?.value||''},set(v){this.querySelectorAll('option').forEach(o=>o.toggleAttribute('selected',o.value===String(v)))}});
const A='11111111-1111-4111-8111-111111111111',work='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',context={work:'v1',plan:'p1',entries:'e1',snapshots:'s1'},host=document.getElementById('host');
let valid=true,calls=[],saved=null,success=0,busy=[];
const ctx=vm.createContext({document,console,crypto,TextEncoder,Date,Map,Set,JSON,Intl,CustomEvent:window.CustomEvent,confirm:()=>true});ctx.window=ctx;
ctx.eliteRequest=async(path,options)=>{const body=JSON.parse(options.body);if(path.endsWith('/tc_cost_sheet_context'))return context;calls.push(body);saved={id:body.operation_id,user_id:A,work_id:work,snapshot_type:'worksheet',as_of:body.cutoff,created_at:'2026-11-24T12:00:00Z',worksheet_meta:{input:body.sheet_input,...ctx.TCCostSheet.calculation(body.sheet_input,[],body.cutoff)}};return saved};
ctx.readAll=async(table,query)=>table==='tc_cost_forecast_snapshots'&&query.startsWith('id=')?[saved]:[];
ctx.dialogForm=html=>{document.getElementById('taskDialog')?.remove();const d=document.createElement('dialog');d.id='taskDialog';d.innerHTML=html;document.body.append(d);return d};ctx.closeTaskDialog=()=>document.getElementById('taskDialog')?.remove();
for(const file of ['economic-import.js','execution-costs.js','cost-sheet.js','cost-sheet-ui.js'])vm.runInContext(fs.readFileSync(file,'utf8'),ctx,{filename:file});
const find=s=>host.querySelector(s),tick=()=>new Promise(r=>setTimeout(r,0)),mount=()=>ctx.TCCostSheetUI.mount(host,{workId:work,owner:A,date:'2026-11-24',guard:()=>valid,onSaved:()=>{success++},onBusy:x=>busy.push(x)});
function type(selector,value){const input=find(selector);input.value=value;input.oninput({target:input})}
function fill(){for(const [k,n] of [['offer','90000'],['initial','94000'],['updated','99000']])type('[data-sheet-column="'+k+'"]',n);find('[data-sheet-mode]').value='manual';find('[data-sheet-mode]').onchange({target:find('[data-sheet-mode]')});type('[data-sheet-actual]','63500')}
(async()=>{
 const bytes=new TextEncoder().encode('Libro con dos hojas');const fingerprintFile={size:bytes.length,arrayBuffer:async()=>bytes.buffer};
 const scope={workId:work,date:'2026-11-24',reports:[{id:'p2'},{id:'p1'}],assignments:[]};
 const left=[{label:'Hoja 1',source_values:{actual:100},info:[]}],right=[{label:'Hoja 2',source_values:{actual:200},info:[]}];
 const fingerprint=ctx.TCCostSheetUI.reconciliationFingerprint;
 assert.equal(await fingerprint(fingerprintFile,scope,left),await fingerprint(fingerprintFile,{...scope,reports:[...scope.reports].reverse()},left));
 assert.notEqual(await fingerprint(fingerprintFile,scope,left),await fingerprint(fingerprintFile,scope,right));
 assert.notEqual(await fingerprint(fingerprintFile,scope,left),await fingerprint(fingerprintFile,{...scope,date:'2026-11-25'},left));
 await mount();assert(find('form'));assert.equal(find('[data-sheet-save]').textContent,'Guardar');assert.equal(find('[data-sheet-total="offer"]').textContent,'');fill();assert.match(find('[data-sheet-remaining]').textContent,/35.500/);
 await find('form').onsubmit({preventDefault(){}});assert.equal(calls.length,1);assert.equal(success,1);assert.equal(calls[0].sheet_input.manual_actual,63500);assert.equal(calls[0].sheet_input.rows[0].updated,99000);assert.equal(busy.join(','),'true,false');assert.deepEqual(Object.keys(calls[0]).sort(),['cutoff','expected_context','operation_id','sheet_input','target_work']);
 // A response can disappear after commit. Confirm by the original ID, without a repeated write.
 const original=ctx.eliteRequest,reads=ctx.readAll;
 const lostReply=async(path,options)=>{const result=await original(path,options);if(path.endsWith('/tc_save_cost_sheet'))throw Object.assign(Error('Conexión interrumpida'),{status:503});return result};
 await mount();fill();ctx.eliteRequest=lostReply;
 const beforeInterruption=calls.length;
 await find('form').onsubmit({preventDefault(){}});assert.equal(calls.length,beforeInterruption+1);assert.equal(success,2);
 // If confirmation is unavailable, the next click must read before writing again.
 await mount();fill();let canRead=false;ctx.readAll=async(table,query)=>{if(query.startsWith('id=')&&!canRead)throw Error('Sin red');return reads(table,query)};
 const beforeDoubleLoss=calls.length;
 await find('form').onsubmit({preventDefault(){}});assert.match(find('[data-sheet-status]').textContent,/Se conserva|se conserva/);
 await find('form').onsubmit({preventDefault(){}});assert.equal(calls.length,beforeDoubleLoss+1);
 canRead=true;type('[data-sheet-column="updated"]','100000');
 await find('form').onsubmit({preventDefault(){}});assert.match(find('[data-sheet-status]').textContent,/anterior se guardó/);assert.equal(calls.length,beforeDoubleLoss+1);
 type('[data-sheet-column="updated"]','99000');
 await find('form').onsubmit({preventDefault(){}});assert.equal(calls.length,beforeDoubleLoss+1);assert.equal(success,3);
 ctx.readAll=reads;ctx.eliteRequest=original;
 await mount();fill();find('[data-sheet-date]').value='2026-11-23';find('[data-sheet-date]').onchange({target:find('[data-sheet-date]')});assert.equal(find('[data-sheet-actual]').value,'','Changing cut does not silently reuse the old manual accumulated total');
 await mount();fill();const old=find('form');valid=false;const count=calls.length;await old.onsubmit({preventDefault(){}});assert.equal(calls.length,count);valid=true;
 // A late save from the previous account cannot update the new screen.
 await mount();fill();let release;ctx.eliteRequest=async(path,options)=>path.endsWith('/tc_save_cost_sheet')?new Promise(r=>release=()=>original(path,options).then(r)):context;
 const saving=find('form').onsubmit({preventDefault(){}});valid=false;host.innerHTML='<p>Otra cuenta</p>';release();await saving;assert.equal(host.textContent,'Otra cuenta');assert.equal(success,3);valid=true;ctx.eliteRequest=original;
 // Only a ledger-only change can re-use the open draft. Never adopt a new Gantt revision.
 await mount();
 type('[data-sheet-column="offer"]','90000');type('[data-sheet-column="initial"]','94000');type('[data-sheet-column="updated"]','105000');
 const beforeConflict=calls.length;
 const copies=[];
 ctx.eliteRequest=async(path,options)=>{
  if(path.endsWith('/tc_cost_sheet_context'))return {...context,plan:'changed-plan',entries:'e2'};
  copies.push(JSON.parse(options.body));
  throw Object.assign(Error('Los datos de la obra cambiaron. Vuelve a cargar antes de guardar.'),{status:400});
 };
 await find('form').onsubmit({preventDefault(){}});
 assert.match(find('[data-sheet-status]').textContent,/Vuelve a cargar/);
 assert.equal(find('[data-sheet-column="updated"]').value,'105000');
 assert.equal(copies.length,1);assert.deepEqual(copies[0].expected_context,{...context,tc_accrual_rule:'cutoff-v3'});assert.equal(context.tc_accrual_rule,undefined);assert.equal(calls.length,beforeConflict);
 ctx.eliteRequest=original;
 // Import edits only the draft; empty cells preserve existing values.
 await mount();ctx.TCEconomicImport.readTables=async()=>[{label:'Costes',rows:[['Partida','Oferta','Plan inicial','Plan actualizado'],['Nueva','90000','94000','99000'],['Total','90000','94000','99000']]}];find('[data-sheet-import]').onclick();const dialog=document.getElementById('taskDialog'),file=dialog.querySelector('[data-sheet-file]');Object.defineProperty(file,'files',{value:[{name:'costes.csv',size:100}]});await file.onchange({target:file});await tick();assert.equal(dialog.querySelector('[data-import-apply]').disabled,false);const callsBefore=calls.length;dialog.querySelector('[data-import-apply]').onclick();assert.equal(calls.length,callsBefore,'Import applies to the draft, never posts ledger rows');assert.equal(host.querySelectorAll('[data-sheet-row]').length,3,'Blank whole-work placeholder removed when importing named custom rows');assert.equal(find('[data-sheet-column="updated"]').value,'99000');assert.equal(document.getElementById('taskDialog'),null);
 await mount();
 ctx.TCEconomicImport.readTables=async()=>[{label:'Costes',rows:[['Partida','Oferta','Plan inicial','Plan actualizado'],['Nueva','1..2','5,00','6,00']]}];
 find('[data-sheet-import]').onclick();
 const rejected=document.getElementById('taskDialog'),rejectedFile=rejected.querySelector('[data-sheet-file]');
 Object.defineProperty(rejectedFile,'files',{value:[{name:'importes-incorrectos.csv',size:100}]});
 await rejectedFile.onchange({target:rejectedFile});
 assert.equal(rejected.querySelector('[data-import-apply]').disabled,true);
 assert.match(rejected.textContent,/importes no interpretables/);
 assert.equal(calls.length,callsBefore,'Malformed values must not modify costs');
 // Selecting a too-large sheet invalidates the previous preview but does not hide other tabs.
 find('[data-sheet-import]').onclick();
 const workbook=document.getElementById('taskDialog'),xlsx=workbook.querySelector('[data-sheet-file]');
 ctx.TCEconomicImport.readTables=async()=>[
  {label:'Válida',rows:[['Partida','Oferta','Plan inicial'],['Tierra','12','13']]},
  {label:'Extensa',rows:[],error:'Esta hoja supera 275 filas con datos.'}
 ];
 Object.defineProperty(xlsx,'files',{value:[{name:'varias-hojas.xlsx',size:200}]});
 await xlsx.onchange({target:xlsx});
 const choose=workbook.querySelector('[data-import-table]'),apply=workbook.querySelector('[data-import-apply]');
 assert.equal(apply.disabled,false);
 choose.value='1';choose.onchange();
 assert.equal(apply.disabled,true);
 assert.equal(workbook.querySelector('[data-import-preview]').textContent,'');
 assert.match(workbook.textContent,/275 filas/);
 choose.value='0';choose.onchange();
 assert.equal(apply.disabled,false);
 assert.equal(calls.length,callsBefore,'Switching preview tabs never writes to the ledger');
 const base=ctx.TCCostSheet.seed({date:'2026-11-24'}).input;
 const input={...base,rows:[
  {id:'custom:one',activity_id:null,name:'Hormigón',offer:20,initial:null,updated:null},
  {id:'custom:two',activity_id:null,name:'Hormigón',offer:21,initial:null,updated:null}
 ]};
 let homonymDraft;
 ctx.TCCostSheetUI.importDialog(input,{live:()=>true,allowNew:true,apply:result=>homonymDraft=result});
 const homonyms=document.getElementById('taskDialog'),importFile=homonyms.querySelector('[data-sheet-file]');
 ctx.TCEconomicImport.readTables=async()=>[{label:'Costes',rows:[['Partida','Plan inicial'],['Hormigon','100'],['Montaje','200'],['montaje','300']]}];
 Object.defineProperty(importFile,'files',{value:[{name:'mismos-nombres.csv',size:200}]});
 await importFile.onchange({target:importFile});
 const targets=[...homonyms.querySelectorAll('[data-import-target]')];
 assert.deepEqual(targets.map(target=>target.value),['','','']);
 assert.match(targets[0].textContent,/Hormigón · fila 1/);assert.match(targets[0].textContent,/Hormigón · fila 2/);
 assert.equal(homonyms.querySelector('[data-import-apply]').disabled,true);
 for(const [target,value] of targets.map((target,i)=>[target,['custom:two','__new__','__new__'][i]])){target.value=value;target.onchange();}
 assert.equal(homonyms.querySelector('[data-import-apply]').disabled,false);
 homonyms.querySelector('[data-import-apply]').onclick();
 assert.deepEqual(Array.from(homonymDraft.rows,row=>[row.offer,row.initial]),[[20,null],[21,100],[null,200],[null,300]]);
 assert.equal(calls.length,callsBefore,'Resolving repetitions changes only the draft.');
 {
  let splitDraft;
  ctx.TCCostSheetUI.importDialog(input,{live:()=>true,allowNew:true,apply:r=>splitDraft=r});
  const get=selector=>document.getElementById('taskDialog').querySelector(selector);
  const file=get('[data-sheet-file]');
  const rows=[['ID partida','Partida','Plan inicial','Oferta','Plan actualizado'],['custom:one','Lote','100,01','40','0']];
  ctx.TCEconomicImport.readTables=async()=>[{label:'Costes',rows}];
  Object.defineProperty(file,'files',{value:[{name:'reparto.csv',size:200}]});
  const load=()=>file.onchange({target:file});
  await load();
  const apply=get('[data-import-apply]');
  assert(apply.disabled);assert.match(get('[data-replace-notice]').textContent,/20 € → 40 €/);
  get('[data-split-toggle]').onclick();
  const second=get('[data-split-target]'),share=get('[data-split-share]');
  assert(apply.disabled);
  second.value='custom:one';second.onchange();assert(apply.disabled);
  second.value='custom:two';second.onchange();
  assert.match(get('[data-split-total]').textContent,/50,01 € \+ 50 €/);
  assert.match(get('[data-replace-notice]').textContent,/21 € → 20 €/);
  for(const v of ['0','100','-5','1,234','']){
   share.value=v;share.oninput();assert(apply.disabled);assert.equal(get('[data-split-total]').textContent,'');
  }
  share.value='33,33';share.oninput();assert(apply.disabled);
  const review=()=>{const box=get('[data-replace-check]');box.checked=true;box.onchange()};
  review();assert(!apply.disabled);
  share.value='50';share.oninput();assert(apply.disabled);
  apply.onclick();assert.equal(splitDraft,undefined);
  rows.push(['custom:two','Otro','25','','']);
  await load();get('[data-split-toggle]').onclick();
  const next=get('[data-split-target]');next.value='custom:two';next.onchange();
  assert(apply.disabled);assert.match(get('[data-import-status]').textContent,/duplicados/);
  rows.pop();await load();get('[data-split-toggle]').onclick();
  const last=get('[data-split-target]');last.value='custom:two';last.onchange();
  review();apply.onclick();
  assert.deepEqual(Array.from(splitDraft.rows,r=>[r.offer,r.initial,r.updated]),[[20,50.01,0],[20,50,0]]);
  assert.equal(input.rows[1].offer,21);assert.equal(calls.length,callsBefore);
 }
 let corrected;
 ctx.TCCostSheetUI.importDialog(input,{live:()=>true,allowNew:true,apply:result=>corrected=result});
 const editor=document.getElementById('taskDialog'),fileEdit=editor.querySelector('[data-sheet-file]');
 ctx.TCEconomicImport.readTables=async()=>[{label:'Costes',rows:[['ID partida','Partida','Plan inicial'],['custom:two','Hormigón','100'],['unknown','Hormigón','200']]}];
 Object.defineProperty(fileEdit,'files',{value:[{name:'plantilla.csv',size:200}]});
 await fileEdit.onchange({target:fileEdit});
 const selectEdit=[...editor.querySelectorAll('[data-import-target]')],commitEdit=editor.querySelector('[data-import-apply]');
 assert.deepEqual(selectEdit.map(x=>x.value),['custom:two','']);assert(commitEdit.disabled);
 selectEdit[1].value='custom:one';selectEdit[1].onchange();
 const fieldEdit=editor.querySelector('[data-import-edit="0"][data-column="initial"]');
 for(const [amount,disabled] of [['incorrecto',true],['',true],['0',false],['22,14',false]]){
  fieldEdit.value=amount;fieldEdit.oninput();assert.equal(commitEdit.disabled,disabled);
 }
 commitEdit.onclick();assert.deepEqual(Array.from(corrected.rows,r=>r.initial),[200,22.14]);
 assert.equal(input.rows[1].initial,null);assert.equal(calls.length,callsBefore);
 {
  const headers=['Actividad','Empresa','Recurso','Fecha','Unidad','Cantidad','Tarifa','Coste real','Pendiente','Plan actualizado','Tipo'];
  const row=['Montaje','Grúas','Bomba','24/11/2026','h','3','12','36','4','40',''];
  const activity={activity_id:'a',activity_name:'Montaje',contractor_id:'c',contractor_name:'Grúas',concept_id:'r',concept_name:'Bomba',concept_unit:'h',actual_quantity:2};
  const report={work_id:work,user_id:A,report_date:'2026-11-24',activities:[activity]};
  const assignment={work_id:work,contractor_id:'c',concept_id:'r',economic_terms:[{mode:'unit',unit:'h',valid_from:'2026-11-01',price:10}]};
  const compare=(rows,reports=[report])=>ctx.TCCostSheetUI.reconcileImport([headers,...rows],0,[],{date:'2026-11-24',reports,assignments:[assignment]});
  const details=compare([row])[0].info.join(' ');
  assert.match(details,/coincide con el previsto/);assert.match(details,/cantidad: 1 h/);assert.match(details,/tarifa: 2 €/);assert.match(details,/importe: 16 €/);
  assert.match(compare([row,row])[1].info.join(' '),/duplicado/);
  assert.match(compare([[...row.slice(0,-1),'Abono']])[0].info.join(' '),/por separado/);
  assert.match(compare([row],[{...report,report_date:'2026-11-25'}])[0].info.join(' '),/Sin parte/);
  assert.match(compare([row],[report,{...report,activities:[{...activity,contractor_id:'other'}]}])[0].info.join(' '),/ambigua/);
  assert.equal(calls.length,callsBefore);
 }
 let reordered;
 ctx.TCCostSheetUI.importDialog(base,{live:()=>true,allowNew:true,apply:result=>reordered=result});
 const alternate=document.getElementById('taskDialog'),alternateFile=alternate.querySelector('[data-sheet-file]');
 ctx.TCEconomicImport.readTables=async()=>[{label:'Costes',rows:[
  ['Partida','Plan inicial','Plan actualizado','Oferta'],
  ['Concepto','Coste planificado actualizado','Coste planificado','Oferta'],
  ['Excavación','140','100','90']
 ]}];
 Object.defineProperty(alternateFile,'files',{value:[{name:'otra-cabecera.csv',size:200}]});
 await alternateFile.onchange({target:alternateFile});
 const headerInput=alternate.querySelector('[data-import-header]'),bind=key=>alternate.querySelector('[data-import-col="'+key+'"]');
 assert.equal(alternate.querySelector('[data-import-apply]').disabled,true);
 headerInput.value='0';headerInput.onchange();
 assert.equal(bind('name').value,'-1');assert.equal(bind('initial').value,'-1');
 assert.match(bind('name').textContent,/Columna 1/);
 headerInput.value='2';headerInput.onchange();
 assert.equal(bind('initial').value,'2');assert.equal(bind('updated').value,'1');assert.equal(bind('offer').value,'3');
 assert.equal(alternate.querySelector('[data-import-apply]').disabled,false);
 alternate.querySelector('[data-import-apply]').onclick();
 assert.deepEqual(Array.from(reordered.rows,row=>[row.offer,row.initial,row.updated]),[[90,100,140]]);
 assert.equal(calls.length,callsBefore,'Changing headers does not write an amount to the server.');
 let incomplete;
 ctx.TCCostSheetUI.importDialog(base,{live:()=>true,allowNew:true,apply:result=>incomplete=result});
 const missing=document.getElementById('taskDialog'), missingFile=missing.querySelector('[data-sheet-file]');
 let rows=[['Partida','Plan inicial'],['Excavación','100'],['  ','0'],['','50'],['Total','150']];
 ctx.TCEconomicImport.readTables=async()=>[{label:'Costes',rows}];
 Object.defineProperty(missingFile,'files',{value:[{name:'importes-ambiguos.csv',size:200}]});
 await missingFile.onchange({target:missingFile});
 assert.equal(missing.querySelector('[data-import-apply]').disabled,true,'Unnamed amounts must not silently disappear, even if zero');
 assert.match(missing.querySelector('[data-import-status]').textContent,/3, 4/);
 assert.equal(incomplete,undefined);
 rows=[['Partida','Plan inicial'],['Excavación','100'],['',''],['Hormigón','50'],['Total','150']];
 await missingFile.onchange({target:missingFile});
 assert.equal(missing.querySelector('[data-import-apply]').disabled,false);
 missing.querySelector('[data-import-apply]').onclick();
 assert.deepEqual(Array.from(incomplete.rows,row=>row.initial),[100,50]);
 assert.equal(calls.length,callsBefore,'A corrected file still changes only the draft.');
 let plannedOnly;
 const actualFile={name:'costes-con-reales.csv',size:200};
 ctx.TCCostSheetUI.importDialog(base,{live:()=>true,allowNew:true,apply:result=>plannedOnly=result});
 const mixed=document.getElementById('taskDialog'), mixedFile=mixed.querySelector('[data-sheet-file]');
 let mixedRows=[['Partida','Plan inicial','Coste real actualizado'],['Excavación','100','42']];
 ctx.TCEconomicImport.readTables=async()=>[{label:'Costes mixtos',rows:mixedRows}];
 Object.defineProperty(mixedFile,'files',{value:[actualFile]});
 await mixedFile.onchange({target:mixedFile});
 assert.equal(mixed.querySelector('[data-import-col="updated"]').value,'-1','Real or incurred cost is never automatically treated as an updated forecast');
 mixedRows=[['Partida','Oferta','Plan inicial','Coste real actualizado','Plan actualizado'],['Excavación','90','100','42','140']];
 await mixedFile.onchange({target:mixedFile});
 assert.equal(mixed.querySelector('[data-import-col="updated"]').value,'4','A real column alongside the genuine forecast is ignored, not ambiguous');
 mixed.querySelector('[data-import-apply]').onclick();
 assert.deepEqual(Array.from(plannedOnly.rows,row=>[row.offer,row.initial,row.updated]),[[90,100,140]]);
 assert.equal(calls.length,callsBefore,'Neither actual nor forecast is written on import.');
 context.contracts="fixed-v1";
 const phase={id:'phase-a',name:'Excavación',start:'2026-11-01',end:'2026-11-30'};
 const fixed=p=>({id:'fixed-a',user_id:A,work_id:work,activity_id:null,economic_terms:[{id:'term-'+p,mode:'fixed',unit:'contrato',price:p,valid_from:'2026-11-01',activity_allocations:[{activity_id:phase.id,amount:p}]}]});
 let liveAssignment=fixed(4500),assignmentReads=0,reportReads=0;
 ctx.readAll=async(table,query)=>{
  if(table==='elite_work_plans')return [{user_id:A,work_id:work,phases:[phase]}];
  if(table==='elite_work_contractors'){assignmentReads++;assert.equal(query,'work_id=eq.'+work);return [liveAssignment]}
  if(table==='elite_daily_reports'){reportReads++;return []}
  return [];
 };
 await mount();
 liveAssignment=fixed(6000);
 assert(find('[data-sheet-contracts]'),host.textContent);await find('[data-sheet-contracts]').onclick();
 const proposal=document.getElementById('taskDialog');
 assert.equal(assignmentReads,2,'Opening a fixed-price proposal reloads the current assignment');
 assert.match(proposal.querySelector('.ec-contract-draft').textContent,/6000|6[. ]000/);
 proposal.querySelector('[data-contract-extra]').value='0';
 proposal.querySelector('form').onsubmit({preventDefault(){}});
 assert.equal(find('[data-sheet-column="updated"]').value,'6000');
 liveAssignment=fixed(8500);
 await find('form').onsubmit({preventDefault(){}});
 assert.equal(assignmentReads,3,'Saving rechecks fixed-price proposals as well as unit terms');
 assert.match(find('[data-sheet-status]').textContent,/Cambiaron los partes o los contratos/);
 assert.equal(calls.length,callsBefore,'A changed fixed contract cannot write an outdated forecast');
 assert.equal(find('[data-sheet-column="updated"]').value,'6000','Keep the draft for review');
 assert.equal(reportReads,0,'Fixed-only checks do not fetch all reports');
 liveAssignment={...fixed(9000),activity_id:phase.id,contractor_id:'supplier',concept_id:'resource',economic_terms:[{id:'fixed-direct',mode:'fixed',unit:'contrato',price:9000,valid_from:'2026-11-01'}]};
 await mount();await find('[data-sheet-contracts]').onclick();
 const direct=document.getElementById('taskDialog');
 assert.equal(reportReads,1,'Fixed terms attached to an activity also check relevant execution');
 assert.match(direct.querySelector('.ec-contract-draft').textContent,/9000|9[. ]000/);
 direct.querySelector('[data-contract-extra]').value='0';direct.querySelector('form').onsubmit({preventDefault(){}});
 assert.equal(find('[data-sheet-column="updated"]').value,'9000');
 assert.equal(calls.length,callsBefore,'Applying a fixed commitment changes only the draft');
 console.log('PASS: worksheet single save, explicit draft import, null totals, lost-response idempotent retry, cut-date/manual reset and stale account/read/write isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
