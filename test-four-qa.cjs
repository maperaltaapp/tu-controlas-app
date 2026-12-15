/* Real browser + local PostgreSQL only. No account credentials or customer data. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-gantt-versions-')),port=Number(process.env.TC_GANTT_QA_PORT)||4173;
 const prepared=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:__dirname,encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
 const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath,'Chromium is required');
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:__dirname,env:{...process.env,PORT:String(port),TC_GANTT_QA_DATA:path.join(dir,'data')}});let serverError='';server.stderr.on('data',d=>serverError+=d);
 let browser;
 try{
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('QA server timeout: '+serverError)),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(timeout);resolve()}});server.on('exit',code=>{clearTimeout(timeout);reject(Error('QA server '+code+': '+serverError))})});
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu',...(process.env.CI?[]:['--no-zygote','--single-process'])],headless:true});
  const page=await browser.newPage({viewport:{width:1366,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'}),errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('dialog',async dialog=>{assert(!dialog.message().startsWith('Las dependencias reprogramarán'),'No routine date confirmation');await dialog.accept()});

  page.setDefaultTimeout(7500)
  await page.goto('http://127.0.0.1:'+port)
  await page.waitForFunction(()=>nativeReady&&WORK_PLANS.length>0)
  const check=async(name,fn)=>{try{await fn();console.log('PASS '+name)}catch(e){console.error('FAIL '+name+' '+e.message.slice(0,320));process.exitCode=1}}
  await check('RF01',async()=>{
   const r=await page.evaluate(()=>{
    const w=NATIVE_WORKS.find(w=>!w.archived_at),today=madridDay()
    const cal=tcCalendarForWork(w.id)
    const start=TCWorkCalendar.shift(today,5,cal)
    WORK_PLANS.find(p=>p.work_id===w.id).phases=[{id:'sample',name:'Aviso demo',start,end:start}]
    tasks('all')
    const visible=()=>$('taskResults').innerText.includes('Aviso demo')
    const a=visible();setStartMuted(w.id,true);const b=visible();setStartMuted(w.id,false)
    return [a,b,visible(),$('homeCounts').innerText.includes('Gantt')]
   });assert.deepEqual(r,[true,false,true,false])
  })
  await page.reload();await page.waitForFunction(()=>nativeReady&&WORK_PLANS.length>0)
  for(const width of [390,1366])await check('Gantt '+width,async()=>{
   await page.setViewportSize({width,height:820})
   await page.evaluate(()=>{const plan=WORK_PLANS.find(p=>p.phases?.length);plan.phases.at(-1).end=TCWorkCalendar.date(TCWorkCalendar.day(plan.phases[0].start)+450);openPlanning(plan.work_id);gSetScale('day')})
   await page.waitForTimeout(500)
   const result=await page.locator('#gBoard').evaluate(b=>{b.scrollLeft=0;const max=b.scrollWidth-b.clientWidth;b.scrollLeft=max;const moved=b.scrollLeft;b.scrollLeft=0;return [max,moved,b.scrollLeft]})
   console.log('scroll',width,result);assert(result[0]>width&&result[1]>0&&result[2]===0)
  })
  await page.reload();await page.waitForFunction(()=>nativeReady)
  await check('Obras',async()=>{
   await page.evaluate(()=>{works();openWorkForm()})
   await page.fill('#workName','Seguimiento Demo QA');await page.fill('#workNumber','QA152');await page.fill('#workSale','50000');await page.click('#workSave')
   await page.waitForFunction(()=>NATIVE_WORKS.some(w=>w.name==='Seguimiento Demo QA'))
   const id=await page.evaluate(()=>NATIVE_WORKS.find(w=>w.name==='Seguimiento Demo QA').id)
   await page.evaluate(id=>openWorkForm(id),id);await page.fill('#workName','Seguimiento nuevo QA');await page.click('#workSave')
   await page.waitForFunction(()=>NATIVE_WORKS.some(w=>w.name==='Seguimiento nuevo QA'))
   await page.evaluate(()=>works());await page.fill('#portfolioQuery','Seguimiento nuevo QA')
   await page.getByText('Seguimiento nuevo QA',{exact:true}).first().click()
   await page.waitForFunction(id=>workDetailId===id&&document.querySelector('#ecPanel'),id)
  })
 }finally{if(browser)await browser.close();server.kill()}
})().catch(error=>{console.error(error);process.exit(1)});
