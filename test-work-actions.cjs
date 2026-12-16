const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes=new Map(),node=key=>{if(!nodes.has(key))nodes.set(key,{hidden:false,innerHTML:'',textContent:'',classList:{toggle(){}},querySelector(){return null},append(){},setAttribute(){},addEventListener(){},querySelectorAll(){return[]}});return nodes.get(key)};
const calls=[];let resolveReports;const context=vm.createContext({console,Date,structuredClone,TextEncoder,crypto:{randomUUID:()=> 'new-id'},document:{createElement:()=>node('created'+nodes.size),getElementById:node,querySelector:node,querySelectorAll:()=>[]},session:{access_token:'qa',user:{id:'a'}},sessionEpoch:0,nativeReady:true,selectedSection:'gantts',mode:'gantts',G2:{work:'a'},NATIVE_WORKS:[{id:'a',name:'A'},{id:'b',name:'B'},{id:'archived',archived_at:'yes'}],taskWork:'all',checkWorkId:'b',planningWork:'b',followWork:'b',workDetailId:'b',followDraft:{incidents:[{name:'Anterior',state:'open',severity:'warning'}]},DAILY_REPORTS:[],selectSection(name){context.selectedSection=name},render(){},show(){},sessionViewEnded(){context.sessionEpoch++;context.session=null},collectFollowRows(kind){return kind},renderFollowEditor(){},openTaskForm(id,work){calls.push(['task',id,work])},editDailyReport(id,work){calls.push(['part',id,work])},planningToday:()=> '2026-11-20',statusMessage:(s)=>calls.push(['error',s]),readAll:()=>new Promise(resolve=>resolveReports=resolve),editContractor(){},dialogForm(){}});context.window=context;{
 const source=fs.readFileSync('index.html','utf8');
 vm.runInContext(source.slice(source.indexOf('function portfolioSearchDate('),source.indexOf('function works(){',source.indexOf('function portfolioSearchDate(')))+source.slice(source.indexOf('function workDetails('),source.indexOf('function workMapUrl(')),context);
}
vm.runInContext(fs.readFileSync('work-actions.js','utf8'),context);const run=s=>vm.runInContext(s,context);
// Exercise the same search normalizer as the deployed page.
vm.runInContext(fs.readFileSync('index.html','utf8').split('\n').filter(line=>/^function tcSearch/.test(line)).join('\n'),context);
const overlaps=rows=>JSON.parse(JSON.stringify(context.tcResourceOverlaps(rows,{id:'self',concept:'pump',from:'2026-12-05',to:'2026-12-07'})));
const resource={id:'match',concept_id:'pump',work_id:'work-a',entry_date:'2026-12-04T00:00:00Z',planned_end:'2026-12-05'};
assert.deepEqual(overlaps([resource,{...resource,id:'self'},{...resource,id:'missing',planned_end:null},{...resource,id:'other',concept_id:'crane'}]),[{id:'match',work_id:'work-a',from:'2026-12-05',to:'2026-12-05'}]);
assert.deepEqual(overlaps([{...resource,entry_date:'2026-12-06',planned_end:null}]),[{id:'match',work_id:'work-a',from:'2026-12-06',to:'2026-12-06'}],'A stated start is evidence only for that day; no end is invented');
assert.deepEqual(overlaps([{...resource,entry_date:null,planned_end:null}]),[],'No dates cannot create a resource warning');
assert.equal(context.tcResourceOverlaps([resource],{id:'self',concept:'pump',from:'2026-12-05',to:''}).length,1,'A proposed known start can intersect a confirmed reservation');
assert.equal(context.tcResourceOverlaps([resource],{id:'self',concept:'pump',from:'2026-12-06',to:''}).length,0,'The missing end cannot extend a booking beyond its stated date');
context.TCWorkCalendar=require('./work-calendar.js');
const weekdays={weekdays:[1,2,3,4,5],exceptions:[]};
const calendarResource={...resource,activity_id:'assigned',entry_date:'2026-12-04',planned_end:'2026-12-08'};
const request={id:'self',work:'work-b',activity:'draft',concept:'pump',from:'2026-12-05',to:'2026-12-06'};
const checked=(draft,row=calendarResource,calendarFor=()=>weekdays)=>JSON.parse(JSON.stringify(context.tcResourceOverlaps([row],draft,calendarFor)));
assert.deepEqual(checked(request),[],'No common laborable day for two calendar-backed activities');
assert.equal(checked(request,{...calendarResource,activity_id:null}).length,1,'General reservation cannot be cleared by a work calendar');
assert.equal(checked(request,calendarResource,work=>work==='work-a'?null:weekdays).length,1,'Missing calendar keeps the date-based warning');
const common=checked({...request,from:'2026-12-04',to:'2026-12-08'},calendarResource,work=>work==='work-a'?{...weekdays,exceptions:[{date:'2026-12-07',working:false}]}:weekdays);
assert.deepEqual(JSON.parse(common[0].calendarKey),[['2026-12-04','2026-12-04'],['2026-12-08','2026-12-08']]);
async function assignmentDateReview(){
 const oldRead=context.readAll,oldCrypto=context.crypto,oldCompanies=context.CONTRACTORS;
 const before={id:'a',contractor_id:'company-a',start:'2026-12-01',end:'2026-12-04'};
 const moved={...before,start:'2026-12-02',end:'2026-12-05'};
 let calls=0;
 context.crypto=require('node:crypto').webcrypto;
 context.CONTRACTORS=[{id:'company-a',name:'Empresa A'}];
 context.readAll=async (table,query)=>{
  calls++;assert.equal(table,'elite_incidents');assert.match(query,/company-a/);
  return [{id:'issue',contractor_id:'company-a',updated_at:'2026-12-02',status:'open'}];
 };
 try{
  const review=async row=>context.tcPlanAssignmentReview({target_work:'a',new_phases:[row]},[before]);
  assert.equal((await review({...before,name:'Otro nombre'})).changes.length,0);
  assert.equal(calls,0,'A label edit does not even load incidents');
  const movedReview=await review(moved);
  assert.equal(movedReview.incidentGroups.length,1);
  assert.equal(movedReview.changes[0].review.count,1);
  assert.notEqual(movedReview.signature,(await review({...moved,end:'2026-12-06'})).signature);
  assert.equal((await review({...moved,contractor_id:null})).changes[0].review,null);
  assert.equal(calls,2,'A removal needs no incident lookup');
 }finally{context.readAll=oldRead;context.crypto=oldCrypto;context.CONTRACTORS=oldCompanies;}
}
async function guardedAssignment(){
 const oldRequest=context.eliteRequest,token='a'.repeat(64),newer='b'.repeat(64);
 const data={id:'ui-stable-id',work_id:'work-a',contractor_id:'company-a',entry_date:'2026-12-10',planned_end:null};
 const info={count:1,fingerprint:'review'},ok=async()=>({ok:true,review:info}),go=()=>true;
 const call=root=>context.tcReviewedAssignment(data,root||ok,go);
 try{
  const args=[];
  context.eliteRequest=async (path,options)=>{args.push([path,JSON.parse(options.body)]);return token};
  assert.equal((await call()).review.context_v1,token);assert.equal(args.length,2);
  assert(args.every(([,value])=>value.target_assignment===data.id&&value.target_end===null));
  let n=0;context.eliteRequest=async()=>++n===1?token:newer;
  await assert.rejects(call(),/cambiaron/);
  context.eliteRequest=async()=>{throw Object.assign(Error('Missing public.tc_assignment_review_context'),{status:404,code:'PGRST202'})};
  assert.equal((await call()).review,info);
  for(const error of [Object.assign(Error('Unavailable'),{status:503}),Object.assign(Error('Missing different RPC'),{status:404,code:'PGRST202'})]){
   context.eliteRequest=async()=>{throw error};
   await assert.rejects(call(async()=>{throw Error('Must not continue on a mandatory check failure')}),e=>e===error);
  }
  const retired=Object.assign(Error('Missing public.tc_save_assignment_reviewed'),{status:404,code:'PGRST202'});
  let fallback=0;context.eliteRequest=async()=>{throw retired};
  await assert.rejects(context.tcWriteReviewedAssignment(data,{context_v1:token},()=>++fallback),e=>e===retired);
  assert.equal(fallback,0);
  assert.equal(await context.tcWriteReviewedAssignment(data,null,()=>++fallback),1);
  let live=true;context.eliteRequest=async()=>{live=false;return token};
  assert.equal((await context.tcReviewedAssignment(data,ok,()=>live)).ok,false);
 }finally{context.eliteRequest=oldRequest}
}
async function assignmentRetry(){
 const draft={id:'save-id',work_id:'a',contractor_id:'a-id',concept_id:'c-id',activity_id:'activity',entry_date:'2026-12-07',planned_end:'2026-12-08',planned_quantity:2.5,notes:'Prueba'};
 const saved={...draft,planned_quantity:'2.500',entry_date:'2026-12-07T00:00:00+00:00'};
 let reads=0,writes=0,live=true,records=[],confirmed=[];
 const recover=(write,read=async()=>{reads++;return records})=>context.tcNewAssignmentSaver({current:()=>live,read,write,onConfirmed:row=>confirmed.push(row)});
 let save=recover(async()=>{writes++;records=[saved];throw Error('Pérdida de respuesta');});
 assert.equal(await save(draft),true);
 assert.equal(writes,1);assert.equal(reads,1);assert.deepEqual(confirmed,[saved]);
 records=[];writes=0;reads=0;
 save=recover(async()=>{writes++;if(writes===1)throw Error('Sin red');return [saved]});
 await assert.rejects(save(draft),/Sin red/);assert.equal(writes,1);
 assert.equal(await save(draft),true);assert.equal(writes,2);assert.equal(reads,2);
 records=[];writes=0;let canRead=false;
 save=recover(async()=>{writes++;records=[saved];throw Error('Sin respuesta')},async()=>{if(!canRead)throw Error('Sin lectura');return records});
 await assert.rejects(save(draft),/Sin respuesta/);await assert.rejects(save(draft),/Sin lectura/);
 canRead=true;await assert.rejects(save({...draft,notes:'Otro borrador'}),/distintos/);assert.equal(writes,1);
 assert.equal(await save(draft),true);assert.equal(writes,1);
 const previous={id:draft.id,work_id:draft.work_id,updated_at:'antes',notes:'Original'};
 live=true;writes=0;records=[{...saved,notes:previous.notes,updated_at:previous.updated_at}];
 const edit=(write)=>context.tcNewAssignmentSaver({current:()=>live,read:async()=>records,write,previous});
 save=edit(async()=>{writes++;records=[{...saved,updated_at:'después'}];throw Error('Se perdió la respuesta de edición');});
 assert.equal(await save(draft),true);assert.equal(writes,1);
 records=[{...saved,notes:previous.notes,updated_at:previous.updated_at}];writes=0;
 save=edit(async next=>{writes++;if(writes===1)throw Error('Sin red');return [{...next,updated_at:'después'}]});
 await assert.rejects(save(draft),/Sin red/);
 assert.equal(await save({...draft,notes:'Nuevo borrador'}),true);assert.equal(writes,2);
 records=[{...saved,notes:'Cambio ajeno',updated_at:'distinta'}];writes=0;
 save=edit(async()=>{writes++;return []});
 await assert.rejects(save(draft),/distintos/);await assert.rejects(save(draft),/distintos/);assert.equal(writes,1);
 records=[];writes=0;save=edit(async()=>{writes++;return []});
 await assert.rejects(save(draft),/ya no está disponible/);await assert.rejects(save(draft),/ya no está disponible/);assert.equal(writes,1);
 save=recover(async()=>{live=false;throw Error('Cierre')},async()=>{throw Error('No debe leer otra cuenta')});
 const beforeClose=confirmed.length;
 assert.equal(await save(draft),false);assert.equal(confirmed.length,beforeClose);
}
(async()=>{await assignmentDateReview();await guardedAssignment();await assignmentRetry();assert.equal(run('tcActionContext()'),'a');context.selectedSection='checklist';assert.equal(run('tcActionContext()'),'b');context.selectedSection='contractors';assert.equal(run('tcActionContext()'),'b');context.selectedSection='calendar';assert.equal(run('tcActionContext()'),null);context.selectedSection='tasks';context.taskWork='a';assert.equal(run('tcActionContext()'),'a');context.taskWork='archived';assert.equal(run('tcActionContext()'),null);
context.selectedSection='gantts';await run("tcQuickCreate('task')");assert.deepEqual(calls.pop(),['task',null,'a']);
context.selectedSection='gantts';
const headerOpen=run("tcQuickCreate('part')");assert.equal(resolveReports,undefined,'header delegates without downloading reports');await headerOpen;
assert.deepEqual(calls.pop(),['part',null,'a']);assert.equal(resolveReports,undefined,'header delegates without downloading reports');
assert.equal(context.followWork,'a');assert.equal(context.DAILY_REPORTS.length,0);
context.tcNewDailyReport=()=>calls.push(['history-day']);
context.selectSection('followup');await run("tcQuickCreate('part')");
assert.deepEqual(calls.pop(),['history-day']);
context.selectSection('calendar');await run("tcQuickCreate('part')");
assert.deepEqual(calls.pop(),['part',null,'']);

context.CONTRACTORS=[{id:'company-a',name:'Empresa A'}];context.esc=String;
context.fieldOptions=()=>'';context.workDateLabel=String;
let dialogs=0;context.dialogForm=()=>{dialogs++;node('incFormWork').value='a';node('incCompany').value='';return {querySelector:id=>node(id.slice(1)),addEventListener(){}};};
const normalRead=context.readAll;
context.readAll=async table=>{
 if(table==='elite_daily_reports')throw Error('Partes no disponibles');
 return [{id:'linked-incident',work_id:'a',user_id:'a',updated_at:'2026-11-20T12:00Z',report_id:'existing-link',incident_date:'2026-11-20',status:'open',severity:'warning',description:'Ya vinculada'}];
};
await run("tcEditIncident(null,'a')");
assert.equal(dialogs,1,'an optional report failure does not block a new incident');
assert.equal(node('incReport').disabled,true);
assert.match(node('incReport').innerHTML,/No se pudieron cargar/);
await run("openIncidents('a')");
await run("tcEditIncident('linked-incident')");
assert.equal(dialogs,1,'an unavailable old report must not open the editor with the link silently removed');
assert.deepEqual(calls.pop(),['error','Partes no disponibles']);
const requested=[];
let finishOld;
context.readAll=(table,query,columns)=>{
 requested.push([table,query,columns??'*']);
 if(query.includes('work_id=in.('))return Promise.resolve([{work_id:'archived'}]);
 const fake=work=>{
  const row={id:'test-'+work,work_id:work,user_id:'a',contractor_id:'company-a',description:'Contenido '+work,incident_date:'2026-01-01',status:'open',severity:'warning'};
  return [row,{...row,id:'other-user',user_id:'foreign',description:'No es de esta cuenta'},{...row,id:'other-company',contractor_id:'company-z',description:'No es de esta empresa'}];
 };
 if(query.includes('work_id=eq.a'))return new Promise(resolve=>{finishOld=()=>resolve(fake('a'))});
 return Promise.resolve(fake('b'));
};
const stale=run("openIncidents('a','company-a')");
await run("openIncidents('b','company-a')");
finishOld();await stale;
assert.deepEqual(requested,[
 ['elite_incidents','contractor_id=eq.company-a&work_id=eq.a&order=incident_date.desc,created_at.desc,id.asc','*'],
 ['elite_incidents','contractor_id=eq.company-a&work_id=eq.b&order=incident_date.desc,created_at.desc,id.asc','*'],
 ['elite_incidents','contractor_id=eq.company-a&work_id=in.(archived)&order=work_id.asc,id.asc','work_id']
]);
assert.match(node('incResults').innerHTML,/Contenido b/);
assert.doesNotMatch(node('incResults').innerHTML,/Contenido a|No es de esta/);
node('incSearch').oninput({target:{value:'CONTENÍDO b'}});
assert.match(node('incResults').innerHTML,/Contenido b/);
node('incSearch').oninput({target:{value:'No es de esta'}});
assert.doesNotMatch(node('incResults').innerHTML,/No es de esta/);
assert.equal(node('incExport').hidden,true);
assert.match(node('content').innerHTML,/option value="archived"/);
context.readAll=normalRead;
context.selectSection('gantts');
assert.equal(run('collectFollowRows("incidents")[0].name'),'Anterior');const copy=run('collectFollowRows("incidents")');copy[0].name='Cambiado';assert.equal(context.followDraft.incidents[0].name,'Anterior');await run("tcQuickCreate('part')");assert.deepEqual(calls.pop(),['part',null,'a']);context.sessionViewEnded();assert.equal(calls.length,0);assert.equal([...nodes.values()].find(n=>n.id==='tcCreateActions').hidden,true);assert.equal(context.DAILY_REPORTS.length,0);assert.equal(context.followDraft,null);console.log('PASS: three header actions and company creation within its tool, current visible work, archived-work exclusion, existing daily report reuse, navigation/session/racing-request guards and historical incident preservation.');})().catch(e=>{console.error(e);process.exitCode=1});
{
 const sample={name:'Nave',workspace_layout:{work_details:{number:'OB-026/08',location:'Museros'}}};
 const terms=context.workSearchTerms(sample);
 assert(context.tcSearchMatches('ob02608 museros',terms));
 assert(context.tcSearchMatches('ob-026/08',terms));
 const entry=context.tcSearchIndex(terms,'2026-12-17','Replanteo');
 assert(context.tcSearchIndexMatches(entry,context.journalSearchWords('ob02608 17/12/26')));
 assert(!context.tcSearchIndexMatches(entry,context.journalSearchWords('7/12/26')));
}
