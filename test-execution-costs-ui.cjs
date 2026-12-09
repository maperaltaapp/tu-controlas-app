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
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',W='33333333-3333-4333-8333-333333333333',CO='44444444-4444-4444-8444-444444444444',CON='55555555-5555-4555-8555-555555555555',R='66666666-6666-4666-8666-666666666666',AS='77777777-7777-4777-8777-777777777777',T='88888888-8888-4888-8888-888888888888';
const report={id:R,user_id:A,work_id:W,report_date:'2026-11-10',updated_at:'2026-11-10T10:00:00Z',activities:[{activity_name:'Bomba',activity_id:null,contractor_id:CO,contractor_name:'Empresa QA',concept_id:CON,concept_name:'Bomba QA',concept_unit:'h',actual_quantity:2.5}]},assignment={id:AS,user_id:A,work_id:W,contractor_id:CO,concept_id:CON,concept_name:'Bomba QA',updated_at:'2026-11-01T10:00:00Z',economic_terms:[{id:T,mode:'unit',unit:'h',price:40.125,valid_from:'2026-11-01'}]};
let after=0;ctx.after=()=>{after++};ctx.readAll=async table=>table==='elite_daily_reports'?[report]:table==='elite_work_contractors'?[assignment]:[];
async function reset(){run("sessionEpoch++;session={access_token:'A',user:{id:'"+A+"'}};NATIVE_WORKS=[{id:'"+W+"',user_id:'"+A+"',name:'Obra QA'}];WORK_PLANS=[];nativeReady=true;mode='works';");await run("TCExecutionCosts.open('"+W+"',{onSaved:after})");get('costReportBody').querySelector('[data-cost-value]').onclick();get('costValueCovered').value='false';}
(async()=>{
 const api=require('./execution-costs.js'), orphan={...report,id:'orphan',report_date:'2026-11-08',activities:[]};
 const raw=[{id:'valuation',kind:'accrual',amount:40,valuation:{input:{report_id:orphan.id,activity_key:['m','Bomba',CO,CON],void:false},snapshot:{activity:'Bomba anterior'}}},{id:'void-valuation',kind:'accrual',valuation:{input:{report_id:'void-old',void:true}}}];
 const requested=[];
 const read=async(table,query,columns)=>{
  requested.push([table,query,columns]);
  if(table==='elite_daily_reports')return query.includes('id=in.')?[orphan]:[report];
  return table==='elite_work_contractors'?[assignment]:raw;
 };
 const sources=await api.valuationSources(W,A,read,()=>true);
 assert.deepEqual(sources.reports.map(r=>r.id),[R,'orphan']);
 assert.deepEqual(requested.filter(([table])=>table==='elite_daily_reports'),[
  ['elite_daily_reports','work_id=eq.'+W+'&activities=neq.[]&order=report_date.desc,id.asc','id,user_id,work_id,report_date,updated_at,activities'],
  ['elite_daily_reports','work_id=eq.'+W+'&id=in.(orphan)&order=report_date.desc,id.asc','id,user_id,work_id,report_date,updated_at,activities']
 ]);
 const rescue=api.valuationRows(sources.reports,sources.assignments,sources.raw).find(r=>r.orphan);
 assert.equal(rescue.report.id,orphan.id);assert.equal(rescue.prior.id,'valuation');
 const beforeCancel=requested.length;
 assert.equal(await api.valuationSources(W,A,read,()=>false),null);assert.equal(requested.length-beforeCancel,3,'Do not start orphan lookups after navigation');
 await reset();assert(get('costValueTotal').textContent.includes('40,125'),'Unit prices keep four decimal places');let calls=0;ctx.eliteRequest=async()=>{calls++;throw Error('Sin conexión')};get('costValueCovered').value='';await get('costValueForm').onsubmit({preventDefault(){}});assert.equal(calls,0);get('costValueCovered').value='true';await get('costValueForm').onsubmit({preventDefault(){}});assert.equal(calls,0,'Covering a cost requires choosing its source record');get('costValueCovered').value='false';
 const requestIds=[];ctx.eliteRequest=async(path,opts)=>{const body=JSON.parse(opts.body);requestIds.push(body.operation_id);throw Error('Sin conexión')};await get('costValueForm').onsubmit({preventDefault(){}});await get('costValueForm').onsubmit({preventDefault(){}});assert.equal(requestIds[0],requestIds[1],'Unchanged retries reuse their operation identity');assert(get('costValueError').textContent.includes('Sin conexión'));
 await reset();let release,payload;ctx.eliteRequest=(path,opts)=>{calls++;payload=JSON.parse(opts.body);return new Promise(r=>release=r)};const submit=get('costValueForm').onsubmit,pending=submit({preventDefault(){}}),before=calls;await submit({preventDefault(){}});assert.equal(calls,before,'Double-click does not send a second operation');
 run("sessionEpoch++;session={access_token:'B',user:{id:'"+B+"'}};closeTaskDialog();dialogForm('<div id=\"closeTask\"></div><p>Vista B</p>')");const next=get('taskDialog');release({id:payload.operation_id,user_id:A});await pending;assert.equal(get('taskDialog'),next);assert.equal(after,0,'A late response cannot refresh another account');await submit({preventDefault(){}});assert.equal(calls,before);
 assignment.economic_terms=[{...assignment.economic_terms[0],mode:'fixed',unit:null,price:1000}];report.activities[0].actual_quantity=null;
 await reset();assert.equal(get('costFixedPercent').disabled,false);get('costFixedPercent').value='40';get('costFixedPercent').oninput();assert(get('costValueTotal').textContent.includes('400,00'));
 let fixedCalls=0,fixedPayload;ctx.eliteRequest=async(path,options)=>{fixedCalls++;fixedPayload=JSON.parse(options.body);throw Error('Sin conexión')};
 await get('costValueForm').onsubmit({preventDefault(){}});assert.equal(fixedCalls,0,'Fixed price needs an approval reference');
 get('costValueNote').value='Hito aprobado en acta QA';await get('costValueForm').onsubmit({preventDefault(){}});assert.equal(fixedCalls,1);assert.equal(fixedPayload.fixed_percent,40);assert.equal(fixedPayload.reason,'Hito aprobado en acta QA');
 get('costFixedPercent').value='100.001';await get('costValueForm').onsubmit({preventDefault(){}});assert.equal(fixedCalls,1,'Out of range approval never reaches API');
 assignment.economic_terms[0].mode='unit';assignment.economic_terms[0].unit='h';report.activities[0].actual_quantity=2.5;await reset();get('costFixedPercent').value='100.001';ctx.eliteRequest=async()=>{throw Error('Sin conexión')};await get('costValueForm').onsubmit({preventDefault(){}});assert.equal(get('costFixedPercent').disabled,true,'An inactive fixed-price field stays disabled after a unit-rate retry');
 report.report_date='2026-11-12';assignment.unlinked_at='2026-11-11T23:30:00Z';
 await run("TCExecutionCosts.open('"+W+"',{onSaved:after})");
 const lastDay=get('costReportBody').querySelector('[data-cost-value]');
 assert.equal(lastDay.disabled,false,'The assignment can still be valued on its Madrid retirement date');
 lastDay.onclick();assert(get('costValueTotal').textContent.includes('2,5'));
 report.report_date='2026-11-13';await run("TCExecutionCosts.open('"+W+"',{onSaved:after})");
 assert.equal(get('costReportBody').querySelector('[data-cost-value]').disabled,true,'Valuation is unavailable from the next day');
 assignment.unlinked_at=null;
 report.report_date='2026-11-10';
 assignment.economic_terms=[{id:T,mode:'unit',unit:'h',price:40.125,valid_from:'2026-11-01'},
  {id:'future',mode:'unit',unit:'h',price:90,valid_from:'2026-12-01'}];
 const historic={id:'old-valuation',kind:'accrual',amount:100.31,entry_date:report.report_date,valuation:{
  input:{report_id:R,activity_key:['m','Bomba',CO,CON],assignment_id:AS,terms_id:T,void:false,covered:false},
  snapshot:{unit:'h',quantity:2.5,price:40.125}}};
 const retained=JSON.stringify(historic);
 ctx.readAll=async table=>table==='elite_daily_reports'?[report]:table==='elite_work_contractors'?[assignment]:[historic];
 const assess=()=>run("TCExecutionCosts.open('"+W+"',{onSaved:after})");
 const warning=()=>get('costReportBody').textContent.includes('El parte o la tarifa cambió');
 await assess();assert.equal(warning(),false,'A tariff effective after the report does not invalidate its historic valuation');
 assignment.activity_id='new-gantt-activity';
 await assess();
 assert.equal(warning(),false,'Linking the same contract to a new Gantt activity is not a change to the saved historical report or rate');
 assert.match(get('costReportBody').textContent,/Asignación vinculada al Gantt/);
 assert(get('costReportBody').textContent.includes('100,31'));
 assert.equal(get('costReportBody').querySelector('[data-cost-value]').disabled,true,'An old report without that activity cannot create another valuation');
 assert(get('costReportBody').querySelector('[data-cost-void]'),'The recorded valuation can still be cancelled explicitly');
 report.activities[0].actual_quantity=3;
 await assess();assert.equal(warning(),true,'A real quantity correction still needs review after linking');
 report.activities[0].actual_quantity=2.5;
 assignment.economic_terms.push({id:'revised',mode:'unit',unit:'h',price:48,valid_from:'2026-11-09'});
 await assess();assert.equal(warning(),true,'A rate actually effective on the old report day still triggers review');
 assignment.economic_terms.pop();
 report.activities[0].concept_unit='día';
 await assess();
 assert.equal(warning(),true,'Changing only the unit must flag the prior valuation for review');
 assert(get('costReportBody').textContent.includes('100,31'),'Keep the recorded value visible');
 assert.equal(get('costReportBody').querySelector('[data-cost-value]').disabled,true,'An incompatible tariff must not be used to replace it');
 assert.equal(JSON.stringify(historic),retained,'Review never changes the frozen valuation');
 console.log('PASS: report-cost UI preserves price precision and retry IDs, requires an explicit coverage choice/source, rejects duplicates and ignores stale-account callbacks.');
})().catch(e=>{console.error(e);process.exit(1)});
