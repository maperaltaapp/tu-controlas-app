const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {URLSearchParams}=require('node:url');
const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',textContent:'',value:'',focus(){this.focused=true}});return nodes.get(id)};
let resolveRead,rejectRead;const edits=[],reads=[];
const context=vm.createContext({console,session:{access_token:'qa',user:{id:'a'}},sessionEpoch:0,nativeReady:true,mode:'tasks',selectedSection:'tasks',workDetailId:'a',followWork:'a',DAILY_REPORTS:[],NATIVE_WORKS:[{id:'a',name:'Obra A'},{id:'b',name:'Obra B',archived_at:'yes'}],document:{getElementById:node,querySelectorAll:()=>[]},selectSection(name){context.selectedSection=name},sessionViewEnded(){context.sessionEpoch++;context.session=null;context.DAILY_REPORTS=[]},openFollowup(){},renderFollowup(){},planningToday:()=> '2026-11-20',esc:s=>String(s),workDateLabel:s=>s,readAll:(table,text,select='*')=>{
 const args=new URLSearchParams(text),work=args.get('work_id'),dates=args.getAll('report_date');
 reads.push({table,work,select,dates});
 if(select==='work_id')return Promise.resolve(records.filter(row=>work.slice(4,-1).split(',').includes(row.work_id)).map(row=>({work_id:row.work_id})));
 return new Promise((resolve,reject)=>{resolveRead=rows=>resolve(rows.filter(row=>(!work||row.work_id===work.slice(3))&&dates.every(term=>{const [op,date]=term.split('.');return op==='eq'?row.report_date===date:op==='gte'?row.report_date>=date:row.report_date<=date})));rejectRead=reject})
},editDailyReport:(...args)=>edits.push(args)});context.window=context;const searchHelper=fs.readFileSync('index.html','utf8').split('\n').filter(line=>/^function tcSearch(?:Normalize|Words|Index|IndexMatches|Matches)\(/.test(line)).join('\n');assert(searchHelper);{
 const source=fs.readFileSync('index.html','utf8');
 vm.runInContext(source.slice(source.indexOf('function portfolioSearchDate('),source.indexOf('function works(){',source.indexOf('function portfolioSearchDate(')))+source.slice(source.indexOf('function workDetails('),source.indexOf('function workMapUrl(')),context);
}
vm.runInContext(searchHelper,context);vm.runInContext(fs.readFileSync('report-history.js','utf8'),context);
const records=[{id:'1',work_id:'a',report_date:'2026-11-18',notes:'Anterior'},{id:'2',work_id:'a',report_date:'2026-11-20',notes:'Actual'},{id:'3',work_id:'b',report_date:'2026-11-19',notes:'Archivada'},{id:'4',work_id:'a',report_date:'2026-11-19',notes:'Intermedia'}];
records[0].activities=[{contractor_id:'a-id',contractor_name:'Nombre anterior'}];
records[1].activities=[{contractor_id:'a-id',contractor_name:'Áridos'}];
records[2].activities=[{contractor_id:'b-id',contractor_name:'Hormigón'}];
const filter=context.TCReportHistory.filter,ids=rows=>Array.from(rows,r=>r.id),before=JSON.stringify(records);
assert.deepEqual(ids(filter(records,'a',{kind:'all'})),['2','4','1']);assert.deepEqual(ids(filter(records,'',{kind:'day',day:'2026-11-19'})),['3','4']);assert.deepEqual(ids(filter(records,'a',{kind:'range',from:'2026-11-19',to:'2026-11-20'})),['2','4']);assert.deepEqual(ids(filter(records,'',{kind:'range',from:'',to:'2026-11-18'})),['1']);assert.deepEqual(ids(filter(records,'a',{kind:'range',from:'2026-11-20',to:'2026-11-18'})),[]);assert(context.TCReportHistory.bounds({kind:'range',from:'2026-11-20',to:'2026-11-18'}).error);assert.equal(JSON.stringify(records),before);
assert.deepEqual(ids(filter(records,'a',{kind:'all',company:'a-id'})),['2','1']);
assert.deepEqual(ids(filter(records,'',{kind:'day',day:'2026-11-19',company:'b-id'})),['3']);
assert.deepEqual(JSON.parse(JSON.stringify(context.TCReportHistory.companies(records))),[['a-id','Áridos'],['b-id','Hormigón']]);
const csv=context.TCReportHistory.csv([{work_id:'a',report_date:'2026-11-18',activities:[
 {contractor_id:'a-id',contractor_name:'Áridos',activity_name:'Montaje; "A"',progress_pct:12.5,workers:2,machines:0,observations:' =1+1'},
 {contractor_id:'b-id',contractor_name:'Otra',activity_name:'Otro trabajo'}
]}],[{id:'a',name:'Obra A'}],'a-id');
assert(csv.startsWith('\ufeff'));
assert(csv.includes('"Montaje; ""A""";"Áridos";"12,5";"2";""'));
assert(csv.includes("' =1+1"));
assert(!csv.includes('Otro trabajo'));
const noteCsv=context.TCReportHistory.csv([{work_id:'a',report_date:'2026-11-18',notes:'Corte; con "equipo"',progress_note:'22% acumulado',activities:[
 {contractor_id:'a-id',contractor_name:'Áridos',activity_name:'Montaje',observations:'Revisión de la grúa'},
 {contractor_id:'b-id',contractor_name:'Otra',activity_name:'Otro trabajo',observations:'Nota privada de otra actividad'}
]}],[{id:'a',name:'Obra A'}],'a-id');
assert(noteCsv.split('\r\n')[0].endsWith('"Observaciones";"Notas generales del parte"'));
assert(noteCsv.includes('"Revisión de la grúa";"Corte; con ""equipo"" · 22% acumulado"'));
assert(!noteCsv.includes('Nota privada de otra actividad'));
assert.equal(noteCsv.split('\r\n').filter(Boolean).length,2);
const blankCsv=context.TCReportHistory.csv([{work_id:'a',report_date:'2026-11-19',notes:'=texto literal',activities:[]}],[]);
assert(blankCsv.split('\r\n')[1].endsWith(`"";"'=texto literal"`));

assert(context.TCReportHistory.csv(records,[{id:'a',name:'Obra A'}]).includes('Intermedia'));
const usage={contractor_id:'a-id',contractor_name:'Áridos',concept_id:'pump',concept_name:'Bomba',concept_unit:'h'};
const totals=context.TCReportHistory.resourceTotals([{activities:[
 {...usage,actual_quantity:0.1,workers:2},{...usage,actual_quantity:0.2,workers:2},
 {...usage,concept_unit:'día',actual_quantity:1},{...usage,actual_quantity:null},
 {...usage,contractor_id:'b-id',contractor_name:'Otra',actual_quantity:8}
]}],'a-id');
assert.deepEqual(JSON.parse(JSON.stringify(totals)),[{company:'Áridos',resource:'Bomba',unit:'día',quantity:'1'},{company:'Áridos',resource:'Bomba',unit:'h',quantity:'0,3'}]);

assert.equal(context.TCReportHistory.shortDate('2026-12-07'),'07/12/26');
const resourceInput={activities:[
 {activity_name:'Montaje',actual_quantity:2.5,concept_unit:'h',concept_name:'Bomba',workers:2,machines:1},
 {activity_name:'Ferralla',actual_quantity:0,concept_unit:'jornal',concept_name:'Oficial',workers:2},
 {activity_name:'Sin datos',actual_quantity:null,workers:null,machines:null}
]};
const resourceBefore=JSON.stringify(resourceInput);
// The history reuses its formatter instead of allocating one for every visible report.
const resources=context.TCReportHistory.resources;
const oldIntl=context.Intl;
let numberFormats=0;
context.Intl={NumberFormat:function(...args){numberFormats++;return new Intl.NumberFormat(...args)}};
try{
 for(let i=0;i<100;i++)assert.equal(resources(resourceInput).length,2);
 assert.equal(numberFormats,0);
}finally{
 if(oldIntl===undefined)delete context.Intl;else context.Intl=oldIntl;
}
const perActivity=JSON.parse(JSON.stringify(context.TCReportHistory.resources(resourceInput)));
assert.deepEqual(perActivity,[{activity:'Montaje',text:'2,5 h · Bomba'},{activity:'Ferralla',text:'0 jornales · Oficial'}]);
assert.equal(JSON.stringify(resourceInput),resourceBefore);
const jornalFixtures={activities:[
 {activity_name:'Apoyo',actual_quantity:1,concept_unit:'jornales',concept_name:'Mano de obra'},
 {activity_name:'Acabado',actual_quantity:3,concept_unit:'jornal',concept_name:'Pintor',workers:5,machines:2},
 {activity_name:'Guía',actual_quantity:2,concept_unit:'h',concept_name:'Mano de obra'}
]};
assert.deepEqual(Array.from(resources(jornalFixtures),r=>r.text),['1 jornal','3 jornales · Pintor','2 h · Mano de obra']);
assert(!perActivity.some(row=>row.text.includes('4 operarios')));

const legacy={work_id:'a',format_version:1,report_date:'2026-11-18',progress_pct:0,notes:'Parte original',
 labor:[{name:'Peones',quantity:2,duration:7.5,unit:'hour',admin:false},{name:'No válido',quantity:0,duration:7.5,unit:'hour'}],
 machines:[{name:'Grúa',quantity:1,duration:1,unit:'day'}]};
const legacyBefore=JSON.stringify(legacy),legacyCsv=context.TCReportHistory.csv([legacy],[]);
assert.deepEqual(Array.from(resources(legacy),r=>r.text),['2 operarios × 7,5 h · Peones (registro anterior)','1 máquina × 1 día · Grúa (registro anterior)']);
assert.equal(resources(legacy,'a-id').length,0,'A filter must not attribute old resources to its company');
assert(legacyCsv.includes('"Peones";"2";"operario";"Registro anterior · 7,5 h por operario"'));
assert(legacyCsv.includes('"Grúa";"1";"máquina";"Registro anterior · 1 día por máquina"'));
assert(legacyCsv.includes('"Obra";"";"";"0"'));
assert(legacyCsv.includes('Parte original'));assert(!legacyCsv.includes('No válido'));
assert.equal(legacyCsv.split('\r\n').filter(Boolean).length,4);
const mixed={...legacy,format_version:2,activities:resourceInput.activities};
assert.equal(resources(mixed).length,4,'Converted reports retain their original resources separately');
const companyMixed={...mixed,activities:[{...resourceInput.activities[0],contractor_id:'a-id'}]};
assert.equal(resources(companyMixed,'a-id').length,1);
assert(!context.TCReportHistory.csv([companyMixed],[],'a-id').includes('Peones'));
assert.equal(JSON.stringify(legacy),legacyBefore);

(async()=>{
const change=async(field,value)=>{const count=reads.length,p=node(field).onchange({target:{value}});if(reads.length>count)resolveRead(records);await p};
const switchWork=value=>change('reportWork',value);
let pending=context.openFollowup();context.selectSection('tasks');context.mode='tasks';node('content').innerHTML='Tareas';resolveRead(records);await pending;assert.equal(node('content').innerHTML,'Tareas');assert.equal(context.DAILY_REPORTS.length,0);
pending=context.openFollowup();const obsolete=resolveRead;let latest=context.openFollowup();resolveRead(records);await latest;obsolete([]);await pending;assert.equal(context.DAILY_REPORTS.length,3);assert.deepEqual(reads.map(({work,select})=>[work,select]),[['eq.a','*'],['eq.a','*'],['eq.a','*'],['in.(b)','work_id']]);
await change('reportDateKind','day');await change('reportDay','2026-11-19');assert.deepEqual(reads.findLast(r=>r.select==='*').dates,['eq.2026-11-19']);await switchWork('a');context.tcNewDailyReport();assert.deepEqual(edits.pop(),[null,'a','2026-11-19']);assert(node('reportResults').innerHTML.includes('Intermedia'));assert(!node('reportResults').innerHTML.includes('Actual'));assert(node('reportResults').innerHTML.includes('19/11/26'));assert(!node('reportResults').innerHTML.includes('tc-report-work'));assert(!node('reportResults').innerHTML.includes('Totales de recursos'));
await switchWork('b');context.tcNewDailyReport();assert.deepEqual(edits.pop(),[null,'','2026-11-19']);
node('reportCompany').onchange({target:{value:'b-id'}});
await switchWork('a');assert.equal(node('reportCompany').value,'b-id');assert(!node('reportResults').innerHTML.includes('Intermedia'),'A company filter is never silently removed on work switch');assert(node('reportWork').focused);
node('reportCompany').onchange({target:{value:''}});

assert(!node('content').innerHTML.includes('id="reportHistory"'));assert(!node('content').innerHTML.includes('id="reportNew"'));await (async()=>{pending=context.openFollowup();resolveRead(records);await pending})();assert.equal(node('reportWork').value,'a');assert(!node('reportResults').innerHTML.includes('tc-report-work'));assert(node('reportResults').innerHTML.includes('Intermedia'));assert(!node('reportResults').innerHTML.includes('Actual'));
await switchWork('');node('reportSearch').oninput({target:{value:'archiv obra',selectionStart:10}});assert(node('reportResults').innerHTML.includes('Archivada'));assert(!node('reportResults').innerHTML.includes('Intermedia'));node('reportSearch').oninput({target:{value:'Obra B',selectionStart:6}});assert(node('reportResults').innerHTML.includes('Archivada'));assert(!node('reportResults').innerHTML.includes('Intermedia'));node('reportSearch').oninput({target:{value:'',selectionStart:0}});await change('reportDateKind','all');assert(node('reportResults').innerHTML.includes('Actual'));
await change('reportDateKind','range');
await change('reportFrom','2026-11-19');
assert.deepEqual(reads.findLast(r=>r.select==='*').dates,['gte.2026-11-19']);
await change('reportTo','2026-11-20');
assert.deepEqual(reads.findLast(r=>r.select==='*').dates,['gte.2026-11-19','lte.2026-11-20']);
const queries=reads.length;
await change('reportTo','2026-11-17');
assert.equal(reads.length,queries);assert.match(node('followError').textContent,/fecha Desde/);assert(node('reportExportCsv').hidden);
await change('reportDateKind','all');
node('reportCompany').onchange({target:{value:'b-id'}});assert.match(node('reportResults').innerHTML,/Hormigón[^<]*<\/span><small class="tc-report-observations">Archivada/);assert(!node('reportResults').innerHTML.includes('Intermedia'));
// The search and the displayed/exported activities honor the same company scope.
records[1].activities[0].activity_name='Extendido';
records[1].activities[0].observations='Compactación verificada';
records[1].activities.push({contractor_id:'b-id',contractor_name:'Hormigón',activity_name:'Bombeo auxiliar',concept_name:'Bomba móvil',actual_quantity:2.5,concept_unit:'h',observations:'Revisión de manguera'});
const typeSearch=value=>node('reportSearch').oninput({target:{value,selectionStart:value.length}});
node('reportCompany').onchange({target:{value:'a-id'}});
for(const term of ['2,5 h','bombeo','bomba movil','manguera','hormigon','extendido manguera']){
 typeSearch(term);assert(!node('reportResults').innerHTML.includes('data-report-id="2"'),'Incorrect result for company A / '+term);
 assert.equal(node('reportExportCsv').hidden,true);
}
typeSearch('aridos compactacion');assert(node('reportResults').innerHTML.includes('data-report-id="2"'));assert.equal(node('reportExportCsv').hidden,false);
assert(node('reportResults').innerHTML.includes('Extendido'),'The work description must include the recorded activity in addition to general notes');
assert(!node('reportResults').innerHTML.includes('Bombeo auxiliar'),'Do not show another company’s activity');
assert(node('reportResults').innerHTML.includes('Actual'),'General report note is preserved');

typeSearch('obra a actual');assert(node('reportResults').innerHTML.includes('data-report-id="2"'));
node('reportCompany').onchange({target:{value:'b-id'}});
typeSearch('manguera');assert(node('reportResults').innerHTML.includes('data-report-id="2"'));
node('reportCompany').onchange({target:{value:''}});
for(const term of ['20/11/26 2,5 h','20/11/2026 2.5 h','2026-11-20 bomba']){
 typeSearch(term);
 assert.match(node('reportResults').innerHTML,/<small>Hormigón · Bombeo auxiliar<\/small>2,5 h · Bomba móvil/);
 assert.equal(node('reportExportCsv').hidden,false);
}
typeSearch('bomba movil');assert(node('reportResults').innerHTML.includes('data-report-id="2"'));
typeSearch('');assert(node('reportResults').innerHTML.includes('Intermedia'));
// A failed scope change keeps the filters usable and cannot expose the previous results.
pending=node('reportWork').onchange({target:{value:'b'}});
assert.equal(node('reportResults').innerHTML,'');assert.equal(node('reportExportCsv').hidden,true);
assert.match(node('followError').textContent,/Cargando/);
rejectRead(Error('Sin red'));await pending;
assert.match(node('followError').innerHTML,/Sin red/);
typeSearch('archivada');
pending=node('reportRetry').onclick();resolveRead(records);await pending;
assert.equal(node('reportWork').value,'b');assert(node('reportResults').innerHTML.includes('Archivada'));
assert(!node('reportResults').innerHTML.includes('Intermedia'));
typeSearch('');
context.followWork='work-no-longer-available';
pending=context.openFollowup();resolveRead(records);await pending;assert.equal(node('reportWork').value,'');
context.followWork='b';pending=context.openFollowup();rejectRead(Error('Sin red'));await pending;
assert.equal(context.followWork,'b');
pending=node('reportRetry').onclick();resolveRead(records);await pending;
assert.equal(node('reportWork').value,'b');assert(!node('reportResults').innerHTML.includes('Intermedia'));
pending=context.openFollowup();context.sessionViewEnded();assert.equal(context.followWork,'');node('content').innerHTML='Acceso';resolveRead(records);await pending;assert.equal(node('content').innerHTML,'Acceso');assert.equal(context.DAILY_REPORTS.length,0);
context.session={access_token:'new',user:{id:'a'}};pending=context.openFollowup();rejectRead(Error('Fallo de red'));await pending;assert(node('content').innerHTML.includes('Reintentar'));
console.log('PASS: combined date/work filters, inclusive/open intervals, archived reports, stable newest-first order, no record mutation, existing daily report reuse, filter persistence, retry and stale navigation/session/request protection.');
})().catch(e=>{console.error(e);process.exitCode=1});
