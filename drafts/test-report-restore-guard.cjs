/* Local PGlite rehearsal, no production data, no production connection. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{PGlite}=require('@electric-sql/pglite');
const V4=require('../client-backup-v4.js');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',WA='33333333-3333-4333-8333-333333333333',WB='44444444-4444-4444-8444-444444444444',P='55555555-5555-4555-8555-555555555555';
(async()=>{
 const exact=JSON.parse(fs.readFileSync(process.env.TC_QA_RESTORE_CATALOG,'utf8'));
 const digests={tc_restore_empty_owner_v3:'5030ea3e3dfbb6b28ad518d5b2f5fe8f',tc_restore_empty_owner_v4:'d00342fa338cb826ddc364426b5ec425',daily_activity_guard:'d09aac8571947143ec0ebd2b1ba5a0b5'};
 for(const item of exact)assert.equal(item.revision,digests[item.proname]);
 assert.deepEqual(new Set(exact.map(x=>x.proname)),new Set(Object.keys(digests)));
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create schema elite_private;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   grant usage on schema auth to authenticated;
   create table elite_private.tc_restore_context_v3(txid bigint,backend_pid integer,user_id uuid,created_at timestamptz not null default now(),primary key(txid,backend_pid,user_id));
   revoke all on schema elite_private from public,anon,authenticated;
   revoke all on table elite_private.tc_restore_context_v3 from public,anon,authenticated;
   create table elite_works(id uuid primary key,user_id uuid not null,name text,sheet_config jsonb,calendar_name text,unique(id,user_id));`);
  await db.query('insert into auth.users values($1),($2)',[A,B]);
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Obra B')",[WB,B]);
  const numeric=new Set(['elite_history','elite_plan_versions','elite_ai_learning_history','elite_ai_correction_history']);
  for(const [table] of V4.sources){
   if(['elite_works','elite_daily_reports'].includes(table))continue;
   const key=numeric.has(table)?'id bigint generated always as identity primary key':'id text primary key';
   await db.exec('create table public.'+table+'('+key+',user_id uuid not null,work_id text,sheet_cells jsonb);');
  }
  await db.exec('create function elite_private.native_guard() returns trigger language plpgsql as $$begin return new;end$$;create function elite_private.native_history() returns trigger language plpgsql as $$begin return new;end$$;');
  await db.exec(fs.readFileSync('followup-schema.sql','utf8'));
  await db.exec("alter table public.elite_daily_reports add column activities jsonb not null default '[]', add column format_version integer not null default 1;");
  for(const item of exact)await db.exec(item.function_sql);
  for(const item of exact)assert.equal((await db.query("select md5(prosrc) d from pg_proc where proname=$1",[item.proname])).rows[0].d,item.revision);
  await db.exec("create trigger qa_report_guard before insert or update on public.elite_daily_reports for each row execute function elite_private.daily_activity_guard();grant execute on function public.tc_restore_empty_owner_v3(jsonb),public.tc_restore_empty_owner_v4(jsonb) to authenticated;");
  const part={id:P,user_id:A,work_id:WA,report_date:'2026-12-01',labor:[],machines:[],incidents:[],progress_pct:null,progress_note:'',notes:'Parte ficticio sin medición',created_at:'2026-12-01T10:00:00+00:00',updated_at:'2026-12-01T10:00:00+00:00',activities:[{name:'Bombeo QA',workers:2,progress_pct:null}],format_version:2};
  const restore=async(version,report=part)=>{
   const sources=(version===3?require('../client-backup-v3.js'):V4).sources;
   const tables=Object.fromEntries(sources.map(([name])=>[name,[]]));
   tables.elite_works=[{id:WA,user_id:A,name:'Obra sintética'}];tables.elite_daily_reports=[report];
   const archive={format:'tu-controlas-structured-export',version,owner_id:A,tables,counts:Object.fromEntries(Object.entries(tables).map(([k,v])=>[k,v.length]))};
   return (await db.query('select public.tc_restore_empty_owner_v'+version+'($1::jsonb) result',[JSON.stringify(archive)])).rows[0].result;
  };
  const asA=()=>db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");
  const noA=async()=>{await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from public.elite_works where user_id=$1',[A])).rows[0].n,0);};
  const existingB=(await db.query('select * from public.elite_works where user_id=$1',[B])).rows;
  await asA();await assert.rejects(restore(4),/operación conjunta/);await noA();
  await db.exec(fs.readFileSync('drafts/report-restore-guard-candidate.sql','utf8'));
  for(const version of [3,4]){
   await asA();assert.equal((await restore(version)).restored,true);
   const report=(await db.query('select activities,progress_pct,format_version from public.elite_daily_reports where id=$1',[P])).rows[0];
   assert.deepEqual(report,{activities:part.activities,progress_pct:null,format_version:2});
   await db.exec('reset role');
   assert.equal((await db.query('select count(*)::int n from elite_private.tc_restore_context_v3')).rows[0].n,0);
   assert.deepEqual((await db.query('select * from public.elite_works where user_id=$1',[B])).rows,existingB);
   await db.query('delete from public.elite_works where user_id=$1',[A]);
  }
  await asA();await assert.rejects(restore(4,{...part,notes:null}),/not-null constraint/i);await noA();
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Obra A')",[WA,A]);
  await asA();await assert.rejects(db.query("insert into public.elite_daily_reports(user_id,work_id,report_date,format_version) values($1,$2,'2026-12-01',2)",[A,WA]),/operación conjunta/);
  console.log('PASS exact V3/V4 customer backup restore: accepts a report without measurement, keeps all B data, ordinary report guard unchanged, late invalid archive rolls back.');
 }finally{await db.close()}
})().catch(error=>{console.error(error);process.exit(1)});
