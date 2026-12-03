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
  const page=await browser.newPage({viewport:{width:1366,height:900}}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async dialog=>{assert(!dialog.message().startsWith('Las dependencias reprogramarán'),'No routine date confirmation');await dialog.accept()});
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&qaState().plans>0);await page.evaluate(()=>openPlanningWorks());await page.waitForFunction(()=>document.querySelector('#gvKind')&&document.querySelector('#gBoard'));
  await page.waitForTimeout(300);
  await page.evaluate(async()=>{const rows=gHydrate(gRows());for(const row of rows)row.contractor_id=null;await gCommit(rows,{reschedule:false,reason:'QA: prueba aislada sin asignaciones'})});
  const operational=await page.evaluate(()=>JSON.stringify(planOf(G2.work).phases));
  async function approve(){await page.click('#gvApprove');await page.fill('#gvTimeImpact','Sin variación autorizada');await page.fill('#gvCostImpact','Sin costes vinculados');await page.click('#gvRevision button.dark');await page.waitForFunction(()=>!document.querySelector('#gvRevision'));}
  await page.selectOption('#gvKind','contractual');await page.click('#gvNew');await page.fill('#gvTitle','Contrato QA V0');await page.fill('#gvScope','Alcance QA');await page.fill('#gvReason','Original cliente QA');await page.click('#gvRevision button.dark');await page.waitForFunction(()=>!document.querySelector('#gvRevision'));
  assert((await page.locator('#gvVersion').innerText()).includes('Borrador'));
  const leaf=await page.evaluate(()=>gRows().find(p=>!TCGantt.isGroup(gRows(),p)).id);
  await page.evaluate(id=>gEdit(id),leaf);await page.fill('#gaName','Nombre contractual independiente');await page.click('#gActivityForm button.dark');await page.waitForFunction(()=>!document.querySelector('#gActivityForm'));
  assert.equal(await page.evaluate(()=>JSON.stringify(planOf(G2.work).phases)),operational,'Reference edit never writes operational phases');
  await approve();assert((await page.locator('#gvVersion').innerText()).includes('Aprobada'));await page.screenshot({path:path.join(dir,'gantt-contractual.png')});await page.evaluate(id=>gSelectRow(id),leaf);assert(await page.locator('.g-grid-row[data-row="'+leaf+'"] input[type=date]').evaluateAll(els=>els.every(el=>el.disabled)),'Approved reference dates remain disabled after selection');await page.evaluate(id=>gEdit(id),leaf);assert.equal(await page.locator('#gActivityForm').count(),0,'Approved version is protected');
  await page.selectOption('#gvKind','planned');await page.click('#gvNew');await page.fill('#gvTitle','Planificación QA V1');await page.fill('#gvScope','Alcance QA');await page.fill('#gvReason','Revisión planificada QA');await page.click('#gvRevision button.dark');await page.waitForFunction(()=>!document.querySelector('#gvRevision'));await approve();assert((await page.locator('#gvVersion').innerText()).includes('V1'));
  await page.selectOption('#gvKind','updated');assert(await page.locator('.gv-contractual').count()>0);assert(await page.locator('.gv-planned').count()>0);
  const plannedToggle=page.locator('button[data-gv-toggle="planned"]');
  assert.equal(await plannedToggle.getAttribute('aria-pressed'),'true');
  await plannedToggle.click();
  assert.equal(await plannedToggle.getAttribute('aria-pressed'),'false');
  assert.equal(await page.locator('.gv-planned').count(),0);
  await plannedToggle.click();
  assert(await page.locator('.gv-planned').count()>0);
  assert.equal(await page.locator('.g-grid-row .g-name b').first().evaluate(el=>getComputedStyle(el).userSelect),'none');
  await page.setViewportSize({width:390,height:900});
  const headerHeight=await page.locator('.elite-header').evaluate(el=>el.offsetHeight);
  assert(headerHeight<=106,'Mobile header exceeds two compact rows');
  await page.evaluate(()=>eliteNavigate('tasks'));
  assert.equal(await page.locator('.elite-header').evaluate(el=>el.offsetHeight),headerHeight,'Header height changes between tools');
  await page.setViewportSize({width:1366,height:900});
  await page.evaluate(()=>openPlanningWorks());
  await page.waitForSelector('#gvKind');
  const pre=await page.evaluate(()=>gRows().filter(p=>!TCGantt.isGroup(gRows(),p))[1].id),before=await page.evaluate(()=>({rev:planOf(G2.work).revision,count:gRows().length,ids:OWN_TASKS.map(t=>t.id)}));
  await page.click('button[onclick="gNew()"]');await page.fill('#gvName','Actividad insertada QA');await page.selectOption('#gvPre',pre);await page.fill('#gvLag','-1');await page.click('#gvNewActivity button.dark');await page.waitForFunction(count=>planOf(G2.work).phases.length===count+1,before.count);
  const created=await page.evaluate(()=>gRows().find(p=>p.name==='Actividad insertada QA'));assert.equal(created.dependency_links[0].lag,-1);
  await page.getByLabel('Deshacer',{exact:true}).click();await page.waitForFunction(count=>planOf(G2.work).phases.length===count,before.count);
  await page.getByLabel('Rehacer',{exact:true}).click();await page.waitForFunction(count=>planOf(G2.work).phases.length===count+1,before.count);
  assert.equal(await page.evaluate(id=>gRows().find(p=>p.id===id).task_id,created.id),created.task_id,'Redo reuses the same task');
  const revision=await page.evaluate(()=>planOf(G2.work).revision);
  await page.evaluate(id=>{const el=document.querySelector('.g-grid-row[data-row="'+id+'"] input[type=range]');for(const percent of [10,20,35,55]){el.value=String(percent);el.dispatchEvent(new Event('input',{bubbles:true}))}el.dispatchEvent(new Event('change',{bubbles:true}))},created.id);
  await page.waitForFunction(rev=>planOf(G2.work).revision===rev+1,revision);assert.equal(await page.evaluate(id=>gProgress(gRows().find(p=>p.id===id)),created.id),55);
  await page.locator('#gBoard').focus();await page.keyboard.press('Control+z');await page.waitForFunction(id=>gProgress(gRows().find(p=>p.id===id))!==55,created.id);
  await page.click('#gWeights');await page.locator('[data-gv-weight="0"]').fill('20');await page.locator('[data-gv-weight="0"]').dispatchEvent('change');assert((await page.locator('#gvWeightTotal').innerText()).includes('100.00'));await page.click('#gvWeights button.dark');await page.waitForFunction(()=>!document.querySelector('#gvWeights'));assert.equal(await page.evaluate(()=>TCGantt.leaves(gRows()).find(p=>!p.milestone).weight),20);
  await page.evaluate(id=>gSelectRow(id),created.id);await page.click('[data-g-action=delete]');await page.waitForFunction(id=>!gRows().some(p=>p.id===id),created.id);await page.getByLabel('Deshacer',{exact:true}).click();await page.waitForFunction(id=>gRows().some(p=>p.id===id),created.id);assert.equal(await page.evaluate(id=>gRows().find(p=>p.id===id).task_id,created.id),created.task_id);
  await page.locator('[data-gv-collapse]').first().click();assert(await page.locator('.g-grid-row[hidden]').count()>0);
  await page.evaluate(()=>gPrint());await page.waitForSelector('#gpForm');await page.fill('#gpTitle','QA Gantt completo');await page.click('#gpForm > button.light');await page.waitForSelector('#gpDownload');const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#gpDownload').click()]);const file=path.join(dir,'gantt.pdf');await download.saveAs(file);const pdf=fs.readFileSync(file,'latin1');assert(pdf.includes('/Count 1'));assert(pdf.includes('QA Gantt completo'));assert(pdf.includes('Actividad insertada QA'));assert(pdf.includes('contractual V0'));assert(pdf.includes('planificada V1'));await page.evaluate(()=>closeTaskDialog());
  await page.locator('[data-gv-collapse]').first().click();for(const width of [320,360,390,768,850,1366,1920,2560,3440]){await page.setViewportSize({width,height:900});await page.waitForTimeout(250);const box=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,board:document.querySelector('#gBoard').getBoundingClientRect().height}));if(box.overflow>1)console.error('Overflow details',width,box,await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(e=>{const r=e.getBoundingClientRect();return r.right>document.documentElement.clientWidth+1&&getComputedStyle(e).position!=='absolute'&&!e.closest('#gBoard')}).map(e=>({tag:e.tagName,id:e.id,cls:e.className,width:e.getBoundingClientRect().width,right:e.getBoundingClientRect().right})).slice(0,20)));assert(box.overflow<=1,'Horizontal page overflow at '+width);assert(box.board>=100,'Gantt too short at '+width);const frozen=await page.evaluate(()=>{const board=document.querySelector('#gBoard'),head=board.querySelector('.g-grid-head'),top=head.getBoundingClientRect().top;board.scrollTop=180;board.scrollLeft=40;return Math.abs(head.getBoundingClientRect().top-top)});assert(frozen<=2,'Date header moved at '+width);await page.screenshot({path:path.join(dir,'gantt-'+width+'.png')})}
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
  await page.locator('#incSave').click();
  const generalIncident=page.locator('[data-incident]').filter({hasText:'Entrega incompleta QA'});
  await generalIncident.waitFor();
  assert((await generalIncident.innerText()).includes('Sin obra'));
  const incidentId=await generalIncident.getAttribute('data-incident');
  await page.setViewportSize({width:1366,height:900});
  await page.evaluate(()=>openIncidents());
  await generalIncident.click();
  assert.equal(await page.locator('#incCompany').inputValue(),companyId);
  await page.selectOption('#incStatus','resolved');
  await page.locator('#incSave').click();
  await page.locator('[data-incident="'+incidentId+'"]').filter({hasText:'Resuelta'}).waitFor();
  await page.locator('#incNew').click();
  await page.selectOption('#incCompany',companyId);
  await page.selectOption('#incFormWork',{label:'Obra de prueba A'});
  await page.selectOption('#incActivity',{label:'Actividad de prueba 1'});
  await page.fill('#incDescription','Incidencia de obra QA');
  await page.locator('#incSave').click();
  const workIncident=page.locator('[data-incident]').filter({hasText:'Incidencia de obra QA'});
  await workIncident.waitFor();
  assert((await workIncident.innerText()).includes('Actividad de prueba 1'));
  await workIncident.click();
  assert((await page.locator('#incActivity option:checked').innerText()).includes('Actividad de prueba 1'));
  await page.locator('#closeTask').click();

  await page.evaluate(id=>tcOpenCompanyIncidents(id),companyId);
  await generalIncident.waitFor();
  assert.equal(await page.locator('[data-incident]').count(),2);
  const selectedActivity=await page.evaluate(()=>{
   const work=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A');
   openPlanning(work.id);
   const activity=gRows().find(row=>row.name==='Actividad de prueba 1');
   gSelectRow(activity.id);
   return activity.id;
  });
  await page.evaluate(()=>tcQuickCreate('incident'));
  assert.equal(await page.locator('#incActivity').inputValue(),selectedActivity);
  await page.locator('#closeTask').click();
  await page.evaluate(id=>gEdit(id),selectedActivity);
  await page.selectOption('#gaContractor',companyId);
  const assignmentNotice=page.locator('.tc-assignment-incidents');
  await assignmentNotice.getByText('Incidencias detectadas (2)',{exact:true}).waitFor();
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
  await page.evaluate(()=>editWorkContractor());
  await page.selectOption('#controlRowWork',{label:'Obra de prueba A'});
  await page.selectOption('#controlProvider',companyId);
  await assignmentNotice.getByText('Incidencias detectadas (3)',{exact:true}).waitFor();
  await page.locator('#controlSave').click();
  await page.locator('#controlRowForm').waitFor({state:'detached'});
  const reviewed=await page.evaluate(async id=>(await readAll('elite_work_contractors','contractor_id=eq.'+id)).find(row=>row.incident_review)?.incident_review,companyId);
  assert.equal(reviewed.count,3);
  const bulk=await page.evaluate(async importedCompany=>{
   const first=NATIVE_WORKS.find(row=>row.name==='Obra de prueba A');
   const second=NATIVE_WORKS.find(row=>row.name==='Obra de prueba B');
   const busyActivity=planOf(second.id).phases.find(row=>row.contractor_id);
   const target=planOf(first.id).phases.findIndex(row=>!row.is_group&&!row.contractor_id&&row.start<=busyActivity.end&&row.end>=busyActivity.start);
   const independent=planOf(first.id).phases.findIndex(row=>!row.is_group&&!row.contractor_id&&(row.end<busyActivity.start||row.start>busyActivity.end));
   await eliteRequest('/rest/v1/elite_incidents',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({contractor_id:busyActivity.contractor_id,incident_date:planningToday(),description:'Incidencia del equipo simultáneo'})});
   editPlan(first.id);
   return {target,independent,contractor:busyActivity.contractor_id,importedCompany,work:first.id,activity:planOf(first.id).phases[target].id};
  },companyId);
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



  assert.deepEqual(errors,[]);console.log('PASS browser: version edit/approval/isolation, three views and references, negative-lag insertion, slider, undo/redo with task identity, weights, deletion, folded complete A3 PDF and mobile/desktop layout.');console.log('QA screenshots: '+dir);
 }finally{if(browser)await browser.close();server.kill()}
})().catch(error=>{console.error(error);process.exit(1)});
