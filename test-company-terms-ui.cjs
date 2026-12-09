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
ctx.readAll=async()=>[];const run=s=>vm.runInContext(s,ctx),get=id=>document.getElementById(id);
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',work='33333333-3333-4333-8333-333333333333';
function reset(){ctx.assignment={id:'assignment',user_id:A,work_id:work,name:'Empresa QA',updated_at:'v1',economic_terms:null};run("sessionEpoch++;session={access_token:'A',user:{id:'"+A+"'}};NATIVE_WORKS=[{id:'"+work+"',user_id:'"+A+"',name:'Obra QA'}];WORK_CONTRACTORS=[assignment];TCCompanyTerms.open(assignment)");get('tcTermsPrice').value='40.125';get('tcTermsDate').value='2026-11-01';get('tcTermsNote').value='Tarifa de prueba';}
(async()=>{
 reset();ctx.eliteRequest=async(path,opts)=>{assert(path.includes('updated_at=eq.v1'));const data=JSON.parse(opts.body);const terms=data.economic_terms.map(row=>Object.fromEntries(Object.entries(row).reverse()));return [{...ctx.assignment,updated_at:'v2',economic_terms:terms}]};
 await get('tcTermsForm').onsubmit({preventDefault(){}});assert.equal(run('WORK_CONTRACTORS[0].economic_terms[0].price'),40.125);assert(document.getElementById('taskDialog').textContent.includes('Revisiones (1)'));
 reset();let writes=0;ctx.eliteRequest=async()=>{writes++;return []};const submit=get('tcTermsForm').onsubmit,oldBack=get('closeTask').onclick;run("sessionEpoch++;session={access_token:'B',user:{id:'"+B+"'}}");oldBack();assert.equal(get('taskDialog'),null,'A stale dialog can be closed without reopening its old view');await submit({preventDefault(){}});assert.equal(writes,0);
 reset();let release;ctx.eliteRequest=()=>new Promise(r=>release=r);const old=get('tcTermsForm').onsubmit({preventDefault(){}});run("sessionEpoch++;session={access_token:'B',user:{id:'"+B+"'}};WORK_CONTRACTORS=[];closeTaskDialog();dialogForm('<div id=\"closeTask\"></div><p>Vista nueva</p>')");const next=get('taskDialog');release([{...ctx.assignment,economic_terms:[]}]);await old;assert.equal(get('taskDialog'),next);assert.equal(run('WORK_CONTRACTORS.length'),0);
 reset();ctx.eliteRequest=async()=>[];await get('tcTermsForm').onsubmit({preventDefault(){}});assert(get('tcTermsError').textContent.includes('cambió'));assert.equal(get('tcTermsSave').disabled,false);
 reset();let stored=null,patches=0;
 ctx.eliteRequest=async(path,opts)=>{patches++;stored={...ctx.assignment,updated_at:'v2',economic_terms:JSON.parse(opts.body).economic_terms};throw Error('Conexión cortada')};
 ctx.readAll=async (table,query)=>{assert.equal(table,'elite_work_contractors');assert.equal(query,'id=eq.assignment&work_id=eq.'+work);return [stored]};
 const saveTerms=()=>get('tcTermsForm').onsubmit({preventDefault(){}});
 await saveTerms();assert.equal(get('tcTermsPrice').value,'40.125');
 await saveTerms();assert.equal(patches,1,'A confirmed revision is never sent again');
 assert.equal(run('WORK_CONTRACTORS[0].economic_terms.length'),1);
 assert.equal(run('WORK_CONTRACTORS[0].economic_terms[0].id'),stored.economic_terms[0].id);
 reset();patches=0;
 await saveTerms();get('tcTermsPrice').value='55';await saveTerms();
 assert.equal(patches,1,'Changing the draft after a lost response does not overwrite the recovered revision');
 assert.equal(get('tcTermsPrice').value,'55');
 assert.match(get('tcTermsError').textContent,/revisión anterior quedó guardada/);
 reset();const sent=[];
 ctx.readAll=async()=>[ctx.assignment];
 ctx.eliteRequest=async(path,opts)=>{
  const terms=JSON.parse(opts.body).economic_terms;sent.push(terms[0].id);
  if(sent.length===1)throw Error('No llegó al servidor');
  return [{...ctx.assignment,updated_at:'v2',economic_terms:terms}];
 };
 await saveTerms();await saveTerms();
 assert.equal(sent.length,2);
 assert.equal(sent[0],sent[1],'Retry before commitment retains the revision ID');
 ctx.readAll=async()=>[];
 reset();run("assignment.economic_terms=[{mode:'unit',unit:'h',price:45,valid_from:'2000-12-01',reference:'',note:'Tarifa anterior'},{mode:'unit',unit:'h',price:49,valid_from:'2099-01-01',reference:'',note:'Tarifa futura'}];TCCompanyTerms.open(assignment)");
 const dialog=get('taskDialog'),current=dialog.querySelector('[data-terms-rate=current]'),future=dialog.querySelector('[data-terms-rate=future]');
 assert(current.textContent.includes('45,00')&&future.textContent.includes('49,00'));
 assert.equal(current.querySelector('time').getAttribute('datetime'),'2000-12-01');
 assert.equal(future.querySelector('time').getAttribute('datetime'),'2099-01-01');
 assert.equal(get('tcTermsEditor').hasAttribute('open'),false);
 assert.equal(dialog.querySelector('.tc-terms-history').hasAttribute('open'),false);
 run("Object.assign(assignment,{concept_id:'bomba',concept_unit:'h',planned_quantity:6,entry_date:'2026-12-01',planned_end:'2026-12-06'});TCCompanyTerms.open(assignment)");
 assert.match(get('taskDialog').querySelector('[data-terms-planned]').textContent,/Coste previsto del recurso.*270,00/);
 run("assignment.planned_end='2099-01-02';TCCompanyTerms.open(assignment)");
 assert.equal(get('taskDialog').querySelector('[data-terms-planned]'),null);
 console.log('PASS: terms verify returned keys independent of JSONB ordering, reject old forms and concurrent revisions, and ignore late cross-account responses.');
})().catch(e=>{console.error(e);process.exit(1)});
