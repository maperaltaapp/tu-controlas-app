/* Real browser + local PostgreSQL only. No account credentials or customer data. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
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

  const gatedContext=url=>url.pathname.endsWith('/rpc/tc_gantt_incident_review_context');
  if(process.env.TC_QA_GANTT_INCIDENT_REVIEW==='1')await page.route(gatedContext,route=>route.fulfill({
   status:404,json:{code:'PGRST202',message:'Could not find function public.tc_gantt_incident_review_context in schema cache'}
  }));
  await page.goto('http://127.0.0.1:'+port);
  await page.waitForFunction(()=>window.qaState&&qaState().plans>0);
  const fixture=await page.evaluate(async()=>{
   const w=NATIVE_WORKS.find(w=>w.name==='Obra de prueba A');
   openPlanning(w.id);
   const calendar=tcCalendarForWork(w.id),rows=gHydrate(gRows()),company=CONTRACTORS.find(c=>c.name==='Equipo de prueba');
   const start=TCWorkCalendar.next(calendar.anchor,calendar),next=TCWorkCalendar.add(start,1,calendar),later=TCWorkCalendar.add(start,2,calendar);
   const phase=(name,date,contractor_id=null)=>({id:crypto.randomUUID(),name,start:date,end:date,duration_days:1,weight:0,
    level:1,depends_on:[],observations:[],request_status:'pending',activity_status:'pending',contractor_id});
   const a=phase('Asignada QA',start,company.id), b=phase('Editar QA',start), c=phase('Arrastrar QA',later,company.id), d=phase('Edición global QA',start);
   rows.forEach(p=>{p.contractor_id=null});rows.push(a,b,c,d);
   const leaves=TCGantt.leaves(rows);
   const portion=Math.floor(10000/leaves.length);
   leaves.forEach((p,i)=>{p.weight=(i===leaves.length-1?10000-portion*(leaves.length-1):portion)/100});
   if(!await gCommit(rows,{reschedule:false,reason:'Preparación aislada'}))throw Error(G2.message);
   return {work:w.id,a:a.id,b:b.id,c:c.id,d:d.id,start,next,later,company:company.id,revision:planOf(w.id).revision};
  });
  const state=()=>page.evaluate(async ({work,b,c})=>{
   const saved=(await readAll('elite_work_plans','work_id=eq.'+work))[0];
   return [saved.revision,saved.phases.find(p=>p.id===b).contractor_id,saved.phases.find(p=>p.id===c).start];
  },fixture);
  await page.evaluate(id=>gEdit(id),fixture.b);
  await page.selectOption('#gaContractor',fixture.company);
  await page.locator('#gActivityForm button.dark').click();
  const dialog=page.locator('#tcGanttOverlapReview');
  await dialog.waitFor();
  const warningText=await dialog.innerText();assert.match(warningText,/Asignada QA/);assert.match(warningText,/Editar QA/);
  await dialog.getByRole('button',{name:'Modificar',exact:true}).click();
  await dialog.waitFor({state:'detached'});
  assert.equal(await page.locator('#gaContractor').inputValue(),fixture.company);
  assert.deepEqual(await state(),[fixture.revision,null,fixture.later]);
  await page.locator('#gActivityForm button.dark').click();
  await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
  await page.locator('#gActivityForm').waitFor({state:'detached'});
  assert.deepEqual(await state(),[fixture.revision+1,fixture.company,fixture.later]);

  const bar=page.locator('[data-bar="'+fixture.c+'"]');
  await bar.click();
  await bar.evaluate(el=>el.scrollIntoView({block:'nearest',inline:'nearest'}));
  const box=await bar.boundingBox();
  const delta=await page.evaluate(({start,later})=>(gDay(start)-gDay(later))*Number(document.querySelector('.g-sheet').dataset.px),fixture);
  await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
  await page.mouse.down();
  await page.mouse.move(box.x+box.width/2+delta,box.y+box.height/2,{steps:5});
  await page.mouse.up();
  await dialog.waitFor();
  assert.match(await dialog.innerText(),/Arrastrar QA/);
  await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
  await page.waitForFunction(()=>!G2.busy&&G2.message.includes('Guardado'));
  assert.deepEqual(await state(),[fixture.revision+2,fixture.company,fixture.start]);
  const field=await page.evaluate(({work,d})=>{
   const index=planOf(work).phases.findIndex(p=>p.id===d);
   editPlan(work);
   return '#phaseContractor'+index;
  },fixture);
  await page.selectOption(field,fixture.company);
  await page.locator('#planForm button[type=submit]').click();
  try{await dialog.waitFor({timeout:5000});}catch(error){
   throw Error('Global editor: '+JSON.stringify(await page.locator('#taskDialog').innerText()).slice(-1800),{cause:error});
  }
  await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
  await page.waitForFunction(({work,d,company})=>planOf(work).phases.find(p=>p.id===d)?.contractor_id===company,fixture);
  await page.setViewportSize({width:390,height:900});
  await page.evaluate(({d,next})=>gChange(d,'start',next),fixture);
  await page.waitForFunction(({work,d,next})=>planOf(work).phases.find(p=>p.id===d)?.start===next,fixture);
  const inline=page.evaluate(({d,start})=>gChange(d,'start',start),fixture);
  await dialog.waitFor();
  assert(await dialog.evaluate(el=>el.getBoundingClientRect().width<=innerWidth),'Review fits a mobile viewport');
  await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
  await inline;
  await page.waitForFunction(({work,d,start})=>planOf(work).phases.find(p=>p.id===d)?.start===start,fixture);
  await page.evaluate(async({d,c,next,work})=>{
   await gChange(d,'start',next);
   const rows=gHydrate(gRows());
   rows.find(r=>r.id===c).calendar_anchor=true;
   if(!await gCommit(rows,{reschedule:false}))throw Error(G2.message);
   tcEditWorkCalendar(work);
  },fixture);
  const old=await state();
  await page.fill('#wcAnchor',fixture.next);
  await page.locator('#wcPreview').click();
  await page.locator('#wcSave').click();
  await dialog.getByRole('button',{name:'Modificar',exact:true}).click();
  assert.equal(await page.locator('#wcAnchor').inputValue(),fixture.next);
  assert.deepEqual(await state(),old);
  await page.locator('#wcSave').click();
  await dialog.getByRole('button',{name:'Aplicar igualmente'}).click();
  await page.locator('#wcForm').waitFor({state:'detached'});
  assert.deepEqual(await state(),[old[0]+1,fixture.company,fixture.next]);
  await page.evaluate(date=>tcEditSharedHolidays(date),fixture.next);
  await page.fill('#shName','Festivo ficticio compartido');
  await page.selectOption('#shWorking','false');
  await page.locator('#shAdd').click();
  await page.locator('#shPreview').click();
  await page.locator('#shSave').click();
  await dialog.getByRole('button',{name:'Modificar',exact:true}).click();
  assert.deepEqual(await state(),[old[0]+1,fixture.company,fixture.next]);
  await page.locator('#shSave').click();
  await dialog.getByRole('button',{name:'Aplicar igualmente'}).click();
  await page.locator('#shForm').waitFor({state:'detached'});
  assert.deepEqual(await state(),[old[0]+2,fixture.company,fixture.later]);
  const remoteDate=await page.evaluate(({work,d,company})=>{
   openPlanning(work);
   const other=WORK_PLANS.find(p=>p.work_id!==work&&p.phases.some(r=>r.contractor_id===company));
   const phase=other.phases.find(r=>r.contractor_id===company);
   const local=tcCalendarForWork(work),remote=tcCalendarForWork(other.work_id);
   let date=phase.start;
   while(date<=phase.end&&(!TCWorkCalendar.working(date,local)||!TCWorkCalendar.working(date,remote)))date=gDate(gDay(date)+1);
   if(date>phase.end)throw Error('QA necesita un día laborable común');
   gEdit(d);
   return date;
  },fixture);
  await page.fill('#gaStart',remoteDate);
  await page.locator('#gActivityForm button.dark').click();
  const existingReview=page.locator('#gaAvailability');
  await existingReview.waitFor();
  assert.match(await existingReview.innerText(),/Edición global QA/);
  assert.match(await existingReview.innerText(),/Trabajo simultáneo/);
  await page.fill('#gaReason','Confirmado en la misma revisión de disponibilidad');
  const seen=[];
  await page.route('**/rest/v1/rpc/tc_save_gantt_reviewed',async route=>{
   seen.push(route.request().postDataJSON().accepted_overlaps);
   await route.continue();
  });
  await page.locator('#gActivityForm button.dark').click();
  await page.locator('#gActivityForm').waitFor({state:'detached'});
  assert.equal(await dialog.count(),0,'The same pair does not raise a second dialog');
  assert.equal(seen.length,1);assert(seen[0]?.length,'The exact reviewed pairs reach PostgreSQL');
  const globalFields=await page.evaluate(async({work,b,company,remoteDate})=>{
   const rows=gHydrate(gRows()),row=rows.find(p=>p.id===b);
   row.contractor_id=null;
   row.start=row.end=remoteDate;
   if(!await gCommit(rows,{reschedule:false,reason:'Preparación aislada'}))throw Error(G2.message);
   await eliteRequest('/rest/v1/elite_incidents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({
    contractor_id:company,incident_date:planningToday(),description:'Incidencia ficticia de disponibilidad'
   })});
   const index=planOf(work).phases.findIndex(p=>p.id===b);
   editPlan(work);
   return '#phaseContractor'+index;
  },{...fixture,remoteDate});
  await page.selectOption(globalFields,fixture.company);
  await page.locator('#planForm button[type=submit]').click();
  const combined=page.locator('#planAssignmentReview');
  await combined.getByText('Conflicto de disponibilidad',{exact:true}).waitFor();
  assert.match(await combined.innerText(),/Incidencia ficticia de disponibilidad/);
  assert.match(await combined.innerText(),/Trabajo simultáneo/);
  seen.length=0;
  await page.fill('#overrideReason','Confirmado en revisión global');
  await page.locator('#overridePlan').click();
  await combined.waitFor({state:'detached'});
  assert.equal(await dialog.count(),0);
  assert.equal(seen.length,1);assert(seen[0]?.length);
  await page.unroute('**/rest/v1/rpc/tc_save_gantt_reviewed');
  const quick=await page.evaluate(async({work,a,b,d,company,remoteDate})=>{
   const calendar=tcCalendarForWork(work),rows=gHydrate(gRows()),first=rows.find(p=>p.id===a),second=rows.find(p=>p.id===b);
   const from=TCWorkCalendar.add(remoteDate,20,calendar),next=TCWorkCalendar.add(from,1,calendar),target=TCWorkCalendar.add(from,3,calendar);
   rows.find(p=>p.id===d).contractor_id=null;
   Object.assign(first,{start:from,end:from,duration_days:1,depends_on:[],dependency_links:[],lag_days:0,calendar_anchor:false});
   Object.assign(second,{start:next,end:next,duration_days:1,depends_on:[a],dependency_links:[{id:a,type:'FS',lag:0}],lag_days:0,calendar_anchor:false});
   if(!await gCommit(rows,{reschedule:false,reason:'Preparación aislada'}))throw Error(G2.message);
   return {work,a,b,company,from,next,target,revision:planOf(work).revision};
  },{...fixture,remoteDate});
  let quickWrites=0;
  await page.route(/\/rpc\/(tc_save_gantt_reviewed|elite_save_gantt)$/,route=>{quickWrites++;return route.continue()});
  const stopped=page.evaluate(({a,target})=>gChange(a,'start',target),quick);
  try{await dialog.getByText('Incidencia ficticia de disponibilidad',{exact:true}).waitFor({timeout:8000});}catch(error){
   const observed=await page.evaluate(({work,a,b})=>({message:G2.message,view:tcGanttViewIdentity(),busy:G2.busy,revision:planOf(work).revision,
    changed:(G2.draft||planOf(work).phases).filter(p=>p.id===a||p.id===b).map(p=>[p.start,p.end,p.contractor_id]),
    capacity:ElitePlanning.capacity(capacityPlans(),CONTRACTORS),dialog:document.querySelector('#tcGanttOverlapReview')?.textContent}),quick);
   throw Error('Quick review: '+JSON.stringify({quickWrites,...observed}),{cause:error});
  }
  assert.equal(quickWrites,0,'No Gantt write request before confirming');
  await dialog.getByRole('button',{name:'Modificar',exact:true}).click();
  await stopped;
  assert.equal(quickWrites,0);
  assert.equal(await page.evaluate(({work,revision})=>planOf(work).revision===revision,quick),true);
  await page.getByRole('button',{name:'Revisar disponibilidad'}).click();
  await dialog.getByText('Incidencia ficticia de disponibilidad',{exact:true}).waitFor();
  await page.evaluate(async({company})=>{
   await eliteRequest('/rest/v1/elite_incidents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({
    contractor_id:company,incident_date:planningToday(),description:'Incidencia posterior a la vista rápida'
   })});
  },quick);
  await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
  await dialog.getByText('Incidencia posterior a la vista rápida',{exact:true}).waitFor();
  assert.equal(quickWrites,0);
  await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
  await page.waitForFunction(({work,revision})=>planOf(work).revision===revision+1,quick);
  const confirmed=await page.evaluate(async({work,a,b})=>{
   const [saved]=await readAll('elite_work_plans','work_id=eq.'+work);
   return [a,b].map(id=>saved.phases.find(row=>row.id===id)).map(row=>[row.start,row.company_incident_review?.count]);
  },quick);
  assert.equal(quickWrites,1);
  assert.equal(confirmed[0][0],quick.target);
  assert.notEqual(confirmed[1][0],quick.next);
  assert(confirmed.every(row=>row[1]===2),'Both revised assignments retain the two incident approvals');
  const multi=await page.evaluate(async({work,a,b,d,company,remoteDate})=>{
   const [other]=await eliteRequest('/rest/v1/elite_contractors',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({name:'Segunda contrata de propagación QA',kind:'subcontractor',capacity:2})});
   if(!other?.id)throw Error('No se pudo preparar la segunda contrata ficticia');
   await eliteRequest('/rest/v1/elite_incidents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({
    contractor_id:other.id,incident_date:planningToday(),description:'Incidencia de la segunda contrata'
   })});
   await load();openPlanning(work);
   const calendar=tcCalendarForWork(work),rows=gHydrate(gRows()),main=rows.find(p=>p.id===d),successor=rows.find(p=>p.id===b);
   const from=TCWorkCalendar.add(remoteDate,30,calendar),next=TCWorkCalendar.add(from,1,calendar);
   Object.assign(main,{start:from,end:from,duration_days:1,depends_on:[],dependency_links:[],lag_days:0,calendar_anchor:false,contractor_id:company});
   Object.assign(successor,{start:next,end:next,duration_days:1,depends_on:[d],dependency_links:[{id:d,type:'FS',lag:0}],lag_days:0,calendar_anchor:false,contractor_id:other.id});
   if(!await gCommit(rows,{reschedule:false,reason:'Preparación aislada'}))throw Error(G2.message);
   gEdit(d);
   return {work,d,b,from,next,company,other:other.id,remoteDate,revision:planOf(work).revision};
  },{...fixture,remoteDate});
  quickWrites=0;
  await page.fill('#gaStart',multi.remoteDate);
  await page.locator('#gActivityForm button.dark').click();
  const group=page.getByRole('group',{name:'Avisos para esta asignación'});
  await group.getByText('Conflicto de disponibilidad',{exact:true}).waitFor();
  await group.getByText('Incidencia de la segunda contrata',{exact:true}).waitFor();
  await group.getByText('Incidencia posterior a la vista rápida',{exact:true}).waitFor();
  assert.equal(quickWrites,0);
  assert.equal(await dialog.count(),0,'The second contractor is shown in the same editor');
  await page.fill('#gaReason','QA: validar los dos equipos y el límite');
  await page.locator('#gActivityForm button.dark').click();
  await page.locator('#gActivityForm').waitFor({state:'detached'});
  const both=await page.evaluate(async({work,d,b})=>{
   const [plan]=await readAll('elite_work_plans','work_id=eq.'+work);
   return [d,b].map(id=>plan.phases.find(row=>row.id===id)).map(p=>[p.start,p.company_incident_review?.company_id,p.company_incident_review?.count]);
  },multi);
  assert.equal(quickWrites,1);
  assert.deepEqual(both[0],[multi.remoteDate,multi.company,2]);
  assert.notEqual(both[1][0],multi.next);
  assert.deepEqual(both[1].slice(1),[multi.other,1]);
  if(process.env.TC_QA_GANTT_INCIDENT_REVIEW==='1'){
   const race=await page.evaluate(async({work,d,b,other})=>{
    const rows=gHydrate(gRows()),successor=rows.find(p=>p.id===b);
    rows.find(p=>p.id===d).contractor_id=null;
    if(!await gCommit(rows,{reschedule:false,reason:'Preparación aislada'}))throw Error(G2.message);
    const target=TCWorkCalendar.add(successor.start,2,tcCalendarForWork(work));
    return {work,b,other,target,revision:planOf(work).revision};
   },multi);
   await page.unroute(gatedContext);
   const endpoint=url=>url.pathname.endsWith('/rpc/tc_save_gantt_assignments_reviewed');
   let writes=0,legacyWrites=0;
   await page.route(/\/rpc\/(tc_save_gantt_reviewed|elite_save_gantt)$/,route=>{legacyWrites++;return route.continue()});
   await page.route(endpoint,async route=>{
    writes++;
    assert.match(route.request().postDataJSON().incident_context,/^[a-f0-9]{64}$/);
    if(writes===1)await page.evaluate(async({other})=>{
     await eliteRequest('/rest/v1/elite_incidents',{method:'POST',body:JSON.stringify({contractor_id:other,
      incident_date:planningToday(),description:'Incidencia después de revisar el Gantt QA'})});
    },race);
    return route.continue();
   });
   const change=page.evaluate(({b,target})=>gChange(b,'start',target),race);
   await dialog.getByText('Incidencia de la segunda contrata',{exact:true}).waitFor();
   await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
   await change;
   assert.equal(await page.evaluate(()=>G2.message),'Las incidencias de la planificación cambiaron. Revisa antes de guardar.');
   assert.equal(await page.evaluate(({work,revision})=>!!G2.draft&&planOf(work).revision===revision,race),true);
   assert.equal(writes,1);assert.equal(legacyWrites,0);
   await page.locator('#gRetryDraft').click();
   await dialog.getByText('Incidencia después de revisar el Gantt QA',{exact:true}).waitFor();
   await dialog.getByRole('button',{name:'Asignar igualmente'}).click();
   await page.waitForFunction(({work,revision})=>planOf(work).revision===revision+1,race);
   assert.equal(writes,2);assert.equal(legacyWrites,0);
   await page.unroute(endpoint);
   console.log('PASS: late Gantt incident blocks the normalized save and linked tasks; fresh review retries the exact draft.');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS: editing, drag, calendars and common holidays; quick assignment checks propagated dates and prevents a write before fresh approval.');
 }finally{if(browser)await browser.close();server.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
