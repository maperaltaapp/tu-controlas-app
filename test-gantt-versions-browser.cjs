/* Real browser + local PostgreSQL only. No account credentials or customer data. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
const {DOMParser}=require('linkedom'),{xlsxRows}=require('./economic-import.js');
const exportedXlsx=async(page,button,item)=>{
 await page.locator(button).click();
 const [download]=await Promise.all([page.waitForEvent('download'),page.locator(item).click()]);
 assert.match(download.suggestedFilename(),/^TU-CONTROLAS-(?:partes|incidencias)-.*\.xlsx$/);
 const bytes=fs.readFileSync(await download.path());
 return xlsxRows(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),DOMParser);
};
const openJournalFilters=async(page,prefix)=>{
 const filter=page.locator('#'+prefix+'Filter');
 if(await filter.getAttribute('aria-expanded')!=='true')await filter.click();
};
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-gantt-versions-')),port=Number(process.env.TC_GANTT_QA_PORT)||4173;
 const prepared=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:__dirname,encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
 const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath,'Chromium is required');
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:__dirname,env:{...process.env,PORT:String(port),TC_GANTT_QA_DATA:path.join(dir,'data')}});let serverError='';server.stderr.on('data',d=>serverError+=d);
 let browser;
 try{
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('QA server timeout: '+serverError)),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(timeout);resolve()}});server.on('exit',code=>{clearTimeout(timeout);reject(Error('QA server '+code+': '+serverError))})});
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu',...(process.env.CI?[]:['--no-zygote','--single-process'])],headless:true});
  const page=await browser.newPage({viewport:{width:1366,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async dialog=>{assert(!dialog.message().startsWith('Las dependencias reprogramarán'),'No routine date confirmation');await dialog.accept()});
  await page.setContent(fs.readFileSync(path.join(__dirname,'privacidad.html'),'utf8'));
  for(const width of [320,360,390,1366]){
   await page.setViewportSize({width,height:640});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Privacidad desborda a '+width);
   const request=page.getByRole('link',{name:'Preparar solicitud de baja'});
   assert(await request.isVisible());
   assert.match(await request.getAttribute('href'),/^mailto:maperaltaapp@gmail\.com\?subject=/);
  }
  await page.setViewportSize({width:1366,height:900});
  const openSecondary=async(target,selector)=>{
   const control=target.locator(selector).first(),more=target.locator('#gvMoreTools:not([open]) > summary');
   if(!await control.isVisible()&&await more.isVisible())await more.click();
   return control.click();
  };
  const chooseReportCompanyField=async(field,value)=>{
   if(!await field.locator('option').evaluateAll((options,id)=>options.some(option=>option.value===id),value))await field.selectOption('__expand_companies__');
   return field.selectOption(value);
  };
  const chooseReportCompany=async (target,selector,value)=>{
   if(!await target.locator(selector+' option').evaluateAll((options,id)=>options.some(option=>option.value===id),value))await target.selectOption(selector,'__expand_companies__');
   return target.selectOption(selector,value);
  };
  await page.addInitScript(()=>{
   window.qaDialogChecks=[];
   const check=()=>requestAnimationFrame(()=>{
    const dialog=document.querySelector('#taskDialog[open]');if(!dialog?.isConnected)return;
    const rect=dialog.getBoundingClientRect(),form=dialog.querySelector('form')?.id||dialog.querySelector('h2')?.textContent||'dialog';
    if(window.qaDialogChecks.length<2000)window.qaDialogChecks.push({form,width:innerWidth,height:innerHeight,outside:Math.max(0,-rect.left,rect.right-innerWidth,-rect.top,rect.bottom-innerHeight),overflow:dialog.scrollWidth-dialog.clientWidth});
   });
   new MutationObserver(check).observe(document,{childList:true,subtree:true});
   addEventListener('resize',check);
  });
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&qaState().plans>0);await page.evaluate(()=>{const open=TCCompanyTerms.open;TCCompanyTerms.open=(row,options)=>open(row,{...options,readOnly:false});});await page.evaluate(()=>openPlanningWorks());await page.waitForFunction(()=>document.querySelector('#gvKind')&&document.querySelector('#gBoard'));
  // Desktop resize updates the rendered grid, persists after redraw/reload,
  // and can also be performed using the separator's keyboard controls.
  {
   const resized=await browser.newPage({viewport:{width:1366,height:900},locale:'es-ES'});
   try {
    const open=async()=>{await resized.goto('http://127.0.0.1:'+port);await resized.waitForFunction(()=>window.qaState&&nativeReady&&qaState().plans>0);await resized.evaluate(()=>openPlanningWorks());await resized.locator('#gBoard .g-table-head').waitFor()};
    const handle=i=>resized.locator('.g-table-head .g-column-resize[data-column="'+i+'"]');
    const widths=()=>resized.locator('#gBoard .g-table-head > span').evaluateAll(nodes=>nodes.map(el=>Math.round(el.getBoundingClientRect().width)));
    await open();
    const expected=await widths();assert.equal(expected.length,4);
    for(let i=0;i<4;i++){
     const {x,y,width,height}=await handle(i).boundingBox();const px=x+Math.min(width/2,2),py=y+height/2;
     await resized.mouse.move(px,py);await resized.mouse.down();await resized.mouse.move(px+24,py,{steps:4});
     expected[i]+=24;assert.deepEqual(await widths(),expected,'Actual column width must change while dragging column '+i);
     await resized.mouse.up();assert.deepEqual(await widths(),expected,'Widths must survive mouseup and redraw');
    }
    await handle(0).focus();await resized.keyboard.press('ArrowLeft');expected[0]-=8;
    assert.deepEqual(await widths(),expected,'Keyboard resize must update just the chosen column');
    await open();assert.deepEqual(await widths(),expected,'Desktop widths must survive reloading');
    console.log('PASS desktop Gantt column resize: four drag handles, keyboard and reload');
   } finally {await resized.close()}
  }
  // On-screen progress, not the print renderer: partial, complete, zero and unmeasured.
  {
   const progressPage=await browser.newPage({viewport:{width:1366,height:900},locale:'es-ES'});
   try {
    await progressPage.goto('http://127.0.0.1:'+port);
    await progressPage.waitForFunction(()=>window.qaState&&nativeReady&&qaState().plans>0);
    await progressPage.evaluate(()=>openPlanningWorks());await progressPage.locator('#gBoard .g-bar').first().waitFor();
    const fixture=await progressPage.evaluate(()=>{
     const plan=planOf(G2.work),seed=plan.phases.find(p=>!p.is_group&&!p.milestone&&!plan.phases.some(q=>q.parent_id===p.id));
     const base={id:seed.id,start:'2026-12-10',end:'2026-12-31',duration_days:15};
     return {work:G2.work,user:session.user.id,base};
    });
    let requests=0;
    await progressPage.route('**/rest/v1/elite_plan_versions?*',async route=>{
     const query=new URL(route.request().url()).searchParams;
     assert.equal(query.get('work_id'),'eq.'+fixture.work);
     assert.equal(query.get('user_id'),'eq.'+fixture.user);
     requests++;
     await route.fulfill({json:[
      {revision:3,updated_at:'2026-12-15T23:15:00Z',phases:[fixture.base]},
      {revision:2,updated_at:'2026-12-11T12:00:00Z',phases:[{...fixture.base,end:'2026-12-29',duration_days:13}]}
     ].map(row=>({...row,work_id:fixture.work,user_id:fixture.user}))});
    });
    await progressPage.evaluate(({work,base})=>{
     const plan=planOf(work);
     Object.assign(plan,{revision:4,updated_at:'2026-12-17T12:00:00Z',phases:[{...plan.phases.find(p=>p.id===base.id),...base,parent_id:null,depends_on:[],dependency_links:[],name:'Cambio de nombre posterior',observations:[{date:'2026-12-17',percent:40}]}]});
     gRender();
    },fixture);
    await progressPage.waitForFunction(()=>document.querySelector('#gvPlanningDate')?.textContent==='Fecha de Planificación: 16/12/2026');
    assert.equal(requests,1);
    const ids=await progressPage.evaluate(()=>{
     const item=gRows().find(p=>!p.is_group&&!p.milestone&&!gRows().some(q=>q.parent_id===p.id));
     const values=[40,100,0,null];
     G2.draft=values.map((percent,i)=>({...item,id:'qa-progress-'+i,name:['Cimentación','Replanteo','Montaje','Remates'][i],start:gDate(gDay('2026-12-10')+i*3),end:gDate(gDay('2026-12-26')+i*4),parent_id:null,depends_on:[],dependency_links:[],weight:25,activity_status:percent===100?'done':'pending',observations:percent==null?[]:[{date:planningToday(),percent}]}));
     gRender();return G2.draft.map(p=>p.id);
    });
    const check=async()=>{
     const got=await progressPage.evaluate(ids=>ids.map(id=>{
      const bar=document.querySelector('[data-bar="'+id+'"]'),fill=bar?.querySelector('.g-actual-fill');
      return {fill:fill?.style.width??null,paint:fill?getComputedStyle(fill).backgroundColor:null,bar:bar?getComputedStyle(bar).backgroundColor:null,text:bar?.textContent.trim(),border:bar?getComputedStyle(bar).borderTop:null};
     }),ids);
     assert.deepEqual(got.map(x=>x.fill),['40%','100%',null,null]);
     for(const x of got){assert.equal(x.bar,'rgb(72, 123, 173)');assert.equal(x.border,'1px solid rgb(38, 77, 115)')}
     for(const x of got.slice(0,2)){assert.notEqual(x.paint,x.bar);assert.equal(x.text,'')}
     assert.match(await progressPage.locator('.g-footer').innerText(),/Verde: avance real · Azul: pendiente/);
    };
    await check();
    if(process.env.TC_GANTT_SCREENSHOT)await progressPage.screenshot({path:process.env.TC_GANTT_SCREENSHOT});
    await progressPage.setViewportSize({width:390,height:850});await check();
    const referenceWithProgress=await progressPage.evaluate(()=>{
     const id=window.tcGanttViewIdentity;window.tcGanttViewIdentity=()=> 'planned:qa';
     try{return gTimeline(gRows(),new Map()).includes('g-actual-fill')}finally{window.tcGanttViewIdentity=id}
    });
    assert.equal(referenceWithProgress,false);
    console.log('PASS on-screen Gantt actual progress: 40%, 100%, 0% and unmeasured; distinct paint, no bar text, and references untouched');
   } finally {await progressPage.close()}
  }
  // RF-14: use actual selectable PDFs and the pinned PDF.js with fictitious names.
  {
   const tester=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES'});
   const pdfAssets=process.env.TC_PDF_QA_ASSETS||path.dirname(require.resolve('pdfjs-dist/build/pdf.min.mjs'));
   const asPdf=stream=>{
    const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>','<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Length '+Buffer.byteLength(stream)+' >>\nstream\n'+stream+'\nendstream'];
    let out='%PDF-1.4\n';const offsets=['0000000000 65535 f '];
    objects.forEach((v,i)=>{offsets.push(String(Buffer.byteLength(out)).padStart(10,'0')+' 00000 n ');out+=(i+1)+' 0 obj\n'+v+'\nendobj\n';});
    const xref=Buffer.byteLength(out);return Buffer.from(out+'xref\n0 6\n'+offsets.join('\n')+'\ntrailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
   };
   const cell=(x,y,text)=>'BT /F1 12 Tf '+x+' '+y+' Td ('+text+') Tj ET';
   const stream=cols=>[...cols.map(([x,txt])=>cell(x,720,txt)),cell(38,695,'Empresa Ficticia PDF'),cell(235,695,'001234567'),cell(370,695,'empresa@example.test')].join('\n');
   const writeRequests=[];let consent=true;
   tester.on('request',req=>{if(req.method()!=='GET')writeRequests.push(req.url())});
   tester.on('dialog',async d=>{if(consent)await d.accept();else await d.dismiss()});
   await tester.route(url=>url.hostname==='cdnjs.cloudflare.com'&&url.pathname.startsWith('/ajax/libs/pdf.js/4.10.38/'),async route=>{
    const name=new URL(route.request().url()).pathname.split('/').at(-1);
    assert(['pdf.min.mjs','pdf.worker.min.mjs'].includes(name));
    return route.fulfill({path:path.join(pdfAssets,name),contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
   });
   try {
    await tester.goto('http://127.0.0.1:'+port);
    await tester.waitForFunction(()=>window.qaState&&nativeReady);
    await tester.evaluate(()=>eliteNavigate('suppliers'));
    await tester.getByText('Opciones',{exact:true}).click();
    await tester.getByRole('button',{name:'Importar Excel, CSV o PDF'}).click();
    const seen=(name,buffer)=>tester.locator('#ciFile').setInputFiles({name,mimeType:'application/pdf',buffer});
    const good=asPdf(stream([[38,'Empresa'],[235,'Telefono'],[370,'Correo']]));
    await seen('empresas-qa.pdf',good);
    await tester.locator('#ciStatus').filter({hasText:'1 listas'}).waitFor();
    assert.equal(await tester.locator('#ciPreview input[data-ci-col="1"]').inputValue(),'001234567');
    assert.equal(await tester.locator('#ciPreview input[data-ci-col="2"]').inputValue(),'empresa@example.test');
    assert.equal(await tester.evaluate(()=>CONTRACTORS.some(c=>c.name==='Empresa Ficticia PDF')),false);
    for(const [name,bytes] of [['sin-texto.pdf',asPdf('0.5 w 10 10 m 20 20 l S')],['importe.pdf',asPdf(stream([[38,'Empresa'],[235,'Importe'],[370,'Correo']]))]]){
     await seen(name,bytes);
     await tester.locator('#ciStatus').filter({hasText:'tabla de empresas'}).waitFor();
     assert(await tester.locator('#ciSave').isDisabled());
     assert.equal(await tester.locator('#ciPreview input').count(),0);
    }
    consent=false;await seen('rechazado.pdf',good);
    await tester.locator('#ciStatus').filter({hasText:'No se leyó el PDF'}).waitFor();
    assert(await tester.locator('#ciSave').isDisabled());
    assert.deepEqual(writeRequests.filter(url=>url.includes('elite_contractors')||url.includes('company_import')),[]);
    console.log('PASS company PDF: real PDF.js, phone leading zeros, no auto-save, safe rejection of missing or ambiguous text and denied consent');
   } finally {await tester.close()}
  }
  // Download an actual XLSX from the selected Gantt and compare with its visible rows.
  for(const viewportWidth of [390,1366]){
   const gExcel=await browser.newPage({viewport:{width:viewportWidth,height:900}});
   try{
    await gExcel.goto('http://127.0.0.1:'+port);await gExcel.waitForFunction(()=>window.qaState&&nativeReady&&qaState().plans>0);await gExcel.evaluate(()=>openPlanningWorks());await gExcel.locator('#gBoard .g-grid-row').first().waitFor();
    const expected=await gExcel.evaluate(()=>[...document.querySelectorAll('#gBoard .g-grid-row[data-row]')].map(el=>{
     const p=gRows().find(p=>p.id===el.dataset.row),progress=gProgress(p);
     return [p.name,p.start.split('-').reverse().join('/'),p.end.split('-').reverse().join('/'),Number(el.querySelector('input[type=number]').value),progress==null?null:Math.round(progress*100)/100];
    }));
    const revision=await gExcel.evaluate(()=>qaState().revision);
    await gExcel.locator('#gvMoreTools summary').click();
    const [download]=await Promise.all([gExcel.waitForEvent('download'),gExcel.getByRole('button',{name:'Exportar Excel',exact:true}).click()]);
    assert.match(download.suggestedFilename(),/^Gantt-.*\.xlsx$/);
    const bytes=fs.readFileSync(await download.path());
    const rows=await xlsxRows(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),DOMParser);
    assert.deepEqual(rows[0],['Actividad','Inicio','Fin','Días','Avance (%)']);
    assert.deepEqual(rows.slice(1).map(row=>[...row.slice(0,3),Number(row[3]),row[4]===''||row[4]==null?null:Number(row[4])]),expected);
    assert(await gExcel.locator('#gPrintButton').isVisible());assert.equal(await gExcel.evaluate(()=>qaState().revision),revision);
    console.log('PASS Excel Gantt with actual displayed workday durations',viewportWidth,rows.length-1);
   }finally{await gExcel.close()}
  }
  {
   for(const width of [320,390,1366]){
    const p=await browser.newPage({viewport:{width,height:900}});let ask=0,discard=false;
    p.on('dialog',async d=>{assert.equal(d.message(),'¿Descartar los cambios de la incidencia?');ask++;await (discard?d.accept():d.dismiss())});
    try{
     await p.goto('http://127.0.0.1:'+port);await p.waitForFunction(()=>window.qaState&&nativeReady);
     const open=async()=>{await p.evaluate(()=>tcEditIncident());await p.locator('#incForm').waitFor()};
     const outside=async()=>{const r=await p.locator('#taskDialog').boundingBox();assert(r.x>0||r.y>0);await p.mouse.click(0,0)};
     await open();await outside();await p.locator('#incForm').waitFor({state:'detached'});assert.equal(ask,0);
     await open();await p.locator('#incDescription').fill('Borrador ficticio de incidencia');
     await p.locator('#incForm #closeTask').click();assert.equal(ask,1);
     assert.equal(await p.locator('#incDescription').inputValue(),'Borrador ficticio de incidencia');
     await p.keyboard.press('Escape');assert.equal(ask,2);assert(await p.locator('#incForm').isVisible());
     await outside();assert.equal(ask,3);assert(await p.locator('#incForm').isVisible());
     discard=true;await p.keyboard.press('Escape');await p.locator('#incForm').waitFor({state:'detached'});assert.equal(ask,4);
     console.log('PASS Incidencia protect draft via X/Escape/outside',width);
    }finally{await p.close()}
   }
  }
  await page.waitForTimeout(300);
  {
   const phone=await browser.newPage({viewport:{width:390,height:850},timezoneId:'Europe/Madrid'});
   const pc=await browser.newPage({viewport:{width:1366,height:850},timezoneId:'Europe/Madrid'});
   try{
    for(const device of [phone,pc]){
     await device.goto('http://127.0.0.1:'+port);
     await device.waitForFunction(()=>window.qaState&&nativeReady&&OWN_TASKS.some(t=>t.title==='Tarea manual QA 2'));
     await device.evaluate(()=>tasks('all'));
     assert.equal(await device.locator('#homeCounts button').count(),3);
     assert.equal(await device.locator('#home-heading-gantt,.task-order-handle').count(),0);
    }
    const task=d=>d.getByRole('checkbox',{name:'Completar Tarea manual QA 2',exact:true});
    await task(phone).click();
    const start=Date.now();
    await phone.locator('.tc-resolution-modal').getByRole('button',{name:'Completar',exact:true}).click();
    await task(phone).waitFor({state:'detached',timeout:5000});
    const local=Date.now()-start;
    await task(pc).waitFor({state:'detached',timeout:9000});
    const remote=Date.now()-start;
    await pc.evaluate(()=>tasks('done'));
    const reopen=pc.getByRole('checkbox',{name:'Reabrir Tarea manual QA 2',exact:true});
    await reopen.waitFor();const again=Date.now();await reopen.click();
    await task(phone).waitFor({state:'visible',timeout:9000});
    console.log('SYNC QA ms local, phone to PC, PC to phone',local,remote,Date.now()-again);
   }finally{await phone.close();await pc.close()}
  }
  for(const width of [390,1366]){
   const taskPage=await browser.newPage({viewport:{width,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
   try{
    await taskPage.goto('http://127.0.0.1:'+port);
    await taskPage.waitForFunction(()=>window.qaState&&qaState().plans>0&&nativeReady);
    const metric=await taskPage.evaluate(()=>{
     const format=Intl.DateTimeFormat;let constructions=0;
     Intl.DateTimeFormat=new Proxy(format,{construct(target,args){
      if(args[0]==='sv-SE'&&args[1]?.timeZone==='Europe/Madrid')constructions++;
      return Reflect.construct(target,args);
     }});
     try{
      const today=new format('sv-SE',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const days=[-1,0,1].map(delta=>new Date(Date.parse(today+'T12:00:00Z')+delta*86400000).toISOString());
      OWN_TASKS=Array.from({length:450},(_,i)=>({id:'qa-task-'+i,title:'Rendimiento QA '+String(i).padStart(3,'0'),category:'personal',priority:i%10===0?'urgent':'normal',status:'pending',due_at:days[i%3]}));
      CHECKLIST_ITEMS=[];
      WORK_PLANS=[];
      taskQuery='';
      const start=performance.now();
      tasks('all');
      const rows=document.querySelectorAll('#taskResults .home-row').length;
      const groups=['overdue','today','future'].map(key=>document.querySelectorAll('#home-'+key+' .home-row').length);
      const search=document.getElementById('taskSearch');
      search.value='Rendimiento QA 099';search.dispatchEvent(new Event('input',{bubbles:true}));
      const remaining=document.querySelector('#taskResults .home-name')?.textContent.trim();
      const elapsed=performance.now()-start;
      return {rows,groups,remaining,elapsed,constructions,summer:madridDay('2026-07-01T22:05:00Z'),winter:madridDay('2026-12-01T22:05:00Z')};
     }finally{Intl.DateTimeFormat=format;}
    });
    console.log('Tareas '+width+'px (Chromium): '+JSON.stringify(metric));
    assert.equal(metric.rows,450);
    assert.deepEqual(metric.groups,[150,150,150]);
    assert.equal(metric.remaining,'Rendimiento QA 099');
    assert.equal(metric.summer,'2026-07-02');
    assert.equal(metric.winter,'2026-12-01');
    assert(metric.constructions<=1,'Tareas reuses the Madrid civil-date formatter across rendering and search');
   }finally{await taskPage.close();}
  }

  const denseProgress=await page.evaluate(()=>{
   const iso=n=>new Date(Date.UTC(2025,0,1+n)).toISOString().slice(0,10),last=iso(540);
   let reads=0;
   const phases=Array.from({length:600},(_,i)=>({id:'curve-qa-'+i,start:iso(0),end:last,
    get weight(){reads++;return i<500?.2:0;},
    observations:[{date:iso(0),percent:0},{date:iso(1+i%540),percent:20+i%70}]}));
   // Extend the window with all 540 days measured without changing adjacent rows.
   phases[0].observations.push(...Array.from({length:540},(_,i)=>({date:iso(i+1),percent:i/6})));
   const plan={phases,baseline:[]},start=performance.now();
   const chart=TCEconomy.curve(plan,last),stats={elapsed:performance.now()-start,reads,points:chart.points.length};
   for(const day of [0,1,30,270,500,540]){
    const sample=chart.points.find(row=>row.date===iso(day)),before=TCEconomy.physicalMeasurement(plan,iso(day));
    if(sample.real!==before.value||sample.partial===before.complete)throw Error('Different physical result on day '+day);
   }
   return stats;
  });
  console.log('Curva física con 600 actividades y 541 mediciones: '+JSON.stringify(denseProgress));
  assert.equal(denseProgress.points,542);
  assert(denseProgress.reads<=600,'Weights should be read once per activity, not for each measured day');

  const menus=await page.evaluate(()=>{
   const fire=el=>{const e=new MouseEvent('contextmenu',{bubbles:true,cancelable:true});el.dispatchEvent(e);return e.defaultPrevented};
   const board=document.querySelector('.g-board'),name=board.querySelector('.g-name b'),bar=board.querySelector('.g-bar');
   const result={name:fire(name),bar:fire(bar),outside:fire(document.querySelector('.elite-header'))};
   for(const [key,tag,type] of [['date','input','date'],['text','input','text'],['range','input','range'],['textarea','textarea'],['editable','span']]){const el=document.createElement(tag);if(type)el.type=type;if(key==='editable')el.contentEditable='true';board.append(el);result[key]=fire(el);el.remove()}
   return result;
  });
  assert.deepEqual(menus,{name:true,bar:true,outside:false,date:false,text:false,range:true,textarea:false,editable:false},'Board suppresses native search without blocking text/date editing or other tools');

  await page.evaluate(async()=>{const rows=gHydrate(gRows());for(const row of rows)row.contractor_id=null;await gCommit(rows,{reschedule:false,reason:'QA: prueba aislada sin asignaciones'})});
  const operational=await page.evaluate(()=>JSON.stringify(planOf(G2.work).phases));
  const costAtApproval=await page.evaluate(async()=>{
   const day=offset=>TCWorkCalendar.date(TCWorkCalendar.day(planningToday())+offset);
   const date=day(-1);
   const [offer]=await eliteRequest('/rest/v1/tc_cost_forecast_snapshots',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({work_id:G2.work,snapshot_type:'offer',as_of:date,total_cost:45000,forecast_revenue:50000,cost_includes_indirect:false})});
   const work=G2.work;eliteNavigate('tasks');openPlanning(work);await tcGanttAwaitReferences();
   return {id:offer.id,date,earlier:day(-2),work};
  });
  async function approve(){await page.click('#gvApprove');await page.fill('#gvTimeImpact','Sin variación autorizada');await page.fill('#gvCostImpact','Sin costes vinculados');await page.click('#gvRevision button.dark');await page.waitForFunction(()=>!document.querySelector('#gvRevision'));}
  await page.selectOption('#gvKind','contractual');await page.click('#gvNew');await page.fill('#gvTitle','Contrato QA V0');await page.fill('#gvScope','Alcance QA');await page.fill('#gvReason','Original cliente QA');
  const draftWrite=url=>url.pathname.endsWith('/rpc/tc_save_gantt_reference');
  const draftRead=url=>url.pathname.endsWith('/rest/v1/elite_work_plans')&&url.searchParams.get('work_id')==='eq.'+costAtApproval.work;
  let draftWrites=0,draftReads=0,draftCommitted=false;
  await page.route(draftWrite,async route=>{
   draftWrites++;
   const response=await route.fetch();assert(response.ok(),await response.text());
   draftCommitted=true;await route.abort('failed');
  });
  await page.route(draftRead,async route=>{
   if(draftCommitted&&++draftReads===1)return route.abort('failed');
   return route.continue();
  });
  await page.click('#gvRevision button.dark');
  await page.locator('#gvError').filter({hasText:/./}).waitFor();
  assert.match(await page.locator('#gvError').textContent(),/Borrador sin confirmar/);
  assert.equal(draftReads,1,'When creation might have committed, verify the draft by reading the plan');
  await page.fill('#gvTitle','Contrato QA cambiado antes de confirmar');
  await page.click('#gvRevision button.dark');
  await page.locator('#gvError').filter({hasText:'El borrador anterior ya existe con datos distintos.'}).waitFor();
  assert.equal(draftWrites,1,'An altered draft cannot resubmit a creation that already committed');
  await page.fill('#gvTitle','Contrato QA V0');
  await page.click('#gvRevision button.dark');
  await page.waitForFunction(()=>!document.querySelector('#gvRevision'));
  await page.unroute(draftWrite);await page.unroute(draftRead);
  assert.equal(draftWrites,1,'Readback of the exact draft avoids a second write');
  assert.equal(await page.evaluate(()=>planOf(G2.work).reference_versions.filter(v=>v.kind==='contractual').length),1);

  assert((await page.locator('#gvVersion').innerText()).includes('Borrador'));
  const leaf=await page.evaluate(()=>gRows().find(p=>!TCGantt.isGroup(gRows(),p)).id);
  await page.evaluate(id=>gEdit(id),leaf);await page.fill('#gaName','Nombre contractual independiente');
  let editWrites=0,editReads=0,editCommitted=false;
  await page.route(draftWrite,async route=>{
   editWrites++;
   const response=await route.fetch();assert(response.ok(),await response.text());
   editCommitted=true;await route.abort('failed');
  });
  await page.route(draftRead,async route=>{
   if(editCommitted&&++editReads===1)return route.abort('failed');
   return route.continue();
  });
  await page.click('#gActivityForm button.dark');
  await page.locator('#gaError').filter({hasText:/./}).waitFor();
  assert.match(await page.locator('#gaError').textContent(),/Borrador sin confirmar/);
  assert.equal(editReads,1);
  await page.fill('#gaName','Nombre distinto sin confirmar');
  await page.click('#gActivityForm button.dark');
  await page.locator('#gaError').filter({hasText:'El borrador anterior ya existe con datos distintos.'}).waitFor();
  assert.equal(editWrites,1);
  await page.fill('#gaName','Nombre contractual independiente');
  await page.click('#gActivityForm button.dark');
  await page.waitForFunction(()=>!document.querySelector('#gActivityForm'));
  await page.unroute(draftWrite);await page.unroute(draftRead);
  assert.equal(editWrites,1,'An existing contractual draft edit reads the matching save rather than resubmitting');
  assert.equal(await page.evaluate(id=>gRows().find(p=>p.id===id).name,leaf),'Nombre contractual independiente');

  assert.equal(await page.evaluate(()=>JSON.stringify(planOf(G2.work).phases)),operational,'Reference edit never writes operational phases');
  await page.click('#gvApprove');await page.fill('#gvTimeImpact','Sin variación autorizada');await page.fill('#gvCostImpact','Oferta con fecha efectiva');
  await page.selectOption('#gvCost',costAtApproval.id);
  await page.fill('#gvDate',costAtApproval.earlier);
  const referenceApproval=url=>url.pathname.endsWith('/rpc/tc_save_gantt_reference');
  let approvalWrites=0;
  await page.route(referenceApproval,route=>{approvalWrites++;return route.continue()});
  await page.click('#gvRevision button.dark');
  await page.locator('#gvError').filter({hasText:'El coste vinculado es posterior a la fecha de aprobación.'}).waitFor({timeout:5000});
  assert.equal(approvalWrites,0);
  assert.equal(await page.locator('#gvCost').inputValue(),costAtApproval.id,'The invalid attempt keeps the selected record so the user can fix the date');
  await page.fill('#gvDate',costAtApproval.date);
  let lostApproval=false,failConfirmation=true;
  await page.unroute(referenceApproval);
  await page.route(referenceApproval,async route=>{
   approvalWrites++;
   const response=await route.fetch();assert(response.ok(),await response.text());
   lostApproval=true;
   await route.abort('failed');
  });
  const approvalRead=url=>url.pathname.endsWith('/rest/v1/elite_work_plans')&&url.searchParams.get('work_id')==='eq.'+costAtApproval.work;
  await page.route(approvalRead,async route=>{
   if(lostApproval&&failConfirmation){failConfirmation=false;await route.abort('failed');return;}
   await route.continue();
  });
  await page.click('#gvRevision button.dark');
  await page.locator('#gvError').filter({hasText:'Aprobación sin confirmar.'}).waitFor();
  assert.equal(approvalWrites,1);
  await page.fill('#gvCostImpact','Otro impacto no aprobado');
  await page.click('#gvRevision button.dark');
  await page.locator('#gvError').filter({hasText:'La aprobación anterior ya existe con datos distintos.'}).waitFor();
  assert.equal(approvalWrites,1,'Changing the draft must not resubmit or adopt another snapshot');
  await page.fill('#gvCostImpact','Oferta con fecha efectiva');
  await page.click('#gvRevision button.dark');
  await page.waitForFunction(()=>!document.querySelector('#gvRevision'));
  await page.unroute(referenceApproval);
  await page.unroute(approvalRead);
  assert.equal(approvalWrites,1,'A matching effective date can be approved even if the cost was registered later');
  assert(await page.evaluate(({work,id,date})=>planOf(work).reference_versions.some(v=>v.status==='approved'&&v.economic_id===id&&v.approved_date===date),costAtApproval));
  assert((await page.locator('#gvVersion').innerText()).includes('Aprobada'));await page.screenshot({path:path.join(dir,'gantt-contractual.png')});await page.evaluate(id=>gSelectRow(id),leaf);assert(await page.locator('.g-grid-row[data-row="'+leaf+'"] input[type=date]').evaluateAll(els=>els.every(el=>el.disabled)),'Approved reference dates remain disabled after selection');await page.evaluate(id=>gEdit(id),leaf);assert.equal(await page.locator('#gActivityForm').count(),0,'Approved version is protected');
  await page.selectOption('#gvKind','planned');await page.click('#gvNew');await page.fill('#gvTitle','Planificación QA V1');await page.fill('#gvScope','Alcance QA');await page.fill('#gvReason','Revisión planificada QA');await page.click('#gvRevision button.dark');await page.waitForFunction(()=>!document.querySelector('#gvRevision'));await approve();assert((await page.locator('#gvVersion').innerText()).includes('V1'));
  await page.selectOption('#gvKind','updated');assert(await page.locator('.gv-contractual').count()>0);assert(await page.locator('.gv-planned').count()>0);
  await page.locator('.gv-reference-menu summary').click();
  const plannedToggle=page.locator('button[data-gv-toggle="planned"]');
  assert.equal(await plannedToggle.getAttribute('aria-pressed'),'true');
  await plannedToggle.click();
  assert.equal(await plannedToggle.getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('.gv-planned').count(),0);
  await plannedToggle.click();
  assert(await page.locator('.gv-planned').count()>0);
  await plannedToggle.click();
  await page.locator('#gvCloseCompare').click();
  assert.equal(await page.locator('.gv-reference-menu').getAttribute('open'),null);
  assert.equal(await page.locator('.gv-reference').count(),0,'Leaving comparison turns off both references');
  assert.equal(await page.evaluate(()=>tcGanttPrintContext().references.length),0,'Print uses the visible comparison state');
  await page.locator('.gv-reference-menu summary').click();
  await page.locator('[data-gv-toggle="contractual"]').click();
  await plannedToggle.click();
  const closedDuringRedraw=await page.evaluate(()=>{
   document.querySelector('.gv-reference-menu summary').click();
   gRender();
   return {open:document.querySelector('.gv-reference-menu').open,references:tcGanttPrintContext().references.length};
  });
  assert.deepEqual(closedDuringRedraw,{open:false,references:2},'Closing the disclosure during a redraw preserves explicit choices and keeps it closed');
  await page.waitForFunction(()=>{const el=document.querySelector('.g-grid-row .g-name b');return !!el?.isConnected&&getComputedStyle(el).userSelect==='none'});
  await page.setViewportSize({width:390,height:900});
  if(await page.locator('#gvMoreTools[open]').count())await page.locator('#gvMoreTools > summary').click();
  if(await page.locator('.gv-reference-menu[open]').count())await page.locator('.gv-reference-menu summary').click();
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   // Resize, details toggle and planning fetches can redraw together. Assert the settled
   // row without measuring controls from different or temporarily expanded renders.
   await page.waitForFunction(()=>{
    const bar=document.querySelector('.g-clean.gv-compact-updated .gv-controls');
    if(!bar||bar.querySelector(':scope > details[open]'))return false;
    const keys=['#gvKind','.gv-reference-menu summary','#gPrintButton','#gvMoreTools summary'];
    const rects=keys.map(key=>bar.querySelector(key)?.getBoundingClientRect()),first=rects[0];
    const secondary=bar.querySelector('#gvProgressSwitch');
    return !!first&&!!secondary&&rects.every(r=>r&&Math.abs(r.top-first.top)<=2&&r.width>0&&r.left>=0&&r.right<=innerWidth)&&!secondary.getClientRects().length;
   },null,{timeout:5000}).catch(async e=>{
    console.error('Compact Gantt measurements at '+width,await page.evaluate(()=>{const bar=document.querySelector('.g-clean.gv-compact-updated .gv-controls');return bar&&{display:getComputedStyle(bar).display,available:bar.clientWidth,controls:[...bar.children].map(c=>{const r=(c.querySelector('summary')||c).getBoundingClientRect();return [c.id||c.className,c.hasAttribute('open'),r.top,r.width]})}}));
    throw e;
   });
   await page.screenshot({path:path.join(dir,'gantt-toolbar-'+width+'.png')});
  }
  await page.setViewportSize({width:390,height:900});
  const headerHeight=await page.locator('.elite-header').evaluate(el=>el.offsetHeight);
  assert(headerHeight<=106,'Mobile header exceeds two compact rows');
  await page.evaluate(()=>eliteNavigate('tasks'));
  assert.equal(await page.locator('.elite-header').evaluate(el=>el.offsetHeight),headerHeight,'Header height changes between tools');
  await page.setViewportSize({width:1366,height:900});
  await page.evaluate(()=>openPlanningWorks());
  await page.waitForSelector('#gvKind');
  assert.equal(await page.locator('#gWeights,#phaseWeight0,[data-gv-weight]').count(),0,'Gantt does not expose a duplicate weight editor');
  assert.doesNotMatch(await page.locator('.g-clean').innerText(),/Ponderación de partidas|Ponderación:/,'Weight editing and source labels stay in Control de Avance');
  const pre=await page.evaluate(()=>gRows().filter(p=>!TCGantt.isGroup(gRows(),p))[1].id),before=await page.evaluate(()=>({rev:planOf(G2.work).revision,count:gRows().length,ids:OWN_TASKS.map(t=>t.id)}));
  await openSecondary(page,'button[onclick="gNew()"]');await page.fill('#gvName','Actividad insertada QA');await page.selectOption('#gvPre',pre);await page.fill('#gvLag','-1');await page.click('#gvNewActivity button.dark');await page.waitForFunction(count=>planOf(G2.work).phases.length===count+1,before.count);
  const created=await page.evaluate(()=>gRows().find(p=>p.name==='Actividad insertada QA'));assert.equal(created.dependency_links[0].lag,-1);
  await page.getByLabel('Deshacer',{exact:true}).click();await page.waitForFunction(count=>planOf(G2.work).phases.length===count,before.count);
  await page.getByLabel('Rehacer',{exact:true}).click();await page.waitForFunction(count=>planOf(G2.work).phases.length===count+1,before.count);
  assert.equal(await page.evaluate(id=>gRows().find(p=>p.id===id).task_id,created.id),created.task_id,'Redo reuses the same task');
  // Adding a milestone must preserve a manual distribution on real activities.
  const beforeMilestone=await page.evaluate(async()=>{
   const rows=gHydrate(gRows()),leaves=TCGantt.leaves(rows).filter(p=>!p.milestone),weights=TCWeights.allocate(leaves.map((p,i)=>i===0?0:i+2));
   leaves.forEach((p,i)=>{p.weight=weights[i];p.weight_source='manual';p.weight_reference=null;});
   if(!await gCommit(rows,{reschedule:false}))throw Error(G2.message);
   const plan=planOf(G2.work);
   return {weights:Object.fromEntries(TCGantt.leaves(plan.phases).filter(p=>!p.milestone).map(p=>[p.id,p.weight])),refs:JSON.stringify(plan.reference_versions),revision:plan.revision,count:plan.phases.length};
  });
  await openSecondary(page,'button[onclick="gNew()"]');
  await page.fill('#gvName','Actividad manual QA');
  await page.click('#gvNewActivity button.dark');
  await page.waitForFunction(count=>planOf(G2.work).phases.length===count+1,beforeMilestone.count);
  const manualAddition=await page.evaluate(()=>({
   rows:TCGantt.leaves(gRows()).filter(p=>!p.milestone),
   newRow:gRows().find(p=>p.name==='Actividad manual QA')
  }));
  for(const [id,weight] of Object.entries(beforeMilestone.weights))assert.equal(manualAddition.rows.find(p=>p.id===id)?.weight,weight,'Adding an activity preserves every manual share');
  assert.equal(manualAddition.newRow.weight,0,'A new activity gets no fabricated manual share');
  assert.match(await page.evaluate(()=>G2.message),/conservar las ponderaciones manuales/i);
  await page.getByLabel('Deshacer',{exact:true}).click();
  await page.waitForFunction(count=>gRows().length===count, beforeMilestone.count);
  await openSecondary(page,'button[onclick="gNew()"]');
  await page.fill('#gvName','Hito contractual de control QA');
  await page.selectOption('#gvPre',created.id);
  await page.selectOption('#gvNext','');
  await page.locator('#gvNewActivity details summary').click();
  await page.locator('#gvMilestone').check();
  await page.click('#gvNewActivity button.dark');
  await page.waitForFunction(()=>!document.querySelector('#gvNewActivity')||!!document.querySelector('#gvNewError')?.textContent);
  assert.equal(await page.locator('#gvNewActivity').count(),0,await page.locator('#gvNewError').allTextContents().then(x=>x.join(' ')));
  const afterMilestone=await page.evaluate(()=>{
   const plan=planOf(G2.work),hito=plan.phases.find(p=>p.name==='Hito contractual de control QA');
   return {weights:Object.fromEntries(TCGantt.leaves(plan.phases).filter(p=>!p.milestone).map(p=>[p.id,p.weight])),refs:JSON.stringify(plan.reference_versions),revision:plan.revision,hito};
  });
  assert.deepEqual(afterMilestone.weights,beforeMilestone.weights);
  assert.equal(afterMilestone.refs,beforeMilestone.refs);
  assert.equal(afterMilestone.hito.weight,0);assert.equal(afterMilestone.hito.start,afterMilestone.hito.end);
  assert.deepEqual(afterMilestone.hito.depends_on,[created.id]);
  await page.getByLabel('Deshacer',{exact:true}).click();
  await page.waitForFunction(id=>!planOf(G2.work).phases.some(p=>p.id===id),afterMilestone.hito.id);
  const revision=await page.evaluate(()=>planOf(G2.work).revision);

  const position=await page.locator('#gBoard').evaluate(board=>{board.scrollLeft=40;board.scrollTop=25;return {left:board.scrollLeft,top:board.scrollTop}});
  assert.equal(await page.locator('#gWeights,.g-contractor,.tc-row-progress,.g-fill').count(),0);
  await openSecondary(page,'#gvProgressSwitch');
  await page.locator('#gvProgressList').waitFor();
  await page.locator('[data-gv-activate="'+created.id+'"]').click();
  assert.equal(await page.locator('.gv-progress-bar.is-editing').count(),1);
  await page.evaluate(id=>{const el=document.querySelector('[data-gv-progress="'+id+'"]');for(const percent of [10,20,35,55]){el.value=String(percent);el.dispatchEvent(new Event('input',{bubbles:true}))}el.dispatchEvent(new Event('change',{bubbles:true}))},created.id);
  await page.waitForFunction(rev=>planOf(G2.work).revision===rev+1,revision);assert.equal(await page.evaluate(id=>gProgress(planOf(G2.work).phases.find(p=>p.id===id)),created.id),55);
  await page.getByLabel('Deshacer',{exact:true}).click();await page.waitForFunction(id=>gProgress(planOf(G2.work).phases.find(p=>p.id===id))!==55,created.id);
  const confirmed=await page.evaluate(id=>({value:gProgress(planOf(G2.work).phases.find(p=>p.id===id)),revision:planOf(G2.work).revision}),created.id);
  await page.route('**/rest/v1/rpc/elite_save_gantt',route=>route.fulfill({status:500,contentType:'application/json',body:JSON.stringify({message:'Fallo simulado de guardado QA'})}));
  await page.locator('[data-gv-activate="'+created.id+'"]').click();
  await page.evaluate(id=>{const input=document.querySelector('[data-gv-progress="'+id+'"]');input.value='65';input.dispatchEvent(new Event('input',{bubbles:true}));input.dispatchEvent(new Event('change',{bubbles:true}))},created.id);
  await page.waitForFunction(()=>!G2.busy&&G2.error&&G2.draft===null);
  assert.equal(await page.evaluate(()=>planOf(G2.work).revision),confirmed.revision);
  assert.equal(await page.evaluate(id=>gProgress(planOf(G2.work).phases.find(p=>p.id===id)),created.id),confirmed.value);
  assert.equal(await page.locator('[data-gv-progress="'+created.id+'"]').inputValue({timeout:2000}),'65','An unconfirmed write must keep the original slider draft');
  await page.getByRole('button',{name:'Descartar edición',exact:true}).click();
  await page.locator('[data-gv-progress="'+created.id+'"]').waitFor({state:'detached'});
  await page.unroute('**/rest/v1/rpc/elite_save_gantt');
  const editBar=page.locator('[data-gv-activate="'+created.id+'"]'),slider=page.locator('[data-gv-progress="'+created.id+'"]');
  await editBar.focus();await editBar.press('Enter');
  const starting=Number(await slider.inputValue());
  for(let i=0;i<4;i++)await slider.press('ArrowRight');
  assert.equal(Number(await slider.inputValue()),starting+4);
  assert.equal(await page.evaluate(()=>planOf(G2.work).revision),confirmed.revision,'Arrow keys keep one pending draft');
  await slider.press('Escape');
  await slider.waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>planOf(G2.work).revision),confirmed.revision,'Escape must not write');
  await editBar.focus();await editBar.press('Enter');
  for(let i=0;i<4;i++)await slider.press('ArrowRight');
  await slider.press('Enter');
  await page.waitForFunction(rev=>planOf(G2.work).revision===rev+1,confirmed.revision);
  assert.equal(await page.evaluate(id=>gProgress(planOf(G2.work).phases.find(p=>p.id===id)),created.id),starting+4);
  await editBar.focus();await editBar.press('Enter');
  await slider.press('ArrowRight');await slider.press('Tab');
  await page.waitForFunction(rev=>planOf(G2.work).revision===rev+2,confirmed.revision);
  assert.equal(await page.evaluate(id=>gProgress(planOf(G2.work).phases.find(p=>p.id===id)),created.id),starting+5);
  await openSecondary(page,'#gvProgressSwitch');
  const returned=await page.locator('#gBoard').evaluate(board=>({left:board.scrollLeft,top:board.scrollTop}));
  assert.deepEqual(returned,position);

  // The actual RPC writes to the isolated database, then Chromium loses its response.
  await openSecondary(page,'#gvProgressSwitch');
  const progressRpc='**/rest/v1/rpc/elite_save_gantt';
  const progressRead=url=>url.pathname.endsWith('/rest/v1/elite_work_plans')&&url.searchParams.get('work_id')==='eq.'+progressWork;
  const progressWork=await page.evaluate(()=>G2.work);
  let progressWrites=0,blockProgressRead=false,outcome='saved',requests=[];
  await page.route(progressRead,route=>blockProgressRead?route.abort():route.fallback());
  await page.route(progressRpc,async route=>{
   progressWrites++;const body=route.request().postDataJSON();requests.push(body);
   if(outcome==='not-sent'){blockProgressRead=true;return route.abort()}
   if(outcome==='saved'||outcome==='competing'){
    const postData=outcome==='competing'?{...body,new_phases:body.new_phases.map(row=>row.id===created.id?
     {...row,observations:row.observations.map(obs=>obs.date===measurementDay?{...obs,percent:83}:obs)}:row)}:body;
    const result=await route.fetch({postData});assert.equal(result.ok(),true);
    blockProgressRead=true;return route.abort();
   }
   return route.fallback();
  });
  const measurementDay=await page.evaluate(()=>planningToday());
  const currentMeasurements=()=>page.evaluate(({id,day})=>{
   const plan=planOf(G2.work),row=plan.phases.find(row=>row.id===id);
   return {rev:plan.revision,percent:gProgress(row),observations:row.observations.filter(o=>o.date===day)};
  },{id:created.id,day:measurementDay});
  const submitProgress=async value=>{
   await editBar.click();
   await page.evaluate(({id,value})=>{const el=document.querySelector('[data-gv-progress="'+id+'"]');el.value=String(value);el.dispatchEvent(new Event('input',{bubbles:true}));el.dispatchEvent(new Event('change',{bubbles:true}))},{id:created.id,value});
   await page.getByText('Avance sin confirmar: '+value+' %',{exact:true}).waitFor();
   assert.equal(await slider.inputValue(),String(value));assert.equal(await slider.isDisabled(),true);
  };
  const verifyProgress=page.getByRole('button',{name:'Comprobar avance',exact:true});
  const discardProgress=page.getByRole('button',{name:'Descartar edición',exact:true});
  const beforeLost=await currentMeasurements();
  await submitProgress(71);
  assert.deepEqual(await currentMeasurements(),beforeLost);
  await openSecondary(page,'#gvProgressSwitch');
  await page.locator('#gvProgressList').waitFor();
  assert.equal(progressWrites,1,'Returning must not silently retry');
  blockProgressRead=false;
  await verifyProgress.click();await verifyProgress.waitFor({state:'detached'});
  assert.equal(progressWrites,1,'A confirmed save must not write twice');
  assert.deepEqual(await currentMeasurements(),{rev:beforeLost.rev+1,percent:71,observations:[{date:measurementDay,percent:71}]});

  outcome='not-sent';await submitProgress(77);
  outcome='retry';blockProgressRead=false;
  await verifyProgress.click();await verifyProgress.waitFor({state:'detached'});
  assert.equal(progressWrites,3);assert.deepEqual(requests[1],requests[2],'The retry must use the exact original payload');
  assert.deepEqual(await currentMeasurements(),{rev:beforeLost.rev+2,percent:77,observations:[{date:measurementDay,percent:77}]});

  outcome='competing';await submitProgress(80);
  blockProgressRead=false;
  await verifyProgress.click();
  await page.waitForFunction(()=>!G2.busy&&G2.error&&G2.message.includes('lectura no coincide'));
  assert.equal(progressWrites,4,'A revision with different content must never trigger another write');
  await discardProgress.click();await discardProgress.waitFor({state:'detached'});
  assert.equal(progressWrites,4);
  assert.deepEqual(await currentMeasurements(),{rev:beforeLost.rev+3,percent:83,observations:[{date:measurementDay,percent:83}]});
  await page.unroute(progressRead);await page.unroute(progressRpc);
  console.log('PASS Gantt progress recovery: no duplicate after lost response and read; exact retry when not written; concurrent progress survives discard.');
  await openSecondary(page,'#gvProgressSwitch');

  const protectedBefore=await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions));
  await page.selectOption('#gvKind','planned');
  const protectedView=await page.locator('#gvVersion').inputValue();
  await openSecondary(page,'#gvProgressSwitch');
  const outsideRevision=await page.evaluate(()=>planOf(G2.work).revision);
  await page.locator('[data-gv-activate="'+created.id+'"]').click();
  await page.evaluate(id=>{const input=document.querySelector('[data-gv-progress="'+id+'"]');input.value='45';input.dispatchEvent(new Event('input',{bubbles:true}))},created.id);
  await page.getByRole('columnheader',{name:'Subcontrata',exact:true}).click();
  await page.waitForFunction(rev=>planOf(G2.work).revision===rev+1,outsideRevision);
  assert.equal(await page.evaluate(id=>gProgress(planOf(G2.work).phases.find(p=>p.id===id)),created.id),45);
  await page.locator('.gv-progress-bar.is-editing').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions)),protectedBefore);
  await openSecondary(page,'#gvProgressSwitch');
  assert.equal(await page.locator('#gvKind').inputValue(),'planned');
  assert.equal(await page.locator('#gvVersion').inputValue(),protectedView);
  await page.selectOption('#gvKind','updated');
  const workForWeights=await page.evaluate(()=>G2.work);
  const weightsFixture=await page.evaluate(work=>({day:planningToday(),id:TCGantt.leaves(planOf(work).phases).find(p=>!p.milestone).id,reference:TCGanttVersions.activePlan(planOf(work),planningToday()).reference_version}),workForWeights);
  assert.equal(weightsFixture.reference,1,'This work has a formal Planificación V1');
  const weightsForecastRoute=url=>url.pathname.endsWith('/tc_cost_forecast_snapshots')&&url.searchParams.get('work_id')==='eq.'+workForWeights;
  await page.route(weightsForecastRoute,route=>route.fulfill({json:[{
   id:'qa-sheet-after-weights',as_of:weightsFixture.day,created_at:weightsFixture.day+'T08:00:00Z',snapshot_type:'worksheet',
   worksheet_meta:{actual_cost:0,remaining_cost:1000,totals:{offer:900,initial:950,updated:1000},input:{
    actual_mode:'manual',includes_indirect:{offer:false,initial:false,updated:false},
    rows:[{activity_id:weightsFixture.id,offer:900,initial:950,updated:1000}]
   }}
  }]}));
  await page.evaluate(work=>tcOpenEconomy(work,'weights'),workForWeights);
  await page.locator('[data-w-index="0"]').fill('20');await page.locator('[data-w-index="0"]').dispatchEvent('change');
  assert((await page.locator('#ecWeightsTotal').innerText()).includes('100,00'));
  await page.click('#ecWeightsSave');await page.waitForFunction(()=>!document.querySelector('#ecWeightsForm'));
  assert.equal(await page.evaluate(work=>TCGantt.leaves(planOf(work).phases).find(p=>!p.milestone).weight,workForWeights),20);
  await page.locator('#ecEntryToggle').click();
  assert.equal(await page.locator('.ec-progress .ec-source').first().innerText(),'Planificación V1','The approved reference survives a save in the same open view');
  await page.locator('#ecParts summary').click();
  assert.equal((await page.locator('#ecParts tbody tr').first().locator('td').nth(1).innerText()).replace(/\s/g,''),'20%','The economic cutoff must use the same newly saved operating values, not the snapshot at opening');
  assert.equal(await page.evaluate(work=>JSON.stringify(planOf(work).reference_versions),workForWeights),protectedBefore);
  await page.unroute(weightsForecastRoute);
  await page.evaluate(work=>openPlanning(work),workForWeights);
  await page.evaluate(id=>gSelectRow(id),created.id);await page.click('[data-g-action=delete]');await page.waitForFunction(id=>!gRows().some(p=>p.id===id),created.id);await page.getByLabel('Deshacer',{exact:true}).click();await page.waitForFunction(id=>gRows().some(p=>p.id===id),created.id);assert.equal(await page.evaluate(id=>gRows().find(p=>p.id===id).task_id,created.id),created.task_id);
  await page.locator('[data-gv-collapse]').first().click();assert(await page.locator('.g-grid-row[hidden]').count()>0);
  await page.click('#gPrintButton');await page.waitForSelector('#gpForm');await page.fill('#gpTitle','QA Gantt completo');await page.click('#gpForm > button.light');await page.waitForSelector('#gpDownload');const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#gpDownload').click()]);const file=path.join(dir,'gantt.pdf');await download.saveAs(file);const pdf=fs.readFileSync(file,'latin1');assert(pdf.includes('/Count 1'));assert(pdf.includes('QA Gantt completo'));assert(pdf.includes('Actividad insertada QA'));assert(pdf.includes('contractual V0'));assert(pdf.includes('planificada V1'));assert.equal(await page.locator('#gpLinks').isChecked(),false);assert(!pdf.includes('0.32 0.40 0.48 RG'));assert(!/\(\d+ %\)/.test(pdf));
  await page.locator('#gpLinks').check();await page.click('#gpForm > button.light');await page.waitForSelector('#gpDownload');
  const [linkedPdf]=await Promise.all([page.waitForEvent('download'),page.locator('#gpDownload').click()]);
  assert(fs.readFileSync(await linkedPdf.path(),'latin1').includes('0.32 0.40 0.48 RG'),'Enabled PDF draws task dependencies');
  await page.evaluate(()=>closeTaskDialog());
  await page.locator('[data-gv-collapse]').first().click();for(const width of [320,360,390,768,850,1366,1920,2560,3440]){await page.setViewportSize({width,height:900});await page.waitForTimeout(250);const box=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,board:document.querySelector('#gBoard').getBoundingClientRect().height}));if(box.overflow>1)console.error('Overflow details',width,box,await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.right>document.documentElement.clientWidth+1&&getComputedStyle(e).position!=='absolute'&&!e.closest('#gBoard')}).map(e=>({tag:e.tagName,id:e.id,cls:e.className,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right})).slice(0,20)));assert(box.overflow<=1,'Horizontal page overflow at '+width);assert(box.board>=100,'Gantt too short at '+width);const compact=await page.locator('.g-grid-row:not([hidden])').first().evaluate(row=>({height:row.getBoundingClientRect().height,wrap:getComputedStyle(row.querySelector('.g-name b')).whiteSpace}));assert(compact.height<=42,'Planning row expanded at '+width);assert.equal(compact.wrap,'nowrap');const frozen=await page.evaluate(()=>{const board=document.querySelector('#gBoard'),head=board.querySelector('.g-grid-head'),top=head.getBoundingClientRect().top;board.scrollTop=180;board.scrollLeft=40;return Math.abs(head.getBoundingClientRect().top-top)});assert(frozen<=2,'Date header moved at '+width);await page.screenshot({path:path.join(dir,'gantt-'+width+'.png')})}
  await page.setViewportSize({width:390,height:900});
  await page.evaluate(()=>eliteNavigate('tasks'));
  const box=page.getByRole('checkbox',{name:'Completar Tarea manual QA 1',exact:true});
  await box.click();
  const resolution=page.locator('.tc-resolution-modal');
  await resolution.getByRole('button',{name:'Cancelar',exact:true}).click();
  assert.equal(await box.isChecked(),false);
  const heightActive=await box.locator('..').evaluate(el=>el.offsetHeight);
  await box.click();
  await resolution.getByLabel('Resolución opcional').fill('Montaje confirmado & revisado');
  await resolution.getByRole('button',{name:'Completar',exact:true}).click();
  await page.waitForFunction(()=>OWN_TASKS.find(t=>t.title==='Tarea manual QA 1')?.completed===true);
  await page.getByRole('button',{name:/Completadas/}).click();
  const completed=page.locator('.home-row').filter({hasText:'Tarea manual QA 1'});
  assert((await completed.evaluate(el=>el.offsetHeight))<=heightActive,'Resolution must not increase row height');
  assert(!(await completed.innerText()).includes('Montaje confirmado'));
  await page.locator('#taskSearch').fill('montaje confirmado');
  await completed.getByRole('button',{name:'Ver resolución'}).click();
  assert((await page.locator('#taskDialog').innerText()).includes('Montaje confirmado & revisado'));
  await page.locator('#taskDialog').getByRole('button',{name:'Cerrar'}).click();
  for(const width of [320,390,1366]){
    await page.setViewportSize({width,height:900});
    assert(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  }
  await completed.getByRole('checkbox',{name:'Reabrir Tarea manual QA 1',exact:true}).click();
  await page.waitForFunction(()=>OWN_TASKS.find(t=>t.title==='Tarea manual QA 1')?.completed===false);
  const history=await page.evaluate(()=>OWN_TASKS.find(t=>t.title==='Tarea manual QA 1').completion_log);
  assert.deepEqual(history.map(e=>e.event),['completed','reopened']);
  assert.equal(history[0].comment,'Montaje confirmado & revisado');
  await page.evaluate(()=>eliteNavigate('tasks'));
  await box.click();await resolution.getByRole('button',{name:'Completar',exact:true}).click();
  await page.waitForFunction(()=>OWN_TASKS.find(t=>t.title==='Tarea manual QA 1')?.completed===true);
  const closedTask=await page.evaluate(()=>OWN_TASKS.find(t=>t.title==='Tarea manual QA 1'));
  const closeAt=closedTask.completion_log.at(-1).at;
  assert.equal(closedTask.completion_log.at(-1).comment,undefined);
  await page.getByRole('button',{name:/Completadas/}).click();
  await completed.getByRole('button',{name:'Ver resolución'}).click();
  const addResolution=page.locator('#tcAddResolution'),resolutionDraft='Resolución añadida después del cierre QA';
  await addResolution.getByLabel('Añadir resolución').fill(resolutionDraft);
  const annotateRoute=url=>url.pathname.endsWith('/rest/v1/rpc/tc_add_task_resolution');
  const annotateRead=url=>url.pathname.endsWith('/rest/v1/elite_tasks')&&url.searchParams.get('id')==='eq.'+closedTask.id;
  const annotationCalls=[];let allowRead=true,annotationReads=0,broadTaskReads=0;
  const trackReads=req=>{const url=new URL(req.url());if(req.method()==='GET'&&url.pathname.endsWith('/rest/v1/elite_tasks')&&!url.searchParams.has('id'))broadTaskReads++};
  page.on('request',trackReads);
  await page.route(annotateRead,async route=>{
   annotationReads++;
   assert.equal(new URL(route.request().url()).searchParams.get('user_id'),'eq.'+closedTask.user_id);
   if(!allowRead)return route.fulfill({status:503,json:{message:'No se pudo leer al confirmar QA'}});
   return route.continue();
  });
  await page.route(annotateRoute,async route=>{
   annotationCalls.push(route.request().postDataJSON());
   if(annotationCalls.length===1)return route.fulfill({status:503,json:{message:'No llegó el guardado QA'}});
   if(annotationCalls.length===2){
    const response=await route.fetch();
    assert(response.ok(),'The exact task resolution was committed by PostgreSQL');
    allowRead=false;return route.abort('failed');
   }
   return route.fulfill({status:500,json:{message:'Se reenviaría un guardado confirmado'}});
  });
  await addResolution.getByRole('button',{name:'Guardar resolución'}).click();
  await addResolution.getByText(/Guardado sin confirmar/).waitFor();
  assert.equal(await addResolution.locator('textarea').inputValue(),resolutionDraft);
  await addResolution.getByRole('button',{name:'Comprobar'}).click();
  await page.waitForFunction(()=>document.querySelector('#tcAddResolution button')?.disabled===false);
  assert.equal(annotationCalls.length,2);
  assert.deepEqual(annotationCalls[0],annotationCalls[1]);assert.equal(annotationCalls[0].expected_updated_at,closedTask.updated_at);
  allowRead=true;await addResolution.getByRole('button',{name:'Comprobar'}).click();
  await page.locator('#taskDialog .tc-resolution-comment').filter({hasText:resolutionDraft}).waitFor();
  assert.equal(annotationCalls.length,2,'Exact committed resolution verified without a repeated write');
  assert.equal(broadTaskReads,0,'Adding a resolution reads only the affected task');
  assert(annotationReads>=4);
  const annotated=await page.evaluate(id=>OWN_TASKS.find(t=>t.id===id),closedTask.id);
  assert.deepEqual(annotated.completion_log.map(e=>e.event),['completed','reopened','completed']);
  assert.equal(annotated.completion_log[0].comment,'Montaje confirmado & revisado');
  assert.equal(annotated.completion_log.at(-1).at,closeAt);
  assert.equal(annotated.completion_log.at(-1).comment,resolutionDraft);
  await page.unroute(annotateRead);await page.unroute(annotateRoute);page.off('request',trackReads);
  await page.locator('#taskDialog').getByRole('button',{name:'Cerrar'}).click();
  await completed.getByRole('checkbox',{name:'Reabrir Tarea manual QA 1',exact:true}).click();
  await page.waitForFunction(()=>OWN_TASKS.find(t=>t.title==='Tarea manual QA 1')?.completed===false);
  console.log('PASS task annotation: retry a confirmed unchanged task once, recover a committed note after lost response and read without resending; original closing timestamp and history preserved.');

  await page.setViewportSize({width:390,height:900});
  await page.evaluate(()=>eliteNavigate('suppliers'));
  await page.getByText('Opciones',{exact:true}).click();
  await page.getByRole('button',{name:'Importar Excel, CSV o PDF'}).click();
  await page.locator('#ciFile').setInputFiles({
   name:'empresas.csv',mimeType:'text/csv',
   buffer:Buffer.from('Empresa;Especialidad;Teléfono;Correo\nAridos QA;Obra;001234;qa@example.test\nAridos QA;Repetida;345;')
  });
  await page.waitForFunction(()=>document.querySelector('#ciStatus')?.textContent.includes('1 duplicadas'));
  await page.selectOption('#ciKind','supplier');
  await page.getByRole('button',{name:'Importar empresas',exact:true}).click();
  await page.waitForFunction(()=>CONTRACTORS.some(company=>company.name==='Aridos QA'));
  const company=page.locator('.tc-company-scroll tbody tr').filter({hasText:'Aridos QA'});
  assert.equal(await company.count(),1);
  assert((await company.innerText()).includes('001234'));
  const directoryQA=await page.evaluate(()=>{
   const original=CONTRACTORS,normalize=tcSearchNormalize,localeCompare=String.prototype.localeCompare;
   const compareDescriptor=Object.getOwnPropertyDescriptor(Intl.Collator.prototype,'compare');
   const owner=session.user.id,epoch=sessionEpoch;
   const sample=Array.from({length:850},(_,i)=>({id:'directory-qa-'+i,user_id:owner,name:'Medición QA '+(850-i),trade:i%2?'Ferralla industrial':'Pavimentos',phone:'611'+String(i).padStart(6,'0'),archived_at:i<50?'2026-11-20T00:00:00Z':null}));
   // Compute the exact pre-change search and sort first, on the same fictitious directory.
   const querySeries=['med','medicion','medición qa','medicion ferralla','611000701','sin coincidencia'];
   let normalizations=0,comparisons=0;
   tcSearchNormalize=value=>{normalizations++;return normalize(value)};
   String.prototype.localeCompare=function(...args){comparisons++;return localeCompare.apply(this,args)};
   Object.defineProperty(Intl.Collator.prototype,'compare',{...compareDescriptor,get(){const compare=compareDescriptor.get.call(this);return (...args)=>{comparisons++;return compare(...args)}}});
   const expected=[];
   const duplicateA={id:'directory-qa-tie-a',user_id:owner,name:'Medición QA 4',trade:'Pavimentos',phone:''};
   const duplicateB={...duplicateA,id:'directory-qa-tie-b',name:'Medicion QA 4'};
   try{
    CONTRACTORS=sample.concat(duplicateB,duplicateA);
    for(const term of querySeries)expected.push(CONTRACTORS.filter(row=>!row.archived_at&&tcSearchMatches(term,row.name,row.trade,row.phone)).sort((a,b)=>a.name.localeCompare(b.name,'es',{sensitivity:'base',numeric:true})||a.id.localeCompare(b.id)).map(row=>row.id));
    const baseline={normalizations,comparisons};
    normalizations=0;comparisons=0;tcSupplierTab();
    const search=document.getElementById('supplierSearch'),body=document.getElementById('supplierBody');
    const ids=()=>Array.from(document.querySelectorAll('#supplierBody [data-company]'),node=>node.dataset.company);
    const set=(term,input=search)=>{input.value=term;input.dispatchEvent(new Event('input',{bubbles:true}))};
    const results=[];let sameDOM=false,before=null;
    const start=performance.now();
    for(const [index,term] of querySeries.entries()){
     set(term);results.push(ids());
     if(index===0)before=body.firstElementChild;
     if(index===1)sameDOM=before===body.firstElementChild;
    }
    const elapsed=performance.now()-start,measured={normalizations,comparisons,elapsed};
    set('611000701');
    CONTRACTORS=CONTRACTORS.map(row=>row.id==='directory-qa-701'?{...row,phone:'911000701'}:row);
    set('911000701');const updated=ids();
    document.getElementById('supplierState').click();
    const inactive=document.getElementById('supplierSearch');set('611000001',inactive);const archived=ids();
    sessionEpoch++;session={...session,user:{...session.user,id:'stale-directory-qa'}};
    CONTRACTORS=[{id:'directory-qa-other',user_id:session.user.id,name:'Cuenta distinta',phone:'611000001'}];
    tcSupplierTab();
    set('611000001',inactive);
    const other=ids(),otherQuery=document.getElementById('supplierSearch').value;
    session={...session,user:{...session.user,id:owner}};sessionEpoch=epoch+2;
    return {expected,results,sameDOM,baseline,measured,updated,archived,other,otherQuery};
   } finally{
    CONTRACTORS=original;tcSearchNormalize=normalize;String.prototype.localeCompare=localeCompare;Object.defineProperty(Intl.Collator.prototype,'compare',compareDescriptor);tcSupplierTab();
   }
  });
  assert.deepEqual(directoryQA.results,directoryQA.expected);
  assert(directoryQA.sameDOM,'Identical results preserve DOM rows');
  assert(directoryQA.measured.normalizations*5<directoryQA.baseline.normalizations);
  assert(directoryQA.measured.comparisons<directoryQA.baseline.comparisons);
  assert.deepEqual(directoryQA.updated,['directory-qa-701']);
  assert.deepEqual(directoryQA.archived,['directory-qa-1']);
  assert.deepEqual(directoryQA.other,['directory-qa-other']);
  assert.equal(directoryQA.otherQuery,'');
  console.log('PASS directory search 852 fictitious companies: '+JSON.stringify({before:directoryQA.baseline,after:directoryQA.measured}));
  await company.click();
  await page.getByRole('button',{name:'Tarifario',exact:true}).click();
  await page.locator('#catalogConcept').click();
  await page.fill('#catalogName','Bomba estacionaria QA');
  await page.selectOption('#catalogKind','machine');
  await page.selectOption('#catalogUnit','h');
  await page.locator('#catalogSave').click();
  const concept=page.getByRole('button',{name:/Bomba estacionaria QA/});
  await concept.waitFor();
  await concept.click();
  await page.locator('#catalogActive').click();
  await page.getByText('Conceptos inactivos (1)',{exact:true}).waitFor();
  await concept.click();
  await page.locator('#catalogActive').click();
  await concept.waitFor();
  await page.locator('#closeTask').click();
  await page.locator('#closeTask').click();
  await page.getByText('Opciones',{exact:true}).click();
  await page.getByRole('button',{name:'Importar Excel, CSV o PDF'}).click();
  await page.locator('#ciFile').setInputFiles({
   name:'empresas.csv',mimeType:'text/csv',buffer:Buffer.from('Empresa;Teléfono\nAridos QA;009876')
  });
  const match=page.locator('.tc-company-import-match');
  await match.getByText('Coincidencia · se omite',{exact:true}).click();
  assert.equal(await page.locator('#ciSave').isDisabled(),true);
  assert((await match.innerText()).includes('001234 → 009876'));
  await match.getByRole('button',{name:'Actualizar datos'}).click();
  await page.locator('#ciSave').click();
  await page.waitForFunction(()=>CONTRACTORS.some(company=>company.name==='Aridos QA'&&company.phone==='009876'&&company.email==='qa@example.test'));
  assert((await company.innerText()).includes('009876'));
  await page.getByText('Opciones',{exact:true}).click();
  await page.getByRole('button',{name:'Deshacer última importación',exact:true}).click();
  await page.locator('#ciUndoSave').click();
  await page.waitForFunction(()=>CONTRACTORS.some(company=>company.name==='Aridos QA'&&company.phone==='001234'));
  assert((await company.innerText()).includes('001234'));


  await company.click();
  await page.locator('#companyIncidents').click();
  await page.locator('#tcCreateActions [data-create="incident"]').click();
  const companyId=await page.locator('#incCompany').inputValue();
  assert(companyId);
  assert.equal(await page.locator('#incFormWork').inputValue(),'');
  await page.fill('#incDescription','Entrega incompleta QA');
  const incidentRoute=url=>url.pathname.endsWith('/rest/v1/elite_incidents');
  let incidentPosts=0;
  await page.route(incidentRoute,async route=>{
   if(route.request().method()!=='POST')return route.continue();
   incidentPosts++;
   const response=await route.fetch();
   if(!response.ok())return route.fulfill({response});
   return route.abort('failed');
  });
  await page.locator('#incSave').click();
  const generalIncident=page.locator('[data-incident]').filter({hasText:'Entrega incompleta QA'});
  await generalIncident.waitFor();
  assert.equal(incidentPosts,1,'A confirmed incident create never sends a duplicate after response loss');
  await page.unroute(incidentRoute);
  assert((await generalIncident.innerText()).includes('Sin obra'));
  const incidentId=await generalIncident.getAttribute('data-incident');
  await page.setViewportSize({width:1366,height:900});
  await page.evaluate(()=>openIncidents());
  await generalIncident.click();
  assert.equal(await page.locator('#incCompany').inputValue(),companyId);
  await page.selectOption('#incStatus','resolved');
  let incidentPatches=0,confirmReadUnavailable=true;
  const thisIncident=url=>incidentRoute(url)&&url.searchParams.get('id')==='eq.'+incidentId;
  await page.route(thisIncident,async route=>{
   if(route.request().method()==='PATCH'){
    incidentPatches++;
    const response=await route.fetch();
    if(!response.ok())return route.fulfill({response});
    return route.abort('failed');
   }
   if(confirmReadUnavailable)return route.fulfill({status:503,json:{message:'Sin lectura QA'}});
   return route.continue();
  });
  await page.locator('#incSave').click();
  await page.locator('#incError').filter({hasText:'No se pudo confirmar el guardado'}).waitFor();
  assert.equal(await page.locator('#incStatus').inputValue(),'resolved');
  assert.equal(incidentPatches,1);
  confirmReadUnavailable=false;
  await page.locator('#incSave').click();
  await page.locator('[data-incident="'+incidentId+'"]').filter({hasText:'Resuelta'}).waitFor();
  assert.equal(incidentPatches,1,'A retry confirms the committed edit by ID without patching it twice');
  await page.unroute(thisIncident);
  console.log('PASS incident create and edit recover exact committed records after lost responses without duplicate writes.');
  await page.locator('#tcCreateActions [data-create="incident"]').click();
  await page.selectOption('#incCompany',companyId);
  await page.selectOption('#incFormWork',{label:'Obra de prueba A'});
  await page.selectOption('#incActivity',{label:'Actividad de prueba 1'});
  const longIncident='Incidencia de obra QA. '+'Descripción original muy larga para comprobar el resumen en móvil. '.repeat(5)+'FIN INCIDENCIA QA';
  await page.fill('#incDescription',longIncident);
  await page.locator('#incSave').click();
  const workIncident=page.locator('[data-incident]').filter({hasText:'Incidencia de obra QA'});
  await workIncident.waitFor();
  assert((await workIncident.innerText()).includes('Actividad de prueba 1'));
  await workIncident.click();
  assert((await page.locator('#incActivity option:checked').innerText()).includes('Actividad de prueba 1'));
  assert.equal(await page.locator('#incDescription').inputValue(),longIncident);
  await page.locator('#closeTask').click();
  const journalNav=page.getByRole('navigation',{name:'Partes e incidencias'});
  const journalButton=page.locator('#tcNav [data-section="followup"]');
  await page.setViewportSize({width:320,height:900});
  assert.equal(await journalButton.getAttribute('aria-label'),'Partes e incidencias');
  assert.equal(await journalButton.getAttribute('aria-current'),'page');
  assert.equal(await journalNav.getByRole('button',{name:'Incidencias',exact:true}).getAttribute('aria-pressed'),'true');
  assert.deepEqual(await page.locator('.tc-incident-table th').allTextContents(),['Fecha','Descripción','Estado']);
  const incidentPreview=workIncident.locator('b.tc-incident-preview');
  assert(await incidentPreview.evaluate(el=>el.clientHeight<el.scrollHeight),'Long incidents are clamped in the register');
  assert(await page.locator('.tc-incident-table').evaluate(table=>table.getBoundingClientRect().right<=innerWidth+2));
  const incidentDay=await workIncident.locator('time').getAttribute('datetime');
  const [incYear,incMonth,incDay]=incidentDay.split('-');
  for(const date of [incidentDay,Number(incDay)+'/'+Number(incMonth)+'/'+incYear.slice(2)]){
   await page.fill('#incSearch','aridós fin incidencia '+date);
   assert.equal(await workIncident.count(),1);
  }
  await page.fill('#incSearch','aridós fin incidencia 1/1/2000');
  assert.equal(await workIncident.count(),0);
  await page.fill('#incSearch','aridós fin incidencia');
  await page.locator('#incSummary').getByText('1 incidencia',{exact:true}).waitFor();
  assert.equal(await generalIncident.count(),0,'Search matches the full text and company name without accents');
  await openJournalFilters(page,'inc');
  await page.fill('#incFrom',incidentDay);await page.fill('#incTo',incidentDay);
  await page.selectOption('#incState','resolved');
  assert.equal(await page.locator('[data-incident]').count(),0);
  assert.equal(await page.locator('#incExport').isVisible(),false);
  await page.selectOption('#incState','open');
  await page.fill('#incTo','2000-01-01');
  assert((await page.locator('#incSummary').innerText()).includes('debe ser anterior'));
  assert.equal(await page.locator('#incExport').isVisible(),false);
  await page.fill('#incTo',incidentDay);
  assert(await page.locator('#incFilters').evaluate(el=>[...el.querySelectorAll('input,select')].every(input=>input.getBoundingClientRect().right<=innerWidth+2)));
  const incidentSheet=await exportedXlsx(page,'#incExport','#incExportXlsx');
  assert.equal(incidentSheet.length,2);
  assert(incidentSheet[1].includes(longIncident));assert(incidentSheet[1].includes('Aridos QA'));assert(!JSON.stringify(incidentSheet).includes('Entrega incompleta QA'));
  assert.equal(await page.locator('#incSearch').inputValue(),'aridós fin incidencia');
  await page.fill('#incSearch','');await page.fill('#incFrom','');await page.fill('#incTo','');await page.selectOption('#incState','all');
  console.log('PASS Incidencias: search, dates, status and Excel share the same scope and preserve the original long description at 320px');
  await page.selectOption('#incWork',{label:'Obra de prueba A'});await workIncident.waitFor();
  const incidentWork=await page.locator('#incWork').inputValue();
  await journalNav.getByRole('button',{name:'Partes',exact:true}).click();
  await page.locator('#reportWork').waitFor({state:'attached'});
  assert.equal(await page.locator('#reportWork').inputValue(),incidentWork);
  assert.equal(await journalNav.getByRole('button',{name:'Partes',exact:true}).getAttribute('aria-pressed'),'true');
  await journalNav.getByRole('button',{name:'Incidencias',exact:true}).click();
  await workIncident.waitFor();assert.equal(await page.locator('#incWork').inputValue(),incidentWork);
  await page.setViewportSize({width:1366,height:900});
  console.log('PASS Partes e incidencias: both top switches retain the work, active navigation, compact incident list and intact detail');


  await page.evaluate(id=>tcOpenCompanyIncidents(id),companyId);
  const resolvedHistory=page.locator('.tc-incident-history');
  await resolvedHistory.waitFor();
  assert.equal(await generalIncident.isVisible(),false);
  const pendingIncident=page.locator('[data-incident]').filter({hasText:'Incidencia de obra QA'});
  assert.equal(await pendingIncident.isVisible(),true);
  await resolvedHistory.getByText('Historial resuelto (1)',{exact:true}).click();
  await generalIncident.waitFor();
  assert.equal(await page.locator('[data-incident]').count(),2);
  const selectedActivity=await page.evaluate(async()=>{
   const work=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A');
   openPlanning(work.id);
   await tcGanttAwaitReferences();
   const activity=gRows().find(row=>row.name==='Actividad de prueba 1');
   gSelectRow(activity.id);
   return activity.id;
  });
  const ganttIncidentWork=await page.evaluate(()=>G2.work);
  const incidentDialogReads=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&url.searchParams.get('work_id')==='eq.'+ganttIncidentWork;
  let enteredIncidentRead,releaseIncidentRead,readGate;
  await page.route(incidentDialogReads,async route=>{enteredIncidentRead();await readGate;return route.fallback()});
  const openDelayedIncident=async()=>{
   const started=new Promise(resolve=>{enteredIncidentRead=resolve});
   readGate=new Promise(resolve=>{releaseIncidentRead=resolve});
   await page.evaluate(()=>{window.qaOpeningGanttIncident=tcQuickCreate('incident')});
   await started;
  };
  await openDelayedIncident();
  await page.evaluate(()=>gRender());
  releaseIncidentRead();
  await page.evaluate(()=>window.qaOpeningGanttIncident);
  assert.equal(await page.locator('#incActivity').inputValue({timeout:2500}),selectedActivity,'A redraw of the same Gantt must not cancel an incident form');
  assert.equal(await page.locator('#incFormWork').inputValue(),ganttIncidentWork);
  await page.locator('#closeTask').click();
  await openDelayedIncident();
  await page.evaluate(()=>openPlanning(NATIVE_WORKS.find(row=>row.name==='Obra de prueba B').id));
  releaseIncidentRead();
  await page.evaluate(()=>window.qaOpeningGanttIncident);
  assert.equal(await page.locator('#incActivity').count(),0,'Switching work must cancel the outdated incident form');
  await page.unroute(incidentDialogReads);
  await page.evaluate(async({work,id})=>{openPlanning(work);await tcGanttAwaitReferences();gSelectRow(id)},{work:ganttIncidentWork,id:selectedActivity});
  console.log('PASS quick Gantt incident: redraw keeps the selected activity; switching work cancels the outdated dialog.');
  await page.evaluate(id=>gEdit(id),selectedActivity);
  await page.selectOption('#gaContractor',companyId);
  const assignmentNotice=page.locator('.tc-assignment-incidents');
  await assignmentNotice.getByText('Incidencias detectadas (2)',{exact:true}).waitFor();
  assert.equal(await assignmentNotice.getByText('Entrega incompleta QA',{exact:true}).isVisible(),false);
  await assignmentNotice.getByText('Historial resuelto (1)',{exact:true}).click();
  assert.equal(await assignmentNotice.getByText('Entrega incompleta QA',{exact:true}).isVisible(),true);
  await page.evaluate(company=>eliteRequest('/rest/v1/elite_incidents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({contractor_id:company,incident_date:planningToday(),description:'Nueva antes de asignar QA'})}),companyId);
  await page.locator('#gActivityForm button.dark').click();
  await assignmentNotice.getByText('Incidencias detectadas (3)',{exact:true}).waitFor();
  assert.equal(await page.locator('#gActivityForm').count(),1);
  await page.locator('#gActivityForm button.dark').click();
  await page.locator('#gActivityForm').waitFor({state:'detached'});
  assert.equal(await page.evaluate(id=>gRows().find(row=>row.id===id).company_incident_review.count,selectedActivity),3);
  await page.evaluate(id=>gEdit(id),selectedActivity);
  assert.equal(await assignmentNotice.isVisible(),false);
  await page.locator('#closeTask').click();
  const checklistWork=await page.evaluate(()=>NATIVE_WORKS.find(work=>work.name==='Obra de prueba A').id);
  const checklistReads=[];
  const checklistEntry=request=>request.method()==='GET'&&['elite_work_checklist_items','elite_work_contractors','elite_tasks'].includes(new URL(request.url()).pathname.split('/').at(-1));
  const captureChecklist=request=>{
   if(!checklistEntry(request))return;
   const args=new URL(request.url());checklistReads.push({table:args.pathname.split('/').at(-1),scope:args.searchParams.get('work_id'),fields:args.searchParams.get('select')});
  };
  page.on('request',captureChecklist);
  await page.evaluate(id=>openChecklist('providers',id),checklistWork);
  await page.locator('#sheetAddRow').waitFor();
  page.off('request',captureChecklist);
  const fullTables=checklistReads.filter(row=>row.fields==='*');
  assert.deepEqual(fullTables.map(row=>row.table).sort(),['elite_tasks','elite_work_checklist_items','elite_work_contractors']);
  assert(fullTables.every(row=>row.scope==='eq.'+checklistWork));
  assert.deepEqual(checklistReads.filter(row=>row.fields!=='*').map(row=>row.fields).sort(),['user_id,work_id','user_id,work_id,section']);
  console.log('PASS checklist entry reads full rows only for the selected work and lightweight cross-work template metadata.');
  let metadataStarted,releaseMetadata,delayMetadata=true,templateReads=0;
  const waitMetadata=new Promise(resolve=>{metadataStarted=resolve}),metadataGate=new Promise(resolve=>{releaseMetadata=resolve});
  const metadataRoute=url=>url.pathname.endsWith('/rest/v1/elite_work_checklist_items')&&url.searchParams.get('select')==='user_id,work_id,section';
  await page.route(metadataRoute,async route=>{
   templateReads++;
   if(!delayMetadata)return route.fallback();
   metadataStarted();await metadataGate;
   return route.fulfill({status:503,json:{message:'No se pudieron leer plantillas externas QA'}});
  });
  const startSheetReads=checklistReads.length;
  page.on('request',captureChecklist);
  try{
   await page.evaluate(()=>{window.qaSheetRefresh=tcSheetRefresh()});
   await waitMetadata;
   await page.locator('#sheetAddRow').waitFor({timeout:1800});
   for(const type of ['prep','execution','providers','prep','providers']){
    await page.selectOption('#tcTemplateSelect',type);
    assert.equal(await page.locator('#sheetWork').inputValue(),checklistWork);
    await page.locator('#sheetAddRow').waitFor();
   }
   assert.equal(templateReads,1);
   const scoped=checklistReads.slice(startSheetReads).filter(row=>row.fields==='*');
   assert.equal(scoped.length,3,'Changing types, including providers, must not repeat full reads');
   assert(scoped.every(row=>row.scope==='eq.'+checklistWork));
   releaseMetadata();
   const retryTemplates=page.getByRole('button',{name:'Reintentar plantillas',exact:true});
   await retryTemplates.waitFor();
   const tableBody=await page.locator('.tc-sheet-table tbody').elementHandle();
   delayMetadata=false;
   await retryTemplates.click();
   await retryTemplates.waitFor({state:'detached'});
   assert.equal(await tableBody.evaluate(row=>row.isConnected),true,'Template retry must not replace the table');
   assert.equal(templateReads,2);
  }finally{releaseMetadata();await page.unroute(metadataRoute);page.off('request',captureChecklist)}
  console.log('PASS checklist and providers open with delayed external templates, switch without duplicate work reads, and retry without replacing the table.');
  await page.evaluate(id=>openChecklist('prep',id),checklistWork);
  await page.locator('#sheetAddRow').waitFor();
  const checklistEndpoint=url=>url.pathname.endsWith('/rest/v1/elite_work_checklist_items');
  const checklistPosts=[];let readBlocked=true,dropChecklist='response';
  await page.route(checklistEndpoint,async route=>{
   const req=route.request(),url=new URL(req.url());
   if(req.method()==='POST'){
    checklistPosts.push(req.postDataJSON());
    if(dropChecklist==='before'){dropChecklist='';return route.fulfill({status:503,json:{message:'Interrupción antes de guardar QA'}});}
    if(dropChecklist==='response'){
     dropChecklist='';
     const response=await route.fetch();
     assert(response.ok(),'The isolated database accepted the first creation');
     return route.abort('failed');
    }
   }
   if(req.method()==='GET'&&checklistPosts.some(record=>url.searchParams.get('id')==='eq.'+record.id)){
    assert.equal(url.searchParams.get('work_id'),'eq.'+checklistWork);
    assert.equal(url.searchParams.get('section'),'eq.prep');
    assert(url.searchParams.get('user_id')?.startsWith('eq.'));
    if(readBlocked)return route.fulfill({status:503,json:{message:'Interrupción comprobando la fila QA'}});
   }
   return route.continue();
  });
  const addChecklistRow=page.locator('#sheetAddRow');
  await addChecklistRow.click();
  await page.getByText('Comprobar fila',{exact:true}).waitFor();
  assert.equal(checklistPosts.length,1);
  const committedChecklistRow=checklistPosts[0].id;
  assert(committedChecklistRow);
  readBlocked=false;
  await page.evaluate(id=>openChecklist('execution',id),checklistWork);
  await page.evaluate(id=>openChecklist('prep',id),checklistWork);
  assert.equal(await addChecklistRow.innerText(),'Comprobar fila','Changing templates retains the same pending creation');
  await addChecklistRow.click();
  await page.locator('[data-checklist-row="'+committedChecklistRow+'"]').waitFor();
  assert.equal(checklistPosts.length,1,'A confirmed insert is not sent again');
  assert.equal(await addChecklistRow.innerText(),'+ Fila');
  dropChecklist='before';
  await addChecklistRow.click();
  await page.getByText('Comprobar fila',{exact:true}).waitFor();
  assert.equal(checklistPosts.length,2);
  const unsavedChecklistRow=checklistPosts[1].id;
  await addChecklistRow.click();
  await page.locator('[data-checklist-row="'+unsavedChecklistRow+'"]').waitFor();
  assert.equal(checklistPosts[2].id,unsavedChecklistRow,'Retrying a confirmed absent row uses the same ID');
  await page.unroute(checklistEndpoint);
  assert.deepEqual(await page.evaluate(async ids=>Promise.all(ids.map(async id=>(await readAll('elite_work_checklist_items','id=eq.'+id)).length)),[committedChecklistRow,unsavedChecklistRow]),[1,1]);
  await page.evaluate(id=>openChecklist('providers',id),checklistWork);
  await page.locator('#sheetAddRow').waitFor();
  console.log('PASS checklist rows: verify committed writes after two lost responses, resend only the same absent ID, and keep normal add afterwards.');
  await page.evaluate(id=>openChecklist('prep',id),checklistWork);
  const targetChecklistEdit=page.locator('[data-checklist-row="'+committedChecklistRow+'"]');
  const checklistDate=targetChecklistEdit.locator('input[type=date]'),checklistCompleted=targetChecklistEdit.locator('input[type=checkbox]');
  const checkEdit=page.locator('#sheetRetryCell');
  const relevantChecklistEdit=url=>checklistEndpoint(url)&&url.searchParams.get('id')==='eq.'+committedChecklistRow;
  let editReadFails=true,editCase='date',editAttempts=[];
  await page.route(relevantChecklistEdit,async route=>{
   const request=route.request();
   if(request.method()==='PATCH'){
    const data=request.postDataJSON();editAttempts.push(data);
    assert(request.url().includes('section=eq.prep'));
    if(editCase==='not-sent'){editCase='retry';return route.fulfill({status:503,json:{message:'Interrumpido antes del guardado QA'}});}
    if(editCase==='date'){
     const response=await route.fetch();
     assert(response.ok()&&(await response.json()).length===1,'The isolated database saved the edit');
     return route.abort('failed');
    }
    if(editCase==='concurrent'){
     const response=await route.fetch({method:'PATCH',postData:JSON.stringify({notes:'Nota concurrente QA'})});
     assert(response.ok()&&(await response.json()).length===1);
     return route.abort('failed');
    }
   }
   if(request.method()==='GET'&&editReadFails)return route.fulfill({status:503,json:{message:'Sin lectura temporal QA'}});
   return route.continue();
  });
  await checklistDate.fill('2026-12-11');await checklistDate.press('Tab');
  await checkEdit.waitFor({timeout:5000});
  assert.equal(await checklistDate.inputValue(),'2026-12-11','Date draft survives both interruptions');
  assert.equal(await checklistDate.getAttribute('aria-invalid'),'true');
  await page.evaluate(id=>openChecklist('execution',id),checklistWork);
  await page.evaluate(id=>openChecklist('prep',id),checklistWork);
  assert.equal(await checklistDate.inputValue(),'2026-12-11','The pending date survives leaving the template');
  editReadFails=false;await checkEdit.click();
  await targetChecklistEdit.locator('input[type=date]:not([aria-invalid])').waitFor();
  assert.equal(editAttempts.length,1,'A confirmed edited date is never patched again');
  assert.equal(await checklistDate.inputValue(),'2026-12-11');
  editCase='not-sent';
  await checklistCompleted.check();await checkEdit.waitFor({timeout:5000});
  assert(await checklistCompleted.isChecked());assert.equal(await checklistCompleted.getAttribute('aria-invalid'),'true');
  assert.match(await targetChecklistEdit.locator('.tc-completion span').innerText(),/Sin confirmar/);
  await checkEdit.click();
  await targetChecklistEdit.locator('.tc-completion span').filter({hasText:/^Completado$/}).waitFor();
  assert.equal(editAttempts.length,3);assert.equal(editAttempts[1].completed_at,editAttempts[2].completed_at,'Reuses the original completion timestamp');
  assert.match(await targetChecklistEdit.locator('.tc-completion span').innerText(),/^Completado$/);
  editCase='concurrent';
  const checklistNote=targetChecklistEdit.locator('input[aria-label^="Notas"]');
  await checklistNote.fill('Mi borrador QA');await checklistNote.press('Tab');
  await page.locator('#sheetSaveStatus').filter({hasText:/cambió en otro dispositivo/}).waitFor();
  assert.equal(await checklistNote.inputValue(),'Mi borrador QA');
  assert.equal(editAttempts.length,4,'The differing concurrent edit is never overwritten');
  const storedChecklist=await page.evaluate(async id=>(await readAll('elite_work_checklist_items','id=eq.'+id))[0],committedChecklistRow);
  assert.equal(storedChecklist.notes,'Nota concurrente QA');assert.equal(storedChecklist.due_date,'2026-12-11');assert.equal(Date.parse(storedChecklist.completed_at),Date.parse(editAttempts[1].completed_at));
  await page.unroute(relevantChecklistEdit);
  await page.evaluate(id=>openChecklist('providers',id),checklistWork);
  await page.locator('#sheetAddRow').waitFor();
  console.log('PASS checklist edit: date kept through response and read failure, completion retries with one stable timestamp, and concurrent edit preserved.');
  const checklistCopyFixture=await page.evaluate(async target=>{
   const source=NATIVE_WORKS.find(w=>w.name==='Obra de prueba B'),table='/rest/v1/elite_work_checklist_items';
   const headers={Prefer:'return=representation'},sourceFormat={sheets:{prep:{columns:[{id:'title',label:'Control QA'},{id:'completed_at',label:'Revisado QA'}],widths:{title:190}},providers:{widths:{name:178}}}};
   const [updated]=await eliteRequest('/rest/v1/elite_works?id=eq.'+source.id+'&updated_at=eq.'+encodeURIComponent(source.updated_at),{method:'PATCH',headers,body:JSON.stringify({workspace_layout:sourceFormat})});
   NATIVE_WORKS=NATIVE_WORKS.map(w=>w.id===source.id?updated:w);
   for(const [position,title] of ['Recibir materiales QA','Comprobar taladros QA'].entries()){
    const id=crypto.randomUUID();
    let [row]=await eliteRequest(table,{method:'POST',headers,body:JSON.stringify({id,work_id:source.id,section:'prep',title,position})});
    if(position===0)await eliteRequest(table+'?id=eq.'+id+'&work_id=eq.'+source.id+'&section=eq.prep&user_id=eq.'+source.user_id+'&updated_at=eq.'+encodeURIComponent(row.updated_at),{method:'PATCH',headers,body:JSON.stringify({notes:'Nota operativa que no se copia QA',completed_at:'2026-11-25T12:00:00Z',due_date:'2026-11-25'})});
   }
   await tcSheetRefresh();
   return {id:source.id,owner:source.user_id,target};
  },checklistWork);
  const templateRpc=url=>url.pathname.endsWith('/rest/v1/rpc/tc_copy_checklist_template');
  const templateWorkReads=url=>url.pathname.endsWith('/rest/v1/elite_works')&&url.searchParams.get('id')==='eq.'+checklistWork;
  let templateWrites=0,templateMode='drop-committed',unavailableTemplateWork=true;
  const rpcPayloads=[];
  await page.route(templateWorkReads,async route=>{
   assert.equal(new URL(route.request().url()).searchParams.get('user_id'),'eq.'+checklistCopyFixture.owner);
   if(unavailableTemplateWork)return route.fulfill({status:503,json:{message:'Sin lectura de la obra QA'}});
   return route.continue();
  });
  await page.route(templateRpc,async route=>{
   templateWrites++;rpcPayloads.push(route.request().postDataJSON());
   if(templateMode==='drop-committed'){
    const response=await route.fetch();
    assert(response.ok()&&(await response.json()).section.startsWith('custom_'));
    return route.abort('failed');
   }
   if(templateMode==='drop-before'){
    templateMode='provider-success';return route.fulfill({status:503,json:{message:'Sin guardado QA'}});
   }
   return route.continue();
  });
  const templateSelect=page.locator('#tcTemplateSelect'),templateRetry=page.getByRole('button',{name:'Comprobar copia',exact:true});
  await templateSelect.selectOption(checklistCopyFixture.id+'|prep');
  await templateRetry.waitFor({timeout:8000});
  assert.equal(templateWrites,1);
  await page.evaluate(id=>openChecklist('execution',id),checklistWork);
  await templateRetry.waitFor();
  unavailableTemplateWork=false;
  await templateRetry.click();
  await page.waitForFunction(()=>document.getElementById('tcTemplateSelect')?.value?.startsWith('custom_'));
  const copiedSection=await templateSelect.inputValue();
  const copiedTemplate=await page.evaluate(async ({id,section})=>({rows:await readAll('elite_work_checklist_items','work_id=eq.'+id+'&section=eq.'+section+'&order=position.asc'),layout:NATIVE_WORKS.find(w=>w.id===id).workspace_layout}),{id:checklistWork,section:copiedSection});
  assert.equal(templateWrites,1);
  assert.deepEqual(copiedTemplate.rows.map(x=>[x.title,x.notes,x.completed_at,x.due_date]),[['Recibir materiales QA','',null,null],['Comprobar taladros QA','',null,null]]);
  assert.equal(copiedTemplate.layout.sheets[copiedSection].columns[0].label,'Control QA');
  assert.equal(Object.keys(copiedTemplate.layout.checklist_types).length,1);
  templateMode='drop-before';
  await templateSelect.selectOption(checklistCopyFixture.id+'|providers');
  await templateRetry.waitFor();
  assert.equal(templateWrites,2);
  await templateRetry.click();
  await page.waitForFunction(()=>document.getElementById('tcTemplateSelect')?.value==='providers');
  assert.equal(templateWrites,3);assert.deepEqual(rpcPayloads[1],rpcPayloads[2]);
  assert.equal(await page.evaluate(id=>NATIVE_WORKS.find(w=>w.id===id).workspace_layout.sheets.providers.widths.name,checklistWork),178);
  await page.unroute(templateWorkReads);await page.unroute(templateRpc);
  console.log('PASS checklist template copy: one committed copy recovered, same-revision retry for the missing providers format, operational rows and links left intact.');



  await page.locator('#sheetAddRow').click();
  assert.equal(await page.locator('#controlRowWork option:checked').innerText(),'Obra de prueba A');
  await page.selectOption('#controlProvider',companyId);
  await page.selectOption('#controlConcept',{label:'Bomba estacionaria QA'});
  await page.fill('#controlQuantity','2.5');
  await page.fill('#controlEntry','2026-12-04');
  await page.fill('#controlEnd','2026-12-06');
  await page.locator('#controlEnd').press('Tab');
  await assignmentNotice.getByText('Incidencias detectadas (3)',{exact:true}).waitFor();
  await page.locator('#controlSave').click();
  await page.locator('#controlRowForm').waitFor({state:'detached'});
  const reviewed=await page.evaluate(async id=>(await readAll('elite_work_contractors','contractor_id=eq.'+id)).find(row=>row.incident_review),companyId);
  assert.equal(reviewed.incident_review.count,3);
  assert.equal(reviewed.concept_name,'Bomba estacionaria QA');
  assert.equal(reviewed.concept_unit,'h');
  assert.equal(Number(reviewed.planned_quantity),2.5);
  assert.equal(String(reviewed.planned_end).slice(0,10),'2026-12-06');
  await page.locator('.control-activity').filter({hasText:'Bomba estacionaria QA'}).first().waitFor();
  await page.evaluate(id=>{const work=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A');openPlanning(work.id);gSelectRow(id)},selectedActivity);
  await page.getByRole('button',{name:'Recursos',exact:true}).click();
  await page.getByText('Vincular una asignación de la obra',{exact:true}).click();
  await page.locator('[data-gantt-resource="'+reviewed.id+'"]').click();
  assert.equal(await page.locator('#controlActivity').inputValue(),selectedActivity);
  await assignmentNotice.getByText('Incidencias detectadas (3)',{exact:true}).waitFor();
  await page.locator('#controlSave').click();
  await page.locator('#controlRowForm').waitFor({state:'detached'});
  const linkedResource=await page.evaluate(async id=>(await readAll('elite_work_contractors','id=eq.'+id))[0],reviewed.id);
  assert.equal(linkedResource.id,reviewed.id);
  assert.equal(linkedResource.activity_id,selectedActivity);
  assert.equal(linkedResource.concept_name,'Bomba estacionaria QA');
  const activeResourceReads=url=>url.pathname.endsWith('/rest/v1/elite_work_contractors')&&url.searchParams.get('work_id')==='eq.'+linkedResource.work_id;
  let resourceReads=0;
  await page.evaluate(id=>{WORK_CONTRACTORS=WORK_CONTRACTORS.filter(row=>row.id!==id)},reviewed.id);
  await page.route(activeResourceReads,async route=>{
   resourceReads++;
   if(resourceReads===1)return route.fulfill({status:503,json:{message:'Sin asignaciones QA'}});
   return route.continue();
  });
  await page.getByRole('button',{name:'Recursos',exact:true}).click();
  await page.getByText('No se pudieron cargar las asignaciones.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-gantt-resource]').count(),0);
  await page.locator('#ganttResourceList').getByRole('button',{name:'Reintentar',exact:true}).click();
  await page.locator('[data-gantt-resource="'+reviewed.id+'"]').waitFor();
  assert.equal(await page.locator('[data-gantt-resource="'+reviewed.id+'"]').count(),1);
  assert.equal(resourceReads,2);
  await page.unroute(activeResourceReads);
  await page.locator('#closeTask').click();

  let enterResourceRevision,releaseResourceRevision,revisionResourceReads=0;
  const revisionResourceStarted=new Promise(resolve=>{enterResourceRevision=resolve});
  const revisionResourceGate=new Promise(resolve=>{releaseResourceRevision=resolve});
  await page.route(activeResourceReads,async route=>{
   if(++revisionResourceReads===1){enterResourceRevision();await revisionResourceGate}
   return route.fallback();
  });
  const oldResourcePlan=await page.evaluate(async({work,id})=>{
   const original=structuredClone(planOf(work));
   window.qaResourceRevision=tcGanttActivityResources(id);
   return original;
  },{work:linkedResource.work_id,id:selectedActivity});
  await revisionResourceStarted;
  await page.evaluate(({work,id})=>{
   const original=planOf(work);
   WORK_PLANS=WORK_PLANS.filter(row=>row.work_id!==work).concat({...original,revision:original.revision+1,
    phases:original.phases.map(phase=>phase.id===id?{...phase,name:'Actividad vigente QA'}:phase)});
  },{work:linkedResource.work_id,id:selectedActivity});
  releaseResourceRevision();
  await page.evaluate(()=>window.qaResourceRevision);
  const recalcResources=page.getByRole('button',{name:'Actualizar recursos',exact:true});
  await recalcResources.waitFor({timeout:2500});
  assert.equal(await page.locator('[data-gantt-resource]').count(),0,'No assignment from the old revision can appear');
  await recalcResources.click();
  await page.getByRole('heading',{name:'Recursos de Actividad vigente QA',exact:true}).waitFor();
  await page.locator('[data-gantt-resource="'+reviewed.id+'"]').waitFor();
  assert.equal(revisionResourceReads,2,'Only the explicit refresh starts another read');
  await page.locator('#closeTask').click();
  await page.unroute(activeResourceReads);
  await page.evaluate(plan=>{WORK_PLANS=WORK_PLANS.filter(row=>row.work_id!==plan.work_id).concat(plan);gRender()},oldResourcePlan);
  console.log('PASS Gantt resources: stale revision never displays old assignments; explicit refresh uses the current activity.');

  const activityPlan=await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions));
  await page.setViewportSize({width:390,height:900});
  await openSecondary(page,'#gvProgressSwitch');
  const companyCell=page.locator('[data-gv-resources="'+selectedActivity+'"]');
  assert.equal(await companyCell.innerText(),'Aridos QA','A directory name is not duplicated by the legacy activity');
  await companyCell.click();await page.locator('#ganttNewResource').click();
  const anotherCompany=await page.evaluate(()=>CONTRACTORS.find(c=>c.name==='Equipo de prueba'));
  assert(anotherCompany,'A distinct existing company is available in the local fixture');
  await page.selectOption('#controlProvider',anotherCompany.id);
  await page.fill('#controlNotes','Segunda subcontrata desde Avances QA');
  await page.locator('#controlSave').click();
  await page.locator('#controlRowForm').waitFor({state:'detached'});
  await page.waitForFunction(({id,name})=>document.querySelector('[data-gv-resources="'+id+'"]')?.textContent.includes(name),{id:selectedActivity,name:anotherCompany.name});
  assert.deepEqual((await companyCell.innerText()).split(' · ').sort(),['Aridos QA',anotherCompany.name].sort());
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Assigned names do not create mobile horizontal scrolling');
  await companyCell.click();
  const sameResource=page.locator('[data-gantt-resource="'+reviewed.id+'"]');
  await sameResource.click();assert.equal(await page.locator('#controlActivity').inputValue(),selectedActivity);
  await page.fill('#controlNotes','No guardar Avances QA');await page.locator('#closeTask').click();
  const fromList=await page.evaluate(async ({row,activity})=>{
   const linked=(await readAll('elite_work_contractors')).filter(x=>x.activity_id===activity&&!x.unlinked_at);
   return {same:linked.find(x=>x.id===row),people:linked.map(x=>x.contractor_id)};
  },{row:reviewed.id,activity:selectedActivity});
  assert.equal(fromList.same.notes,linkedResource.notes);
  assert(fromList.people.includes(anotherCompany.id));
  assert.equal(await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions)),activityPlan);
  await openSecondary(page,'#gvProgressSwitch');
  assert.equal(await page.locator('.g-grid-row [data-gv-resources]').count(),0);
  // An assignment saved in another session can be absent from an old local cache.
  await page.evaluate(({work,activity,company})=>{
   WORK_CONTRACTORS=WORK_CONTRACTORS.filter(row=>!(row.work_id===work&&row.activity_id===activity&&row.contractor_id===company));
  },{work:linkedResource.work_id,activity:selectedActivity,company:anotherCompany.id});
  let releaseAssignmentRead,assignmentReads=0;
  const assignmentGate=new Promise(resolve=>{releaseAssignmentRead=resolve});
  const assignmentRead=async route=>{
   if(++assignmentReads===1)return route.fulfill({status:503,json:{message:'Sin conexión QA'}});
   await assignmentGate;return route.fallback();
  };
  await page.route(activeResourceReads,assignmentRead);
  try{
   await openSecondary(page,'#gvProgressSwitch');
   const retry=page.getByRole('button',{name:'Reintentar asignaciones',exact:true});
   await retry.waitFor({timeout:3000});
   assert(!(await companyCell.innerText()).includes(anotherCompany.name));
   await retry.click();
   await page.locator('[data-gv-activate="'+selectedActivity+'"]').click();
   const slider=page.locator('[data-gv-progress="'+selectedActivity+'"]');
   await slider.evaluate(el=>el.dataset.qaOriginal='yes');
   releaseAssignmentRead();
   await page.waitForFunction(({id,name})=>document.querySelector('[data-gv-resources="'+id+'"]')?.textContent.includes(name),{id:selectedActivity,name:anotherCompany.name});
   assert.equal(await slider.getAttribute('data-qa-original'),'yes','Updating companies must not recreate the active range input');
   assert.equal(assignmentReads,2);
   await slider.press('Escape');
   await openSecondary(page,'#gvProgressSwitch');
  }finally{releaseAssignmentRead();await page.unroute(activeResourceReads,assignmentRead)}
  console.log('PASS Avances y Subcontratas: refresh linked companies after a failed read without replacing the open progress slider.');

  // Directory rename propagates once; views must keep the new name and revision
  // without waiting for a full reload or editing the assignment again.
  const renameQA='Áridos del registro QA',oldName='Aridos QA';
  async function renameDirectoryCompany(name){
   await page.evaluate(id=>editContractor(id),companyId);
   await page.fill('#contractorName',name);
   await page.getByRole('button',{name:'Guardar contacto',exact:true}).click();
   await page.locator('#contractorForm').waitFor({state:'detached'});
  }
  await renameDirectoryCompany(renameQA);
  const renameResult=await page.evaluate(async id=>({
   cached:WORK_CONTRACTORS.find(row=>row.id===id),stored:(await readAll('elite_work_contractors','id=eq.'+id))[0]
  }),reviewed.id);
  assert.notEqual(renameResult.stored.updated_at,fromList.same.updated_at);
  assert.equal(renameResult.cached.updated_at,renameResult.stored.updated_at,'Future edits use the revision issued by the directory update');
  assert.deepEqual(renameResult.stored,{...fromList.same,name:renameQA,updated_at:renameResult.stored.updated_at});
  await page.evaluate(work=>openPlanning(work),linkedResource.work_id);
  await openSecondary(page,'#gvProgressSwitch');
  assert((await companyCell.innerText()).includes(renameQA));
  await companyCell.click();
  assert.match(await page.locator('[data-gantt-resource="'+reviewed.id+'"]').innerText(),/^Áridos del registro QA/);
  await page.locator('#closeTask').click();
  await openSecondary(page,'#gvProgressSwitch');
  await page.evaluate(work=>openContractors(work),linkedResource.work_id);
  const checklistRow=page.locator('.control-name[onclick*="'+reviewed.id+'"]');
  assert.match(await checklistRow.innerText(),/^Áridos del registro QA/);
  await page.fill('#controlSearch',renameQA);await page.locator('#controlSearch').press('Tab');
  assert.equal(await checklistRow.count(),1,'Checklist finds assignments by the current directory name');
  await page.fill('#controlSearch','');await page.locator('#controlSearch').press('Tab');
  await page.evaluate(work=>tcOpenEconomy(work),linkedResource.work_id);
  await page.getByRole('button',{name:'Ingresar datos',exact:true}).click();
  await page.getByRole('button',{name:'Empresas asignadas',exact:true}).click();
  const assignmentGroup=page.locator('#ecCompanyList section').filter({has:page.locator('[data-ec-assignment="'+reviewed.id+'"]')});
  await assignmentGroup.locator('h3').waitFor();
  assert.equal(await assignmentGroup.locator('h3').innerText(),renameQA);
  await page.getByRole('button',{name:'Volver al ingreso de datos',exact:true}).click();
  assert.deepEqual(await page.evaluate(async id=>(await readAll('elite_work_contractors','id=eq.'+id))[0],reviewed.id),renameResult.stored);
  await renameDirectoryCompany(oldName);
  await page.evaluate(work=>openPlanning(work),linkedResource.work_id);

  await page.setViewportSize({width:390,height:900});
  const daily=await page.evaluate(async()=>{
   const work=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A');
   const model=planOf(work.id);
   const date=planningToday(),scheduled=TCDailyActivities.scheduled(model,date);
   const usable=row=>row.task_id&&!row.actual_end&&row.activity_status!=='done';
   const picked=scheduled.find(usable)||TCDailyActivities.leaves(model).find(usable);
   if(!picked)throw Error('Falta actividad QA abierta con tarea vinculada');
   await editDailyReport(null,work.id,date);
   return {work:work.id,date,activity:picked.id,preselected:scheduled.length===1?scheduled[0].id:null};
  });
  const dailyPicker=page.locator('.tc-daily-picker');
  if(daily.preselected!==daily.activity){
   await dailyPicker.locator('summary').click();
   await page.selectOption('#dailyActivity',daily.activity);
   if(daily.preselected)await page.selectOption('#dailyActivityAction','0');
   await page.locator('#dailyAdd').click();
  }
  await dailyPicker.getByText('Elegir otra actividad',{exact:true}).waitFor();
  assert.equal(await page.locator('#dailyActivity').isVisible(),false);
  assert.equal(await page.locator('#dailySave').isEnabled(),true);
  await page.fill('#daPercent0','70');
  await page.fill('#daNote0','Seguimiento del parte QA');
  await chooseReportCompany(page,'#daCompany0',companyId);
  await page.selectOption('#daConcept0',{label:'Bomba estacionaria QA · h'});
  await page.fill('#daQuantity0','2.5');
  await dailyPicker.getByText('Elegir otra actividad',{exact:true}).click();
  await page.selectOption('#dailyActivity',{index:1});
  await page.getByRole('button',{name:'Añadir actividad',exact:true}).click();
  assert.equal(await page.locator('.tc-daily-activity').count(),2);
  assert.equal(await page.locator('#daNote0').inputValue(),'Seguimiento del parte QA');
  const added=await page.locator('.tc-daily-activity h3').nth(1).innerText();
  await page.fill('#daNote1','Conservar nota de la actividad sustituida');
  await page.fill('#daPercent1','0');
  await page.fill('#daWorkers1','3');
  assert.equal(await page.locator('#daMachines1').count(),0,'The individual report must not render a generic machine count');
  await chooseReportCompany(page,'#daCompany1',companyId);
  assert.equal(await page.locator('#daWorkers1').count(),0,'A company catalogue replaces the generic worker count');
  await page.selectOption('#daConcept1',{label:'Bomba estacionaria QA · h'});
  await page.fill('#daQuantity1','1.25');
  await dailyPicker.getByText('Elegir otra actividad',{exact:true}).click();
  const [,pickedReplacement]=await page.locator('#dailyActivity option').evaluateAll(options=>options.map(option=>[option.value,option.textContent]));
  await page.selectOption('#dailyActivity',pickedReplacement[0]);
  await page.selectOption('#dailyActivityAction','1');
  await page.evaluate(()=>{window.qaRealConfirm=window.confirm;window.qaReplaceMessages=[];window.confirm=msg=>{window.qaReplaceMessages.push(msg);return false}});
  const replaceActivity=page.getByRole('button',{name:'Sustituir actividad',exact:true});
  const draftFields=()=>page.evaluate(()=>['daNote1','daPercent1','daWorkers1','daCompany1','daConcept1','daQuantity1'].map(id=>document.getElementById(id)?.value));
  const oldDraftFields=await draftFields();
  try{
   await replaceActivity.click();
   assert.equal(await page.locator('.tc-daily-activity h3').nth(1).innerText(),added,'Cancel preserves the original activity');
   assert.deepEqual(await draftFields(),oldDraftFields,'Cancel preserves the entire row');
   const [message]=await page.evaluate(()=>window.qaReplaceMessages);
   assert(message.includes(pickedReplacement[1]));
   await page.evaluate(()=>{window.confirm=()=>true});
   await replaceActivity.click();
   assert.equal(await page.locator('.tc-daily-activity h3').nth(1).innerText(),pickedReplacement[1]);
   assert.deepEqual(await draftFields(),oldDraftFields,'Reclassifying the same day keeps the note, measured zero, workers, and resource');
   assert.equal((await page.evaluate(({work,date})=>readAll('elite_daily_reports','work_id=eq.'+work+'&report_date=eq.'+date),daily)).length,0,'Reclassification does not save the draft');
  }finally{await page.evaluate(()=>{window.confirm=window.qaRealConfirm;delete window.qaRealConfirm;delete window.qaReplaceMessages})}
  assert.equal(await page.locator('#daNote0').inputValue(),'Seguimiento del parte QA');
  console.log('PASS report activity replacement: cancel preserves the original and explicit transfer retains the complete row without saving');
  await page.locator('[data-remove-activity="1"]').click();
  assert.equal(await page.locator('#dailyActivity').isVisible(),false);
  // Same editor and report ID: cut before server receipt, then lose the committed response.
  let sent=0,committedPlanRevision,attemptId;
  const reportRpc='**/rest/v1/rpc/elite_save_daily_activities';
  await page.route(reportRpc,async route=>{
   sent++;
   const request=route.request().postDataJSON();
   attemptId??=request.target_report;assert.equal(request.target_report,attemptId);
   if(sent===1)return route.abort('internetdisconnected');
   if(sent===2){
    const response=await route.fetch();
    assert(response.ok(),'The second request must actually commit');
    committedPlanRevision=(await response.json()).plan.revision;
    return route.abort('internetdisconnected');
   }
   await route.continue();
  });
  const retainedReportDraft=async()=>{
   await page.waitForFunction(()=>document.querySelector('#dailyError')?.textContent&& !document.querySelector('#dailySave')?.disabled);
   assert.equal(await page.locator('#daPercent0').inputValue(),'70');
   assert.equal(await page.locator('#daNote0').inputValue(),'Seguimiento del parte QA');
   assert.equal(await page.locator('#daQuantity0').inputValue(),'2.5');
  };
  await page.locator('#dailySave').click();
  await retainedReportDraft();
  assert.equal(await page.evaluate(async ({work,date})=>(await readAll('elite_daily_reports','work_id=eq.'+work)).filter(row=>row.report_date===date).length,daily),0);
  await page.locator('#dailySave').click();
  await retainedReportDraft();
  assert.equal(await page.evaluate(async ({work,date})=>(await readAll('elite_daily_reports','work_id=eq.'+work)).filter(row=>row.report_date===date).length,daily),1);
  await page.fill('#daNote0','Edición posterior al corte QA');
  await page.locator('#dailySave').click();
  await page.locator('#dailyError').getByText('El parte que quedó guardado no coincide', {exact:false}).waitFor();
  assert.equal(await page.locator('#daNote0').inputValue(),'Edición posterior al corte QA');
  assert.equal(sent,2,'A different draft must not overwrite an already committed part');
  await page.fill('#daNote0','Seguimiento del parte QA');
  await page.locator('#dailySave').click();
  await page.locator('#dailyForm').waitFor({state:'detached',timeout:7000});
  assert.equal(sent,2,'A committed part is recovered without a second write');
  await page.unroute(reportRpc);
  const reloadedReport=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  await reloadedReport.goto('http://127.0.0.1:'+port);
  await reloadedReport.reload();
  await reloadedReport.waitForFunction(()=>window.qaState&&qaState().plans>0);
  const savedProgress=await reloadedReport.evaluate(async ({work,date,activity})=>{
   const [reports,plans,tasks]=await Promise.all([readAll('elite_daily_reports','work_id=eq.'+work),readAll('elite_work_plans','work_id=eq.'+work),readAll('elite_tasks','work_id=eq.'+work)]);
   const rows=reports.filter(r=>r.report_date===date),p=plans[0].phases.find(x=>x.id===activity);
   return {count:rows.length,id:rows[0]?.id,progress:rows[0]?.activities[0]?.progress_pct,measurements:p.observations.filter(o=>o.date===date).map(o=>[o.percent,o.report_id]),task:Number(tasks.find(t=>t.id===p.task_id)?.progress_pct),revision:plans[0].revision};
  },daily);
  await reloadedReport.close();
  assert.deepEqual(savedProgress,{count:1,id:attemptId,progress:70,measurements:[[70,attemptId]],task:70,revision:committedPlanRevision});
  console.log('PASS report retry: draft retained, known save recovered without duplicate, changed draft protected, one measurement of 70% after reload.');
  const report=await page.evaluate(async ({work,date})=>(await readAll('elite_daily_reports','work_id=eq.'+work)).find(row=>row.report_date===date),daily);
  assert.equal(report.activities.length,1);
  assert.equal(report.activities[0].activity_id,daily.activity);
  assert.equal(report.activities[0].observations,'Seguimiento del parte QA');
  assert.equal(report.activities[0].contractor_id,companyId);
  assert.equal(report.activities[0].contractor_name,'Aridos QA');
  assert.equal(report.activities[0].concept_name,'Bomba estacionaria QA');
  assert.equal(report.activities[0].actual_quantity,2.5);
  assert.equal(await page.locator('#reportWork').inputValue(),daily.work,'Saving a report keeps its work selected in the history');
  await openJournalFilters(page,'report');
  await page.selectOption('#reportCompany',companyId);
  assert.equal(await page.locator('[data-report-id]').count(),1);
  assert((await page.locator('[data-report-id]').innerText()).includes('Aridos QA'));
  const historyNote=page.locator('.tc-report-observations');
  await historyNote.waitFor({timeout:5000});
  assert.equal(await historyNote.innerText(),'Seguimiento del parte QA');
  assert.equal(await historyNote.evaluate(el=>getComputedStyle(el).webkitLineClamp),'2');
  await page.setViewportSize({width:390,height:900});
  const search=page.locator('#reportSearch'),csvButton=page.locator('#reportExport');
  await search.focus();
  await page.evaluate(()=>{window.originalHistoryInput=document.querySelector('#reportSearch')});
  await search.fill('sin coincidencia QA');
  assert.equal(await page.locator('[data-report-id]').count(),0);
  assert(await csvButton.isHidden());
  await search.fill('');
  await search.pressSequentially('bomba estacionaria');
  assert(await page.evaluate(()=>document.activeElement===window.originalHistoryInput&&document.querySelector('#reportSearch')===window.originalHistoryInput),'The mobile search field stays focused while results change');
  assert.equal(await page.locator('[data-report-id]').count(),1);
  assert(await csvButton.isVisible());
  await page.evaluate(()=>delete window.originalHistoryInput);

  const [partYear,partMonth,partDay]=(await page.locator('[data-report-id] time').getAttribute('datetime')).split('-');
  await search.fill('bomba estacionaria '+Number(partDay)+'/'+Number(partMonth)+'/'+partYear);
  assert.equal(await page.locator('[data-report-id]').count(),1);
  await search.fill('bomba estacionaria 2,5 h');
  assert.equal(await page.locator('[data-report-id]').count(),1);
  const exported=await exportedXlsx(page,'#reportExport','#reportExportXlsx');
  assert(exported.some(row=>row[3]==='Aridos QA'&&row[7]==='Bomba estacionaria QA'&&row[8]===2.5&&row[9]==='h'));
  assert((await page.locator('.tc-report-resources').innerText()).includes('2,5 h'));
  assert.equal(await page.getByText('Totales de recursos',{exact:true}).count(),0);
  assert.deepEqual(await page.locator('.tc-report-table th').allTextContents(),['Fecha','Descripción','Recursos']);
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   const fit=await page.locator('.tc-report-table').evaluate(table=>{
    const rect=table.getBoundingClientRect();
    return {right:rect.right,viewport:innerWidth,overflow:document.documentElement.scrollWidth-innerWidth,columns:table.querySelectorAll('th').length};
   });
   assert.equal(fit.columns,3);assert(fit.right<=fit.viewport+2);assert(fit.overflow<=2);
  }
  await search.fill('');
  await openJournalFilters(page,'report');
  await page.selectOption('#reportWork',daily.work);
  await page.locator('[data-report-id]').waitFor();
  assert.equal(await page.locator('.tc-report-work').count(),0);
  assert.match(await page.locator('[data-report-id] time').innerText(),/^\d{2}\/\d{2}\/\d{2}$/);
  await page.locator('[data-report-id]').click();
  await page.locator('#dailyForm').waitFor();
  assert.equal(await page.locator('#daNote0').inputValue(),'Seguimiento del parte QA');
  await page.locator('#closeTask').click();
  await page.selectOption('#reportWork','');
  await page.locator('.tc-report-work').first().waitFor();

  await page.selectOption('#reportCompany','');
  await page.setViewportSize({width:1366,height:900});
  const bulk=await page.evaluate(async importedCompany=>{
   const first=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A');
   const second=NATIVE_WORKS.find(row=>row.name==='Obra de prueba B');
   const busyActivity=planOf(second.id).phases.find(row=>row.contractor_id);
   const target=planOf(first.id).phases.findIndex(row=>!row.is_group&&!row.contractor_id&&row.start<=busyActivity.end&&row.end>=busyActivity.start);
   const independent=planOf(first.id).phases.findIndex(row=>!row.is_group&&!row.contractor_id&&(row.end<busyActivity.start||row.start>busyActivity.end));
   await eliteRequest('/rest/v1/elite_incidents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({contractor_id:busyActivity.contractor_id,incident_date:planningToday(),description:'Incidencia del equipo simultáneo'})});
   const activity=planOf(first.id).phases[target].id;
   openPlanning(first.id);
   gEdit(activity);
   return {target,independent,contractor:busyActivity.contractor_id,importedCompany,work:first.id,activity};
  },companyId);
  const companyOptions=page.locator('#gaContractor optgroup');
  assert.equal(await companyOptions.first().getAttribute('label'),'Empresas vinculadas a esta obra');
  assert.equal(await companyOptions.first().locator('option[value="'+companyId+'"]').count(),1);
  assert.equal(await companyOptions.last().locator('option[value="'+bulk.contractor+'"]').count(),1);
  await page.selectOption('#gaContractor',bulk.contractor);
  await page.locator('.tc-assignment-incidents').getByText('Incidencias detectadas (1)',{exact:true}).waitFor();
  const newIssue={id:'qa-second-incident',description:'Incidencia añadida mientras el formulario estaba abierto',incident_date:'2026-11-30',status:'pending'};
  const incidentsURL=url=>url.pathname.endsWith('/rest/v1/elite_incidents')&&url.searchParams.has('contractor_id');
  await page.route(incidentsURL,async route=>{
   const response=await route.fetch(),rows=await response.json();
   await route.fulfill({response,json:[...rows,{...rows[0],...newIssue}]});
  });
  try{
   await page.locator('#gActivityForm button.dark').click();
   const assignmentReview=page.getByRole('group',{name:'Avisos para esta asignación'});
   await assignmentReview.getByText('Incidencias detectadas (2)',{exact:true}).waitFor({timeout:5000});
   await assignmentReview.getByText(newIssue.description,{exact:true}).waitFor();
   await assignmentReview.getByText('Conflicto de disponibilidad',{exact:true}).waitFor();
   assert.equal(await page.locator('#gActivityForm .tc-assignment-incidents').count(),1);
  }finally{await page.unroute(incidentsURL)}
  const availability=page.locator('#gaAvailability');
  assert((await availability.innerText()).includes('Obra de prueba A, Obra de prueba B')||(await availability.innerText()).includes('Obra de prueba B, Obra de prueba A'));
  assert(await page.locator('#gaReason').isVisible());
  assert.equal(await page.evaluate(id=>gRows().find(row=>row.id===id).contractor_id,bulk.activity),null);
  await page.locator('#closeTask').click();
  await page.evaluate(id=>editPlan(id),bulk.work);
  await page.selectOption('#phaseContractor'+bulk.target,bulk.contractor);
  await page.selectOption('#phaseContractor'+bulk.independent,bulk.importedCompany);
  await page.locator('#planForm button[type=submit]').click();
  const combined=page.locator('#planAssignmentReview');
  await combined.getByText('Conflicto de disponibilidad',{exact:true}).waitFor();
  assert.equal(await combined.getByText('Incidencias detectadas',{exact:true}).count(),1);
  assert.equal(await combined.getByText('Incidencia del equipo simultáneo',{exact:true}).count(),1);
  await page.locator('#adjustPlan').click();
  assert.equal(await page.locator('#phaseContractor'+bulk.target).inputValue(),bulk.contractor);
  await page.locator('#planForm button[type=submit]').click();
  await page.fill('#overrideReason','QA: disponibilidad validada antes de asignar');
  await page.locator('#overridePlan').click();
  await combined.waitFor({state:'detached'});
  const savedAssignment=await page.evaluate(async ({work,activity})=>{
   const [saved]=await readAll('elite_work_plans','work_id=eq.'+work);
   return saved.phases.find(row=>row.id===activity).company_incident_review;
  },bulk);
  assert.equal(savedAssignment.count,1);
  assert.equal(savedAssignment.company_id,bulk.contractor);
  await page.waitForFunction(({work,activity})=>planOf(work).phases.find(row=>row.id===activity)?.company_incident_review&&document.querySelector('#gSaveState')?.textContent==='Guardado y actualizado',bulk);
  const proposal=await page.evaluate(async ({work,activity,contractor})=>{
   const current=planOf(work).phases.find(row=>row.id===activity);
   const overlapping=WORK_PLANS.filter(plan=>plan.work_id!==work).flatMap(plan=>plan.phases).find(row=>row.contractor_id===contractor);
   const calendar=tcCalendarForWork(work);
   const start=gDay(overlapping.start),end=gDay(overlapping.end);
   const date=Array.from({length:end-start+1},(_,i)=>gDate(start+i)).find(day=>day!==current.start&&TCWorkCalendar.working(day,calendar));
   if(!date)throw Error('Falta fecha laboral QA que mantenga el solapamiento');
   await gChange(activity,'start',date);
   return {date,message:G2.message,draft:!!G2.draft,view:tcGanttViewIdentity(),saveState:!!document.querySelector('#gSaveState'),button:!!document.querySelector('#gReviewAvailability')};
  },bulk);
  assert.match(proposal.message,/Conflicto de disponibilidad/,JSON.stringify(proposal));
  assert.equal(proposal.button,true,JSON.stringify(proposal));
  const proposedDate=proposal.date;
  await page.evaluate(async ({contractor})=>{
   await eliteRequest('/rest/v1/elite_incidents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({contractor_id:contractor,incident_date:planningToday(),description:'Nueva incidencia al reprogramar la misma empresa'})});
  },bulk);
  await page.getByRole('button',{name:'Revisar disponibilidad'}).click();
  const movedReview=page.getByRole('group',{name:'Avisos para esta asignación'});
  await movedReview.getByText('Conflicto de disponibilidad',{exact:true}).waitFor();
  await movedReview.getByText('Nueva incidencia al reprogramar la misma empresa',{exact:true}).waitFor();
  assert.equal(await page.locator('#gaStart').inputValue(),proposedDate);
  assert.notEqual(await page.evaluate(({work,activity})=>planOf(work).phases.find(row=>row.id===activity).start,bulk),proposedDate);
  await page.fill('#gaReason','QA: aceptar la nueva fecha propuesta');
  await page.locator('#gActivityForm button.dark').click();
  await page.locator('#gActivityForm').waitFor({state:'detached'});
  const rescheduledAssignment=await page.evaluate(async ({work,activity})=>{
   const [saved]=await readAll('elite_work_plans','work_id=eq.'+work);
   return saved.phases.find(row=>row.id===activity);
  },bulk);
  assert.equal(rescheduledAssignment.start,proposedDate);
  assert.equal(rescheduledAssignment.company_incident_review.count,2);
  assert.notEqual(rescheduledAssignment.company_incident_review.fingerprint,savedAssignment.fingerprint);
  console.log('PASS assignment reschedule: same provider, updated incidents and new dates confirmed together.');
  assert.equal(await page.locator('#gReviewAvailability').count(),0);
  const incidentFixture=await page.evaluate(company=>{
   const work=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A').id;
   const other=CONTRACTORS.find(row=>row.id!==company&&!row.archived_at).id;
   const sources=structuredClone(WORK_PLANS),owner=session.user.id;
   const one={id:'incident-qa-activity-a',name:'Montaje de prueba',start:'2026-11-18',end:'2026-11-18',weight:50,contractor_id:company};
   const two={...one,id:'incident-qa-activity-b',name:'Hormigón de prueba',start:'2026-11-20',end:'2026-11-20',contractor_id:other};
   window.incidentQaPlan={...planOf(work),work_id:work,user_id:owner,phases:[one,two]};
   // The open tab still has yesterday's activity and company; the scoped API has today's.
   WORK_PLANS=WORK_PLANS.filter(row=>row.work_id!==work).concat({...window.incidentQaPlan,phases:[{...one,id:'stale-activity-qa',contractor_id:other}]});
   window.incidentQaAssignment={id:'incident-qa-extra-assignment',work_id:work,user_id:owner,activity_id:two.id,contractor_id:company,entry_date:'2026-11-20',planned_end:'2026-11-20'};
   window.incidentQaOriginalRead=readAll;
   readAll=(table,query,...args)=>{
    if(table==='elite_work_plans'&&query==='work_id=eq.'+work){
     if(window.incidentQaReadFailure)return Promise.reject(Error('Plan QA no disponible'));
     return Promise.resolve([structuredClone(window.incidentQaPlan)]);
    }
    const result=window.incidentQaOriginalRead(table,query,...args);
    return table==='elite_work_contractors'&&query.includes('work_id=eq.'+work)?result.then(rows=>[...rows,window.incidentQaAssignment]):result;
   };
   return {work,other,sources,first:one.id,second:two.id};
  },companyId);
  try{
   await page.evaluate(work=>tcEditIncident(null,work),incidentFixture.work);
   const waitIncidentPlanning=()=>page.waitForFunction(()=>document.querySelector('#incPlanningStatus')?.dataset.state!=='loading');
   const selectIncidentDay=async date=>{await page.fill('#incDate',date);await page.locator('#incDate').dispatchEvent('change');await waitIncidentPlanning();};
   await selectIncidentDay('2026-11-18');
   assert.equal(await page.locator('#incActivity').inputValue(),incidentFixture.first);
   assert.equal(await page.locator('#incCompany').inputValue(),companyId);
   await page.fill('#incDescription','Conservar el borrador al cambiar contexto');
   await selectIncidentDay('2026-11-20');
   assert.equal(await page.locator('#incActivity').inputValue(),incidentFixture.second);
   assert.equal(await page.locator('#incCompany').inputValue(),'','Do not retain a stale suggestion or choose between two assigned companies');
   await selectIncidentDay('2026-11-18');
   assert.equal(await page.locator('#incCompany').inputValue(),companyId);
   await page.selectOption('#incFormWork',{label:'Sin planificación QA'});
   assert.equal(await page.locator('#incCompany').inputValue(),'','Clear the suggested company from the previous work');
   assert.equal(await page.locator('#incDescription').inputValue(),'Conservar el borrador al cambiar contexto');
   await page.selectOption('#incFormWork',incidentFixture.work);await waitIncidentPlanning();
   await page.selectOption('#incCompany',incidentFixture.other);
   await selectIncidentDay('2026-11-19');
   assert.equal(await page.locator('#incActivity').inputValue(),'');
   assert.equal(await page.locator('#incCompany').inputValue(),incidentFixture.other,'Never overwrite a manually chosen company');
   await page.locator('#closeTask').click();
   const savedSchedule=await page.evaluate(work=>{
    const calendar=window.incidentQaPlan.working_calendar,shared=SHARED_HOLIDAYS;
    window.incidentQaPlan.working_calendar={anchor:'2026-11-18',weekdays:[1,2,3,4,5],exceptions:[]};
    SHARED_HOLIDAYS={revision:99,exceptions:[{date:'2026-11-18',name:'Festivo común QA',working:false}]};
    return {calendar,shared};
   },incidentFixture.work);
   try{
    await page.evaluate(work=>tcEditIncident(null,work),incidentFixture.work);
    await selectIncidentDay('2026-11-18');
    assert.equal(await page.locator('#incActivity').inputValue(),'','Do not suggest work during an account-wide closure');
    assert.equal(await page.locator('#incCompany').inputValue(),'','No company implied by work on a closed day');
    await page.selectOption('#incActivity',incidentFixture.first);
    assert.equal(await page.locator('#incActivity').inputValue(),incidentFixture.first,'A manually documented exception is still possible');
    await page.locator('#closeTask').click();
    await page.evaluate(()=>{window.incidentQaPlan.working_calendar.exceptions=[{date:'2026-11-18',name:'Apertura excepcional QA',working:true}]});
    await page.evaluate(work=>tcEditIncident(null,work),incidentFixture.work);
    await selectIncidentDay('2026-11-18');
    assert.equal(await page.locator('#incActivity').inputValue(),incidentFixture.first);
    assert.equal(await page.locator('#incCompany').inputValue(),companyId,'Local work exception takes priority');
    await page.locator('#closeTask').click();
   }finally{
    await page.evaluate(({calendar,shared})=>{window.incidentQaPlan.working_calendar=calendar;SHARED_HOLIDAYS=shared},savedSchedule);
   }
   console.log('PASS incident suggestions follow account holidays and local work exceptions, with manual choice still available.');
   await page.evaluate(work=>tcEditIncident(null,work),incidentFixture.work);
   await selectIncidentDay('2026-11-18');
   assert.equal(await page.locator('#incActivity').inputValue(),incidentFixture.first);
   assert.equal(await page.locator('#incCompany').inputValue(),companyId,'Ignore the stale company in the open tab');
   assert.equal(await page.locator('#incActivity option[value="stale-activity-qa"]').count(),0);
   await page.fill('#incDescription','Nota que debe seguir en el formulario');
   await page.evaluate(()=>{window.incidentQaReadFailure=true});
   await selectIncidentDay('2026-11-19');
   await page.locator('#incPlanningStatus').filter({hasText:'No se pudo consultar la planificación'}).waitFor();
   assert.equal(await page.locator('#incActivity').inputValue(),'');
   assert.equal(await page.locator('#incCompany').inputValue(),'');
   assert.equal(await page.locator('#incDescription').inputValue(),'Nota que debe seguir en el formulario');
   await page.selectOption('#incCompany',incidentFixture.other);
   await page.evaluate(()=>{window.incidentQaReadFailure=false});
   await selectIncidentDay('2026-11-18');
   assert.equal(await page.locator('#incCompany').inputValue(),incidentFixture.other,'A new verified suggestion cannot overwrite a manual company');
   await page.locator('#closeTask').click();
   console.log('PASS incidents fetch fresh planning and assignments, with no stale suggestion after an unavailable response and no lost draft.');


  }finally{
   await page.evaluate(plans=>{WORK_PLANS=plans;readAll=window.incidentQaOriginalRead;delete window.incidentQaPlan;delete window.incidentQaAssignment;delete window.incidentQaOriginalRead;delete window.incidentQaReadFailure},incidentFixture.sources);
  }
  await page.evaluate(()=>tcEditIncident());
  await page.selectOption('#incFormWork',{label:'Sin planificación QA'});
  await page.waitForFunction(()=>document.querySelector('#incPlanningStatus')?.dataset.state==='ready');
  const linkedCompanies=page.locator('#incCompany optgroup').first();
  assert.equal(await linkedCompanies.getAttribute('label'),'Empresas vinculadas a esta obra');
  assert.equal(await linkedCompanies.locator('option').innerText(),'Equipo de prueba');
  assert.equal(await page.locator('#incCompany').inputValue(),'');
  assert.equal(await page.locator('#incActivity').isVisible(),false);
  await page.selectOption('#incCompany',{label:'Equipo de prueba'});
  await page.fill('#incDescription','Incidencia sin planificación QA');
  await page.locator('#incSave').click();
  await page.locator('[data-incident]').filter({hasText:'Incidencia sin planificación QA'}).waitFor();
  const noGanttWork=await page.evaluate(async()=>{
   const work=NATIVE_WORKS.find(row=>row.name==='Sin planificación QA');
   await editDailyReport(null,work.id,planningToday());
   return work.id;
  });
  await page.locator('#dailyManual').click();
  // A single work-level company can be suggested before saving, even without a Gantt.
  const unplannedAssignments=await page.evaluate(({work,company})=>{
   const original=structuredClone(WORK_CONTRACTORS);
   const other=CONTRACTORS.find(row=>row.id!==company&&!row.archived_at).id;
   const candidate={id:'manual-company-valid-qa',user_id:session.user.id,work_id:work,activity_id:null,contractor_id:company,entry_date:'2026-11-18',planned_end:'2026-11-20'};
   window.qaUnplannedRead=readAll;
   const fresh=[
    candidate,{...candidate,id:'manual-company-second-concept-qa',concept_id:'qa-concept-same-company'},
    {...candidate,id:'manual-company-other-qa',contractor_id:other,entry_date:'2026-11-20'},
    {...candidate,id:'manual-company-historical-qa',contractor_id:other,unlinked_at:'2026-11-18T00:00:00Z'}
   ];
   WORK_CONTRACTORS=WORK_CONTRACTORS.filter(row=>row.work_id!==work).concat({...candidate,id:'stale-only-qa',contractor_id:other});
   readAll=(table,query,...args)=>table==='elite_work_contractors'&&query.includes('work_id=eq.'+work)&&query.includes('user_id=eq.'+session.user.id)?Promise.resolve(fresh):window.qaUnplannedRead(table,query,...args);
   return original;
  },{work:noGanttWork,company:companyId});
  try{
   for(const [date,expected] of [['2026-11-19',companyId],['2026-11-20',''],['2026-11-21','']]){
    await page.evaluate(({work,date})=>editDailyReport(null,work,date),{work:noGanttWork,date});
    assert.equal(await page.locator('.tc-daily-activity').count(),0,'A linked company does not invent a work item');
    await page.locator('#dailyManual').click();
    assert.equal(await page.locator('#daCompany0').inputValue(),expected);
    assert.equal(await page.locator('#daQuantity0').count(),0);
    if(expected){
     assert.equal(await page.locator('#daConcept0 option').first().getAttribute('value'),'');
     assert.equal(await page.locator('#daConcept0').inputValue(),'');
     await page.locator('#daCompany0').selectOption('');
     assert.equal(await page.locator('#daCompany0').inputValue(),'','Do not reinstate a suggestion explicitly cleared');
    }
    await page.locator('#closeTask').click();
   }
   await page.evaluate(work=>editDailyReport(null,work,'2026-11-19'),noGanttWork);
   await page.locator('#dailyManual').click();
   await page.fill('#daName0','Trabajo eventual QA');
   await page.locator('#dailyBatch').click();
   await page.locator('[data-batch-date-button="2026-11-19"]:enabled').waitFor({timeout:6000});
   assert.equal(await page.locator('[data-batch-suggestion]').count(),1);
   assert.equal(await page.locator('select[data-batch-field=contractor_id]').inputValue(),'','A suggestion does not constitute execution');
   await page.getByRole('button',{name:'Volver al parte'}).click();
   await page.evaluate(async work=>{
    const existing=readAll;
    readAll=async (table,query,...args)=>{
     if(table==='elite_work_contractors'&&query.includes('work_id=eq.'+work))throw Error('Asignaciones no disponibles QA');
     return existing(table,query,...args);
    };
    await editDailyReport(null,work,'2026-11-19');
   },noGanttWork);
   await page.locator('#dailyManual').click();
   assert.equal(await page.locator('#daCompany0').inputValue(),'','A failed read cannot auto-select the stale company');
   assert.equal(await page.locator('#daCompany0 option[value="__expand_companies__"]').count(),1,'Manual registry choice remains available after assignment read failure');
   await page.selectOption('#daCompany0','__expand_companies__');
   assert.equal(await page.locator('#daCompany0').inputValue(),'','Opening the registry never auto-selects responsibility');
   assert.equal(await page.locator('#daCompany0 option').filter({hasText:/Aridos QA/}).count(),1,'Manual choice is still available');
   await page.locator('#closeTask').click();
   await page.evaluate(({work,company})=>{
    const previous=readAll;
    readAll=(table,query,...args)=>table==='elite_work_contractors'&&query.includes('work_id=eq.'+work)?new Promise(resolve=>{
     window.releasePartBookings=()=>resolve([{id:'late-company-qa',user_id:session.user.id,work_id:work,contractor_id:company,activity_id:null}]);
    }):previous(table,query,...args);
    window.pendingPartOpen=editDailyReport(null,work,'2026-11-19');
   },{work:noGanttWork,company:companyId});
   try{
    await page.locator('#dailyManual').waitFor({timeout:5000});
    await page.locator('#dailyManual').click();
    await page.locator('#daName0').fill('Trabajo mientras responde la red QA');
    await page.locator('#daNote0').fill('No reemplazar mi borrador QA');
   }finally{await page.evaluate(async()=>{window.releasePartBookings?.();await window.pendingPartOpen;delete window.pendingPartOpen;delete window.releasePartBookings})}
   assert.equal(await page.locator('#daCompany0').inputValue(),'','A late suggestion must not overwrite manual entry');
   assert.equal(await page.locator('#daName0').inputValue(),'Trabajo mientras responde la red QA');
   assert.equal(await page.locator('#daNote0').inputValue(),'No reemplazar mi borrador QA');
   await page.locator('#closeTask').click();
  }finally{await page.evaluate(saved=>{WORK_CONTRACTORS=saved;readAll=window.qaUnplannedRead;delete window.qaUnplannedRead},unplannedAssignments)}
  console.log('PASS unplanned daily reports: suggest only one active company, count it once across resources, no quantity or automatic work, owner can clear.');
  // The same known supplier remains selectable but is only highlighted within its booking dates.
  const bookingId='dated-booking-for-qa';
  await page.evaluate(({work,company,bookingId})=>{
   const row={id:bookingId,work_id:work,user_id:session.user.id,contractor_id:company,entry_date:'2026-11-18',planned_end:'2026-11-20'};
   WORK_CONTRACTORS.push(row);
   window.beforeBookingRead=readAll;readAll=(table,query,...args)=>{
    const rows=window.beforeBookingRead(table,query,...args);
    return table==='elite_work_contractors'&&query.includes('work_id=eq.'+work)?rows.then(list=>[...list,row]):rows;
   };
  },
   {work:noGanttWork,company:companyId,bookingId});
  const groupOf=(select,id=companyId)=>page.locator(select+' option[value="'+id+'"]').evaluate(el=>el.parentElement.label);
  const preferred='Empresas vinculadas a esta obra',other='Otras empresas del registro';
  try{
   for(const [date,group] of [['2026-11-20',preferred],['2026-11-21',other]]){
    await page.evaluate(({work,date})=>editDailyReport(null,work,date),{work:noGanttWork,date});
    await page.locator('#dailyManual').click();
    if(group===other){assert.equal(await page.locator('#daCompany0 option[value="'+companyId+'"]').count(),0,'Outside the period, reveal the registry explicitly');await page.selectOption('#daCompany0','__expand_companies__');}
    assert.equal(await groupOf('#daCompany0'),group,'Report suggestions respect the end of the booking');
    await chooseReportCompany(page,'#daCompany0',companyId);
    assert.equal(await page.locator('#daCompany0').inputValue(),companyId,'Other directory companies remain selectable');
   }
   await page.evaluate(work=>tcEditIncident(null,work),noGanttWork);
   await page.fill('#incDate','2026-11-20');await page.locator('#incDate').dispatchEvent('change');
   await page.waitForFunction(()=>document.querySelector('#incPlanningStatus')?.dataset.state==='ready');
   assert.equal(await groupOf('#incCompany'),preferred);
   await page.selectOption('#incCompany',companyId);
   await page.fill('#incDate','2026-11-21');await page.locator('#incDate').dispatchEvent('change');
   await page.waitForFunction(()=>document.querySelector('#incPlanningStatus')?.dataset.state==='ready');
   assert.equal(await groupOf('#incCompany'),other);
   assert.equal(await page.locator('#incCompany').inputValue(),companyId,'Changing date must not discard a chosen company');
  }finally{
   await page.evaluate(id=>{WORK_CONTRACTORS=WORK_CONTRACTORS.filter(row=>row.id!==id);readAll=window.beforeBookingRead;delete window.beforeBookingRead},bookingId);
  }
  const suggestedPart=await page.evaluate(company=>{
   const work=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A').id;
   const other=CONTRACTORS.find(row=>row.id!==company&&!row.archived_at).id,chosen=CONTRACTORS.find(row=>row.id===company);
   const id='parte-company-context-qa',preferred=chosen.catalog.find(row=>row.name==='Bomba estacionaria QA').id,extra='qa-extra-concept';
   window.originalPartSources={read:readAll,companies:CONTRACTORS,assignments:WORK_CONTRACTORS};
   CONTRACTORS=CONTRACTORS.map(row=>row.id===company?{...row,catalog:[...row.catalog,{id:extra,name:'A general QA',unit:'h',active:true}]}:row);
   const workPlan={work_id:work,phases:[{id,name:'Montaje según asignaciones QA',start:'2026-10-18',end:'2026-10-19',weight:100,contractor_id:null,observations:[]}]};
   const owner=session.user.id;
   const recent=[
    {work_id:work,activity_id:id,contractor_id:company,concept_id:preferred,entry_date:'2026-10-18',planned_end:'2026-10-19'},
    {work_id:work,activity_id:id,contractor_id:other,entry_date:'2026-10-19',planned_end:'2026-10-19'},
    {work_id:work,activity_id:null,contractor_id:company,concept_id:extra,entry_date:'2026-10-18',planned_end:'2026-10-19'}
   ].map((row,i)=>({...row,id:'fresh-part-'+i,user_id:owner}));
   readAll=(table,query,...args)=>table==='elite_work_plans'&&query==='work_id=eq.'+work?Promise.resolve([workPlan]):table==='elite_work_contractors'&&query.includes('work_id=eq.'+work)&&query.includes('user_id=eq.'+owner)?Promise.resolve(recent):window.originalPartSources.read(table,query,...args);
   return {work,preferred,activity:id};
  },companyId);
  try{
   await page.evaluate(work=>editDailyReport(null,work,'2026-10-18'),suggestedPart.work);
   assert.equal(await page.locator('#daCompany0').inputValue(),companyId,'Unique current activity company is suggested even without a legacy primary contractor');
   assert.equal(await page.locator('#daConcept0').inputValue(),'','Do not imply a machine was used');
   assert.equal(await page.locator('#daConcept0 option').nth(1).getAttribute('value'),suggestedPart.preferred);
   assert.equal(await page.locator('#daQuantity0').count(),0);
   await page.locator('#dailyBatch').click();
   const previousDay=page.locator('[data-batch-date-button="2026-10-17"]:enabled');
   await previousDay.click({timeout:6000});
   assert.equal(await page.locator('select[data-batch-field=contractor_id][data-batch-date="2026-10-17"]').inputValue(),'','Future bookings cannot carry to another day');
   assert.equal(await page.locator('select[data-batch-field=contractor_id][data-batch-date="2026-10-18"]').inputValue(),companyId);
   await previousDay.click();
   await page.getByRole('button',{name:'Volver al parte'}).click();
   await page.evaluate(work=>editDailyReport(null,work,'2026-10-19'),suggestedPart.work);
   assert.equal(await page.locator('#daCompany0').inputValue(),'','Several companies require the user to choose');
   assert.equal(await page.locator('#daConcept0').count(),0);
   await page.locator('#closeTask').click();
   await page.evaluate(async work=>{
    const existing=readAll;
    readAll=async(table,query,...args)=>{
     const rows=await existing(table,query,...args);
     if(table!=='elite_work_plans'||query!=='work_id=eq.'+work)return rows;
     return rows.map(p=>({...p,working_calendar:{anchor:'2026-10-18',weekdays:[1,2,3,4,5],exceptions:[]}}));
    };
    await editDailyReport(null,work,'2026-10-18');
   },suggestedPart.work);
   assert.equal(await page.locator('.tc-daily-activity').count(),0,'A Sunday without an exception does not prefill execution');
   await page.getByText('Elegir actividad',{exact:true}).click();
   assert.equal(await page.locator('#dailyActivity option[value="'+suggestedPart.activity+'"]').evaluate(el=>el.parentElement.label),'Otras actividades');
   await page.selectOption('#dailyActivity',suggestedPart.activity);
   await page.locator('#dailyAdd').click();
   assert.equal(await page.locator('.tc-daily-activity h3').innerText(),'Montaje según asignaciones QA','Exceptional work can still be selected');
   await page.evaluate(work=>editDailyReport(null,work,'2026-10-19'),suggestedPart.work);
   assert.equal(await page.locator('.tc-daily-activity').count(),1,'Monday still prefills its only planned activity');
   await page.locator('#closeTask').click();
  }finally{await page.evaluate(()=>{
   readAll=window.originalPartSources.read;CONTRACTORS=window.originalPartSources.companies;WORK_CONTRACTORS=window.originalPartSources.assignments;delete window.originalPartSources;
  })}
  await page.evaluate(work=>editDailyReport(null,work,planningToday()),noGanttWork);
  await page.locator('#dailyManual').click();
  await page.fill('#daName0','Trabajo manual en lote QA');
  await page.fill('#daNote0','Observación que no debe perderse');
  await page.evaluate(()=>{window.originalDraftConfirm=window.confirm;window.confirm=message=>{window.lastDraftConfirm=message;return false}});
  try{
   for(const action of [()=>page.locator('#closeTask').click(),()=>page.keyboard.press('Escape'),()=>page.locator('#dailyHistory').click()]){
    await action();
    assert.equal(await page.locator('#daNote0').inputValue(),'Observación que no debe perderse');
    assert.equal(await page.evaluate(()=>window.lastDraftConfirm),'¿Descartar los cambios del parte?');
   }
   await page.getByRole('button',{name:'Repetir en otros días'}).click();
   // Initial availability reload redraws the date fields; interact with the finished batch.
   await page.locator('[data-batch-date-button][aria-pressed=true]:enabled').waitFor();
   const batchNote=page.locator('[data-batch-field="observations"]').first();
   await batchNote.fill('Anotado en el lote');
   await page.keyboard.press('Escape');
   assert.equal(await batchNote.inputValue(),'Anotado en el lote');
   assert.equal(await page.evaluate(()=>window.lastDraftConfirm),'¿Descartar los cambios de las jornadas?');
   await page.getByRole('button',{name:'Volver al parte'}).click();
   assert.equal(await batchNote.inputValue(),'Anotado en el lote');
   await page.evaluate(()=>{window.confirm=()=>true});
   await page.getByRole('button',{name:'Volver al parte'}).click();
   assert.equal(await page.locator('#daNote0').inputValue(),'Observación que no debe perderse');
  }finally{await page.evaluate(()=>{window.confirm=window.originalDraftConfirm;delete window.originalDraftConfirm;delete window.lastDraftConfirm})}
  await page.fill('#daNote0','');
  await page.fill('#daWorkers0','3');
  await page.getByRole('button',{name:'Repetir en otros días'}).click();
  assert.equal(await page.locator('[data-batch-field=machines]').count(),0,'The multi-day editor must not render a generic machine count');
  await page.locator('[data-batch-date-button][aria-pressed=false]').first().click();
  const progressByDay=page.locator('[data-batch-field=progress_pct]');
  assert.equal(await progressByDay.count(),2);
  assert.equal(await progressByDay.first().inputValue(),'');
  await progressByDay.first().fill('15');await progressByDay.last().fill('30');
  const batchCompany=page.locator('select[data-batch-field=contractor_id]');
  assert.equal(await batchCompany.count(),2,'Company can be changed independently for each day');
  assert.deepEqual(await batchCompany.evaluateAll(fields=>fields.map(field=>field.value)),['',''],'Do not copy an unconfirmed company suggestion into a batch');
  await chooseReportCompanyField(batchCompany.first(),companyId);
  assert.equal(await batchCompany.last().inputValue(),'');
  await page.locator('select[data-batch-field=concept_id]').selectOption({label:'Bomba estacionaria QA · h'});
  await page.locator('[data-batch-field=actual_quantity]').fill('2.5');
  assert.equal(await progressByDay.first().inputValue(),'15');
  assert.equal(await progressByDay.last().inputValue(),'30');

  const batchCreateRoute='**/rest/v1/rpc/tc_create_daily_report_batch',batchEditRoute='**/rest/v1/rpc/tc_update_daily_report_batch';
  let batchCreates=0,batchEdits=0;
  await page.route(batchCreateRoute,async route=>{
   batchCreates++;
   if(batchCreates===1){const response=await route.fetch();assert(response.ok());return route.abort('failed')}
   return route.continue();
  });
  await page.locator('#dailyBatchSave').click();
  await page.locator('#dailyBatchError').filter({hasText:/\S/}).waitFor();
  assert.equal(await progressByDay.first().inputValue(),'15');
  assert.equal(await progressByDay.last().inputValue(),'30');
  let releaseLotHistory,lotHistoryStarted,lotHistoryContinued;
  const lotHistoryGate=new Promise(resolve=>{releaseLotHistory=resolve});
  const waitLotHistory=new Promise(resolve=>{lotHistoryStarted=resolve});
  const continuedLotHistory=new Promise(resolve=>{lotHistoryContinued=resolve});
  const lotHistoryRoute=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&url.searchParams.get('work_id')==='eq.'+noGanttWork&&url.searchParams.get('order')==='report_date.desc,id.asc';
  await page.route(lotHistoryRoute,async route=>{lotHistoryStarted();await lotHistoryGate;try{await route.continue()}finally{lotHistoryContinued()}},{times:1});
  await page.locator('#dailyBatchSave').click();
  try{await page.locator('#dailyBatchForm').waitFor({state:'detached',timeout:4500});}
  catch(error){throw Error('Lote confirmado sin respuesta: '+await page.locator('#dailyBatchError').textContent(),{cause:error})}
  assert.equal(batchCreates,1,'Confirmed create never sends a second write');
  const lot=await page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work),noGanttWork);
  assert.equal(lot.length,2);
  assert.equal(new Set(lot.map(row=>row.batch_id)).size,1);
  assert(lot[0].batch_id);
  assert.deepEqual(lot.map(row=>row.activities[0].progress_pct).sort((a,b)=>a-b),[15,30]);
  const withMachine=lot.find(row=>row.activities[0].progress_pct===15);
  assert.equal(withMachine.activities[0].workers,0,'A confirmed resource does not copy the hidden worker count.');
  assert.equal(lot.find(row=>row.id!==withMachine.id).activities[0].workers,3,'Manual worker count remains for the day without a company resource.');
  assert.equal(withMachine.activities[0].contractor_id,companyId);
  assert.equal(withMachine.activities[0].concept_name,'Bomba estacionaria QA');
  assert.equal(withMachine.activities[0].actual_quantity,2.5);
  assert.equal(lot.find(row=>row.id!==withMachine.id).activities[0].contractor_id,undefined);

  try{
   await waitLotHistory;
   await page.evaluate(reportId=>editDailyReport(reportId),lot[0].id);
   await page.locator('#dailyForm').waitFor({timeout:3000});
   assert.equal(await page.locator('#daPercent0').inputValue(),String(lot[0].activities[0].progress_pct));
  }finally{releaseLotHistory();await continuedLotHistory;await page.unroute(batchCreateRoute);}
  await page.locator('#reportResults').waitFor({state:'attached'});
  await page.getByRole('button',{name:'Editar jornadas del lote',exact:true}).click();
  await page.locator('[data-batch-date-button][aria-pressed=false]').click();
  const workersByDay=page.locator('[data-batch-field=workers]');
  assert.equal(await workersByDay.count(),1);
  await chooseReportCompanyField(batchCompany.first(),anotherCompany.id);
  assert.equal(await page.locator('[data-batch-field=actual_quantity]').count(),0,'Changing the company clears only the incompatible resource and quantity');
  assert.equal(await workersByDay.count(),2,'Manual workers become available for the company without catalogue resources.');
  await workersByDay.first().fill('4');
  await workersByDay.last().fill('5');
  assert.equal(await workersByDay.first().inputValue(),'4');
  assert.equal(await workersByDay.last().inputValue(),'5');

  await page.route(batchEditRoute,async route=>{
   batchEdits++;
   if(batchEdits===1)return route.abort('failed');
   if(batchEdits===2){const response=await route.fetch();assert(response.ok());return route.abort('failed')}
   return route.continue();
  });
  const saveBatchEdit=page.getByRole('button',{name:'Guardar jornadas elegidas',exact:true});
  await saveBatchEdit.click();
  await page.locator('#dailyBatchError').filter({hasText:/\S/}).waitFor();
  const beforeRetry=await page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work),noGanttWork);
  assert.equal(beforeRetry.find(row=>row.id===withMachine.id).activities[0].workers,0);
  assert.equal(beforeRetry.find(row=>row.id!==withMachine.id).activities[0].workers,3);
  assert.equal(await workersByDay.first().inputValue(),'4');
  await saveBatchEdit.click();
  await page.waitForFunction(()=>!document.querySelector('#dailyBatchSave').disabled);
  assert.equal(batchEdits,2);
  await workersByDay.first().fill('6');
  await saveBatchEdit.click();
  await page.locator('#dailyBatchError').filter({hasText:/no coincide/}).waitFor();
  assert.equal(batchEdits,2,'A changed draft cannot overwrite a batch already saved');
  assert.equal(await workersByDay.first().inputValue(),'6');
  await workersByDay.first().fill('4');
  await saveBatchEdit.click();
  await page.locator('#dailyBatchForm').waitFor({state:'detached'});
  assert.equal(batchEdits,2,'Confirmed edit recovers without a third write');
  await page.unroute(batchEditRoute);
  await page.waitForSelector('#reportWork',{state:'attached'});
  assert.equal(await page.locator('#reportWork').inputValue(),noGanttWork,'Saving a batch opens the history of the same work');
  let editedLot=await page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work+'&order=report_date.asc'),noGanttWork);
  assert.equal(editedLot.length,2);
  assert(editedLot.every(row=>row.batch_id===lot[0].batch_id));
  assert.deepEqual(editedLot.map(row=>row.activities[0].workers),[4,5]);
  assert.equal(editedLot[0].activities[0].contractor_id,anotherCompany.id);
  assert.equal(editedLot[0].activities[0].actual_quantity,undefined);
  assert.equal(editedLot[1].activities[0].contractor_id,undefined);

  console.log('PASS batch retry: original draft preserved, known create and edit verified without a repeated write, changed draft protected.');
  const dayReads=[],dayReadRoute=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&url.searchParams.get('work_id')==='eq.'+noGanttWork;
  await page.route(dayReadRoute,async route=>{
   const url=new URL(route.request().url()),response=await route.fetch();
   dayReads.push([url.searchParams.get('report_date'),url.searchParams.get('batch_id'),(await response.json()).length]);
   await route.fulfill({response});
  });
  try{
   await page.evaluate(({work,day})=>editDailyReport(null,work,day),{work:noGanttWork,day:editedLot[0].report_date});
   await page.locator('#dailyForm').waitFor();
   assert.equal(await page.locator('#daWorkers0').inputValue(),'4');
   await page.locator('#dailyBatch').click();
   await page.locator('#dailyBatchForm').waitFor();
   assert.deepEqual(await page.locator('[data-batch-date-button]').evaluateAll(nodes=>nodes.map(el=>el.dataset.batchDateButton)),editedLot.map(row=>row.report_date));
   assert.deepEqual(dayReads,[['eq.'+editedLot[0].report_date,null,1],[null,'eq.'+editedLot[0].batch_id,2]]);
   await page.locator('#closeTask').click();await page.locator('#closeTask').click();
  }finally{await page.unroute(dayReadRoute)}
  assert.deepEqual(await page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work+'&order=report_date.asc'),noGanttWork),editedLot);
  console.log('PASS opening a saved work day retrieves one report and just its own batch, with editing and previous dates intact.');

  let batchAvailable=false;
  const optionalLot=url=>dayReadRoute(url)&&url.searchParams.get('batch_id')==='eq.'+editedLot[0].batch_id;
  await page.route(optionalLot,route=>batchAvailable?route.fallback():route.fulfill({status:503,json:{message:'No se pudo leer el lote QA'}}));
  try{
   await page.evaluate(({work,day})=>editDailyReport(null,work,day),{work:noGanttWork,day:editedLot[0].report_date});
   await page.locator('#dailyForm').waitFor({timeout:4500});
   assert.equal(await page.locator('#daWorkers0').inputValue(),'4');
   assert.equal(await page.locator('#dailyBatch').count(),0,'An incomplete batch cannot be edited');
   await page.locator('#daWorkers0').fill('7');
   batchAvailable=true;
   await page.getByRole('button',{name:'Comprobar lote',exact:true}).click();
   await page.locator('#dailyBatch').waitFor();
   assert.equal(await page.locator('#daWorkers0').inputValue(),'7','Batch recovery cannot overwrite a day draft');
   await page.locator('#daWorkers0').fill('4');
   await page.locator('#closeTask').click();
   batchAvailable=false;
   await page.evaluate(({work,day})=>editDailyReport(null,work,day),{work:noGanttWork,day:editedLot[0].report_date});
   await page.locator('#dailyForm').waitFor();
   await page.locator('#daWorkers0').fill('8');
   await page.locator('#dailySave').click();
   await page.locator('#dailyForm').waitFor({state:'detached'});
   const afterDayEdit=await page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work+'&order=report_date.asc'),noGanttWork);
   assert.equal(afterDayEdit[0].batch_id,editedLot[0].batch_id);
   assert.equal(afterDayEdit[0].activities[0].workers,8);
   assert.deepEqual(afterDayEdit[1],editedLot[1],'Editing a verified day with an unavailable batch must not change its sibling');
   editedLot=afterDayEdit;
   console.log('PASS saved day: optional batch failure keeps the day editable and recovery preserves the draft and sibling day.');
  }finally{await page.unroute(optionalLot)}
  const copyDay=new Date(Date.parse(editedLot[0].report_date+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  await page.evaluate(({work,day})=>editDailyReport(null,work,day),{work:noGanttWork,day:copyDay});
  await page.locator('#dailyCopyLast').click();
  assert.equal(await page.locator('#daName0').inputValue(),'Trabajo manual en lote QA');
  assert.equal(await page.locator('#daPercent0').inputValue(),'');
  assert.equal(await page.locator('#daWorkers0').inputValue(),'0');
  await page.setViewportSize({width:390,height:844});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:path.join(dir,'reutilizar-parte-390.png'),fullPage:true});
  const unchangedLot=await page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work+'&order=report_date.asc'),noGanttWork);
  assert.deepEqual(unchangedLot,editedLot,'Reusing a report changes only the draft');
  await page.locator('#closeTask').click();await page.setViewportSize({width:1366,height:900});
  const resourceCalendarFixture=await page.evaluate(()=>{
   const a=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A').id,b=NATIVE_WORKS.find(row=>row.name==='Obra de prueba B').id;
   const originals=structuredClone(WORK_PLANS),cal={anchor:'2026-12-01',weekdays:[1,2,3,4,5],exceptions:[{date:'2026-12-07',working:true,name:'Lunes laborable de prueba'}]};
   const A={...planOf(a),work_id:a,working_calendar:cal};
   const row={id:'availability-calendar-fixture',name:'Actividad calendario QA',start:'2026-12-04',end:'2026-12-07'};
   const B={...planOf(b),work_id:b,working_calendar:cal,phases:[row]};
   // Leave a stale, seven-day calendar in the local state. The saved weekdays come from the scoped read.
   WORK_PLANS=WORK_PLANS.filter(plan=>plan.work_id!==a&&plan.work_id!==b).concat([A,B].map(plan=>({...plan,working_calendar:{...cal,weekdays:[0,1,2,3,4,5,6]}})));
   return {work:b,activity:row.id,originals,saved:[A,B]};
  });
  const overlapCalendars=url=>url.pathname.endsWith('/rest/v1/elite_work_plans')&&url.searchParams.get('work_id')?.startsWith('in.(')&&url.searchParams.get('select')?.includes('working_calendar,phases');
  let calendarsUnavailable=false,calendarReads=0;
  await page.route(overlapCalendars,route=>{
   calendarReads++;
   const scope=new URL(route.request().url()).searchParams.get('work_id');
   assert.deepEqual(new Set(scope.slice(4,-1).split(',')),new Set(resourceCalendarFixture.saved.map(plan=>plan.work_id)));
   return calendarsUnavailable?route.fulfill({status:503,json:{message:'Sin calendarios QA'}}):route.fulfill({json:resourceCalendarFixture.saved});
  });
  const overlapRows=url=>url.pathname.endsWith('/rest/v1/elite_work_contractors')&&url.searchParams.get('contractor_id')==='eq.'+companyId&&url.searchParams.get('select')?.includes('activity_name,concept_id,entry_date,planned_end');
  await page.route(overlapRows,async route=>{
   const response=await route.fetch();
   const rows=await response.json();
   await route.fulfill({response,json:rows.map(row=>row.id===reviewed.id?{...row,planned_end:'2026-12-07'}:row)});
  });
  try{
   await page.evaluate(({work,activity,company})=>editWorkContractor(null,company,{workId:work,activityId:activity}),{...resourceCalendarFixture,company:companyId});
   await page.selectOption('#controlConcept',{label:'Bomba estacionaria QA'});
   await page.fill('#controlEntry','2026-12-04');await page.fill('#controlEnd','2026-12-06');
   await page.locator('#controlEnd').press('Tab');
   const notice=page.locator('.tc-assignment-incidents');
   await notice.getByText('Posible conflicto de disponibilidad',{exact:true}).waitFor();
   const calendarDates=notice.locator('[data-tc-overlap-dates][aria-label="Días laborables coincidentes"]');
   const coincident=calendarDates.locator('time');
   await coincident.first().waitFor();
   assert.deepEqual(await coincident.evaluateAll(el=>el.map(e=>e.dateTime)),['2026-12-04']);
   await page.fill('#controlEnd','2026-12-07');await page.locator('#controlEnd').press('Tab');
   await calendarDates.locator('time[datetime="2026-12-07"]').waitFor({timeout:5000});
   assert.deepEqual(await coincident.evaluateAll(el=>el.map(e=>e.dateTime)),['2026-12-04','2026-12-07']);
   assert.doesNotMatch(await calendarDates.innerText(),/→/,'A closed weekend must not appear inside a continuous warning');
   await page.fill('#controlEnd','2026-12-06');await page.locator('#controlEnd').press('Tab');
   await page.fill('#controlEntry','2026-12-05');await page.locator('#controlEntry').press('Tab');
   await page.waitForFunction(()=>!document.querySelector('.tc-assignment-incidents')?.textContent.includes('Posible conflicto de disponibilidad'));
   assert.equal(await notice.getByText(/^Incidencias detectadas/).count(),1,'Incidents remain visible when the only overlap is on closed days');
   assert(calendarReads>0);
   calendarsUnavailable=true;
   await page.fill('#controlEnd','2026-12-05');await page.locator('#controlEnd').press('Tab');
   await notice.getByText('Posible conflicto de disponibilidad',{exact:true}).waitFor();
   assert.equal(await notice.locator('[aria-label="Coincidencia por fechas"] time').getAttribute('datetime'),'2026-12-05');
   await page.locator('#closeTask').click();
   console.log('PASS assignment availability uses current scoped calendars, not stale cache, and falls back conservatively if unavailable.');
  }finally{await page.unroute(overlapRows);await page.unroute(overlapCalendars);await page.evaluate(plans=>{WORK_PLANS=plans},resourceCalendarFixture.originals)}
  // A work newly synced from another device can be missing from the in-memory list.
  const sourceWork=await page.evaluate(()=>NATIVE_WORKS.find(row=>row.name==='Obra de prueba A'));
  const scopedWorks=url=>url.pathname.endsWith('/rest/v1/elite_works')&&url.searchParams.get('select')==='id,user_id,name,archived_at';
  const originalWorkRows=await page.evaluate(id=>{const previous=NATIVE_WORKS;NATIVE_WORKS=NATIVE_WORKS.filter(w=>w.id!==id);return previous},sourceWork.id);
  let workStatus='active',scopedChecks=0;
  await page.route(scopedWorks,route=>{
   scopedChecks++;
   const query=new URL(route.request().url()).searchParams;
   assert.equal(query.get('id'),'in.('+sourceWork.id+')');
   assert.equal(query.get('user_id'),'eq.'+sourceWork.user_id);
   if(workStatus==='unavailable')return route.fulfill({status:503,json:{message:'No se pudieron leer obras QA'}});
   return route.fulfill({json:[{id:sourceWork.id,user_id:sourceWork.user_id,name:sourceWork.name,archived_at:workStatus==='archived'?'2026-12-09T11:00:00Z':null}]});
  });
  const checkOtherWork=async (mode,shown,oneDay=false)=>{
   workStatus=mode;
   await page.evaluate(id=>editWorkContractor(null,id),companyId);
   await page.selectOption('#controlRowWork',{label:'Sin planificación QA'});
   await page.selectOption('#controlConcept',{label:'Bomba estacionaria QA'});
   await page.fill('#controlEntry','2026-12-05');if(!oneDay)await page.fill('#controlEnd','2026-12-07');await page.locator('#controlEntry').press('Tab');
   const notice=page.locator('.tc-assignment-incidents');
   if(shown)await notice.getByText('Posible conflicto de disponibilidad',{exact:true}).waitFor();
   else{
    await notice.getByText(/^Incidencias detectadas/).waitFor();
    assert.equal(await notice.getByText('Posible conflicto de disponibilidad',{exact:true}).count(),0);
   }
   if(mode==='active')assert.match(await notice.innerText(),/Obra de prueba A/);
   if(oneDay){
    assert.equal(await page.locator('#controlEnd').inputValue(),'','Do not invent an end date in the form');
    assert.deepEqual(await notice.locator('[data-tc-overlap-dates] time').evaluateAll(nodes=>nodes.map(node=>node.dateTime)),['2026-12-05']);
   }
   if(mode==='unavailable')assert.match(await notice.innerText(),/Otra obra/);
   await page.locator('#closeTask').click();
  };
  try{
   await checkOtherWork('active',true);
   await checkOtherWork('active',true,true);
   await checkOtherWork('archived',false);
   await checkOtherWork('unavailable',true);
   assert(scopedChecks>=3);
  }finally{await page.unroute(scopedWorks);await page.evaluate(works=>{NATIVE_WORKS=works},originalWorkRows)}
  console.log('PASS assignment availability checks exact current work status, including works absent from cache; failures retain a possible overlap.');
  await page.evaluate(id=>editWorkContractor(null,id),companyId);
  await page.selectOption('#controlRowWork',{label:'Sin planificación QA'});
  await page.selectOption('#controlConcept',{label:'Bomba estacionaria QA'});
  await page.fill('#controlEntry','2026-12-05');
  await page.fill('#controlEnd','2026-12-07');
  await page.fill('#controlQuantity','2.5');
  await page.locator('#controlEnd').press('Tab');
  const sameNotice=page.locator('.tc-assignment-incidents');
  await sameNotice.getByText('Posible conflicto de disponibilidad',{exact:true}).waitFor();
  assert((await sameNotice.innerText()).includes('Obra de prueba A'));
  assert((await sameNotice.innerText()).includes('Incidencias detectadas'));
  const otherBooking=await page.evaluate(async id=>{
   const access='/rest/v1/elite_work_contractors?id=eq.'+encodeURIComponent(id);
   const before=(await readAll('elite_work_contractors','id=eq.'+encodeURIComponent(id)))[0];
   const [after]=await eliteRequest(access+'&updated_at=eq.'+encodeURIComponent(before.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({notes:'Nota ajena al periodo QA'})});
   return {before,after};
  },linkedResource.id);
  assert.notEqual(otherBooking.after.updated_at,otherBooking.before.updated_at);
  const assignmentWriteURL=url=>/\/(elite_work_contractors|rpc\/tc_save_assignment_reviewed)$/.test(url.pathname);
  const assignmentInput=request=>{const sent=request.postDataJSON();return sent?.record_input??sent;};
  if(process.env.TC_QA_RESERVATION_REVIEW==='1'){
   const createScope=assignmentWriteURL;
   let unseenFallback=0;
   await page.route(createScope,async route=>{
    const incoming=route.request(),pathname=new URL(incoming.url()).pathname;
    if(incoming.method()!=='POST')return route.continue();
    if(pathname.endsWith('/rpc/tc_save_assignment_reviewed'))return route.fulfill({status:404,json:{code:'PGRST202',message:'Could not find function public.tc_save_assignment_reviewed in schema cache'}});
    unseenFallback++;return route.continue();
   });
   await page.locator('#controlSave').click();
   await page.locator('#controlFormError').getByText(/Could not find function/).waitFor();
   assert.equal(unseenFallback,0,'If rollback removes the write RPC, do not send a legacy write');
   await page.unroute(createScope);
   let draftRequest,changed=false;
   await page.route(createScope,async route=>{
    const incoming=route.request();
    if(incoming.method()!=='POST'||changed)return route.continue();
    draftRequest=assignmentInput(incoming);changed=true;
    assert.match(draftRequest.incident_review.context_v1,/^[a-f0-9]{64}$/);
    await page.evaluate(async ({company})=>{
     await eliteRequest('/rest/v1/elite_incidents',{method:'POST',body:JSON.stringify({contractor_id:company,
      incident_date:planningToday(),description:'Incidencia después de revisar la reserva QA'})});
    },{company:companyId});
    return route.continue();
   });
   await page.locator('#controlSave').click();
   await page.locator('#controlFormError').getByText(/disponibilidad o las incidencias cambiaron/).waitFor();
   assert(changed);assert.equal(await page.locator('#controlQuantity').inputValue(),'2.5');
   assert.deepEqual(await page.evaluate(async id=>readAll('elite_work_contractors','id=eq.'+id),draftRequest.id),[]);
   await page.unroute(createScope);
   await page.locator('#controlSave').click();
   await sameNotice.getByText('Incidencia después de revisar la reserva QA',{exact:true}).waitFor();
   assert.equal(await page.locator('#controlRowForm').count(),1);
   console.log('PASS assignment review: late incident stops the write on the server and retains the exact draft.');
  }
  await page.locator('#controlSave').click();
  await page.locator('#controlRowForm').waitFor({state:'detached',timeout:4500});
  console.log('PASS assignment availability: a note-only edit on the other booking does not ask for a second confirmation.');
  const acceptedOverlap=await page.evaluate(async ({company,work})=>(await readAll('elite_work_contractors','contractor_id=eq.'+company)).find(row=>row.work_id===work)?.incident_review,{company:companyId,work:noGanttWork});
  assert.equal(acceptedOverlap.availability_count,1);
  assert.equal(acceptedOverlap.context_v1,undefined,'The transport token is never part of stored history');
  // A resource's inline Checklist date must not bypass the shared availability review.
  const assignmentBeforeDate=await page.evaluate(async ({company,work})=>(await readAll('elite_work_contractors','contractor_id=eq.'+company)).find(row=>row.work_id===work),{company:companyId,work:noGanttWork});
  await page.evaluate(id=>openChecklist('providers',id),noGanttWork);
  await page.setViewportSize({width:390,height:900});
  const resourceRow=page.locator('.tc-sheet-table tbody tr').filter({hasText:'Bomba estacionaria QA'});
  const inlineEntry=resourceRow.locator('input[type=date]').first();
  const storedAssignment=()=>page.evaluate(async id=>(await readAll('elite_work_contractors','id=eq.'+id))[0],assignmentBeforeDate.id);
  const editInline=async()=>{await inlineEntry.fill('2026-12-04');await inlineEntry.dispatchEvent('change');};
  await editInline();
  try{await page.locator('#controlRowForm').waitFor({timeout:3500})}
  catch(error){throw Error('Checklist omitió revisar la nueva fecha: '+(await storedAssignment()).entry_date,{cause:error})}
  assert.equal(await page.locator('#controlEntry').inputValue(),'2026-12-04');
  assert.equal(await page.locator('#controlEnd').inputValue(),'2026-12-07');
  assert.equal(await page.locator('#controlQuantity').inputValue(),'2.5');
  await sameNotice.getByText('Posible conflicto de disponibilidad',{exact:true}).waitFor();
  assert.equal((await storedAssignment()).entry_date,'2026-12-05','No assignment write before explicit save');
  await page.locator('#closeTask').click();
  assert.equal(await inlineEntry.inputValue(),'2026-12-05');
  const deviceEdit=await page.evaluate(({id,updated_at})=>eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+id+'&updated_at=eq.'+encodeURIComponent(updated_at),{method:'PATCH',body:JSON.stringify({notes:'Nota guardada desde otro dispositivo QA'})}),assignmentBeforeDate);
  assert.equal(deviceEdit.length,1);
  await editInline();
  await page.locator('#controlNotes').waitFor();
  assert.equal(await page.locator('#controlEntry').inputValue(),'2026-12-04','The intended inline date remains in the draft');
  assert.equal(await page.locator('#controlNotes').inputValue(),'Nota guardada desde otro dispositivo QA','Unrelated current fields are not replaced with stale inline data');
  await sameNotice.getByText('Posible conflicto de disponibilidad',{exact:true}).waitFor();
  await page.locator('#controlSave').click();
  await page.locator('#controlRowForm').waitFor({state:'detached'});
  await page.waitForFunction(id=>document.querySelector('[data-sheet-delete="'+id+'"]')?.closest('tr')?.querySelector('input[type=date]')?.value==='2026-12-04',assignmentBeforeDate.id,{timeout:5000});
  const movedAssignment=await storedAssignment();
  assert.equal(movedAssignment.id,assignmentBeforeDate.id);
  assert.equal(movedAssignment.incident_review.availability_count,1);
  assert.equal(Number(movedAssignment.planned_quantity),2.5);
  assert.equal(movedAssignment.planned_end,assignmentBeforeDate.planned_end);
  assert.equal(movedAssignment.notes,'Nota guardada desde otro dispositivo QA');
  assert.equal(await resourceRow.count(),1);
  await page.evaluate(()=>{const original=window.prompt;window.prompt=()=> 'Observaciones QA';try{tcSheetAddColumn()}finally{window.prompt=original}});
  const observation=resourceRow.getByRole('textbox',{name:/Observaciones QA/});
  await observation.waitFor();
  const draftRoute=url=>url.pathname.endsWith('/rest/v1/elite_work_contractors')&&url.searchParams.get('id')==='eq.'+movedAssignment.id;
  let failedDraftWrites=0;
  await page.route(draftRoute,route=>{
   if(route.request().method()==='PATCH'&&route.request().postDataJSON().cell_values&&++failedDraftWrites===1)return route.fulfill({status:503,json:{message:'Sin conexión QA'}});
   return route.continue();
  });
  try{
   await observation.fill('Borrador de proveedor QA');await observation.press('Tab');
   await page.locator('#sheetRetryCell').waitFor();
   assert.equal(await observation.inputValue(),'Borrador de proveedor QA');
   await page.evaluate(()=>window.dispatchEvent(new Event('online')));
   assert.equal(await observation.inputValue(),'Borrador de proveedor QA');
   const before=await storedAssignment();assert.equal(before.notes,movedAssignment.notes);
   const otherDevice=await page.evaluate(({id,updated_at})=>eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+id+'&updated_at=eq.'+encodeURIComponent(updated_at),{method:'PATCH',body:JSON.stringify({notes:'Otra revisión QA'})}),before);
   assert.equal(otherDevice.length,1);
   await page.locator('#sheetRetryCell').click();
   await page.locator('#sheetSaveStatus').filter({hasText:/Copia el borrador/}).waitFor();
   assert.equal(await observation.inputValue(),'Borrador de proveedor QA');
   assert(await observation.evaluate(el=>el.readOnly));
   assert.equal(await page.locator('#sheetRetryCell').count(),0);
   const after=await storedAssignment();
   assert.equal(after.notes,'Otra revisión QA');assert.deepEqual(after.cell_values,before.cell_values);
   assert.equal(failedDraftWrites,2);
  }finally{await page.unroute(draftRoute)}
  console.log('PASS provider Checklist keeps the text draft on connection loss and stale revision, without overwriting the other device.');
  await page.setViewportSize({width:1366,height:900});
  await page.evaluate(id=>tcOpenEconomy(id),noGanttWork);
  await page.getByRole('button',{name:'Ingresar datos',exact:true}).click();

  await page.evaluate(()=>{window.companyRead=readAll;readAll=async(table,query)=>{if(table==='elite_work_contractors')throw Error('Sin conexión QA');return companyRead(table,query)}});
  await page.getByRole('button',{name:'Empresas asignadas',exact:true}).click();
  await page.getByRole('button',{name:'Reintentar',exact:true}).waitFor();
  assert(await page.locator('#ecCompanyNew').isDisabled());
  await page.evaluate(()=>{readAll=companyRead;delete window.companyRead});
  await page.getByRole('button',{name:'Reintentar',exact:true}).click();

  await page.locator('#ecCompanyList').getByRole('heading',{name:'Aridos QA',exact:true}).waitFor();
  assert((await page.locator('#ecCompanyList').innerText()).includes('Cantidad prevista: 2,5'));
  assert((await page.locator('#ecCompanyList').innerText()).includes('Periodo previsto: 04/12/2026 – 07/12/2026'));
  assert.equal(await page.getByRole('button',{name:'Volver al ingreso de datos',exact:true}).count(),1);
  await page.setViewportSize({width:390,height:900});
  assert(await page.locator('#taskDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Assigned companies must fit the mobile dialog');
  await page.screenshot({path:path.join(dir,'empresas-asignadas-390.png')});
  await page.setViewportSize({width:1366,height:900});

  const editFromControl=page.locator('#ecCompanyList').getByRole('button').filter({hasText:'Bomba estacionaria QA'});
  const exactEditorRead=url=>url.pathname.endsWith('/rest/v1/elite_work_contractors')&&url.searchParams.get('id')==='eq.'+movedAssignment.id&&url.searchParams.has('user_id');
  const failExactEditorRead=route=>route.fulfill({status:503,json:{message:'Sin lectura QA'}});
  await page.route(exactEditorRead,failExactEditorRead);
  await editFromControl.click();
  await page.locator('[data-assignment-editor-status]').filter({hasText:'No se pudo consultar la asignación'}).waitFor();
  assert.equal(await page.locator('#controlRowForm').count(),0,'Do not edit cached data after an unavailable read');
  await page.unroute(exactEditorRead,failExactEditorRead);
  await editFromControl.click();
  await page.locator('#controlRowForm').waitFor();
  assert.equal(await page.locator('#controlNotes').inputValue(),'Otra revisión QA');
  assert.equal(await page.locator('#controlActivity').isVisible(),false);
  await page.selectOption('#controlConcept','');
  await sameNotice.getByText(/^Incidencias detectadas/).waitFor({timeout:4000});
  assert.equal(await sameNotice.getByText('Posible conflicto de disponibilidad',{exact:true}).count(),0);
  assert.equal((await storedAssignment()).concept_id,movedAssignment.concept_id,'Removing the concept is only a draft until saved');
  await page.locator('#controlSave').click();
  const sameAssignment=page.locator('[data-ec-assignment="'+movedAssignment.id+'"]');
  await sameAssignment.getByText('Asignación general a obra',{exact:true}).waitFor();
  const noConcept=await storedAssignment();
  assert.equal(noConcept.id,movedAssignment.id);
  assert.equal(noConcept.contractor_id,movedAssignment.contractor_id);
  assert.equal(noConcept.concept_id,null);
  assert.equal(noConcept.planned_quantity,null);
  assert.equal(noConcept.planned_end,null);
  assert(noConcept.incident_review.count>0);
  assert.notEqual(noConcept.incident_review.fingerprint,movedAssignment.incident_review.fingerprint);
  assert.equal(noConcept.incident_review.availability_count,undefined,'An assignment without a concept does not reserve a resource');

  await page.locator('#closeTask').click();
  await page.evaluate(id=>openChecklist('providers',id),noGanttWork);
  const sameChecklist=page.locator('[data-sheet-delete="'+movedAssignment.id+'"]').locator('xpath=ancestor::tr');
  await sameChecklist.locator('.control-name').click();
  await page.selectOption('#controlConcept',movedAssignment.concept_id);
  await page.fill('#controlEnd',String(movedAssignment.planned_end).slice(0,10));
  await page.fill('#controlQuantity',String(movedAssignment.planned_quantity));
  await page.locator('#controlQuantity').press('Tab');
  await sameNotice.getByText('Posible conflicto de disponibilidad',{exact:true}).waitFor();
  await page.locator('#controlSave').click();
  await sameChecklist.getByText('Bomba estacionaria QA',{exact:false}).waitFor();
  assert.equal((await storedAssignment()).concept_id,movedAssignment.concept_id);
  await page.evaluate(id=>tcOpenEconomy(id,'entry'),noGanttWork);
  await page.getByRole('button',{name:'Empresas asignadas',exact:true}).click();
  await sameAssignment.click();
  await page.fill('#controlNotes','Anotado desde Control de Avance');
  await page.locator('#controlSave').click();
  await page.locator('#ecCompanyList').getByRole('heading',{name:'Aridos QA',exact:true}).waitFor();
  const fromProgress=await page.evaluate(async ({work,company})=>(await readAll('elite_work_contractors','work_id=eq.'+work+'&contractor_id=eq.'+company))[0],{work:noGanttWork,company:companyId});
  assert.equal(fromProgress.notes,'Anotado desde Control de Avance');
  assert.equal(fromProgress.id,movedAssignment.id);
  await page.locator('#closeTask').click();
  await page.evaluate(id=>openChecklist('providers',id),noGanttWork);
  assert.equal(await inlineEntry.inputValue(),'2026-12-04');
  await resourceRow.locator('.control-name').click();
  assert.equal(await page.locator('#controlNotes').inputValue(),'Anotado desde Control de Avance');
  await page.locator('#closeTask').click();
  await page.evaluate(id=>tcOpenEconomy(id),noGanttWork);
  await page.getByRole('button',{name:'Ingresar datos',exact:true}).click();
  await page.getByRole('button',{name:'Empresas asignadas',exact:true}).click();
  console.log('PASS assignment dates: Checklist reviews overlaps before writing; cancellation preserved; same row in both tools.');
  const termButton=()=>page.locator('#ecCompanyList section').filter({hasText:'Aridos QA'}).getByRole('button',{name:'Historial de precios',exact:true});
  const termsEndpoint=/\/rest\/v1\/elite_work_contractors\?/;
  let termReads=0,termWrites=0;
  const termsRoute=async route=>{
   const request=route.request(),query=new URL(request.url()).searchParams;
   if(request.method()==='PATCH'){termWrites++;return route.fallback()}
   if(request.method()!=='GET'||query.get('id')!=='eq.'+fromProgress.id)return route.fallback();
   assert.equal(query.get('work_id'),'eq.'+noGanttWork);
   assert.equal(query.get('user_id'),'eq.'+fromProgress.user_id);
   if(++termReads===1)return route.fulfill({status:503,json:{message:'Interrupción QA'}});
   return route.fulfill({status:200,json:[{...fromProgress,unlinked_at:'2026-12-05T00:00:00Z',economic_terms:[{id:'revision-qa',mode:'unit',unit:'h',price:73.15,valid_from:'2026-12-04',note:'Revisión posterior QA',reference:''}]}]});
  };
  await page.route(termsEndpoint,termsRoute);
  await termButton().click();
  await page.getByText('No se pudieron cargar las condiciones vigentes.',{exact:false}).waitFor();
  assert.equal(await page.locator('#tcTermsForm').count(),0,'An unavailable response must not open a stale editor');
  await termButton().click();
  await page.getByText('Revisiones (1)',{exact:true}).waitFor();
  assert.match(await page.locator('[data-terms-rate=current]').innerText(),/73,15/);
  assert.equal(await page.locator('#tcTermsForm').count(),0,'A recently retired assignment opens as history');
  assert.equal(termReads,2);assert.equal(termWrites,0);
  await page.unroute(termsEndpoint,termsRoute);
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();
  await termButton().waitFor();
  console.log('PASS contract terms retry: fresh exact assignment and owner/work scope, history if retired, no stale editor or write.');
  await page.locator('#ecCompanyList section').filter({hasText:'Aridos QA'}).getByRole('button',{name:'Historial de precios',exact:true}).click();
  await page.getByText('Importar contrato',{exact:true}).click();
  await page.locator('#tcTermsImportFile').setInputFiles({name:'contrato-qa.csv',mimeType:'text/csv',buffer:Buffer.from(
   'Empresa;Recurso;Modalidad;Unidad;Importe;Vigente desde;Referencia;Alcance\nAridos QA;Bomba estacionaria QA;Tarifa por unidad;h;40,125;01/11/2026;Contrato QA;Condiciones originales'
  )});
  await page.getByRole('button',{name:'Aplicar a la revisión'}).waitFor();
  assert.equal(await page.locator('#tcTermsPrice').inputValue(),'');
  await page.getByRole('button',{name:'Aplicar a la revisión'}).click();
  assert.equal(await page.locator('#tcTermsPrice').inputValue(),'40.125');
  assert.equal(await page.locator('#tcTermsDate').inputValue(),'2026-11-01');
  assert.equal((await storedAssignment()).economic_terms??null,null,'Applying the import only fills the review; no tariff is saved.');
  await page.locator('#tcTermsSave').click();
  await page.getByText('Revisiones (1)',{exact:true}).waitFor();
  assert.equal(await page.locator('#tcTermsForm').isVisible(),false);
  assert.equal(await page.locator('[data-terms-rate=current] time').getAttribute('datetime'),'2026-11-01');
  await page.getByText('Nueva revisión',{exact:true}).click();
  await page.selectOption('#tcTermsMode','fixed');
  await page.fill('#tcTermsPrice','1000');
  await page.fill('#tcTermsDate','2026-12-01');
  await page.fill('#tcTermsNote','Acuerdo de precio cerrado QA');
  await page.locator('#tcTermsSave').click();
  await page.getByText('Revisiones (2)',{exact:true}).waitFor();
  await page.getByText('Revisiones (2)',{exact:true}).click();
  assert((await page.locator('#taskDialog').innerText()).includes('40,125'));
  assert((await page.locator('#taskDialog').innerText()).includes('Precio cerrado'));
  await page.setViewportSize({width:390,height:900});
  assert(await page.locator('#taskDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  await page.screenshot({path:path.join(dir,'contrato-tarifas-390.png')});
  await page.setViewportSize({width:1366,height:900});
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();
  await page.locator('#ecCompanyList').getByRole('heading',{name:'Aridos QA',exact:true}).waitFor();
  const termRows=await page.evaluate(async id=>readAll('elite_work_contractors','id=eq.'+id),fromProgress.id);
  assert.equal(termRows[0].economic_terms.length,2);
  assert.equal(termRows[0].economic_terms[0].price,40.125);
  assert.equal(termRows[0].economic_terms[1].mode,'fixed');
  // Price actual quantities on a work without Gantt, using a dated unit revision.
  await page.locator('#ecCompanyList section').filter({hasText:'Aridos QA'}).getByRole('button',{name:'Historial de precios',exact:true}).click();
  await page.getByText('Nueva revisión',{exact:true}).click();
  await page.fill('#tcTermsPrice','40.125');await page.fill('#tcTermsDate','2026-12-02');await page.fill('#tcTermsNote','Tarifa para partes QA');await page.locator('#tcTermsSave').click();await page.getByText('Revisiones (3)',{exact:true}).waitFor();
  const plannedCostCard=page.locator('[data-terms-planned]');
  const plannedFixture=await storedAssignment();
  assert.equal(await page.evaluate(data=>TCCompanyTerms.plannedCost(data),plannedFixture),100.31,JSON.stringify(plannedFixture));
  assert.match(await plannedCostCard.innerText({timeout:5000}),/Coste previsto del recurso[\s\S]*100,31/);
  assert.equal(await page.evaluate(async work=>(await readAll('elite_work_economic_entries','work_id=eq.'+work)).length,noGanttWork),0,'Planned quantity and tariff alone cannot create a cost entry');
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();
  const costReport=editedLot.at(-1);
  await page.evaluate(id=>editDailyReport(id),costReport.id);
  await chooseReportCompany(page,'#daCompany0',companyId);await page.selectOption('#daConcept0',{label:'Bomba estacionaria QA · h'});assert.equal(await page.getByLabel('Cantidad ejecutada (h)',{exact:true}).count(),1);assert.equal(await page.getByLabel('Importe (€)',{exact:true}).count(),0);await page.fill('#daQuantity0','2.5');await page.locator('#dailySave').click();await page.locator('#dailyForm').waitFor({state:'detached'});
  await page.evaluate(id=>tcOpenEconomy(id,'entry'),noGanttWork);await page.locator('#ecReportCosts').click();
  await page.getByRole('button',{name:'Valorar',exact:true}).first().click();
  assert((await page.locator('#costValueTotal').innerText()).includes('100,31'));
  await page.selectOption('#costValueCovered','false');await page.locator('#costValueSave').click();
  await page.getByRole('button',{name:'Revisar valoración',exact:true}).first().waitFor();
  const valued=await page.evaluate(async work=>TCExecutionCosts.active(await readAll('elite_work_economic_entries','work_id=eq.'+work)),noGanttWork);
  assert.equal(valued.filter(row=>row._derived).length,1);assert.equal(Number(valued.find(row=>row._derived).amount),100.31);
  await page.setViewportSize({width:390,height:900});assert(await page.locator('#taskDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1));await page.screenshot({path:path.join(dir,'costes-partes-390.png')});await page.setViewportSize({width:1366,height:900});
  await page.getByRole('button',{name:'Anular valoración',exact:true}).click();await page.fill('#costValueNote','Anulación de ensayo');await page.locator('#costValueSave').click();
  await page.getByRole('button',{name:'Revisar valoración',exact:true}).first().waitFor();
  assert.equal(await page.evaluate(async work=>TCExecutionCosts.active(await readAll('elite_work_economic_entries','work_id=eq.'+work)).filter(r=>r._derived).length,noGanttWork),0);
  await page.locator('#closeTask').click();await page.getByRole('button',{name:'Empresas asignadas',exact:true}).click();
  await page.locator('#ecCompanyNew').waitFor();


  await page.locator('#ecCompanyNew').click();
  await page.fill('#controlNotes','Borrador de asignación QA');
  await page.fill('#controlEntry','2026-12-18');
  await page.locator('#controlNewCompany').click();
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('#controlNotes').inputValue(),'Borrador de asignación QA');
  await page.locator('#controlNewCompany').click();
  await page.fill('#contractorName','Proveedor contextual QA');
  await page.getByRole('button',{name:'Guardar contacto',exact:true}).click();
  await page.locator('#controlProvider').waitFor();
  assert.equal(await page.locator('#controlProvider option:checked').innerText(),'Proveedor contextual QA');
  assert.equal(await page.locator('#controlRowWork').inputValue(),noGanttWork);
  assert.equal(await page.locator('#controlEntry').inputValue(),'2026-12-18');
  assert.equal(await page.locator('#controlNotes').inputValue(),'Borrador de asignación QA');
  const contextualCompany=await page.locator('#controlProvider').inputValue();
  const contextualAssignments=()=>page.evaluate(async ({work,company})=>readAll('elite_work_contractors','work_id=eq.'+work+'&contractor_id=eq.'+company),{work:noGanttWork,company:contextualCompany});
  assert.equal((await contextualAssignments()).length,0);
  await page.locator('#controlSave').click();
  await page.locator('#ecCompanyList').getByRole('heading',{name:'Proveedor contextual QA',exact:true}).waitFor();
  const contextualRows=await contextualAssignments();
  assert.equal(contextualRows.length,1);
  assert.equal(contextualRows[0].notes,'Borrador de asignación QA');
  const contextualRow=contextualRows[0];
  await page.locator('#ecCompanyList section').filter({hasText:'Proveedor contextual QA'}).getByRole('button',{name:'Historial de precios',exact:true}).click();
  await page.selectOption('#tcTermsMode','fixed');await page.fill('#tcTermsPrice','123');await page.fill('#tcTermsNote','Contrato conservado tras retirar');await page.locator('#tcTermsSave').click();
  await page.getByText('Revisiones (1)',{exact:true}).waitFor();await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();

  const crossOwner=await page.evaluate(async row=>{
   const response=await fetch('/rest/v1/rpc/tc_unlink_work_assignment',{method:'POST',headers:{Authorization:'Bearer qa-b','Content-Type':'application/json'},body:JSON.stringify({target_assignment:row.id,target_work:row.work_id,expected_updated_at:row.updated_at})});
   return response.json();
  },contextualRow);
  assert.equal(crossOwner,null);
  await page.locator('#ecCompanyList section').filter({hasText:'Proveedor contextual QA'}).locator('[data-ec-assignment]').click();
  const removeRoute=url=>url.pathname.endsWith('/rest/v1/rpc/tc_unlink_work_assignment');
  const withdrawalRead=url=>url.pathname.endsWith('/rest/v1/elite_work_contractors')&&url.searchParams.get('id')==='eq.'+contextualRow.id&&url.searchParams.has('user_id');
  let removeWrites=0,withdrawalReads=0;
  await page.route(withdrawalRead,route=>{
   if(route.request().method()==='GET'&&++withdrawalReads===1)return route.fulfill({status:503,json:{message:'No llegó la comprobación QA'}});
   return route.continue();
  });
  await page.route(removeRoute,async route=>{
   const request=route.request().postDataJSON();
   assert.equal(request.target_assignment,contextualRow.id);
   assert.equal(request.target_work,contextualRow.work_id);
   const response=await route.fetch();removeWrites++;
   assert.equal(await response.json(),contextualRow.id,'The actual withdrawal should commit in the fixture');
   await route.fulfill({status:503,json:{message:'No llegó la respuesta QA'}});
  });
  try{
   const withdraw=page.getByRole('button',{name:'Retirar asignación',exact:true});
   await withdraw.click();
   await page.locator('#controlFormError').filter({hasText:'No se pudo comprobar si se retiró la asignación'}).waitFor({timeout:4500});
   assert((await contextualAssignments())[0].unlinked_at,'Only the response was lost');
   await withdraw.click();
   await page.locator('#controlRowForm').waitFor({state:'detached',timeout:4500});
  }finally{await page.unroute(removeRoute);await page.unroute(withdrawalRead)}
  assert.equal(removeWrites,1);assert.equal(withdrawalReads,2);
  console.log('PASS assignment withdrawal: two lost responses, read before repeating, one write, retained history.');
  const withdrawn=page.locator('#ecCompanyList details');
  await withdrawn.locator('summary').click();
  await withdrawn.getByText('Proveedor contextual QA',{exact:false}).waitFor();
  assert.equal(await page.locator('#ecCompanyList').getByRole('heading',{name:'Proveedor contextual QA',exact:true}).count(),0);
  assert.equal(await page.locator('#ecCompanyList').getByRole('heading',{name:'Aridos QA',exact:true}).count(),1);
  const keptRows=await contextualAssignments();
  assert.equal(keptRows.length,1);
  assert.equal(keptRows[0].notes,contextualRow.notes);
  assert(keptRows[0].unlinked_at);
  assert.equal(keptRows[0].economic_terms[0].price,123);
  await page.locator('#ecCompanyList details').getByRole('button',{name:'Historial de precios',exact:true}).click();
  assert.equal(await page.locator('#tcTermsForm').count(),0,'Retired assignments expose economic history as read only');
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();

  assert.equal(await page.evaluate(id=>WORK_CONTRACTORS.some(row=>row.id===id),contextualRow.id),false);
  await page.locator('#closeTask').click();
  await page.evaluate(row=>{
   OWN_TASKS.push({id:'historic-control-stage',control_id:row.id,control_step:'documents',work_id:row.work_id,title:'Documentación · Proveedor contextual QA',description:'Etapa conservada'});
   openTaskForm('historic-control-stage');
  },contextualRow);
  assert.equal(await page.locator('#controlStageForm h2').innerText(),'Documentación · Proveedor contextual QA');
  assert.equal(await page.locator('#controlStageNotes').inputValue(),'Etapa conservada');
  await page.locator('#closeTask').click();

  const stagePage=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await stagePage.goto('http://127.0.0.1:'+port);
   await stagePage.waitForFunction(()=>window.qaState&&qaState().plans>0);
   await stagePage.evaluate(async ({work,id})=>{await openChecklist('providers',work);editControlStage(id,'documents')},{work:noGanttWork,id:movedAssignment.id});
   await stagePage.selectOption('#controlState','doing');await stagePage.fill('#ownDue','2031-12-10T12:00');
   await stagePage.fill('#controlStageNotes','Documentación de prueba QA');
   await stagePage.locator('#reminderSummary').click();await stagePage.selectOption('#ownReminder','60');
   await stagePage.fill('#ownReminderAt2','2031-12-09T12:00');
   let stageWrites=0,stageReads=0,written;
   const refreshRequests=[];
   const afterStage=url=>written&&url.pathname.endsWith('/rest/v1/elite_work_contractors')&&url.searchParams.get('unlinked_at')==='is.null';
   await stagePage.route(afterStage,route=>{
    refreshRequests.push(['assignments',new URL(route.request().url()).searchParams.get('work_id')]);
    return route.continue();
   });
   await stagePage.route(url=>url.pathname.endsWith('/rest/v1/elite_tasks'),async route=>{
    const request=route.request(),method=request.method(),query=new URL(request.url()).searchParams;
    if(method==='POST'&&request.postDataJSON().control_id===movedAssignment.id){
     stageWrites++;const response=await route.fetch();assert(response.ok(),await response.text());written=(await response.json())[0];
     return route.fulfill({status:503,json:{message:'No llegó el guardado QA'}});
    }
    if(method==='GET'&&written&&query.get('id')==='eq.'+written.id&&query.has('control_step')){
     assert.equal(query.get('work_id'),'eq.'+noGanttWork);assert.equal(query.get('control_id'),'eq.'+movedAssignment.id);
     if(++stageReads===1)return route.fulfill({status:503,json:{message:'No llegó la lectura QA'}});
    }
    if(method==='GET'&&written&&!query.has('id')&&query.get('order')==='position.asc,created_at.asc,id.asc')refreshRequests.push(['tasks',query.get('work_id')]);
    return route.continue();
   });
   await stagePage.locator('#controlSave').click();
   await stagePage.locator('#controlFormError').filter({hasText:'No se pudo confirmar la etapa'}).waitFor();
   assert.equal(await stagePage.locator('#controlStageNotes').inputValue(),'Documentación de prueba QA');
   await stagePage.locator('#controlSave').click();
   await stagePage.locator('#controlStageForm').waitFor({state:'detached'});
   await stagePage.locator('#sync').filter({hasText:'Etapa y recordatorios guardados.'}).waitFor({state:'attached'});
   assert.deepEqual(refreshRequests.sort(),[['assignments','eq.'+noGanttWork],['tasks','eq.'+noGanttWork]]);
   assert.equal(stageWrites,1);assert.equal(stageReads,2);
   const stages=await stagePage.evaluate(id=>readAll('elite_tasks','id=eq.'+id),written.id);
   assert.equal(stages.length,1);assert.equal(stages[0].status,'doing');assert.equal(stages[0].remind_minutes,60);
   assert.equal(new Date(stages[0].due_at).toISOString(),'2031-12-10T11:00:00.000Z');
   assert.deepEqual(stages[0].extra_remind_at.map(value=>new Date(value).toISOString()),['2031-12-09T11:00:00.000Z']);
   const assignedRow=stagePage.locator('.tc-sheet-table tbody tr').filter({has:stagePage.locator('[data-sheet-delete="'+movedAssignment.id+'"]')});
   const stageCell=assignedRow.getByRole('button',{name:/Documentación.*En gestión/});
   assert.match(await stageCell.innerText(),/🔔 2/);
   assert.equal(await assignedRow.getByRole('button',{name:/Mail.*Pendiente/}).count(),1);
   await stageCell.click();
   assert.equal(await stagePage.locator('#controlStageNotes').inputValue(),'Documentación de prueba QA');
   await stagePage.locator('#closeTask').click();
   console.log('PASS assignment stage: two lost responses, draft retained, single task with exact due date and reminders.');

   const removable=await stagePage.evaluate(async work=>{
    const company=crypto.randomUUID(),id=crypto.randomUUID(),name='Proveedor para retirar desde Checklist QA';
    const insert=(table,data)=>eliteRequest('/rest/v1/'+table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(data)});
    await insert('elite_contractors',{id:company,name,kind:'supplier',capacity:1});
    await insert('elite_work_contractors',{id,work_id:work,name,kind:'supplier',contractor_id:company,notes:'Historial QA conservado'});
    await tcSheetRefresh();
    return id;
   },noGanttWork);
   refreshRequests.length=0;let removeCalls=0;
   await stagePage.route(url=>url.pathname.endsWith('/rest/v1/rpc/tc_unlink_work_assignment'),route=>{removeCalls++;return route.continue()});
   stagePage.once('dialog',dialog=>dialog.accept());
   const remove=stagePage.locator('[data-sheet-delete="'+removable+'"]');await remove.click();
   await remove.waitFor({state:'detached'});
   assert.equal(removeCalls,1);
   assert.deepEqual(refreshRequests.sort(),[['assignments','eq.'+noGanttWork],['tasks','eq.'+noGanttWork]]);
   assert.equal(await stagePage.locator('[data-sheet-delete="'+movedAssignment.id+'"]').count(),1);
   const retained=await stagePage.evaluate(id=>readAll('elite_work_contractors','id=eq.'+id),removable);
   assert.equal(retained.length,1);assert(retained[0].unlinked_at);assert.equal(retained[0].notes,'Historial QA conservado');
   console.log('PASS withdrawing a supplier from Checklist reloads only the active work and preserves the historical assignment.');
  }finally{await stagePage.close()}









  const editedWork=await page.evaluate(async()=>{
   const work=NATIVE_WORKS.find(w=>w.id===G2.work);
   await patchWorkFields(work,{description:'Notas históricas QA',stages:['Etapa conservada'],chat_url:'https://chatgpt.com/c/qa-anterior',workspace_layout:{...(work.workspace_layout||{}),work_details:{...(work.workspace_layout?.work_details||{}),address:'Calle de prueba 1, Museros',documents:[{name:'Planos QA',url:'https://drive.google.com/file/d/example/view'}]}}});
   return work.id;
  });
  await page.evaluate(id=>tcOpenEconomy(id),editedWork);
  await page.locator('#ecEntryToggle').click();await page.locator('#ecWorkEdit').click();
  await page.waitForFunction(()=>!document.querySelector('#workSave').disabled);
  assert.equal(await page.locator('#workPriceRetry').isVisible(),false);
  await page.locator('#workName').fill('Obra editada desde ingreso QA');
  for(const field of ['workAddress','workDocumentURL','workDocumentAdd','workStages','workChat','workDescription'])assert.equal(await page.locator('#'+field).count(),0,'Removed editor section: '+field);
  assert.equal(await page.locator('#workSale').inputValue(),'118000');
  assert(await page.locator('#workSale').evaluate(el=>el.readOnly),'Imported sale is preserved');
  await page.locator('#workNumber').fill('02608');await page.locator('#workLocation').fill('Museros, Valencia');
  await page.locator('#workStart').fill('2026-12-17');await page.locator('#workEnd').fill('2027-01-09');
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await page.locator('#workForm').evaluate(form=>form.scrollWidth<=form.clientWidth+1),'Compact work form fits at '+width);
   await page.screenshot({path:path.join(dir,'editar-obra-'+width+'.png')});
  }
  await page.locator('#workSave').click();await page.locator('#workForm').waitFor({state:'detached'});
  await page.locator('#portfolioQuery').fill('02608');assert.equal(await page.locator('.tc-work-name:visible').count(),1);
  await page.locator('#portfolioQuery').fill('museros');assert.equal(await page.locator('.tc-work-name:visible').count(),1);
  await page.setViewportSize({width:390,height:900});
  for(const query of ['17/12/26','09/01/27','9/1/27','9/1/2027','2027-1-9','17/12/2026','2027-01-09','museros 17/12/26','museros 9/1/27']){
   await page.locator('#portfolioQuery').fill(query);
   assert.equal(await page.getByRole('button',{name:'Obra editada desde ingreso QA',exact:true}).count(),1,'Edited work found by '+query);
  }
  await page.locator('#portfolioQuery').fill('7/12/26');
  assert.equal(await page.getByRole('button',{name:'Obra editada desde ingreso QA',exact:true}).count(),0,'7 December must not match a 17 December start');
  await page.locator('#portfolioQuery').fill('9/1/27');
  const listedPrice=page.locator('.tc-work-price:visible');
  await page.waitForFunction(()=>document.querySelector('.tc-work-price [data-price]')?.textContent.includes('118.000'));
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   assert.match(await listedPrice.innerText(),/^Precio de venta:\s*118\.000\s*€$/u);
   assert(await listedPrice.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Price stays inside the work cell at '+width);
  }
  await page.locator('#portfolioQuery').fill('sin planificación qa');
  await page.waitForFunction(()=>!document.querySelector('#priceState')?.textContent);
  assert.equal(await page.locator('.tc-work-name:visible').count(),1);
  assert.equal(await listedPrice.innerText(),'Precio de venta: —','Missing price is not zero');
  await page.locator('#portfolioQuery').fill('museros 17/12/26');
  await page.locator('.tc-work-name:visible').click();
  assert.equal(await page.locator('#ecWork').inputValue(),editedWork,'One click opens the right Control de Avance directly');
  const portfolioPriceEndpoint=/\/rest\/v1\/elite_work_economic_entries\?/;
  let portfolioPriceFailures=0;
  const failPortfolioPrice=async route=>{
   const query=new URL(route.request().url()).searchParams;
   if(route.request().method()==='GET'&&query.get('work_id')?.startsWith('in.')&&query.get('select')==='id,work_id,amount'){
    portfolioPriceFailures++;
    return route.fulfill({status:503,contentType:'application/json',body:'{"message":"Fallo temporal de precios QA"}'});
   }
   return route.fallback();
  };
  await page.route(portfolioPriceEndpoint,failPortfolioPrice);
  await page.locator('.tc-panel-tabs').getByRole('button',{name:'Obras',exact:true}).click();
  assert.equal(await page.locator('#portfolioQuery').inputValue(),'museros 17/12/26','Returning to Obras preserves the search');
  assert.equal(await page.locator('.tc-work-name:visible').count(),1);
  await page.locator('#portfolioPriceRetry').waitFor();
  assert.equal(portfolioPriceFailures,1);
  assert.equal(await listedPrice.innerText(),'Precio de venta: Pendiente de cargar','A failed read is not a missing or zero price');
  await page.locator('#portfolioQuery').fill('sin planificación qa');
  assert.equal(await listedPrice.innerText(),'Precio de venta: Pendiente de cargar','Filtering while offline preserves the true status');
  await page.unroute(portfolioPriceEndpoint,failPortfolioPrice);
  await page.locator('#portfolioPriceRetry').click();
  await page.locator('#portfolioPriceRetry').waitFor({state:'hidden'});
  assert.equal(await page.locator('#portfolioQuery').inputValue(),'sin planificación qa');
  assert.equal(await listedPrice.innerText(),'Precio de venta: —','A confirmed missing price is still not zero');
  await page.locator('#portfolioQuery').fill('museros 17/12/26');
  assert.match(await listedPrice.innerText(),/^Precio de venta:\s*118\.000\s*€$/u,'Retry restores the actual contract price without leaving Obras');
  await page.setViewportSize({width:1366,height:900});
  await page.locator('#portfolioQuery').fill('editada desde ingreso');assert.equal(await page.locator('.tc-work-name:visible').count(),1);
  const retained=await page.evaluate(async id=>(await readAll('elite_works','id=eq.'+id))[0],editedWork);
  assert.equal(retained.workspace_layout.work_details.documents[0].name,'Planos QA');
  assert.equal(retained.workspace_layout.work_details.address,'Calle de prueba 1, Museros');
  assert.deepEqual(retained.stages,['Etapa conservada']);assert.equal(retained.description,'Notas históricas QA');assert.equal(retained.chat_url,'https://chatgpt.com/c/qa-anterior');
  await page.locator('.tc-work-name:visible').click();await page.locator('#ecEntryToggle').click();await page.locator('#ecWorkEdit').click();
  await page.waitForFunction(()=>!document.querySelector('#workSave').disabled);
  assert.equal(await page.locator('#workName').inputValue(),'Obra editada desde ingreso QA');assert.equal(await page.locator('#workNumber').inputValue(),'02608');assert.equal(await page.locator('#workLocation').inputValue(),'Museros, Valencia');
  await page.locator('#closeTask').click();
  let workSaveResponses=0;
  const workSaveRoute=/\/rest\/v1\/rpc\/tc_save_work_editor$/;
  await page.route(workSaveRoute,async route=>{
   const serverResponse=await route.fetch();
   assert(serverResponse.ok(),'The isolated database must have committed before dropping the reply');
   workSaveResponses++;return route.abort('failed');
  });
  await page.evaluate(()=>openWorkForm());
  await page.locator('#workName').fill('Obra de precio manual QA');await page.locator('#workNumber').fill('VENTA-QA');await page.locator('#workSale').fill('50000');
  await page.locator('#workSave').click();await page.locator('#workForm').waitFor({state:'detached'});
  await page.waitForFunction(()=>NATIVE_WORKS.some(w=>w.name==='Obra de precio manual QA'));
  const manualWork=await page.evaluate(()=>NATIVE_WORKS.find(w=>w.name==='Obra de precio manual QA').id);
  await page.evaluate(id=>tcOpenEconomy(id),manualWork);
  assert((await page.locator('#ecBody').innerText()).includes('50.000'));
  await page.locator('#ecEntryToggle').click();await page.locator('#ecWorkEdit').click();await page.waitForFunction(()=>!document.querySelector('#workSave').disabled);
  assert.equal(await page.locator('#workSale').inputValue(),'50000');assert(await page.locator('#workSale').isEditable());
  await page.locator('#workSale').fill('52000');await page.locator('#workSave').click();await page.locator('#workForm').waitFor({state:'detached'});
  await page.locator('#portfolioQuery').fill('precio manual');
  await page.waitForFunction(id=>document.querySelector('[data-price="'+id+'"]')?.textContent.includes('52.000'),manualWork);
  assert.match(await listedPrice.innerText(),/^Precio de venta:\s*52\.000\s*€$/u);
  await page.evaluate(id=>tcOpenEconomy(id),manualWork);
  assert((await page.locator('#ecBody').innerText()).includes('52.000'));
  const saleHistory=await page.evaluate(async id=>(await readAll('elite_history')).filter(row=>row.entity_id===id&&row.action==='Venta registrada'),manualWork);
  assert.equal(saleHistory.length,2);assert(saleHistory.some(row=>row.fields.join(' ').includes('50000')&&row.fields.join(' ').includes('52000')));
  assert.equal(workSaveResponses,2,'Each lost response was recovered by reads instead of repeating the write');
  await page.unroute(workSaveRoute);
  assert.equal(await page.evaluate(()=>NATIVE_WORKS.filter(w=>w.name==='Obra de precio manual QA').length),1);
  const directSale=url=>url.pathname.endsWith('/rest/v1/rpc/tc_set_manual_cost');
  const saleReadback=url=>url.pathname.endsWith('/rest/v1/elite_work_economic_entries')&&url.searchParams.get('work_id')==='eq.'+manualWork;
  let directWrites=0,interruptRead=false;
  await page.route(directSale,async route=>{
   const args=route.request().postDataJSON();assert.equal(args.target_kind,'contract');
   directWrites++;const saved=await route.fetch();assert(saved.ok());
   interruptRead=true;await route.abort('failed');
  });
  await page.route(saleReadback,async route=>{if(interruptRead){interruptRead=false;return route.fulfill({status:503,json:{message:'Interrupción QA'}})}return route.continue()});
  await page.locator('#ecEntryToggle').click();
  await page.locator('#ecContractValues').click();
  const saleCell=page.getByLabel('Precio de venta · obra',{exact:true});
  await saleCell.fill('52500');await saleCell.press('Tab');
  await page.locator('#ecCellStatus').getByText(/No se pudo confirmar/).waitFor();
  assert.equal(await saleCell.inputValue(),'52500');
  await page.locator('#ecConfirmSale').click();
  await page.locator('#ecCellStatus').getByText('Importe guardado.',{exact:true}).waitFor();
  assert.equal(directWrites,1);
  await page.unroute(directSale);await page.unroute(saleReadback);
  await page.locator('#ecEntryToggle').click();
  assert.match(await page.locator('.ec-metric').filter({hasText:'Precio de venta'}).locator('strong').innerText(),/52\.500/);
  console.log('PASS direct contract sale retry: exact ledger readback after two interruptions, one write, confirmed value kept.');
  const historicSaleFixture=await page.evaluate(work=>({day:planningToday(),owner:session.user.id,noGantt:TCGantt.leaves(planOf(work)?.phases||[]).length===0}),manualWork);
  assert(historicSaleFixture.noGantt);
  const oldSaleRoute=url=>url.pathname.endsWith('/rest/v1/tc_cost_forecast_snapshots')&&url.searchParams.get('work_id')==='eq.'+manualWork;
  let capturedSale=50000;
  await page.route(oldSaleRoute,route=>route.fulfill({json:[
   {id:'historic-sale-no-plan',user_id:historicSaleFixture.owner,work_id:manualWork,snapshot_type:'worksheet',as_of:historicSaleFixture.day,created_at:historicSaleFixture.day+'T10:00Z',
    worksheet_meta:{sale_total:capturedSale,planning:null,totals:{offer:41000,initial:42000,updated:45000},actual_cost:30000,remaining_cost:15000,input:{rows:[{id:'custom:obra-qa',activity_id:null,name:'Obra completa QA',offer:41000,initial:42000,updated:45000}],actual_mode:'manual',manual_actual:30000,includes_indirect:{offer:true,initial:true,updated:true}}}},
   {id:'historic-sale-k-setting',user_id:historicSaleFixture.owner,work_id:manualWork,snapshot_type:'k_setting',as_of:historicSaleFixture.day,created_at:historicSaleFixture.day+'T11:00Z',k_indirect_pct:10}
  ]}));
  await page.evaluate(id=>tcOpenEconomy(id),manualWork);
  const oldSaleMargin=page.locator('.compare-bars').first().locator('b').last();
  await oldSaleMargin.waitFor();
  assert.equal((await oldSaleMargin.innerText()).replace(/\s/g,''),'10%','A price edit at the same cut does not rewrite the recorded closing margin');
  assert.match(await page.locator('.compare-bars').nth(1).locator('b').last().innerText(),/45\.000/,'Already included indirects never acquire a second K');
  assert.match(await page.locator('.ec-metric').filter({hasText:'Precio de venta'}).locator('strong').innerText(),/52\.500/);
  await page.locator('#ecForecast>summary').click();
  assert.match(await page.getByText('Venta registrada con la previsión',{exact:true}).locator('..').innerText(),/50\.000,00/);
  assert.match(await page.locator('#ecForecast').innerText(),/ya incluyen indirectos/);
  await page.locator('#ecEntryToggle').click();await page.locator('#ecDirects').click();
  await page.locator('.ec-sheet-history>summary').click();await page.locator('[data-sheet-history-id="historic-sale-no-plan"]>summary').click();
  const savedWorksheetPrice=page.locator('[data-sheet-history-sale]');
  await savedWorksheetPrice.waitFor();
  assert.match(await savedWorksheetPrice.innerText(),/50\.000/);
  assert.match(await page.locator('[data-sheet-sale]').innerText(),/52\.500/,'The editable worksheet retains the current rather than historical sale');
  capturedSale=null;
  await page.evaluate(id=>tcOpenEconomy(id),manualWork);await oldSaleMargin.waitFor();
  assert.equal(await oldSaleMargin.innerText(),'—');
  assert.match(await page.locator('.compare-bars').nth(1).locator('b').last().innerText(),/45\.000/);
  await page.unroute(oldSaleRoute);
  await page.evaluate(id=>tcOpenEconomy(id),manualWork);
  console.log('PASS planless forecast: same-cut sale edit leaves stored sale and margin intact, includes indirects once, exposes the history price, and never invents a margin for a missing saved sale.');
  if(fs.existsSync(path.join(__dirname,'supabase/migrations/20261210165942_beta_f10_registered_costs_invoice_cutoff_v2.sql'))){
   const cutoffOwner=await page.evaluate(()=>session.user.id);
   const scoped={work_id:manualWork,user_id:cutoffOwner,activity_id:null};
   const accrual=(id,date,amount,extra)=>({...scoped,id,kind:'accrual',entry_date:date,amount,valuation:{input:{void:false,covered:true,covered_by:'invoice-cutoff-qa',...extra},snapshot:{company:'Empresa QA'}}});
   const ledger=[
    accrual('prior-cutoff-qa','2026-11-10',120.38,{covered:false,covered_by:null}),
    accrual('first-cutoff-qa','2026-11-10',120.38,{previous_id:'prior-cutoff-qa'}),
    accrual('second-cutoff-qa','2026-11-12',49.62,{}),
    {...scoped,id:'invoice-cutoff-qa',kind:'actual',entry_date:'2026-11-20',amount:300},
    {...scoped,id:'ongoing-cutoff-qa',kind:'actual',entry_date:'2026-11-21',amount:25}
   ];
   const ledgerRoute=url=>url.pathname.endsWith('/rest/v1/elite_work_economic_entries')&&url.searchParams.get('work_id')==='eq.'+manualWork;
   const sheetRoute=url=>url.pathname.endsWith('/rest/v1/tc_cost_forecast_snapshots')&&url.searchParams.get('work_id')==='eq.'+manualWork;
   let cut='2026-11-19';
   await page.route(ledgerRoute,route=>route.fulfill({json:ledger}));
   await page.route(sheetRoute,route=>route.fulfill({json:[{...scoped,id:'sheet-cutoff-qa',snapshot_type:'worksheet',as_of:cut,created_at:'2026-11-30T12:00Z',worksheet_meta:{
    sale_total:2000,planning:null,totals:{offer:600,initial:800,updated:1000},actual_cost:null,remaining_cost:null,input:{rows:[{id:'custom:cutoff-qa',activity_id:null,name:'Prueba de cierre',offer:600,initial:800,updated:1000}],actual_mode:'records',manual_actual:null,includes_indirect:{offer:false,initial:false,updated:false}}
   }}]}));
   await page.evaluate(()=>{
    const original=TCExecutionCosts.actualTimeline;
    window.tcRestoreAccrualTimeline=()=>{TCExecutionCosts.actualTimeline=original;delete window.tcRestoreAccrualTimeline;};
    TCExecutionCosts.actualTimeline=(rows,cut)=>{const actual=original(rows,cut);window.tcCapturedAccrualTimeline=[...actual];return actual;};
   });
   for(const [date,value,events] of [
    ['2026-11-09','Sin datos',[]],
    ['2026-11-10','Sin datos',[]],
    ['2026-11-19','Sin datos',[]],
    ['2026-11-20','300,00',[['2026-11-20',300]]],
    ['2026-11-21','325,00',[['2026-11-20',300],['2026-11-21',25]]]
   ]){
    cut=date;await page.evaluate(id=>tcOpenEconomy(id),manualWork);
    await page.locator('#ecForecast>summary').click();
    const actual=page.locator('#ecForecast dt').filter({hasText:'Coste real acumulado'}).locator('..').locator('dd');
    await actual.filter({hasText:value}).waitFor();
    for(const selector of ['.ec-progress-cut-date time','.ec-cost-cut-date time','.ec-cutoff time'])assert.equal(await page.locator(selector).getAttribute('datetime'),date);
    assert.deepEqual(await page.evaluate(()=>window.tcCapturedAccrualTimeline),events);
    assert.equal(await page.locator('.ec-cost path[data-series="recorded"]').count()>0,events.length>0);
    const parts=page.locator('.ec-parts-estimates');
    if(date==='2026-11-19'){
      await parts.waitFor();
      assert.match(await parts.innerText(),/Empresa QA/);
      assert.match(await parts.innerText(),/170/);
    }
   }
   await page.evaluate(()=>{window.tcRestoreAccrualTimeline();delete window.tcCapturedAccrualTimeline;});
   await page.unroute(ledgerRoute);await page.unroute(sheetRoute);await page.evaluate(id=>tcOpenEconomy(id),manualWork);
   console.log('PASS BETA-F10 cut in browser: only posted expenses, 170 separately estimated, 300 and 325 actual.');
  }


  const beforeLifecycle=await page.evaluate(async id=>{
   const work=(await readAll('elite_works','id=eq.'+id))[0];
   return {work,ledger:await readAll('elite_work_economic_entries','work_id=eq.'+id)};
  },manualWork);
  await page.locator('#ecEntryToggle').click();
  const completionRoute=url=>url.pathname.endsWith('/rest/v1/elite_works')&&url.searchParams.get('id')==='eq.'+manualWork;
  let completionWrites=0,completionReads=0,completionCommitted=false;
  await page.route(completionRoute,async route=>{
   if(route.request().method()==='GET'&&completionCommitted&&++completionReads===1)return route.abort('failed');
   if(route.request().method()!=='PATCH')return route.continue();
   const response=await route.fetch();assert(response.ok());completionWrites++;completionCommitted=true;
   return route.abort('failed');
  });
  await page.getByRole('button',{name:'Finalizar obra',exact:true}).click();
  await page.waitForFunction(()=>document.querySelector('#ecWorkLifecycle')&&!document.querySelector('#ecWorkLifecycle').disabled);
  assert.equal(completionReads,1,'First read after the committed write was lost');
  const finishedRow=page.locator('[data-work-state="finished"]').getByRole('button',{name:'Obra de precio manual QA',exact:true});
  await page.getByRole('button',{name:'Finalizar obra',exact:true}).click();
  await finishedRow.waitFor({state:'visible',timeout:8000});
  assert.equal(completionWrites,1,'Two interrupted responses must not trigger another write');
  assert.equal(completionReads,2);
  await page.unroute(completionRoute);

  assert.equal(await page.getByRole('button',{name:'Archivo de obras',exact:true}).count(),0);
  assert.equal(await page.locator('[data-work-state="planning"]').getByRole('button',{name:'Obra de precio manual QA',exact:true}).count(),0);
  assert.equal(await page.evaluate(id=>nativeBoards().some(row=>row.id===id),manualWork),false);
  assert.match(await page.locator('[data-work-state="finished"]').innerText(),/Obras finalizadas/);
  await finishedRow.click();
  await page.locator('#ecEntryToggle').click();
  assert.equal(await page.locator('#ecWorkEdit').count(),0);
  await page.getByRole('button',{name:'Reactivar obra',exact:true}).click();
  await page.locator('[data-work-state="planning"]').getByRole('button',{name:'Obra de precio manual QA',exact:true}).waitFor();
  const afterLifecycle=await page.evaluate(async id=>({
   work:(await readAll('elite_works','id=eq.'+id))[0],ledger:await readAll('elite_work_economic_entries','work_id=eq.'+id)
  }),manualWork);
  assert.deepEqual(afterLifecycle.work,{...beforeLifecycle.work,updated_at:afterLifecycle.work.updated_at});
  assert.deepEqual(afterLifecycle.ledger,beforeLifecycle.ledger);
  const legacyWorkId='21112222-1111-4111-8111-333344445555';
  const scopedPriceRequest=()=>page.waitForRequest(request=>{
   const url=new URL(request.url());
   return request.method()==='GET'&&url.pathname.endsWith('/rest/v1/elite_work_economic_entries')&&url.searchParams.get('kind')==='eq.contract'&&url.searchParams.get('work_id')?.startsWith('in.(');
  });
  const primaryPrices=scopedPriceRequest();
  await page.evaluate(({id,legacy})=>{
   const original=NATIVE_WORKS.find(row=>row.id===id);
   NATIVE_WORKS.push({...original,id:legacy,name:'Archivo anterior QA',archived_at:'2026-10-25T10:00:00Z'});
   works();
  },{id:manualWork,legacy:legacyWorkId});
  const primaryScope=new URL((await primaryPrices).url()).searchParams.get('work_id');
  assert(primaryScope.includes(manualWork));
  assert(!primaryScope.includes(legacyWorkId),'Do not download prices for old archives in the active portfolio');
  await page.locator('#portfolioQuery').fill('');
  assert.equal(await page.getByRole('button',{name:'Archivo anterior QA',exact:true}).count(),0);
  await page.getByRole('button',{name:'Ajustes',exact:true}).click();
  const archivedPrices=scopedPriceRequest();
  await page.getByRole('button',{name:'Obras archivadas anteriormente',exact:true}).click();
  assert.equal(new URL((await archivedPrices).url()).searchParams.get('work_id'),'in.('+legacyWorkId+')','Archived view requests only archived prices');
  await page.getByRole('button',{name:'Archivo anterior QA',exact:true}).waitFor();
  assert.equal(await page.locator('[data-work-state="finished"]:visible').count(),0);
  await page.evaluate(async ({id,legacyId})=>{
   NATIVE_WORKS=NATIVE_WORKS.filter(row=>row.id!==legacyId);
   const work=NATIVE_WORKS.find(row=>row.id===id);
   const [legacy]=await eliteRequest('/rest/v1/elite_works?id=eq.'+id+'&updated_at=eq.'+encodeURIComponent(work.updated_at),{
    method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({execution_state:''})
   });
   NATIVE_WORKS=NATIVE_WORKS.map(row=>row.id===legacy.id?legacy:row);openWorkPortfolio();
  },{id:manualWork,legacyId:legacyWorkId});
  await page.locator('#portfolioQuery').fill('VENTA-QA');
  assert.equal(await page.locator('.tc-work-name').count(),0,'The main list does not invent a status or a catch-all group');
  const reviewWork=page.getByRole('button',{name:/Revisar obras sin estado/});
  await reviewWork.click();
  assert.equal(await page.locator('#portfolioQuery').inputValue(),'VENTA-QA','Search survives entry to the review list');
  await page.getByRole('button',{name:'Obra de precio manual QA',exact:true}).click();
  await page.locator('#ecEntryToggle').click();
  await page.locator('#ecWorkEdit').click();
  await page.waitForFunction(()=>!document.querySelector('#workSave').disabled);
  assert.equal(await page.locator('#workState').inputValue(),'','No state is chosen on the user’s behalf');
  await page.selectOption('#workState','planning');
  await page.locator('#workSave').click();
  await page.locator('#workForm').waitFor({state:'detached'});
  await page.locator('[data-work-state="planning"]').getByRole('button',{name:'Obra de precio manual QA',exact:true}).waitFor();
  assert.equal(await reviewWork.count(),0,'The review entry is hidden when no pending works remain');
  assert.deepEqual(await page.evaluate(id=>readAll('elite_work_economic_entries','work_id=eq.'+id),manualWork),beforeLifecycle.ledger);
  await page.evaluate(id=>tcOpenEconomy(id),manualWork);



  await page.locator('#ecEntryToggle').click();await page.locator('#ecContractValues').click();
  const contractInput=page.locator('[data-cost-kind="contract"]');assert(await contractInput.isEditable());
  await contractInput.fill('54000');await contractInput.dispatchEvent('change');
  await page.waitForFunction(()=>document.querySelector('#ecCellStatus')?.textContent==='Importe guardado.');
  await page.locator('#ecEntryBack').click();await page.locator('#ecWorkEdit').click();await page.waitForFunction(()=>!document.querySelector('#workSave').disabled);
  assert.equal(await page.locator('#workSale').inputValue(),'54000');await page.locator('#closeTask').click();
  const confirmedSales=await page.evaluate(async id=>(await readAll('elite_history')).filter(row=>row.entity_id===id&&row.action==='Venta registrada'),manualWork);
  assert.equal(confirmedSales.length,saleHistory.length+2,'One history entry per direct change, including the recovered one');
  assert.equal(confirmedSales.filter(row=>row.fields.join(' ').includes('52000')&&row.fields.join(' ').includes('52500')).length,1);

  const originalPlans=await page.evaluate(()=>structuredClone(WORK_PLANS));
  const progressCard=page.locator('.ec-progress');
  for(const [kind,expected] of [['empty',[]],['planned',['planned']],['single',['recorded']],['real',['recorded']],['zero-neutral',['recorded','cpi']],['zero-neutral-plan',['planned','recorded','cpi']],['both',['planned','recorded']]]){
   await page.evaluate(async ({id,kind})=>{
    const row={id:'fixture-physical',name:'Partida QA',weight:100,start:'2026-10-01',end:'2026-12-30',
     observations:kind==='single'?[{date:'2026-11-18',percent:35}]:['real','both'].includes(kind)?[{date:'2026-10-15',percent:20},{date:'2026-11-18',percent:35}]:[]};
    if(kind.startsWith('zero-neutral'))row.observations=[{date:'2026-11-04',percent:10},{date:'2026-11-11',percent:20},{date:'2026-11-18',percent:35}];
    const phases=kind==='empty'?[]:kind.startsWith('zero-neutral')?[row,{...row,id:'fixture-zero',start:'2026-11-28',end:'2026-11-28',weight:0,observations:[]}]:[row];
    const hasPlan=['planned','both','zero-neutral-plan'].includes(kind);
    const calendar=kind==='zero-neutral-plan'?{weekdays:[1,2,3,4,5],exceptions:[],anchor:'2026-10-01'}:null;
    WORK_PLANS=WORK_PLANS.filter(p=>p.work_id!==id).concat({work_id:id,revision:0,phases,
     baseline:hasPlan?phases.map(p=>({...p,observations:[]})):[],working_calendar:calendar,baseline_at:hasPlan?'2026-10-01':null});
    const load=tcOpenEconomy(id);
    const firstCard=document.querySelector('.ec-progress'), firstHeader=document.querySelector('.tc-tool-sticky');
    if(!firstCard||!document.querySelector('[data-ec-costs-loading]'))throw Error('El avance físico debe verse mientras cargan los costes');
    await load;
    if(document.querySelector('.ec-progress')!==firstCard||document.querySelector('.tc-tool-sticky')!==firstHeader)throw Error('El avance visible y su cabecera no deben reconstruirse al cargar costes');
    if(document.querySelector('[data-ec-costs-loading]'))throw Error('El resumen económico no reemplazó el estado de carga');
   },{id:noGanttWork,kind});
   await progressCard.waitFor();
   assert.deepEqual(await progressCard.locator('[data-series]').evaluateAll(nodes=>nodes.map(el=>el.dataset.series)),expected);
   assert.equal(await progressCard.locator('svg.ec-chart').count(),expected.length?1:0);
   assert.equal(await progressCard.getByText('Sin referencia de planificación aprobada',{exact:true}).count(),['empty','single','real','zero-neutral'].includes(kind)?1:0);
   assert.equal(await progressCard.getByText('Sin mediciones',{exact:true}).count(),['empty','planned'].includes(kind)?1:0);
   if(kind.startsWith('zero-neutral')){
    await progressCard.locator('dt').getByText('Real medido',{exact:true}).waitFor();
    assert.equal(await progressCard.getByText('Medición en 1 de 2 partidas',{exact:false}).count(),1);
    assert.equal(await progressCard.getByText(/Fin estimado al 100 %/).count(),1);
   }
   if(['single','real','zero-neutral','zero-neutral-plan','both'].includes(kind))assert.equal((await progressCard.locator('dd').first().innerText()).replace(/\s/g,''),'35%');
   if(kind==='single'){
    const mark=progressCard.locator('[data-single-measurement]');
    await page.setViewportSize({width:320,height:900});
    assert.equal(await mark.evaluate(el=>el.getBoundingClientRect().width),8);
    assert.equal(await mark.locator('title').textContent(),'2026-11-18 · 35 %');
    assert.equal(await progressCard.locator('svg circle,path[data-series="recorded"],[data-series="cpi"]').count(),0);
    await progressCard.screenshot({path:path.join(dir,'avance-una-medicion-320.png')});
    await page.setViewportSize({width:1366,height:900});
   }
   assert(!((await progressCard.innerText()).includes('Para ver las curvas')));
  }
  await page.evaluate(id=>{
   const phases=[{id:'measured',name:'Medida QA',weight:60,start:'2026-10-01',end:'2026-12-30',observations:[{date:'2026-11-18',percent:57}]},
    {id:'unmeasured',name:'Sin medir QA',weight:40,start:'2026-10-01',end:'2026-12-30',observations:[]}];
   portfolioQuery='';
   WORK_PLANS=WORK_PLANS.filter(row=>row.work_id!==id).concat({work_id:id,phases,baseline:[],baseline_at:null});
   works();
  },noGanttWork);
  await page.setViewportSize({width:390,height:900});
  const partialButton=page.getByRole('button',{name:'Control de Avance de Sin planificación QA: 34,2 % parcial',exact:true});
  await partialButton.waitFor();
  await partialButton.click();
  await progressCard.locator('dt').getByText('Avance confirmado (parcial)',{exact:true}).waitFor();
  assert.equal((await progressCard.locator('dd').first().innerText()).replace(/\s/g,''),'34,2%');
  await page.setViewportSize({width:1366,height:900});
  await page.evaluate(plans=>{WORK_PLANS=plans},originalPlans);

  await page.evaluate(()=>{
   window.originalOverviewEvm=TCCostMargin.evm;window.overviewEvmCalls=0;
   TCCostMargin.evm=(...args)=>{window.overviewEvmCalls++;return window.originalOverviewEvm(...args)};
   return tcOpenEconomy('__prueba__');
  });
  await page.locator('.ec-progress').waitFor();
  assert.equal((await page.locator('.ec-progress dd').first().innerText()).replace(/\s/g,''),'57%');
  await page.getByText('Fin estimado al 100 %: 27/12/2026',{exact:true}).waitFor();
  assert((await page.locator('.ec-progress path[stroke="#16835d"]').getAttribute('d')).includes('C'),'Actual line follows a continuous fit of measured dates');
  assert.equal(await page.locator('.ec-progress svg circle').count(),0,'Physical measurements do not show circle markers');
  assert.equal(await page.locator('.ec-progress svg line[data-cut]').count(),1,'Cutoff is marked separately from chart series');
  assert((await page.locator('.ec-progress path[stroke="#bf610f"]').getAttribute('d')).endsWith(' 0'),'Trend reaches 100% on the estimated date');
  const costsCard=page.locator('.ec-cost');await costsCard.waitFor();
  assert.deepEqual((await costsCard.locator('.ec-lead-values dd').allTextContents()).map(s=>s.replace(/\s/g,'')),['63.500€','64.562,50€']);
  for(const [selector,expectedY] of [['.ec-progress',31.875],['.ec-cost',48.35]]){
   const plot=page.locator(selector+' .ec-chart');
   const x=parseFloat(await plot.locator('line[data-cut]').getAttribute('x1'));
   const series=await plot.locator('path[data-series="planned"]').getAttribute('d');
   assert(series.includes(' '+x+' '+expectedY+' C'),'The smoothed curve must cross the reported value at the cut');
  }
  assert.equal((await costsCard.locator('[data-cost-key="cpi"] dd').innerText()).replace(/\s/g,''),'113.263,76€');
  assert.equal(await costsCard.locator('[data-cost-key="cpi"] time').getAttribute('datetime'),'2026-12-27');
  assert.equal(await costsCard.locator('[data-cost-key="planned"] time').getAttribute('datetime'),'2026-12-20');
  assert.equal(await costsCard.locator('[data-cost-key="updated"] time').getAttribute('datetime'),'2026-12-23');
  for(const name of ['planned','updated','cpi','recorded'])assert.match(await costsCard.locator('path[data-series="'+name+'"]').getAttribute('d'),/^M.+C/);
  const updatedStart=(await costsCard.locator('path[data-series="updated"]').getAttribute('d')).split(' C')[0];
  const cpiStart=(await costsCard.locator('path[data-series="cpi"]').getAttribute('d')).split(' C')[0];
  assert.equal(updatedStart,cpiStart,'Both forecasts branch from the same real cutoff');
  await page.locator('#ecIndicators>summary').click();
  await page.locator('#ecIndicators').getByText('SPI · Plazo',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>{TCCostMargin.evm=window.originalOverviewEvm;return window.overviewEvmCalls}),1,'Opening indicator details reuses the already computed cut');
  await page.locator('#ecIndicators>summary').click();
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await costsCard.evaluate(card=>card.scrollWidth<=card.clientWidth+1),'Cost chart must fit at '+width);
   const amountsFit=await costsCard.locator('.ec-cost-endpoints').evaluate(list=>{
    const probe=list.cloneNode(true);list.after(probe);
    try{
     const digits=[...probe.querySelectorAll('dd')];
     digits.forEach((dd,i)=>{
      dd.textContent=['8.742.000.000 €','9.207.000.000 €','10.533.576.642 €'][i];
      dd.dataset.longAmount='';
     });
     const fits=digits.map(dd=>{
      const box=dd.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(dd);
      const lines=[...range.getClientRects()];
      return lines.length===1&&lines[0].left>=box.left-1&&lines[0].right<=box.right+1;
     });
     return {fits,columns:getComputedStyle(probe).gridTemplateColumns.split(' ').length};
    }finally{probe.remove()}
   });
   assert(amountsFit.fits.every(Boolean),'The three closure figures fit without split digits at '+width+'px');
   assert.equal(amountsFit.columns,width<=420?1:3,'Exception layout does not shrink the exact figures or affect desktop');
   await costsCard.screenshot({path:path.join(dir,'tres-costes-'+width+'.png')});
  }
  for(const width of [320,360,390,1366]){
   await page.setViewportSize({width,height:900});
   const figures=await page.locator('.compare-pair').evaluate(pair=>{
    const [left,right]=[...pair.children].map(c=>c.getBoundingClientRect());
    const numbers=[...pair.querySelectorAll('.ec-bar-number')].filter(s=>s.getClientRects().length);
    const fit=numbers.every(s=>{const column=s.closest('.compare-bars>div').getBoundingClientRect(),r=s.getBoundingClientRect();return r.left>=column.left-1&&r.right<=column.right+1;});
    return {together:Math.abs(left.top-right.top)<=1,fit,labels:[...pair.querySelectorAll('b[aria-label]')].map(e=>e.getAttribute('aria-label'))};
   });
   assert(figures.together&&figures.fit,'The two charts and all numbers fit at '+width+'px');
   assert(figures.labels.some(s=>s.includes('90.000')&&s.endsWith('€')),'The full declared amount remains available');
  }
  await page.locator('#ecForecast>summary').click();
  await page.locator('#ecForecast .ec-forecast-detail').waitFor();
  assert((await page.locator('#ecForecast').innerText()).includes('63.500'));
  assert((await page.locator('#ecForecast').innerText()).includes('35.500'));
  assert((await page.locator('#ecForecast').innerText()).includes('99.000'));
  assert((await page.locator('#ecForecast').innerText()).includes('24/11/2026'));
  await page.locator('#ecHistory>summary').click();
  await page.locator('#ecHistory .ec-forecast-revision>summary').click();
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Forecast detail must fit at '+width);
  }
  await page.setViewportSize({width:390,height:900});
  assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.locator('.ec-progress').screenshot({path:path.join(dir,'avance-fisico-tendencia-390.png')});
  // A past economic cutoff excludes later costs; registration time is independent.
  const cutoffWork=await page.evaluate(()=>G2.work);
  await page.evaluate(async work=>{
   const phases=TCCostMargin.leaves(planOf(work).phases);
   const entries=[
    ...phases.map((row,i)=>({work_id:work,kind:'actual',activity_id:row.id,entry_date:'2026-11-20',amount:i?0:40000,source_name:'Corte QA',source_line:row.id})),
    {work_id:work,kind:'actual',activity_id:phases[0].id,entry_date:'2026-12-01',amount:5000,source_name:'Corte QA',source_line:'posterior'}
   ];
   for(const entry of entries)await eliteRequest('/rest/v1/elite_work_economic_entries',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(entry)});
  },cutoffWork);
  await page.evaluate(id=>tcOpenEconomy(id,'entry'),cutoffWork);
  await page.locator('#ecDirects').click();await page.locator('.ec-cost-sheet').waitFor();
  await page.locator('[data-sheet-date]').fill('2026-11-26');
  await page.evaluate(()=>document.querySelectorAll('[data-sheet-row]').forEach(input=>{input.value='0';input.dispatchEvent(new Event('input',{bubbles:true}))}));
  await page.locator('[data-sheet-column="offer"]').first().fill('90000');await page.locator('[data-sheet-column="initial"]').first().fill('94000');await page.locator('[data-sheet-column="updated"]').first().fill('105000');
  assert.equal(await page.locator('[data-sheet-actual]').inputValue(),'40000');
  assert((await page.locator('[data-sheet-remaining]').innerText()).includes('65.000'));
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await page.locator('.ec-cost-sheet').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Cost worksheet fits at '+width);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Cost worksheet keeps page width at '+width);
   const headings=await page.locator('.ec-cost-sheet thead th').evaluateAll(cells=>cells.map(cell=>{const box=cell.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(cell);return {text:cell.textContent,font:getComputedStyle(cell.querySelector('.ec-sheet-heading')||cell).fontSize,width:box.width,overflow:Math.max(0,...Array.from(range.getClientRects(),r=>Math.max(box.left-r.left,r.right-box.right)))}}));assert(headings.every(h=>h.overflow<=1),'Worksheet headings fully readable at '+width+': '+JSON.stringify(headings));
   if(width<=390){
    const moneyFits=await page.locator('.ec-sheet-table tbody tr').first().evaluate(row=>{
     const canvas=document.createElement('canvas').getContext('2d');
     return [...row.querySelectorAll('[data-sheet-row]')].every(input=>{
      const s=getComputedStyle(input);canvas.font=s.font;
      const available=input.clientWidth-parseFloat(s.paddingInlineStart)-parseFloat(s.paddingInlineEnd);
      return canvas.measureText('130000,75').width<=available+1;
     });
    });
    assert(moneyFits,'The full amount with decimals fits in each cost column at '+width+'px');
   }
   await page.screenshot({path:path.join(dir,'costes-planilla-'+width+'.png')});
  }
  const saveWorksheet='**/rest/v1/rpc/tc_save_cost_sheet';
  let worksheetWrites=0;
  await page.route(saveWorksheet,async route=>{
   worksheetWrites++;const response=await route.fetch();
   if(!response.ok())return route.fulfill({response});
   return route.abort('failed');
  });
  await page.locator('[data-sheet-save]').click();await page.waitForFunction(()=>document.querySelector('#ecCellStatus')?.textContent.startsWith('Costes guardados'));
  await page.unroute(saveWorksheet);
  assert.equal(worksheetWrites,1,'When the worksheet committed, the lost response is confirmed without a retry write');
  const savedSheet=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).find(r=>r.snapshot_type==='worksheet'),cutoffWork);
  assert.equal(savedSheet.as_of,'2026-11-26');assert.equal(savedSheet.worksheet_meta.actual_cost,40000);assert.equal(savedSheet.worksheet_meta.totals.updated,105000);assert.equal(savedSheet.worksheet_meta.remaining_cost,65000);assert(savedSheet.created_at);
  const checkGanttCut=async date=>{
   const before=await page.evaluate(work=>{const plan=planOf(work);return JSON.stringify([plan.revision,plan.reference_versions,plan.phases.map(p=>[p.id,p.start,p.end])])},cutoffWork);
   await page.evaluate(work=>openPlanning(work),cutoffWork);
   await page.locator('.gv-reference-menu summary').click();
   await page.getByText('Coste previsto actualizado · '+date,{exact:true}).waitFor({timeout:8000});
   await page.locator('#gvCloseCompare').click();
   await page.locator('#gPrintButton').click();
   await page.locator('#gpForm > button.light').click();
   const [economicPrint]=await Promise.all([page.waitForEvent('download'),page.locator('#gpDownload').click()]);
   const bytes=fs.readFileSync(await economicPrint.path(),'latin1');
   assert(!bytes.includes('Costes: ')&&!bytes.includes('Sin costes vinculados'),'Printed header no longer shows costs');
   assert(bytes.includes('Fecha de Inicio:')&&bytes.includes('Fecha de Finalizaci'),'Printed header retains dates');
   assert(bytes.includes('/Count 1'));
   await page.locator('#closeTask').click();
   assert.equal(await page.evaluate(work=>{const plan=planOf(work);return JSON.stringify([plan.revision,plan.reference_versions,plan.phases.map(p=>[p.id,p.start,p.end])])},cutoffWork),before);
  };
  await checkGanttCut('2026-11-26');
  const cutRequest='**/rest/v1/tc_cost_forecast_snapshots?*work_id=eq.'+cutoffWork+'*';
  let cutUnavailable=true,printCutReads=0;
  await page.route(cutRequest,async route=>{
   if(route.request().method()!=='GET')return route.continue();
   printCutReads++;
   if(cutUnavailable)return route.fulfill({status:503,contentType:'application/json',body:'{"message":"Corte no disponible QA"}'});
   return route.continue();
  });
  await page.evaluate(()=>gPrint());
  assert.equal(printCutReads,1,'Print must recheck the selected work even while the Gantt stays open');
  assert.equal(await page.locator('#gpForm').count(),0,'An unavailable economic read never starts a stale PDF');
  assert.match(await page.locator('.gv-cost-date').textContent(),/Corte económico no verificado/);
  cutUnavailable=false;
  await page.evaluate(()=>gPrint());
  await page.locator('#gpForm').waitFor();
  assert.equal(printCutReads,2,'A second click retries in the same view');
  assert.match(await page.locator('.gv-cost-date').textContent(),/2026-11-26/);
  await page.locator('#closeTask').click();
  await page.unroute(cutRequest);

  await page.evaluate(id=>tcOpenEconomy(id),cutoffWork);
  await page.locator('#ecForecast>summary').click();
  await page.getByText('Previsión al 26/11/2026 · Fecha de corte económica.',{exact:true}).waitFor();
  assert((await page.locator('#ecForecast').innerText()).includes('Registrada el'));
  await page.locator('#ecEntryToggle').click();await page.locator('#ecDirects').click();await page.locator('.ec-cost-sheet').waitFor();
  await page.evaluate(()=>{window.originalCostConfirm=window.confirm;window.confirm=message=>{window.qaCostDecision=message;return false}});
  try{
   const updatedDraft=page.locator('[data-sheet-column="updated"]').first();
   await updatedDraft.fill('123456');
   const alternative=await page.locator('#ecWork option').evaluateAll(rows=>rows.find(row=>!row.selected&&row.value!=='__prueba__').value);
   await page.locator('#ecWork').selectOption(alternative);
   assert.equal(await page.locator('#ecWork').inputValue(),cutoffWork);
   assert.equal(await updatedDraft.inputValue(),'123456');
   assert.match(await page.evaluate(()=>window.qaCostDecision),/cambiar de obra/);
   await page.locator('#tcWorksTab').click();
   assert.equal(await updatedDraft.inputValue(),'123456');
   assert.match(await page.evaluate(()=>window.qaCostDecision),/volver a Obras/);
   await page.locator('#ecEntryToggle').click();
   assert.equal(await updatedDraft.inputValue(),'123456');
   assert.match(await page.evaluate(()=>window.qaCostDecision),/volver al resumen/);
   const stillSaved=await page.evaluate(work=>readAll('tc_cost_forecast_snapshots','work_id=eq.'+work),cutoffWork);
   assert.equal(stillSaved.filter(r=>r.snapshot_type==='worksheet').length,1);
   assert.equal(stillSaved.find(r=>r.snapshot_type==='worksheet').worksheet_meta.totals.updated,105000);
   await page.evaluate(()=>{window.confirm=()=>true});
   await page.locator('#tcWorksTab').click();await page.locator('#portfolioQuery').waitFor();
   await page.evaluate(id=>tcOpenEconomy(id),cutoffWork);
   await page.locator('#ecEntryToggle').click();await page.locator('#ecDirects').click();await page.locator('.ec-cost-sheet').waitFor();
   assert.equal(await page.locator('[data-sheet-column="updated"]').first().inputValue(),'105000','Explicit discard reopens the unchanged saved worksheet');
  }finally{await page.evaluate(()=>{window.confirm=window.originalCostConfirm;delete window.originalCostConfirm;delete window.qaCostDecision});}
  console.log('PASS cost worksheet draft survives canceled work and screen navigation; explicit discard does not save.');
  await page.evaluate(()=>{
   const seed=TCCostSheet.seed({date:'2026-11-24'}).input;
   const rows=['custom:uno','custom:dos'].map(id=>({id,activity_id:null,name:'Hormigón de prueba',offer:null,initial:null,updated:null}));
   TCCostSheetUI.importDialog({...seed,rows},{live:()=>true,allowNew:true,apply:result=>{window.qaMappedCost=result;}});
  });
  const templateDownload=page.waitForEvent('download',{timeout:8000});
  await page.locator('[data-import-template]').click();
  const downloadedTemplate=await templateDownload;
  assert.equal(downloadedTemplate.suggestedFilename(),'Costes-directos.xlsx');
  const templateContent=fs.readFileSync(await downloadedTemplate.path());
  const templateRows=await xlsxRows(templateContent.buffer.slice(templateContent.byteOffset,templateContent.byteOffset+templateContent.byteLength),DOMParser);
  assert.deepEqual(templateRows,[['ID partida','Partida','Oferta','Plan inicial','Plan actualizado'],['custom:uno','Hormigón de prueba','','',''],['custom:dos','Hormigón de prueba','','','']]);
  await page.locator('[data-sheet-file]').setInputFiles({name:'plantilla-vacia.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:templateContent});
  await page.locator('[data-import-status]').filter({hasText:'Se necesitan entre una y 200 partidas interpretables'}).waitFor();
  assert(await page.locator('[data-import-apply]').isDisabled(),'La plantilla vacía no altera costes');
  const filledTemplate=await page.evaluate(rows=>Array.from(TCJournalHistoryExport.build({format:'xlsx',rows})),[templateRows[0],[...templateRows[1].slice(0,2),null,0,null],[...templateRows[2].slice(0,2),null,123.45,null]]);
  await page.locator('[data-sheet-file]').setInputFiles({name:'plantilla-con-importes.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(filledTemplate)});
  await page.locator('[data-import-target="1"]').waitFor();
  assert.equal(await page.locator('[data-import-target="0"]').inputValue(),'custom:uno');
  assert.equal(await page.locator('[data-import-target="1"]').inputValue(),'custom:dos');
  await page.locator('[data-import-apply]').click();
  assert.deepEqual(await page.evaluate(()=>window.qaMappedCost.rows.map(row=>row.initial)),[0,123.45]);
  await page.evaluate(()=>{
   delete window.qaMappedCost;
   const seed=TCCostSheet.seed({date:'2026-11-24'}).input;
   const rows=['custom:uno','custom:dos'].map(id=>({id,activity_id:null,name:'Hormigón de prueba',offer:null,initial:null,updated:null}));
   TCCostSheetUI.importDialog({...seed,rows},{live:()=>true,allowNew:true,apply:result=>{window.qaMappedCost=result;}});
  });
  const homonymCsv='Partida;Plan inicial\nHormigon de prueba;100\nMontaje añadido;200\nMontaje añadido;300\n';
  await page.locator('[data-sheet-file]').setInputFiles({name:'homonimos-qa.csv',mimeType:'text/csv',buffer:Buffer.from(homonymCsv)});
  await page.locator('[data-import-target="2"]').waitFor();
  const previousImportViewport=page.viewportSize();
  for(const width of [320,360,390]){
   await page.setViewportSize({width,height:720});
   assert(await page.locator('[data-import-edit="0"][data-column="initial"]').evaluate(el=>{
    const rect=el.getBoundingClientRect();return rect.width>60&&rect.left>=0&&rect.right<=innerWidth+1;
   }),'Import value must remain visible at '+width);
  }
  await page.setViewportSize(previousImportViewport);
  assert(await page.locator('[data-import-apply]').isDisabled(),'Repeated source or destination names require a choice');
  assert.equal(await page.locator('[data-import-target="0"]').inputValue(),'');
  assert.match(await page.locator('[data-import-target="0"] option[value="custom:dos"]').innerText(),/fila 2/);
  await page.selectOption('[data-import-target="0"]','custom:dos');
  await page.selectOption('[data-import-target="1"]','__new__');
  assert(await page.locator('[data-import-apply]').isDisabled(),'Each duplicate line must be resolved');
  await page.selectOption('[data-import-target="2"]','__new__');
  await page.locator('[data-split-toggle="0"]').click();
  await page.selectOption('[data-split-target="0"]','custom:uno');
  await page.locator('[data-split-share="0"]').fill('35,25');
  for(const width of [320,360,390,1366]){
   await page.setViewportSize({width,height:720});
   assert(await page.locator('[data-split-target="0"]').evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1&&el.clientWidth>60),'Split target fits '+width);
  }
  await page.setViewportSize(previousImportViewport);
  await page.locator('[data-import-apply]').click();
  assert.deepEqual(await page.evaluate(()=>window.qaMappedCost.rows.map(row=>row.initial)),[64.75,35.25,200,300]);
  await page.evaluate(()=>delete window.qaMappedCost);
  await page.evaluate(()=>{
   const seed=TCCostSheet.seed({date:'2026-11-24'}).input;
   const rows=[{id:'custom:grua',activity_id:null,name:'Suma de horas de grúa',offer:80,initial:100,updated:110}];
   TCCostSheetUI.importDialog({...seed,rows},{live:()=>true,allowNew:true,apply:result=>{window.qaSummaryCost=result;}});
  });
  const summaryCsv='Partida;Plan inicial\nSuma de horas de grúa;250\nSubtotal cimentación;950\nTotal general;950\nIVA 21%;199,50\n';
  await page.locator('[data-sheet-file]').setInputFiles({name:'resumen-costes-qa.csv',mimeType:'text/csv',buffer:Buffer.from(summaryCsv)});
  await page.locator('[data-import-target="1"]').waitFor({timeout:5000});
  assert.equal(await page.locator('[data-import-target]').count(),2,'Recognized totals are excluded; named activities stay visible');
  assert.equal(await page.locator('[data-import-target="0"]').inputValue(),'custom:grua','Exact activity match is safe even if it starts with Suma');
  assert.equal(await page.locator('[data-import-target="1"]').inputValue(),'');
  assert(await page.locator('[data-import-apply]').isDisabled(),'Unknown subtotal cannot disappear or become a new line automatically');
  await page.selectOption('[data-import-target="1"]','__skip__');
  assert(await page.locator('[data-import-apply]').isDisabled());
  await page.locator('[data-replace-check]').check();
  await page.locator('[data-import-apply]').click();
  assert.deepEqual(await page.evaluate(()=>window.qaSummaryCost.rows.map(({name,offer,initial,updated})=>[name,offer,initial,updated])),[['Suma de horas de grúa',80,250,110]]);
  await page.evaluate(()=>delete window.qaSummaryCost);

  await page.evaluate(()=>{
   const seed=TCCostSheet.seed({date:'2026-11-24'}).input;
   TCCostSheetUI.importDialog(seed,{live:()=>true,allowNew:true,apply:result=>{window.qaHeaderCost=result;}});
  });
  const shiftedHeaders='Partida;Plan inicial;Plan actualizado;Oferta\nConcepto;Coste planificado actualizado;Coste planificado;Oferta\nExcavación;140;100;90\n';
  await page.locator('[data-sheet-file]').setInputFiles({name:'cabeceras-qa.csv',mimeType:'text/csv',buffer:Buffer.from(shiftedHeaders)});
  const headerField=page.locator('[data-import-header]');
  await headerField.fill('0');await headerField.press('Tab');
  assert(await page.locator('[data-import-apply]').isDisabled(),'Without headings, columns must be selected manually');
  await headerField.fill('2');await headerField.press('Tab');
  assert.equal(await page.locator('[data-import-col="updated"]').inputValue(),'1');
  assert.equal(await page.locator('[data-import-col="initial"]').inputValue(),'2');
  await page.locator('[data-import-apply]').click();
  assert.deepEqual(await page.evaluate(()=>window.qaHeaderCost.rows.map(({offer,initial,updated})=>[offer,initial,updated])),[[90,100,140]]);
  await page.evaluate(()=>delete window.qaHeaderCost);
  await page.evaluate(()=>{
   const seed=TCCostSheet.seed({date:'2026-11-24'}).input;
   TCCostSheetUI.importDialog(seed,{live:()=>true,allowNew:true,apply:result=>{window.qaExcelCost=result;}});
  });
  await page.locator('[data-sheet-file]').setInputFiles(path.join(__dirname,'test-fixtures','costes-formulas-qa.xlsx'));
  const workbookTabs=page.locator('[data-import-table]');
  await workbookTabs.waitFor();
  assert.deepEqual(await workbookTabs.locator('option').allTextContents(),['Calculado','Sin recalcular'],'Hidden and very hidden Excel tabs cannot be offered for imports');
  assert.equal(await workbookTabs.locator('option:checked').innerText(),'Calculado','Start with the first visible sheet, not the calculation sheet');

  const checkFormula=page.locator('[data-import-confirm-formulas]'),applyExcel=page.locator('[data-import-apply]');
  await checkFormula.waitFor({timeout:5000});
  assert.equal(await page.locator('[data-import-preview] td small').count(),3,'Mark only calculated values in the selected import columns; totals and actual costs are omitted');
  assert(await applyExcel.isDisabled());
  await checkFormula.check();assert(await applyExcel.isEnabled());
  await page.selectOption('[data-import-col="updated"]','-1');assert(await applyExcel.isDisabled(),'Remapping needs a fresh review');
  await page.selectOption('[data-import-col="updated"]','3');
  await page.selectOption('[data-import-table]',{label:'Sin recalcular'});
  assert((await page.locator('[data-import-status]').innerText()).includes('C2, D2, C3'));
  assert(await applyExcel.isDisabled());
  assert.equal(await page.evaluate(()=>window.qaExcelCost),undefined);
  await page.selectOption('[data-import-table]',{label:'Calculado'});
  assert(await applyExcel.isDisabled());
  await checkFormula.check();
  await applyExcel.click();
  assert.deepEqual(await page.evaluate(()=>window.qaExcelCost.rows.map(({offer,initial,updated})=>[offer,initial,updated])),[[90,100,140],[0,0,null]]);
  await page.evaluate(()=>delete window.qaExcelCost);
  console.log('PASS Excel formulas: actual XLSX, cached amounts and zero, no unconfirmed or incomplete import, and no totals or unrelated cells.');
  const pdfAssets=process.env.TC_PDF_QA_ASSETS||path.dirname(require.resolve('pdfjs-dist/build/pdf.min.mjs'));
  const pdfAssetRoute=url=>url.hostname==='cdnjs.cloudflare.com'&&url.pathname.startsWith('/ajax/libs/pdf.js/4.10.38/');
  const pdfAssetRequests=[],pdfOtherWrites=[];let pdfConsent=false;
  const observePdfConsent=d=>{if(d.message().includes('Se cargará PDF.js'))pdfConsent=true;};
  const observePdfTraffic=req=>{if(req.method()!=='GET')pdfOtherWrites.push(req.url());};
  page.on('dialog',observePdfConsent);page.on('request',observePdfTraffic);
  await page.route(pdfAssetRoute,async route=>{
   const name=new URL(route.request().url()).pathname.split('/').at(-1);
   assert(['pdf.min.mjs','pdf.worker.min.mjs'].includes(name));
   assert.equal(route.request().method(),'GET');
   assert.equal(route.request().postData(),null);
   pdfAssetRequests.push(name);
   return route.fulfill({path:path.join(pdfAssets,name),contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.evaluate(()=>{
   const seed=TCCostSheet.seed({date:'2026-11-24'}).input;
   TCCostSheetUI.importDialog(seed,{live:()=>true,allowNew:true,apply:result=>{window.qaPDFCost=result;}});
  });
  await page.locator('[data-sheet-file]').setInputFiles(path.join(__dirname,'test-fixtures','costes-tabla-qa.pdf'));
  await page.locator('[data-import-apply]:not([disabled])').waitFor({timeout:8000});
  assert.equal(await page.locator('[data-import-target]').count(),3,'One heading, all data rows, no subtotal');
  assert.equal(await page.evaluate(()=>window.qaPDFCost),undefined);
  await page.locator('[data-import-apply]').click();
  assert.deepEqual(await page.evaluate(()=>window.qaPDFCost.rows.map(({name,offer,initial,updated})=>[name,offer,initial,updated])),[
   ['Excavación',900,1000,1125],['Instalación auxiliar',null,0,125],['Montaje',200,null,275]
  ]);
  assert(pdfConsent);assert.deepEqual(pdfAssetRequests.slice().sort(),['pdf.min.mjs','pdf.worker.min.mjs']);assert.deepEqual(pdfOtherWrites,[]);
  await page.unroute(pdfAssetRoute);page.off('dialog',observePdfConsent);page.off('request',observePdfTraffic);
  await page.evaluate(()=>delete window.qaPDFCost);
  console.log('PASS PDF costs: two real pages and pinned PDF.js, right-aligned amounts, implicit blanks preserved, zero, subtotal excluded, consent, no file upload or database writes.');

  const importName=await page.locator('.ec-sheet-table tbody th').first().innerText();
  const beforeImport=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).filter(r=>r.snapshot_type==='worksheet').length,cutoffWork);
  await page.locator('[data-sheet-import]').click();
  await page.locator('[data-sheet-file]').setInputFiles({name:'costes-dañados.csv',mimeType:'text/csv',buffer:Buffer.from('Partida;Plan inicial\nExcavación;1"25"\n')});
  await page.getByText(/comillas mal cerradas o fuera de sitio/).waitFor();
  assert(await page.locator('[data-import-apply]').isDisabled(),'A damaged amount must not become an applicable amount');
  const withoutName='Partida;Oferta;Plan inicial;Plan actualizado\n"'+importName.replace(/"/g,'""')+'";90000;94000;99000\n;;0;1250\nTotal;90000;94000;100250\n';
  await page.locator('[data-sheet-file]').setInputFiles({name:'costes-sin-partida.csv',mimeType:'text/csv',buffer:Buffer.from(withoutName)});
  await page.getByText(/importes sin partida en la fila 3/).waitFor();
  assert(await page.locator('[data-import-apply]').isDisabled(),'A nonempty amount without its activity blocks the full draft import');
  assert.equal(await page.locator('[data-import-target]').count(),0,'An incomplete preview cannot be applied');
  const overLimit='Partida;Plan inicial\n'+Array.from({length:275},(_,i)=>'Actuación '+i+';'+i).join('\n');
  await page.locator('[data-sheet-file]').setInputFiles({name:'costes-extensos.csv',mimeType:'text/csv',buffer:Buffer.from(overLimit)});
  await page.getByText(/supera 275 filas/).waitFor();
  assert(await page.locator('[data-import-apply]').isDisabled(),'A partial import must never reach the draft');
  await page.locator('[data-sheet-file]').setInputFiles({name:'planilla-costes.csv',mimeType:'text/csv',buffer:Buffer.from('Partida;Oferta;Plan inicial;Coste real actualizado;Plan actualizado\n"'+importName.replace(/"/g,'""')+'";90000;94000;63500;99000\nTotal;90000;94000;63500;99000\n')});
  await page.locator('[data-replace-check]').check();
  await page.locator('[data-import-apply]:not([disabled])').waitFor();
  assert.equal(await page.locator('[data-import-col="updated"]').inputValue(),'4','Actual costs next to the forecast do not enter the updated plan');
  for(const width of [320,390,1366]){await page.setViewportSize({width,height:900});assert(await page.locator('#taskDialog').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Worksheet import preview fits at '+width)}
  await page.locator('[data-import-apply]').click();await page.locator('#taskDialog').waitFor({state:'detached'});
  assert.equal(await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).filter(r=>r.snapshot_type==='worksheet').length,cutoffWork),beforeImport,'Import only changes the draft');
  await page.selectOption('[data-sheet-mode]','manual');await page.locator('[data-sheet-date]').fill('2026-11-24');await page.locator('[data-sheet-actual]').fill('63500');
  assert((await page.locator('[data-sheet-remaining]').innerText()).includes('35.500'));
  await page.locator('[data-sheet-column="updated"]').first().fill('60000');await page.locator('[data-sheet-save]').click();assert((await page.locator('[data-sheet-status]').innerText()).includes('menor'));
  await page.locator('[data-sheet-column="updated"]').first().fill('99000');await page.locator('[data-sheet-save]').click();await page.waitForFunction(()=>document.querySelector('#ecCellStatus')?.textContent.startsWith('Costes guardados'));
  const sheets=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work+'&order=created_at.desc')).filter(r=>r.snapshot_type==='worksheet'),cutoffWork);
  assert.equal(sheets.length,2);assert.equal(sheets[0].worksheet_meta.actual_cost,63500);assert.equal(sheets[0].worksheet_meta.remaining_cost,35500);assert.equal(sheets[0].worksheet_meta.totals.updated,99000);assert.equal(sheets[1].worksheet_meta.totals.updated,105000,'Earlier revision preserved');
  await page.locator('#ecEntryToggle').click();await page.locator('#ecForecast>summary').click();await page.waitForFunction(()=>document.querySelector('#ecForecast')?.textContent.includes('63.500'));assert((await page.locator('#ecForecast').innerText()).includes('63.500'));
  assert.equal((await page.locator('.ec-cost [data-cost-key="updated"] dd').innerText()).replace(/\s/g,''),'99.000€','Keep the closing amount even without a verified timeline');
  assert.equal(await page.locator('.ec-cost path[data-series="updated"]').count(),0,'Manual aggregate must not fabricate a phased trajectory');
  const actualLedger=await page.evaluate(async work=>(await readAll('elite_work_economic_entries','work_id=eq.'+work)).filter(r=>r.kind==='actual').reduce((n,r)=>n+Number(r.amount),0),cutoffWork);assert.equal(actualLedger,45000,'Manual checkpoint never duplicates actual ledger expenses');
  await checkGanttCut('2026-11-24');
  console.log('PASS Gantt PDF economic cutoff: both saved worksheet revisions match the screen without changing planned dates');

  await page.evaluate(id=>tcOpenEconomy(id,'entry'),noGanttWork);await page.locator('#ecCompanies').click();
  await page.locator('#ecCompanyList section').filter({hasText:'Aridos QA'}).getByRole('button',{name:'Historial de precios',exact:true}).click();
  await page.getByText('Nueva revisión',{exact:true}).click();
  await page.selectOption('#tcTermsMode','fixed');await page.fill('#tcTermsPrice','1000');await page.fill('#tcTermsDate','2026-12-02');await page.fill('#tcTermsNote','Contrato cerrado aprobado QA');await page.locator('#tcTermsSave').click();await page.getByText('Revisiones (4)',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();
  await page.getByRole('button',{name:'Volver al ingreso de datos',exact:true}).click();
  await page.evaluate(id=>tcOpenEconomy(id,'entry'),noGanttWork);await page.locator('#ecReportCosts').click();await page.getByRole('button',{name:'Revisar valoración',exact:true}).first().click();
  await page.fill('#costFixedPercent','40');await page.fill('#costValueNote','Hito aprobado en acta QA');await page.selectOption('#costValueCovered','false');
  assert((await page.locator('#costValueTotal').innerText()).includes('400,00'));
  for(const width of [320,390,1366]){await page.setViewportSize({width,height:900});assert(await page.locator('#costValueForm').evaluate(el=>el.scrollWidth<=el.clientWidth+1),'Closed-price form fits at '+width)}
  await page.locator('#costValueSave').click();await page.getByRole('button',{name:'Revisar valoración',exact:true}).first().waitFor();
  const closedCost=await page.evaluate(async work=>TCExecutionCosts.active(await readAll('elite_work_economic_entries','work_id=eq.'+work)).find(r=>r.valuation?.snapshot.mode==='fixed'),noGanttWork);
  assert.equal(Number(closedCost.amount),400);assert.equal(closedCost.valuation.input.fixed_percent,40);assert.equal(closedCost.valuation.snapshot.price,1000);
  await page.locator('#closeTask').click();

  await page.evaluate(id=>tcOpenEconomy(id,'entry'),cutoffWork);
  await page.locator('#ecKEdit').click();
  assert.equal(await page.locator('#ecMarginForm input:visible').count(),1);
  assert.equal(await page.locator('#ecMarginForm select').count(),0);
  assert.equal(await page.locator('#ecMarginForm input[type=checkbox]').count(),0);
  const kRoute=url=>url.pathname.endsWith('/rest/v1/tc_cost_forecast_snapshots');
  let kWrites=0,kReads=0,kId;
  await page.route(kRoute,async route=>{
   const request=route.request(),url=new URL(request.url());
   if(request.method()==='POST'&&request.postDataJSON().snapshot_type==='k_setting'){
    kWrites++;
    if(kWrites===1){const response=await route.fetch();assert(response.ok());kId=(await response.json())[0].id;return route.abort('failed')}
   }
   if(request.method()==='GET'&&kId&&url.searchParams.get('id')==='eq.'+kId){
    assert.equal(url.searchParams.get('work_id'),'eq.'+cutoffWork);assert(url.searchParams.has('user_id'));
    if(++kReads===1)return route.fulfill({status:503,json:{message:'No llegó la lectura de K QA'}});
   }
   return route.continue();
  });
  try{
   await page.fill('#ecMarginK','8');await page.locator('#ecMarginSave').click();
   await page.locator('#ecMarginError').filter({hasText:/\S/}).waitFor();
   assert.equal(await page.locator('#ecMarginK').inputValue(),'8');
   await page.fill('#ecMarginK','9');await page.locator('#ecMarginSave').click();
   await page.locator('#ecMarginError').filter({hasText:'El factor K anterior sí se guardó'}).waitFor();
   assert.equal(await page.locator('#ecMarginK').inputValue(),'9');assert.equal(kWrites,1);
   await page.fill('#ecMarginK','8');
   await page.locator('#ecMarginSave').click();
   await page.locator('#ecMarginForm').waitFor({state:'detached'});
   assert.equal(kWrites,1,'A confirmed factor K must not be recorded a second time');
   assert.equal(kReads,3);
  }finally{await page.unroute(kRoute)}
  const savedK=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work+'&order=created_at.desc')).find(row=>row.snapshot_type==='k_setting'),cutoffWork);
  assert.equal(Number(savedK.k_indirect_pct),8);assert.equal(savedK.as_of,'2026-11-24','K applies to the same economic cut as the current worksheet');
  await page.locator('#ecEntryToggle').click();
  await page.locator('#ecIndirects>summary').click();
  assert.equal(await page.getByText('Referencias e indirectos',{exact:true}).count(),0);
  await page.setViewportSize({width:1366,height:900});
  const barLabels=async()=>page.locator('.compare-bars').first().locator('small').allInnerTexts();
  assert.deepEqual(await barLabels(),['Oferta','Plan inicial','Plan actualizado']);
  await page.setViewportSize({width:320,height:900});
  assert.deepEqual(await barLabels(),['Oferta','Plan inicial','Previsto']);
  assert.equal(await page.locator('.compare-bars').first().locator('.ec-bar-label-short').getAttribute('title'),'Plan actualizado');
  assert((await page.locator('#ecIndirects').innerText()).includes('106.920'));assert((await page.locator('#ecIndirects').innerText()).includes('11.080'));assert((await page.locator('#ecIndirects').innerText()).includes('9,4'));
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   for(const stage of await page.locator('.ec-indirect-version').all())assert(await stage.evaluate(el=>el.scrollWidth<=el.clientWidth+2),'Indirect results fit at '+width);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Indirects do not overflow the page at '+width);
   const wholeWords=await page.locator('.compare-bars small').evaluateAll(labels=>labels.every(label=>{
    const style=getComputedStyle(label),canvas=document.createElement('canvas'),context=canvas.getContext('2d');context.font=style.font;
    return label.innerText.trim().split(/\s+/).every(word=>context.measureText(word).width<=label.getBoundingClientRect().width+1);
   }));
   assert(wholeWords,'Comparison category words fit without overlap at '+width);
   for(const bars of await page.locator('.compare-bars').all()){
    const bottoms=await bars.locator('.bar-space').evaluateAll(spaces=>spaces.map(el=>el.getBoundingClientRect().bottom));
    assert(Math.max(...bottoms)-Math.min(...bottoms)<=1,'Comparison bars share one baseline at '+width);
   }


   await page.locator('#ecIndirects').scrollIntoViewIfNeeded();
   await page.screenshot({path:path.join(dir,'indirects-'+width+'.png')});
  }
  // The actual dashboard may show a numeric difference only with compatible evidence.
  const scopeWork=await page.evaluate(work=>{
   const live=planOf(work),old=live.reference_versions,originalPhases=live.phases,phases=TCCostMargin.leaves(live.phases);
   live.reference_versions=[0,1].map(version=>({id:'scope-test-'+version,kind:'planned',status:'approved',version,scope:'Alcance QA',approved_date:'2026-11-02',phases}));
   return {old,originalPhases,originalBaselineAt:live.baseline_at,originalCalendar:live.working_calendar,ids:phases.map(p=>p.id)};
  },cutoffWork);
  const scopeRoute=url=>url.pathname.endsWith('/rest/v1/tc_cost_forecast_snapshots')&&url.searchParams.get('work_id')==='eq.'+cutoffWork;
  let scenario='same';
  await page.route(scopeRoute,route=>{
   const make=(v,initial,updated,scope,indirect)=>({
    id:'scope-test-sheet-'+v,snapshot_type:'worksheet',as_of:'2026-11-26',created_at:'2026-11-26T1'+v+':00Z',
    worksheet_meta:{input:{rows:scopeWork.ids.map((id,i)=>({activity_id:id,initial:i?0:initial,updated:i?0:updated})),actual_mode:'manual',includes_indirect:{initial:false,updated:indirect}},
     actual_cost:40000,remaining_cost:updated-40000,totals:{offer:340000,initial,updated},
     planning:{reference_id:'scope-test-'+v,reference_version:v,reference_scope:scope}}
   });
   if(scenario==='bridge'||scenario==='bridge-missing'){
    const exact=(v,total)=>({id:'cut-baseline-'+v,snapshot_type:'baseline',as_of:'2026-11-02',total_cost:total,cost_includes_indirect:false,
     activity_costs:scopeWork.ids.map((activity_id,i)=>({activity_id,amount:i?0:total}))});
    return route.fulfill({json:[make(1,95000,115000,'Ampliación QA',false),exact(0,95000),...(scenario==='bridge'?[exact(1,113000)]:[])]});
   }
   if(scenario==='historic-k'){
    const estimate=(id,date)=>({id,snapshot_type:'forecast',as_of:date,created_at:date+'T12:00Z',cost_includes_indirect:false,forecast_revenue:120000,total_cost:100000,actual_cost:35000,remaining_cost:65000});
    const setting=(id,date,created_at,k_indirect_pct)=>({id,snapshot_type:'k_setting',as_of:date,created_at,k_indirect_pct});
    return route.fulfill({json:[estimate('historic-k-first','2026-11-15'),estimate('historic-k-second','2026-11-18'),
     setting('historic-k-five','2026-11-10','2026-11-10T12:00Z',5),setting('historic-k-zero','2026-11-16','2026-11-17T12:00Z',0),
     setting('historic-k-backdated','2026-11-16','2026-11-22T12:00Z',20)]});
   }
   if(scenario==='offer-revision'){
    const offer=(id,as_of,total_cost,forecast_revenue)=>({id,snapshot_type:'offer',as_of,total_cost,forecast_revenue,cost_includes_indirect:false});
    return route.fulfill({json:[make(1,95000,115000,'Ampliación QA',false),offer('offer-scope-0','2026-11-02',85000,100000),
     offer('offer-scope-1','2026-11-19',102000,120000),offer('offer-scope-2','2026-12-01',105000,175000)]});
   }
   if(scenario==='saved-sale'||scenario==='saved-sale-missing'){
    const saved=make(1,95000,115000,'Ampliación QA',false);
    saved.worksheet_meta.sale_total=scenario==='saved-sale'?120000:null;
    return route.fulfill({json:[saved]});
   }
   if(['historical','historical-records','v0missing'].includes(scenario)){
    const baseline=(v,as_of,total)=>({id:'cut-baseline-'+v,snapshot_type:'baseline',as_of,total_cost:total,
     activity_costs:scopeWork.ids.map((activity_id,i)=>({activity_id,amount:i?0:total}))});
    if(scenario==='v0missing')return route.fulfill({json:[make(1,200000,220000,'Ampliación QA',false),baseline(1,'2026-11-02',200000)]});
    const closing=make(0,100000,120000,'Alcance QA',false);
    if(scenario==='historical-records')closing.worksheet_meta.input.actual_mode='records';
    return route.fulfill({json:[closing,baseline(0,'2026-11-02',100000),baseline(1,'2026-12-01',200000)]});
   }
   return route.fulfill({json:[make(0,350000,350000,'Alcance QA',false),make(1,350000,365000,scenario==='scope'?'Ampliación QA':'Alcance QA',scenario==='basis')]});
  });
  const compareAt=async(width,label)=>{
   await page.setViewportSize({width,height:900});await page.evaluate(id=>tcOpenEconomy(id),cutoffWork);
   await page.getByText(label).waitFor();
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'Closing comparison fits at '+width);
  };
  try{

   scenario='historic-k';
   await page.evaluate(id=>tcOpenEconomy(id),cutoffWork);
   await page.locator('#ecForecast>summary').click();
   await page.locator('#ecForecast').getByText(/Indirectos añadidos · K 20 %/).waitFor();
   await page.locator('#ecHistory>summary').click();
   const historicFirst=page.locator('#ecHistory .ec-forecast-revision').filter({hasText:'15/11/2026'}),historicSecond=page.locator('#ecHistory .ec-forecast-revision').filter({hasText:'18/11/2026'});
   await historicFirst.locator('summary').click();await historicSecond.locator('summary').click();
   assert.match(await historicFirst.innerText(),/Indirectos añadidos · K 5 %/);
   assert.match(await historicFirst.innerText(),/105\.000,00/);
   assert.match(await historicSecond.innerText(),/Indirectos añadidos · K 0 %/);
   assert.doesNotMatch(await page.locator('#ecHistory .ec-forecast-revision').first().innerText(),/K 20 %/);
   assert.equal(await page.locator('#ecHistory svg circle').count(),2);
   console.log('PASS historical K: history uses K 5 and K 0 from their own registrations; a later backdated K 20 affects only the current summary.');
   scenario='same';
   for(const width of [320,390,1366])await compareAt(width,/\+15\.000,00.*frente al plan inicial/);
   scenario='basis';
   await compareAt(390,'Indirectos no comparables entre el plan inicial y el actualizado.');
   assert.equal(await page.getByText(/\+15\.000,00.*frente al plan inicial/).count(),0);
   scenario='scope';
   await page.evaluate(work=>{planOf(work).reference_versions[1].scope='Ampliación QA'},cutoffWork);
   await compareAt(390,/Alcance distinto del plan inicial: la diferencia no equivale por sí sola a un sobrecoste/);
   assert.equal(await page.getByText(/\+15\.000,00.*frente al plan inicial/).count(),0);
   assert.equal(await page.locator('.compare-bars').count(),2,'Both charts remain visible when scopes differ');
   scenario='bridge';
   await page.evaluate(work=>{planOf(work).reference_versions.forEach((v,i)=>{v.economic_id='cut-baseline-'+i})},cutoffWork);
   await compareAt(390,/Alcance distinto del plan inicial: la diferencia no equivale por sí sola a un sobrecoste/);
   await page.locator('#ecForecast>summary').click();
   const bridge=page.locator('[data-ec-revision-comparison]');
   assert.match(await bridge.getByText('Cambio del plan aprobado · V0 → V1',{exact:true}).locator('..').innerText(),/\+18\.000,00/);
   assert.match(await bridge.getByText('Desviación prevista frente a V1',{exact:true}).locator('..').innerText(),/\+2000,00|\+2\.000,00/);
   scenario='bridge-missing';
   await compareAt(390,/Alcance distinto del plan inicial: la diferencia no equivale por sí sola a un sobrecoste/);
   await page.locator('#ecForecast>summary').click();
   assert.equal(await bridge.count(),0,'Without the approved revised costs, neither difference is invented');
   scenario='offer-revision';
   await page.evaluate(work=>{
    const versions=planOf(work).reference_versions;
    for(const version of [0,1,2])versions.push({id:'contract-scope-'+version,kind:'contractual',status:'approved',version,
     scope:version===0?'Alcance QA':'Ampliación QA',approved_date:['2026-11-02','2026-11-19','2026-12-01'][version],economic_id:'offer-scope-'+version,phases:versions[0].phases});
   },cutoffWork);
   await compareAt(390,'Corte económico: 26/11/2026');
   const offerCosts=page.locator('.compare-bars').nth(1).locator('b').first();
   const offerMargin=page.locator('.compare-bars').first().locator('b').first();
   assert.match(await offerCosts.innerText(),/102\.000/);
   assert.equal((await offerMargin.innerText()).replace(/\s/g,''),'15%');
   await page.locator('#ecIndirects>summary').click();
   await page.locator('#ecIndirects').getByText(/Contractual V1 · Aprobada ·.*19\/11\/2026/).waitFor();
   await page.evaluate(work=>{planOf(work).reference_versions.find(v=>v.id==='contract-scope-1').economic_id=null},cutoffWork);
   await compareAt(390,'Corte económico: 26/11/2026');
   assert.equal(await offerCosts.innerText(),'—');
   assert.equal(await offerMargin.innerText(),'—');
   await page.locator('#ecIndirects>summary').click();
   await page.locator('#ecIndirects').getByText('Sin oferta vinculada',{exact:true}).waitFor();
   await page.evaluate(work=>{const p=planOf(work);p.reference_versions=p.reference_versions.filter(v=>v.kind!=='contractual')},cutoffWork);
   const liveSale=page.locator('.ec-metric').filter({hasText:'Precio de venta'}).locator('strong');
   const originalSale=await liveSale.innerText();
   scenario='saved-sale';
   await compareAt(390,'Corte económico: 26/11/2026');
   const forecastMargin=page.locator('.compare-bars').first().locator('b').last();
   assert.equal((await forecastMargin.innerText()).replace(/\s/g,''),'4,2%');
   assert.equal(await liveSale.innerText(),originalSale,'Do not replace the independently recorded selling price');
   await page.locator('#ecForecast>summary').click();
   assert.match(await page.getByText('Venta registrada con la previsión',{exact:true}).locator('..').innerText(),/120\.000,00/);
   scenario='saved-sale-missing';
   await compareAt(390,'Corte económico: 26/11/2026');
   assert.equal(await forecastMargin.innerText(),'—','A missing saved sale does not become the current sale');
   await page.locator('#ecForecast>summary').click();
   assert.match(await page.getByText('Venta registrada con la previsión',{exact:true}).locator('..').innerText(),/Sin datos/);
   scenario='historical';
   await page.evaluate(work=>{
    const live=planOf(work),observations=[{date:'2026-11-18',percent:50},{date:'2026-12-04',percent:80}];
    live.phases=live.phases.map(p=>({...p,observations}));
    const original=TCCostMargin.leaves(live.phases).map(p=>({...p,start:'2026-11-02',end:'2026-11-20'}));
    live.reference_versions[0]={...live.reference_versions[0],economic_id:'cut-baseline-0',phases:original};
    live.reference_versions[1]={...live.reference_versions[1],economic_id:'cut-baseline-1',approved_date:'2026-12-01',phases:original};
   },cutoffWork);
   await compareAt(390,'Corte económico: 26/11/2026');
   const metric=label=>page.locator('.brief-values .ec-metric').filter({hasText:label}).locator('strong');
   assert.equal(await metric('Plazo · SPI').innerText(),'0,5','Historical close uses the planning reference approved by the cutoff');
   assert.equal(await metric('Coste · CPI').innerText(),'1,25','Later reference and measurements do not recalculate closed CPI');
   assert.equal((await page.locator('.ec-progress dd').first().innerText()).replace(/\s/g,''),'50%','Physical progress uses the worksheet date');
   await page.locator('#ecIndicators>summary').click();
   const approvedCost=page.locator('#ecIndicators .ec-metric').filter({hasText:'Coste planificado de referencia (BAC)'}).locator('strong');
   await approvedCost.waitFor();
   assert.match(await approvedCost.innerText(),/^100\.000\s*€$/u);
   await page.evaluate(work=>{
    const live=planOf(work),v0=live.reference_versions[0],calendar={anchor:'2026-11-23',exceptions:[],weekdays:[2,4]};
    live.working_calendar=calendar;
    v0.calendar={...calendar,weekdays:[1,2,3,4,5],exceptions:[{date:'2026-11-25',name:'Festivo aprobado QA',working:false}]};
    v0.phases=v0.phases.map((p,i)=>({...p,start:i?'2026-11-28':'2026-11-23',end:i?'2026-11-28':'2026-11-27'}));
   },cutoffWork);
   await compareAt(390,'Corte económico: 26/11/2026');
   const plannedAtCut=page.locator('.ec-cost .ec-lead-values div').filter({hasText:'Plan inicial al corte'}).locator('dd');
   assert.match(await plannedAtCut.innerText(),/^75\.000\s*€$/u,'Initial curve uses the approved calendar, including its nonworking day');
   assert.equal(await metric('Plazo · SPI').innerText(),'0,67','SPI uses the calendar saved with the approved reference');
   assert.equal(await metric('Coste · CPI').innerText(),'1,25','The work calendar does not change incurred costs');
   scenario='historical-records';
   assert(scopeWork.ids.length>1,'Fixture needs at least two activities');
   const pmiPostingRoute=url=>url.pathname.endsWith('/rest/v1/elite_work_economic_entries')&&url.searchParams.get('work_id')==='eq.'+cutoffWork;
   let includeZeros=false;
   await page.route(pmiPostingRoute,async route=>{
    const response=await route.fetch();const all=await response.json();
    assert(all.some(row=>row.kind==='actual'&&Number(row.amount)===0),'Fixture must include known zero entries');
    return route.fulfill({json:all.filter(row=>row.kind!=='actual'||includeZeros||row.activity_id===scopeWork.ids[0])});
   });
   await compareAt(390,'Corte económico: 26/11/2026');
   assert.equal(await metric('Coste · CPI').innerText(),'No calculable','A worksheet from records does not turn partial incurred costs into complete CPI');
   assert.equal(await metric('Plazo · SPI').innerText(),'0,67','Incomplete actual cost does not change the schedule index');
   assert.match(await page.locator('.ec-cost .ec-lead-values div').first().locator('dd').innerText(),/^40\.000\s*€$/u,'Keep displaying the amount that was actually recorded');
   includeZeros=true;
   await compareAt(390,'Corte económico: 26/11/2026');
   assert.equal(await metric('Coste · CPI').innerText(),'1,25','Explicit zero costs provide genuine coverage');
   await page.unroute(pmiPostingRoute);
   await page.route(pmiPostingRoute,async route=>{
    const response=await route.fetch(),all=await response.json();
    const [existing]=all.filter(row=>row.kind==='actual'&&Number(row.amount)>0);
    const entries=all.filter(row=>row.kind!=='actual'||row.activity_id===scopeWork.ids[0]);
    return route.fulfill({json:entries.concat(
     {...existing,id:'qa-actual-invalid-date',entry_date:'2026-02-30',amount:9000},
     {...existing,id:'qa-actual-invalid-blank',activity_id:scopeWork.ids[1],amount:null},
     {...existing,id:'qa-actual-future',entry_date:'2026-11-27',amount:7000}
    )});
   });
   await compareAt(390,'Corte económico: 26/11/2026');
   assert.match(await page.locator('.ec-cost .ec-lead-values div').first().locator('dd').innerText(),/^40\.000\s*€$/u,'Invalid and later postings do not enter the real cost curve');
   assert.equal(await metric('Coste · CPI').innerText(),'No calculable','A missing amount never provides zero-cost coverage');
   assert.equal(await metric('Plazo · SPI').innerText(),'0,67');
   await page.unroute(pmiPostingRoute);
   console.log('PASS cost curve and PMI: invalid ledger date, absent amount and posting after cutoff are not counted.');
   scenario='v0missing';
   await page.evaluate(work=>{const [v0,v1]=planOf(work).reference_versions;v0.economic_id=null;v1.approved_date='2026-11-24'},cutoffWork);
   await compareAt(390,'Corte económico: 26/11/2026');
   assert.equal(await plannedAtCut.innerText(),'Sin datos','The curve cannot use a later version cost even if its activity IDs match V0');
   assert.equal(await page.locator('.ec-cost path[data-series="planned"]').count(),0);
   assert.match(await page.locator('.ec-cost .ec-lead-values div').first().locator('dd').innerText(),/^40\.000\s*€$/u,'Missing V0 does not suppress confirmed actual cost');
   scenario='historical';
   await page.evaluate(work=>{const [v0,v1]=planOf(work).reference_versions;v0.economic_id='cut-baseline-0';v1.approved_date='2026-12-01'},cutoffWork);

   await page.evaluate(work=>{
    const live=planOf(work);
    live.reference_versions[0].approved_date='2026-11-27';
    live.baseline_at='2026-11-26T23:30:00Z';
   },cutoffWork);
   await compareAt(390,'Corte económico: 26/11/2026');
   const costPanel=page.locator('.ec-cost');
   assert.equal(await costPanel.locator('[data-cost-end="planned"]').count(),0,'The closing chart must not use a V0 approved after the cutoff');
   assert.equal(await costPanel.locator('[data-cost-key="planned"] dd').innerText(),'Sin datos');
   assert.equal((await page.locator('.ec-progress dd').first().innerText()).replace(/\s/g,''),'50%','Later progress stays outside the cut even without V0');


  }finally{
   await page.unroute(scopeRoute);
   await page.evaluate(({work,old,originalPhases,originalBaselineAt,originalCalendar})=>{const live=planOf(work);live.reference_versions=old;live.phases=originalPhases;live.baseline_at=originalBaselineAt;live.working_calendar=originalCalendar},{work:cutoffWork,old:scopeWork.old,originalPhases:scopeWork.originalPhases,originalBaselineAt:scopeWork.originalBaselineAt,originalCalendar:scopeWork.originalCalendar});
  }
  await page.evaluate(id=>tcOpenEconomy(id,'entry'),cutoffWork);await page.locator('#ecKEdit').click();
  assert.equal(await page.locator('#ecMarginK').inputValue(),'8');
  await page.fill('#ecMarginK','');await page.locator('#ecMarginSave').click();await page.locator('#ecMarginForm').waitFor({state:'detached'});
  await page.locator('#ecEntryToggle').click();await page.locator('#ecIndirects>summary').click();
  assert((await page.locator('#ecIndirects').innerText()).includes('Sin factor K'));

  await page.evaluate(id=>tcOpenEconomy(id,'entry'),cutoffWork);await page.locator('#ecWeightsEdit').click();await page.locator('#ecWeightsForm').waitFor();
  assert.doesNotMatch(await page.locator('#ecWeightsForm').innerText(),/\bpesos?\b/i);
  assert.match(await page.locator('#ecWeightsForm').innerText(),/Ponderación de partidas/);
  assert.match(await page.locator('#ecWeightsForm [data-w-index]').first().getAttribute('aria-label'),/^Ponderación de /);

  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   const fit=await page.locator('#ecWeightsForm').evaluate(form=>{
    const scroller=form.querySelector('.ec-table-scroll'),table=scroller.querySelector('table'),columns=[...table.querySelectorAll('thead th')],right=columns.at(-1).getBoundingClientRect().right;
    const heading=columns.at(-1).querySelector('span')||columns.at(-1),style=getComputedStyle(heading),canvas=document.createElement('canvas'),context=canvas.getContext('2d');context.font=style.font;const widest=Math.max(...heading.textContent.trim().split(/\s+/).map(word=>context.measureText(word).width));
    return {columns:columns.length,table:table.getBoundingClientRect().width,available:scroller.clientWidth,lastRight:right,edge:scroller.getBoundingClientRect().right,input:form.querySelector('[data-w-index]').getBoundingClientRect().width,headingWidth:heading.getBoundingClientRect().width,widest,headingFont:style.font};
   });
   assert.equal(fit.columns,2,'Approved weight table contains only activity and percentage');assert.deepEqual(await page.locator('#ecWeightsForm thead th').allTextContents(),['Partida','Ponderación (%)']);assert(fit.table<=fit.available+2,'Weight table must fit at '+width);assert(fit.lastRight<=fit.edge+2,'Weight percentage is clipped at '+width);assert(fit.input>=44,'Weight input must remain usable at '+width);assert(fit.widest<=fit.headingWidth+1,'Weight heading words remain whole at '+width+': '+JSON.stringify(fit));
   await page.screenshot({path:path.join(dir,'ponderacion-'+width+'.png')});
  }
  await page.setViewportSize({width:390,height:340});await page.locator('#ecWeightsForm [data-w-index]').first().focus();
  assert(await page.locator('#taskDialog').evaluate(el=>el.getBoundingClientRect().height<=innerHeight-20),'Dialog stays inside reduced viewport');
  const staleViewport=await page.locator('#taskDialog').evaluate(el=>{
   const style=document.documentElement.style,previous=style.getPropertyValue('--tc-dialog-height');
   style.setProperty('--tc-dialog-height','900px');
   const result={height:el.getBoundingClientRect().height,limit:innerHeight-20};
   if(previous)style.setProperty('--tc-dialog-height',previous);else style.removeProperty('--tc-dialog-height');
   return result;
  });
  assert(staleViewport.height<=staleViewport.limit,'Dialog is bounded even when the visual-viewport event has not arrived');
  await page.setViewportSize({width:390,height:800});
  // An overlay keyboard resizes only the visual viewport, not the layout viewport.
  const emulateKeyboard=(height,offsetTop,event)=>page.evaluate(({height,offsetTop,event})=>{
   const viewport=window.visualViewport;
   Object.defineProperties(viewport,{height:{configurable:true,value:height},offsetTop:{configurable:true,value:offsetTop}});
   viewport.dispatchEvent(new Event(event));
   const dialog=document.querySelector('#taskDialog'),{top,bottom}=dialog.getBoundingClientRect();
   const close=document.querySelector('#closeTask').getBoundingClientRect();
   return {top,bottom,closeTop:close.top,closeBottom:close.bottom,scroll:dialog.scrollHeight>dialog.clientHeight,layout:innerHeight};
  },{height,offsetTop,event});
  const keyboard=await emulateKeyboard(290,0,'resize');
  assert(keyboard.layout===800&&keyboard.top>=11&&keyboard.bottom<=279&&keyboard.scroll,'Dialog must fit and scroll above the overlay keyboard: '+JSON.stringify(keyboard));
  await page.screenshot({path:path.join(dir,'dialog-keyboard-mobile.png')});
  const keyboardMoved=await emulateKeyboard(290,64,'scroll');
  assert(keyboardMoved.top>=75&&keyboardMoved.bottom<=343&&keyboardMoved.closeTop>=75&&keyboardMoved.closeBottom<=343,'Dialog and close remain visible when browser pans to the focused field: '+JSON.stringify(keyboardMoved));
  await page.locator('#taskDialog').evaluate(el=>{el.scrollTop=el.scrollHeight});
  const saveButton=await page.locator('#ecWeightsSave').boundingBox();
  assert(saveButton&&saveButton.y>=64&&saveButton.y+saveButton.height<=354,'Save is reachable while the keyboard is open');
  await page.evaluate(()=>{
   const viewport=window.visualViewport;delete viewport.height;delete viewport.offsetTop;
   viewport.dispatchEvent(new Event('resize'));
  });
  assert(await page.locator('html').getAttribute('data-tc-dialog-inset')===null,'Normal alignment resumes after keyboard closes');
  await page.locator('#closeTask').click();await page.setViewportSize({width:1366,height:900});
  const metrics=await page.evaluate(()=>window.qaDialogChecks);
  for(const name of ['gActivityForm','dailyForm','tcTermsForm','ecMarginForm','ecWeightsForm'])assert(metrics.some(m=>m.form===name),'Missing dialog audit for '+name);
  assert.deepEqual(metrics.filter(m=>m.outside>2||m.overflow>2),[],'Observed dialogs must not overflow the viewport horizontally');
  console.log('PASS dialogs: '+new Set(metrics.map(m=>m.form)).size+' forms observed, weight columns visible at 320/390/1366 px, reduced viewport and unchanged global header.');
  await page.evaluate(()=>openPlanningWorks());await page.waitForSelector('#gWorkCalendar');
  await page.locator('#gWorkCalendar').click();
  await page.locator('[name=wcWeek][value="0"]').uncheck();
  await page.locator('[name=wcWeek][value="6"]').uncheck();
  await page.locator('#wcPreview').click();
  assert(await page.locator('#wcSave').isEnabled(),await page.locator('#wcError').textContent());
  if(await page.locator('#wcReason').isVisible())await page.fill('#wcReason','Calendario de prueba');
  await page.locator('#wcSave').click();
  await page.waitForSelector('#wcForm',{state:'detached'});
  // Real pointer input against a Friday bar with a linked successor.
  const referencesBeforeDrag=await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions));
  const dragFixture=await page.evaluate(async()=>{
   const calendar=tcCalendarForWork(G2.work),rows=gHydrate(gRows()),anchor=TCWorkCalendar.next(calendar.anchor,calendar);
   let fri=null;
   for(let i=0;i<60;i++){
    const d=gDay(anchor)+i;
    const working=offset=>TCWorkCalendar.working(gDate(d+offset),calendar);
    if(working(-1)&&working(0)&&!working(1)&&!working(2)&&working(3)&&working(4)){fri=gDate(d);break}
   }
   if(!fri)throw Error('QA fixture needs a working day before a break');
   const start=gDate(gDay(fri)-1),id=crypto.randomUUID(),succ=crypto.randomUUID(),after=TCWorkCalendar.next(gDate(gDay(fri)+1),calendar);
   const item={id,name:'Mover barra QA',start,end:fri,level:1,depends_on:[],weight:0,duration_days:2,activity_status:'pending'};
   rows.push(item,{...item,id:succ,name:'Sucesora de arrastre QA',start:after,end:after,duration_days:1,depends_on:[id],dependency_links:[{id,type:'FS',lag:0}]});
   if(!await gCommit(rows,{reschedule:false}))throw Error(G2.message);
   return {id,succ,start,prior:fri,after,duration:2};
  });
  async function dragTo(pageForDrag,id,delta,edge){
   const bar=pageForDrag.locator('[data-bar="'+id+'"]');
   await bar.waitFor({state:'visible'});
   if(!await bar.evaluate(el=>el.closest('.g-grid-row').classList.contains('is-delete-selected')))await bar.click();
   const target=edge?bar.locator('[data-edge="'+edge+'"]'):bar;
   await target.evaluate(el=>el.scrollIntoView({block:'nearest',inline:'nearest'}));
   const {x,y,width,height}=await target.boundingBox(),step=await pageForDrag.locator('.g-sheet').evaluate(el=>Number(el.dataset.px));
   await pageForDrag.mouse.move(x+width/2,y+height/2);
   await pageForDrag.mouse.down();
   await pageForDrag.mouse.move(x+width/2+delta*step,y+height/2,{steps:5});
   await pageForDrag.mouse.up();
  }
  const draggedDates=()=>page.evaluate(({id,succ})=>{
   const a=gRows().find(r=>r.id===id),b=gRows().find(r=>r.id===succ);
   return {start:a.start,end:a.end,duration:a.duration_days,successor:b.start,lag:TCWorkCalendar.links(b)[0].lag,message:G2.message};
  },dragFixture);
  const waitDate=async(start,end)=>page.waitForFunction(({id,start,end})=>{const row=gRows().find(r=>r.id===id);return row?.start===start&&(!end||row.end===end)&&!G2.busy&&document.querySelector('[data-bar="'+id+'"]')},{id:dragFixture.id,start,end},{timeout:3500});
  await dragTo(page,dragFixture.id,2);
  try{await waitDate(dragFixture.after)}catch(error){throw Error('Dropping on first nonworking day: '+JSON.stringify(await draggedDates()),{cause:error})}
  const moved=await draggedDates();
  assert.equal(moved.duration,dragFixture.duration);
  assert.equal(moved.lag,0,'Successor dependency remains intact');
  assert.equal(moved.successor,await page.evaluate(end=>TCWorkCalendar.next(gDate(gDay(end)+1),tcCalendarForWork(G2.work)),moved.end));
  await dragTo(page,dragFixture.id,-1);
  await waitDate(dragFixture.prior);
  assert.equal((await draggedDates()).duration,2,'Backward drag preserves duration');
  await page.getByLabel('Deshacer',{exact:true}).click();
  await waitDate(dragFixture.after);
  await page.getByLabel('Deshacer',{exact:true}).click();
  await waitDate(dragFixture.start);
  await dragTo(page,dragFixture.id,1,'end');
  await waitDate(dragFixture.start,dragFixture.after);
  await dragTo(page,dragFixture.id,2,'start');
  await waitDate(dragFixture.after,dragFixture.after);
  assert.equal((await draggedDates()).duration,1,'Moving the start edge keeps the end fixed');
  await page.getByLabel('Deshacer',{exact:true}).click();
  await waitDate(dragFixture.start,dragFixture.after);
  await page.getByLabel('Deshacer',{exact:true}).click();
  await waitDate(dragFixture.start,dragFixture.prior);
  assert.equal((await draggedDates()).lag,0);
  assert.equal(await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions)),referencesBeforeDrag,'Dragging preserves approved references');
  console.log('PASS Gantt pointer: nonworking day, duration, linked successor and undo');
  await page.setViewportSize({width:390,height:844});
  const ganttTouch=await page.context().newCDPSession(page);
  await ganttTouch.send('Emulation.setTouchEmulationEnabled',{enabled:true,maxTouchPoints:2});
  const tapOrDrag=(type,points)=>ganttTouch.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y])=>({x,y}))});
  const touchPosition=()=>page.locator('[data-bar="'+dragFixture.id+'"]').evaluate(el=>{
   el.scrollIntoView({block:'center',inline:'center'});
   const r=el.getBoundingClientRect(),x=r.x+r.width/2,y=r.y+r.height/2,hit=document.elementFromPoint(x,y);
   return {x,y,step:Number(document.querySelector('.g-sheet').dataset.px),hit:hit?.closest('[data-bar]')===el&&!hit.closest('[data-edge]')};
  });
  await page.keyboard.press('Escape');
  const toSelect=await touchPosition();
  assert(toSelect.hit,'Touch can hit the center of a short bar: '+JSON.stringify(toSelect));
  await tapOrDrag('touchStart',[[toSelect.x,toSelect.y]]);await tapOrDrag('touchEnd',[]);
  await page.waitForFunction(id=>G2.selected===id,dragFixture.id,{timeout:3500});
  const toMove=await touchPosition();assert(toMove.hit);
  await tapOrDrag('touchStart',[[toMove.x,toMove.y]]);
  for(let n=1;n<=5;n++)await tapOrDrag('touchMove',[[toMove.x+n*toMove.step*2/5,toMove.y]]);
  await tapOrDrag('touchEnd',[]);await waitDate(dragFixture.after);
  assert.equal((await draggedDates()).duration,2,'Mobile touch on the center moves rather than resizing');
  assert.equal((await draggedDates()).lag,0);
  await ganttTouch.detach();
  console.log('PASS Gantt touch at 390 px: tap and move from the center of a short bar, without resizing');

  // Four nonconsecutive days, including Sunday, with an existing report in the same week.
  const fourDayWorkName='Cuatro jornadas no consecutivas QA';
  await page.evaluate(()=>openWorkForm());
  await page.locator('#workName').fill(fourDayWorkName);
  await page.locator('#workSave').click();
  await page.locator('#workForm').waitFor({state:'detached'});
  await page.waitForFunction(name=>NATIVE_WORKS.some(row=>row.name===name),fourDayWorkName);
  const fourDayWork=await page.evaluate(name=>NATIVE_WORKS.find(row=>row.name===name)?.id,fourDayWorkName);
  assert(fourDayWork);
  const dates=['2026-10-19','2026-10-21','2026-10-23','2026-10-25'],occupiedDay='2026-10-20';
  const startFourDayReport=async(day,name)=>{
   await page.evaluate(({work,day})=>editDailyReport(null,work,day),{work:fourDayWork,day});
   await page.locator('#dailyManual').click();
   await page.fill('#daName0',name);
  };
  const fourDayReports=()=>page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work+'&order=report_date.asc'),fourDayWork);
  await page.setViewportSize({width:390,height:844});
  await startFourDayReport(occupiedDay,'Parte anterior QA');
  await page.fill('#daPercent0','5');
  await page.fill('#daNote0','Registro anterior intacto');
  await page.locator('#dailySave').click();
  await page.locator('#dailyForm').waitFor({state:'detached'});
  const [beforeFour]=await fourDayReports();assert.equal(beforeFour.report_date,occupiedDay);
  const dayWindowReads=[],dayWindowRoute=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&url.searchParams.get('work_id')==='eq.'+fourDayWork;
  let releaseDateWindow;
  const waitOnDateWindow=new Promise(resolve=>{releaseDateWindow=resolve});
  await page.route(dayWindowRoute,async route=>{
   const args=new URL(route.request().url()).searchParams;
   dayWindowReads.push({days:args.getAll('report_date'),limit:args.get('limit'),select:args.get('select')});
   if(args.get('select')==='report_date')await waitOnDateWindow;
   await route.continue();
  });
  const fourButton=day=>page.locator('[data-batch-date-button="'+day+'"]');
  const fourField=(day,key)=>page.locator('[data-batch-index="0"][data-batch-date="'+day+'"][data-batch-field="'+key+'"]');
  const startingNote=fourField(dates[3],'observations');
  try{
   await startFourDayReport(dates[3],'Prueba de cuatro jornadas');
   await page.locator('#dailyManual').click();
   await page.fill('#daName1','Replanteo puntual QA');
   await page.locator('#dailyBatch').click();
   await page.locator('#dailyBatchError').filter({hasText:'Comprobando días'}).waitFor();
   assert(await page.locator('#dailyBatchSave').isDisabled());
   await startingNote.fill('Anotación conservada QA');
   await startingNote.evaluate(el=>el.setSelectionRange(10,10));
  }finally{releaseDateWindow()}
  await fourButton(occupiedDay).filter({hasText:'Ya tiene parte'}).waitFor();
  assert.deepEqual(await startingNote.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart]),[true,'Anotación conservada QA',10]);
  await page.keyboard.type('de ');
  assert.equal(await startingNote.inputValue(),'Anotación de conservada QA','Typing continues in the same editor after availability resolves');
  await page.unroute(dayWindowRoute);
  assert.deepEqual(dayWindowReads.map(r=>r.days),[
   ['eq.'+dates[3]],['lt.'+dates[3]],['gte.'+dates[0],'lte.'+dates[3]]
  ]);
  assert.equal(dayWindowReads[1].limit,'1');
  assert.equal(dayWindowReads[2].select,'report_date');
  console.log('PASS new daily report loads only its date, one reusable prior report and the batch window dates.');
  assert(await fourButton(occupiedDay).isDisabled(),'The occupied day cannot enter the new batch');
  assert.match(await fourButton(occupiedDay).innerText(),/Ya tiene parte/);
  for(const day of dates.slice(0,3))await fourButton(day).click();
  assert.deepEqual(await page.locator('[data-batch-date-button][aria-pressed=true]').evaluateAll(buttons=>buttons.map(b=>b.dataset.batchDateButton)),dates);
  const toggleRow=(day,index)=>page.locator(`[data-batch-toggle-date="${day}"][data-batch-toggle-index="${index}"]`);
  const exceptionalNote=day=>page.locator(`[data-batch-date="${day}"][data-batch-index="1"][data-batch-field="observations"]`);
  await exceptionalNote(dates[2]).fill('Solo se ejecutó el viernes');
  await toggleRow(dates[2],1).click({timeout:5000});
  assert.equal(await exceptionalNote(dates[2]).count(),0);
  assert(await toggleRow(dates[2],0).isDisabled(),'A selected day must retain at least one activity');
  await toggleRow(dates[2],1).click();
  assert.equal(await exceptionalNote(dates[2]).inputValue(),'Solo se ejecutó el viernes');
  for(const day of [dates[0],dates[1],dates[3]])await toggleRow(day,1).click();
  assert.equal(await exceptionalNote(dates[2]).inputValue(),'Solo se ejecutó el viernes');
  await page.locator(`[data-batch-add-manual="${dates[0]}"]`).click({timeout:5000});
  const mondayExtra=key=>page.locator(`[data-batch-date="${dates[0]}"][data-batch-index="2"][data-batch-field="${key}"]`);
  assert(await mondayExtra('activity_name').evaluate(el=>document.activeElement===el));
  assert.equal(await mondayExtra('progress_pct').inputValue(),'');
  await mondayExtra('activity_name').fill('  Achique imprevisto QA  ');
  await mondayExtra('observations').fill('Solo el lunes');
  await mondayExtra('workers').fill('2');
  await chooseReportCompanyField(mondayExtra('contractor_id'),anotherCompany.id);
  assert.equal(await page.locator('[data-batch-field="activity_name"]').count(),1);
  for(const [i,day] of dates.entries()){
   assert.equal(await fourField(day,'progress_pct').inputValue(),'','Do not copy an accumulated measurement to every day');
   await fourField(day,'progress_pct').fill(String((i+1)*10));
   await fourField(day,'workers').fill(String(i+1));
   await fourField(day,'observations').fill('Jornada '+(i+1));
  }
  for(const [day,quantity] of [[dates[0],'2.5'],[dates[3],'1.25']]){
   await chooseReportCompanyField(fourField(day,'contractor_id'),companyId);
   await fourField(day,'concept_id').selectOption({label:'Bomba estacionaria QA · h'});
   await fourField(day,'actual_quantity').fill(quantity);
  }
  await chooseReportCompanyField(fourField(dates[1],'contractor_id'),anotherCompany.id);
  const batchLink=company=>page.locator('[data-batch-link-company="'+company+'"]');
  const batchDraftValues=()=>page.locator('#dailyBatchForm').evaluate(form=>({
   dates:[...form.querySelectorAll('[data-batch-date-button][aria-pressed=true]')].map(button=>button.dataset.batchDateButton),
   fields:[...form.querySelectorAll('input,select,textarea')].map(el=>[el.id||el.dataset.batchField,el.value])
  }));
  const valuesBeforeLink=await batchDraftValues();
  assert.equal(await batchLink(companyId).count(),1,'One optional link even when two days use the same company');
  assert.equal(await batchLink(anotherCompany.id).count(),1);
  const batchLinkRoute=assignmentWriteURL;
  let linkWrites=0,linkPayload;
  await page.route(batchLinkRoute,async route=>{
   if(route.request().method()==='POST'){linkWrites++;linkPayload=assignmentInput(route.request())}
   await route.continue();
  });
  try{
   const confirmation=page.locator('#tcGeneralCompanyLink');
   await batchLink(companyId).click();
   await confirmation.getByRole('button',{name:'Volver al lote'}).waitFor();
   await page.keyboard.press('Escape');
   assert.equal(linkWrites,0);
   assert.deepEqual(await batchDraftValues(),valuesBeforeLink);
   await batchLink(companyId).click();
   await confirmation.locator('#tcGeneralLinkSave').click();
   await page.locator('#dailyBatchForm').waitFor();
   assert.equal(linkWrites,1);assert.equal(linkPayload.work_id,fourDayWork);
   assert.equal(linkPayload.contractor_id,companyId);assert.equal(linkPayload.activity_id,null);
   assert.equal(linkPayload.entry_date,null);assert.equal(linkPayload.concept_id,null);
   assert.deepEqual(await batchDraftValues(),valuesBeforeLink,'Keep range, days, notes, measurements, companies, resources and quantities');
   assert.equal(await batchLink(companyId).count(),0);
   assert.equal(await batchLink(anotherCompany.id).count(),1);
   assert.equal(await fourField(dates[0],'contractor_id').locator('option:checked').evaluate(el=>el.parentElement.label),'Empresas vinculadas a esta obra');
  }finally{await page.unroute(batchLinkRoute)}
  assert.deepEqual(await fourDayReports(),[beforeFour],'Draft cannot write any reports');
  await page.locator('#dailyBatchSave').click();
  await page.locator('#dailyBatchForm').waitFor({state:'detached'});
  const allFour=await fourDayReports(),savedFour=allFour.filter(row=>row.batch_id);
  assert.deepEqual(savedFour.map(row=>row.report_date),dates);
  assert.deepEqual(savedFour.map(row=>row.activities.length),[2,1,2,1]);
  assert.deepEqual(savedFour[0].activities.slice(1).map(({activity_id,activity_name,observations,workers,progress_pct})=>[activity_id,activity_name,observations,workers,progress_pct]),[[null,'Achique imprevisto QA','Solo el lunes',2,null]]);
  assert.equal(savedFour[2].activities[1].activity_name,'Replanteo puntual QA');
  assert.equal(savedFour[2].activities[1].observations,'Solo se ejecutó el viernes');
  assert.equal(new Set(savedFour.map(row=>row.batch_id)).size,1);
  assert.deepEqual(allFour.find(row=>row.report_date===occupiedDay),beforeFour);
  const dayFacts=rows=>rows.map(({activities:[a]})=>[a.progress_pct,a.workers,a.observations,a.contractor_id??null,a.concept_unit??null,a.actual_quantity??null]);
  assert.deepEqual(dayFacts(savedFour),[
   [10,0,'Jornada 1',companyId,'h',2.5],
   [20,2,'Jornada 2',anotherCompany.id,null,null],
   [30,3,'Jornada 3',null,null,null],
   [40,0,'Jornada 4',companyId,'h',1.25],
  ]);
  const historyPart=id=>page.locator('[data-report-id="'+id+'"]');
  const mondayNotes=historyPart(savedFour[0].id).locator('.tc-report-observations');
  await mondayNotes.waitFor();
  assert.equal(await mondayNotes.innerText(),'Jornada 1 · Solo el lunes');
  await openJournalFilters(page,'report');
  await page.selectOption('#reportCompany',companyId);
  assert.equal(await mondayNotes.innerText(),'Jornada 1','Hide the other company’s activity notes while filtered');
  await page.selectOption('#reportCompany',anotherCompany.id);
  assert.equal(await mondayNotes.innerText(),'Solo el lunes');
  await page.selectOption('#reportCompany','');
  await historyPart(savedFour[1].id).click();
  await page.locator('#daNote0').fill('Solo se corrige el miércoles');
  await page.locator('#dailySave').click();
  await page.locator('#dailyForm').waitFor({state:'detached'});
  const afterFour=await fourDayReports(),updatedFour=afterFour.find(row=>row.id===savedFour[1].id);
  assert.equal(updatedFour.activities[0].observations,'Solo se corrige el miércoles');
  assert.deepEqual(afterFour.filter(row=>row.id!==updatedFour.id),allFour.filter(row=>row.id!==updatedFour.id),'Other days remain exactly as saved');
  assert.equal(updatedFour.batch_id,savedFour[1].batch_id);
  assert.equal(updatedFour.activities[0].progress_pct,20);
  assert.match(await historyPart(savedFour[3].id).locator('.tc-report-resources').innerText(),/1,25\s*h/);
  await historyPart(updatedFour.id).click();
  assert.equal(await page.locator('#daNote0').inputValue(),'Solo se corrige el miércoles');
  await page.locator('#closeTask').click();
  console.log('PASS four nonconsecutive report days: occupied day excluded, Sunday included, separate resources, targeted edit and history');
  await page.evaluate(()=>openWorkForm());
  await page.fill('#workName','Parte con historial lento QA');
  await page.click('#workSave');
  await page.locator('#workForm').waitFor({state:'detached'});
  await page.waitForFunction(()=>NATIVE_WORKS.some(row=>row.name==='Parte con historial lento QA'));
  const slowWork=await page.evaluate(()=>NATIVE_WORKS.find(row=>row.name==='Parte con historial lento QA').id);
  const slowDate='2026-10-26',nextDate='2026-10-27';
  const slowReports=()=>page.evaluate(work=>readAll('elite_daily_reports','work_id=eq.'+work+'&order=report_date.asc'),slowWork);
  await page.evaluate(({work,day})=>editDailyReport(null,work,day),{work:slowWork,day:slowDate});
  await page.click('#dailyManual');
  await page.fill('#daName0','Trabajo anterior no reutilizado');
  await page.fill('#daNote0','La jornada anterior no cambia');
  await page.click('#dailySave');
  await page.locator('#dailyForm').waitFor({state:'detached'});
  const [slowPrior]=await slowReports();
  const slowRoute=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')
   &&url.searchParams.get('work_id')==='eq.'+slowWork
   &&url.searchParams.get('report_date')==='lt.'+nextDate;
  let releaseSlow,slowReadStarted=false,handledSlow;
  const holdSlow=new Promise(resolve=>{releaseSlow=resolve});
  await page.route(slowRoute,route=>{slowReadStarted=true;handledSlow=holdSlow.then(()=>route.continue());return handledSlow});
  try{
   await page.evaluate(({work,day})=>{void editDailyReport(null,work,day)},{work:slowWork,day:nextDate});
   await page.getByText('No se pudo consultar el parte anterior.',{exact:true}).waitFor({timeout:5500});
   assert(slowReadStarted,'The previous-report lookup did start');
   assert.equal(await page.locator('#dailyCopyLast').count(),0,'Do not offer to copy a report that was not loaded');
   await page.click('#dailyManual');
   await page.fill('#daName0','Trabajo nuevo sin copiar');
   await page.fill('#daNote0','La respuesta tardía no sustituye esta nota');
   const slowResponse=page.waitForResponse(res=>slowRoute(new URL(res.url())));
   releaseSlow();
   assert((await slowResponse).ok());
   assert.equal(await page.locator('#daName0').inputValue(),'Trabajo nuevo sin copiar');
   assert.equal(await page.locator('#daNote0').inputValue(),'La respuesta tardía no sustituye esta nota');
   await page.click('#dailySave');
   await page.locator('#dailyForm').waitFor({state:'detached'});
  }finally{releaseSlow();await handledSlow;await page.unroute(slowRoute)}
  const [unchangedPrior,newSlow]=await slowReports();
  assert.deepEqual(unchangedPrior,slowPrior,'The history is unchanged');
  assert.equal(newSlow.report_date,nextDate);
  assert.equal(newSlow.activities.length,1);
  assert.equal(newSlow.activities[0].activity_name,'Trabajo nuevo sin copiar');
  assert.equal(newSlow.activities[0].progress_pct,null);
  assert.equal((await slowReports()).length,2,'Exactly one new report is saved');
  console.log('PASS optional slow prior report: bounded wait, manual save, no copied measurement and history unchanged');


  // Keep the original account-wide assignment and frozen expense when planning starts later.
  await page.evaluate(id=>openChecklist('providers',id),fourDayWork);
  await page.evaluate(({work,company})=>editWorkContractor(null,company,{workId:work}),{work:fourDayWork,company:companyId});
  assert.equal(await page.locator('#controlActivity').isVisible(),false);
  await page.selectOption('#controlConcept',{label:'Bomba estacionaria QA'});
  await page.fill('#controlQuantity','12');
  await page.locator('#controlQuantity').press('Tab');
  await page.locator('.tc-assignment-incidents').getByText(/^Incidencias detectadas/).waitFor();
  await page.locator('#controlSave').click();
  try{await page.locator('#controlRowForm').waitFor({state:'detached',timeout:7000})}
  catch(error){throw Error('Asignación general: '+await page.locator('#controlFormError').textContent(),{cause:error})}
  const savedResource=()=>page.evaluate(work=>readAll('elite_work_contractors','work_id=eq.'+work),fourDayWork);
  const withResource=await savedResource();
  assert.equal(withResource.length,2,'A general link and a specific resource are distinct');
  const unplannedAssignment=withResource.find(row=>row.concept_id);
  assert.equal(unplannedAssignment.activity_id,null);
  await page.evaluate(work=>tcOpenEconomy(work,'entry'),fourDayWork);
  await page.locator('#ecCompanies').click();
  await page.locator('#ecCompanyList [data-ec-terms="'+unplannedAssignment.id+'"]').click();
  await page.fill('#tcTermsPrice','40.125');
  await page.fill('#tcTermsDate','2026-10-01');
  await page.fill('#tcTermsNote','Tarifa vigente antes de tener Gantt');
  await page.locator('#tcTermsSave').click();
  await page.getByText('Revisiones (1)',{exact:true}).waitFor();
  const beforePlanning=(await savedResource()).find(row=>row.id===unplannedAssignment.id);
  assert.equal(beforePlanning.economic_terms[0].price,40.125);
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();
  await page.getByRole('button',{name:'Volver al ingreso de datos',exact:true}).click();
  await page.locator('#ecReportCosts').click();
  const historicReportRow=page.locator('.tc-report-cost-row').filter({hasText:/19\/10\/2026/});
  await historicReportRow.getByRole('button',{name:'Valorar',exact:true}).click();
  await page.selectOption('#costValueCovered','false');
  await page.locator('#costValueSave').click();
  await historicReportRow.getByRole('button',{name:'Revisar valoración',exact:true}).waitFor();
  const costHistory=()=>page.evaluate(work=>readAll('elite_work_economic_entries','work_id=eq.'+work),fourDayWork);
  const frozenCosts=await costHistory();
  assert.equal(frozenCosts.length,1);
  assert.equal(Number(frozenCosts[0].amount),100.31);
  assert.equal(frozenCosts[0].activity_id,null);
  await page.locator('#closeTask').click();
  await page.evaluate(work=>openPlanning(work),fourDayWork);
  await openSecondary(page,'button[onclick="gNew()"]');
  const newPart='Partida incorporada después del contrato QA';
  await page.fill('#gvName',newPart);
  await page.locator('#gvNewActivity button.dark').click();
  await page.locator('#gvNewActivity').waitFor({state:'detached'});
  await page.waitForFunction(({work,name})=>planOf(work).phases.some(p=>p.name===name),{work:fourDayWork,name:newPart});
  const partId=await page.evaluate(({work,name})=>planOf(work).phases.find(p=>p.name===name).id,{work:fourDayWork,name:newPart});
  await page.evaluate(id=>tcGanttActivityResources(id),partId);
  await page.getByText('Vincular una asignación de la obra',{exact:true}).click();
  await page.locator('[data-gantt-resource="'+beforePlanning.id+'"]').click();
  assert.equal(await page.locator('#controlActivity').inputValue(),partId);
  assert.equal(await page.locator('#controlQuantity').inputValue(),'12');
  await page.locator('.tc-assignment-incidents').getByText(/^Incidencias detectadas/).waitFor();
  await page.locator('#controlSave').click();
  try{await page.locator('#controlRowForm').waitFor({state:'detached',timeout:7000})}
  catch(error){throw Error('Vinculación a partida: '+await page.locator('#controlFormError').textContent(),{cause:error})}
  const afterPlanning=await savedResource();
  assert.equal(afterPlanning.length,2,'Planning does not copy either relationship');
  const plannedResource=afterPlanning.find(row=>row.id===beforePlanning.id);
  assert.equal(plannedResource.activity_id,partId);
  assert.deepEqual(plannedResource.economic_terms,beforePlanning.economic_terms);
  assert.deepEqual(afterPlanning.find(row=>row.id===linkPayload.id),withResource.find(row=>row.id===linkPayload.id),'The general link remains unchanged');
  assert.deepEqual(await costHistory(),frozenCosts,'Linking a planned activity never reclassifies past expenses');
  await page.evaluate(work=>tcOpenEconomy(work,'entry'),fourDayWork);
  await page.locator('#ecReportCosts').click();
  await historicReportRow.getByText(/Asignación vinculada al Gantt/).waitFor();
  assert(await historicReportRow.getByRole('button',{name:'Revisar valoración',exact:true}).isDisabled());
  assert.match(await historicReportRow.innerText(),/100,31/);
  assert.doesNotMatch(await historicReportRow.innerText(),/El parte o la tarifa cambió/);
  assert.deepEqual(await costHistory(),frozenCosts);
  await page.locator('#closeTask').click();
  console.log('PASS contract continuity: Checklist resource is linked once to Gantt, retaining the original tariff and historic valuation');

  // Two real test assignments use different units; do not show a partial total.
  const secondResource=await page.evaluate(async({work,activity})=>{
   const send=(table,body,method='POST',query='')=>eliteRequest('/rest/v1/'+table+query,{method,headers:{Prefer:'return=representation'},body:JSON.stringify(body)});
   const company=crypto.randomUUID(),concept=crypto.randomUUID(),id=crypto.randomUUID();
   await send('elite_contractors',{id:company,name:'Topografía QA sin tarifa',kind:'supplier',capacity:1,catalog:[{id:concept,name:'Replanteo QA',kind:'service',unit:'servicio',active:true}]});
   const [created]=await send('elite_work_contractors',{id,work_id:work,activity_id:activity,contractor_id:company,concept_id:concept,name:'Topografía QA sin tarifa',kind:'supplier',planned_quantity:2});
   return {id,updated_at:created.updated_at};
  },{work:fourDayWork,activity:partId});
  await page.evaluate(async work=>{openPlanning(work);await tcGanttAwaitReferences()},fourDayWork);
  await page.evaluate(id=>tcGanttActivityResources(id),partId);
  await page.locator('[data-gantt-resource="'+secondResource.id+'"]').waitFor();
  assert.equal(await page.locator('[data-gantt-resource-estimate]').count(),0,'An unpriced resource suppresses the incomplete total');
  await page.locator('#closeTask').click();
  await page.evaluate(async row=>{
   await eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+row.id+'&updated_at=eq.'+encodeURIComponent(row.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({economic_terms:[{id:crypto.randomUUID(),mode:'unit',unit:'servicio',price:125,valid_from:'2026-10-01',reference:'',note:'Tarifa de replanteo QA'}]})});
  },secondResource);
  await page.evaluate(id=>tcGanttActivityResources(id),partId);
  const activityCost=page.locator('[data-gantt-resource-estimate]');
  assert.match(await activityCost.innerText({timeout:5000}),/731,50\s*€/);
  assert.equal(await page.locator('[data-gantt-resource]:not(details *)').count(),2);
  assert.equal(await page.locator('details [data-gantt-resource="'+linkPayload.id+'"]').count(),1,'The general link is still available but does not count as a third planned resource');
  assert.deepEqual(await costHistory(),frozenCosts,'A total based on estimates creates no actual cost');
  await page.locator('#closeTask').click();
  await page.evaluate(async({work,id})=>{
   const [row]=await readAll('elite_work_contractors','work_id=eq.'+work+'&id=eq.'+id);
   await eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+id+'&updated_at=eq.'+encodeURIComponent(row.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({economic_terms:[...row.economic_terms,{id:crypto.randomUUID(),mode:'fixed',unit:'contrato',price:9000,valid_from:'2026-10-01',reference:'',note:'Contrato fijo QA vinculado a una sola partida'}]})});
  },{work:fourDayWork,id:secondResource.id});
  await page.evaluate(id=>tcGanttActivityResources(id),partId);
  assert.match(await page.locator('[data-gantt-resource-estimate]').innerText({timeout:5000}),/9481,50|9[.\s]481,50/);
  assert.deepEqual(await costHistory(),frozenCosts,'A fixed planned contract never rewrites accrued costs or the ledger');
  await page.locator('#closeTask').click();
  console.log('PASS unit-resource activity total: fresh scoped resources and tariffs even with stale cache, no incomplete amount and no ledger writes');

  // Use a named calendar from another work without copying its anchor or modifying the source.
  const createCalendarWork=async (name,start)=>{
   await page.evaluate(()=>openWorkForm());
   await page.locator('#workName').fill(name);
   await page.locator('#workStart').fill(start);
   await page.locator('#workSave').click();
   await page.locator('#workForm').waitFor({state:'detached'});
   await page.waitForFunction(n=>NATIVE_WORKS.some(w=>w.name===n),name);
   const id=await page.evaluate(n=>NATIVE_WORKS.find(w=>w.name===n).id,name);
   await page.evaluate(work=>openPlanning(work),id);
   await page.evaluate(()=>tcGanttAwaitReferences());
   return id;
  };
  const createCalendarTask=async (work,name)=>{
   await openSecondary(page,'button[onclick="gNew()"]');
   await page.locator('#gvName').fill(name);
   await page.locator('#gvNewActivity button.dark').click();
   try{await page.locator('#gvNewActivity').waitFor({state:'detached',timeout:8000})}
   catch(error){throw Error('Actividad para comprobar el calendario: '+await page.locator('#gvNewError').textContent(),{cause:error})}
   return page.evaluate(({work,name})=>planOf(work).phases.find(p=>p.name===name),{work,name});
  };
  const planFromDB=id=>page.evaluate(async work=>(await readAll('elite_work_plans','work_id=eq.'+work))[0],id);
  const applyCalendar=async()=>{
   await page.locator('#wcPreview').click();
   assert(await page.locator('#wcSave').isEnabled(),await page.locator('#wcError').textContent());
   await page.locator('#wcSave').click();
   try{await page.locator('#wcForm').waitFor({state:'detached',timeout:8000})}
   catch(error){throw Error('Calendario no confirmado: '+await page.locator('#wcError').textContent(),{cause:error})}
  };
  const calendarSource=await createCalendarWork('Obra fuente de calendario QA','2026-11-02');
  await createCalendarTask(calendarSource,'Inicio de la obra fuente QA');
  const initialSourceCalendarPlan=await planFromDB(calendarSource);
  await page.locator('#gWorkCalendar').click();
  const reuseCalendarName='Jornada con sábado excepcional QA';
  await page.locator('#wcCalendarName').fill(reuseCalendarName);
  await page.locator('#wcSaveName').click();
  await page.getByText('Nombre del calendario guardado. Las fechas no han cambiado.',{exact:true}).waitFor();
  assert.deepEqual(await planFromDB(calendarSource),initialSourceCalendarPlan,'Naming a calendar never reschedules its plan');
  const exceptionsForReuse=[['2026-11-07','Sábado de montaje QA',true],['2026-11-09','Cierre local QA',false]];
  for(const [date,name,isWorking] of exceptionsForReuse){
   await page.locator('[data-wc-day="'+date+'"]').click();
   await page.locator('#wcName').fill(name);
   await page.locator('#wcWorking').selectOption(String(isWorking));
   await page.locator('#wcAdd').click();
   assert.equal(await page.locator('[data-wc-day="'+date+'"]').getAttribute('data-working'),String(isWorking));
  }
  await applyCalendar();
  const sourceForReuse=await planFromDB(calendarSource);
  assert.equal(sourceForReuse.working_calendar.anchor,'2026-11-02');
  assert.deepEqual(sourceForReuse.working_calendar.local_exceptions.map(e=>[e.date,e.name,e.working]),exceptionsForReuse);
  const calendarTarget=await createCalendarWork('Obra que reutiliza calendario QA','2026-11-06');
  const targetFirst=await createCalendarTask(calendarTarget,'Trabajo del viernes QA');
  await page.locator('#gWorkCalendar').click();
  assert.equal(await page.locator('#wcAnchor').inputValue(),'2026-11-06');
  await applyCalendar();
  const targetSecond=await createCalendarTask(calendarTarget,'Trabajo sucesor QA');
  assert.equal(targetFirst.start,'2026-11-06');assert.equal(targetSecond.start,'2026-11-09');
  assert.deepEqual(targetSecond.depends_on,[targetFirst.id]);
  const beforeReuse=await planFromDB(calendarTarget);
  const chooseCalendar=async()=>{
   await page.locator('#gWorkCalendar').click();
   await page.locator('#wcReuse').selectOption({label:reuseCalendarName});
   assert.equal(await page.locator('#wcAnchor').inputValue(),'2026-11-06','Reusing working days does not copy the other work’s anchor');
   assert(await page.locator('#wcSave').isDisabled(),'A copied calendar must be reviewed before saving');
  };
  await chooseCalendar();
  await page.locator('#wcPreview').click();
  assert.match(await page.locator('#wcImpact').innerText(),/2026-11-09[\s\S]*2026-11-07/);
  assert.deepEqual(await planFromDB(calendarTarget),beforeReuse);
  await page.locator('#closeTask').click();
  assert.deepEqual(await planFromDB(calendarTarget),beforeReuse,'Opening and cancelling the preview never writes');
  await chooseCalendar();
  await applyCalendar();
  const reused=await planFromDB(calendarTarget),updatedSecond=reused.phases.find(p=>p.id===targetSecond.id);
  assert.equal(reused.working_calendar.anchor,'2026-11-06');
  assert.deepEqual(reused.working_calendar.local_exceptions,sourceForReuse.working_calendar.local_exceptions);
  assert.equal(reused.revision,beforeReuse.revision+1);
  assert.deepEqual(updatedSecond.depends_on,[targetFirst.id]);
  assert.equal(updatedSecond.start,'2026-11-07');
  assert.equal(updatedSecond.task_id,targetSecond.task_id);
  const syncedCalendarTask=await page.evaluate(async task=>(await readAll('elite_tasks','id=eq.'+task))[0],updatedSecond.task_id);
  assert.equal(await page.evaluate(task=>madridDay(task.start_at),syncedCalendarTask),'2026-11-07');
  assert.deepEqual(await planFromDB(calendarSource),sourceForReuse,'The named source calendar and its Gantt remain identical');
  console.log('PASS named calendar reuse: preview/cancel, local exceptions, target anchor, successor and linked task, source untouched');

  // The Gantt compares approved versions by stable activity ID, not name or latest draft.
  const views=await page.locator('#gvKind option').evaluateAll(options=>options.map(o=>o.value));
  assert.deepEqual(views,['updated','contractual','planned']);
  const comparisonRevision=async(title,renamed)=>{
   await page.locator('#gvNew').click();
   await page.selectOption('#gvSource','updated');
   await page.fill('#gvTitle',title);
   await page.fill('#gvScope','Alcance de prueba de versiones');
   await page.fill('#gvReason','Caso de prueba de comparación');
   await page.locator('#gvRevision button.dark').click();
   await page.locator('#gvRevision').waitFor({state:'detached'});
   if(renamed){
    await page.evaluate(id=>gEdit(id),targetFirst.id);
    await page.fill('#gaName',renamed);
    await page.locator('#gActivityForm button.dark').click();
    await page.locator('#gActivityForm').waitFor({state:'detached'});
   }
  };
  await page.selectOption('#gvKind','contractual');
  await comparisonRevision('Contrato original QA');await approve();
  await comparisonRevision('Contrato primera revisión QA');await approve();
  await comparisonRevision('Contrato vigente QA','Nombre revisado en contrato QA');await approve();
  await comparisonRevision('Contrato aún pendiente QA');
  await page.selectOption('#gvKind','planned');
  await comparisonRevision('Plan interno inicial QA');await approve();
  await comparisonRevision('Plan interno aprobado QA');await approve();
  const protectedRevisions=(await planFromDB(calendarTarget)).reference_versions;
  const approved=(kind,version)=>protectedRevisions.find(r=>r.kind===kind&&r.version===version&&r.status==='approved');
  const contractV0=approved('contractual',0),contractV2=approved('contractual',2),internalV1=approved('planned',1);
  const contractDraft=protectedRevisions.find(r=>r.kind==='contractual'&&r.version===3&&r.status==='draft');
  assert(contractV0&&contractV2&&internalV1&&contractDraft,'All expected revision identities exist');
  assert.equal(contractV2.phases.find(p=>p.id===targetFirst.id).name,'Nombre revisado en contrato QA');
  await page.selectOption('#gvKind','updated');
  await createCalendarTask(calendarTarget,'Trabajo del viernes QA');
  const currentVersions=await planFromDB(calendarTarget),newNamesake=currentVersions.phases.find(p=>p.name===targetFirst.name&&p.id!==targetFirst.id);
  assert(newNamesake,'A new activity deliberately shares the original display name');
  const rowOf=id=>page.locator('.g-grid-row[data-row="'+id+'"]');
  const originalWithReferences=rowOf(targetFirst.id);
  const labelOf=kind=>originalWithReferences.locator('.gv-'+kind).getAttribute('title');
  assert.match(await labelOf('contractual'),/Contractual V2 · Aprobada/);
  assert.match(await labelOf('planned'),/Planificación V1 · Aprobada/);
  assert.equal(await rowOf(newNamesake.id).locator('.gv-reference').count(),0,'Do not invent a correspondence from the name alone');
  await page.locator('.gv-reference-menu summary').click();
  const contractChoice=page.locator('[data-gv-reference="contractual"]');
  await contractChoice.selectOption(contractV0.id);
  assert.match(await labelOf('contractual'),/Contractual V0 · Aprobada/);
  await contractChoice.selectOption(contractDraft.id);
  assert.match(await labelOf('contractual'),/Contractual V3 · Borrador/);
  await page.locator('[data-gv-toggle="planned"]').click();
  assert.equal(await originalWithReferences.locator('.gv-planned').count(),0);
  await page.locator('.gv-reference-menu summary').click();
  assert.match(await labelOf('contractual'),/Contractual V3 · Borrador/);
  assert.equal(await originalWithReferences.locator('.gv-planned').count(),0);
  await page.locator('.gv-reference-menu summary').click();
  await page.locator('#gvCloseCompare').click();
  assert.equal(await originalWithReferences.locator('.gv-reference').count(),0);
  await page.locator('#gPrintButton').click();
  await page.locator('#gpForm > button.light').click();
  const [referencePrint]=await Promise.all([page.waitForEvent('download'),page.locator('#gpDownload').click()]);
  const comparisonPDF=fs.readFileSync(await referencePrint.path(),'latin1');
  assert(comparisonPDF.includes('/Count 1')&&!comparisonPDF.includes('contractual V2')&&!comparisonPDF.includes('planificada V1'));
  assert(!comparisonPDF.includes('contractual V3'));
  await page.locator('#closeTask').click();
  assert.deepEqual(await planFromDB(calendarTarget),currentVersions,'Comparison and PDF never rewrite saved versions or activities');
  assert.deepEqual(currentVersions.reference_versions,protectedRevisions,'New operational activity does not modify any version');
  console.log('PASS three Gantt planning views: V2/V1, explicit draft, same-name activity with no reference and A3 export');

  // The contextual delete leaves files alone and runs on a disposable test work.
  const deleteName='Obra desechable de prueba QA';
  await page.evaluate(()=>openWorkForm());
  await page.locator('#workName').fill(deleteName);
  await page.locator('#workSale').fill('42000');
  await page.locator('#workSave').click();
  await page.locator('#workForm').waitFor({state:'detached'});
  await page.waitForFunction(name=>NATIVE_WORKS.some(row=>row.name===name),deleteName);
  const disposable=await page.evaluate(name=>NATIVE_WORKS.find(row=>row.name===name),deleteName);
  assert(disposable?.id);
  await page.evaluate(id=>tcOpenEconomy(id),disposable.id);
  await page.locator('#ecEntryToggle').click();
  const storageRoute='**/storage/v1/object/list/elite-work-files',deleteRoute='**/rest/v1/rpc/elite_delete_work';
  let attached=true,deleteWrites=0,listReads=0;
  await page.route(storageRoute,route=>{
   listReads++;
   assert(route.request().postDataJSON().prefix.endsWith('/'+disposable.id));
   return route.fulfill({json:attached?[{id:'legacy-file-qa',name:'safety-record-test.pdf'}]:[]});
  });
  await page.route(deleteRoute,async route=>{
   assert.deepEqual(route.request().postDataJSON(),{target_work:disposable.id,expected_updated_at:disposable.updated_at});
   const result=await route.fetch();
   assert(result.ok(),'Disposable test deletion reached the isolated database: '+await result.text());
   deleteWrites++;return route.abort('failed');
  });
  try{
   await page.getByRole('button',{name:'Eliminar obra',exact:true}).click();
   await page.locator('#deleteWorkName').fill('Nombre incorrecto');
   await page.getByRole('button',{name:'Eliminar definitivamente',exact:true}).click();
   assert.equal(await page.locator('#deleteWorkStatus').innerText(),'El nombre no coincide.');
   assert.equal(listReads,0);assert.equal(deleteWrites,0);
   await page.locator('#deleteWorkName').fill(deleteName);
   await page.getByRole('button',{name:'Eliminar definitivamente',exact:true}).click();
   await page.locator('#deleteWorkStatus').filter({hasText:'No se borró nada'}).waitFor();
   assert.equal(listReads,1);assert.equal(deleteWrites,0);
   assert.equal(await page.evaluate(async id=>(await readAll('elite_works','id=eq.'+id)).length,disposable.id),1);
   attached=false;
   await page.getByRole('button',{name:'Eliminar definitivamente',exact:true}).click();
   await page.locator('#deleteWorkForm').waitFor({state:'detached'});
   await page.waitForFunction(()=>document.querySelector('#sync')?.textContent==='Obra eliminada.');
   assert.equal(deleteWrites,1,'Recovery after a lost response must not send another deletion');
   assert.deepEqual(await page.evaluate(async id=>({
    work:await readAll('elite_works','id=eq.'+id),sale:await readAll('elite_work_economic_entries','work_id=eq.'+id)
   }),disposable.id),{work:[],sale:[]});
  }finally{await page.unroute(storageRoute);await page.unroute(deleteRoute);}

  // Real file picker/download UI, with precisely scoped fictitious backend replies.
  // The actual SQL round trip and rollback remain covered by test-restore-v4.cjs.
  const backupPage=await browser.newPage({viewport:{width:390,height:844},locale:'es-ES',timezoneId:'Europe/Madrid'});
  const backupErrors=[];backupPage.on('pageerror',error=>backupErrors.push(error.message));
  let restoreText='',restorePrompts=0;
  backupPage.on('dialog',async dialog=>{
   if(dialog.type()==='prompt'&&dialog.message().startsWith('Para recuperar la copia,')){restorePrompts++;await dialog.accept(restoreText);}
   else await dialog.accept();
  });
  await backupPage.goto('http://127.0.0.1:'+port);
  await backupPage.waitForFunction(()=>window.qaState&&qaState().plans>0);
  const backupFixture=await backupPage.evaluate(()=>{
   const owner=session.user.id,id='99999999-9999-4999-8999-999999999991';
   const tables=Object.fromEntries(TCBackupV4.sources.map(([name])=>[name,[]]));
   const second='99999999-9999-4999-8999-999999999992';
   tables.elite_works=[{id,name:'Cimentación de prueba âé',user_id:owner},{id:second,name:'Segunda obra de prueba QA',user_id:owner}];
   tables.elite_daily_reports=[{id:'99999999-9999-4999-8999-999999999993',work_id:id,user_id:owner,report_date:'2026-11-29'}];
   tables.elite_tasks=[{id:'99999999-9999-4999-8999-999999999994',work_id:second,user_id:owner,title:'Tarea QA'}];
   return {tables,owner_id:owner,exported_at:'2026-12-05T12:00:00Z',counts:Object.fromEntries(Object.entries(tables).map(([name,rows])=>[name,rows.length]))};
  });
  const backupRoute=url=>url.pathname.startsWith('/rest/v1/')&&(
   url.pathname.endsWith('/tc_export_owner_v4')||url.pathname.endsWith('/tc_restore_empty_owner_v4')||
   url.searchParams.get('select')==='user_id'&&url.searchParams.get('limit')==='1'&&url.searchParams.get('user_id')==='eq.'+backupFixture.owner_id
  );
  let destinationOccupied=true,recoveryRequests=0,expectedArchive=null;
  const recoveryReads=new Set();
  await backupPage.route(backupRoute,async route=>{
   const url=new URL(route.request().url()),name=url.pathname.split('/').at(-1);
   if(name==='tc_export_owner_v4')return route.fulfill({json:backupFixture});
   if(name==='tc_restore_empty_owner_v4'){
    recoveryRequests++;assert.deepEqual(route.request().postDataJSON().archive,expectedArchive);
    return route.fulfill({json:{restored:true,owner_id:backupFixture.owner_id,records:4,tables:23}});
   }
   recoveryReads.add(name);
   return route.fulfill({json:destinationOccupied&&name==='elite_works'?[{user_id:backupFixture.owner_id}]:[]});
  });
  try{
   await backupPage.getByRole('button',{name:'Ajustes',exact:true}).click();
   await backupPage.evaluate(()=>{
    // This fixture checks the legacy V4 client. V5 has a separate browser suite.
    window.TC_CERTIFICATION_DRAFT=false;
    localStorage.setItem(TCAuth.storageKey,JSON.stringify(session));
    Object.defineProperty(navigator,'canShare',{configurable:true,value:({files})=>files.length===1&&files[0].type==='application/json'});
    Object.defineProperty(navigator,'share',{configurable:true,value:async({files})=>{window.qaSharedBackup={name:files[0].name,content:await files[0].text()}}});
   });
   const downloading=backupPage.waitForEvent('download');
   await backupPage.getByRole('button',{name:'Guardar copia',exact:true}).click();
   const download=await downloading,localFile=path.join(dir,download.suggestedFilename());
   await download.saveAs(localFile);
   const rawBackup=fs.readFileSync(localFile,'utf8');
   expectedArchive=JSON.parse(rawBackup);
   assert.equal(expectedArchive.version,4);
   assert.equal(expectedArchive.owner_id,backupFixture.owner_id);
   assert.deepEqual(expectedArchive.tables,backupFixture.tables);
   await backupPage.getByRole('button',{name:'Guardar o compartir esta copia',exact:true}).click();
   await backupPage.waitForFunction(()=>window.qaSharedBackup);
   assert.deepEqual(await backupPage.evaluate(()=>window.qaSharedBackup),{name:download.suggestedFilename(),content:rawBackup});
   const status=async expected=>backupPage.waitForFunction(needle=>document.querySelector('#sync')?.textContent.includes(needle),expected);
   const choose=async name=>{
    const selecting=backupPage.waitForEvent('filechooser');
    await backupPage.getByRole('button',{name,exact:true}).click();
    const chooser=await selecting;
    const input=chooser.element();assert(await input.isEnabled(),'The previous file action has finished');
    await chooser.setFiles(localFile);
    await backupPage.waitForFunction(el=>!el.disabled&&!el.value,input);

   };
   const verificationRequests=[];
   const duringVerification=request=>{if(new URL(request.url()).pathname.startsWith('/rest/v1/'))verificationRequests.push(request.url())};
   backupPage.on('request',duringVerification);
   await choose('Recuperar copia');await status('Huella SHA-256 correcta');
   const scope=backupPage.getByRole('combobox',{name:'Ver obra en la copia'});
   const preview=backupPage.locator('#tcBackupWorks > p[role=status]').first();
   await scope.selectOption({label:'Cimentación de prueba âé'});
   assert.equal(await preview.innerText(),'Partes: 1. No se ha restaurado ningún dato.');
   const individual=backupPage.waitForEvent('download');
   await backupPage.getByRole('button',{name:'Descargar datos de esta obra',exact:true}).click();
   const workCopy=JSON.parse(fs.readFileSync(await (await individual).path(),'utf8'));
   assert.equal(workCopy.format,'tu-controlas-obra-consulta');assert.equal(workCopy.restoration_supported,false);
   assert.deepEqual(workCopy.tables.elite_works,[backupFixture.tables.elite_works[0]]);
   assert.deepEqual(workCopy.tables.elite_daily_reports,backupFixture.tables.elite_daily_reports);
   assert.deepEqual(workCopy.tables.elite_tasks,[]);
   assert.equal(workCopy.source_sha256,expectedArchive.integrity.sha256);
   await status('No se pueden restaurar desde ese archivo');
   await scope.selectOption({label:'Segunda obra de prueba QA'});
   assert.equal(await preview.innerText(),'Tareas: 1. No se ha restaurado ningún dato.');
   assert.equal(recoveryReads.size,0,'Checking one work does not read the destination');
   assert.equal(recoveryRequests,0,'Checking one work cannot restore');
   backupPage.off('request',duringVerification);
   assert.deepEqual(verificationRequests,[],'Verifying and viewing a work never sends the file or reads Supabase');
   const restoreAll=backupPage.getByRole('button',{name:'Recuperar todos mis datos',exact:true});
   await restoreAll.click();await status('ya contiene datos');
   assert.equal(recoveryReads.size,23);
   assert.equal(recoveryRequests,0);assert.equal(restorePrompts,0);
   destinationOccupied=false;
   assert.equal(recoveryRequests,0);
   restoreText='CANCELAR';
   await restoreAll.click();await status('Recuperación cancelada');
   assert.equal(recoveryRequests,0);assert.equal(restorePrompts,1);
   restoreText='RESTAURAR';
   await restoreAll.click();await status('Recuperación confirmada: 4 registros de 23 tablas');
   assert.equal(recoveryRequests,1);assert.equal(restorePrompts,2);
  }finally{await backupPage.close();}
  assert.deepEqual(backupErrors,[]);
  console.log('PASS backup browser: V4 download/share identical bytes, file chooser, verification, nonempty/simulation/cancel without writes, confirmed RPC mock.');

  const historicalPage=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await historicalPage.goto('http://127.0.0.1:'+port);
   await historicalPage.waitForFunction(()=>window.qaState&&qaState().plans>0);
   const historical=await historicalPage.evaluate(async()=>{
    const work=NATIVE_WORKS.find(row=>row.name==='Sin planificación QA'),id=crypto.randomUUID();
    await eliteRequest('/rest/v1/elite_daily_reports',{method:'POST',body:JSON.stringify({id,work_id:work.id,report_date:'2020-04-20',notes:'Cimentación antigua QA. '+'Detalle de registro anterior y referencia https://example.invalid/archivo-antiguo '.repeat(5)+' FINAL-QA',progress_pct:0,labor:[{name:'Ferrallistas anteriores QA',quantity:2,duration:7.5,unit:'hour',admin:false},{name:'Mano de obra',quantity:3,duration:1,unit:'day',admin:false}],machines:[{name:'Grúa oruga anterior QA',quantity:1,duration:1,unit:'day'}],incidents:[]})});
    return (await readAll('elite_daily_reports','id=eq.'+id))[0];
   });
   assert.equal(historical.format_version,1);
   await historicalPage.getByRole('button',{name:'Partes e incidencias',exact:true}).click();
   await historicalPage.locator('#reportSearch').fill('grua oruga anterior');
   const row=historicalPage.locator('[data-report-id="'+historical.id+'"]');
   await row.waitFor();
   const note=row.locator('.tc-report-observations');
   await note.waitFor({timeout:5000});
   assert.equal(await note.textContent(),historical.notes.replace(/\s+/g,' '));
   assert(await note.evaluate(el=>el.clientHeight<el.scrollHeight),'Long notes fit in the two-line preview');
   await row.click();
   await historicalPage.locator('.tc-daily-legacy summary').click();
   assert.match(await historicalPage.locator('.tc-daily-legacy').innerText(),/FINAL-QA/);
   await historicalPage.locator('#closeTask').click();
   const text=await row.locator('.tc-report-resources').innerText();
   assert(text.includes('2 operarios × 7,5 h · Ferrallistas anteriores QA (registro anterior)'));
   assert(text.includes('1 máquina × 1 día · Grúa oruga anterior QA (registro anterior)'));
   assert(text.includes('3 jornales (registro anterior)'));
   assert(!text.includes('Mano de obra'));
   const legacySheet=await exportedXlsx(historicalPage,'#reportExport','#reportExportXlsx');
   assert(legacySheet.some(row=>row[7]==='Ferrallistas anteriores QA'&&row[8]===2&&row[9]==='operario'&&row[10]==='Registro anterior · 7,5 h por operario'));
   assert(legacySheet.some(row=>row[7]==='Grúa oruga anterior QA'&&row[8]===1&&row[9]==='máquina'&&row[10]==='Registro anterior · 1 día por máquina'));
   assert(JSON.stringify(legacySheet).includes('Cimentación antigua QA'));
   assert.equal(legacySheet.length,5,'General row and separate resource rows');
   assert.deepEqual(await historicalPage.evaluate(async id=>(await readAll('elite_daily_reports','id=eq.'+id))[0],historical.id),historical);
   console.log('PASS previous-format reports: legacy labor, equipment, units and duration visible and exported, unchanged in PostgreSQL.');
   await historicalPage.evaluate(async work=>{
    await eliteRequest('/rest/v1/elite_daily_reports',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),work_id:work,report_date:'2020-04-22',notes:'Medición global QA',progress_pct:45,labor:[],machines:[],incidents:[]})});
   },historical.work_id);
   let projectedReads=0,releaseLedger;
   const projected=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&url.searchParams.get('select')==='id,user_id,work_id,report_date,progress_pct';
   const ledger=url=>url.pathname.endsWith('/rest/v1/elite_work_economic_entries')&&url.searchParams.get('work_id')==='eq.'+historical.work_id;
   const gate=new Promise(done=>releaseLedger=done);
   await historicalPage.route(projected,async route=>{
    projectedReads++;const q=new URL(route.request().url()).searchParams;
    assert.equal(q.get('work_id'),'eq.'+historical.work_id);
    assert.equal(q.get('progress_pct'),'not.is.null');
    assert.match(q.get('report_date'),/^lte\.\d{4}-\d{2}-\d{2}$/);
    return route.continue();
   });
   await historicalPage.route(ledger,async route=>{await gate;return route.continue()});
   try{
    await historicalPage.evaluate(work=>{window.qaHistoryAdvance=tcOpenEconomy(work)},historical.work_id);
    const physical=historicalPage.locator('.ec-progress');
    await physical.getByText('2 mediciones de partes',{exact:false}).waitFor();
    assert.equal((await physical.locator('dd').first().innerText()).replace(/\s/g,''),'45%');
    await physical.getByRole('img',{name:'Curva de avance real de la obra'}).waitFor();
    assert.equal(await physical.locator('path[data-series="planned"],path[data-series="cpi"]').count(),0);
    assert(await historicalPage.locator('[data-ec-costs-loading]').isVisible(),'Economic ledger must not block measured physical history');
   }finally{releaseLedger();await historicalPage.unroute(ledger)}
   await historicalPage.evaluate(()=>window.qaHistoryAdvance);
   await historicalPage.evaluate(()=>{
    const planned=NATIVE_WORKS.find(w=>!w.archived_at&&planOf(w.id)?.phases.some(p=>!p.is_group&&!p.milestone));
    if(!planned)throw Error('Missing work with Gantt in isolated QA');
    return tcOpenEconomy(planned.id);
   });
   assert.equal(projectedReads,1,'A work with Gantt never requests old aggregate progress');
   await historicalPage.unroute(projected);
   await historicalPage.evaluate(()=>openFollowup());
   console.log('PASS aggregate physical history: confirmed 0 and 45 percent without Gantt, costs do not block and planned work stays independent.');
   await historicalPage.evaluate(()=>openWorkForm());
   await historicalPage.locator('#workName').fill('Tendencia física sin Gantt QA');
   await historicalPage.selectOption('#workState','execution');
   await historicalPage.locator('#workSave').click();await historicalPage.locator('#workForm').waitFor({state:'detached'});
   await historicalPage.waitForFunction(()=>NATIVE_WORKS.some(row=>row.name==='Tendencia física sin Gantt QA'));
   const {work,finish}=await historicalPage.evaluate(async()=>{
    const work=NATIVE_WORKS.find(row=>row.name==='Tendencia física sin Gantt QA').id;
    const today=TCWorkCalendar.day(planningToday()),date=offset=>TCWorkCalendar.date(today+offset);
    const reports=[[-5,50],[-3,60],[-1,75]];
    for(const [offset,percent] of reports)await eliteRequest('/rest/v1/elite_daily_reports',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),work_id:work,report_date:date(offset),notes:'Avance reciente QA',progress_pct:percent,labor:[],machines:[],incidents:[]})});
    return {work,finish:date(3)};
   });
   await historicalPage.evaluate(id=>tcOpenEconomy(id),work);
   const wholeCurve=historicalPage.locator('.ec-progress');
   await wholeCurve.getByText('3 mediciones de partes',{exact:false}).waitFor();
   assert.equal((await wholeCurve.locator('dd').first().innerText()).replace(/\s/g,''),'75%');
   const actualPath=wholeCurve.locator('path[data-series="recorded"]');
   assert.match(await actualPath.getAttribute('d'),/ C/);
   assert.equal(await wholeCurve.locator('path[data-series="cpi"]').getAttribute('stroke-dasharray'),'5 5');
   assert.equal(await wholeCurve.locator('path[data-series="planned"],circle').count(),0);
   assert.equal(await historicalPage.locator('.ec-cost path[data-series="cpi"]').count(),0);
   await wholeCurve.getByText('Fin estimado al 100 %: '+await historicalPage.evaluate(date=>workDateLabel(date),finish),{exact:true}).waitFor();
   console.log('PASS physical projection without Gantt: 75% measured remains separate from estimated finish. No cost or planned series invented.');
   const portfolioRequest=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&url.searchParams.get('work_id')?.startsWith('in.');
   const seenPortfolio=[];let failPortfolio=true;
   const ownerId=await historicalPage.evaluate(()=>session.user.id);
   await historicalPage.route(portfolioRequest,route=>{
    const params=new URL(route.request().url()).searchParams;
    if(!params.get('work_id')?.includes(work))return route.continue();
    seenPortfolio.push(Object.fromEntries(params));
    if(failPortfolio)return route.fulfill({status:503,json:{message:'Interrupción QA'}});
    return route.continue();
   });
   await historicalPage.evaluate(()=>openWorkPortfolio());
   const listed=historicalPage.locator('[data-portfolio-progress="'+work+'"]');
   await listed.getByText('Medición pendiente de cargar',{exact:true}).waitFor();
   assert.equal(await listed.locator('progress').count(),0);
   const listedName=await historicalPage.evaluate(id=>NATIVE_WORKS.find(w=>w.id===id).name,work);
   await historicalPage.locator('#portfolioQuery').fill(listedName);
   const retryReadings=historicalPage.getByRole('button',{name:'Reintentar mediciones',exact:true});
   assert.equal(await retryReadings.count(),1,'A failed measurement can be retried on the current work list');
   let repeatedPrices=0;
   const priceEndpoint=url=>url.pathname.endsWith('/rest/v1/elite_work_economic_entries')&&url.searchParams.get('kind')==='eq.contract';
   await historicalPage.route(priceEndpoint,route=>{repeatedPrices++;return route.continue()});
   failPortfolio=false;
   await retryReadings.click();
   await retryReadings.waitFor({state:'hidden'});
   assert.equal(await historicalPage.locator('#portfolioQuery').inputValue(),listedName,'Retry keeps the current search');
   assert.equal(repeatedPrices,0,'Retrying measurements does not reload prices');
   await historicalPage.unroute(priceEndpoint);
   await listed.getByText('75 %',{exact:true}).waitFor();
   assert.equal(await listed.locator('progress').getAttribute('value'),'75');
   assert.equal(seenPortfolio.length,2);
   assert.equal(seenPortfolio[1].user_id,'eq.'+ownerId);
   assert.equal(seenPortfolio[1].select,'id,user_id,work_id,report_date,progress_pct');
   assert.equal(seenPortfolio[1].progress_pct,'not.is.null');
   await historicalPage.unroute(portfolioRequest);
   await listed.click();
   await wholeCurve.getByText('3 mediciones de partes',{exact:false}).waitFor();
   assert.equal((await wholeCurve.locator('dd').first().innerText()).replace(/\s/g,''),'75%');
   console.log('PASS portfolio measured progress without Gantt matches Control de Avance, with scoped query and no false zero after a failure.');
   const dailyDay=await historicalPage.evaluate(()=>planningToday());
   const targetPlan=url=>url.pathname.endsWith('/rest/v1/elite_work_plans')&&url.searchParams.get('work_id')==='eq.'+work;
   const milestone={id:'hito-qa',name:'Entrega de obra QA',start:dailyDay,end:dailyDay,milestone:true,weight:0};
   const task={id:'tarea-qa',name:'Instalación QA',start:dailyDay,end:dailyDay,weight:100};
   let phases=[milestone];
   await historicalPage.route(targetPlan,route=>route.fulfill({json:[{work_id:work,revision:0,phases}]}));
   try{
    await historicalPage.evaluate(id=>editDailyReport(null,id,planningToday()),work);
    await historicalPage.locator('#dailyForm').waitFor();
    assert.equal(await historicalPage.locator('.tc-daily-activity').count(),0);
    assert.equal(await historicalPage.locator('#dailyActivity').count(),0);
    assert(await historicalPage.locator('#dailySave').isDisabled());
    await historicalPage.locator('#closeTask').click();
    phases=[milestone,task];
    await historicalPage.evaluate(id=>editDailyReport(null,id,planningToday()),work);
    await historicalPage.locator('#dailyForm').waitFor();
    assert.deepEqual(await historicalPage.locator('.tc-daily-activity h3').allInnerTexts(),[task.name]);
    assert.equal(await historicalPage.locator('#dailyActivity').count(),0);
    assert(await historicalPage.locator('#dailySave').isEnabled());
    await historicalPage.locator('#closeTask').click();
    assert.equal((await historicalPage.evaluate(id=>readAll('elite_daily_reports','work_id=eq.'+id),work)).length,3);
   }finally{await historicalPage.unroute(targetPlan)}
   console.log('PASS daily reports: a schedule milestone is not work, alone or with a genuine activity, and opening does not record execution.');



   const dateAt=i=>new Date(Date.parse('2026-01-01T00:00:00Z')+i*86400000).toISOString().slice(0,10);
   const archive=Array.from({length:124},(_,i)=>({id:'synthetic-'+(i+1),work_id:historical.work_id,user_id:historical.user_id,report_date:dateAt(i),notes:'Jornada ficticia '+(i+1),activities:[]}));
   archive.push(historical);
   await historicalPage.route(url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&!url.searchParams.has('id'),route=>route.fulfill({json:archive}));
   await historicalPage.evaluate(()=>openFollowup());
   const search=historicalPage.locator('#reportSearch'),rows=historicalPage.locator('[data-report-id]'),info=historicalPage.locator('#followError'),pager=historicalPage.locator('#reportPages');
   await search.fill('');
   assert.equal(await rows.count(),50);
   assert.equal(await info.innerText(),'1–50 de 125 partes');
   await pager.getByRole('button',{name:'Siguientes'}).click();
   assert.equal(await rows.count(),50);
   assert.equal(await info.innerText(),'51–100 de 125 partes');
   await pager.getByRole('button',{name:'Siguientes'}).click();
   assert.equal(await rows.count(),25);
   assert.equal(await info.innerText(),'101–125 de 125 partes');
   assert.equal(await rows.last().getAttribute('data-report-id'),historical.id);
   assert(await pager.getByRole('button',{name:'Siguientes'}).isDisabled());
   await historicalPage.evaluate(()=>openFollowup());
   assert.equal(await info.innerText(),'101–125 de 125 partes','Refresh retains the same active page');
   const all=await exportedXlsx(historicalPage,'#reportExport','#reportExportXlsx');
   assert(JSON.stringify(all).includes('Jornada ficticia 124')&&JSON.stringify(all).includes('Cimentación antigua QA'));
   assert.equal(all.length,129,'Excel includes all filtered rows and legacy resources, not just page');
   await pager.getByRole('button',{name:'Anteriores'}).click();
   assert.equal(await info.innerText(),'51–100 de 125 partes');
   await search.fill('ferrallistas anteriores');
   assert.equal(await rows.count(),1);
   assert.equal(await rows.first().getAttribute('data-report-id'),historical.id);
   assert(await pager.isHidden());
   await search.fill('');
   assert.equal(await info.innerText(),'1–50 de 125 partes','Changing text resets the page');
   assert.equal(await rows.count(),50);
   console.log('PASS report pagination: 125 results, bounded DOM, stable refresh, cross-page search and complete Excel.');

   await historicalPage.unrouteAll();
   const scopedHistory=await historicalPage.evaluate(async active=>{
    const [archived]=await eliteRequest('/rest/v1/elite_works',{method:'POST',body:JSON.stringify({name:'Archivo de Partes QA',archived_at:'2026-10-25T10:00:00Z'})});
    NATIVE_WORKS.push(archived);
    const id=crypto.randomUUID();
    await eliteRequest('/rest/v1/elite_daily_reports',{method:'POST',body:JSON.stringify({id,work_id:archived.id,report_date:'2021-06-11',notes:'Parte histórico archivado QA',labor:[],machines:[],incidents:[]})});
    followWork=active;
    return {active,archive:archived.id,id};
   },work);
   const reportRequests=[];
   const reportHistoryRoute=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports');
   await historicalPage.route(reportHistoryRoute,async route=>{
    const args=new URL(route.request().url()).searchParams;
    if(route.request().method()==='GET')reportRequests.push([args.get('work_id'),args.get('select')]);
    await route.continue();
   });
   await historicalPage.evaluate(()=>openFollowup());
   await openJournalFilters(historicalPage,'report');
   const workChoice=historicalPage.locator('#reportWork');
   assert.equal(await workChoice.inputValue(),scopedHistory.active);
   assert.equal(await rows.count(),3);
   assert.equal(reportRequests[0][0],'eq.'+scopedHistory.active);
   assert.deepEqual(reportRequests[1],['in.('+scopedHistory.archive+')','work_id']);
   await workChoice.selectOption(scopedHistory.archive);
   await rows.filter({hasText:'Parte histórico archivado QA'}).waitFor();
   assert.equal(await rows.count(),1);
   assert.equal(await rows.first().getAttribute('data-report-id'),scopedHistory.id);
   assert.deepEqual(reportRequests.at(-1),['eq.'+scopedHistory.archive,'*']);
   assert(await workChoice.evaluate(el=>document.activeElement===el),'Control regains focus once results load');
   await workChoice.selectOption('');
   await rows.filter({hasText:'Parte histórico archivado QA'}).waitFor();
   await historicalPage.waitForFunction(()=>document.querySelectorAll('[data-report-id]').length>3);
   assert.deepEqual(reportRequests.at(-1),[null,'*']);
   console.log('PASS history requests selected work only, preserves archive choices, then clears scope on all works.');

   let releaseDate;
   const waitDate=new Promise(resolve=>{releaseDate=resolve});
   const slowDate=url=>reportHistoryRoute(url)&&url.searchParams.get('report_date')==='eq.2021-06-11';
   await historicalPage.route(slowDate,async route=>{await waitDate;await route.fallback()});
   await historicalPage.locator('#reportDateKind').selectOption('day');
   const reportDay=historicalPage.locator('#reportDay');
   try{
    await reportDay.evaluate(el=>{el.value='2021-06-11';el.dispatchEvent(new Event('change',{bubbles:true}))});
    await info.filter({hasText:'Cargando partes'}).waitFor();
    assert(await historicalPage.locator('#reportExport').isHidden(),'Pending scope cannot export old results');
    await search.fill('histórico archivado');
    await search.evaluate(el=>el.setSelectionRange(10,10));
   }finally{releaseDate()}
   await rows.filter({hasText:'Parte histórico archivado QA'}).waitFor();
   assert.equal(await rows.count(),1);
   assert.deepEqual(await search.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart]),[true,'histórico archivado',10]);
   assert.equal(await reportDay.inputValue(),'2021-06-11');
   assert(await historicalPage.locator('#reportExport').isVisible());
   await historicalPage.unroute(slowDate);
   console.log('PASS scoped date history hides stale results and keeps the filters and search cursor alive during the request.');
   // Fail an actual work change, keep filtering, then retry the exact selected scope.
   const failedWork=url=>reportHistoryRoute(url)&&url.searchParams.get('work_id')==='eq.'+scopedHistory.archive;
   await historicalPage.route(failedWork,route=>route.fulfill({status:503,json:{message:'Interrupción QA'}}));
   try{
    await workChoice.selectOption(scopedHistory.archive);
    await info.getByRole('button',{name:'Reintentar'}).waitFor();
    assert.equal(await workChoice.inputValue(),scopedHistory.archive);
    assert.equal(await reportDay.inputValue(),'2021-06-11');
    assert.equal(await search.inputValue(),'histórico archivado');
    assert.equal(await rows.count(),0);
    assert(await historicalPage.locator('#reportExport').isHidden());
    await search.fill('sin coincidencia');
   }finally{await historicalPage.unroute(failedWork)}
   await info.getByRole('button',{name:'Reintentar'}).click();
   await info.filter({hasText:'0 partes'}).waitFor();
   assert.equal(await search.inputValue(),'sin coincidencia');
   await search.fill('histórico archivado');
   await rows.filter({hasText:'Parte histórico archivado QA'}).waitFor();
   assert.equal(await rows.count(),1);
   assert.equal(await workChoice.inputValue(),scopedHistory.archive);

   // On a failed date-mode change, the new mode still shows its own date controls.
   const failedRange=url=>reportHistoryRoute(url)&&!url.searchParams.has('report_date')&&url.searchParams.get('work_id')==='eq.'+scopedHistory.archive;
   await historicalPage.route(failedRange,route=>route.fulfill({status:503,json:{message:'Interrupción intervalo QA'}}));
   const dateKind=historicalPage.locator('#reportDateKind');
   try{
    await dateKind.selectOption('range');
    await info.getByRole('button',{name:'Reintentar'}).waitFor();
    assert.equal(await dateKind.inputValue(),'range');
    assert(await historicalPage.locator('#reportFrom').isVisible());
    assert(await historicalPage.locator('#reportTo').isVisible());
    assert.equal(await rows.count(),0);
    assert(await historicalPage.locator('#reportExport').isHidden());
    await dateKind.selectOption('day');
    await rows.filter({hasText:'Parte histórico archivado QA'}).waitFor();
    assert.equal(await reportDay.inputValue(),'2021-06-11');
   }finally{await historicalPage.unroute(failedRange)}
   console.log('PASS history recovers from work and date-mode errors without losing filters or exporting stale rows.');




  }finally{await historicalPage.close()}

  const contextualPage=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await contextualPage.goto('http://127.0.0.1:'+port);
   await contextualPage.waitForFunction(()=>window.qaState&&qaState().plans>0);
   const item=await contextualPage.evaluate(async()=>{
    const work=NATIVE_WORKS.find(row=>row.name==='Sin planificación QA'),company='22222222-3333-4444-8555-666666666602';
    await eliteRequest('/rest/v1/elite_contractors',{method:'POST',body:JSON.stringify({id:company,name:'Empresa de parte QA',kind:'subcontractor',capacity:1})});
    CONTRACTORS=CONTRACTORS.concat(await readAll('elite_contractors','id=eq.'+company));
    await eliteRequest('/rest/v1/elite_incidents',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),contractor_id:company,incident_date:'2021-06-08',severity:'warning',status:'open',description:'Revisar condiciones QA',followup:''})});
    const day='2021-06-09';await editDailyReport(null,work.id,day);
    return {work:work.id,company,day};
   });
   await contextualPage.locator('#dailyManual').click();
   await contextualPage.locator('#daName0').fill('Trabajo conservado QA');
   await contextualPage.locator('#daPercent0').fill('18');
   await contextualPage.locator('#daNote0').fill('Nota que no se debe perder QA');
   await chooseReportCompany(contextualPage,'#daCompany0',item.company);
   const open=()=>contextualPage.locator('#dailyForm [data-link-company]').click();
   const form=contextualPage.locator('#tcGeneralCompanyLink');
   const linkRoute=assignmentWriteURL;
   let writes=0,proposed;
   await contextualPage.route(linkRoute,async route=>{
    if(route.request().method()!=='POST')return route.continue();
    writes++;proposed=assignmentInput(route.request());
    const response=await route.fetch();assert(response.ok(),await response.text());await route.abort('failed');
   });
   await open();await form.waitFor();
   await form.getByText('Revisar condiciones QA',{exact:false}).waitFor();
   await contextualPage.keyboard.press('Escape');
   assert.equal(await contextualPage.locator('#daNote0').inputValue(),'Nota que no se debe perder QA');
   assert.equal(writes,0,'Cancel does not create a link');
   await open();await form.getByText('Incidencias detectadas',{exact:false}).waitFor();
   await form.getByRole('button',{name:'Vincular a obra',exact:true}).click();
   await contextualPage.locator('#dailyForm').waitFor();
   assert.equal(writes,1);
   assert.equal(proposed.activity_id,null);assert.equal(proposed.concept_id,null);assert.equal(proposed.entry_date,null);
   assert(proposed.incident_review?.fingerprint);
   assert.equal(await contextualPage.locator('#daName0').inputValue(),'Trabajo conservado QA');
   assert.equal(await contextualPage.locator('#daNote0').inputValue(),'Nota que no se debe perder QA');
   assert.equal(await contextualPage.locator('#daCompany0').inputValue(),item.company);
   assert.equal(await contextualPage.locator('#daPercent0').inputValue(),'18');
   assert.equal(await contextualPage.locator('#dailyForm [data-link-company]').count(),0);
   const saved=await contextualPage.evaluate(async item=>{
    const [links,reports,ledger]=await Promise.all([readAll('elite_work_contractors','work_id=eq.'+item.work+'&contractor_id=eq.'+item.company),readAll('elite_daily_reports','work_id=eq.'+item.work),readAll('elite_work_economic_entries','work_id=eq.'+item.work)]);
    return {links,reports:reports.filter(r=>r.report_date===item.day),ledger:ledger.filter(r=>r.entry_date===item.day)};
   },item);
   assert.deepEqual(saved.links.map(r=>r.id),[proposed.id]);
   if(process.env.TC_QA_RESERVATION_REVIEW==='1')assert.match(proposed.incident_review.context_v1,/^[a-f0-9]{64}$/);
   assert.equal(saved.links[0].incident_review.context_v1,undefined);
   assert.deepEqual(saved.reports,[]);assert.deepEqual(saved.ledger,[]);
   console.log('PASS optional company link from a report: shared incident review, cancel, one confirmed link after lost response and untouched report draft.');
   // The existing Registro form can be opened from the selector without saving this report.
   let companyWrites=0,registeredId=null,lostRegistration=false,dropFirstConfirmation=true;
   await contextualPage.route(url=>url.pathname.endsWith('/rest/v1/elite_contractors'),async route=>{
    if(route.request().method()==='POST'){
     companyWrites++;registeredId=route.request().postDataJSON().id;
     const response=await route.fetch();assert(response.ok(),await response.text());lostRegistration=true;await route.abort('failed');return;
    }
    if(lostRegistration&&dropFirstConfirmation&&new URL(route.request().url()).searchParams.get('id')==='eq.'+registeredId){
     dropFirstConfirmation=false;await route.abort('failed');return;
    }
    await route.continue();
   });
   const registry=()=>contextualPage.selectOption('#daCompany0','__company_registry__');
   await registry();
   await contextualPage.locator('#contractorForm').waitFor();
   await contextualPage.locator('#contractorName').fill('Alta cancelada desde parte QA');
   await contextualPage.keyboard.press('Escape');
   assert.equal(companyWrites,0);
   assert.equal(await contextualPage.locator('#daCompany0').inputValue(),item.company,'Cancel restores the previous company as well as the draft');
   assert.equal(await contextualPage.locator('#daNote0').inputValue(),'Nota que no se debe perder QA');
   await registry();
   await contextualPage.locator('#contractorName').fill('Nueva empresa desde parte QA');
   await contextualPage.locator('#contractorPhone').fill('600123456');
   await contextualPage.locator('#contractorForm button.dark').click();
   await contextualPage.locator('#planningError').filter({hasText:'Alta sin confirmar.'}).waitFor();
   assert.equal(companyWrites,1);
   await contextualPage.locator('#contractorPhone').fill('600654321');
   await contextualPage.locator('#contractorForm button.dark').click();
   await contextualPage.locator('#planningError').filter({hasText:'El alta anterior ya se guardó con otros datos.'}).waitFor();
   assert.equal(companyWrites,1,'A changed form does not replace or recreate a confirmed registration');
   await contextualPage.locator('#contractorPhone').fill('600123456');
   await contextualPage.locator('#contractorForm button.dark').click();
   await contextualPage.locator('#dailyForm').waitFor();
   const directory=await contextualPage.evaluate(async()=>await readAll('elite_contractors'));
   const created=directory.filter(row=>row.name==='Nueva empresa desde parte QA');
   assert.equal(companyWrites,1);assert.equal(created.length,1);assert.equal(created[0].phone,'600123456');
   assert.equal(await contextualPage.locator('#daCompany0').inputValue(),created[0].id);
   assert.equal(await contextualPage.locator('#daName0').inputValue(),'Trabajo conservado QA');
   assert.equal(await contextualPage.locator('#daPercent0').inputValue(),'18');
   assert.equal(await contextualPage.locator('#daNote0').inputValue(),'Nota que no se debe perder QA');
   assert(await contextualPage.locator('#dailyForm [data-link-company]').isVisible(),'Link to work remains a separate explicit choice');
   assert.equal(writes,1,'Company registration must not add another assignment');
   assert.deepEqual(await contextualPage.evaluate(async item=>(await readAll('elite_daily_reports','work_id=eq.'+item.work)).filter(r=>r.report_date===item.day),item),[]);
   console.log('PASS company registration from a report opens the canonical Registro, preserves the draft and creates no work link.');
  }finally{await contextualPage.close()}

  const incidentPage=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await incidentPage.goto('http://127.0.0.1:'+port);
   await incidentPage.waitForFunction(()=>window.qaState&&qaState().plans>0);
   const fixture=await incidentPage.evaluate(async()=>{
    const withoutPlan=NATIVE_WORKS.find(row=>row.name==='Sin planificación QA').id;
    const planned=NATIVE_WORKS.find(row=>row.id!==withoutPlan&&!row.archived_at&&TCGantt.leaves(planOf(row.id).phases).some(leaf=>!leaf.milestone));
    if(!planned)throw Error('The incident fixture needs an active work with a Gantt activity');
    const work=planned.id;
    const company=crypto.randomUUID(),id=crypto.randomUUID(),report=crypto.randomUUID(),date='2021-06-11';
    const activity=TCGantt.leaves(planOf(work).phases).find(row=>!row.milestone).id;
    await eliteRequest('/rest/v1/elite_contractors',{method:'POST',body:JSON.stringify({id:company,name:'Empresa de incidencia QA',kind:'subcontractor',capacity:1})});
    CONTRACTORS=CONTRACTORS.concat(await readAll('elite_contractors','id=eq.'+company));
    await eliteRequest('/rest/v1/elite_daily_reports',{method:'POST',body:JSON.stringify({id:report,work_id:work,report_date:date,notes:'Parte existente QA',progress_pct:0,labor:[],machines:[],incidents:[]})});
    await eliteRequest('/rest/v1/elite_incidents',{method:'POST',body:JSON.stringify({id,work_id:work,contractor_id:company,activity_id:activity,report_id:report,incident_date:date,severity:'warning',status:'open',description:'Revisar entrega QA',followup:'Seguimiento original QA'})});
    await openIncidents(work);
    return {work,withoutPlan,company,id,report,activity,date};
   });
   const link=incidentPage.locator('#incLinkCompany'),confirmation=incidentPage.locator('#tcGeneralCompanyLink');
   await incidentPage.evaluate(company=>tcEditIncident(null,null,company),fixture.company);
   assert(await link.isHidden(),'No link without a work');
   await incidentPage.selectOption('#incFormWork',fixture.withoutPlan);
   await link.waitFor();
   assert(await incidentPage.locator('#incActivityField').isHidden(),'An unplanned work can still be linked');
   incidentPage.once('dialog',async dialog=>{assert.equal(dialog.message(),'¿Descartar los cambios de la incidencia?');await dialog.accept()});
   await incidentPage.locator('#closeTask').click();
   await incidentPage.locator('#incForm').waitFor({state:'detached'});
   const row=incidentPage.locator('[data-incident="'+fixture.id+'"]');
   const exactReads=url=>url.pathname.endsWith('/rest/v1/elite_incidents')&&url.searchParams.get('id')==='eq.'+fixture.id;
   let exactIncidentReads=0;
   // A concurrent browser operation changes the stored fields after rendering the list.
   await incidentPage.evaluate(async id=>{
    const [before]=await readAll('elite_incidents','id=eq.'+id);
    await eliteRequest('/rest/v1/elite_incidents?id=eq.'+id+'&updated_at=eq.'+encodeURIComponent(before.updated_at),{method:'PATCH',body:JSON.stringify({followup:'Actualización posterior de otra sesión QA',severity:'critical'})});
   },fixture.id);
   await incidentPage.route(exactReads,async route=>{
    exactIncidentReads++;
    if(exactIncidentReads===1)return route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({message:'Lectura temporalmente no disponible'})});
    return route.continue();
   });
   await row.click();
   await incidentPage.getByText('No se pudo comprobar la incidencia. Vuelve a abrirla.',{exact:true}).waitFor();
   assert.equal(await incidentPage.locator('#incForm').count(),0,'An unavailable revision must not open the cached editor');
   await row.click();
   await link.waitFor();
   assert.equal(exactIncidentReads,2);
   assert.equal(await incidentPage.locator('#incSeverity').inputValue(),'critical');
   assert.equal(await incidentPage.locator('#incFollowup').inputValue(),'Actualización posterior de otra sesión QA');
   await incidentPage.unroute(exactReads);
   const original=await incidentPage.evaluate(id=>readAll('elite_incidents','id=eq.'+id),fixture.id);
   assert.equal(original.length,1);
   console.log('PASS incident editor reads current revision even with a stale list; unavailable reads cannot open the editor.');
   await incidentPage.selectOption('#incStatus','resolved');
   await incidentPage.selectOption('#incSeverity','critical');
   await incidentPage.fill('#incDate','2021-06-12');
   await incidentPage.fill('#incDescription',' Borrador editado, no guardado QA ');
   await incidentPage.fill('#incFollowup','Nota de seguimiento pendiente QA');
   const snapshot=()=>incidentPage.locator('#incForm').evaluate(form=>Object.fromEntries([...form.querySelectorAll('input,select,textarea')].map(el=>[el.id,el.value])));
   const draft=await snapshot();
   assert.equal(draft.incReport,fixture.report);
   assert.equal(draft.incActivity,fixture.activity);
   const mutations=[];
   await incidentPage.route(url=>url.pathname.startsWith('/rest/v1/'),async route=>{
    const pathname=new URL(route.request().url()).pathname;
    if(route.request().method()!=='GET'&&!pathname.endsWith('/rpc/tc_assignment_review_context'))mutations.push({url:pathname,body:assignmentWriteURL(new URL(route.request().url()))?assignmentInput(route.request()):route.request().postDataJSON()});
    await route.continue();
   });
   await link.click();
   await confirmation.getByText('Revisar entrega QA',{exact:false}).waitFor();
   await confirmation.getByRole('button',{name:'Volver a la incidencia'}).click();
   assert.deepEqual(await snapshot(),draft);
   assert.deepEqual(mutations,[]);
   await link.click();
   await confirmation.getByText('Revisar entrega QA',{exact:false}).waitFor();
   await incidentPage.keyboard.press('Escape');
   assert.deepEqual(await snapshot(),draft);
   assert.deepEqual(mutations,[]);
   await link.click();
   await confirmation.getByText('Revisar entrega QA',{exact:false}).waitFor();
   await confirmation.locator('#tcGeneralLinkSave').click();
   await incidentPage.locator('#incForm').waitFor();
   assert.deepEqual(await snapshot(),draft,'Draft keeps date, status, severity, report, Gantt activity and text');
   assert(await link.isHidden(),'An already linked company cannot be linked again');
   assert.equal(mutations.length,1);
   assert.equal(mutations[0].url,process.env.TC_QA_RESERVATION_REVIEW==='1'?'/rest/v1/rpc/tc_save_assignment_reviewed':'/rest/v1/elite_work_contractors');
   assert.equal(mutations[0].body.activity_id,null);
   assert.equal(mutations[0].body.entry_date,null);
   assert(mutations[0].body.incident_review?.fingerprint);
   const saved=await incidentPage.evaluate(async ({id,work,company})=>({
    incident:await readAll('elite_incidents','id=eq.'+id),
    links:await readAll('elite_work_contractors','work_id=eq.'+work+'&contractor_id=eq.'+company)
   }),fixture);
   assert.deepEqual(saved.incident,original,'Linking must not save or resolve the incident');
   assert.deepEqual(saved.links.map(row=>row.id),[mutations[0].body.id]);
   if(process.env.TC_QA_RESERVATION_REVIEW==='1')assert.match(mutations[0].body.incident_review.context_v1,/^[a-f0-9]{64}$/);
   assert.equal(saved.links[0].incident_review.context_v1,undefined);
   console.log('PASS optional company link from Incidencias: no Gantt required, no write on cancel, drafts preserve report/activity and no implicit incident change.');

   const extra=await incidentPage.evaluate(async ({company,withoutPlan,date})=>{
    closeTaskDialog();
    const [archived]=await eliteRequest('/rest/v1/elite_works',{method:'POST',body:JSON.stringify({name:'Archivo de incidencias QA',archived_at:'2026-10-25T10:00:00Z'})});
    NATIVE_WORKS.push(archived);
    const history=crypto.randomUUID(),active=crypto.randomUUID(),unassigned=crypto.randomUUID();
    for(const [id,work,description] of [[history,archived.id,'Incidencia archivada QA'],[active,withoutPlan,'Incidencia de otra obra QA'],[unassigned,null,'Incidencia general de empresa QA']]){
     await eliteRequest('/rest/v1/elite_incidents',{method:'POST',body:JSON.stringify({id,work_id:work,contractor_id:company,incident_date:date,severity:'warning',status:'open',description})});
    }
    return {archive:archived.id,history,active,unassigned};
   },fixture);
   const scopedReads=[];
   const incidentReads=url=>url.pathname.endsWith('/rest/v1/elite_incidents');
   await incidentPage.route(incidentReads,async route=>{
    const args=new URL(route.request().url()).searchParams;
    if(route.request().method()==='GET')scopedReads.push([args.get('work_id'),args.get('contractor_id'),args.get('select')]);
    await route.continue();
   });
   await incidentPage.evaluate(({work,company})=>openIncidents(work,company),fixture);
   await openJournalFilters(incidentPage,'inc');
   const incidentRows=incidentPage.locator('[data-incident]'),workFilter=incidentPage.locator('#incWork');
   const shownIds=()=>incidentRows.evaluateAll(rows=>rows.map(row=>row.dataset.incident));
   assert.equal(scopedReads.length,2);
   assert.deepEqual(scopedReads[0],['eq.'+fixture.work,'eq.'+fixture.company,'*']);
   assert.deepEqual(scopedReads[1].slice(1),['eq.'+fixture.company,'work_id']);
   assert(scopedReads[1][0].slice(4,-1).split(',').includes(extra.archive));
   assert.deepEqual(await shownIds(),[fixture.id]);
   assert.equal(await workFilter.locator('option[value="'+extra.archive+'"]').count(),1);
   await workFilter.selectOption(extra.archive);
   await incidentPage.locator('[data-incident="'+extra.history+'"]').waitFor();
   assert.deepEqual(await shownIds(),[extra.history]);
   assert.deepEqual(scopedReads.filter(([, ,selection])=>selection==='*').at(-1),['eq.'+extra.archive,'eq.'+fixture.company,'*']);
   await workFilter.selectOption('');
   await incidentPage.locator('[data-incident="'+extra.unassigned+'"]').waitFor();
   assert.deepEqual(new Set(await shownIds()),new Set([fixture.id,extra.active,extra.history,extra.unassigned]));
   assert.deepEqual(scopedReads.at(-1),[null,'eq.'+fixture.company,'*']);
   await incidentPage.unroute(incidentReads);
   console.log('PASS incident list scopes record contents to selected work and company, preserves archive choices and general incidents.');

  }finally{await incidentPage.close()}

  const costBars=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await costBars.goto('http://127.0.0.1:'+port);
   await costBars.waitForFunction(()=>window.qaState&&qaState().plans>0);
   const fixture=await costBars.evaluate(()=>{
    const work=NATIVE_WORKS.find(row=>row.name==='Sin planificación QA').id;
    const phase={id:'v0-bars-qa',name:'Excavación QA',start:'2026-10-19',end:'2026-12-20',level:1,weight:100,observations:[]};
    const v0={id:'cost-bars-v0',kind:'planned',title:'V0',version:0,status:'approved',scope:'Inicial',approved_date:'2026-10-19',economic_id:'cost-bars-initial',phases:[phase]};
    const v1={...v0,id:'cost-bars-v1',title:'V1',version:1,scope:'Ampliado',approved_date:'2026-11-18',economic_id:'cost-bars-revision',phases:[{...phase,end:'2026-12-23'}]};
    const owner=session.user.id,plan={...planOf(work),work_id:work,user_id:owner,phases:v1.phases,reference_versions:[v0,v1]};
    WORK_PLANS=WORK_PLANS.filter(p=>p.work_id!==work).concat(plan);
    return {work,phase,v0,v1,owner,plan};
   });
   const base={id:fixture.v0.economic_id,snapshot_type:'baseline',as_of:'2026-10-19',total_cost:94000,forecast_revenue:118000,cost_includes_indirect:false,activity_costs:[{activity_id:fixture.phase.id,amount:94000}]};
   const revision={...base,id:fixture.v1.economic_id,as_of:'2026-11-18',total_cost:113000,forecast_revenue:140000,activity_costs:[{activity_id:fixture.phase.id,amount:113000}]};
   const sheet={id:'cost-bars-sheet-qa',as_of:'2026-11-26',created_at:'2026-11-26T14:00:00Z',snapshot_type:'worksheet',worksheet_meta:{
    planning:{reference_id:fixture.v1.id,reference_version:1,reference_scope:fixture.v1.scope},sale_total:140000,actual_cost:40000,remaining_cost:75000,totals:{offer:110000,initial:113000,updated:115000},
    input:{actual_mode:'manual',includes_indirect:{offer:false,initial:false,updated:false},rows:[{activity_id:fixture.phase.id,offer:110000,initial:113000,updated:115000}]}
   }};
   let stored=[base,revision,sheet],writes=0;
   await costBars.route(url=>url.pathname.startsWith('/rest/v1/'),async route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.pathname==='/rest/v1/rpc/tc_certification_features')return route.fulfill({json:{certification_checkpoint:1,backup_version:5,certification_write:true}});
    if(url.pathname==='/rest/v1/rpc/tc_certified_at_cut')return route.fulfill({json:null});
    if(request.method()!=='GET'&&!url.pathname.endsWith('/tc_cost_sheet_context'))writes++;
    if(url.pathname.endsWith('/tc_cost_forecast_snapshots')&&url.searchParams.get('work_id')==='eq.'+fixture.work)return route.fulfill({json:stored.map(r=>({...r,work_id:fixture.work,user_id:fixture.owner}))});
    if(url.pathname.endsWith('/elite_work_plans')&&url.searchParams.get('work_id')==='eq.'+fixture.work)return route.fulfill({json:[fixture.plan]});
    if(url.pathname.endsWith('/elite_work_economic_entries')&&url.searchParams.get('work_id')==='eq.'+fixture.work)return route.fulfill({json:[]});
    await route.continue();
   });
   const open=()=>costBars.evaluate(work=>tcOpenEconomy(work),fixture.work);
   const chart=costBars.locator('.compare-pair');
   const item=(heading,position)=>chart.locator('section').filter({has:costBars.getByRole('heading',{name:heading,exact:true})}).locator('.compare-bars>div').nth(position);
   const amount=async (heading,position)=>(await item(heading,position).locator('b').innerText()).replace(/\s/g,'');
   await open();await chart.waitFor();
   assert.equal(await amount('Costes',1),'94.000€');
   assert.equal(await amount('Márgenes',1),'20,3%');
   assert.equal(await amount('Costes',2),'115.000€');
   assert.equal(await amount('Márgenes',2),'17,9%');
   assert.match(await costBars.locator('[data-cost-key="planned"] dd').innerText(),/94\.000/);
   await costBars.locator('#ecIndirects summary').click();
   assert.match(await costBars.locator('#ecIndirects .ec-indirect-version').nth(1).innerText(),/Planificación V0/);
   stored=[{...base,forecast_revenue:null},revision,sheet];
   await open();await chart.waitFor();
   assert.equal(await amount('Costes',1),'94.000€');
   assert.equal(await amount('Márgenes',1),'—');
   stored=[revision,sheet];
   await open();await chart.waitFor();
   assert.equal(await amount('Costes',1),'—');
   assert.equal(await amount('Márgenes',1),'—');
   assert.equal(await amount('Costes',2),'115.000€');
   assert.equal(writes,0,'Rendering different references does not alter registered amounts');
   console.log('PASS Plan inicial bars use exact V0 cost and its own sale, while an unlinked V1 cannot replace it.');
   // Opening the first editable worksheet uses the linked V0 as well.
   const firstSheet=async()=>{
    await costBars.evaluate(work=>tcOpenEconomy(work,'entry'),fixture.work);
    await costBars.locator('#ecDirects').click();
    const initial=costBars.locator('[data-sheet-column="initial"]').first();
    await initial.waitFor();return initial.inputValue();
   };
   stored=[{...revision,as_of:'2026-10-10'},base];
   assert.equal(await firstSheet(),'94000');
   const initialEntry=costBars.locator('[data-sheet-column="initial"]').first();
   const offerEntry=costBars.locator('[data-sheet-column="offer"]').first();
   const dateEntry=costBars.locator('[data-sheet-date]');
   const todayDate=await dateEntry.inputValue();
   await offerEntry.fill('123');
   await dateEntry.fill('2026-10-18');
   assert.equal(await initialEntry.inputValue(),'','Do not retain a V0 seed before its approval and economic date');
   assert.equal(await offerEntry.inputValue(),'123','Moving the cut retains manual inputs in other columns');
   await dateEntry.fill(todayDate);
   assert.equal(await initialEntry.inputValue(),'94000','Returning to a valid cut reuses the verified V0');
   await initialEntry.fill('555');
   await dateEntry.fill('2026-10-18');
   assert.equal(await initialEntry.inputValue(),'555','A manually entered initial value is not an automatic seed');
   stored=[revision];
   assert.equal(await firstSheet(),'');
   assert.match(await costBars.locator('.ec-cost-sheet').innerText(),/no se pudo verificar el reparto de V0/);
   assert.equal(writes,0,'Seeding the first worksheet must not save any costs');
   console.log('PASS first editable worksheet uses only the linked Plan inicial V0, and a missing link never writes.');
  }finally{await costBars.close()}

  const ganttCompany=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await ganttCompany.goto('http://127.0.0.1:'+port);
   await ganttCompany.waitForFunction(()=>window.qaState&&qaState().plans>0);
   const fixture=await ganttCompany.evaluate(()=>{
    const work=NATIVE_WORKS.find(row=>!row.archived_at&&TCGantt.leaves(planOf(row.id).phases).some(a=>!a.milestone&&a.activity_status!=='done'));
    const plan=planOf(work.id),activity=TCGantt.leaves(plan.phases).find(a=>!a.milestone&&a.activity_status!=='done');
    openPlanning(work.id);
    return {work:work.id,activity:activity.id,revision:plan.revision,company:activity.contractor_id||''};
   });
   await ganttCompany.evaluate(id=>gEdit(id),fixture.activity);
   const field=ganttCompany.locator('#gaContractor'),activityName=ganttCompany.locator('#gaName');
   await activityName.fill('Actividad conservada al registrar QA');
   const originalStart=await ganttCompany.locator('#gaStart').inputValue();
   const changes=[];
   await ganttCompany.route(url=>url.pathname.startsWith('/rest/v1/'),async route=>{
    if(route.request().method()!=='GET')changes.push(new URL(route.request().url()).pathname);
    await route.continue();
   });
   await field.selectOption('__company_registry__');
   await ganttCompany.locator('#contractorName').fill('Alta Gantt cancelada QA');
   await ganttCompany.keyboard.press('Escape');
   assert.deepEqual(changes,[]);
   assert.equal(await field.inputValue(),fixture.company);
   assert.equal(await activityName.inputValue(),'Actividad conservada al registrar QA');
   await field.selectOption('__company_registry__');
   await ganttCompany.locator('#contractorName').fill('Empresa desde Gantt QA');
   await ganttCompany.locator('#contractorPhone').fill('699123456');
   await ganttCompany.locator('#contractorForm button.dark').click();
   await activityName.waitFor();
   assert.deepEqual(changes,['/rest/v1/elite_contractors'],'Registering cannot save the activity or add a reservation');
   assert.equal(await activityName.inputValue(),'Actividad conservada al registrar QA');
   assert.equal(await ganttCompany.locator('#gaStart').inputValue(),originalStart);
   assert.equal(await ganttCompany.evaluate(work=>planOf(work).revision,fixture.work),fixture.revision);
   const company=await ganttCompany.evaluate(()=>CONTRACTORS.find(row=>row.name==='Empresa desde Gantt QA'));
   assert.equal(company.phone,'699123456');
   assert.equal(await field.inputValue(),company.id);
   await ganttCompany.locator('#gActivityForm button.dark').click();
   await ganttCompany.locator('#gActivityForm').waitFor({state:'detached'});
   const saved=await ganttCompany.evaluate(({work,activity})=>planOf(work).phases.find(row=>row.id===activity),fixture);
   assert.equal(saved.contractor_id,company.id);
   assert.equal(saved.name,'Actividad conservada al registrar QA');
   console.log('PASS company registration from a Gantt activity preserves the draft and assigns only after explicit save.');
   // Lose the response after the operational save actually commits in local PostgreSQL.
   const beforeEdit=await ganttCompany.evaluate(work=>planOf(work).revision,fixture.work);
   const saveRoutes=url=>/\/(?:tc_save_gantt_reviewed|elite_save_gantt)$/.test(url.pathname);
   let committed=0;
   await ganttCompany.route(saveRoutes,async route=>{
    const response=await route.fetch();
    if(!response.ok())return route.fulfill({response}); // possible legacy endpoint discovery
    committed++;await route.abort('failed');
   });
   try{
    await ganttCompany.evaluate(id=>gEdit(id),fixture.activity);
    await ganttCompany.locator('#gaName').fill('Actividad verificada tras perder la respuesta QA');
    await ganttCompany.locator('#gActivityForm button.dark').click();
    await ganttCompany.locator('#gActivityForm').waitFor({state:'detached'});
    await ganttCompany.locator('#gSaveState').filter({hasText:'Guardado confirmado tras recuperar la conexión'}).waitFor();
    assert.equal(committed,1,'Recovery must rely on readback, not a second save');
    const exact=await ganttCompany.evaluate(async ({work,activity})=>{
     const [plan]=await readAll('elite_work_plans','work_id=eq.'+work),phase=plan.phases.find(row=>row.id===activity);
     const [task]=await readAll('elite_tasks','id=eq.'+phase.task_id);
     return {revision:plan.revision,phase,task,draft:G2.draft};
    },fixture);
    assert.equal(exact.revision,beforeEdit+1);assert.equal(exact.draft,null);
    assert.equal(exact.phase.name,'Actividad verificada tras perder la respuesta QA');assert.equal(exact.task.title,exact.phase.name);
    assert.equal(exact.phase.contractor_id,company.id);
   }finally{await ganttCompany.unroute(saveRoutes)}
   console.log('PASS operational Gantt save confirmed after lost response without writing twice; activity, linked task and company match.');

   const planReads=url=>url.pathname.endsWith('/rest/v1/elite_work_plans')&&url.searchParams.get('work_id')==='eq.'+fixture.work;
   let committedRetry=0,blockedReads=0,badConnection=true;
   await ganttCompany.route(saveRoutes,async route=>{
    const response=await route.fetch();
    if(!response.ok())return route.fulfill({response});
    committedRetry++;await route.abort('failed');
   });
   await ganttCompany.route(planReads,async route=>{
    if(committedRetry&&badConnection){blockedReads++;return route.abort('failed')}
    return route.continue();
   });
   try{
    await ganttCompany.evaluate(id=>gEdit(id),fixture.activity);
    await ganttCompany.locator('#gaName').fill('Reintento tras perder respuesta y lectura QA');
    await ganttCompany.locator('#gActivityForm button.dark').click();
    await ganttCompany.locator('#gaError').filter({hasText:'No se pudo confirmar el guardado'}).waitFor();
    assert.equal(await ganttCompany.locator('#gaName').inputValue(),'Reintento tras perder respuesta y lectura QA');
    assert.equal(committedRetry,1);
    assert(blockedReads>0);
    await ganttCompany.locator('#gActivityForm #closeTask').click();
    const retry=ganttCompany.getByRole('button',{name:'Reintentar guardado',exact:true});
    await retry.click();
    await ganttCompany.waitForFunction(()=>!G2.busy&&G2.message.startsWith('No se pudo confirmar el guardado'));
    assert.equal(committedRetry,1,'A second unavailable read still does not write');
    badConnection=false;
    await retry.click();
    await ganttCompany.locator('#gSaveState').filter({hasText:'Guardado confirmado tras recuperar la conexión'}).waitFor();
    assert.equal(committedRetry,1,'Explicit retry verifies a prior commit but does not write again');
    assert.deepEqual(await ganttCompany.evaluate(({work,activity})=>[planOf(work).revision,planOf(work).phases.find(row=>row.id===activity).name,G2.draft],fixture),[beforeEdit+2,'Reintento tras perder respuesta y lectura QA',null]);
   }finally{await ganttCompany.unroute(planReads);await ganttCompany.unroute(saveRoutes)}
   console.log('PASS Gantt manual retry after both save response and readback fail: subsequent exact verification, one committed write.');


  }finally{await ganttCompany.close()}

  const optionalPage=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await optionalPage.goto('http://127.0.0.1:'+port);
   await optionalPage.waitForFunction(()=>window.qaState&&qaState().plans>0);
   const fixture=await optionalPage.evaluate(async()=>{
    const work=NATIVE_WORKS.find(row=>row.name==='Obra de prueba B'),day='2020-05-01';
    const [before,tasks]=await Promise.all([readAll('elite_work_plans','work_id=eq.'+work.id),readAll('elite_tasks','work_id=eq.'+work.id+'&order=id.asc')]);
    await editDailyReport(null,work.id,day);
    return {work:work.id,day,activity:before[0].phases.find(p=>!p.is_group).id,before,tasks};
   });
   await optionalPage.getByText('Elegir actividad',{exact:true}).click();
   await optionalPage.selectOption('#dailyActivity',fixture.activity);
   await optionalPage.locator('#dailyAdd').click();
   assert.equal(await optionalPage.locator('#daPercent0').inputValue(),'');
   assert.equal(await optionalPage.locator('#daPercent0').getAttribute('required'),null);
   await optionalPage.fill('#daWorkers0','3');
   await optionalPage.fill('#daNote0','Ejecución sin medición QA');
   const rpc='**/rest/v1/rpc/elite_save_daily_activities';
   let writes=0,reportId;
   let releaseHistory,historyStarted,historyFinished;
   const historyGate=new Promise(resolve=>{releaseHistory=resolve});
   const whenHistory=new Promise(resolve=>{historyStarted=resolve});
   const historyContinued=new Promise(resolve=>{historyFinished=resolve});
   const heldHistory=url=>url.pathname.endsWith('/rest/v1/elite_daily_reports')&&url.searchParams.get('work_id')==='eq.'+fixture.work&&url.searchParams.get('order')==='report_date.desc,id.asc';
   const holdReload=async route=>{historyStarted();await historyGate;try{await route.continue()}finally{historyFinished()}};
   await optionalPage.route(heldHistory,holdReload);
   await optionalPage.route(rpc,async route=>{
    writes++;
    if(writes!==1)return route.continue();
    const submitted=route.request().postDataJSON();reportId=submitted.target_report;
    assert.equal(submitted.new_activities[0].progress_pct,null);
    const response=await route.fetch();assert(response.ok(),await response.text());await route.abort('failed');
   });
   await optionalPage.locator('#dailySave').click();
   await optionalPage.getByText('Guardado sin confirmar.',{exact:false}).waitFor();
   await optionalPage.locator('#dailySave').click();
   await optionalPage.locator('#dailyForm').waitFor({state:'detached'});
   assert.equal(writes,1,'Recovery does not duplicate a report without a measurement');
   await optionalPage.unroute(rpc);
   const checked=await optionalPage.evaluate(async({work,id})=>{
    const [reports,plans,tasks]=await Promise.all([readAll('elite_daily_reports','id=eq.'+id),readAll('elite_work_plans','work_id=eq.'+work),readAll('elite_tasks','work_id=eq.'+work+'&order=id.asc')]);
    return {reports,plans,tasks};
   },{work:fixture.work,id:reportId});
   assert.equal(checked.reports.length,1);
   assert.equal(checked.reports[0].activities[0].progress_pct,null);
   assert.equal(checked.reports[0].activities[0].workers,3);
   assert.deepEqual(checked.plans,fixture.before);
   assert.deepEqual(checked.tasks,fixture.tasks);
   try{
    await whenHistory;
    await optionalPage.evaluate(id=>editDailyReport(id),reportId);
    await optionalPage.locator('#dailyForm').waitFor({timeout:3000});
   }finally{releaseHistory();await historyContinued;await optionalPage.unroute(heldHistory,holdReload)}
   await optionalPage.locator('#reportResults').waitFor({state:'attached'});
   assert.equal(await optionalPage.locator('#daPercent0').inputValue(),'');
   await optionalPage.fill('#daPercent0','0');
   await optionalPage.locator('#dailySave').click();
   await optionalPage.locator('#dailyForm').waitFor({state:'detached'});
   const recorded=await optionalPage.evaluate(async({work,id,activity,day})=>{
    const [plan]=await readAll('elite_work_plans','work_id=eq.'+work);
    const [report]=await readAll('elite_daily_reports','id=eq.'+id);
    return {value:report.activities[0].progress_pct,measurement:plan.phases.find(p=>p.id===activity).observations.find(o=>o.date===day)};
   },{...fixture,id:reportId});
   assert.equal(recorded.value,0);assert.equal(recorded.measurement.percent,0);
   assert.equal(recorded.measurement.report_id,reportId);
   console.log('PASS report without measurement: nullable progress, unchanged Gantt/tasks after lost response and explicit zero saved only when entered.');
  }finally{await optionalPage.close()}

  // Separate work for concurrent invoices; it cannot influence the existing PMI fixture.
  const invoicePage=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  try{
   await invoicePage.goto('http://127.0.0.1:'+port);
   await invoicePage.waitForFunction(()=>window.qaState&&qaState().plans>0&&nativeReady);
   const invoiceWorkName='Conciliación aislada de facturas QA';
   await invoicePage.evaluate(()=>openWorkForm());
   await invoicePage.fill('#workName',invoiceWorkName);
   await invoicePage.click('#workSave');
   await invoicePage.waitForFunction(name=>NATIVE_WORKS.some(w=>w.name===name),invoiceWorkName);
   await invoicePage.locator('#workForm').waitFor({state:'detached'});
   const work=await invoicePage.evaluate(name=>NATIVE_WORKS.find(w=>w.name===name).id,invoiceWorkName),cut='2026-11-26';
   await invoicePage.evaluate(id=>openPlanning(id),work);
   await openSecondary(invoicePage,'button[onclick="gNew()"]');
   await invoicePage.fill('#gvName','Partida para las facturas QA');
   await invoicePage.click('#gvNewActivity button.dark');
   await invoicePage.waitForFunction(id=>planOf(id)?.phases?.some(p=>p.name==='Partida para las facturas QA'),work);
   const activity=await invoicePage.evaluate(id=>planOf(id).phases.find(p=>p.name==='Partida para las facturas QA').id,work);
   const record=(date,amount)=>invoicePage.evaluate(({work,activity,date,amount})=>eliteRequest('/rest/v1/elite_work_economic_entries',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({work_id:work,activity_id:activity,kind:'actual',entry_date:date,amount,source_name:'Facturas aisladas QA',source_line:date})}),{work,activity,date,amount});
   const sheets=()=>invoicePage.evaluate(work=>readAll('tc_cost_forecast_snapshots','work_id=eq.'+work+'&snapshot_type=eq.worksheet'),work);
   await record('2026-11-20',40000);
   await record('2026-12-01',5000);
   await invoicePage.evaluate(id=>tcOpenEconomy(id,'entry'),work);
   await invoicePage.click('#ecDirects');
   await invoicePage.locator('.ec-cost-sheet').waitFor();
   await invoicePage.fill('[data-sheet-date]',cut);
   for(const [column,value] of [['offer','90000'],['initial','94000'],['updated','105000']])
    await invoicePage.fill('[data-sheet-column="'+column+'"]',value);
   assert.equal(await invoicePage.locator('[data-sheet-actual]').inputValue(),'40000');
   assert.match(await invoicePage.locator('[data-sheet-remaining]').innerText(),/65.000/);
   await record('2026-11-22',1250);
   await invoicePage.click('[data-sheet-save]');
   await invoicePage.getByText('Se actualizaron los costes registrados. Revisa los importes y vuelve a guardar.',{exact:true}).waitFor({timeout:6000});
   assert.equal(await invoicePage.locator('[data-sheet-actual]').inputValue(),'41250');
   assert.match(await invoicePage.locator('[data-sheet-remaining]').innerText(),/63.750/);
   for(const [column,value] of [['offer','90000'],['initial','94000'],['updated','105000']])
    assert.equal(await invoicePage.locator('[data-sheet-column="'+column+'"]').inputValue(),value);
   assert.equal((await sheets()).length,0,'Stale first save cannot commit an unreviewed revision');
   await invoicePage.click('[data-sheet-save]');
   await invoicePage.waitForFunction(()=>document.querySelector('#ecCellStatus')?.textContent.startsWith('Costes guardados'));
   const revisions=await sheets();assert.equal(revisions.length,1);
   const [saved]=revisions;assert.equal(saved.as_of,cut);
   assert.equal(saved.worksheet_meta.actual_cost,41250);
   assert.equal(saved.worksheet_meta.remaining_cost,63750);
   assert.equal(saved.worksheet_meta.totals.updated,105000);
   assert.equal(await invoicePage.evaluate(async work=>(await readAll('elite_work_economic_entries','work_id=eq.'+work)).reduce((sum,row)=>sum+Number(row.amount),0),work),46250,'One copy of each invoice; the 5,000 after cutoff are not counted in the worksheet');
   console.log('PASS cost worksheet refreshes registered expenses after a concurrent invoice without losing the forecast draft or committing early');
  }finally{await invoicePage.close()}

  await page.evaluate(work=>openPlanning(work),daily.work);
  await page.waitForSelector('#gvProgressSwitch',{state:'attached'});
  await openSecondary(page,'#gvProgressSwitch');
  const resourcePanel=page.locator('[data-resource-panel]');
  await resourcePanel.waitFor();
  await resourcePanel.locator(':scope > summary').click();
  await page.getByRole('heading',{name:'Acumulado de recursos',exact:true}).waitFor();
  await page.locator('.rc-day[data-day="'+daily.date+'"]').waitFor();
  await page.locator('.rc-day[data-day="'+daily.date+'"]').click();
  await page.locator('.rc-detail').getByText('Bomba estacionaria QA',{exact:false}).waitFor();
  const resourceCalendarDefault=await page.evaluate(()=>({filter:document.querySelector('[data-activity]').value,resource:document.querySelector('[data-resource]').selectedOptions[0]?.textContent,total:document.querySelector('.rc-totals strong')?.textContent,svg:!!document.querySelector('[data-resource-chart] svg')}));
  assert.equal(resourceCalendarDefault.filter,'','Resource calendar defaults to all activities');
  assert.match(resourceCalendarDefault.resource,/Bomba estacionaria QA/);
  assert.match(resourceCalendarDefault.total,/2,5/);
  assert(resourceCalendarDefault.svg,'Cumulative chart is visible');
  await page.selectOption('[data-activity]',daily.activity);
  await page.evaluate(()=>gRender());
  await page.waitForFunction(()=>document.querySelector('[data-resource-panel]')?.open===true);
  assert.equal(await page.locator('[data-activity]').inputValue(),daily.activity,'Activity filter and expanded panel survive a progress refresh');
  await page.locator('[data-resource-panel] > summary').click();
  await page.waitForFunction(()=>{const panel=document.querySelector('[data-resource-panel]');return panel&&panel.open===false});
  await page.evaluate(()=>gRender());
  await page.waitForFunction(()=>{const panel=document.querySelector('[data-resource-panel]');return panel&&panel.open===false});
  console.log('PASS Avances y Subcontratas resource calendar: actual daily quantities, cumulative chart, activity filter and open/closed state.');

  assert.deepEqual(errors,[]);console.log('PASS browser: version edit/approval/isolation, three views and references, negative-lag insertion, slider, undo/redo with task identity, weights, deletion, folded complete A3 PDF and mobile/desktop layout.');console.log('QA screenshots: '+dir);
 }finally{if(browser)await browser.close();server.kill()}
})().catch(error=>{console.error(error);process.exit(1)});
