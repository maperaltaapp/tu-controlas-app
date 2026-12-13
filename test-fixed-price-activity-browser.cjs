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
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&qaState().plans>0);await page.evaluate(()=>{const open=TCCompanyTerms.open;TCCompanyTerms.open=(row,options)=>open(row,{...options,readOnly:false});});await page.evaluate(work=>tcOpenEconomy(work,'entry'),WORK);
  await page.locator('#ecCompanies').click();
  await page.locator('#ecCompanyList section').filter({hasText:'Contrata reparto QA'}).getByRole('button',{name:'Historial de precios',exact:true}).click();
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
  await page.evaluate(async work=>{
   for(const date of ['2020-05-01','2020-05-02','2020-05-03'])await eliteRequest('/rest/v1/elite_daily_reports',{method:'POST',body:JSON.stringify({id:crypto.randomUUID(),work_id:work,report_date:date,notes:'Parte anterior no valorable QA',labor:[],machines:[],incidents:[]})});
  },WORK);
  const scopeRequest=page.waitForResponse(response=>{
   const args=new URL(response.url());return response.ok()&&args.pathname.endsWith('/rest/v1/elite_daily_reports')&&args.searchParams.get('activities')==='neq.[]';
  });
  await page.locator('#ecReportCosts').click();
  const response=await scopeRequest;
  assert.equal(new URL(response.url()).searchParams.get('work_id'),'eq.'+WORK);
  const loaded=await response.json();assert.equal(loaded.length,1);
  assert(!Object.hasOwn(loaded[0],'labor')&&!Object.hasOwn(loaded[0],'notes'));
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
  assert.equal(worksheet.worksheet_meta.actual_cost,reconciled?actual:null);
  assert.equal(worksheet.worksheet_meta.remaining_cost,reconciled?contractTotal-actual:null);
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
async function checkUnitContract(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-unit-browser-')),port=4225,WORK='33333333-3333-4333-8333-333333333333';
 assert.equal(spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{encoding:'utf8'}).status,0);
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{env:{...process.env,PORT:String(port),TC_GANTT_FIXED_SPLIT_LOCAL:'1',TC_GANTT_QA_DATA:path.join(dir,'data')}});let stderr='',browser;server.stderr.on('data',d=>stderr+=d);
 try{
  await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error(stderr)),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(t);ok()}});server.on('exit',code=>no(Error(code+': '+stderr)))});
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'chromium',args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const page=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  const faults=[];page.on('pageerror',e=>faults.push(String(e)));
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&qaState().plans>0);
  const a=await page.evaluate(async work=>{
   const assignment=(await readAll('elite_work_contractors','work_id=eq.'+work)).find(r=>r.name==='Contrata reparto QA'),plan=planOf(work);
   const p=plan.phases.find(row=>!row.is_group&&!row.milestone);
   const day=offset=>new Date(Date.parse(planningToday()+'T00:00:00Z')+offset*86400000).toISOString().slice(0,10);
   await eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+assignment.id+'&updated_at=eq.'+encodeURIComponent(assignment.updated_at),{method:'PATCH',body:JSON.stringify({activity_id:p.id,planned_quantity:100,entry_date:day(-3),planned_end:day(4),economic_terms:[{id:crypto.randomUUID(),mode:'unit',unit:'servicio',price:10,valid_from:day(-3),reference:'',note:'Tarifa QA'}]})});
   const add=async report_day=>eliteRequest('/rest/v1/rpc/elite_save_daily_activities',{method:'POST',body:JSON.stringify({target_report:crypto.randomUUID(),target_work:work,report_day,expected_updated_at:null,expected_plan_revision:(await readAll('elite_work_plans','work_id=eq.'+work))[0].revision,new_activities:[{activity_id:p.id,activity_name:p.name,contractor_id:assignment.contractor_id,concept_id:assignment.concept_id,progress_pct:0,observations:'QA',workers:0,machines:0,actual_quantity:40}]})});
   await add(day(-2));
   window.addUnvaluedForTest=()=>add(day(-1));
   tcOpenEconomy(work,'entry');
   return p.id;
  },WORK);
  await page.locator('#ecDirects').click();await page.locator('[data-sheet-contracts]').click();
  const forecast=page.locator('#tcCostSplitDraft');
  await forecast.getByText('Por conciliar',{exact:true}).waitFor();
  assert.equal(await forecast.getByRole('button',{name:'Aplicar al borrador',exact:true}).isEnabled(),false);
  await forecast.getByRole('button',{name:'Volver',exact:true}).click();
  await page.locator('#ecEntryBack').click();
  await page.locator('#ecReportCosts').click();await page.getByRole('button',{name:'Valorar',exact:true}).click();
  await page.selectOption('#costValueCovered','false');await page.click('#costValueSave');
  await page.getByRole('button',{name:'Revisar valoración',exact:true}).waitFor();
  await page.locator('#taskDialog #closeTask').click();await page.locator('#ecDirects').click();
  await page.locator('[data-sheet-contracts]').click();
  assert.match(await forecast.locator('dl').innerText(),/400\s*€/);
  assert.match(await forecast.locator('dl').innerText(),/600\s*€/);
  await forecast.locator('[data-contract-extra]').fill('25');
  await forecast.getByRole('button',{name:'Aplicar al borrador',exact:true}).click();
  const updated=page.getByRole('textbox',{name:/Plan actualizado · /}).first();
  assert.equal(await updated.inputValue(),'1025');
  const offer=page.locator('[data-sheet-column="offer"]').first();
  await offer.fill('45');
  const originalDay=await page.locator('[data-sheet-date]').inputValue();
  const earlier=new Date(Date.parse(originalDay+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  const snapshotsBefore=()=>page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).filter(r=>r.snapshot_type==='worksheet'),WORK);
  await page.locator('[data-sheet-date]').fill(earlier);
  await page.locator('[data-sheet-save]').click();
  await page.getByText('Conserva el corte y el real de los registros de la propuesta de contratos.',{exact:true}).waitFor();
  assert.equal((await snapshotsBefore()).length,0);
  await page.getByRole('button',{name:'Retirar propuesta de contratos'}).click();
  assert.equal(await updated.inputValue(),'');
  assert.equal(await offer.inputValue(),'45','Withdrawal does not discard other draft cells');
  assert.equal(await page.locator('[data-sheet-date]').inputValue(),earlier);
  assert.equal((await snapshotsBefore()).length,0,'Withdrawal is an edit to the draft only');
  await page.locator('[data-sheet-date]').fill(originalDay);
  await page.locator('[data-sheet-contracts]').click();
  await forecast.locator('[data-contract-extra]').fill('25');
  await forecast.getByRole('button',{name:'Aplicar al borrador',exact:true}).click();
  assert.equal(await updated.inputValue(),'1025');
  for(const col of ['offer','initial','updated'])await page.locator('[data-sheet-column="'+col+'"]').evaluateAll(els=>els.filter(e=>!e.value).forEach(e=>{e.value='0';e.dispatchEvent(new Event('input',{bubbles:true}))}));
  const persisted=()=>page.evaluate(async work=>(await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work)).filter(r=>r.snapshot_type==='worksheet'),WORK);
  assert.equal((await persisted()).length,0);
  await page.locator('[data-sheet-save]').click();
  await page.waitForFunction(()=>document.querySelector('#ecCellStatus')?.textContent.startsWith('Costes guardados'));
  const [worksheet]=await persisted();
  assert.equal(worksheet.worksheet_meta.input.rows.find(r=>r.activity_id===a).updated,1025);
  assert.equal(worksheet.worksheet_meta.actual_cost,null);
  assert.equal(worksheet.worksheet_meta.remaining_cost,null);
  await page.locator('.ec-cost-sheet').waitFor();await page.locator('[data-sheet-contracts]').click();
  await forecast.locator('[data-contract-extra]').fill('50');
  await forecast.getByRole('button',{name:'Aplicar al borrador',exact:true}).click();
  await page.evaluate(()=>window.addUnvaluedForTest());
  await page.locator('[data-sheet-save]').click();
  await page.getByText('Cambiaron los partes o los contratos. Revisa la propuesta antes de guardar.',{exact:true}).waitFor();
  assert.equal((await persisted()).length,1);
  await updated.fill('1101');
  await page.getByRole('button',{name:'Retirar propuesta de contratos'}).click();
  assert.equal(await updated.inputValue(),'1101','Keep a manual replacement of the proposed value');
  assert.equal(await page.locator('[data-sheet-contracts]').isVisible(),true);
  assert.equal((await persisted()).length,1);
  assert.deepEqual(faults,[]);
  console.log('PASS: unit forecast persists 400 estimated + 600 commitment + 25 other, rejects an unvalued or newer report');
 }finally{if(browser)await browser.close();server.kill()}
}
(async()=>{await checkFixedContract(false);await checkFixedContract(true);await checkUnitContract()})().catch(err=>{console.error(err);process.exit(1)});
