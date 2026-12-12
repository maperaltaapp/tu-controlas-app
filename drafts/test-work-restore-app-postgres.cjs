/* Actual Ajustes UI + private test bridge + native disposable PostgreSQL. No public API. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process');
const assert=require('node:assert/strict'),{chromium}=require('playwright'),V4=require('../client-backup-v4.js'),V5=require('../certification-backup-v5-draft.js');
const root=path.dirname(__dirname);
const nodeDir=process.env.TC_WORK_RESTORE_QA_NODE_DIR,pgHost=process.env.TC_WORK_RESTORE_PG_SOCKET,port=Number(process.env.TC_WORK_RESTORE_PG_PORT);
assert.match(nodeDir||'',/^\/(?:tmp|workspace\/scratch)\/[a-zA-Z0-9._/-]+$/);
assert.equal(pgHost,'127.0.0.1');assert(Number.isInteger(port)&&port>=1024);
const {Client}=require(path.join(nodeDir,'pg'));
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const W='99999999-9999-4999-8999-999999999991',OTHER='99999999-9999-4999-8999-999999999992',
 FOREIGN='99999999-9999-4999-8999-999999999993',SA='99999999-9999-4999-8999-999999999994';
const T1='99999999-9999-4999-8999-999999999995',T2='99999999-9999-4999-8999-999999999996';
const C1='99999999-9999-4999-8999-999999999997',C2='99999999-9999-4999-8999-999999999998';
const WEB_PORT=4187;
const beta=process.env.TC_WORK_RESTORE_TEST_BETA==='1';
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-f8-app-native-'));
 const db=new Client({host:pgHost,port,user:process.env.USER,database:'tu_controlas_restore_ci',connectionTimeoutMillis:3000});
 let browser,server;
 try{
  await db.connect();
  await db.query(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text);
   create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
   grant usage on schema auth to authenticated;`);
  for(const name of ['tasks-schema','native-schema','subcontractor-controls','planning-schema'])
   await db.query(fs.readFileSync(path.join(root,name+'.sql'),'utf8'));
  await db.query(`create table public.elite_holiday_calendars(user_id uuid primary key,revision integer not null,exceptions jsonb not null,updated_at timestamptz not null);
   create table public.tc_certification_checkpoints(id uuid primary key,user_id uuid not null,work_id uuid not null,cutoff date not null check(cutoff>='2000-01-01'),revision integer not null check(revision>0),amount numeric(14,2) not null check(amount between 0 and 10000000000),recorded_at timestamptz not null,unique(work_id,revision));
   create table elite_private.tc_restore_context_v3(txid bigint primary key,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now());`);
  if(beta){
   const proposal=path.join(root,'proposals/beta-f8-work-restore');
   await db.query(fs.readFileSync(path.join(proposal,'original-report-guard.sql'),'utf8'));
   const lock=fs.readFileSync(path.join(root,'proposals/p2-2-availability/release-candidate.sql'),'utf8')
    .match(/create function elite_private\.tc_lock_assignment_review_sources\(\)[\s\S]*?revoke all on function elite_private\.tc_lock_assignment_review_sources\(\) from public,anon,authenticated;/)?.[0];
   assert(lock);await db.query(lock);
   for(const table of ['elite_contractors','elite_holiday_calendars'])await db.query(
    'create trigger aa_tc_review_lock before insert or update or delete on public.'+table+' for each statement execute function elite_private.tc_lock_assignment_review_sources()');
   await db.query(fs.readFileSync(path.join(proposal,'candidate.sql'),'utf8'));
  }else for(const name of ['work-restore-envelope-lab','work-restore-transaction-lab','work-restore-receipt-lab','work-restore-reference-lab','work-restore-review-lab'])
   await db.query(fs.readFileSync(path.join(__dirname,name+'.sql'),'utf8'));
  await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[A,B]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[SA,A]);
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Ya existe en A'),($3,$4,'Obra de B')",[OTHER,A,FOREIGN,B]);
  const before=(await db.query('select * from public.elite_works order by id')).rows;
  const tables=Object.fromEntries(V4.sources.map(([n])=>[n,[]]));
  tables.elite_works=[{id:W,user_id:A,name:'Obra que se recupera'},{id:OTHER,user_id:A,name:'Otra obra'}];
  tables.elite_tasks=[
   {id:T1,user_id:A,work_id:W,category:'work',title:'Tarea que se recupera'},
   {id:T2,user_id:A,work_id:OTHER,category:'work',title:'Tarea que no se envía'}];
  tables.tc_certification_checkpoints=[
   {id:C1,user_id:A,work_id:W,cutoff:'2026-12-01',revision:1,amount:1250.5,recorded_at:'2026-12-01T10:00:00Z'},
   {id:C2,user_id:A,work_id:OTHER,cutoff:'2026-12-02',revision:1,amount:750,recorded_at:'2026-12-02T10:00:00Z'}];
  const counts=Object.fromEntries(Object.entries(tables).map(([name,value])=>[name,value.length]));
  const archive=await V5.build({userId:A,read:async()=>({format:'tu-controlas-structured-export',version:5,owner_id:A,tables,counts,exported_at:'2026-12-10T18:00:00Z'})});
  const file=path.join(dir,'copia-v5-qa.json');fs.writeFileSync(file,archive.json);
  const prepared=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:root,encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
  server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:root,env:{...process.env,PORT:String(WEB_PORT),TC_GANTT_QA_DATA:path.join(dir,'app-data')}});
  let errors='';server.stderr.on('data',d=>errors+=d);
  await new Promise((resolve,reject)=>{
   const deadline=setTimeout(()=>reject(Error('QA app timeout: '+errors)),45000);
   server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(deadline);resolve()}});
   server.once('exit',code=>{clearTimeout(deadline);reject(Error('QA app exited '+code+': '+errors))});
  });
  const sql=async(q,args,clientRole=false)=>{
   await db.query('begin');
   try{
    if(clientRole)await db.query('set local role authenticated');
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[A,JSON.stringify({session_id:SA})]);
    const r=await db.query(q,args);await db.query('commit');return r.rows[0];
   }catch(e){await db.query('rollback');throw e;}
  };
  browser=await chromium.launch({executablePath:process.env.CHROME_BIN,headless:true,args:['--no-sandbox','--disable-dev-shm-usage']});
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'es-ES'});
  const operations=[];let failReadback=true,showCapability=false;
  if(beta)await page.route(url=>/\/rest\/v1\/rpc\/tc_work_restore_v1_(capability|prepare|confirm|receipt)$/.test(url.pathname),async route=>{
   assert.equal(route.request().method(),'POST');
   const method=new URL(route.request().url()).pathname.split('/').at(-1).replace('tc_work_restore_v1_','');
   const data=route.request().postDataJSON();operations.push(method==='confirm'?'recover':method==='prepare'?'inspect':method);
   if(method==='capability')return route.fulfill({json:(await sql('select public.tc_work_restore_v1_capability() result',[],true)).result});
   assert.equal(data.target_work,W);
   if(method==='prepare'||method==='confirm'){
    const body=JSON.parse(data.raw_body);
    assert.equal(body.source_sha256,archive.snapshot.integrity.sha256);
    assert(!data.raw_body.includes(OTHER)&&!data.raw_body.includes(T2)&&!data.raw_body.includes(C2));
    assert.equal(JSON.parse(data.raw_body).tables.tc_certification_checkpoints.length,1);
    if(method==='prepare')return route.fulfill({json:(await sql('select public.tc_work_restore_v1_prepare($1,$2) result',[data.raw_body,W],true)).result});
    await sql('select public.tc_work_restore_v1_confirm($1,$2,$3) result',[data.raw_body,W,data.target_review],true);
    return route.fulfill({status:503,json:{message:'Se perdió la respuesta de escritura QA después del commit'}});
   }
   if(failReadback){failReadback=false;return route.fulfill({status:503,json:{message:'No llegó la lectura QA'}});}
   return route.fulfill({json:(await sql('select public.tc_work_restore_v1_receipt($1,$2) result',[W,data.target_review],true)).result});
  });
  await page.exposeFunction('tcWorkRestoreQaCall',async(type,data)=>{
   operations.push(type);
   if(type==='capability'){
    if(!showCapability)return {protocol:'disabled'};
    const row=await sql('select elite_private.tc_work_restore_session_lab() session');
    return {protocol:'tc-one-work-qalab-v1',owner_id:A,session_ref:row.session,expires_at:Date.now()+60000};
   }
   if(type==='inspect'||type==='recover'){
    const {binding,body}=data,payload=JSON.parse(body);
    assert.equal(binding.work_id,W);assert.equal(payload.source_sha256,archive.snapshot.integrity.sha256);
    assert(!body.includes(OTHER)&&!body.includes(T2)&&!body.includes(C2)&&!body.includes('Tarea que no se envía'));
    assert.equal(JSON.parse(body).tables.tc_certification_checkpoints.length,1);
    if(type==='inspect')return (await sql('select elite_private.tc_prepare_work_restore_lab($1,$2) review',[body,W])).review;
    await sql('select elite_private.tc_confirm_work_restore_lab($1,$2,$3) receipt',[body,W,binding.review_ref]);
    throw Error('Se perdió la respuesta de escritura QA después del commit');
   }
   if(type==='receipt'){
    if(failReadback){failReadback=false;throw Error('No llegó la lectura QA');}
    return (await sql('select elite_private.tc_get_confirmed_work_restore_lab($1,$2) receipt',[data.work_id,data.review_ref])).receipt;
   }
   throw Error('Operación no disponible en QA');
  });
  const scopedRead=url=>url.searchParams.get('user_id')==='eq.'+A&&
   (url.searchParams.get('select')==='id,user_id'||url.searchParams.get('select')==='user_id,revision,updated_at');
  await page.route(scopedRead,async route=>{
   assert.equal(route.request().method(),'GET');
   const url=new URL(route.request().url()),id=url.searchParams.get('id')?.slice(3);
   if(url.searchParams.get('select')==='id,user_id'){
    const rows=(await db.query('select id,user_id from public.elite_works where id=$1 and user_id=$2',[id,A])).rows;
    return route.fulfill({json:rows});
   }
   return route.fulfill({json:[]});
  });
  await page.goto('http://127.0.0.1:'+WEB_PORT);
  await page.waitForFunction(()=>window.qaState&&qaState().plans>0);
  await page.getByRole('button',{name:'Ajustes',exact:true}).click();
  await page.evaluate(()=>localStorage.setItem(TCAuth.storageKey,JSON.stringify(session)));
  const pick=async()=>{await page.locator('#backupCheckInput').setInputFiles(file);
   await page.waitForFunction(()=>document.querySelector('#sync')?.textContent.includes('Huella SHA-256 correcta')&&
    !document.querySelector('#backupCheckInput')?.disabled);
   await page.getByRole('combobox',{name:'Ver obra en la copia'}).selectOption({label:'Obra que se recupera'});};
  const check=page.getByRole('button',{name:'Comprobar recuperación',exact:true});
  const recover=page.getByRole('button',{name:'Recuperar esta obra',exact:true});
  const panel=page.locator('#tcBackupWorks');
  await pick();await check.click();await panel.getByText('Empresas y calendario comprobados.',{exact:false}).waitFor().catch(async e=>{console.error('DEBUG PANEL',await panel.innerText(),'OPERATIONS',operations);throw e;});
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#tcBackupWorks button')).find(e=>e.textContent==='Comprobar recuperación')?.disabled);
  assert.equal(await recover.count(),0);assert.deepEqual(operations,beta?['capability']:[]);
  if(beta)await db.query('update elite_private.tc_work_restore_v1_beta set enabled=true where singleton');
  else{
   for(const script of ['restore-one-work-check.cjs','work-restore-flow-lab.js','work-restore-preview-lab.js'])
    await page.addScriptTag({path:path.join(__dirname,script)});
   await page.evaluate(()=>{
    window.tcWorkRestoreQaBridge=opts=>TCWorkRestoreFlowLab.prepare({...opts,transport:{mode:'local-qa',
     capability:()=>tcWorkRestoreQaCall('capability'),inspect:x=>tcWorkRestoreQaCall('inspect',x),
     recover:x=>tcWorkRestoreQaCall('recover',x),receipt:x=>tcWorkRestoreQaCall('receipt',x)}});
   });
   await pick();await check.click();await panel.getByText('Empresas y calendario comprobados.',{exact:false}).waitFor();
   await page.waitForFunction(()=>!Array.from(document.querySelectorAll('#tcBackupWorks button')).find(e=>e.textContent==='Comprobar recuperación')?.disabled);
   assert.equal(await recover.count(),0);assert.deepEqual(operations,['capability']);
  }
  showCapability=true;
  await check.click();await recover.waitFor();
  page.once('dialog',async dialog=>{assert(dialog.message().includes('Obra que se recupera'));await dialog.dismiss()});
  await recover.click();await panel.getByText('Recuperación cancelada.',{exact:false}).waitFor();
  assert.equal(operations.filter(x=>x==='recover').length,0);
  await check.click();await recover.waitFor();
  page.once('dialog',async dialog=>{assert(dialog.message().includes(archive.snapshot.integrity.sha256.slice(0,12)));await dialog.accept()});
  await recover.click();await panel.getByText('No se pudo confirmar.',{exact:false}).waitFor();
  assert.equal(await recover.isVisible(),false);
  await page.getByRole('button',{name:'Comprobar el resultado',exact:true}).click();
  await panel.getByText('Recuperación verificada.',{exact:true}).waitFor();
  assert.equal(operations.filter(x=>x==='recover').length,1);
  assert.equal(operations.filter(x=>x==='receipt').length,2);
  assert.equal((await db.query('select count(*)::int n from elite_private.'+(beta?'tc_work_restore_v1_result':'tc_lab_work_restore_results'))).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from public.elite_tasks where id=$1 and work_id=$2',[T1,W])).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from public.tc_certification_checkpoints where id=$1 and work_id=$2',[C1,W])).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from public.tc_certification_checkpoints where id=$1',[C2])).rows[0].n,0);
  assert.deepEqual((await db.query('select * from public.elite_works where id<>$1 order by id',[W])).rows,before);
  await check.click();await panel.getByText('La obra ya existe.',{exact:false}).waitFor();
  assert.equal(await recover.count(),0);
  assert.equal(await page.getByRole('button',{name:'Recuperar copia',exact:true}).count(),1);
  assert.equal(await page.getByRole('button',{name:'Descargar datos de esta obra',exact:true}).count(),1);
  console.log('PASS actual Ajustes UI and PostgreSQL '+(beta?'(exact beta API)':'(QA bridge)')+': V5 certificate selected by work, capability off, cancellation, single commit, receipt read after loss, other works untouched.');
 }finally{if(browser)await browser.close();if(server)server.kill();await db.end();}
})().catch(err=>{console.error(err);process.exitCode=1});
