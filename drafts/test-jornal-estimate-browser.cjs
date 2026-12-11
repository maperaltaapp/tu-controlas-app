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
   return {work:w1.id,other:w2.id,company:company.id,concept,assignment,term};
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
  const tariff=async(price,date)=>page.evaluate(async({fixture,price,date})=>{
   const [source]=await readAll('elite_work_contractors','id=eq.'+fixture.assignment);
   const term={...fixture.term,id:crypto.randomUUID(),price,valid_from:date,reference:'QA'};
   return eliteRequest('/rest/v1/elite_work_contractors?id=eq.'+source.id+'&updated_at=eq.'+encodeURIComponent(source.updated_at),{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify({economic_terms:[...source.economic_terms,term]})});
  },{fixture,price,date});
  await tariff(85,'2026-11-19');
  await day(fixture.work,'2026-11-19','Parte automático QA');
  await page.evaluate(async work=>{closeTaskDialog();await editDailyReport(null,work,'2026-11-19');},fixture.work);
  await page.getByRole('button',{name:'Elegir precio de jornales',...criteria}).click();
  const newer=()=>page.locator('.tc-report-cost-row').filter({hasText:'Parte automático QA'});
  await newer().getByText('Precio por elegir',criteria).waitFor();
  assert.equal(await newer().locator('[data-jornal-total]').count(),0);
  await newer().getByRole('button',{name:'Elegir precio',...criteria}).click();
  const values=await page.locator('#jornalKnownPrice option').allTextContents();
  assert(values.some(t=>t.includes('80,00')&&t.includes('Primera obra QA')));
  assert(values.some(t=>t.includes('85,00')));
  await page.locator('#jornalKnownPrice').selectOption({label:values.find(t=>t.includes('85,00'))});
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
  await page.unroute(endpoint);
  await day(fixture.work,'2026-11-20','Siguiente parte QA');
  await costs(fixture.work);
  const next=()=>page.locator('.tc-report-cost-row').filter({hasText:'Siguiente parte QA'});
  assert.match(await next().locator('[data-jornal-total]').innerText(),/255,00/);
  assert.equal(await next().locator('[data-jornal-choose]').count(),0);
  await page.evaluate(id=>tcOpenCompanyCatalog(id),fixture.company);
  const history=page.locator('#catalogTariffRows li');await history.first().waitFor();
  assert.equal(await page.locator('.tc-catalog details').count(),0);
  assert.equal(await history.filter({hasText:'80,00'}).count(),1);
  assert.equal(await history.filter({hasText:'85,00'}).count(),1);
  await history.filter({hasText:'80,00'}).getByText(/Vigente desde/).waitFor();
  await history.filter({hasText:'80,00'}).getByText(/Último uso.*Primera obra QA/).waitFor();
  await history.filter({hasText:'85,00'}).getByText(/Último uso.*Primera obra QA/).waitFor();
  for(const width of [390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await history.first().evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'Prices must fit in the viewport');
   if(process.env.TC_TARIFF_SCREENSHOTS)await page.screenshot({path:process.env.TC_TARIFF_SCREENSHOTS+'/tarifario-despues-'+width+'.png'});
  }
  await page.setViewportSize({width:390,height:900});

  await day(fixture.other,'2026-11-19','Otra obra QA');
  await costs(fixture.other);assert.equal(await page.locator('[data-jornal-total]').count(),0);
  await page.getByText('Precio por elegir',criteria).waitFor();
  const batch=await page.evaluate(fixt=>eliteRequest('/rest/v1/rpc/tc_create_daily_report_batch',{method:'POST',body:JSON.stringify({
   target_work:fixt.work,target_batch:crypto.randomUUID(),expected_plan_revision:0,days:[2,4].map((n,i)=>({
    id:crypto.randomUUID(),date:'2026-11-'+String(23+i),activities:[{activity_id:null,activity_name:'Lote QA jornales',progress_pct:null,workers:0,machines:0,observations:'',
      contractor_id:fixt.company,concept_id:fixt.concept,actual_quantity:n}]
   }))
  })}),fixture);
  assert.deepEqual(batch.reports.map(r=>r.jornal_estimates[0].amount),[170,340]);
  await tariff(90,'2026-11-25');
  await day(fixture.work,'2026-11-25','Tarifa nueva QA');
  await costs(fixture.work);
  await page.locator('.tc-report-cost-row').filter({hasText:'Tarifa nueva QA'}).getByText('Precio por elegir',criteria).waitFor();
  assert.equal(tries,2);
  const ledger=await page.evaluate(id=>readAll('elite_work_economic_entries','work_id=eq.'+id),fixture.work);
  assert.equal(ledger.length,1);assert.equal(ledger[0].kind,'accrual');assert.equal(Number(ledger[0].amount),240);
  await costs(fixture.work);
  await newer().getByRole('button',{name:'Valorar',...criteria}).click();
  await page.selectOption('#costValueCovered','false');await page.locator('#costValueSave').click();
  await newer().getByText('Última valoración:',{exact:false}).waitFor();
  assert.equal(await newer().locator('[data-jornal-total]').count(),0,'The estimate is not shown as a second cost once valued');
  assert.deepEqual(errors,[]);
  console.log('PASS 390 px: valoración inicial, 80/85 € en el segundo parte, tercero automático a 255 €, lote automático, 90 € exige nueva elección; último uso por obra/fecha y sin asiento extra.');
 }finally{if(browser)await browser.close();server.kill();}
})().catch(err=>{console.error(err);process.exit(1);});
