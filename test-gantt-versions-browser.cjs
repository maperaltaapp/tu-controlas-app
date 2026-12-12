Warning: truncated output (original token count: 95826)
Total output lines: 4993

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
  await page.waitForTimeout(300);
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
  assert(await page.locator('.gv-planned').count()>0,'Leaving comparison restores the previous reference visibility');
  assert.equal(await page.locator('.g-grid-row .g-name b').first().evaluate(el=>getComputedStyle(el).userSelect),'none');
  await page.setViewportSize({width:390,height:900});
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   const compact=await page.evaluate(()=>{
    const compare=document.querySelector('.gv-reference-menu summary'),progress=document.querySelector('#gvProgressSwitch');
    const a=compare.getBoundingClientRect(),b=progress.getBoundingClientRect();
    return {sameRow:Math.abs(a.top-b.top),height:Math.abs(a.height-b.height),width:b.width,available:progress.parentElement.clientWidth,weight:getComputedStyle(progress).fontWeight,compareWeight:getComputedStyle(compare).fontWeight};
   });
   assert(compact.sameRow<=2,'Comparison and progress share one toolbar row at '+width);
   assert(compact.height<=3,'Secondary actions have coherent height at '+width);
   assert(compact.width<compact.available-20,'Progress action is compact at '+width);
   assert.equal(compact.weight,compact.compareWeight);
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
  await page.click('button[onclick="gNew()"]');await page.fill('#gvName','Actividad insertada QA');await page.selectOption('#gvPre',pre);await page.fill('#gvLag','-1');await page.click('#gvNewActivity button.dark');await page.waitForFunction(count=>planOf(G2.work).phases.length===count+1,before.count);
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
  await page.click('button[onclick="gNew()"]');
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
  await page.click('button[onclick="gNew()"]');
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
  await page.click('#gvProgressSwitch');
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
  await page.click('#gvProgressSwitch');
  const returned=await page.locator('#gBoard').evaluate(board=>({left:board.scrollLeft,top:board.scrollTop}));
  assert.deepEqual(returned,position);

  // The actual RPC writes to the isolated database, then Chromium loses its response.
  await page.click('#gvProgressSwitch');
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
  await page.click('#gvProgressSwitch');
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
  await page.click('#gvProgressSwitch');

  const protectedBefore=await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions));
  await page.selectOption('#gvKind','planned');
  const protectedView=await page.locator('#gvVersion').inputValue();
  await page.click('#gvProgressSwitch');
  const outsideRevision=await page.evaluate(()=>planOf(G2.work).revision);
  await page.locator('[data-gv-activate="'+created.id+'"]').click();
  await page.evaluate(id=>{const input=document.querySelector('[data-gv-progress="'+id+'"]');input.value='45';input.dispatchEvent(new Event('input',{bubbles:true}))},created.id);
  await page.getByRole('columnheader',{name:'Subcontrata',exact:true}).click();
  await page.waitForFunction(rev=>planOf(G2.work).revision===rev+1,outsideRevision);
  assert.equal(await page.evaluate(id=>gProgress(planOf(G2.work).phases.find(p=>p.id===id)),created.id),45);
  await page.locator('.gv-progress-bar.is-editing').waitFor({state:'detached'});
  assert.equal(await page.evaluate(()=>JSON.stringify(planOf(G2.work).reference_versions)),protectedBefore);
  await page.click('#gvProgressSwitch');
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
  await page.click('#gPrintButton');await page.waitForSelector('#gpForm');await page.fill('#gpTitle','QA Gantt completo');await page.click('#gpForm > button.light');await page.waitForSelector('#gpDownload');const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#gpDownload').click()]);const file=path.join(dir,'gantt.pdf');await download.saveAs(file);const pdf=fs.readFileSync(file,'latin1');assert(pdf.includes('/Count 1'));assert(pdf.includes('QA Gantt completo'));assert(pdf.includes('Actividad insertada QA'));assert(pdf.includes('contractual V0'));assert(pdf.includes('planificada V1'));await page.evaluate(()=>closeTaskDialog());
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
  await page.getByRole('button',{name:'Importar Excel/CSV'}).click();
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
  await page.getByRole('button',{name:'Importar Excel/CSV'}).click();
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
  await page.locator('#incNew').click();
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
  await page.locator('#incNew').click();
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
  await page.fill('#incSearch','aridós fin incidencia');
  await page.locator('#incSummary').getByText('1 incidencia',{exact:true}).waitFor();
  assert.equal(await generalIncident.count(),0,'Search matches the full text and company name without accents');
  await page.fill('#incFrom',incidentDay);await page.fill('#incTo',incidentDay);
  await page.selectOption('#incState','resolved');
  assert.equal(await page.locator('[data-incident]').count(),0);
  assert.equal(await page.locator('#incExport').isVisible(),false);
  await page.selectOption('#incState','open');
  await page.fill('#incTo','2000-01-01');
  assert((await page.locator('#incSummary').innerText()).includes('debe ser anterior'));
  assert.equal(await page.locator('#incExport').isVisible(),false);
  await page.fill('#incTo',incidentDay);
  assert(await page.locator('.tc-incident-filters').evaluate(el=>[...el.querySelectorAll('input,select')].every(input=>input.getBoundingClientRect().right<=innerWidth+2)));
  const downloadedIncident=page.waitForEvent('download');
  await page.locator('#incExport').click();
  const incidentCsv=fs.readFileSync(await (await downloadedIncident).path(),'utf8');
  assert(incidentCsv.includes(longIncident));assert(incidentCsv.includes('Aridos QA'));assert(!incidentCsv.includes('Entrega incompleta QA'));assert.equal(incidentCsv.split('\r\n').length,3);
  assert.equal(await page.locator('#incSearch').inputValue(),'aridós fin incidencia');
  await page.fill('#incSearch','');await page.fill('#incFrom','');await page.fill('#incTo','');await page.selectOption('#incState','all');
  console.log('PASS Incidencias: search, dates, status and CSV share the same scope and preserve the original long description at 320px');
  await page.selectOption('#incWork',{label:'Obra de prueba A'});await workIncident.waitFor();
  const incidentWork=await page.locator('#incWork').inputValue();
  await journalNav.getByRole('button',{name:'Partes',exact:true}).click();
  await page.locator('#reportWork').waitFor();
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
  await page.click('#gvProgressSwitch');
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
  await page.click('#gvProgressSwitch');
  assert.equal(await page.locator('.g-grid-row [data-gv-resources]').count(),0);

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
  await page.click('#gvProgressSwitch');
  assert((await companyCell.innerText()).includes(renameQA));
  await companyCell.click();
  assert.match(await page.locator('[data-gantt-resource="'+reviewed.id+'"]').innerText(),/^Áridos del registro QA/);
  await page.locator('#closeTask').click();
  await page.click('#gvProgressSwitch');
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
  await page.selectOption('#reportCompany',companyId);
  assert.equal(await page.locator('[data-report-id]').count(),1);
  assert((await page.locator('[data-report-id]').innerText()).includes('Aridos QA'));
  const historyNote=page.locator('.tc-report-observations');
  await historyNote.waitFor({timeout:5000});
  assert.equal(await historyNote.innerText(),'Seguimiento del parte QA');
  assert.equal(await historyNote.evaluate(el=>getComputedStyle(el).webkitLineClamp),'2');
  await page.setViewportSize({width:390,height:900});
  const search=page.locator('#reportSearch'),csvButton=page.locator('#reportExportCsv');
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

  const pendingCsv=page.waitForEvent('download');
  await page.getByRole('button',{name:'Descargar CSV',exact:true}).click();
  const csvDownload=await pendingCsv;
  assert.match(csvDownload.suggestedFilename(),/^TU-CONTROLAS-partes-.*\.csv$/);
  const exported=fs.readFileSync(await csvDownload.path(),'utf8');
  assert(exported.includes('Aridos QA'));
  assert(exported.includes('"Bomba estacionaria QA";"2,5";"h"'));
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
  await page.selectOption('#reportWork',daily.work);
  await page.locator('[data-report-id]').waitFor();
  assert.equal(await page.locator('.tc-report-work').count(),0);
  a…45826 tokens truncated…cator('[data-batch-field="activity_name"]').count(),1);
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
  await page.locator('button[onclick="gNew()"]').first().click();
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
   await page.locator('button[onclick="gNew()"]').first().click();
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
  await page.locator('#gvCloseCompare').click();
  assert.match(await labelOf('contractual'),/Contractual V2 · Aprobada/);
  assert.match(await labelOf('planned'),/Planificación V1 · Aprobada/);
  await page.locator('#gPrintButton').click();
  await page.locator('#gpForm > button.light').click();
  const [referencePrint]=await Promise.all([page.waitForEvent('download'),page.locator('#gpDownload').click()]);
  const comparisonPDF=fs.readFileSync(await referencePrint.path(),'latin1');
  assert(comparisonPDF.includes('/Count 1')&&comparisonPDF.includes('contractual V2')&&comparisonPDF.includes('planificada V1'));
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
   await backupPage.getByRole('button',{name:'Exportar mis datos',exact:true}).click();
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
   await choose('Verificar copia');await status('Huella SHA-256 correcta');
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
   await choose('Simular recuperación');await status('Cuenta CON DATOS');
   assert.equal(recoveryReads.size,23);assert.equal(recoveryRequests,0);
   await choose('Recuperar copia');await status('ya contiene datos');
   assert.equal(recoveryRequests,0);assert.equal(restorePrompts,0);
   destinationOccupied=false;
   await choose('Simular recuperación');await status('Cuenta sin datos');
   assert.equal(recoveryRequests,0);
   restoreText='CANCELAR';
   await choose('Recuperar copia');await status('Recuperación cancelada');
   assert.equal(recoveryRequests,0);assert.equal(restorePrompts,1);
   restoreText='RESTAURAR';
   await choose('Recuperar copia');await status('Recuperación confirmada: 4 registros de 23 tablas');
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
   const file=historicalPage.waitForEvent('download');
   await historicalPage.getByRole('button',{name:'Descargar CSV',exact:true}).click();
   const csv=fs.readFileSync(await (await file).path(),'utf8');
   assert(csv.includes('"Ferrallistas anteriores QA";"2";"operario";"Registro anterior · 7,5 h por operario"'));
   assert(csv.includes('"Grúa oruga anterior QA";"1";"máquina";"Registro anterior · 1 día por máquina"'));
   assert(csv.includes('Cimentación antigua QA'));
   assert.equal(csv.trim().split('\r\n').length,5,'General row and separate resource rows');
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
   const full=historicalPage.waitForEvent('download');await historicalPage.getByRole('button',{name:'Descargar CSV',exact:true}).click();
   const all=fs.readFileSync(await (await full).path(),'utf8');
   assert(all.includes('Jornada ficticia 124')&&all.includes('Cimentación antigua QA'));
   assert.equal(all.trim().split('\r\n').length,129,'CSV includes all filtered rows and legacy resources, not just page');
   await pager.getByRole('button',{name:'Anteriores'}).click();
   assert.equal(await info.innerText(),'51–100 de 125 partes');
   await search.fill('ferrallistas anteriores');
   assert.equal(await rows.count(),1);
   assert.equal(await rows.first().getAttribute('data-report-id'),historical.id);
   assert(await pager.isHidden());
   await search.fill('');
   assert.equal(await info.innerText(),'1–50 de 125 partes','Changing text resets the page');
   assert.equal(await rows.count(),50);
   console.log('PASS report pagination: 125 results, bounded DOM, stable refresh, cross-page search and complete CSV.');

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
    assert(await historicalPage.locator('#reportExportCsv').isHidden(),'Pending scope cannot export old results');
    await search.fill('histórico archivado');
    await search.evaluate(el=>el.setSelectionRange(10,10));
   }finally{releaseDate()}
   await rows.filter({hasText:'Parte histórico archivado QA'}).waitFor();
   assert.equal(await rows.count(),1);
   assert.deepEqual(await search.evaluate(el=>[document.activeElement===el,el.value,el.selectionStart]),[true,'histórico archivado',10]);
   assert.equal(await reportDay.inputValue(),'2021-06-11');
   assert(await historicalPage.locator('#reportExportCsv').isVisible());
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
    assert(await historicalPage.locator('#reportExportCsv').isHidden());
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
    assert(await historicalPage.locator('#reportExportCsv').isHidden());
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
   await incidentPage.locator('#closeTask').click();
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
   await invoicePage.locator('button[onclick="gNew()"]').first().click();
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

  assert.deepEqual(errors,[]);console.log('PASS browser: version edit/approval/isolation, three views and references, negative-lag insertion, slider, undo/redo with task identity, weights, deletion, folded complete A3 PDF and mobile/desktop layout.');console.log('QA screenshots: '+dir);
 }finally{if(browser)await browser.close();server.kill()}
})().catch(error=>{console.error(error);process.exit(1)});
