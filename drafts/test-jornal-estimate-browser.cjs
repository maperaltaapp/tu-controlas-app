/* Chromium exercises the real report and Costes de partes over local Postgres only. */
const assert=require('node:assert/strict'),os=require('node:os'),fs=require('node:fs'),path=require('node:path'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'tc-jornal-ui-')),port=4192;
 const prepared=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:root,encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:root,env:{...process.env,PORT:String(port),TC_QA_JORNAL_ESTIMATE:'1',TC_GANTT_QA_DATA:path.join(data,'db')}});
 let browser,err='';server.stderr.on('data',d=>err+=d);
 try{
  await new Promise((resolve,reject)=>{const wait=setTimeout(()=>reject(Error(err||'QA startup timed out')),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(wait);resolve()}});server.once('exit',code=>{clearTimeout(wait);reject(Error(err||'QA exited '+code));});});
  const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath);
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const page=await browser.newPage({viewport:{width:390,height:850},locale:'es-ES',timezoneId:'Europe/Madrid'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&nativeReady);
  const fixture=await page.evaluate(async()=>{
   const create=(table,body)=>eliteRequest('/rest/v1/'+table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(body)});
   const [w1]=await create('elite_works',{name:'Primera obra QA jornales'}),[w2]=await create('elite_works',{name:'Segunda obra QA jornales'});
   const id=crypto.randomUUID(),concept=crypto.randomUUID(),assignment=crypto.randomUUID();
   const [company]=await create('elite_contractors',{id,name:'Cuadrillas QA jornales',kind:'subcontractor',capacity:1,catalog:[{id:concept,name:'Cuadrilla QA',kind:'labor',unit:'jornal',active:true}]});
   for(const work of [w1,w2]){
    await create('elite_work_contractors',{id:work===w1?assignment:crypto.randomUUID(),work_id:work.id,contractor_id:company.id,name:company.name,kind:company.kind,concept_id:concept});
   }
   const [source]=await readAll('elite_work_contractors','id=eq.'+assignment);
   const term={id:crypto.randomUUID(),mode:'unit',unit:'jornal',price:80,valid_from:'2026-10-25',reference:'QA',note:'Precio anterior'};
   await eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+source.id+'&updated_at=eq.'+encodeURIComponent(source.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({economic_terms:[term]})});
   NATIVE_WORKS=await readAll('elite_works');CONTRACTORS=await readAll('elite_contractors');
   return {work:w1.id,other:w2.id,company:company.id,concept};
  });
  const criteria={exact:true};
  const day=async (work,date,label)=>{
   await page.evaluate(async({work,date})=>{closeTaskDialog();await editDailyReport(null,work,date);},{work,date});
   await page.locator('#dailyManual').click();await page.locator('#daName0').fill(label);
   await page.locator('#daCompany0').selectOption(fixture.company);
   await page.locator('#daConcept0').selectOption(fixture.concept);
   await page.locator('#daQuantity0').fill('3');
   await page.locator('#dailySave').click();
   await page.locator('#dailyForm').waitFor({state:'detached'});
  };
  const costs=async work=>{await page.evaluate(async id=>{closeTaskDialog();await TCExecutionCosts.open(id);},work);await page.locator('#costReportBody .tc-report-cost-row').first().waitFor();};
  await day(fixture.work,'2026-11-18','Valoración de referencia QA');
  await costs(fixture.work);
  await page.getByRole('button',{name:'Valorar',...criteria}).click();
  await page.selectOption('#costValueCovered','false');await page.locator('#costValueSave').click();
  await page.getByText('Última valoración:',{exact:false}).waitFor();
  await day(fixture.work,'2026-11-19','Parte automático QA');
  await costs(fixture.work);
  const newer=()=>page.locator('.tc-report-cost-row').filter({hasText:'Parte automático QA'});
  assert.match(await newer().locator('[data-jornal-total]').innerText(),/240,00/);
  await newer().getByRole('button',{name:'Editar precio estimado',...criteria}).click();
  await page.locator('#jornalUnitPrice').fill('85');
  assert.match(await page.locator('#jornalPreview').innerText(),/255,00/);
  let tries=0;
  const endpoint=url=>url.pathname.endsWith('/rpc/tc_set_jornal_estimate');
  await page.route(endpoint,async route=>{
   if(++tries===1){
    const reply=await route.fetch();assert(reply.ok(),await reply.text());return route.abort('failed');
   }
   return route.continue();
  });
  await page.locator('#jornalPriceSave').click();
  await page.locator('#jornalPriceError').filter({hasText:/sin confirmar/i}).waitFor();
  await page.locator('#jornalPriceSave').click();
  await newer().locator('[data-jornal-total]').filter({hasText:'255,00'}).waitFor();
  await day(fixture.work,'2026-11-20','Siguiente parte QA');
  await costs(fixture.work);
  assert.match(await page.locator('.tc-report-cost-row').filter({hasText:'Siguiente parte QA'}).locator('[data-jornal-total]').innerText(),/240,00/);
  await day(fixture.other,'2026-11-19','Otra obra QA');
  await costs(fixture.other);assert.equal(await page.locator('[data-jornal-total]').count(),0);
  const batch=await page.evaluate(fixt=>eliteRequest('/rest/v1/rpc/tc_create_daily_report_batch',{method:'POST',body:JSON.stringify({
   target_work:fixt.work,target_batch:crypto.randomUUID(),expected_plan_revision:0,days:[2,4].map((n,i)=>({
    id:crypto.randomUUID(),date:'2026-11-'+String(23+i),activities:[{activity_id:null,activity_name:'Lote QA jornales',progress_pct:null,workers:0,machines:0,observations:'',
      contractor_id:fixt.company,concept_id:fixt.concept,actual_quantity:n}]
   }))
  })}),fixture);
  assert.deepEqual(batch.reports.map(r=>r.jornal_estimates[0].amount),[160,320]);
  assert.equal(tries,2);
  const ledger=await page.evaluate(id=>readAll('elite_work_economic_entries','work_id=eq.'+id),fixture.work);
  assert.equal(ledger.length,1);assert.equal(ledger[0].kind,'accrual');assert.equal(Number(ledger[0].amount),240);
  await costs(fixture.work);
  await newer().getByRole('button',{name:'Valorar',...criteria}).click();
  await page.selectOption('#costValueCovered','false');await page.locator('#costValueSave').click();
  await newer().getByText('Última valoración:',{exact:false}).waitFor();
  assert.equal(await newer().locator('[data-jornal-total]').count(),0,'The estimate is not shown as a second cost once valued');
  assert.deepEqual(errors,[]);
  console.log('PASS 390 px: valoración inicial, guardado automático del parte, 240 €, edición puntual 255 €, siguiente parte 240 €, sin trasladar importe a otra obra ni añadir asiento.');
 }finally{if(browser)await browser.close();server.kill();}
})().catch(err=>{console.error(err);process.exit(1);});
