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
  assert.deepEqual(errors,[]);
  console.log('PASS: individual and global editors, inline date saves and pointer drag; cancel preserves draft and explicit acceptance persists.');
 }finally{if(browser)await browser.close();server.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
