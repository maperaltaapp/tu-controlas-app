// Contract import UI: preview is read-only; applying drafts fields; saving is explicit and scoped.
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),{parseHTML}=require('linkedom'),crypto=require('node:crypto').webcrypto;
const {window}=parseHTML(fs.readFileSync('index.html','utf8')),document=window.document;
window.HTMLElement.prototype.showModal=function(){this.setAttribute('open','')};
window.HTMLElement.prototype.close=function(){this.removeAttribute('open')};
window.HTMLElement.prototype.getBoundingClientRect=function(){return {x:0,y:0,top:0,left:0,right:100,bottom:44,width:100,height:44}};
window.HTMLElement.prototype.scrollIntoView=function(){};
window.HTMLInputElement.prototype.setSelectionRange=function(){};
Object.defineProperty(window.HTMLSelectElement.prototype,'value',{get(){return this.querySelector('option[selected]')?.value||this.querySelector('option')?.value||''},set(v){this.querySelectorAll('option').forEach(o=>{if(o.value===String(v))o.setAttribute('selected','');else o.removeAttribute('selected')})}});
const storage=new Map(),ctx=vm.createContext({document,console,crypto,Date,TypeError,URL,URLSearchParams,Map,Set,TextEncoder,TextDecoder,Blob,structuredClone,location:{href:'http://qa.invalid/',origin:'http://qa.invalid',search:'',pathname:'/',hash:''},history:{replaceState(){}},navigator:{},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},addEventListener(){},removeEventListener(){},setTimeout,clearTimeout,requestAnimationFrame:()=>0,cancelAnimationFrame(){},MutationObserver:window.MutationObserver,Event:window.Event,confirm:()=>true,prompt:()=>null});
ctx.window=ctx;
for(const script of document.querySelectorAll('script')){const src=script.getAttribute('src')?.split('?')[0];if(src?.startsWith('http'))continue;vm.runInContext(src?fs.readFileSync(src,'utf8'):script.textContent,ctx,{filename:src||'index-inline.js'})}
const run=s=>vm.runInContext(s,ctx),get=id=>document.getElementById(id),A='11111111-1111-4111-8111-111111111111',work='33333333-3333-4333-8333-333333333333';
function reset(){
 ctx.assignment={id:'assignment',user_id:A,work_id:work,name:'Empresa QA',contractor_id:'company',concept_id:'resource',concept_name:'Equipo existente',concept_unit:'h',updated_at:'v1',economic_terms:null};
 run("sessionEpoch++;session={access_token:'A',user:{id:'"+A+"'}};NATIVE_WORKS=[{id:'"+work+"',user_id:'"+A+"',name:'Obra QA'}];WORK_CONTRACTORS=[assignment];TCCompanyTerms.open(assignment)");
}
function selectFile(input,file){Object.defineProperty(input,'files',{configurable:true,value:[file]});}
(async()=>{
 reset();let inspected=0,writes=0;
 ctx.TCCompanyContractImport={inspect:async(file,assignment,validate)=>{inspected++;assert.equal(file.name,'contrato.csv');assert.equal(assignment.accept_resource,false);return validate({id:crypto.randomUUID(),mode:'fixed',unit:'contrato',price:1250,valid_from:'2026-10-01',reference:'CTR-17',note:'Importado para revisar'});}};
 ctx.eliteRequest=async(path,opts)=>{writes++;assert.match(path,/elite_work_contractors/);assert.equal(opts.method,'PATCH');const terms=JSON.parse(opts.body).economic_terms;return [{...ctx.assignment,updated_at:'v2',economic_terms:terms}]};
 const input=get('tcTermsImportFile');assert(input,'La ficha Contratos y tarifas expone Importar contrato');
 selectFile(input,{name:'contrato.csv',size:80,text:async()=>''});await input.onchange();
 assert.equal(inspected,1);assert.equal(writes,0,'La vista previa no escribe');assert.match(get('tcTermsImportStatus').textContent,/Sin guardar/);
 get('tcTermsImportApply').onclick();
 assert.equal(get('tcTermsPrice').value,'1250');assert.equal(get('tcTermsMode').value,'fixed');assert.equal(get('tcTermsDate').value,'2026-10-01');assert.equal(get('tcTermsReference').value,'CTR-17');assert.equal(writes,0,'Aplicar solo prepara la revisión');
 await get('tcTermsForm').onsubmit({preventDefault(){}});
 assert.equal(writes,1,'Guardar envía una sola revisión');assert.equal(run('WORK_CONTRACTORS[0].economic_terms[0].price'),1250);
 assert.equal(run('WORK_CONTRACTORS[0].economic_terms[0].mode'),'fixed');assert.equal(run('WORK_CONTRACTORS[0].economic_terms[0].unit'),'contrato');
 reset();inspected=0;writes=0;
 ctx.TCCompanyContractImport={inspect:async()=>{inspected++;throw Error('Hay varias condiciones para esta empresa. Separa una sola revisión para importarla.')}};
 ctx.eliteRequest=async()=>{writes++;return []};
 selectFile(get('tcTermsImportFile'),{name:'ambiguo.csv',size:50,text:async()=>''});await get('tcTermsImportFile').onchange();
 assert.equal(inspected,1);assert.match(get('tcTermsImportStatus').textContent,/varias condiciones/);assert.equal(writes,0);
 assert.equal(get('tcTermsImportApply').hidden,true,'Una importación ambigua no puede aplicarse');
 console.log('PASS: contract import preview and apply are write-free, explicit save persists one revision, and ambiguous input is blocked.');
})().catch(e=>{console.error(e);process.exit(1)});
