/* Chromium exercises the confirmation and disconnected-write recovery, with no external transport. */
'use strict';
const assert=require('node:assert/strict'),http=require('node:http'),path=require('node:path'),{spawnSync}=require('node:child_process');
const {chromium}=require('playwright'),V4=require('../client-backup-v4.js');
const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath,'Chromium is required');
const A='11111111-1111-4111-8111-111111111111',W='22222222-2222-4222-8222-222222222222',X='33333333-3333-4333-8333-333333333333';
(async()=>{
 const works=[{id:W,user_id:A,name:'Obra que se recupera'},{id:X,user_id:A,name:'Otra obra'}];
 const tables=Object.fromEntries(V4.sources.map(([name])=>[name,name==='elite_works'?works:[]]));
 tables.elite_tasks=[{id:'uno',work_id:W,user_id:A},{id:'privado',work_id:X,user_id:A}];
 const counts=Object.fromEntries(Object.entries(tables).map(([name,value])=>[name,value.length]));
 const archive=await V4.build({userId:A,read:async()=>({owner_id:A,tables,counts,exported_at:'2026-12-10T18:00:00Z'})});
 const requests=[];
 const server=http.createServer((req,res)=>{requests.push(req.method);res.setHeader('Content-Type','text/html');res.end('<main id="lab"></main>')});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 let browser;
 try{
  browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:800}});
  await page.goto('http://127.0.0.1:'+server.address().port);
  for(const name of ['../client-backup-v4.js','../client-backup-preview.js','restore-one-work-check.cjs','work-restore-flow-lab.js','work-restore-preview-lab.js'])
   await page.addScriptTag({path:path.resolve(__dirname,name)});
  await page.evaluate(({A,W,raw,hash})=>{
   window.writes=[];window.readbacks=0;
   const opts={file:{text:async()=>raw},userId:A,workId:W,expectedHash:hash,guard:()=>true};
   window.mount=async active=>{
    let stored=null,firstRead=true;
    const transport=active?{mode:'local-qa',
     capability:async()=>({protocol:TCWorkRestoreFlowLab.PROTOCOL,owner_id:A,session_ref:'fixture-a',expires_at:Date.now()+60000}),
     inspect:async({binding})=>({...binding,state:'ready',records:2,review_ref:'fixture-review',expires_at:Date.now()+60000}),
     recover:async({binding,body})=>{writes.push(JSON.parse(body));stored={...binding,state:'committed',records:2};throw Error('Respuesta perdida QA');},
     receipt:async()=>{readbacks++;if(firstRead){firstRead=false;throw Error('Lectura perdida QA');}return stored;}
    }:null;
    const flow=await TCWorkRestoreFlowLab.prepare({...opts,transport});
    TCWorkRestorePreviewLab.mountRecovery(document.querySelector('#lab'),{flow});
   };
  },{A,W,raw:archive.json,hash:archive.snapshot.integrity.sha256});
  await page.evaluate(()=>window.mount(false));
  const recovery=page.getByRole('button',{name:'Recuperar esta obra',exact:true});
  assert.equal(await recovery.count(),0);
  await page.evaluate(()=>window.mount(true));
  const confirmText='¿Recuperar «Obra que se recupera» de esta copia?';
  page.once('dialog',async dialog=>{assert(dialog.message().startsWith(confirmText));await dialog.dismiss();});
  await recovery.click();await page.getByRole('status').filter({hasText:'Recuperación cancelada'}).waitFor();
  assert.equal(await page.evaluate(()=>writes.length),0);
  await page.evaluate(()=>window.mount(true));
  page.once('dialog',async dialog=>{assert(dialog.message().includes('No se sobrescriben otras obras'));await dialog.accept();});
  await recovery.click();
  await page.getByRole('status').filter({hasText:'No se pudo confirmar'}).waitFor();
  assert.equal(await recovery.isVisible(),false);
  await page.getByRole('button',{name:'Comprobar el resultado',exact:true}).click();
  await page.getByRole('status').filter({hasText:'Recuperación verificada'}).waitFor();
  const saved=await page.evaluate(()=>({writes,readbacks}));
  assert.equal(saved.writes.length,1);assert.equal(saved.readbacks,2);
  assert.deepEqual(saved.writes[0].tables.elite_works.map(row=>row.id),[W]);
  assert.deepEqual(saved.writes[0].tables.elite_tasks.map(row=>row.id),['uno']);
  assert(!JSON.stringify(saved.writes).includes(X));
  assert(requests.every(method=>method==='GET'),'The laboratory browser never uploads an archive.');
  console.log('PASS browser recovery QA: hidden when unavailable, exact work confirmation, cancel with no write and read-only recheck after lost response.');
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve))}
})().catch(err=>{console.error(err);process.exitCode=1});
