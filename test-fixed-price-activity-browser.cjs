const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
async function checkFixedContract(reconciled){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-split-browser-')),port=reconciled?4224:4223;
 const partA=reconciled?80000:12000,partB=reconciled?25000:8000,contractTotal=partA+partB;
 const percent=reconciled?50:25,actual=partA*percent/100;
 const normalized=text=>String(text).replace(/[.\s]/g,'');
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
  await page.fill('#tcTermsPrice',String(contractTotal));const inputs=page.locator('[data-tc-allocation]');
  assert(await inputs.count()>1);
  await inputs.nth(0).fill(String(partA));await inputs.nth(1).fill(String(partB+1000));
  await page.getByText('El reparto supera el importe contratado.',{exact:true}).waitFor();
  await inputs.nth(1).fill(String(partB));
  assert(normalized(await page.locator('#tcAllocationAssigned').innerText()).includes(String(contractTotal)));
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
  assert.equal(await page.locator('#tcTermsPrice').inputValue(),String(contractTotal));
  assert.equal(await inputs.nth(1).inputValue(),String(partB));
  await page.click('#tcTermsSave');
  await page.getByText('Revisiones (1)',{exact:true}).waitFor();
  assert.equal(termWrites,1,'A committed revision with a lost response does not send another PATCH');
  await page.unroute(termRoute);
  const saved=await page.evaluate(async work=>(await readAll('elite_work_contractors','work_id=eq.'+work)).find(r=>r.name==='Contrata reparto QA'),WORK);
  assert.equal(saved.economic_terms[0].id,submittedRevision);
  assert.deepEqual(saved.economic_terms[0].activity_allocations.map(r=>r.amount),[partA,partB]);
  assert.equal(await page.evaluate(async work=>(await readAll('elite_work_economic_entries','work_id=eq.'+work)).filter(r=>r.kind==='accrual').length,WORK),0);
  await page.getByRole('button',{name:'Volver a empresas asignadas',exact:true}).click();
  await page.getByRole('button',{name:'Volver al ingreso de datos',exact:true}).click();
  const invoiceId=await page.evaluate(async ({work,saved,invoice})=>{
   const plan=planOf(work),activity=saved.economic_terms[0].activity_allocations[0].activity_id;
   const source=plan.phases.find(row=>row.id===activity);
   await eliteRequest('/rest/v1/rpc/elite_save_daily_activities',{method:'POST',body:JSON.stringify({target_report:crypto.randomUUID(),target_work:work,report_day:'2026-11-24',expected_updated_at:null,expected_plan_revision:plan.revision,new_activities:[{activity_id:activity,activity_name:source.name,contractor_id:saved.contractor_id,concept_id:saved.concept_id,progress_pct:0,observations:'QA',workers:0,machines:0,actual_quantity:99}]})});
   let id=null;
   if(invoice!==null){
    const [row]=await eliteRequest('/rest/v1/elite_work_economic_entries',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({work_id:work,activity_id:activity,kind:'actual',amount:invoice,entry_date:'2026-11-24',source_name:'Factura de conciliación QA',source_line:'1'})});
    id=row.id;
   }
   tcOpenEconomy(work,'entry');
   return id;
  },{work:WORK,saved,invoice:reconciled?actual:null});
  await page.locator('#ecReportCosts').click();
  await page.getByRole('button',{name:'Valorar',exact:true}).click();
  await page.fill('#costFixedPercent',String(percent));await page.fill('#costValueNote','Aprobación QA');await page.selectOption('#costValueCovered',String(reconciled));
  if(reconciled){assert(invoiceId);await page.selectOption('#costValueExisting',invoiceId)}
  assert(normalized(await page.locator('#costValueTotal').innerText()).includes(actual+',00€'));
  await page.click('#costValueSave');await page.getByRole('button',{name:'Revisar valoración',exact:true}).waitFor();
  const valuation=await page.evaluate(async work=>(await readAll('elite_work_economic_entries','work_id=eq.'+work)).find(r=>r.kind==='accrual'),WORK);
  assert.equal(Number(valuation.amount),actual);assert.equal(Number(valuation.valuation.snapshot.price),partA);
  assert.equal(valuation.valuation.input.covered,reconciled);
  assert.equal(valuation.valuation.input.covered_by??null,invoiceId);
  await page.locator('#taskDialog #closeTask').click();
  await page.locator('#ecDirects').click();await page.locator('.ec-cost-sheet').waitFor();
  await page.locator('[data-sheet-contracts]').click();
  const forecast=page.locator('#tcCostSplitDraft');
  await forecast.waitFor();
  const balance=normalized(await forecast.innerText());
  assert(balance.includes((partA-actual)+'€')&&balance.includes(partB+'€'));
  await forecast.locator('[data-contract-extra]').nth(0).fill('0');await forecast.locator('[data-contract-extra]').nth(1).fill('0');
  await forecast.getByRole('button',{name:'Aplicar al borrador',exact:true}).click();
  const updated=page.locator('[data-sheet-column="updated"]');
  assert.equal(await updated.nth(0).inputValue(),String(partA));
  assert.equal(await updated.nth(1).inputValue(),String(partB));
  const persisted=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).length,WORK);
  assert.equal(persisted,0,'Applying to the draft does not publish a worksheet');
  for(const col of ['offer','initial','updated'])await page.locator('[data-sheet-column="'+col+'"]').evaluateAll((els)=>els.filter(e=>!e.value).forEach(e=>{e.value='0';e.dispatchEvent(new Event('input',{bubbles:true}))}));
  await page.locator('[data-sheet-save]').click();
  await page.waitForFunction(()=>document.querySelector('#ecCellStatus')?.textContent.startsWith('Costes guardados'));
  const worksheet=await page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).find(r=>r.snapshot_type==='worksheet'),WORK);
  assert.equal(worksheet.worksheet_meta.totals.updated,contractTotal);
  assert.equal(worksheet.worksheet_meta.actual_cost,actual);
  assert.equal(worksheet.worksheet_meta.remaining_cost,contractTotal-actual);
  const beforeGantt=await page.evaluate(work=>readAll('elite_work_economic_entries','work_id=eq.'+work),WORK);
  await page.evaluate(async work=>{openPlanning(work);await tcGanttAwaitReferences()},WORK);
  for(const part of saved.economic_terms[0].activity_allocations){
   await page.evaluate(id=>tcGanttActivityResources(id),part.activity_id);
   assert(normalized(await page.locator('[data-gantt-resource-estimate]').innerText({timeout:5000})).includes(part.amount+',00€'));
   await page.locator('#closeTask').click();
  }
  assert.deepEqual(await page.evaluate(work=>readAll('elite_work_economic_entries','work_id=eq.'+work),WORK),beforeGantt);
  assert.deepEqual(errors,[]);
  console.log(reconciled?'PASS: reconciled invoice counted once; 40,000 € actual + 65,000 € remaining = 105,000 € forecast':'PASS: save and reload of 20,000 € split, no accrual from splitting, overflow protection, screenshots '+dir);
 }finally{if(browser)await browser.close();server.kill()}
}
(async()=>{await checkFixedContract(false);await checkFixedContract(true)})().catch(err=>{console.error(err);process.exit(1)});
