const fs=require('node:fs');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
const els=new Map(), listeners=new Map();
function el(id){if(!els.has(id))els.set(id,{id,innerHTML:'',textContent:'',value:'',hidden:false,disabled:false,style:{},classList:{add(){},remove(){},toggle(){}},setAttribute(){},getAttribute(){return null},querySelector(){return el(id+'-child')},querySelectorAll(){return []},addEventListener(){},append(){},appendChild(){},insertAdjacentHTML(){},remove(){},focus(){},showModal(){},close(){}});return els.get(id)}
const ctx=vm.createContext({console,Date,Map,URL,URLSearchParams,crypto:require('node:crypto'),MutationObserver:class{observe(){}},localStorage:{getItem(){return null},setItem(){},removeItem(){}},document:{getElementById:el,querySelectorAll(){return []},querySelector(){return null},createElement(){return el('created')},body:{append(){},appendChild(){}}},window:{isSecureContext:true},navigator:{},location:{search:'',pathname:'/'},history:{replaceState(){}}});
ctx.window=ctx;ctx.addEventListener=(type,fn)=>listeners.set(type,fn);
for(const file of ['work-calendar.js','shared-holidays.js','planning-engine.js','planning-hierarchy.js'])vm.runInContext(fs.readFileSync(__dirname+'/'+file,'utf8'),ctx);
vm.runInContext(script,ctx);
vm.runInContext("NATIVE_WORKS=[{id:'w',name:'Obra'}];OWN_TASKS=[{id:'a',title:'Normal',work_id:'w',stage:'General',due_at:'2026-12-14T12:00:00Z'},{id:'b',title:'Gantt',work_id:'w',stage:'Gantt',due_at:'2026-12-14T12:00:00Z'}];CHECKLIST_ITEMS=[];",ctx);
const cards=vm.runInContext('homeCards()',ctx);
assert.deepEqual(Array.from(cards,c=>c.id),['a']);
assert.deepEqual(Array.from(vm.runInContext('HOME_GROUPS',ctx),g=>g[0]),['today','overdue','future','undated']);
assert.deepEqual(Array.from(vm.runInContext('TASK_JUMPS',ctx),g=>g[0]),['today','overdue','future']);
const gantt=fs.readFileSync(__dirname+'/gantt-workbench.js','utf8');
assert.match(gantt,/homeCards=function\(\)\{return baseHomeCards\(\)\.filter\(card=>card\.stage!=='Gantt'&&!card\.ganttReference\)\}/);
assert.doesNotMatch(gantt,/const projected=\[\]/);
console.log('PASS: Gantt activities remain in Gantt and are absent from task lists and shortcuts.');
vm.runInContext(`
session={user:{id:'qa'}};
const prefStore=new Map();
localStorage={getItem:k=>prefStore.get(k),setItem:(k,v)=>prefStore.set(k,v)};
tcCalendarForWork=()=>({weekdays:[1,2,3,4,5],exceptions:[{date:'2026-12-25',working:false}]});
const fixtureRow={id:'r',name:'Montaje',start:'2026-12-30'};
WORK_PLANS=[{work_id:'w',phases:[fixtureRow,fixtureRow]}];
`,ctx);
const check=code=>vm.runInContext(code,ctx);
assert.equal(check("startNotices('2026-12-21').length"),0);
assert.equal(check("startNotices('2026-12-22').length"),1);
assert.equal(check("startNotices('2026-12-22')[0].priority"),'high');
assert.equal(check("localStorage.setItem(startNoticeKey('w'),'off');startNotices('2026-12-22').length"),0);
assert.equal(check("session.user.id='b';startMuted('w')"),false);
assert.equal(check("session.user.id='qa';localStorage.setItem(startNoticeKey('w'),'on');startNotices('2026-12-22').length"),1);
assert.equal(check("fixtureRow.start='2026-12-31';startNotices('2026-12-22').length"),0);

// Only one notice across works, using the work calendar and scoped to one occurrence.
check(`
NATIVE_WORKS.push({id:'other',name:'Otra obra'});
const nextRow={id:'n',name:'Instalaciones',start:'2026-12-30'};
WORK_PLANS.push({work_id:'other',phases:[
 {id:'group',name:'Fase',start:'2026-12-22',is_group:true},
 {id:'milestone',name:'Hito',start:'2026-12-22',milestone:true},
 {id:'done',start:'2026-12-22',activity_status:'done'},
 {id:'doing',start:'2026-12-22',activity_status:'doing'},
 {id:'observed',start:'2026-12-22',observations:[{date:'2026-12-22',percent:5}]},
 nextRow
]});
fixtureRow.start='2026-12-29';
`);
assert.equal(check("startNotices('2026-12-22').length"),1);
assert.equal(check("startNotices('2026-12-22')[0].activity"),'r');
assert.equal(check("homeGroup(startNotices('2026-12-22')[0],'2026-12-22')"),'future');
assert.match(check("homeRow(startNotices('2026-12-22')[0])"),/class="home-row home-start-row urgent-today"/);
assert.match(check("homeRow(startNotices('2026-12-22')[0])"),/data-work="w" data-activity="r" data-start="2026-12-29" aria-label="Quitar aviso: Inicio de Montaje"/);
assert.doesNotMatch(check("homeRow(startNotices('2026-12-22')[0])"),/toggleTaskComplete|Silenciar esta obra/);
check(`
let renderedAfterDismiss=0;
const originalRender=renderTaskResults;
const originalMadridDay=madridDay;
madridDay=()=> '2026-12-22';
renderTaskResults=()=>renderedAfterDismiss++;
const beforeDismiss=JSON.stringify(WORK_PLANS);
dismissStartNotice({dataset:{work:'w',activity:'r',start:'2026-12-28'},closest:()=>null});
`);
assert.equal(check("renderedAfterDismiss"),0);
check("dismissStartNotice({dataset:{work:'w',activity:'r',start:'2026-12-29'},closest:()=>null})");
assert.equal(check("renderedAfterDismiss"),1);
assert.equal(check("beforeDismiss===JSON.stringify(WORK_PLANS)"),true);
assert.equal(check("startMuted('w')"),false);
assert.equal(check("startNotices('2026-12-22')[0].activity"),'n');
assert.equal(check("session.user.id='b';startNotices('2026-12-22')[0].activity"),'r');
assert.equal(check("session.user.id='qa';fixtureRow.start='2026-12-28';startNotices('2026-12-22')[0].activity"),'r');
check("renderTaskResults=originalRender;madridDay=originalMadridDay");
console.log('PASS: shows only the next unstarted activity, dismisses one occurrence and preserves the plan.');

const storage=key=>listeners.get('storage')({key,storageArea:ctx.localStorage});
check("mode='tasks';let noticeRenders=0;renderTaskResults=()=>noticeRenders++;");
storage('tc-start:another-account:w');
storage('tc-start:qa:another-work');
storage('another-setting');
listeners.get('storage')({key:'tc-start:qa:w',storageArea:{}});
assert.equal(check('noticeRenders'),0);
storage('tc-start:qa:w');
assert.equal(check('noticeRenders'),1);
storage('tc-start-dismiss:other-account:w:r');
storage('tc-start-dismiss:qa:other-work:r');
assert.equal(check('noticeRenders'),1);
storage('tc-start-dismiss:qa:w:r');
assert.equal(check('noticeRenders'),2);
check("mode='calendar'");
storage('tc-start:qa:w');
assert.equal(check('noticeRenders'),2);
console.log('PASS: update the visible list on same-account, same-work notice changes from a different tab only.');
