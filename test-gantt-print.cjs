const assert=require('node:assert/strict'),fs=require('node:fs'),{layout,pdf,activityNumbers}=require('./gantt-print.js');
const rows=Array.from({length:65},(_,i)=>({id:'r'+i,name:'Actividad '+(i+1)+' - Montaje de tuberías y aislamiento perimetral en cimentación',start:'2026-11-01',end:'2027-02-04',duration_days:70,level:1,progress:i%101,contractor_name:'Equipo de prueba',depends_on:i?['r'+(i-1)]:[]}));const original=JSON.stringify(rows);for(const paper of ['A3','A4'])for(const scale of ['fit','day','week','month']){const options={paper,scale,title:'Prensas - plan de montaje',progress:true,contractors:true},model=layout(rows,options),bytes=pdf({name:'Obra de prueba'},rows,options),text=new TextDecoder().decode(bytes);assert(text.includes('Prensas - plan de montaje'));assert(!text.includes('Obra de prueba'));assert(text.includes(paper==='A3'?'/MediaBox [0 0 1191 842]':'/MediaBox [0 0 842 595]'));assert.equal(Number(text.match(/\/Count (\d+)/)[1]),model.pages.length);const xref=Number(text.match(/startxref\n(\d+)/)[1]);assert.equal(text.slice(xref,xref+4),'xref');assert.equal(new Set(model.pages.flatMap(p=>p.rows.map(r=>r.row.id))).size,rows.length);assert.equal(model.pages[0].column.lo,Date.parse('2026-11-01')/86400000);assert.equal(model.pages.at(-1).column.hi,Date.parse('2027-02-05')/86400000);if(scale==='fit')assert.equal(model.pages.length,1);else assert(model.pages.every(p=>p.rows.reduce((n,r)=>n+r.height,0)<=model.height-150));if(paper==='A3'&&scale==='fit'){fs.mkdirSync('/tmp/tc-print-qa',{recursive:true});fs.writeFileSync('/tmp/tc-print-qa/gantt-a3.pdf',bytes)}if(paper==='A4'&&scale==='week')fs.writeFileSync('/tmp/tc-print-qa/gantt-a4.pdf',bytes)}assert.equal(JSON.stringify(rows),original);assert.throws(()=>layout(rows,{start:'2027-02-05',end:'2027-01-01'}),/intervalo/);assert.throws(()=>layout([]),/actividades/);const limited=layout(rows,{start:'2026-12-01',end:'2026-12-31'});assert.equal(limited.pages[0].column.lo,Date.parse('2026-12-01')/86400000);console.log('PASS: vector A3/A4 landscape, independent row/time pagination, complete coverage, bounded date range, full names, valid PDF xref and no input writes.');

const privateText=new TextDecoder().decode(pdf({name:'Contrato QA'},[{id:'x',name:'Fase aprobada',start:'2026-11-01',end:'2026-11-02',contractor_name:'EMPRESA PRIVADA',progress:70}],{contractual:true,contractors:true,progress:true}));assert(!privateText.includes('EMPRESA PRIVADA'));assert(privateText.includes('Fase aprobada'));

assert.deepEqual([...activityNumbers([{id:'phase'},{id:'task',parent_id:'phase'},{id:'subtask',parent_id:'task'},{id:'other',parent_id:'phase'},{id:'phase2'}]).values()],['1','1.1','1.1.1','1.2','2']);

// Fit must use full page width, reflow text, and keep every row above the footer.
for(const paper of ['A3','A4']){
 const fitted=layout(rows,{paper,scale:'fit',contractors:true});
 const page=fitted.pages[0];
 assert(page.rows.reduce((sum,row)=>sum+row.height,0)<=fitted.height-166);
 assert(page.rows.every(row=>row.fontScale>0&&row.fontScale<=1));
 assert(page.rows[0].nameLines.length<layout(rows,{paper,scale:'week',contractors:true}).pages[0].rows[0].nameLines.length);
 const content=new TextDecoder().decode(pdf({name:'QA'},rows,{paper,scale:'fit',contractors:true}));
 assert(!/q [0-9.]+ 0 0 [0-9.]+ .* cm/.test(content),'No shrinking the whole table into a narrow strip');
 assert(content.includes((fitted.width-fitted.margin).toFixed(2)),'Timeline reaches the right page margin');
}
const short=layout(rows.slice(0,3),{scale:'fit'});
assert(short.pages[0].rows.every(row=>row.fontScale===1),'Small schedules retain normal text size');

// Both active comparisons must stay below the blue interval in the same row.
// Folded rows are passed through to the PDF together with outlying reference dates.
const comparison=[{id:'p',name:'Fase general',start:'2026-12-01',end:'2026-12-28',is_group:true},
 {id:'p1',parent_id:'p',level:2,name:'Última actividad',start:'2026-12-10',end:'2026-12-18'}];
const refs=[{kind:'contractual',version:2,status:'approved',phases:[{id:'p1',start:'2026-11-25',end:'2026-12-16'}]},
 {kind:'planned',version:1,status:'approved',phases:[{id:'p1',start:'2026-12-08',end:'2027-01-03'}]}];
const cOpts={paper:'A3',scale:'fit',title:'Comparativa QA',references:refs};
const cModel=layout(comparison,cOpts), cPdf=new TextDecoder().decode(pdf({name:'QA'},comparison,cOpts));
assert.equal(cModel.pages.length,1);
assert.equal(cModel.lo,Date.parse('2026-11-25')/86400000);
assert.equal(cModel.hi,Date.parse('2027-01-04')/86400000);
assert(cPdf.includes('(1.1 '));
const [,blueX,blueY,blueWidth,blueHeight]=cPdf.match(/0\.28 0\.48 0\.68 rg ([\d.]+) ([\d.]+) ([\d.]+) ([\d.]+) re f/).map(Number);
const dimensions=color=>cPdf.split('\n').filter(l=>l.startsWith(color+' RG')).map(l=>{
 const [,start,y,end,yy]=l.match(/w ([\d.]+) ([\d.]+) m ([\d.]+) ([\d.]+) l S/).map(Number);return {start,y,end,yy};
}).filter(p=>p.y===p.yy);
const [red]=dimensions('0.75 0.18 0.15'),[orange]=dimensions('0.83 0.42 0.07');
assert.equal(dimensions('0.75 0.18 0.15').length,1);
assert.equal(dimensions('0.83 0.42 0.07').length,1);
assert(blueY>red.y&&red.y>orange.y,'Both references must sit below the main bar');
assert(red.start<orange.start&&orange.start<blueX&&red.end<blueX+blueWidth&&orange.end>blueX+blueWidth);
assert.equal(blueHeight,8);
const cOnly=new TextDecoder().decode(pdf({name:'QA'},comparison,{...cOpts,references:refs.slice(0,1)}));
assert(!cOnly.includes('0.83 0.42 0.07 RG')&&!cOnly.includes('Naranja: planificada'));

const sample=[
 {id:'a',name:'Tarea parcial',start:'2026-11-06',end:'2026-11-10',progress:60,contractor_name:'SUBCONTRATA QA'},
 {id:'b',name:'Tarea completa',start:'2026-11-11',end:'2026-11-16',progress:100},
 {id:'c',name:'Tarea pendiente',start:'2026-11-17',end:'2026-11-21',progress:0},
 {id:'d',name:'Tarea sin medicion',start:'2026-11-22',end:'2026-11-26',progress:null}
];
const approvedOpts={scale:'fit',paper:'A3',progress:true,contractors:true,references:[]};
const approved=pdf({name:'Prensas QA'},sample,approvedOpts);
const raw=new TextDecoder().decode(approved);
assert(raw.includes('Prensas QA')&&raw.includes('Planificaci\\363n Actualizada'));
assert(raw.includes('Fecha de Inicio: 06/11/2026')&&raw.includes('13/01/2027')===false&&raw.includes('26/11/2026'));
assert(!raw.includes('2026-11-06')&&!raw.includes('TU CONTROLAS')&&!raw.includes('Sin costes'));
assert(!/\(\d+ %\)/.test(raw),'Never print numeric progress on the bar');
assert(raw.includes('Avance realizado')&&raw.includes('(Pendiente)'));
assert(raw.split('\n').some(x=>x.startsWith('0.36 0.41 0.45 rg')&&x.includes('SUBCONTRATA QA')));
assert.equal(raw.split('\n').filter(x=>x.startsWith('0.46 0.65 0.60 rg')&&x.endsWith('re f')).length,3,'Two advance bars and one legend swatch');
const hidden=new TextDecoder().decode(pdf({name:'Prensas QA'},sample,{...approvedOpts,contractors:false,progress:false}));
assert(!hidden.includes('SUBCONTRATA QA')&&!hidden.includes('Avance realizado')&&!hidden.includes('(60 %)'));
assert(!hidden.includes('contractual V')&&!hidden.includes('planificada V'));
fs.writeFileSync('/tmp/tc-print-qa/gantt-aprobado-qa.pdf',approved);
console.log('PASS: approved header, date format, contractor visibility, and accurate advance legend.');

const sampleLinks=sample.map((p,i)=>i===1?{...p,dependency_links:[{id:'a',type:'FS'}]}:p);
const sampleCalendar={weekdays:[1,2,3,4,5],exceptions:[{date:'2026-11-12',working:false},{date:'2026-11-14',working:true}]};
for(const links of [false,true])for(const compare of [false,true]){
 const options={...approvedOpts,links,calendar:sampleCalendar,references:compare?[{kind:'planned',version:0,status:'approved',phases:[{...sample[0],start:'2026-11-07'}]},{kind:'contractual',version:1,status:'approved',phases:[{...sample[0],start:'2026-11-08'}]}]:[]};
 const out=new TextDecoder().decode(pdf({name:'QA cuatro vistas'},sampleLinks,options));
 assert.equal(out.includes('0.32 0.40 0.48 RG'),links);
 assert.equal(out.includes('0.32 0.40 0.48 rg'),links);
 assert.equal(out.includes('Naranja: planificada V0'),compare);
 assert.equal(out.includes('Rojo: contractual V1'),compare);
 assert(out.includes('Inicio de semana')&&out.includes('Fines de semana, festivos y no laborables'));
 assert(/0\.74 0\.80 0\.85 RG 0\.5 w/.test(out),'Monday grid uses an ordinary 0.5 pt stroke');
 const model=layout(sampleLinks,options),day=Date.parse('2026-11-09')/86400000;
 const x=model.margin+model.table+(day-model.lo)*model.timeline/(model.hi-model.lo);
 assert(out.includes('0.74 0.80 0.85 RG 0.5 w '+x.toFixed(2)+' '),'First Monday after partial Friday');
 assert(out.includes('0.93 0.94 0.95 rg'),'Configured days shade in grey');
 assert.equal(model.pages.length,1);
}
assert(layout(sampleLinks,{paper:'A3'}).table<374,'Compact columns give time chart more page width');
assert(layout(sampleLinks,{paper:'A4'}).table<332,'Compact columns on A4 as well');
console.log('PASS: all four print variants, subtle week divider and calendar shading, compact columns, no percent labels.');

const planDateOptions={paper:'A4',scale:'fit',planningDate:'2026-12-16'};
const dated=new TextDecoder().decode(pdf({name:'Obra de prueba'},rows,planDateOptions));
assert(dated.includes('Fecha de Planificaci')&&dated.includes('16/12/2026'));
assert(!new TextDecoder().decode(pdf({name:'Obra de prueba'},rows,{...planDateOptions,contractual:true})).includes('Fecha de Planificaci'));
console.log('PASS: planning edit date beside the title only in Updated planning.');

for(const paper of ['A3','A4']){
 const opts={paper,scale:'fit',planningDate:'2026-12-17',progress:true};
 const painted=[{...rows[0],progress:0},{...rows[1],progress:100},{...rows[2],progress:45}];
 const raw=new TextDecoder().decode(pdf({name:'Obra de prueba'},painted,opts));
 const header=raw.split('\n').filter(line=>line.includes('Obra de prueba'));
 assert.equal(header.length,1);
 assert(header[0].includes('Fecha de Planificaci')&&header[0].includes('17/12/2026'));
 assert.equal(raw.split('\n').filter(line=>line.startsWith('0.15 0.30 0.45 RG')&&line.endsWith('re S')).length,3);
 assert(raw.includes('0.28 0.48 0.68 rg'));
 assert(!raw.includes('0.32 0.40 0.48 RG'),'Links remain omitted unless selected');
 const linked=new TextDecoder().decode(pdf({name:'Obra de prueba'},painted,{...opts,links:true}));
 assert(linked.includes('0.32 0.40 0.48 RG'),'Links remain available in print');
}
console.log('PASS: shared heading text, matching bar contrast and contour, and optional arrows on A3 and A4.');
