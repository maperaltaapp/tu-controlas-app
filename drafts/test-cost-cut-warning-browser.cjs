const assert=require('node:assert/strict'),os=require('node:os'),fs=require('node:fs'),path=require('node:path'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const root=path.resolve(__dirname,'..'),data=fs.mkdtempSync(path.join(os.tmpdir(),'tc-warning-qa-')),port=4199;
 const prepare=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:root,encoding:'utf8'});assert.equal(prepare.status,0,prepare.stderr);
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:root,env:{...process.env,PORT:String(port),TC_GANTT_QA_DATA:path.join(data,'db')}});
 let browser,err='';server.stderr.on('data',d=>err+=d);
 try{
  await new Promise((ok,no)=>{const wait=setTimeout(()=>no(Error(err||'QA startup timed out')),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(wait);ok()}});server.once('exit',code=>{clearTimeout(wait);no(Error(err||'QA exited '+code));});});
  const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath);
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const page=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'}),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const work='33333333-3333-4333-8333-333333333333';
  await page.goto('http://127.0.0.1:'+port);await page.waitForFunction(()=>window.qaState&&nativeReady);
  const rows=await page.evaluate(async work=>{
   const [plan]=await readAll('elite_work_plans','work_id=eq.'+work),leaves=TCCostSheet.leaves(plan.phases);
   const cut=planningToday(),ended=leaves.filter(x=>x.end<=cut).slice(0,2).map(x=>x.name),future=leaves.find(x=>x.end>cut)?.name;
   await tcOpenEconomy(work,'entry');
   return {ended,future};
  },work);
  assert.equal(rows.ended.length,2);assert(rows.future);
  await page.locator('#ecDirects').click();
  const field=name=>page.getByRole('textbox',{name:'Plan actualizado · '+name,exact:true});
  for(const name of rows.ended)await field(name).fill('2000');
  await field(rows.future).fill('4000');
  await page.locator('[data-sheet-mode]').selectOption('manual');
  const actual=page.locator('[data-sheet-actual]'),warning=page.locator('[data-sheet-cutoff-warning]');
  assert(await warning.isHidden(),'A missing actual is not zero');
  await actual.fill('3800');await warning.waitFor();
  assert.match((await warning.innerText()).replace(/[.\u00a0\u202f]/g,''),/3800 € reales frente a 4000 € previstos.*200 € menos/);
  assert(await page.locator('[data-sheet-save]').isEnabled(),'Comparing against the plan must not block a verified saving');
  assert.equal(await page.locator('[data-sheet-status]').innerText(),'');
  await page.setViewportSize({width:1366,height:900});
  assert(await warning.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'Warning fits at desktop width');
  await actual.fill('4000');assert(await warning.isHidden());
  await actual.fill('3800');await warning.waitFor();
  await field(rows.ended[1]).fill('1600');assert(await warning.isHidden());
  assert.deepEqual(errors,[]);
  console.log('PASS direct costs browser: 3,800 vs 4,000 due, 4,000 future excluded, warning clears after a correction; no production writes.');
 }finally{if(browser)await browser.close();server.kill();}
})().catch(err=>{console.error(err);process.exit(1);});
