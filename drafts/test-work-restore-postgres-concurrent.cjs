/* Two real PostgreSQL connections to a disposable local-only database. */
'use strict';
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const nodeDir=process.env.TC_WORK_RESTORE_QA_NODE_DIR,host=process.env.TC_WORK_RESTORE_PG_SOCKET;
assert.match(nodeDir||'',/^\/tmp\/tc-[a-zA-Z0-9._/-]+$/);
assert(host==='127.0.0.1'||/^\/tmp\/tc-[a-zA-Z0-9._/-]+$/.test(host||''),'Only explicitly local PostgreSQL is allowed');
const {Client}=require(path.join(nodeDir,'pg'));
const testPort=Number(process.env.TC_WORK_RESTORE_PG_PORT);
assert(Number.isInteger(testPort)&&testPort>=1024);
const db='tu_controlas_restore_ci',serverUser=process.env.USER;
assert.match(serverUser||'',/^[a-zA-Z0-9_-]+$/);
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const [A,B,W,OTHER,FOREIGN,LATE,C,STALE,EXPIRED,SA,SB,SA2]=Array.from({length:12},(_,i)=>id(i+1));
const wait=async ready=>{
 for(let i=0;i<60;i++){if(await ready())return;await new Promise(r=>setTimeout(r,75));}
 throw Error('No se observó la espera de la segunda transacción de QA.');
};
const use=(c,owner,sid)=>c.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
 [owner,JSON.stringify({session_id:sid})]);
function body(work,companies,calendar,name='Obra restaurada'){
 const tableNames=['elite_works','elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions','elite_work_checklist_items',
 'elite_daily_reports','elite_incidents','elite_contract_plan_versions','elite_contract_plan_drafts','elite_work_contractors','elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history'];
 const tables=Object.fromEntries(tableNames.map(name=>[name,[]]));
 tables.elite_works=[{id:work,user_id:A,name}];
 if(companies.length)tables.elite_work_contractors=[{id:id(101),user_id:A,work_id:work,contractor_id:C,name:'Empresa QA'}];
 return JSON.stringify({protocol:'tc-one-work-qalab-v1',owner_id:A,work_id:work,source_sha256:'a'.repeat(64),tables,shared:{companies,calendar}});
}
(async()=>{
 const options={host,port:testPort,user:serverUser,database:db,connectionTimeoutMillis:3000};
 const control=new Client({...options,application_name:'tc-restore-fixture'});
 const left=new Client({...options,application_name:'tc-restore-first'});
 const right=new Client({...options,application_name:'tc-restore-second'});
 const clients=[control,left,right];
 try{
  await Promise.all(clients.map(c=>c.connect()));
  await control.query(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text);
   create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
   grant usage on schema auth to authenticated;`);
  for(const name of ['tasks-schema','native-schema','subcontractor-controls','planning-schema','registry-schema'])
   await control.query(fs.readFileSync(name+'.sql','utf8'));
  await control.query(`create table public.elite_holiday_calendars(user_id uuid primary key,revision integer not null,exceptions jsonb not null,updated_at timestamptz not null);
   create table elite_private.tc_restore_context_v3(txid bigint primary key,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now());`);
  for(const name of ['work-restore-envelope-lab','work-restore-transaction-lab','work-restore-receipt-lab','work-restore-reference-lab','work-restore-review-lab'])
   await control.query(fs.readFileSync('drafts/'+name+'.sql','utf8'));
  const p2Lock=fs.readFileSync('proposals/p2-2-availability/release-candidate.sql','utf8')
   .match(/create function elite_private\.tc_lock_assignment_review_sources\(\)[\s\S]*?revoke all on function elite_private\.tc_lock_assignment_review_sources\(\) from public,anon,authenticated;/)?.[0];
  assert(p2Lock,'The fixture must use the exact shared-source lock already used by the app');
  await control.query(p2Lock);
  for(const name of ['elite_contractors','elite_holiday_calendars'])await control.query(
   'create trigger aa_tc_review_lock before insert or update or delete on public.'+name+' for each statement execute function elite_private.tc_lock_assignment_review_sources()');
  await control.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[A,B]);
  await control.query("insert into auth.sessions(id,user_id) values($1,$2),($3,$4),($5,$2)",[SA,A,SB,B,SA2]);
  await control.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Ya existe A'),($3,$4,'Obra B')",[OTHER,A,FOREIGN,B]);
  await control.query("insert into public.elite_contractors(id,user_id,name,kind,capacity,updated_at) values($1,$2,'Empresa QA','supplier',1,'2026-12-10 18:00+00')",[C,A]);
  const company=(await control.query("select jsonb_build_object('id',id,'updated_at',updated_at) row from public.elite_contractors where id=$1",[C])).rows[0].row;
  const before=(await control.query('select * from public.elite_works order by id')).rows;
  const prepare=(c,raw,w)=>(c.query('select elite_private.tc_prepare_work_restore_lab($1,$2) review',[raw,w])).then(r=>r.rows[0].review);
  const confirm=(c,raw,w,review)=>(c.query('select elite_private.tc_confirm_work_restore_lab($1,$2,$3) receipt',[raw,w,review])).then(r=>r.rows[0].receipt);
  const receipt=(c,w,review)=>(c.query('select elite_private.tc_get_confirmed_work_restore_lab($1,$2) receipt',[w,review])).then(r=>r.rows[0].receipt);
  async function booked(c,owner,sid,fn){
   await c.query('begin');
   try{await use(c,owner,sid);const result=await fn();await c.query('commit');return result;}
   catch(error){await c.query('rollback');throw error;}
  }
  const raw=body(W,[company],[]),review=await booked(control,A,SA,()=>prepare(control,raw,W));
  const nonmatching=body(W,[company],[],'Otro nombre');
  const otherReview=await booked(control,A,SA,()=>prepare(control,nonmatching,W));
  assert.equal(review.records,2);
  assert.equal(await booked(control,A,SA,()=>receipt(control,W,review.review_ref)),null);
  await left.query('begin');await use(left,A,SA);
  const first=await confirm(left,raw,W,review.review_ref);
  assert.equal(first.state,'committed');
  await right.query('begin');await use(right,A,SA);
  const pending=confirm(right,raw,W,review.review_ref);
  try{
   await wait(async()=> (await control.query("select count(*)::int n from pg_stat_activity where application_name='tc-restore-second' and wait_event_type='Lock' and wait_event='advisory'")).rows[0].n===1);
   await left.query('commit');
   const second=await pending;
   assert.deepEqual(second,first);
   await right.query('commit');
  }catch(error){await left.query('rollback');await pending.catch(()=>{});await right.query('rollback');throw error;}
  assert.equal((await control.query('select count(*)::int n from elite_private.tc_lab_work_restore_results')).rows[0].n,1);
  assert.equal((await control.query('select count(*)::int n from public.elite_work_contractors where work_id=$1',[W])).rows[0].n,1);
  assert.deepEqual((await control.query('select * from public.elite_works where id<>$1 order by id',[W])).rows,before);
  assert.equal(await booked(control,A,SA2,()=>receipt(control,W,review.review_ref)),null);
  assert.equal(await booked(control,B,SB,()=>receipt(control,W,review.review_ref)),null);
  assert.equal(await booked(control,A,SA,()=>receipt(control,OTHER,review.review_ref)),null);
  await assert.rejects(booked(control,A,SA2,()=>confirm(control,raw,W,review.review_ref)),/no corresponde/);
  await assert.rejects(booked(control,A,SA,()=>confirm(control,nonmatching,W,otherReview.review_ref)),/ya está/);
  const stale=body(STALE,[company],[]),staleReview=await booked(control,A,SA,()=>prepare(control,stale,STALE));
  await left.query('begin');await use(left,A,SA);
  await left.query('update public.elite_contractors set capacity=2 where id=$1',[C]);
  await right.query('begin');await use(right,A,SA);
  const pendingStale=confirm(right,stale,STALE,staleReview.review_ref);
  try{
   await wait(async()=> (await control.query("select count(*)::int n from pg_stat_activity where application_name='tc-restore-second' and wait_event_type='Lock' and wait_event='advisory'")).rows[0].n===1);
   await left.query('commit');
   await assert.rejects(pendingStale,/Cambió una empresa/);
  }finally{await left.query('rollback');await pendingStale.catch(()=>{});await right.query('rollback');}
  assert.equal(await booked(control,A,SA,()=>receipt(control,STALE,staleReview.review_ref)),null);
  const late=body(LATE,[],[]),lateReview=await booked(control,A,SA,()=>prepare(control,late,LATE));
  await control.query("insert into public.elite_holiday_calendars values($1,1,'[]',now())",[A]);
  await assert.rejects(booked(control,A,SA,()=>confirm(control,late,LATE,lateReview.review_ref)),/Cambió el calendario/);
  await control.query('delete from public.elite_holiday_calendars where user_id=$1',[A]);
  const expired=body(EXPIRED,[],[]),expiredReview=await booked(control,A,SA,()=>prepare(control,expired,EXPIRED));
  await control.query("update elite_private.tc_lab_work_restore_reviews set expires_at=now()-interval '1 second' where id=$1",[expiredReview.review_ref]);
  await assert.rejects(booked(control,A,SA,()=>confirm(control,expired,EXPIRED,expiredReview.review_ref)),/caducó/);
  await control.query("update auth.sessions set not_after=now()-interval '1 second' where id=$1",[SA]);
  await assert.rejects(booked(control,A,SA,()=>receipt(control,W,review.review_ref)),/sesión ya no es válida/);
  assert.equal((await control.query('select count(*)::int n from elite_private.tc_lab_work_restore_results')).rows[0].n,1);
  assert.equal((await control.query('select count(*)::int n from public.elite_works where id=any($1::uuid[])',[[STALE,LATE,EXPIRED]])).rows[0].n,0);
  console.log('PASS real PostgreSQL concurrency: second connection waited, returned the same receipt on replay and refused a newly committed company change; no writes with stale dependencies or session.');
 }finally{await Promise.allSettled(clients.map(c=>c.end()));}
})().catch(err=>{console.error(err);process.exitCode=1});
