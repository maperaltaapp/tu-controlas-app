/* Disposable PostgreSQL in WASM; no requests or production data. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const V4=require('../client-backup-v4.js');
const Preview=require('../client-backup-preview.js');
const Restore=require('../client-work-restore.js');
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const [A,B,W,KEEP,OTHER,SA,SB,T1,T2,T3]=Array.from({length:10},(_,i)=>id(i+1));
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text);
   create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
   grant usage on schema auth to authenticated;`);
  for(const name of ['tasks-schema','native-schema','subcontractor-controls','planning-schema','proposals/beta-f8-work-restore/original-report-guard','drafts/qa-setup','proposals/beta-f8-work-restore/candidate'])
   await db.exec(fs.readFileSync(name+'.sql','utf8'));
  const stubs=[];
  for(const [table,keys] of V4.sources){
   const exists=(await db.query('select to_regclass($1) is not null as yes',['public.'+table])).rows[0].yes;
   if(!exists){
    stubs.push(table);
    const cols=keys.split(',').filter(k=>k!=='user_id').map(k=>k+' text').join(', ');
    await db.exec(`create table public.${table}(user_id uuid not null${cols?', '+cols:''});
      alter table public.${table} enable row level security;
      create policy fixture_owner on public.${table} for select to authenticated using(auth.uid()=user_id);`);
   }
   if(!exists||table==='elite_holiday_calendars')
    await db.exec('grant select on public.'+table+' to authenticated');
  }
  await db.exec(fs.readFileSync('client-snapshot-v4.sql','utf8'));
  const call=async(owner,sid,statement,args=[])=>{
   await db.exec('begin;set local role authenticated;');
   try{
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[owner,JSON.stringify({session_id:sid,is_anonymous:false})]);
    const r=await db.query(statement,args);await db.exec('commit');return r.rows[0].result;
   }catch(error){await db.exec('rollback');throw error;}
  };
  await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[A,B]);
  await db.query('insert into auth.sessions(id,user_id) values($1,$2),($3,$4)',[SA,A,SB,B]);
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Seleccionada'),($3,$2,'Otra propia'),($4,$5,'Otra cuenta')",[W,A,KEEP,OTHER,B]);
  await db.query("insert into public.elite_tasks(id,user_id,work_id,title,category) values($1,$2,$3,'Tarea seleccionada','work'),($4,$2,$5,'Tarea que se conserva','work'),($6,$7,$8,'Tarea de otra cuenta','work')",[T1,A,W,T2,KEEP,T3,B,OTHER]);
  const snapshot=(owner,sid)=>call(owner,sid,'select public.tc_export_owner_v4() result');
  const beforeB=(await snapshot(B,SB)).tables;
  const beforeA=(await snapshot(A,SA)).tables;
  const backup=await V4.build({userId:A,read:()=>snapshot(A,SA)});
  const file={text:async()=>backup.json},hash=backup.snapshot.integrity.sha256;
  assert.equal(backup.snapshot.counts.elite_works,2);
  assert(!backup.json.includes('Otra cuenta'));
  await assert.rejects(Preview.buildWorkCopy({file,userId:B,exportApi:V4,workId:W,expectedHash:hash}),/otra cuenta/);
  const copy=JSON.parse((await Preview.buildWorkCopy({file,userId:A,exportApi:V4,workId:W,expectedHash:hash})).json);
  assert.equal(copy.restoration_supported,false);
  assert.deepEqual(copy.tables.elite_works.map(r=>r.id),[W]);
  assert.deepEqual(copy.tables.elite_tasks.map(r=>r.id),[T1]);
  assert(!JSON.stringify(copy).includes(KEEP));
  await db.query('delete from public.elite_tasks where id=$1',[T1]);
  await db.query('delete from public.elite_works where id=$1',[W]);
  const rpc=(name,spec,args)=>call(A,SA,`select public.tc_work_restore_v1_${name}(${spec}) result`,args);
  let writes=0,checked=null;
  const cfg={file,userId:A,workId:W,expectedHash:hash,guard:()=>true,transport:{
   mode:'beta-v1',
   capability:()=>rpc('capability','',[]),
   inspect:({binding,body})=>rpc('prepare','$1,$2',[body,binding.work_id]),
   recover:async({binding,body})=>{writes++;checked=binding;await rpc('confirm','$1,$2,$3',[body,binding.work_id,binding.review_ref]);throw Error('Respuesta simulada perdida');},
   receipt:binding=>rpc('receipt','$1,$2',[binding.work_id,binding.review_ref])
  }};
  assert.equal((await Restore.prepare(cfg)).state,'unavailable');
  await db.exec('update elite_private.tc_work_restore_v1_beta set enabled=true where singleton');
  const cancel=await Restore.prepare(cfg);
  assert.equal(cancel.state,'ready');
  assert.equal((await cancel.confirmAndRecover(()=>false)).state,'cancelled');
  assert.equal(writes,0);
  assert.equal((await snapshot(A,SA)).counts.elite_works,1);
  const flow=await Restore.prepare(cfg);
  assert.equal(flow.state,'ready');
  assert.equal((await flow.confirmAndRecover(r=>r.name==='Seleccionada'&&r.counts.elite_tasks===1)).state,'confirmed');
  assert.equal((await flow.confirmAndRecover(()=>true)).state,'confirmed');
  assert.equal(writes,1);
  const afterA=(await snapshot(A,SA)).tables;
  for(const table of ['elite_works','elite_tasks']){
   assert.deepEqual(afterA[table].map(({updated_at,...row})=>row),beforeA[table].map(({updated_at,...row})=>row));
   assert.deepEqual(afterA[table].filter(r=>r.id===KEEP||r.id===T2),beforeA[table].filter(r=>r.id===KEEP||r.id===T2));
  }
  assert.deepEqual((await snapshot(B,SB)).tables,beforeB);
  assert.equal(await call(B,SB,'select public.tc_work_restore_v1_receipt($1,$2) result',[W,checked.review_ref]),null);
  console.log('PASS actual V4 snapshot + single-work consultation download + selected-work recovery and receipt after lost response; other own work and other account unchanged.');
  console.log('Unpopulated backup-only fixture tables:',stubs.join(', '));
 }finally{await db.close();}
})().catch(err=>{console.error(err.message,err.stack);process.exitCode=1});
