const assert=require('node:assert/strict'),fs=require('node:fs'),{execFileSync}=require('node:child_process'),{chromium}=require('playwright'),{DOMParser}=require('linkedom'),{xlsxRows}=require('./economic-import.js');
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const width of [320,390,1366]){
 const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true});
 await page.goto(process.env.RF14_URL||'http://127.0.0.1:4309');await page.waitForFunction(()=>window.qaState&&nativeReady);
 const fixture=await page.evaluate(async w=>{
  const [work]=await eliteRequest('/rest/v1/elite_works',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({name:'Obra exportación QA '+w,execution_state:'execution'})});
  NATIVE_WORKS=await readAll('elite_works');await tcOpenEconomy(work.id,'entry');return {id:work.id};
 },width);
 await page.locator('#ecDirects').click();await page.locator('.ec-cost-sheet').waitFor();
 const launcher=page.locator('[data-sheet-export]'),status=page.locator('[data-sheet-status]');
 await launcher.click();assert.equal(await launcher.getAttribute('aria-expanded'),'false');assert.match(await status.innerText(),/Guarda/);
 const name='Partida hormigón QA '+width;
 await page.locator('[data-sheet-name]').fill(name);
 await page.locator('[data-sheet-date]').fill('2026-11-26');
 await page.locator('[data-sheet-column=offer]').fill('350,50');
 await page.locator('[data-sheet-column=initial]').fill('0');
 await page.locator('[data-sheet-column=updated]').fill('400,25');
 await page.locator('[data-sheet-save]').click();
 await page.locator('#ecCellStatus').filter({hasText:'Costes guardados'}).waitFor({timeout:8000});
 const writes=[];page.on('request',req=>{if(req.method()!=='GET'&&req.url().includes('/rest/v1/')&&!req.url().includes('/rpc/tc_cost_sheet_context'))writes.push(req.url())});
 for(const type of ['xlsx','pdf']){
  await launcher.click();assert.equal(await launcher.getAttribute('aria-expanded'),'true');
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('[data-sheet-export-format='+type+']').click()]);
  assert.equal(download.suggestedFilename(),'Costes-directos-2026-11-26.'+type);
  const local=await download.path(),bytes=fs.readFileSync(local);
  if(type==='xlsx'){
   const rows=await xlsxRows(bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength),DOMParser);
   assert.deepEqual(rows[1],['Partida','Oferta (€)','Plan inicial (€)','Plan actualizado (€)']);
   assert.deepEqual(rows[2].map(String),[name,'350.5','0','400.25']);
   assert.deepEqual(rows[3].map(String),['Total','350.5','0','400.25']);
   assert.equal(rows[0][1],'26/11/2026');
  }else{
   assert(bytes.subarray(0,5).equals(Buffer.from('%PDF-')));
   const body=execFileSync('pdftotext',['-layout',local,'-'],{encoding:'utf8'}).replace(/\s+/g,' ');
   assert(body.includes(name));assert(body.includes('26/11/2026'));assert(body.includes('350.5'));assert(body.includes('400.25'));assert(!body.includes(fixture.id));
  }
 }
 await page.locator('[data-sheet-column=offer]').fill('999');
 await launcher.click();assert.equal(await launcher.getAttribute('aria-expanded'),'false');assert.match(await status.innerText(),/Guarda/);
 assert.deepEqual(writes,[],'No se escribe al exportar ni al bloquear un borrador');
 console.log('PASS exportación comercial Costes directos',width);
 await page.close();
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
