// DOM integration with fictitious data: startup, canonical edits and stale-account responses.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{parseHTML}=require('linkedom'),crypto=require('node:crypto').webcrypto;
const html=fs.readFileSync('index.html','utf8'),{window}=parseHTML(html),document=window.document;
window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','')};window.HTMLElement.prototype.close=function(){this.removeAttribute('open')};
window.HTMLElement.prototype.getBoundingClientRect=function(){return {x:0,y:0,top:0,left:0,right:100,bottom:44,width:100,height:44}};
window.HTMLElement.prototype.scrollIntoView=function(){};
window.HTMLInputElement.prototype.setSelectionRange=function(){};
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value||this.querySelector('option')?.value||''},set(v){this.querySelectorAll('option').forEach(o=>{if(o.value===String(v))o.setAttribute('selected','');else o.removeAttribute('selected')})}});
const prompts=[],messages=[],storage=new Map(),ctx=vm.createContext({document,console,crypto,Date,URL,URLSearchParams,Map,Set,TextEncoder,TextDecoder,Blob,structuredClone,location:{href:'http://qa.invalid/',origin:'http://qa.invalid',search:'',pathname:'/',hash:''},history:{replaceState(){}},navigator:{},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},addEventListener(){},removeEventListener(){},setTimeout,clearTimeout,requestAnimationFrame:()=>0,cancelAnimationFrame(){},MutationObserver:window.MutationObserver,Event:window.Event,confirm:()=>true,prompt:()=>prompts.shift()??null});ctx.window=ctx;
for(const script of document.querySelectorAll('script')){const src=script.getAttribute('src')?.split('?')[0];if(src?.startsWith('http'))continue;vm.runInContext(src?fs.readFileSync(src,'utf8'):script.textContent,ctx,{filename:src||'index-inline.js'})}
const run=s=>vm.runInContext(s,ctx),id='11111111-1111-4111-8111-111111111111',item='22222222-2222-4222-8222-222222222222';
run(`session={access_token:'fixture',user:{id:'A'}};nativeReady=true;NATIVE_WORKS=[{id:'${id}',user_id:'A',name:'Obra de prueba',execution_state:'execution',updated_at:'v1',workspace_layout:null}];WORK_PLANS=[{work_id:'${id}',revision:1,phases:[{id:'leaf',name:'Partida',start:'2026-11-01',end:'2026-12-01',weight:100,observations:[{date:'2026-11-25',percent:50}]}],baseline:[{id:'leaf',name:'Partida',start:'2026-11-01',end:'2026-12-01',weight:100}],baseline_at:'2026-11-01'}];CHECKLIST_ITEMS=[{id:'${item}',work_id:'${id}',user_id:'A',section:'prep',title:'Ensayo',notes:'Dato original',position:0,updated_at:'r1'}];checkWorkId='${id}';checkSection='prep';statusMessage=(m)=>messages.push(m);`);ctx.messages=messages;
(async()=>{
 // Both entry points edit the same provider sheet. Registry rows retain their company IDs.
 const companyId='33333333-3333-4333-8333-333333333333';
 const company={id:companyId,name:'Áridos y suministros industriales de Levante',kind:'supplier',trade:'Áridos para cimentaciones y pavimentos',phone:'123',updated_at:'c1'};
 const provider={id:item,work_id:id,user_id:'A',contractor_id:companyId,name:company.name,scope:company.trade,updated_at:'r1',notes:'',cell_values:{}};
 ctx.testCompanies=[{...company,id:'z',name:'Zanjas',trade:'Excavación',kind:'subcontractor'},company,{...company,id:'retired',archived_at:'ayer'}];
 run("CONTRACTORS=testCompanies;eliteNavigate('suppliers')");
 const get=k=>document.getElementById(k);
 assert.equal(document.querySelector('#tcNav [aria-current="page"]').textContent,'Empresas');
 assert.deepEqual([...get('supplierBody').querySelectorAll('[data-company]')].map(x=>x.dataset.company),[companyId,'z']);
 assert.deepEqual([...document.querySelectorAll('.tc-company-scroll thead th')].map(x=>x.textContent),['Empresa','Especialidad','Teléfono']);
 assert.equal(get('supplierBody').firstElementChild.lastElementChild.textContent,'123');
 assert(!get('supplierKind'));
 get('supplierSearch').oninput({target:{value:'aridos pavimentos'}});assert.equal(get('supplierBody').children.length,1);
 get('supplierBody').firstElementChild.onclick();assert.equal(get('contractorPhone').value,'123');run('closeTaskDialog()');
 assert(!document.querySelector('#tcCreateActions [data-create="company"]'));
 run('editContractor()');
 const contactButton=[...get('contractorForm').querySelectorAll('button')].find(button=>button.textContent==='Elegir contacto del móvil');
 let selectedProperties;
 ctx.navigator.contacts={select:async(properties,options)=>{selectedProperties={properties,options};return [{name:['Contacto de prueba'],tel:['654321'],email:['contacto@example.invalid']}]}};
 await contactButton.onclick();assert.equal(get('contractorName').value,'Contacto de prueba');assert.equal(get('contractorPhone').value,'654321');
 assert.equal(get('contractorEmail').value,'contacto@example.invalid');assert.deepEqual([...selectedProperties.properties],['name','tel','email']);assert.equal(selectedProperties.options.multiple,false);
 get('contractorName').value='Empresa editada';await contactButton.onclick();assert.equal(get('contractorName').value,'Empresa editada');
 let resolveContact;ctx.navigator.contacts.select=()=>new Promise(resolve=>resolveContact=resolve);
 const pendingContact=contactButton.onclick();run('closeTaskDialog();editContractor()');resolveContact([{name:['No debe aparecer']}]);await pendingContact;
 assert.equal(get('contractorName').value,'');run('closeTaskDialog()');
 get('supplierState').onclick();assert.equal(get('supplierBody').firstElementChild.dataset.company,'retired');
 const canonical=run('CHECKLIST_ITEMS');
 ctx.readAll=async table=>table==='elite_work_contractors'?[provider]:table==='elite_work_checklist_items'?canonical:[];
 assert(!document.querySelector('.tc-supplier-tabs'));
 await run("openChecklist('providers')");assert.equal(run('selectedSection'),'checklist');
 ctx.eliteRequest=async(path,options)=>{assert(path.includes('elite_work_contractors'));Object.assign(provider,JSON.parse(options.body),{updated_at:'r2'});return [provider]};
 await ctx.tcSheetCell(item,'entry_date','2026-12-02');await run("openChecklist('providers')");
 assert.equal(document.querySelector('.tc-sheet-table input[type=date]').value,'2026-12-02');
 assert.equal(document.querySelectorAll('.tc-sheet-table tbody tr').length,1);

 // Provider sheets also have editable text columns. A failed write must not erase the draft.
 const draftCol='col_51515151-5151-4151-8151-515151515151';
 ctx.assignSheet={columns:[{id:'name',label:'Empresa'},{id:draftCol,label:'Observaciones'}]};
 run('NATIVE_WORKS[0].workspace_layout={sheets:{providers:assignSheet}};renderChecklist()');
 const observation=()=>document.querySelector('input[aria-label="Observaciones · '+company.name+'"]');
 const assignmentDraft='Borrador de proveedor sin guardar';
 observation().value=assignmentDraft;
 let providerCalls=0,staleProvider=false;
 ctx.eliteRequest=async (path,options)=>{
  assert.match(path,/elite_work_contractors.*updated_at=eq.r2/);providerCalls++;
  assert.deepEqual(JSON.parse(options.body),{cell_values:{[draftCol]:assignmentDraft}});
  if(providerCalls===1)throw Error('Sin conexión QA');
  if(staleProvider)return [];
  throw Error('Se intentó otra escritura');
 };
 await ctx.tcSheetCell(item,draftCol,assignmentDraft,observation());
 assert.equal(observation().value,assignmentDraft,'A provider draft survives a lost connection');
 assert.deepEqual(provider.cell_values,{});
 staleProvider=true;
 await get('sheetRetryCell').onclick();
 assert.equal(providerCalls,2);
 assert.equal(observation().value,assignmentDraft,'A competing revision does not erase the draft');
 assert.match(get('sheetSaveStatus').textContent,/cambió en otro dispositivo/);
 assert(!get('sheetRetryCell'),'Do not offer to retry a known stale revision');
 assert.deepEqual(provider.cell_values,{});
 run('NATIVE_WORKS[0].workspace_layout=null');

 // A withdrawal committed before the response was lost must be recognized without another POST.
 let withdrawalWrites=0,withdrawalReads=0;
 const persisted={...provider,updated_at:'r3',unlinked_at:'2026-12-09T20:12:00Z'};
 ctx.eliteRequest=async (path,options)=>{
  assert.match(path,/tc_unlink_work_assignment$/);assert.equal(options.method,'POST');withdrawalWrites++;
  assert.deepEqual(JSON.parse(options.body),{target_assignment:item,target_work:id,expected_updated_at:'r2'});
  throw Error('Se perdió la respuesta QA');
 };
 ctx.readAll=async (table,query)=>{
  withdrawalReads++;assert.equal(table,'elite_work_contractors');
  assert.deepEqual(Object.fromEntries(new URLSearchParams(query)),{id:'eq.'+item,work_id:'eq.'+id,user_id:'eq.A'});
  return [persisted];
 };
 await ctx.unlinkWorkAssignment(provider);
 assert.equal(withdrawalWrites,1);assert.equal(withdrawalReads,1);
 const withdrawalPost=ctx.eliteRequest,withdrawalRead=ctx.readAll;
 ctx.readAll=async()=>{throw Error('No llegó la comprobación QA')};
 await assert.rejects(ctx.unlinkWorkAssignment(provider),/No se pudo comprobar/);
 await assert.rejects(ctx.unlinkWorkAssignment(provider),/No se pudo comprobar/);
 assert.equal(withdrawalWrites,2,'Retry while verification is unavailable cannot issue a second POST');
 ctx.readAll=withdrawalRead;
 await ctx.unlinkWorkAssignment(provider);
 assert.equal(withdrawalWrites,2,'Already retired: retry only reads and does not send the POST');
 ctx.eliteRequest=withdrawalPost;
 ctx.readAll=async()=>[{...provider,updated_at:'r-new',notes:'Otra revisión'}];
 await assert.rejects(ctx.unlinkWorkAssignment(provider),/asignación cambió/);
 assert.equal(withdrawalWrites,3);

 // The server can save a new checklist stage before the client loses its reply.
 let savedStage,stageWrites=0,stageReads=0;
 const originalRefresh=ctx.refreshControls;
 ctx.refreshControls=async()=>{};
 ctx.eliteRequest=async (path,options)=>{
  assert.equal(path,'/rest/v1/elite_tasks');assert.equal(options.method,'POST');stageWrites++;
  if(savedStage)throw Error('Esta etapa ya se guardó QA');
  savedStage={...JSON.parse(options.body),user_id:'A',updated_at:'stage-r1'};
  throw Error('Se perdió la respuesta de etapa QA');
 };
 ctx.readAll=async (table,query)=>{
  assert.equal(table,'elite_tasks');stageReads++;
  assert.deepEqual(Object.fromEntries(new URLSearchParams(query)),{id:'eq.'+savedStage.id,work_id:'eq.'+id,user_id:'eq.A',control_id:'eq.'+item,control_step:'eq.documents'});
  if(stageReads===1)throw Error('No se pudo leer la etapa QA');
  return [savedStage];
 };
 run(`editControlStage('${item}','documents')`);
 get('controlState').value='doing';get('controlStageNotes').value='Contrato recibido QA';
 get('ownDue').value='2031-12-10T12:00';get('ownReminder').value='60';
 get('ownReminderAt2').value='2031-12-09T12:00';
 await get('controlStageForm').onsubmit({preventDefault(){}});
 assert.equal(stageWrites,1);assert.equal(get('controlStageNotes').value,'Contrato recibido QA');
 get('controlStageNotes').value='Este cambio todavía no se guardó';
 await get('controlStageForm').onsubmit({preventDefault(){}});
 assert.equal(stageWrites,1);assert.match(get('controlFormError').textContent,/Se guardó el cambio anterior/);
 assert.equal(get('controlStageNotes').value,'Este cambio todavía no se guardó');
 get('controlStageNotes').value='Contrato recibido QA';
 await get('controlStageForm').onsubmit({preventDefault(){}});
 assert.equal(stageWrites,1,'The confirmed task should not be posted twice');
 assert.equal(stageReads,3);assert.equal(savedStage.status,'doing');
 assert.equal(savedStage.remind_minutes,60);assert.equal(savedStage.extra_remind_at.length,1);
 assert.equal(get('controlStageForm'),null);
 ctx.refreshControls=originalRefresh;

 // Refreshing one work's provider checklist should not reread or replace data for other works.
 const otherScope='57575757-5757-4757-8757-575757575757';
 const scopedTasks=[savedStage,...Array.from({length:3999},(_,i)=>({id:'other-task-'+i,user_id:'A',work_id:otherScope,title:'Otra tarea QA'}))];
 const scopedAssignments=[provider,...Array.from({length:799},(_,i)=>({id:'other-assignment-'+i,user_id:'A',work_id:otherScope,name:'Otra asignación QA'}))];
 ctx.scopeTasks=scopedTasks;ctx.scopeAssignments=scopedAssignments;
 run('OWN_TASKS=scopeTasks;WORK_CONTRACTORS=scopeAssignments');
 const requestsAfterStage=[];
 const fakeBulkRead=async (table,query)=>{
  const source=table==='elite_tasks'?scopedTasks:scopedAssignments;
  const wanted=new URLSearchParams(query).get('work_id');
  const rows=wanted?source.filter(row=>'eq.'+row.work_id===wanted):source;
  requestsAfterStage.push({table,wanted,size:rows.length});return rows;
 };
 ctx.readAll=fakeBulkRead;
 await ctx.refreshControls(id);
 const rowsRequested=requestsAfterStage.reduce((n,x)=>n+x.size,0);
 console.log('QA provider stage refresh returned '+rowsRequested+' rows in '+requestsAfterStage.length+' requests');
 assert.deepEqual(requestsAfterStage.map(x=>[x.table,x.wanted,x.size]),[['elite_work_contractors','eq.'+id,1],['elite_tasks','eq.'+id,1]]);
 assert.equal(run('OWN_TASKS.length'),4000);assert.equal(run('WORK_CONTRACTORS.length'),800);
 assert.equal(run('OWN_TASKS.find(t=>t.id===scopeTasks[0].id).description'),'Contrato recibido QA');
 let finishLate;
 const late=new Promise(resolve=>{finishLate=resolve});
 ctx.readAll=async()=>late;
 const obsolete=ctx.refreshControls(id);
 run('checkWorkId=scopeTasks[1].work_id');
 finishLate([]);await obsolete;
 assert.equal(run('OWN_TASKS.length'),4000,'Changing the selected work ignores an older response');
 assert.equal(run('WORK_CONTRACTORS.length'),800);
 run('checkWorkId=scopeTasks[0].work_id');
 ctx.readAll=async()=>[{id:'fuera-del-alcance',user_id:'A',work_id:otherScope}];
 await assert.rejects(ctx.refreshControls(id),/datos de esta obra/);
 assert.equal(run('WORK_CONTRACTORS.length'),800,'Out-of-scope data cannot overwrite the selected work');
 ctx.readAll=fakeBulkRead;requestsAfterStage.length=0;
 await ctx.refreshControls();
 assert.equal(requestsAfterStage.reduce((n,x)=>n+x.size,0),4800,'The unscoped view still refreshes the whole account');
 const keptTask=run('OWN_TASKS[0]');
 let withdrawViaSheet=0;
 ctx.eliteRequest=async (path,options)=>{
  assert.match(path,/tc_unlink_work_assignment$/);assert.equal(JSON.parse(options.body).target_assignment,item);
  withdrawViaSheet++;return item;
 };
 requestsAfterStage.length=0;
 ctx.readAll=async (table,query)=>(await fakeBulkRead(table,query)).filter(row=>table!=='elite_work_contractors'||row.id!==item);
 const deleteFromSheet=document.querySelector('[data-sheet-delete="'+item+'"]');assert(deleteFromSheet);
 await deleteFromSheet.onclick();
 assert.equal(withdrawViaSheet,1);
 assert.deepEqual(requestsAfterStage.map(x=>[x.table,x.wanted]),[['elite_work_contractors','eq.'+id],['elite_tasks','eq.'+id]]);
 assert(!document.querySelector('[data-sheet-delete="'+item+'"]'));
 assert.equal(run('WORK_CONTRACTORS.length'),799);assert.equal(run('OWN_TASKS.length'),4000);
 assert.deepEqual(run('OWN_TASKS.find(t=>t.control_id===scopeAssignments[0].id)'),keptTask);
 // The sheet can show seven stages per assignment. Keep first-match semantics while avoiding a full scan per cell.
 let controlLookups=0;
 const largeTasks=Array.from({length:5000},(_,i)=>({id:'big-task-'+i,get control_id(){controlLookups++;return i<4500?null:'supplier-'+((i-4500)%250)},control_step:i<4750?'documents':'mail'}));
 ctx.largeTasks=largeTasks;
 run('OWN_TASKS=largeTasks');
 const baseline=JSON.stringify(run("Array.from({length:250},(_,i)=>Object.keys(CONTROL_STEPS).map(step=>controlTask('supplier-'+i,step)?.id||null))"));
 const fullReads=controlLookups;controlLookups=0;
 console.log('QA repeated stage probes: '+fullReads+' task inspections');
 const optimized=JSON.stringify(run("(()=>{const tasks=indexControlStages();return Array.from({length:250},(_,i)=>Object.keys(CONTROL_STEPS).map(step=>tasks.get('supplier-'+i)?.get(step)?.id||null))})()"));
 assert.equal(optimized,baseline);assert.equal(controlLookups,5000);assert(fullReads>1000000);
 console.log('QA indexed stage probes: '+controlLookups+' task inspections, exact output');
 run('OWN_TASKS=[];WORK_CONTRACTORS=[scopeAssignments[0]]');

 run("selectSection('tasks');mode='tasks';checkSection='prep'");
 run('tasks()');assert(!document.getElementById('filterWork'));assert(document.getElementById('filterPriority'));assert(document.querySelector('#content .tc-task-history'));assert(!document.querySelector('#content #newOwn'));
 run('renderChecklist()');assert.equal(document.querySelectorAll('#tcTemplateSelect optgroup:first-child option').length,4);assert.equal(document.querySelectorAll('.tc-sheet-table tbody tr').length,1);assert(!document.querySelector('.tc-sheet h2'));assert.equal(document.querySelector('input[aria-label="Notas · Ensayo"]').value,'Dato original');
 const search=document.getElementById('sheetSearch');search.oninput({target:{value:'original ensa',selectionStart:13}});assert.equal(document.querySelectorAll('.tc-sheet-table tbody tr input[aria-label="Notas · Ensayo"]').length,1);document.getElementById('sheetSearch').oninput({target:{value:'palabra inexistente',selectionStart:18}});assert(!document.querySelector('input[aria-label="Notas · Ensayo"]'));document.getElementById('sheetSearch').oninput({target:{value:'',selectionStart:0}});
 // Read full rows only for the chosen work and only identifiers for choices from other works.
 const reads=[],requests=[];const checklistTables=['elite_tasks','elite_work_checklist_items','elite_work_checklist_items','elite_work_contractors','elite_work_contractors'].sort();
 const readSnapshot=async(table,query='',columns='*')=>{
  if(checklistTables.includes(table)){reads.push(table);requests.push({table,query,columns})}
  if(table!=='elite_work_checklist_items')return [];
  const selected=new URLSearchParams(query).get('work_id'),all=run('CHECKLIST_ITEMS');
  return columns==='user_id,work_id,section'?all.map(({user_id,work_id,section})=>({user_id,work_id,section})):all.filter(row=>!selected||selected==='eq.'+row.work_id);
 };ctx.readAll=readSnapshot;
 run("selectSection('tasks')");await run("openChecklist('prep')");
 assert.deepEqual([...reads].sort(),checklistTables,'initial entry reads full work scope plus two small indexes');
 assert(requests.filter(row=>row.columns==='*').every(row=>row.query.includes('work_id=eq.'+id)));
 assert.deepEqual(requests.filter(row=>row.columns!=='*').map(row=>row.columns).sort(),['user_id,work_id','user_id,work_id,section']);
 await run("openChecklist(null)");assert.equal(run('checkSection'),'execution');
 await run("openChecklist('providers')");assert.equal(reads.length,5);assert.equal(run('checkSection'),'providers');
 await run("openChecklist('prep')");assert.equal(reads.length,5);
 await ctx.tcSupplierTab('registry');
 await run("openChecklist('prep')");
 assert.equal(reads.length,5,'A prompt return from Empresas should not reread shared data');

 assert.equal(document.querySelector('input[aria-label="Notas · Ensayo"]').value,'Dato original');
 const nextWork='44444444-4444-4444-8444-444444444444';
 run(`NATIVE_WORKS.push({id:'${nextWork}',user_id:'A',name:'Otra obra QA',workspace_layout:null});CHECKLIST_ITEMS.push({id:'other-row',user_id:'A',work_id:'${nextWork}',title:'Otra fila QA',section:'prep',position:0})`);
 await run(`openChecklist('prep','${nextWork}')`);
 assert.equal(reads.length,10);assert(requests.slice(-5).filter(row=>row.columns==='*').every(row=>row.query.includes('work_id=eq.'+nextWork)));
 assert(document.querySelector('input[aria-label="Notas · Otra fila QA"]'));
 assert.equal(run(`CHECKLIST_ITEMS.some(r=>r.id==='${item}')`),true,'Changing works does not erase the other cached checklist');
 // Cross-work template options load independently of the visible table.
 await new Promise(resolve=>setImmediate(resolve));
 assert(document.querySelector('#tcTemplateSelect option[value="'+id+'|prep"]'));
 await run(`openChecklist('prep','${id}')`);
 run(`NATIVE_WORKS=NATIVE_WORKS.filter(w=>w.id!=='${nextWork}');CHECKLIST_ITEMS=CHECKLIST_ITEMS.filter(r=>r.work_id!=='${nextWork}')`);
 reads.splice(5);requests.splice(5);
 run("selectSection('works')");await run("openChecklist('prep')");assert.equal(reads.length,10);
 // A failed first read cannot promote a stale snapshot into an active cache.
 run("selectSection('works')");ctx.readAll=async()=>{throw Error('Sin conexión')};
 await run("openChecklist('prep')");assert(document.getElementById('content').textContent.includes('Sin conexión'));
 ctx.readAll=readSnapshot;
 await run("openChecklist('prep')");assert.equal(reads.length,15);
 // A late first-load response from another account cannot enter B's cache.
 run("selectSection('works')");let release;const slow=new Promise(r=>release=r);ctx.readAll=()=>slow;
 const original=run('CHECKLIST_ITEMS');const old=run("openChecklist('prep')");
 run("sessionEpoch++;session={access_token:'B',user:{id:'B'}};CHECKLIST_ITEMS=[];WORK_CONTRACTORS=[];OWN_TASKS=[]");
 release(original);await old;assert.equal(run('CHECKLIST_ITEMS.length'),0);
 run("sessionEpoch++;session={access_token:'fixture',user:{id:'A'}}");run("selectSection('works')");
 ctx.readAll=async(table)=>table==='elite_work_checklist_items'?original:[];
 await run("openChecklist('prep')");assert.equal(run('CHECKLIST_ITEMS.length'),1);
 const writes=[];ctx.capture=async(path,opts)=>{const payload=JSON.parse(opts.body);writes.push({path,payload});if(path.includes('elite_works'))return [{...run('NATIVE_WORKS[0]'),...payload,updated_at:'v'+writes.length}];return [{...run('CHECKLIST_ITEMS[0]'),...payload,updated_at:'confirmed-r'+writes.length}]};run('eliteRequest=capture');
 await run(`tcSheetCell('${item}','title','Ensayo corregido')`);assert.equal(run('CHECKLIST_ITEMS[0].title'),'Ensayo corregido');assert(writes[0].path.includes('updated_at=eq.r1'));
 prompts.push('Resistencia');run('tcSheetAddColumn()');await new Promise(r=>setTimeout(r,0));assert(document.querySelector('[data-column-menu^="col_"]'));assert(run('NATIVE_WORKS[0].workspace_layout.sheets.prep.columns.length')===5);
 const col=run('NATIVE_WORKS[0].workspace_layout.sheets.prep.columns.at(-1).id');await ctx.tcSheetCell(item,col,'40 MPa');assert.equal(run('CHECKLIST_ITEMS[0].cell_values')[col],'40 MPa');
 assert(!document.querySelector('.tc-sheet input[type=range]'));
 assert(document.querySelector('.tc-sheet-table.control-table th[scope=row]'));
 assert(document.querySelector('.tc-sheet-table .tc-completion.control-pending'));
 document.querySelector('[data-column-menu="'+col+'"]').onclick();
 document.getElementById('tcColumnLabel').value='Resistencia característica del hormigón';
 document.getElementById('tcColumnWidth').value='215';
 await document.getElementById('tcColumnForm').onsubmit({preventDefault(){}});
 assert.equal(run('NATIVE_WORKS[0].workspace_layout.sheets.prep.widths')[col],215);
 assert.equal(document.querySelector('[data-column-menu="'+col+'"]').textContent,'Resistencia característica del hormigón');
 assert.equal(run('CHECKLIST_ITEMS[0].cell_values')[col],'40 MPa');
 ctx.tcSheetColumn(col);await document.getElementById('tcColumnHide').onclick();
 assert(!document.querySelector('[data-column-menu="'+col+'"]'));assert.equal(run('CHECKLIST_ITEMS[0].cell_values')[col],'40 MPa');
 ctx.tcSheetRestoreColumns();await new Promise(r=>setTimeout(r,0));assert(document.querySelector('[data-column-menu="'+col+'"]'));
 const handle=document.querySelector('[data-column-resize="'+col+'"]');
 handle.onkeydown({key:'ArrowRight',preventDefault(){}});
 await new Promise(r=>setTimeout(r,0));assert.equal(run('NATIVE_WORKS[0].workspace_layout.sheets.prep.widths')[col],231);
 assert.equal(handle.getAttribute('aria-valuenow'),'231');

 // A stale row cannot overwrite a concurrent edit. The message remains beside
 // the planilla and refresh reloads authoritative data without leaving the tool.
 const oldCapture=ctx.capture;
 ctx.eliteRequest=async()=>[];
 await ctx.tcSheetCell(item,'notes','Cambio no confirmado');
 assert.equal(run('CHECKLIST_ITEMS[0].notes'),'Dato original');
 assert.match(document.getElementById('sheetSaveStatus').textContent,/cambió en otro dispositivo/);
 assert.equal(document.querySelector('.tc-sheet').getAttribute('aria-busy')==='true',false);
 const refreshed=[];
 const freshRow={...run('CHECKLIST_ITEMS[0]'),notes:'Dato de otro dispositivo',updated_at:'r-refresh'};
 ctx.readAll=async table=>{refreshed.push(table);return table==='elite_work_checklist_items'?[freshRow]:[]};
 assert(!document.getElementById('sheetRefresh'));await ctx.tcSheetRefresh();
 assert.deepEqual(refreshed.sort(),checklistTables);
 assert.equal(run('CHECKLIST_ITEMS[0].notes'),'Dato de otro dispositivo');
 assert.equal(document.getElementById('sheetSaveStatus').textContent,'');
 // An offline text edit stays available and can be explicitly retried once.
 const inputAfterRefresh=document.querySelector('input[aria-label="Notas · Ensayo corregido"]');
 assert(inputAfterRefresh);
 inputAfterRefresh.value='Conservar mientras no hay conexión';
 let editCalls=0;
 ctx.eliteRequest=async (path,options)=>{
  editCalls++;assert(path.includes('updated_at=eq.r-refresh'));
  if(editCalls===1)throw Error('Sin conexión');
  return [{...freshRow,...JSON.parse(options.body),updated_at:'r-confirmed'}];
 };
 await ctx.tcSheetCell(item,'notes',inputAfterRefresh.value,inputAfterRefresh);
 assert.equal(document.querySelector('input[aria-label="Notas · Ensayo corregido"]').value,'Conservar mientras no hay conexión');
 assert.equal(run('CHECKLIST_ITEMS[0].notes'),'Dato de otro dispositivo','Do not present the draft as confirmed');
 assert.match(document.getElementById('sheetSaveStatus').textContent,/Guardado sin confirmar/);
 await document.getElementById('sheetRetryCell').onclick();
 assert.equal(editCalls,2);
 assert.equal(run('CHECKLIST_ITEMS[0].notes'),'Conservar mientras no hay conexión');
 assert(!document.getElementById('sheetRetryCell'));
 ctx.eliteRequest=oldCapture;
 // Built-in labels are scoped to a work; canonical section IDs and rows are unchanged.
 assert.equal(document.querySelector('#tcTemplateSelect option[value="prep"]').textContent,'Planificación');
 const beforeRename=JSON.stringify(run('CHECKLIST_ITEMS'));
 for(const key of ['prep','providers','execution','close']){
  await run("openChecklist('"+key+"')");
  ctx.tcSheetEditType();
  assert(!document.getElementById('tcTypeArchive'));
  document.getElementById('tcTypeName').value='Nombre '+key;
  await document.getElementById('tcTypeForm').onsubmit({preventDefault(){}});
  assert.equal(document.querySelector('#tcTemplateSelect option[value="'+key+'"]').textContent,'Nombre '+key);
  assert.equal(run('NATIVE_WORKS[0].workspace_layout.checklist_type_labels')[key],'Nombre '+key);
 }
 assert.equal(JSON.stringify(run('CHECKLIST_ITEMS')),beforeRename);
 await run("openChecklist('prep')");
 // New custom types can be renamed, archived and restored with existing metadata intact.
 prompts.push('Control QA');await ctx.tcSheetAddType();
 const type=run('checkSection');assert.match(type,/^custom_/);
 assert.equal(run('NATIVE_WORKS[0].workspace_layout.checklist_types')[type],'Control QA');
 ctx.tcSheetEditType();
 document.getElementById('tcTypeName').value='Control QA editado';
 await document.getElementById('tcTypeForm').onsubmit({preventDefault(){}});
 assert.equal(run('NATIVE_WORKS[0].workspace_layout.checklist_types')[type],'Control QA editado');
 const before=JSON.stringify(run('CHECKLIST_ITEMS'));
 ctx.tcSheetEditType();await document.getElementById('tcTypeArchive').onclick();
 assert.equal(run('checkSection'),'prep');assert(!document.querySelector('#tcTemplateSelect option[value="'+type+'"]'));
 assert.equal(run('NATIVE_WORKS[0].workspace_layout.archived_checklist_types')[type],'Control QA editado');
 ctx.tcSheetRestoreTypes();await document.querySelector('[data-restore-type="'+type+'"]').onclick();
 assert.equal(run('checkSection'),type);assert(document.querySelector('#tcTemplateSelect option[value="'+type+'"]'));
 assert.equal(JSON.stringify(run('CHECKLIST_ITEMS')),before);
 run("checkSection='prep'");run('renderChecklist()');
 // Templates are offered only from other works of this account; populated destination is preserved.
 const sourceId='33333333-3333-4333-8333-333333333333',alienId='44444444-4444-4444-8444-444444444444';
 run(`NATIVE_WORKS.push({id:'${sourceId}',user_id:'A',name:'Origen',updated_at:'source-r1',workspace_layout:{sheets:{prep:{columns:[{id:'title',label:'Control'}]}}}},{id:'${alienId}',user_id:'B',name:'Ajena',workspace_layout:{sheets:{prep:{columns:[{id:'title',label:'Privado'}]}}}});renderChecklist()`);
 const template=document.getElementById('tcTemplateSelect');
 assert.equal(document.querySelectorAll('#tcTemplateSelect').length,1);assert(!document.querySelector('.tc-sheet-tabs'));
 assert(template.textContent.includes('Origen'));assert(!template.textContent.includes('Ajena'));
 const templateValue=sourceId+'|prep';template.value=templateValue;
 const cloneType='custom_55555555-5555-4555-8555-555555555555';
 const beforeTemplateRead=ctx.readAll;
 ctx.readAll=async (table,query)=>{assert(query.includes(sourceId));return table==='elite_works'?[run('NATIVE_WORKS[1]')]:[]};
 ctx.eliteRequest=async(path,opts)=>{assert(path.includes('tc_copy_checklist_template'));const p=JSON.parse(opts.body);assert.equal(p.source_work,sourceId);assert.equal(p.target_work,id);assert.equal(p.target_section,null);const w=run('NATIVE_WORKS[0]'),origin=run('NATIVE_WORKS[1]');return {work:{...w,updated_at:'v-copy',workspace_layout:{...w.workspace_layout,checklist_types:{...w.workspace_layout.checklist_types,[cloneType]:'Planificación'},sheets:{...w.workspace_layout.sheets,[cloneType]:origin.workspace_layout.sheets.prep}}},section:cloneType,rows:[]}};
 await template.onchange({target:template});assert.equal(run('checkSection'),cloneType);assert.equal(JSON.stringify(run('CHECKLIST_ITEMS')),before);
 const notThisCopy={...run('NATIVE_WORKS[0]'),updated_at:'changed-by-another-tab',workspace_layout:{...run('NATIVE_WORKS[0].workspace_layout'),qa_concurrent_marker:true}};
 let ambiguousWrites=0;
 ctx.readAll=async (table,query)=>{
  if(table==='elite_works')return query.includes(sourceId)?[run('NATIVE_WORKS[1]')]:[notThisCopy];
  if(table==='elite_work_checklist_items'&&query.includes(id)&&!query.includes(sourceId))return JSON.parse(before);
  return [];
 };
 ctx.eliteRequest=async()=>{ambiguousWrites++;throw Error('Conexión perdida después de enviar la copia');};
 const selectCopyAgain=async()=>{const el=document.getElementById('tcTemplateSelect');el.value=templateValue;await el.onchange({target:el});};
 await selectCopyAgain();
 assert.equal(document.getElementById('sheetCheckCopy').textContent,'Actualizar plantillas');
 assert.equal(run('checkSection'),cloneType,'An unrelated revision does not prove a new copy');
 await selectCopyAgain();assert.equal(ambiguousWrites,1,'No second write while the previous result is unclear');
 await document.getElementById('sheetCheckCopy').onclick();
 assert.equal(ambiguousWrites,1,'Refreshing an unclear copy only reads');
 assert.equal(run('NATIVE_WORKS[0].workspace_layout.qa_concurrent_marker'),true);
 ctx.readAll=beforeTemplateRead;
 run("NATIVE_WORKS=NATIVE_WORKS.slice(0,1);checkSection='prep';renderChecklist()");ctx.eliteRequest=oldCapture;
 run('openSettings()');assert(document.getElementById('exportClientData'));assert(!document.getElementById('tcBell'));run('works()');assert(!document.getElementById('exportClientData'));assert(document.querySelector('.tc-work-table'));assert.equal(document.querySelectorAll('.tc-work-table tbody tr').length,1);
 // Only visible groups can move; hidden groups keep their positions.
 const states=()=>Array.from(document.querySelectorAll('.work-state-section')).map(el=>el.dataset.workState);
 assert.deepEqual(states(),['execution','planning','closing','studies']);
 run("moveWorkStateGroup('studies',-1)");
 assert.deepEqual(states(),['execution','planning','closing','studies']);
 run("NATIVE_WORKS.push({...NATIVE_WORKS[0],id:'33333333-3333-4333-8333-333333333333',name:'Estudio QA',execution_state:'studies'});works()");
 run("moveWorkStateGroup('studies',-1)");
 assert.deepEqual(states(),['studies','planning','closing','execution']);
 assert.equal(run('NATIVE_WORKS[0].execution_state'),'execution');
 run('works()');assert.deepEqual(states(),['studies','planning','closing','execution']);
 run("session={access_token:'B',user:{id:'B'}}");run('works()');
 assert.deepEqual(states(),['execution','planning','closing','studies']);
 run("session={access_token:'fixture',user:{id:'A'}}");run('works()');
 assert.deepEqual(states(),['studies','planning','closing','execution']);
 run("NATIVE_WORKS=NATIVE_WORKS.slice(0,1)");
 assert(document.querySelector('.tc-tool-sticky .tc-panel-tabs'));
 // Checklist item removal is draft-only, with an explicit confirm for nonempty items.
 run("editorChecks=[{id:'g1',name:'Prueba',items:[{id:'i1',text:'Conservar',done:true},{id:'i2',text:'Quitar',done:false}]}]");
 const originalDraft=run('JSON.stringify(editorChecks)');
 const box=document.createElement('div'),summary=document.createElement('span'),add=document.createElement('button');
 ctx.fixtureHost=box;ctx.fixtureSummary=summary;ctx.fixtureAdd=add;
 run('mountTaskChecklists(fixtureHost,fixtureSummary,editorChecks,fixtureAdd)');
 assert.equal(summary.textContent,'1/2');ctx.confirm=()=>false;
 box.querySelector('[data-check-item-remove="0:1"]').onclick();assert.equal(run('JSON.stringify(editorChecks)'),originalDraft);
 ctx.confirm=()=>true;box.querySelector('[data-check-item-remove="0:1"]').onclick();
 assert.equal(run('editorChecks[0].items.length'),1);assert.equal(run('editorChecks[0].items[0].id'),'i1');assert.equal(summary.textContent,'1/1');
 box.querySelector('[data-check-group-remove="0"]').onclick();assert.equal(run('editorChecks.length'),0);
 assert.equal(summary.textContent,'');add.onclick();box.querySelector('[data-check-add="0"]').onclick();
 box.querySelector('[data-check-item-remove="0:0"]').onclick();assert.equal(run('editorChecks[0].items.length'),0);
 // Economic cells replace totals through the validated RPC; computed fields stay read-only.
 let costs=[{id:'cost-1',work_id:id,activity_id:'leaf',kind:'budget',amount:1000,entry_date:'2026-11-01',source_name:'Entrada manual'},{id:'cost-2',work_id:id,activity_id:'leaf',kind:'actual',amount:600,entry_date:'2026-11-01',source_name:'factura.pdf'}];
 let sheetRecord=null;
 costs=costs.map(r=>({...r,user_id:'A'}));
 const loadPanel=async table=>table==='elite_work_economic_entries'?costs:table==='elite_work_plans'?[{...JSON.parse(run('JSON.stringify(planOf('+JSON.stringify(id)+'))')),user_id:'A',work_id:id}]:table==='tc_cost_forecast_snapshots'&&sheetRecord?[sheetRecord]:[];
 ctx.readAll=loadPanel;let costWrites=0;
 ctx.eliteRequest=async(path,opts)=>{const payload=JSON.parse(opts.body);if(path.endsWith('/tc_certification_features'))return {certification_checkpoint:1,backup_version:5,certification_write:true};if(path.endsWith('/tc_cost_sheet_context'))return {work:'v1',plan:'v1',entries:'v1',snapshots:sheetRecord?'v2':'v1'};costWrites++;assert(path.endsWith('/tc_save_cost_sheet'));assert.equal(payload.target_work,id);sheetRecord={id:payload.operation_id,user_id:'A',work_id:id,snapshot_type:'worksheet',as_of:payload.cutoff,created_at:'2026-11-24T12:00Z',worksheet_meta:{input:payload.sheet_input,...ctx.TCCostSheet.calculation(payload.sheet_input,costs,payload.cutoff)}};return sheetRecord};
 const el=id=>document.getElementById(id),toggle=()=>el('ecEntryToggle').onclick();
 await ctx.tcOpenEconomy(id);
 assert.equal(el('tcAdvanceTab').textContent,'Control de Avance');
 assert.equal(el('ecEntryToggle').textContent,'Ingresar datos');
 assert(!el('ecBody').querySelector('input,form,[data-cost-kind]'));
 assert(!el('ecBody').querySelector('details[open]'));
 assert.equal(el('ecWork').value,id);
 el('ecIndicators').open=true;el('ecIndicators').ontoggle();
 assert.match(el('ecIndicators').textContent,/costes planificados de referencia/);
 el('ecParts').open=true;el('ecParts').ontoggle();assert.match(el('ecParts').textContent,/Partida/);
 toggle();assert.equal(costWrites,0);assert(!el('ecRecord'));assert(!el('ecGantt'));
 assert(el('ecSheetMount')&&el('ecKEdit')&&el('ecWeightsEdit')&&!el('ecMarginEdit')&&!el('ecImport')&&!el('ecReport'));
 run('const originalRefreshWorkFiles=refreshWorkFiles;refreshWorkFiles=()=>{}');el('ecWorkEdit').onclick();assert(el('workForm'));assert.equal(el('workName').value,'Obra de prueba');run('closeTaskDialog();refreshWorkFiles=originalRefreshWorkFiles');
 assert.equal(el('ecEntryMenu').hidden,false);assert.equal(document.querySelector('[data-entry-section="costs"]').hidden,true);
 el('ecDirects').onclick();assert.equal(el('ecEntryTitle').textContent,'Costes directos');assert.equal(el('ecEntryMenu').hidden,true);
 assert.equal(document.querySelector('[data-entry-section="costs"]').hidden,false);assert.equal(document.querySelector('[data-entry-section="contract"]').hidden,true);
 el('ecEntryBack').onclick();assert.equal(el('ecEntryMenu').hidden,false);
 el('ecContractValues').onclick();assert.equal(el('ecEntryTitle').textContent,'Certificación y contrato');
 el('ecEntryBack').onclick();el('ecDirects').onclick();
 await new Promise(resolve=>setTimeout(resolve,0));
 assert(document.querySelector('[data-sheet-actual]').readOnly);
 const costInput=document.querySelector('[data-sheet-column="offer"]');costInput.value='1250';costInput.oninput();
 assert.equal(costWrites,0,'Changing cells only changes a draft');await document.querySelector('.ec-cost-sheet').onsubmit({preventDefault(){}});
 assert.match(el('ecCellStatus').textContent,/^Costes guardados/);assert.equal(costWrites,1);assert.equal(sheetRecord.worksheet_meta.totals.offer,1250);assert.equal(costs[0].amount,1000,'Historical original ledger untouched');
 toggle();assert.equal(el('ecWork').value,id);assert(!el('ecBody').querySelector('input'));
 toggle();el('ecDirects').onclick();await new Promise(resolve=>setTimeout(resolve,0));assert.equal(document.querySelector('[data-sheet-column="offer"]').value,'1250');
 el('ecEntryBack').onclick();el('ecWeightsEdit').onclick();assert(el('ecWeightsForm'));run('closeTaskDialog()');
 sheetRecord.as_of='2026-11-24';el('ecKEdit').onclick();assert.equal(el('ecMarginKind').value,'k_setting');el('ecMarginK').value='8';let kPayload;const sheetWriter=ctx.eliteRequest;ctx.eliteRequest=async(_path,opts)=>{kPayload=JSON.parse(opts.body);throw Error('Validación de corte QA')};await el('ecMarginForm').onsubmit({preventDefault(){}});assert.equal(kPayload.as_of,'2026-11-24','K saves at the worksheet economic cut');ctx.eliteRequest=sheetWriter;run('closeTaskDialog()');
 await ctx.tcEconomyPrueba();assert.match(el('ecPanel').textContent,/Datos de ejemplo/);toggle();assert(el('ecEntryFields').hasAttribute('disabled'));assert.equal(costWrites,1);
 ctx.readAll=async()=>{throw Error('offline')};await ctx.tcOpenEconomy(id);assert.equal(el('ecRetry').hidden,false);toggle();assert(el('ecEntryFields').hasAttribute('disabled'));
 ctx.readAll=loadPanel;await el('ecRetry').onclick();assert(!el('ecEntryFields').hasAttribute('disabled'));
 let resume;const delayed=new Promise(resolve=>resume=resolve);ctx.readAll=()=>delayed;
 const stalePanel=ctx.tcOpenEconomy(id);
 assert(el('ecProgressTitle'),'The physical chart is visible before either economic request resolves');
 assert.match(el('ecBody').textContent,/Cargando costes y previsiones/);
 assert(el('ecEntryToggle').disabled,'Economic data entry stays gated until the reads finish');
 run("sessionEpoch++;session={access_token:'B',user:{id:'B'}};works()");resume(costs);await stalePanel;
 assert(!el('ecPanel'));assert(document.querySelector('.tc-work-table'));assert.equal(costWrites,1);
 run("sessionEpoch++;session={access_token:'fixture',user:{id:'A'}}");ctx.readAll=loadPanel;
 // Work exceptions are chosen visually, while the proposal remains uncommitted.
 run(`tcEditWorkCalendar('${id}')`);assert(document.getElementById('wcExceptions').querySelector('[data-wc-day="2026-11-07"]'));assert(document.getElementById('wcDayEditor').hidden);document.querySelector('[data-wc-day="2026-11-07"]').onclick();assert.equal(document.getElementById('wcDate').value,'2026-11-07');assert.equal(document.getElementById('wcWorking').value,'true');document.getElementById('wcAdd').onclick();assert(document.querySelector('[data-wc-day="2026-11-07"]').classList.contains('is-exception'));assert.equal(document.querySelector('[data-wc-day="2026-11-07"]').dataset.working,'true');document.getElementById('wcPreview').onclick();assert.equal(document.getElementById('wcSave').disabled,false);assert(document.getElementById('wcReasonRow').hidden);assert.equal(run('WORK_PLANS[0].revision'),1);
 run('closeTaskDialog()');
 // The compact editor sends only editable fields; server keeps documents and layout.
 run("NATIVE_WORKS[0].workspace_layout={...(NATIVE_WORKS[0].workspace_layout||{}),qa_marker:'conservar'}");
 const priorReader=ctx.readAll;ctx.readAll=async()=>[];
 run(`openWorkForm('${id}')`);await new Promise(resolve=>setTimeout(resolve,0));el('workNumber').value='02608';el('workLocation').value='Museros';
 for(const field of ['workAddress','workDocumentURL','workDocumentAdd','workStages','workChat','workDescription'])assert(!el(field),'Removed from compact work editor: '+field);
 ctx.eliteRequest=async(path,opts)=>{assert.equal(path,'/rest/v1/rpc/tc_save_work_editor');const body=JSON.parse(opts.body);assert.equal(body.work_fields.number,'02608');assert.equal(body.work_fields.location,'Museros');assert(!Object.hasOwn(body.work_fields,'workspace_layout'));throw Object.assign(Error('La obra cambió. Vuelve a abrirla.'),{status:400})};
 assert.equal(run("workDocumentURL('javascript:alert(1)')"),'');assert.equal(run("workDocumentURL('https://user:password@example.com')"),'');
 await el('workForm').onsubmit({preventDefault(){},submitter:el('workSave')});
 assert.match(el('ownFormStatus').textContent,/La obra cambió/);assert(el('workForm'));run('closeTaskDialog()');ctx.readAll=priorReader;
 // A detached work form cannot create or edit a work under another account.
 ctx.eliteRequest=async()=>[];run("refreshWorkFiles=()=>{};openWorkForm()");const oldWorkForm=el('workForm');
 run("sessionEpoch++;session={access_token:'B',user:{id:'B'}}");let staleWorkWrites=0;ctx.eliteRequest=async()=>{staleWorkWrites++;return []};
 await oldWorkForm.onsubmit({preventDefault(){},submitter:oldWorkForm.querySelector('button.dark')});assert.equal(staleWorkWrites,0);
 run("closeTaskDialog();sessionEpoch++;session={access_token:'fixture',user:{id:'A'}}");
 // No late account A write response may enter the account B cache.
 run('renderChecklist()');let resolve;ctx.eliteRequest=()=>new Promise(r=>resolve=r);const pending=ctx.tcSheetCell(item,'notes','No debe aparecer en B');run("sessionEpoch++;session={access_token:'B',user:{id:'B'}};CHECKLIST_ITEMS=[]");resolve([{id:item,title:'A'}]);await pending;assert.equal(run('CHECKLIST_ITEMS.length'),0);
 console.log('PASS: full script startup, compact task controls, editable checklist columns, hidden-column recovery, preserved values, settings move, state tables and stale-account write rejection');
})().catch(e=>{console.error(e);process.exitCode=1});
