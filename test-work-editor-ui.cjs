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
ctx.readAll=async()=>[];
const run=s=>vm.runInContext(s,ctx),get=id=>document.getElementById(id);
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',work='33333333-3333-4333-8333-333333333333';
function reset(){ctx.fixture={id:work,user_id:A,name:'Obra de prueba',description:'Original',updated_at:'v1',start_date:'2026-10-10',end_date:'2026-11-20',execution_state:'execution',stages:[],workspace_layout:{}};run("sessionEpoch++;session={access_token:'fixture',user:{id:'"+A+"'}};nativeReady=true;NATIVE_WORKS=[fixture];OWN_TASKS=[];WORK_PLANS=[];mode='works';workDetailId=null;$('content').innerHTML=workHeader(fixture);");}
function changeAccount(){run("sessionEpoch++;session={access_token:'otra',user:{id:'"+B+"'}};NATIVE_WORKS=[{...fixture,user_id:'"+B+"',name:'Obra de B'}]")}
const tick=()=>new Promise(resolve=>setTimeout(resolve,0));
const saleRow={id:'44444444-4444-4444-8444-444444444444',user_id:A,work_id:work,kind:'contract',activity_id:null,entry_date:'2000-01-01',amount:'118000.00',source_name:'Entrada manual'};
function result(body){return {work:{...ctx.fixture,id:body.target_work,user_id:A,name:body.work_fields.name,execution_state:body.work_fields.state,start_date:body.work_fields.start_date,end_date:body.work_fields.end_date,updated_at:'v2',workspace_layout:{work_details:{number:body.work_fields.number,location:body.work_fields.location}}},sale_total:body.sale_total};}
(async()=>{
 reset();
 run("NATIVE_WORKS=[fixture,{...fixture,id:'study-fixture',name:'Estudio QA',execution_state:'studies'}];works()");
 const visibleStates=()=>[...document.querySelectorAll('#portfolioRows [data-work-state]:not([hidden])')].map(e=>e.dataset.workState);
 assert.deepEqual(visibleStates(),['execution','studies']);
 run("moveWorkStateGroup('execution',1)");
 assert.deepEqual(visibleStates(),['studies','execution'],'one move skips the two hidden groups');
 assert.deepEqual(Array.from(run('workStateOrder()')),['studies','planning','closing','execution'],'empty states retain their positions');
 assert(document.querySelector('[data-state-move="execution:1"]').hasAttribute('disabled'));
 assert.deepEqual(Array.from(run('NATIVE_WORKS.map(w=>w.execution_state)')),['execution','studies'],'moving headings never changes works');
 storage.clear();
 reset();
 run("fixture.name='Obra Ñandú';fixture.workspace_layout={work_details:{location:'València',number:'0037',address:'Calle del Mar 1'}};works()");
 const findWork=value=>{get('portfolioQuery').value=value;get('portfolioQuery').oninput();return !!document.querySelector('#portfolioRows .tc-work-name')};
 assert.equal(findWork('nandu valencia 0037'),true);
 assert.equal(findWork('10/10/26'),true);
 assert.equal(findWork('mar 1'),true);
 assert.equal(findWork('mar 9'),false);
 run("fixture.workspace_layout.work_details.location='Castellón';works()");
 assert.equal(findWork('valencia'),false);
 assert.equal(findWork('castellon'),true);

 reset();
 run(`WORK_PLANS=[{work_id:'${work}',phases:[{id:'p1',weight:60,observations:[{date:'2026-10-10',percent:57}]},{id:'p2',weight:40,observations:[]}]}];portfolioQuery='';works()`);
 const progress=()=>document.querySelector('.tc-work-progress');
 assert.equal(progress().textContent,'34,2 % parcial','The list must show exactly the same confirmed partial value as Control de Avance');
 assert.equal(Number(progress().querySelector('progress').getAttribute('value')),34.2);
 run('WORK_PLANS[0].phases[1].observations=[{date:"2026-10-10",percent:20}];works()');
 assert.equal(progress().textContent,'42,2 %','Complete advances are not marked as partial');
 run('WORK_PLANS[0].phases.forEach(row=>row.observations=[]);works()');
 assert.equal(progress().textContent,'Sin mediciones');
 assert.equal(progress().querySelector('progress'),null);
 reset();ctx.readAll=async()=>[saleRow];ctx.load=async()=>{};run(`openWorkForm('${work}')`);await tick();
 assert.equal(get('workSale').value,'118000');assert.equal(get('workSave').disabled,false);
 for(const field of ['workAddress','workDocumentURL','workStages','workChat','workDescription'])assert.equal(get(field),null);
 get('workName').value='Nombre editado';get('workSale').value='120000';let body,calls=0;
 ctx.eliteRequest=async(path,opts)=>{calls++;assert.equal(path,'/rest/v1/rpc/tc_save_work_editor');body=JSON.parse(opts.body);return result(body)};
 await get('workForm').onsubmit({preventDefault(){}});
 assert.equal(calls,1);assert.equal(body.sale_total,120000);assert.equal(body.expected_work,'v1');assert.equal(body.expected_sale_rows[0].id,saleRow.id);
 assert.deepEqual(Object.keys(body.work_fields).sort(),['end_date','location','name','number','start_date','state']);assert.equal(get('workForm'),null);
 reset();ctx.readAll=async()=>[{...saleRow,source_name:'Contrato.pdf'}];run(`openWorkForm('${work}')`);await tick();assert.equal(get('workSale').readOnly,true);
 ctx.eliteRequest=async(_path,opts)=>{const b=JSON.parse(opts.body);assert.equal(b.sale_total,null);return {...result(b),sale_total:118000}};await get('workForm').onsubmit({preventDefault(){}});assert.equal(get('workForm'),null);
 reset();let first=true;ctx.readAll=async()=>{if(first)throw Error('Fallo QA');return []};run(`openWorkForm('${work}')`);await tick();
 get('workName').value='Borrador conservado';assert.equal(get('workSave').disabled,true);assert.equal(get('workPriceRetry').hidden,false);
 first=false;get('workPriceRetry').onclick();await tick();assert.equal(get('workName').value,'Borrador conservado');assert.equal(get('workSave').disabled,false);
 // No account A read may fill a newer account B form.
 reset();let release;ctx.readAll=()=>new Promise(resolve=>release=resolve);run(`openWorkForm('${work}')`);changeAccount();run('openWorkForm()');const next=get('taskDialog');release([saleRow]);await tick();
 assert.equal(get('taskDialog'),next);assert.equal(get('workSale').value,'');assert.equal(get('workSave').disabled,false);
 // The old A form is inert after a session change, even before a request starts.
 reset();ctx.readAll=async()=>[];run(`openWorkForm('${work}')`);await tick();const old=get('workForm');changeAccount();calls=0;ctx.eliteRequest=async()=>{calls++;return {}};await old.onsubmit({preventDefault(){}});assert.equal(calls,0);
 // A late A save does not close or populate a B dialog.
 reset();ctx.readAll=async()=>[];run(`openWorkForm('${work}')`);await tick();let pendingBody;
 ctx.eliteRequest=async(_p,opts)=>{pendingBody=JSON.parse(opts.body);return new Promise(resolve=>release=resolve)};
 const saving=get('workForm').onsubmit({preventDefault(){}});changeAccount();run('openWorkForm()');const latest=get('taskDialog');release(result(pendingBody));await saving;assert.equal(get('taskDialog'),latest);assert.equal(run('NATIVE_WORKS[0].user_id'),B);
 reset();ctx.readAll=async()=>[saleRow];run(`openWorkForm('${work}')`);await tick();get('workSale').value='';calls=0;ctx.eliteRequest=async()=>{calls++;return {}};
 await get('workForm').onsubmit({preventDefault(){}});assert.equal(calls,0);assert.match(get('ownFormStatus').textContent,/conservará/);
 reset();run('openWorkForm()');get('workName').value='Cero explícito';get('workSale').value='0';ctx.eliteRequest=async(_p,opts)=>{body=JSON.parse(opts.body);return result(body)};
 await get('workForm').onsubmit({preventDefault(){}});assert.equal(body.sale_total,0);assert.equal(body.expected_work,null);assert.deepEqual(body.expected_sale_rows,[]);
 // Lost create response: confirm the stable work and explicit zero without repeating the write.
 reset();let landed,reads=[];
 ctx.readAll=async (table,query)=>{if(!['elite_works','elite_work_economic_entries'].includes(table))return [];reads.push([table,query]);return table==='elite_works'?[landed.work]:[{...saleRow,work_id:landed.work.id,amount:0}]};
 ctx.eliteRequest=async(_p,opts)=>{calls++;landed=result(JSON.parse(opts.body));throw new TypeError('Corte de red')};
 run('openWorkForm()');get('workName').value='Nueva obra sin segunda escritura';get('workSale').value='0';calls=0;
 await get('workForm').onsubmit({preventDefault(){}});
 assert.equal(calls,1);assert.equal(get('workForm'),null);
 assert.equal(reads[0][1],'id=eq.'+landed.work.id);assert(reads[1][1].includes('work_id=eq.'+landed.work.id+'&kind=eq.contract'));

 // If the previous save cannot be verified yet, retain the draft and don't send another write.
 reset();let backendOnline=false;
 ctx.readAll=async table=>{if(table==='elite_works'){if(!backendOnline)throw Error('Sin conexión');return [landed.work]}return [saleRow]};
 ctx.eliteRequest=async(_p,opts)=>{calls++;landed=result(JSON.parse(opts.body));throw new TypeError('Respuesta perdida')};
 run(`openWorkForm('${work}')`);await tick();get('workName').value='Nombre ya guardado';calls=0;
 await get('workForm').onsubmit({preventDefault(){}});assert.equal(calls,1);assert.match(get('ownFormStatus').textContent,/confirmar/);
 await get('workForm').onsubmit({preventDefault(){}});assert.equal(calls,1);
 backendOnline=true;get('workName').value='Borrador nuevo';
 await get('workForm').onsubmit({preventDefault(){}});assert.equal(calls,1);
 assert.equal(get('workName').value,'Borrador nuevo');assert.match(get('ownFormStatus').textContent,/Los cambios nuevos no se guardaron/);

 // A confirmed absence after a failed creation permits a later explicit retry with the same ID.
 reset();const attempted=[];ctx.readAll=async()=>[];
 ctx.eliteRequest=async(_p,opts)=>{const sent=JSON.parse(opts.body);attempted.push(sent.target_work);if(attempted.length===1)throw new TypeError('Sin guardar');return result(sent)};
 run('openWorkForm()');get('workName').value='Reintento de la misma obra';
 await get('workForm').onsubmit({preventDefault(){}});assert.equal(attempted.length,1);assert(get('workForm'));
 await get('workForm').onsubmit({preventDefault(){}});assert.equal(attempted.length,2);
 assert.equal(attempted[0],attempted[1]);assert.equal(get('workForm'),null);
 console.log('PASS: compact work editor, canonical sale, imported read-only source, retry without losing drafts, blank/zero, verified single save and stale session/read/write guards.');
})().catch(error=>{console.error(error);process.exitCode=1});
