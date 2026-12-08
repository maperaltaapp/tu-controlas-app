const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync(__dirname+'/gantt-workbench.js','utf8');
const css=fs.readFileSync(__dirname+'/gantt-workbench.css','utf8');
const pure={Date,structuredClone};
vm.runInNewContext(source,pure,{filename:'gantt-workbench.js'});
const api=pure.TCGantt;
const works=[{id:'work-a'},{id:'work-b'}];

// TC-045: a new user never inherits the old user's selected Gantt.
assert.equal(api.chooseGanttWork(works,'work-a','work-b',true).id,'work-a');
assert.equal(api.chooseGanttWork(works,'work-a','work-b',false).id,'work-b');
assert.equal(api.chooseGanttWork(works,'old-customer','not-found',false).id,'work-a');
assert.equal(api.chooseGanttWork([], 'work-a','work-b',true),null);
assert.match(source,/preferenceOwner===owner\(\)\)/);

// Match the prior calculation, including unfinished chains and legacy lag.
function oldCritical(rows,day){
 const final=rows.filter(p=>!p.is_group&&!rows.some(q=>q.parent_id===p.id)),seen=new Set(),order=[];
 while(order.length<final.length){
  const next=final.filter(p=>!seen.has(p.id)&&(p.depends_on||[]).every(id=>seen.has(id)));
  if(!next.length)break;
  for(const p of next){seen.add(p.id);order.push(p);}
 }
 const latest=new Map(),output=new Map(),finish=Math.max(0,...final.map(p=>day(p.end)));
 for(const p of order.reverse()){
  const following=final.filter(q=>q.depends_on?.includes(p.id));
  const tail=following.length?Math.min(...following.map(q=>{
   const predecessors=(q.depends_on||[]).map(id=>rows.find(r=>r.id===id)).filter(Boolean);
   const lag=q.lag_days??(predecessors.length?Math.max(0,day(q.start)-Math.max(...predecessors.map(r=>day(r.end)))-1):0);
   return latest.get(q.id)-1-lag;
  })):finish;
  const start=tail-(day(p.end)-day(p.start));
  latest.set(p.id,start);output.set(p.id,Math.max(0,start-day(p.start)));
 }
 return output;
}
function generatedPlan(length,seed=1){
 const rows=Array.from({length},(_,i)=>({id:'a'+i,start:i+100,end:i+100+(i%3),depends_on:i?[('a'+(i-1)),...(i>2&&i%7===0?['a'+(i-3)]:[])]:[],...(i%3===0?{lag_days:i%5-2}:{})}));
 for(let i=length-1;i>0;i--){seed=(seed*1664525+1013904223)>>>0;const j=seed%(i+1);[rows[i],rows[j]]=[rows[j],rows[i]];}
 return rows;
}
for(let seed=1;seed<=15;seed++){
 const rows=generatedPlan(55,seed),orig=JSON.stringify(rows);
 if(seed%3===0)rows.push({id:'group',is_group:true,start:999,end:999,depends_on:[]});
 if(seed%5===0)rows.push({id:'missing',start:100,end:102,depends_on:['a0','not-found']});
 assert.deepEqual(Array.from(api.criticalFloat(rows,Number),pair=>Array.from(pair)),Array.from(oldCritical(rows,Number)));
 assert.equal(JSON.stringify(rows.slice(0,55)),orig);
}
const branches=[
 {id:'root-a',start:100,end:102,depends_on:[]},
 {id:'x',start:103,end:104,depends_on:['root-a']},
 {id:'container',start:100,end:110,is_group:true},
 {id:'root-b',parent_id:'container',start:101,end:102,depends_on:[]},
 {id:'merge',start:105,end:109,depends_on:['x','root-b'],lag_days:-1},
 {id:'cycle1',start:100,end:105,depends_on:['cycle2','root-a']},
 {id:'cycle2',start:105,end:110,depends_on:['cycle1']}
];
assert.deepEqual(Array.from(api.criticalFloat(branches,Number),pair=>Array.from(pair)),Array.from(oldCritical(branches,Number)));
const dense=generatedPlan(850),counter={reads:0};
const optimized=api.criticalFloat(dense,n=>{counter.reads++;return n});
assert.equal(optimized.size,850);
assert(counter.reads<=1700,'each leaf date should be converted once');
assert.deepEqual(Array.from(optimized,pair=>Array.from(pair)),Array.from(oldCritical(dense,Number)));

// TC-012: weekly ticks start on Monday in UTC and cannot overlap 72px labels.
const day=str=>Math.floor(Date.parse(str+'T00:00:00Z')/86400000);
const date=n=>new Date(n*86400000).toISOString().slice(0,10);
for(const px of [2,4,12,30]){
 const ticks=api.ticks(day('2026-11-18'),day('2027-03-18'),px,'week',date,day);
 assert(ticks.length>=2);
 assert(ticks.every(t=>new Date(date(t)+'T00:00:00Z').getUTCDay()===1));
 assert(ticks.every(t=>t>=day('2026-11-18')));
 assert(ticks.slice(1).every((t,i)=>(t-ticks[i])*px>=72));
}
const monthly=api.ticks(day('2026-10-18'),day('2027-10-18'),4,'month',date,day);
assert(monthly.every(t=>date(t).endsWith('-01')));
assert.match(source,/timeZone:'UTC'/);

// TC-049: the selected row is an actual activity, accessible from keyboard.
assert.match(source,/role="row" tabindex="0" aria-label="\$\{esc\(p.name\)\}"/);
assert.match(source,/if\(!item\|\|!row\)\{clearSelection\(\);return\}/);
assert.match(source,/\['Enter',' '\]\.includes\(e\.key\)/);

// TC-011: releasing a different finger must not apply the first finger's drag;
// stale owner, work, revision or draft also block a save.
assert.match(source,/if\(drag&&e.pointerId!==drag.pointer\)return/);
assert.match(source,/d\.epoch!==sessionEpoch\|\|d\.owner!==owner\(\)\|\|d\.work!==G2\.work\|\|d\.revision!==planOf\(G2\.work\)\.revision/);
assert.match(source,/G2\.busy\|\|G2\.draft\)return;const rows=gHydrate\(gRows\(\)\),next=reorder/);

// TC-051: planning stays compact; registered companies are shown in execution view.
const execution=fs.readFileSync(__dirname+'/gantt-version-ui.js','utf8');
assert.doesNotMatch(source,/<small class="g-contractor"/);
assert.doesNotMatch(source,/class="tc-row-progress"/);
assert.ok(execution.includes("CONTRACTORS.find(c=>c.id===row.contractor_id)"));
assert.match(execution,/record.work_id===work&&record.activity_id&&!record.unlinked_at/);
assert.match(execution,/tcGanttActivityResources/);
assert.ok(execution.includes('Avances y Subcontratas'));

// TC-050: exercise deletion without server calls using an isolated sandbox.
const start=source.indexOf('async function removeSelected(){'),end=source.indexOf('\n// One transactional endpoint',start);
assert(start>=0&&end>start);
const deletionSource=source.slice(start,end);
const rows=[
 {id:'activity-1',name:'Excavación de prueba',task_id:'local-task',observations:[{date:'2026-11-01',percent:10}]},
 {id:'successor',name:'Hormigonado',depends_on:[],dependency_links:[{id:'activity-1'}]}
];
let owner='A',writes=0,cleared=0,notice='',confirmation='',confirmAllowed=true;
const sandbox={
 G2:{work:'work-a',selected:'activity-1',busy:false,draft:null},sessionEpoch:1,
 owner:()=>owner,selected:()=>rows.find(x=>x.id===sandbox.G2.selected),
 gRows:()=>rows,planOf:()=>({revision:3}),subtree:(_r,id)=>new Set([id]),
 gHydrate:structuredClone,removal:(r,id)=>r.filter(x=>x.id!==id),
 ElitePlanning:{derive:x=>x,validate:()=>{}},
 gMessage:msg=>{notice=msg},confirm:text=>{confirmation=text;return confirmAllowed},
 gCommit:async()=>{writes++;return true},
 clearSelection:()=>{cleared++;sandbox.G2.selected=null}
};
vm.createContext(sandbox);
vm.runInContext(deletionSource,sandbox);
(async()=>{
 confirmAllowed=false;await sandbox.removeSelected();
 assert.equal(writes,0,'Cancel must never save');
 confirmAllowed=true;sandbox.G2.draft=[{id:'unsaved'}];
 await sandbox.removeSelected();assert.equal(writes,0);
 assert.match(notice,/cambios pendientes/);
 sandbox.G2.draft=null;
 let release,entered;
 const started=new Promise(resolve=>entered=resolve);
 sandbox.gCommit=async()=>{writes++;entered();await new Promise(resolve=>release=resolve);return true};
 const pending=sandbox.removeSelected();
 await started;owner='B';sandbox.sessionEpoch=2;release();
 await pending;assert.equal(cleared,0,'Late delete success must not change another session');
 assert.match(confirmation,/perderán su dependencia/,'Warn about modern dependency_links too');
 assert.match(confirmation,/avance registrado/);
 assert.match(confirmation,/tarea vinculada se archivará/);
 owner='A';sandbox.sessionEpoch=1;sandbox.G2.selected='activity-1';
 sandbox.gCommit=async()=>{writes++;return true};
 await sandbox.removeSelected();assert.equal(cleared,1,'Successful same-session deletion clears selection');
 sandbox.G2.selected='activity-1';sandbox.G2.work='work-a';
 sandbox.confirm=()=>{sandbox.G2.work='work-b';return true};
 const before=writes;await sandbox.removeSelected();
 assert.equal(writes,before,'Work switched during confirmation: do not write');
 console.log('PASS: six Gantt improvements - isolated work preference, weekly dates, keyboard selection, drag guard, contractor rows, safe deletion');
})().catch(err=>{console.error(err);process.exitCode=1});
