/* Exact candidate and rollback on a disposable local-only PostgreSQL database. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const nodeDir=process.env.TC_WORK_RESTORE_QA_NODE_DIR,host=process.env.TC_WORK_RESTORE_PG_SOCKET,port=Number(process.env.TC_WORK_RESTORE_PG_PORT);
assert.match(nodeDir||'',/^\/(?:tmp|workspace\/scratch)\/[a-zA-Z0-9._/-]+$/);
assert.equal(host,'127.0.0.1');assert(Number.isInteger(port)&&port>=1024);
const {Client}=require(path.join(nodeDir,'pg'));
const dir='proposals/beta-f8-work-restore/';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const [A,B,W,W2,OTHER,SA,SB]=Array.from({length:7},(_,i)=>id(i+1));
const baseGuard='549ee3058de6cb0b0b562c7d37ceaa72';
const payload=work=>{
 const names=['elite_works','elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions','elite_work_checklist_items',
 'elite_daily_reports','elite_incidents','elite_contract_plan_versions','elite_contract_plan_drafts','elite_work_contractors',
 'elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history'];
 const tables=Object.fromEntries(names.map(n=>[n,[]]));
 tables.elite_works=[{id:work,user_id:A,name:'Obra de la copia'}];
 return JSON.stringify({protocol:'tc-one-work-v1',owner_id:A,work_id:work,source_sha256:'a'.repeat(64),tables,shared:{companies:[],calendar:[]}});
};
(async()=>{
 const db=new Client({host,port,user:process.env.USER,database:'tu_controlas_restore_ci',connectionTimeoutMillis:3000});
 try{
  await db.connect();
  await db.query(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text);
   create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
   grant usage on schema auth to authenticated;`);
  for(const name of ['tasks-schema','native-schema','subcontractor-controls','planning-schema'])
   await db.query(fs.readFileSync(name+'.sql','utf8'));
  await db.query(`create table public.elite_holiday_calendars(user_id uuid primary key,revision integer not null,exceptions jsonb not null,updated_at timestamptz not null);
   create table elite_private.tc_restore_context_v3(txid bigint primary key,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now());`);
  await db.query(fs.readFileSync(dir+'original-report-guard.sql','utf8'));
  const p2Lock=fs.readFileSync('proposals/p2-2-availability/release-candidate.sql','utf8')
   .match(/create function elite_private\.tc_lock_assignment_review_sources\(\)[\s\S]*?revoke all on function elite_private\.tc_lock_assignment_review_sources\(\) from public,anon,authenticated;/)?.[0];
  assert(p2Lock);await db.query(p2Lock);
  await db.query('create trigger aa_tc_review_lock before insert or update or delete on public.elite_contractors for each statement execute function elite_private.tc_lock_assignment_review_sources()');
  const candidate=fs.readFileSync(dir+'candidate.sql','utf8');
  await assert.rejects(db.query(candidate),/Falta el bloqueo concurrente/);
  await db.query('rollback');
  assert.equal((await db.query("select to_regclass('elite_private.tc_work_restore_v1_beta') is null absent")).rows[0].absent,true);
  await db.query('create trigger aa_tc_review_lock before insert or update or delete on public.elite_holiday_calendars for each statement execute function elite_private.tc_lock_assignment_review_sources()');
  await db.query(candidate);
  assert.equal((await db.query("select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname like 'tc_work_restore_v1_%'")).rows[0].n,4);
  const surface=(await db.query(`select
   has_function_privilege('authenticated','public.tc_work_restore_v1_confirm(text,uuid,uuid)','EXECUTE') AS "client",
   has_function_privilege('anon','public.tc_work_restore_v1_confirm(text,uuid,uuid)','EXECUTE') AS "guest",
   has_function_privilege('authenticated','elite_private.tc_recover_work_transaction_v1_private(uuid,jsonb,jsonb,jsonb)','EXECUTE') AS "core",
   has_table_privilege('authenticated','elite_private.tc_work_restore_v1_review','SELECT') AS "reviews",
   has_table_privilege('authenticated','elite_private.tc_work_restore_v1_result','SELECT') AS "receipts"`)).rows[0];
  assert.deepEqual(surface,{client:true,guest:false,core:false,reviews:false,receipts:false});
  await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[A,B]);
  await db.query("insert into auth.sessions(id,user_id) values($1,$2),($3,$4)",[SA,A,SB,B]);
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Obra B')",[OTHER,B]);
  const call=async(role,owner,sid,statement,args=[],anonymous=false)=>{
   assert(['anon','authenticated'].includes(role));
   await db.query('begin');
   try{
    await db.query('set local role '+role);
    await db.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
     [owner||'',JSON.stringify({session_id:sid,is_anonymous:anonymous})]);
    const r=await db.query(statement,args);await db.query('commit');return r.rows[0].result;
   }catch(error){await db.query('rollback');throw error;}
  };
  const enabled='select public.tc_work_restore_v1_capability() result',prep='select public.tc_work_restore_v1_prepare($1,$2) result',
   confirm='select public.tc_work_restore_v1_confirm($1,$2,$3) result',receipt='select public.tc_work_restore_v1_receipt($1,$2) result';
  assert.deepEqual(await call('authenticated',A,SA,enabled),{state:'disabled'});
  await assert.rejects(call('anon',null,null,enabled),/permission denied/i);
  await assert.rejects(call('authenticated',A,SA,prep,[payload(W),W]),/no está activa/);
  await db.query('update elite_private.tc_work_restore_v1_beta set enabled=true where singleton');
  const capability=await call('authenticated',A,SA,enabled);
  assert.equal(capability.protocol,'tc-one-work-v1');assert.equal(capability.release,'beta-f8-work-restore.2');
  assert.equal((await call('authenticated',B,SB,enabled)).state,'enabled','All current and future authenticated accounts use the same release gate');
  await assert.rejects(call('authenticated',B,SB,prep,[payload(W),W]),/El expediente no corresponde a esta obra/);
  assert.deepEqual(await call('authenticated',A,SA,enabled,[],true),{state:'disabled'});
  const reviewed=await call('authenticated',A,SA,prep,[payload(W),W]);
  const result=await call('authenticated',A,SA,confirm,[payload(W),W,reviewed.review_ref]);
  assert.equal(result.state,'committed');
  assert.deepEqual(await call('authenticated',A,SA,confirm,[payload(W),W,reviewed.review_ref]),result);
  assert.deepEqual(await call('authenticated',A,SA,receipt,[W,reviewed.review_ref]),result);
  assert.equal(await call('authenticated',B,SB,receipt,[W,reviewed.review_ref]),null);
  const pending=await call('authenticated',A,SA,prep,[payload(W2),W2]);
  const rows=(await db.query('select * from public.elite_works order by id')).rows;
  await db.query(fs.readFileSync(dir+'rollback.sql','utf8'));
  await assert.rejects(call('authenticated',A,SA,confirm,[payload(W2),W2,pending.review_ref]),/permission denied/i);
  assert.deepEqual(await call('authenticated',A,SA,receipt,[W,reviewed.review_ref]),result);
  assert.deepEqual((await db.query('select * from public.elite_works order by id')).rows,rows);
  assert.equal((await db.query("select md5(prosrc) hash from pg_proc where oid='elite_private.daily_activity_guard()'::regprocedure")).rows[0].hash,baseGuard);
  console.log('PASS exact beta SQL and rollback: disabled by default, four authenticated operations, private helpers inaccessible, same receipt, guard restored and work untouched.');
 }finally{await db.end();}
})().catch(err=>{console.error(err);process.exitCode=1});
