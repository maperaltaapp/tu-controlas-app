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
const run=s=>vm.runInContext(s,ctx),get=id=>document.getElementById(id);

const A='11111111-1111-4111-8111-111111111111',W='33333333-3333-4333-8333-333333333333';
const company={id:'company',name:'Empresa actual',catalog:[{id:'pump',name:'Bomba actual',unit:'h',active:true}]};
const source={id:'source',work_id:W,user_id:A,report_date:'2026-11-09',format_version:2,activities:[{activity_id:'leaf',activity_name:'Nombre antiguo',progress_pct:80,workers:4,machines:2,observations:'Observación vieja',contractor_id:'company',contractor_name:'Nombre viejo',concept_id:'pump',concept_name:'Recurso viejo',concept_unit:'h',actual_quantity:8},{activity_id:'removed',activity_name:'Actividad retirada',progress_pct:20,contractor_id:'archived',concept_id:'old'}]};
const plan={work_id:W,phases:[{id:'leaf',name:'Actividad actual',start:'2026-11-01',end:'2026-11-12',observations:[{date:'2026-11-09',percent:80}]}]};
let reports=[source,{...source,id:'foreign',work_id:'other',report_date:'2026-11-10'},{...source,id:'future',report_date:'2026-11-12'},{...source,id:'legacy',report_date:'2026-11-10',format_version:1}],calls=0;
ctx.readAll=async table=>table==='elite_daily_reports'?reports:[plan];
const priorReads=[];
ctx.eliteRequest=async(url,options)=>{
 if(options?.method==='POST'){calls++;throw Error('No debe escribir')}
 const q=new URL(url,'http://qa.invalid').searchParams;priorReads.push(q);
 const day=q.get('report_date').slice(3);
 return reports.filter(r=>r.work_id===W&&r.report_date<day&&r.format_version===2&&r.activities.length).sort((a,b)=>b.report_date.localeCompare(a.report_date)).slice(0,1);
};
run(`session={access_token:'A',user:{id:'${A}'}};sessionEpoch++;nativeReady=true;NATIVE_WORKS=[{id:'${W}',name:'Obra QA'}];CONTRACTORS=[];WORK_CONTRACTORS=[];`);ctx.CONTRACTORS_INPUT=[company];run('CONTRACTORS=CONTRACTORS_INPUT');
const click=()=>get('dailyCopyLast').onclick();
(async()=>{
 await run(`editDailyReport(null,'${W}','2026-11-11')`);
 assert.equal(priorReads[0].get('limit'),'1');assert.equal(priorReads[0].get('report_date'),'lt.2026-11-11');
 const first=run('followDraft.id');assert(get('dailyCopyLast').textContent.includes('09/11/2026'),'Only the last earlier structured report of this work is offered');
 click();const rows=JSON.parse(run('JSON.stringify(followDraft.activities)'));
 assert.equal(run('followDraft.id'),first);assert.equal(rows[0].activity_name,'Actividad actual');assert.equal(rows[0].progress_pct,'');assert.equal(rows[0].workers,0);assert.equal(rows[0].machines,0);assert.equal(rows[0].observations,'');assert.equal(rows[0].actual_quantity,null);assert.equal(rows[0].concept_name,'Bomba actual');assert.equal(rows[1].activity_id,null);assert.equal(rows[1].contractor_id,undefined);assert.equal(source.activities[0].actual_quantity,8);assert.equal(calls,0);
 assert(get('dailyForm').textContent.includes('sin ejecución ni costes'));
 get('daNote0').value='Borrador nuevo';ctx.confirm=()=>false;click();assert.equal(get('daNote0').value,'Borrador nuevo','Cancel preserves the form');
 const stale=get('dailyCopyLast').onclick;run("sessionEpoch++;session={access_token:'B',user:{id:'B'}}");stale();assert.equal(get('daNote0').value,'Borrador nuevo');assert.equal(calls,0);
 run(`sessionEpoch++;session={access_token:'A',user:{id:'${A}'}}`);
 reports=[source];const reads=[];
 ctx.readAll=async (table,query)=>{if(table==='elite_daily_reports'){reads.push(query);return reports}return [plan]};
 await run("editDailyReport('source')");
 assert.equal(get('dailyCopyLast'),null,'Saved reports cannot be replaced by copying');
 assert.deepEqual(reads,['id=eq.source']);
 reports=[{...source,batch_id:'batch-ai'},{...source,id:'day-two',batch_id:'batch-ai',report_date:'2026-11-10'}];reads.length=0;
 await run("editDailyReport('source')");
 assert.equal(reads.length,2);
 assert.equal(reads[0],'id=eq.source');
 assert.match(reads[1],/work_id=eq\..+&batch_id=eq\.batch-ai/);
 assert.equal(run("DAILY_REPORTS.filter(r=>r.batch_id==='batch-ai').length"),2);

 console.log('PASS: last prior report scoped to work, current reusable resource identities, no execution/measurement/cost copy, independent draft ID, cancellation and stale account guards.');
})().catch(e=>{console.error(e);process.exit(1)});
