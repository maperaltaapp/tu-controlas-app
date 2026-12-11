/* True OOXML, Chromium, and disposable Postgres. Never connects to TU CONTROLAS cloud. */
const assert=require('node:assert/strict'),os=require('node:os'),fs=require('node:fs'),path=require('node:path'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'tc-tariffs-qa-')),port=Number(process.env.TC_GANTT_QA_PORT)||4191;
 const prepare=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:root,encoding:'utf8'});assert.equal(prepare.status,0,prepare.stderr);
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:root,env:{...process.env,PORT:String(port),TC_QA_TARIFF_WORKBOOK:'1',TC_GANTT_FIXED_SPLIT_LOCAL:'1',TC_GANTT_QA_DATA:path.join(data,'db')}});
 let browser,err='';server.stderr.on('data',d=>err+=d);
 try{
  await new Promise((resolve,reject)=>{const wait=setTimeout(()=>reject(Error(err||'QA startup timed out')),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(wait);resolve()}});server.once('exit',code=>{clearTimeout(wait);reject(Error(err||'QA exited '+code));});});
  const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath);
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const page=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&nativeReady);
  const fixture=await page.evaluate(async()=>{
   const create=(table,body)=>eliteRequest('/rest/v1/'+table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(body)});
   const [w]=await create('elite_works',{name:'Obra de tarifas Excel QA'}),[other]=await create('elite_works',{name:'Otra obra Excel QA'});
   const id=crypto.randomUUID(),concept=crypto.randomUUID();
   const [company]=await create('elite_contractors',{id,name:'Maquinaria QA',kind:'subcontractor',capacity:1,catalog:[{id:concept,name:'Bomba',kind:'machine',unit:'h',active:true}]});
   for(const work of [w,other])await create('elite_work_contractors',{id:crypto.randomUUID(),work_id:work.id,contractor_id:id,name:company.name,kind:company.kind});
   await create('elite_work_contractors',{id:crypto.randomUUID(),work_id:w.id,contractor_id:id,name:company.name,kind:company.kind,concept_id:concept,economic_terms:[
    {id:crypto.randomUUID(),mode:'unit',unit:'h',price:80,valid_from:'2026-11-25',reference:'',note:'Contrato anterior QA'}
   ]});
   NATIVE_WORKS=await readAll('elite_works');CONTRACTORS=await readAll('elite_contractors');
   tcOpenCompanyCatalog(id);return {work:w.id,other:other.id,id};
  });
  const calls=[];
  await page.route(url=>url.pathname.endsWith('/rest/v1/rpc/tc_import_company_tariffs'),async route=>{
   calls.push(route.request().postDataJSON());
   if(calls.length===1){const response=await route.fetch();assert(response.ok(),await response.text());return route.abort('failed');}
   return route.continue();
  });
  await page.getByRole('button',{name:'Importar tarifas',exact:true}).click();
  await page.locator('#tariffWorkbookWork').selectOption(fixture.work);
  await page.locator('#tariffWorkbookFile').setInputFiles({name:'Contrato QA de maquinaria.xlsx',mimeType:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',buffer:Buffer.from(fs.readFileSync(path.join(__dirname,'company-tariff-workbook-fixture.b64'),'utf8'),'base64')});
  const preview=page.locator('#tariffWorkbookPreview');
  await preview.getByText('Empresa distinta.').waitFor();
  assert(await page.locator('#tariffWorkbookSheetLabel').isHidden(),'Single-sheet workbook needs no sheet selector');
  assert(await preview.locator('label.inline').first().evaluate(el=>{
   const box=el.querySelector('input').getBoundingClientRect(),name=el.querySelector('strong').getBoundingClientRect();
   return box.width<=20&&box.right<name.left&&Math.abs(box.top-name.top)<9;
  }),'Checkbox and label fit on one row');

  await preview.getByText(/90,00.*Nueva revisión/).waitFor();
  await preview.getByText(/120,00.*Nuevo precio/).waitFor();
  await preview.getByLabel(/No importar/).uncheck();assert.equal(calls.length,0);
  for(const width of [390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await preview.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'Workbook preview is readable without horizontal overflow');
   if(process.env.TC_TARIFF_SCREENSHOTS)await page.screenshot({path:process.env.TC_TARIFF_SCREENSHOTS+'/tarifas-excel-'+width+'.png'});
  }
  await page.setViewportSize({width:390,height:900});

  await page.locator('#tariffWorkbookApply').click();
  await page.getByText(/Guardado sin confirmar/).waitFor();
  await page.getByRole('button',{name:'Comprobar importación',exact:true}).click();
  await page.locator('#catalogTariffRows').getByText(/120,00/).waitFor();
  assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);
  // Read a real two-page PDF using the pinned parser from the installed dependencies.
  const assets=process.env.TC_PDF_QA_ASSETS||path.dirname(require.resolve('pdfjs-dist/build/pdf.min.mjs'));
  const traffic=[];
  await page.route(url=>url.hostname==='cdnjs.cloudflare.com'&&url.pathname.startsWith('/ajax/libs/pdf.js/4.10.38/'),async route=>{
   const name=new URL(route.request().url()).pathname.split('/').at(-1);
   assert(['pdf.min.mjs','pdf.worker.min.mjs'].includes(name));
   assert.equal(route.request().method(),'GET');assert.equal(route.request().postData(),null);
   traffic.push(name);
   return route.fulfill({path:path.join(assets,name),contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'}});
  });
  await page.getByRole('button',{name:'Importar tarifas',exact:true}).click();
  await page.locator('#tariffWorkbookWork').selectOption(fixture.work);
  await page.locator('#tariffWorkbookFile').setInputFiles({name:'Tarifario de grúas QA.pdf',mimeType:'application/pdf',buffer:Buffer.from(fs.readFileSync(path.join(__dirname,'company-tariff-pdf-fixture.b64'),'utf8'),'base64')});
  await page.getByText('Activa el lector PDF para revisar el archivo.').waitFor();
  assert.equal(traffic.length,0);
  await page.locator('#tariffPdfConsent').check();
  await preview.getByText(/125,50/).waitFor();
  await preview.getByText(/240,00/).waitFor();
  assert.equal(await preview.locator('[data-tariff-row]').count(),2);
  assert(!/1.255,00|720,00|2.175,00|Equipo sin precio/.test(await preview.innerText()));
  await preview.getByText('Indica una unidad válida.').waitFor();
  await page.locator('#tariffPdfUnit').selectOption('día');
  await preview.getByText(/50,00/).waitFor();
  await preview.getByLabel(/Equipo sin unidad/).uncheck();
  assert.equal(calls.length,2,'Preview does not write');
  for(const width of [390,1366]){
   await page.setViewportSize({width,height:900});
   assert(await preview.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'PDF preview must fit the viewport');
  }
  await page.locator('#tariffWorkbookApply').click();
  await page.locator('#catalogTariffRows').getByText(/240,00/).waitFor();
  assert.equal(calls.length,3);assert.equal(calls[2].p_rows.length,2);
  assert.deepEqual(traffic.sort(),['pdf.min.mjs','pdf.worker.min.mjs']);
  const all=await page.evaluate(id=>readAll('elite_work_contractors','contractor_id=eq.'+id),fixture.id);
  const typed=all.filter(a=>a.concept_id);
  assert.equal(typed.length,4);assert(typed.every(a=>a.work_id===fixture.work));
  assert.deepEqual(typed.find(a=>a.concept_name==='Bomba').economic_terms.map(x=>x.price),[80,90]);
  assert.equal(typed.find(a=>a.concept_name==='Grúa').economic_terms[0].price,120);
  assert.deepEqual(typed.find(a=>a.concept_name==='Grúa móvil 60 t').economic_terms.map(x=>[x.unit,x.price]),[['h',125.5]]);
  assert.deepEqual(typed.find(a=>a.concept_name==='Plataforma telescópica').economic_terms.map(x=>[x.unit,x.price]),[['día',240]]);
  assert.equal(all.find(a=>a.work_id===fixture.other).economic_terms,null);
  assert.deepEqual(errors,[]);
  console.log('PASS Excel and PDF in Chromium: true workbook and multipage PDF; valid scoping, select two rates, add and review atomically, exact retry after lost response and no changes to other work.');
 }finally{if(browser)await browser.close();server.kill();}
})().catch(err=>{console.error(err);process.exit(1);});
