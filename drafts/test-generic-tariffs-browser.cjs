const assert=require('node:assert/strict'),os=require('node:os'),fs=require('node:fs'),path=require('node:path'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'tc-generic-rates-')),port=4198;
 const prepared=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:root,encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:root,env:{...process.env,PORT:String(port),TC_QA_GENERIC_TARIFFS:'1',TC_GANTT_QA_DATA:path.join(data,'db')}});
 let browser,err='';server.stderr.on('data',d=>err+=d);
 try{
  await new Promise((ok,no)=>{const wait=setTimeout(()=>no(Error(err||'QA startup timed out')),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(wait);ok()}});server.once('exit',code=>{clearTimeout(wait);no(Error(err||'QA exited '+code));});});
  const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath);
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const page=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&nativeReady);
  const fixture=await page.evaluate(async()=>{
    const create=(table,body)=>eliteRequest('/rest/v1/'+table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(body)});
    const works=[];
    for(const name of ['Obra A QA','Obra B QA'])works.push((await create('elite_works',{name}))[0]);
    const [company]=await create('elite_contractors',{id:crypto.randomUUID(),name:'Tarifario general QA',kind:'subcontractor',capacity:1});
    NATIVE_WORKS=await readAll('elite_works');CONTRACTORS=await readAll('elite_contractors');
    tcOpenCompanyCatalog(company.id);
    return {company:company.id,works:works.map(x=>x.id),date:planningToday()};
  });
  const criteria={exact:true};
  const form=page.locator('#genericPriceForm'),price=async(name,unit,amount)=>{
   await page.getByRole('button',{name:'+ Precio',...criteria}).click();
   await form.locator('#genericName').fill(name);await form.locator('#genericUnit').selectOption(unit);
   await form.locator('#genericAmount').fill(String(amount));await form.getByRole('button',{name:'Guardar precio',...criteria}).click();
   await form.waitFor({state:'detached'});
  };
  await price('Albañil QA','jornal',85);
  await price('Grúa QA','h',100);
  await page.locator('#catalogTariffRows').getByText(/100,00/).waitFor();
  const concepts=await page.evaluate(async id=>{
   const [company]=await readAll('elite_contractors','id=eq.'+id);
   return Object.fromEntries(company.catalog.map(i=>[i.unit,i.id]));
  },fixture.company);
  await page.evaluate(async fixture=>{
   for(const work of fixture.works)await eliteRequest('/rest/v1/elite_work_contractors',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({
    id:crypto.randomUUID(),work_id:work,contractor_id:fixture.company,name:'Tarifario general QA',kind:'subcontractor'
   })});
  },fixture);
  const report=async (work, unit, expected)=>{
   await page.evaluate(async ({work,date})=>{closeTaskDialog();await editDailyReport(null,work,date);},{work,date:fixture.date});
   await page.locator('#dailyManual').click();await page.locator('#daName0').fill('Recurso en obra QA');
   await page.locator('#daCompany0').selectOption(fixture.company);
   await page.locator('#daConcept0').selectOption(concepts[unit]);
   await page.locator('#daQuantity0').fill('3');
   await page.locator('[data-part-rate]').filter({hasText:expected}).waitFor();
   await page.locator('#dailySave').click();await page.locator('#dailyForm').waitFor({state:'detached'});
  };
  await report(fixture.works[0],'jornal','255,00');
  await page.evaluate(id=>tcOpenCompanyCatalog(id),fixture.company);
  const alba=page.locator('#catalogTariffRows li').filter({hasText:'Albañil QA'}).first();
  await alba.getByRole('button',{name:'Actualizar precio',...criteria}).click();
  assert.equal(await form.locator('#genericAmount').inputValue(),'85');
  await form.locator('#genericAmount').fill('90');
  await form.getByRole('button',{name:'Guardar precio',...criteria}).click();await form.waitFor({state:'detached'});
  await report(fixture.works[1],'jornal','270,00');
  // Real separate database save for another unit in a third assigned work.
  const check=await page.evaluate(async (fixture)=>{
   const create=(table,body)=>eliteRequest('/rest/v1/'+table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(body)});
   const [w]=await create('elite_works',{name:'Obra horas QA'});
   await create('elite_work_contractors',{id:crypto.randomUUID(),work_id:w.id,contractor_id:fixture.company,name:'Tarifario general QA',kind:'subcontractor'});
   NATIVE_WORKS=await readAll('elite_works');
   return w.id;
  },fixture);
  await report(check,'h','300,00');
  const facts=await page.evaluate(async (ids)=>{
   const rows=await readAll('elite_daily_reports'),ledger=await readAll('elite_work_economic_entries');
   return {snapshots:ids.map(id=>rows.find(r=>r.work_id===id)?.jornal_estimates?.[0]),ledger:ledger.filter(l=>ids.includes(l.work_id))};
  },[...fixture.works,check]);
  assert.deepEqual(facts.snapshots.map(s=>[s.price,s.amount,s.unit,s.basis]),[[85,255,'jornal','tarifario de empresa'],[90,270,'jornal','tarifario de empresa'],[100,300,'h','tarifario de empresa']]);
  assert.deepEqual(facts.ledger,[]);
  await page.evaluate(async id=>{closeTaskDialog();await tcOpenEconomy(id,'entry');},fixture.works[0]);
  await page.getByRole('button',{name:'Empresas asignadas',...criteria}).click();
  await page.getByRole('button',{name:'Asignar empresa',exact:false}).click();
  await page.locator('#controlProvider').selectOption(fixture.company);
  await page.locator('#controlConcept').selectOption(concepts.jornal);
  await page.locator('#controlQuantity').fill('3');
  await page.locator('[data-assignment-tariff]').filter({hasText:'270,00'}).waitFor();
  await page.locator('#closeTask').click();

  await page.getByRole('button',{name:'Historial de precios',...criteria}).first().click();
  assert.equal(await page.locator('#tcTermsForm').count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS Empresas only: no work needed, reusable hourly and jornal tariffs, two works, frozen first estimate, no ledger duplication and historical terms read-only.');
 }finally{if(browser)await browser.close();server.kill();}
})().catch(err=>{console.error(err);process.exit(1);});
