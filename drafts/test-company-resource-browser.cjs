/* Chromium exercises the real forms and SQL via the isolated QA server. */
const assert=require('node:assert/strict'),os=require('node:os'),fs=require('node:fs'),path=require('node:path'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'tc-resources-qa-')),port=Number(process.env.TC_GANTT_QA_PORT)||4188;
 const prepared=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:root,encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:root,env:{...process.env,PORT:String(port),TC_QA_CONTRACT_RESOURCE:'1',TC_GANTT_QA_DATA:path.join(data,'db')}});
 let browser,err='';server.stderr.on('data',d=>err+=d);
 try{
  await new Promise((resolve,reject)=>{const wait=setTimeout(()=>reject(Error(err||'QA startup timed out')),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(wait);resolve()}});server.once('exit',code=>{clearTimeout(wait);reject(Error(err||'QA exited '+code));});});
  const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);
  assert(executablePath,'Chromium is required');
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const page=await browser.newPage({viewport:{width:390,height:850},locale:'es-ES',timezoneId:'Europe/Madrid'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port);
  await page.waitForFunction(()=>window.qaState&&nativeReady);
  const fixture=await page.evaluate(async()=>{
   const create=(table,body)=>eliteRequest('/rest/v1/'+table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(body)});
   const [a]=await create('elite_works',{name:'Obra de la tarifa QA'}),[b]=await create('elite_works',{name:'Obra del parte QA'});
   const [company]=await create('elite_contractors',{id:crypto.randomUUID(),name:'Bombeos QA dos obras',kind:'subcontractor',capacity:1});
   const links=[];
   for(const w of [a,b]){
    const [item]=await create('elite_work_contractors',{id:crypto.randomUUID(),work_id:w.id,contractor_id:company.id,name:company.name,kind:company.kind});
    links.push(item.id);
   }
   NATIVE_WORKS=await readAll('elite_works');CONTRACTORS=await readAll('elite_contractors');
   await tcOpenEconomy(a.id,'entry');
   return {work:a.id,other:b.id,company:company.id,links};
  });
  const criteria={exact:true};
  await page.getByRole('button',{name:'Empresas asignadas',...criteria}).click();
  await page.locator('#ecCompanyList section').filter({hasText:'Bombeos QA dos obras'}).getByRole('button',{name:'Contrato y tarifas',...criteria}).click();
  await page.getByText('Importar contrato',criteria).click();
  await page.locator('#tcTermsImportFile').setInputFiles({name:'contrato-qa.csv',mimeType:'text/csv',buffer:Buffer.from(
   'Empresa;Recurso;Tipo de recurso;Modalidad;Unidad;Importe;Vigente desde;Referencia;Alcance\nBombeos QA dos obras;Equipo de bombeo QA;Máquina;Tarifa por unidad;h;85,025;02/06/2026;QA-2026;Bombeo de hormigón'
  )});
  await page.getByRole('button',{name:'Aplicar a la revisión'}).click();
  assert.equal(await page.locator('#tcTermsResourceName').inputValue(),'Equipo de bombeo QA');
  assert.equal(await page.locator('#tcTermsResourceKind').inputValue(),'machine');
  const getCompany=()=>page.evaluate(async id=>(await readAll('elite_contractors','id=eq.'+id))[0],fixture.company);
  assert.deepEqual((await getCompany()).catalog??[],[],'Import preview never saves');
  await page.locator('#tcTermsSave').click();
  await page.getByText('Revisiones (1)',criteria).waitFor();
  const catalog=(await getCompany()).catalog;
  assert.equal(catalog.length,1);assert.equal(catalog[0].name,'Equipo de bombeo QA');
  await page.evaluate(id=>tcOpenCompanyCatalog(id),fixture.company);
  await page.locator('#catalogTariffRows').getByText(/Obra de la tarifa QA.*Vigente desde/).waitFor();
  await page.getByRole('button',{name:'Actualizar precio de Equipo de bombeo QA en Obra de la tarifa QA'}).click();
  await page.locator('#tcTermsPrice').waitFor({timeout:8000});
  assert(await page.locator('#tcTermsUnit').isDisabled());
  assert.equal(await page.locator('#tcTermsUnit').inputValue(),'h');
  await page.locator('#tcTermsPrice').fill('90');
  await page.locator('#tcTermsDate').fill('2026-06-08');
  await page.locator('#tcTermsNote').fill('Revisión de la hora de bombeo QA');
  await page.locator('#tcTermsSave').click();
  await page.getByText('Revisiones (2)',criteria).waitFor();
  await page.locator('#closeTask').click();
  await page.locator('#catalogTariffRows').getByText(/90,00.*\/h/).waitFor();

  await page.evaluate(async id=>{closeTaskDialog();await editDailyReport(null,id,'2026-06-05');},fixture.other);
  await page.locator('#dailyManual').click();
  await page.locator('#daName0').fill('Bombeo en otra obra');
  await page.locator('#daCompany0').selectOption(fixture.company);
  await page.locator('#daConcept0 option').filter({hasText:'Equipo de bombeo QA'}).waitFor({state:'attached'});
  await page.locator('#daConcept0').selectOption(catalog[0].id);
  assert.equal(await page.locator('#daQuantity0').inputValue(),'');
  assert.equal(await page.locator('#daWorkers0').count(),0);
  assert.equal(await page.getByText('Máquinas',criteria).count(),0);
  const constraints=await page.evaluate(async f=>{
   const other=await readAll('elite_work_contractors','work_id=eq.'+f.other),origin=await readAll('elite_work_contractors','work_id=eq.'+f.work);
   return {other,origin};
  },fixture);
  assert.equal(constraints.other.length,1);assert.equal(constraints.other[0].economic_terms,null);
  assert.equal(constraints.origin.length,2);assert.deepEqual(constraints.origin.find(x=>x.concept_id).economic_terms.map(x=>x.price),[85.025,90]);
  assert.deepEqual(errors,[]);
  console.log('PASS Chromium at 390px: real contract import/preview and atomic save; company origin/date; same resource in a second work report, no copied tariff or crew/machinery fields.');
 }finally{if(browser)await browser.close();server.kill();}
 const workbookQa=spawnSync(process.execPath,[path.join(__dirname,'test-company-tariff-workbook-browser.cjs')],{
  cwd:root,env:{...process.env,TC_GANTT_QA_PORT:String(port+3)},stdio:'inherit'
 });
 assert.equal(workbookQa.status,0,workbookQa.error?.message||'Workbook browser QA failed');
})().catch(err=>{console.error(err);process.exit(1);});
