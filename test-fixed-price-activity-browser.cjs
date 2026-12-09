const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-split-browser-')),port=4223;
 assert.equal(spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{encoding:'utf8'}).status,0);
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{env:{...process.env,PORT:String(port),TC_GANTT_FIXED_SPLIT_LOCAL:'1',TC_GANTT_QA_DATA:path.join(dir,'data')}});let stderr='',browser;server.stderr.on('data',d=>stderr+=d);
 const WORK='33333333-3333-4333-8333-333333333333';
 try{
  await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error(stderr)),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(t);ok()}});server.on('exit',code=>no(Error(code+': '+stderr)))});
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'chromium',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const page=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  const errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&qaState().plans>0);await page.evaluate(work=>tcOpenEconomy(work,'entry'),WORK);
  await page.locator('#ecCompanies').click();
  await page.locator('#ecCompanyList section').filter({hasText:'Contrata reparto QA'}).getByRole('button',{name:'Contrato y tarifas',exact:true}).click();
  await page.selectOption('#tcTermsMode','fixed');await page.locator('#tcAllocationPanel summary').click();
  assert.equal(await page.locator('#tcTermsUnitLabel').isVisible(),false,'A fixed contract has no unit selector');
  await page.fill('#tcTermsPrice','20000');const inputs=page.locator('[data-tc-allocation]');
  assert(await inputs.count()>1);
  await inputs.nth(0).fill('12000');await inputs.nth(1).fill('9000');
  await page.getByText('El reparto supera el importe contratado.',{exact:true}).waitFor();
  await inputs.nth(1).fill('8000');
  assert.match(await page.locator('#tcAllocationAssigned').innerText(),/20\.000/);
  assert.match(await page.locator('#tcAllocationRemaining').innerText(),/0,00/);
  for(const width of [320,390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await page.locator('#taskDialog').evaluate(el=>el.clientWidth>=el.scrollWidth-1),'Dialog fits at '+width);
   await page.locator('#taskDialog').screenshot({path:path.join(dir,'reparto-'+width+'.png')});
  }
  await page.fill('#tcTermsDate','2026-11-01');await page.fill('#tcTermsNote','Reparto aprobado QA');
  const termRoute='**/rest/v1/elite_work_contractors?**';
  let termWrites=0,submittedRevision;
  await page.route(termRoute,async route=>{
   if(route.request().method()!=='PATCH')return route.continue();
   termWrites++;
   if(termWrites!==1)return route.continue();
   submittedRevision=route.request().postDataJSON().economic_terms[0].id;
   const response=await route.fetch();assert(response.ok(),await response.text());
   await route.abort('failed');
  });
  await page.click('#tcTermsSave');
  await page.getByText('Guardado sin confirmar. Vuelve a guardar para comprobar la revisión.',{exact:true}).waitFor();
  assert.equal(await page.locator('#tcTermsPrice').inputValue(),'20000');
  assert.equal(await inputs.nth(1).inputValue(),'8000');
  await page.click('#tcTermsSave');
  await page.getByText('Revisiones (1)',{exact:true}).waitFor();
  assert.equal(termWrites,1,'A committed revision with a lost response does not send another PATCH');
  await page.unroute(termRoute);
  const saved=await page.evaluate(async work=>(await readAll('elite_work_contractors','work_id=eq.'+work)).find(r=>r.name==='Contrata reparto QA'),WORK);
  assert.equal(saved.economic_terms[0].id,submittedRevision);
  assert.deepEqual(saved.economic_terms[0].activity_allocations.map(r=>r.amount),[12000,8000]);
  assert.equal(await page.evaluate(async work=>(await readAll('elite_work_economic_entries','work_id=eq.'+work)).filter(r=>r.kind==='accrual').length,WORK),0);
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();
  await page.getByRole('button',{name:'Volver al ingreso de datos',exact:true}).click();
  await page.evaluate(async ({work,saved})=>{
   const plan=planOf(work),activity=saved.economic_terms[0].activity_allocations[0].activity_id;
   const source=plan.phases.find(row=>row.id===activity);
   await eliteRequest('/rest/v1/rpc/elite_save_daily_activities',{method:'POST',body:JSON.stringify({target_report:crypto.randomUUID(),target_work:work,report_day:'2026-11-24',expected_updated_at:null,expected_plan_revision:plan.revision,new_activities:[{activity_id:activity,activity_name:source.name,contractor_id:saved.contractor_id,concept_id:saved.concept_id,progress_pct:0,observations:'QA',workers:0,machines:0,actual_quantity:99}]})});
   tcOpenEconomy(work,'entry');
  },{work:WORK,saved});
  await page.locator('#ecReportCosts').click();
  await page.getByRole('button',{name:'Valorar',exact:true}).click();
  await page.fill('#costFixedPercent','25');await page.fill('#costValueNote','Aprobación QA');await page.selectOption('#costValueCovered','false');
  assert.match(await page.locator('#costValueTotal').innerText(),/3\.?000,00/);
  await page.click('#costValueSave');await page.getByRole('button',{name:'Revisar valoración',exact:true}).waitFor();
  const valuation=await page.evaluate(async work=>(await readAll('elite_work_economic_entries','work_id=eq.'+work)).find(r=>r.kind==='accrual'),WORK);
  assert.equal(Number(valuation.amount),3000);assert.equal(Number(valuation.valuation.snapshot.price),12000);
  await page.locator('#taskDialog #closeTask').click();
  await page.locator('#ecDirects').click();await page.locator('.ec-cost-sheet').waitFor();
  await page.locator('[data-sheet-contracts]').click();
  const forecast=page.locator('#tcCostSplitDraft');
  await forecast.waitFor();
  const text=await forecast.innerText();
  assert.match(text,/9000 €|9\.000 €/);assert.match(text,/8000 €|8\.000 €/);
  await forecast.locator('[data-contract-extra]').nth(0).fill('0');await forecast.locator('[data-contract-extra]').nth(1).fill('0');
  await forecast.getByRole('button',{name:'Aplicar al borrador',exact:true}).click();
  const updated=page.locator('[data-sheet-column="updated"]');
  assert.equal(await updated.nth(0).inputValue(),'12000');
  assert.equal(await updated.nth(1).inputValue(),'8000');
  const persisted=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).length,WORK);
  assert.equal(persisted,0,'Applying to the draft does not publish a worksheet');
  for(const col of ['offer','initial','updated'])await page.locator('[data-sheet-column="'+col+'"]').evaluateAll((els)=>els.filter(e=>!e.value).forEach(e=>{e.value='0';e.dispatchEvent(new Event('input',{bubbles:true}))}));
  await page.locator('[data-sheet-save]').click();
  await page.waitForFunction(()=>document.querySelector('#ecCellStatus')?.textContent.startsWith('Costes guardados'));
  const worksheet=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).find(r=>r.snapshot_type==='worksheet'),WORK);
  assert.equal(worksheet.worksheet_meta.totals.updated,20000);
  assert.equal(worksheet.worksheet_meta.actual_cost,3000);
  assert.equal(worksheet.worksheet_meta.remaining_cost,17000);
  const beforeGantt=await page.evaluate(work=>readAll('elite_work_economic_entries','work_id=eq.'+work),WORK);
  await page.evaluate(async work=>{openPlanning(work);await tcGanttAwaitReferences()},WORK);
  for(const [part,expected] of saved.economic_terms[0].activity_allocations.map((part,i)=>[part,i===0?/12\.?000,00\s*€/:/8000,00\s*€/])){
   await page.evaluate(id=>tcGanttActivityResources(id),part.activity_id);
   assert.match(await page.locator('[data-gantt-resource-estimate]').innerText({timeout:5000}),expected);
   await page.locator('#closeTask').click();
  }
  assert.deepEqual(await page.evaluate(work=>readAll('elite_work_economic_entries','work_id=eq.'+work),WORK),beforeGantt);
  assert.deepEqual(errors,[]);
  console.log('PASS: save and reload of 20,000 € split, no accrual, overflow protection, screenshots '+dir);
 }finally{if(browser)await browser.close();server.kill()}
})().catch(err=>{console.error(err);process.exit(1)});
