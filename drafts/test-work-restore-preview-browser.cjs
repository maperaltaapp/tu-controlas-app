/* Local read-only preview. Never sends a restore request. */
'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {chromium}=require('playwright'),V4=require('../client-backup-v4.js');
const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath,'Chromium is required');
const A='11111111-1111-4111-8111-111111111111',W='22222222-2222-4222-8222-222222222222',X='33333333-3333-4333-8333-333333333333';
async function archive(works){
 const tables=Object.fromEntries(V4.sources.map(([name])=>[name,name==='elite_works'?works:[]]));
 const counts=Object.fromEntries(Object.entries(tables).map(([name,value])=>[name,value.length]));
 return (await V4.build({userId:A,read:async()=>({owner_id:A,tables,counts,exported_at:'2026-12-10T18:00:00Z'})})).snapshot;
}
(async()=>{
 const works=[{id:W,user_id:A,name:'Obra ausente QA'},{id:X,user_id:A,name:'Obra vigente QA'}];
 const source=await archive(works),destination=await archive([works[1]]);
 const requests=[];
 const server=http.createServer((req,res)=>{requests.push([req.method,req.url]);res.setHeader('Content-Type','text/html');res.end('<main id="lab"></main>')});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:800}});
  await page.goto('http://127.0.0.1:'+server.address().port);
  for(const name of ['../client-backup-v4.js','../client-backup-preview.js','restore-one-work-check.cjs','work-restore-preview-lab.js'])
   await page.addScriptTag({path:path.resolve(__dirname,name)});
  await page.evaluate(({source,destination,A,works,W})=>{
   window.sessionCurrent=true;
   window.hold=false;
   window.release=null;
   window.ui=TCWorkRestorePreviewLab.mount(document.querySelector('#lab'),{works,current:()=>sessionCurrent,
    check:async(workId,guard)=>{
     if(hold&&workId===W)await new Promise(r=>window.release=r);
     return TCWorkRestoreCheckLab.evaluation({source,destination,workId,userId:A});
    }
   });
  },{source,destination,A,works,W});
  const selector=page.getByRole('combobox'),button=page.getByRole('button',{name:'Comprobar obra'}),status=page.getByRole('status');
  assert(await button.isDisabled());
  await selector.selectOption(W);await button.click();
  await status.filter({hasText:'Datos comprobados: 1 registro de esta obra.'}).waitFor();
  await selector.selectOption(X);await button.click();
  await status.filter({hasText:'La obra ya existe. No se sobrescribirá.'}).waitFor();
  await page.evaluate(()=>window.hold=true);
  await selector.selectOption(W);await button.click();await status.filter({hasText:'Comprobando'}).waitFor();
  await selector.selectOption(X);await button.click();await status.filter({hasText:'La obra ya existe'}).waitFor();
  await page.evaluate(()=>window.release());
  await page.waitForTimeout(100);
  assert.match(await status.textContent(),/La obra ya existe/);
  await selector.selectOption(W);await button.click();await status.filter({hasText:'Comprobando'}).waitFor();
  await page.evaluate(()=>{window.sessionCurrent=false;window.ui.invalidate();window.release()});
  await page.waitForTimeout(100);
  assert.equal(await status.textContent(),'');
  assert.equal(await page.getByRole('button',{name:/recuperar|restaurar/i}).count(),0);
  assert(requests.every(([method])=>method==='GET'),'The preview never uploads the archive or mutates a record.');
  console.log('PASS browser preview: checks absent or existing work; a late result cannot override a new selection or logged-out view; no writes.');
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve))}
})().catch(err=>{console.error(err);process.exitCode=1});
