const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),crypto=require('node:crypto');
const html=fs.readFileSync(__dirname+'/index.html','utf8');const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const map=new Map();function el(id){if(!map.has(id))map.set(id,{id,innerHTML:'',textContent:'',value:'',disabled:false,style:{},attributes:{},parentElement:{insertAdjacentHTML(){}},classList:{add(){},remove(){},toggle(){}},setAttribute(name,value){this.attributes[name]=String(value)},getAttribute(name){return this.attributes[name]??null},querySelector(sel){return el(this.id+sel)},querySelectorAll(){return []},showModal(){},close(){},remove(){map.delete(this.id)},focus(){},addEventListener(){},append(){},appendChild(){},insertAdjacentHTML(){},getClientRects(){return [1]}});return map.get(id)}
const ctx=vm.createContext({console,Date,Map,URL,URLSearchParams,crypto,MutationObserver:class{observe(){}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},document:{getElementById:el,querySelectorAll(){return []},querySelector(){return null},createElement(){return el('taskDialog')},body:{appendChild(){},append(){}}},window:{isSecureContext:true},navigator:{},location:{search:'',pathname:'/'},history:{replaceState(){}},setTimeout,clearTimeout});
ctx.window=ctx;vm.runInContext(fs.readFileSync(__dirname+'/work-calendar.js','utf8'),ctx);vm.runInContext(fs.readFileSync(__dirname+'/shared-holidays.js','utf8'),ctx);ctx.structuredClone=structuredClone;vm.runInContext(fs.readFileSync(__dirname+'/planning-engine.js','utf8'),ctx);vm.runInContext(fs.readFileSync(__dirname+'/planning-hierarchy.js','utf8'),ctx);vm.runInContext(script,ctx);const run=s=>vm.runInContext(s,ctx);const t=(id,patch={})=>({id,title:'Revisar planos de prueba',category:'work',work_id:'w1',work_name:'Obra prueba',due_at:'2026-10-12T08:00:00Z',start_at:null,status:'pending',completed:false,priority:'normal',stage:'Preparación',labels:[],checklists:[],recurrence:'none',updated_at:'2026-10-12T07:00:00Z',...patch});

// Indexed boards must retain the exact legacy stages/cards, including undated control stages.
run(`{
 NATIVE_WORKS=[{id:'wa',stages:['Inicio','General','Inicio']},{id:'wb',archived_at:'2026-01-01'},{id:'wc'}];
 const fixture=[
  {id:'one',work_id:'wa',stage:'Inicio',title:'Uno'},
  {id:'hidden',work_id:'wa',stage:'Control',control_id:'x',title:'Oculta'},
  {id:'dated',work_id:'wa',control_id:'x',start_at:'2026-01-02',title:'Con fecha'},
  {id:'done',work_id:'wa',stage:'Cierre',deleted_at:'2026-01-03',completed:true,title:'Borrada'},
  {id:'old',work_id:'wb',title:'En archivo'},{id:'personal',work_id:null,category:'personal',title:'Personal'},
  {id:'other',work_id:'other',title:'Sin correspondencia'}
 ];
 const legacy=flag=>NATIVE_WORKS.filter(w=>flag||!w.archived_at).map(w=>({...w,lists:[...new Set([...(w.stages||[]),...fixture.filter(t=>t.work_id===w.id).map(t=>t.stage||'General')])].map(name=>({id:name,name})),cards:fixture.filter(t=>t.work_id===w.id&&(!t.control_id||t.due_at||t.start_at)).map(nativeCard)}));
 let visits=0;
 OWN_TASKS=fixture.map(t=>({...t,get work_id(){visits++;return t.work_id}}));
 globalThis.boardParity=[false,true].every(flag=>JSON.stringify(nativeBoards(flag))===JSON.stringify(legacy(flag)));
 visits=0;nativeBoards();
 // Each task is visited once for the index, plus once when a visible card copies its fields.
 globalThis.boardVisits=visits;
 globalThis.personalUntouched=ownBoards()[0].cards[0].id;
 OWN_TASKS[0]={...fixture[0],work_id:'wc'};
 globalThis.newCard=nativeBoards().find(b=>b.id==='wc').cards[0].id;
}`);
assert.equal(ctx.boardParity,true);assert.equal(ctx.boardVisits,10);
assert.equal(ctx.personalUntouched,'personal');assert.equal(ctx.newCard,'one');
ctx.structuredClone=structuredClone;el('taskResults').prepend=node=>{el('taskResults').innerHTML=node.textContent+el('taskResults').innerHTML};run("session={access_token:'fixture',user:{id:'owner'}};nativeReady=true;NATIVE_WORKS=[{id:'w1',name:'Obra A'},{id:'w2',name:'Obra B'}];OWN_TASKS=['a','b','c'].map((id,i)=>({id,user_id:'owner',work_id:i===2?'w2':'w1',category:'work',title:id.toUpperCase(),due_at:null,stage:'General',status:'pending',completed:false,updated_at:'stamp'}));persisted=[];readAll=async()=>persisted;load=async()=>{};taskWork='w1';taskSource='all';taskFilter='all';taskPriority='all';taskQuery='Obra A';mode='tasks'");vm.runInContext(fs.readFileSync(__dirname+'/task-order.js','utf8'),ctx);
(async()=>{await run('load()');run("OWN_TASKS.forEach(t=>t.due_at=madridDay()+'T12:00:00Z');tasks()");assert(!el('taskResults').innerHTML.includes('task-order-handle'));
assert.equal(run("sortHomeCards([{priority:'low',name:'A'},{priority:'normal',name:'B'},{priority:'urgent',name:'C'}],'today').map(c=>c.name).join('')"),'CBA');
for(const group of ['overdue','future'])assert.equal(run("sortHomeCards([{priority:'low',name:'A',due_at:'2026-01-01'},{priority:'normal',name:'B',due_at:'2026-01-02'},{priority:'high',name:'C',due_at:'2026-01-03'}],'"+group+"').map(c=>c.name).join('')"),'CAB');
run("OWN_TASKS.forEach(t=>t.due_at=null);tasks()");assert(el('taskResults').innerHTML.includes('task-order-handle'));assert(!el('taskResults').innerHTML.includes('data-task-order="task:c"'));const before=run('JSON.stringify(OWN_TASKS)');run("eliteRequest=async(path,options)=>{const data=JSON.parse(options.body);lastPayload=data;persisted=[{group_key:data.target_group,revision:1,items:data.new_order}];return persisted}");assert.equal(await run("tcMoveTask('task:b','task:a',false)"),true);assert.equal(run('JSON.stringify(lastPayload.new_order)'),JSON.stringify(['task:b','task:a','task:c']));assert.equal(run('JSON.stringify(OWN_TASKS)'),before);assert(el('taskResults').innerHTML.indexOf('data-task-order="task:b"')<el('taskResults').innerHTML.indexOf('data-task-order="task:a"'));
run("eliteRequest=async()=>{throw Error('Conflicto de revisión')}");assert.equal(await run("tcMoveTask('task:a','task:b',false)"),false);assert(el('taskResults').innerHTML.includes('Conflicto de revisión'));assert(el('taskResults').innerHTML.indexOf('data-task-order="task:b"')<el('taskResults').innerHTML.indexOf('data-task-order="task:a"'));
let oldResolve,notify;ctx.oldGate=new Promise(r=>oldResolve=r);const started=new Promise(r=>notify=r);ctx.notify=notify;run('readAll=async()=>{notify();return oldGate}');const oldLoad=run('load()');await started;run("readAll=async()=>persisted;eliteRequest=async(path,options)=>{const data=JSON.parse(options.body);persisted=[{group_key:data.target_group,revision:2,items:data.new_order}];return persisted}");assert.equal(await run("tcMoveTask('task:a','task:b',false)"),true);oldResolve([{group_key:'undated',revision:1,items:['task:b','task:a','task:c']}]);await oldLoad;assert(el('taskResults').innerHTML.indexOf('data-task-order="task:a"')<el('taskResults').innerHTML.indexOf('data-task-order="task:b"'));
let release;ctx.gate=new Promise(r=>release=r);run('eliteRequest=()=>gate;readAll=async()=>{throw Error("No late read expected")}');const pending=run("tcMoveTask('task:b','task:a',false)");run("sessionEpoch++;tcClearOperationalState();OWN_TASKS=[]");release({});assert.equal(await pending,false);assert.equal(run('OWN_TASKS.length'),0);run("persisted=[];readAll=async()=>persisted;OWN_TASKS=[{id:'new',work_id:'w1',title:'Nueva cuenta',stage:'General',status:'pending'}];nativeReady=true");await run('load()');run('tasks()');assert(!el('taskResults').innerHTML.includes('task:b'));
console.log('PASS: task ordering through filters, verified server readback, no source mutation, failure rollback and logout isolation.');})().catch(e=>{console.error(e);process.exitCode=1});
