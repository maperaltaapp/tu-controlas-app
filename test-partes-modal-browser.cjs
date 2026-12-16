const {spawn,spawnSync}=require('node:child_process'),path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),{chromium}=require('playwright');
(async()=>{
 assert.equal(spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{encoding:'utf8'}).status,0);
 const port=Number(process.env.TC_MODAL_QA_PORT)||4356,dir=fs.mkdtempSync('/tmp/tc-modal-db-');
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{env:{...process.env,PORT:String(port),TC_GANTT_QA_DATA:path.join(dir,'db')}});
 server.stderr.on('data',x=>process.stderr.write(x));let browser;
 try{
 await new Promise((ok,no)=>{const t=setTimeout(()=>no(Error('timeout')),40000);server.stdout.on('data',x=>{if(x.toString().includes('QA database ready')){clearTimeout(t);ok();}})});
 browser=await chromium.launch({executablePath:process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version']).status===0),args:['--no-sandbox','--disable-dev-shm-usage']});
 for(const width of [390,1366]){
 const page=await browser.newPage({viewport:{width,height:850},hasTouch:width===390});let confirmations=[],accept=false;
 page.on('dialog',async d=>{confirmations.push(d.message());await (accept?d.accept():d.dismiss())});
 await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&nativeReady);
 const header=()=>page.locator('.elite-header').evaluate(d=>d.offsetHeight),h=await header();
 const outside=async()=>{
  const b=await page.locator('#taskDialog').boundingBox();
  const near=b.x>3?[Math.floor(b.x/2),Math.floor(innerHeightSafe())]:[20,Math.floor(b.y/2)];
  function innerHeightSafe(){return 425}
  assert(near[0]<b.x||near[1]<b.y);
  await (width===390?page.touchscreen.tap(...near):page.mouse.click(...near));
 };
 const work=await page.evaluate(async()=>{
  const [created]=await eliteRequest('/rest/v1/elite_works',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({name:'QA cierre Parte'})});
  NATIVE_WORKS=await readAll('elite_works');return created.id;
 });
 const open=()=>page.evaluate(id=>editDailyReport(null,id,'2026-12-10'),work);
 await open();await page.locator('#dailyForm').waitFor();
 const dialog=await page.locator('#taskDialog').boundingBox();assert(dialog.x>=0&&dialog.x+dialog.width<=width&&dialog.y>=0&&dialog.y+dialog.height<=850);
 await outside();
 if(process.env.TC_RED==='1'){assert.equal(await page.locator('#dailyForm').isVisible(),true);console.log('REPRO: tap exterior sin efecto',width);await page.close();continue;}
 await page.locator('#dailyForm').waitFor({state:'detached'});
 assert.equal(confirmations.length,0);assert.equal(await header(),h);
 await open();if(await page.locator('#daName0').count()===0)await page.locator('#dailyManual').click();
 await page.locator('#daName0').fill('Borrador no guardado');
 await outside();await page.waitForFunction(()=>document.querySelector('#dailyForm'));
 assert.equal(confirmations.length,1);assert.equal(await page.locator('#daName0').inputValue(),'Borrador no guardado');
 await page.keyboard.press('Escape');assert.equal(confirmations.length,2);
 await page.locator('#closeTask').click();assert.equal(confirmations.length,3);
 accept=true;await outside();await page.locator('#dailyForm').waitFor({state:'detached'});assert.equal(confirmations.length,4);assert.equal(await header(),h);
 await open();await page.locator('#dailyManual').click();await page.locator('#daName0').fill('Trabajo inicial del lote');
 await page.locator('#dailyBatch').click();await page.locator('#dailyBatchForm').waitFor();
 const note=page.locator('textarea[data-batch-date="2026-12-10"][data-batch-field="observations"]').first();
 await note.fill('No perder esta anotación');
 accept=false;await outside();assert.equal(confirmations.length,5);assert.equal(await note.inputValue(),'No perder esta anotación');
 accept=true;await outside();await page.locator('#dailyForm').waitFor();assert.equal(confirmations.length,6);
 assert.equal(await page.locator('#daName0').inputValue(),'Trabajo inicial del lote');
 console.log('PASS outside/X/Escape, no lost draft, unchanged header',width);await page.close();
 }
 }finally{await browser?.close();server.kill();fs.rmSync(dir,{recursive:true,force:true})}
})().catch(e=>{console.error(e);process.exitCode=1});
