/* V4 recovery test against the deployed-function-based source in an isolated PG fixture.
   This test never contacts a customer Supabase database. */
const assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
const V4=require('../client-backup-v4.js');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const WA='33333333-3333-4333-8333-333333333333',WB='44444444-4444-4444-8444-444444444444';
(async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema elite_private;create table auth.users(id uuid primary key);");
  await db.exec("create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;");
  await db.query("insert into auth.users(id) values($1),($2)",[A,B]);
  await db.exec("create table elite_private.tc_restore_context_v3(txid bigint not null,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now(),primary key(txid,backend_pid,user_id));revoke all on elite_private.tc_restore_context_v3 from public,anon,authenticated;");
  await db.exec("create table elite_works(id uuid primary key,user_id uuid not null references auth.users(id),name text,unique(id,user_id));create table elite_work_plans(work_id uuid primary key,user_id uuid not null references auth.users(id),phases jsonb not null,baseline jsonb not null,baseline_at timestamptz);");
  for(const name of ['elite_works','elite_work_plans'])await db.exec('alter table '+name+' enable row level security; grant select on '+name+' to authenticated;create policy owner_read on '+name+' for select to authenticated using(auth.uid()=user_id);');
  const ids=new Set(['elite_works','elite_work_plans','tc_cost_forecast_snapshots']);
  const numeric=new Set(['elite_history','elite_plan_versions','elite_ai_learning_history','elite_ai_correction_history']);
  for(const [table] of V4.sources){
   if(ids.has(table))continue;
   const id=numeric.has(table)?'id bigint generated always as identity primary key':'id text primary key';
   await db.exec('create table public."'+table+'"('+id+',user_id uuid not null references auth.users(id),work_id text,group_key text,name text,amount numeric);alter table public."'+table+'" enable row level security;grant select,insert,update,delete on public."'+table+'" to authenticated;create policy owner on public."'+table+'" to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);');
  }
  await db.exec(fs.readFileSync('tc-cost-forecast-schema.sql','utf8'));

  await db.exec("alter table elite_works add column archived_at timestamptz; alter table elite_work_economic_entries alter column work_id type uuid using work_id::uuid; alter table elite_work_economic_entries add column kind text,add column entry_date date;");
  await db.query("insert into elite_works(id,user_id,name) values($1,$2,'A'),($3,$4,'B')",[WA,A,WB,B]);
  await db.exec(fs.readFileSync('client-snapshot-v4.sql','utf8'));
  await db.exec(fs.readFileSync('restore-empty-owner-v4-scoped.sql','utf8')+'\ngrant execute on function public.tc_restore_empty_owner_v4(jsonb) to authenticated;');
  await db.exec(fs.readFileSync('drafts/certificado-acumulado-prototipo.sql','utf8'));
  await db.exec(fs.readFileSync('drafts/certificado-copia-v5-prototipo.sql','utf8'));
  const R1='aaaa1111-1111-4111-8111-111111111111',R2='aaaa2222-2222-4222-8222-222222222222',RB='bbbb3333-3333-4333-8333-333333333333';
  await db.query("insert into tc_certification_checkpoints(id,work_id,user_id,cutoff,revision,amount,recorded_at) values($1,$2,$3,'2026-11-24',1,42000,'2026-11-25T10:00:00Z'),($4,$2,$3,'2026-12-01',2,61000,'2026-12-02T10:00:00Z'),($5,$6,$7,'2026-11-24',1,27000,'2026-11-25T10:00:00Z')",[R1,WA,A,R2,RB,WB,B]);
  const asA=()=>db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");
  const snapshot=async version=>(await db.query('select public.tc_export_owner_v'+version+'() data')).rows[0].data;
  await asA();const v4=await snapshot(4),v5=await snapshot(5);
  assert.equal(Object.keys(v4.tables).length,23);assert.equal(Object.keys(v5.tables).length,24);
  assert.equal(v5.counts.tc_certification_checkpoints,2);
  assert.deepEqual(v5.tables.tc_certification_checkpoints.map(c=>c.id),[R1,R2]);
  const restore=(version,archive)=>db.query('select public.tc_restore_empty_owner_v'+version+'($1::jsonb) result',[JSON.stringify(archive)]);
  await assert.rejects(restore(5,v5),/ya tiene/);
  const wipeA=async()=>{await db.exec('reset role');await db.query('delete from elite_works where user_id=$1',[A]);await asA();};
  await wipeA();
  const invalid=structuredClone(v5);invalid.tables.tc_certification_checkpoints[1].work_id=WB;
  await assert.rejects(restore(5,invalid),/foreign key constraint/i);
  assert.equal((await snapshot(5)).counts.elite_works,0,'A late failure rolls back the V4 restoration too');
  assert.equal((await snapshot(5)).counts.tc_certification_checkpoints,0);
  const wrongOwner=structuredClone(v5);wrongOwner.tables.tc_certification_checkpoints[0].user_id=B;
  await assert.rejects(restore(5,wrongOwner),/otro propietario/);
  const found=(await restore(5,v5)).rows[0].result;
  assert.equal(found.restored,true);assert.equal(found.certification_checkpoints,2);assert.equal(found.tables,24);assert.equal(found.records,3);
  const received=await snapshot(5);
  assert.deepEqual(received.tables,v5.tables,'Every original field, certification ID, date and revision is preserved');
  assert.equal((await db.query("select tc_certified_at_cut($1,'2026-11-24')::float8 amount",[WA])).rows[0].amount,42000);
  await wipeA();
  assert.equal((await restore(4,v4)).rows[0].result.restored,true);
  assert.equal((await snapshot(5)).counts.tc_certification_checkpoints,0,'A genuine previous-format archive remains recoverable');
  await db.exec('reset role');
  assert.equal((await db.query('select amount::float8 amount from tc_certification_checkpoints where id=$1',[RB])).rows[0].amount,27000);
  console.log('PASS PROTOTIPO: V5 conserva dos certificados exactos y 23 tablas anteriores; V4 compatible, fallo tardío revierte todo y la otra cuenta no cambia.');
 }finally{await db.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
