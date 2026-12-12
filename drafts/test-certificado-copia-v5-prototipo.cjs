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
  await db.exec(fs.readFileSync('client-snapshot-v3.sql','utf8'));
  await db.exec(fs.readFileSync('restore-empty-owner-v4-scoped.sql','utf8')+'\ngrant execute on function public.tc_restore_empty_owner_v4(jsonb) to authenticated;');
  const catalog=process.env.TC_CERT_QA_CATALOG?JSON.parse(fs.readFileSync(process.env.TC_CERT_QA_CATALOG,'utf8')):null;
  if(catalog){
   // Optional local rehearsal using only catalog DDL read from the deployment; never connect the fixture to Supabase.
   const expected={'public.tc_restore_empty_owner_v4(jsonb)':'d00342fa338cb826ddc364426b5ec425','public.tc_set_manual_cost(uuid,text,text,jsonb,numeric)':'6bd3a3fbb52dd4a8730457c7d2f3f3e6'};
   assert.equal(catalog.length,Object.keys(expected).length);
   for(const fn of catalog){
    assert.equal(fn.body_md5,expected[fn.signature]);
    assert(fn.function_sql.startsWith('CREATE OR REPLACE FUNCTION '+fn.signature.split('(')[0]+'('));
    await db.exec(fn.function_sql);
   }
  }

  await db.exec(fs.readFileSync('drafts/certificado-original-report-guard.sql','utf8'));
  const candidate=require('./build-certificado-migration-candidate.cjs');
  await assert.rejects(db.exec(candidate({baselineGuard:true}).replace('900b2030c50745d954de07ad5a544973','00000000000000000000000000000000')),/base instalada no coincide/i);
  await db.exec('rollback');
  assert.equal((await db.query("select to_regclass('public.tc_certification_checkpoints')::text name")).rows[0].name,null);
  await db.exec(candidate({baselineGuard:!!catalog}));
  const asA=()=>db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");
  const snapshot=async version=>(await db.query('select public.tc_export_owner_v'+version+'() data')).rows[0].data;
  await asA();const v4=await snapshot(4);assert.equal((await snapshot(3)).version,3);
  await db.exec('reset role');
  await db.query("insert into elite_work_economic_entries(id,work_id,user_id,kind,amount,entry_date) values('legacy-cert',$1,$2,'certified',42000,'2026-11-24')",[WA,A]);

  const R1='aaaa1111-1111-4111-8111-111111111111',R2='aaaa2222-2222-4222-8222-222222222222',RB='bbbb3333-3333-4333-8333-333333333333';
  await db.query("insert into tc_certification_checkpoints(id,work_id,user_id,cutoff,revision,amount,recorded_at) values($1,$2,$3,'2026-11-24',1,42000,'2026-11-25T10:00:00Z'),($4,$2,$3,'2026-12-01',2,61000,'2026-12-02T10:00:00Z'),($5,$6,$7,'2026-11-24',1,27000,'2026-11-25T10:00:00Z')",[R1,WA,A,R2,RB,WB,B]);
  await asA();const v5=await snapshot(5);
  assert.equal((await db.query("select has_table_privilege('authenticated','public.tc_certification_checkpoints','INSERT') allowed")).rows[0].allowed,false);
  assert.equal((await db.query("select prosecdef from pg_proc where oid='public.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer)'::regprocedure")).rows[0].prosecdef,false);
  assert.equal((await db.query("select prosecdef from pg_proc where oid='tc_certification_internal.tc_record_certification_checkpoint(uuid,date,numeric,uuid,integer)'::regprocedure")).rows[0].prosecdef,true);

  for(const old of [3,4])await assert.rejects(snapshot(old),/copia completa/);
  // Fixture owner grants match the existing editor updates, while the fence preserves its old row.
  await db.exec('reset role; grant update on elite_works to authenticated; create policy owner_write on elite_works for update to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);');
  await asA();
  await assert.rejects(db.query("update elite_work_economic_entries set amount=61000 where id='legacy-cert'"),/historial fechado/);
  assert.equal((await db.query("select amount::float8 amount from elite_work_economic_entries where id='legacy-cert'")).rows[0].amount,42000);

  assert.equal(Object.keys(v4.tables).length,23);assert.equal(Object.keys(v5.tables).length,24);
  assert.equal(v5.counts.tc_certification_checkpoints,2);
  assert.deepEqual(v5.tables.tc_certification_checkpoints.map(c=>c.id),[R1,R2]);
  const restore=(version,archive)=>db.query('select public.tc_restore_empty_owner_v'+version+'($1::jsonb) result',[JSON.stringify(archive)]);
  await assert.rejects(restore(5,v5),/ya tiene/);
  const wipeA=async()=>{await db.exec('reset role');await db.query('delete from elite_work_economic_entries where user_id=$1',[A]);await db.query('delete from elite_works where user_id=$1',[A]);await asA();};
  await wipeA();
  const invalid=structuredClone(v5);invalid.tables.tc_certification_checkpoints[1].work_id=WB;
  await assert.rejects(restore(5,invalid),/foreign key constraint/i);
  assert.equal((await snapshot(5)).counts.elite_works,0,'A late failure rolls back the V4 restoration too');
  assert.equal((await snapshot(5)).counts.tc_certification_checkpoints,0);
  const wrongOwner=structuredClone(v5);wrongOwner.tables.tc_certification_checkpoints[0].user_id=B;
  await assert.rejects(restore(5,wrongOwner),/otro propietario/);
  const found=(await restore(5,v5)).rows[0].result;
  assert.equal(found.restored,true);assert.equal(found.certification_checkpoints,2);assert.equal(found.tables,24);assert.equal(found.records,4);
  const received=await snapshot(5);
  assert.deepEqual(received.tables,v5.tables,'Every original field, certification ID, date and revision is preserved');
  assert.equal((await db.query("select tc_certified_at_cut($1,'2026-11-24')::float8 amount",[WA])).rows[0].amount,42000);
  const Cert=require('../certification-editor-draft.js'),{parseHTML}=require('linkedom');
  const {document}=parseHTML('<main id="cert"></main>'),host=document.querySelector('#cert');
  let writes=0,drop=true,v5Ready=true,saveObserved=null;
  async function request(url,options={}){
   const body=options.body?JSON.parse(options.body):{};
   if(url.includes('tc_certification_features'))return v5Ready?(await db.query('select tc_certification_features() result')).rows[0].result:null;
   if(url.includes('tc_certified_at_cut'))return (await db.query('select tc_certified_at_cut($1,$2)::float8 amount',[body.target_work,body.target_cutoff])).rows[0].amount;
   if(url.includes('tc_record_certification_checkpoint')){
    writes++;const params=[body.target_work,body.target_cutoff,body.total,body.request_id,body.expected_revision];
    const value=(await db.query('select tc_record_certification_checkpoint($1,$2,$3,$4,$5) result',params)).rows[0].result;
    if(drop){drop=false;throw new TypeError('Se perdió la respuesta');}
    return value;
   }
   if(url.includes('tc_certification_checkpoints?')){
    const q=new URL(url,'https://qa.invalid').searchParams;
    if(q.has('id')){
     assert.equal(q.get('user_id'),'eq.'+A);assert.equal(q.get('work_id'),'eq.'+WA);
     return (await db.query('select id,user_id,work_id,cutoff::text,revision,amount::text from tc_certification_checkpoints where id=$1 and work_id=$2 and user_id=$3',[q.get('id').slice(3),WA,A])).rows;
    }
    return (await db.query('select work_id,user_id,revision from tc_certification_checkpoints where work_id=$1 order by revision desc limit 1',[WA])).rows;
   }
   throw Error('Ruta no esperada en prueba local: '+url);
  }
  const opts={request,owner:A,work:WA,today:'2026-12-09',cut:'2026-11-24',guard:()=>host.isConnected,onSaved:value=>{saveObserved=value},newId:()=> 'bbbb4444-4444-4444-8444-444444444444'};
  await Cert.mount(host,opts);
  const day=host.querySelector('[data-cert-date]'),amount=host.querySelector('[data-cert-amount]'),button=host.querySelector('[data-cert-save]'),status=host.querySelector('[data-cert-status]');
  assert.equal(amount.value,'42000');
  day.value='2026-12-04';day.onchange();
  for(let i=0;i<50&&button.disabled;i++)await new Promise(r=>setTimeout(r,5));
  assert.equal(amount.value,'61000');
  amount.value='58000';await button.onclick();
  assert.match(status.textContent,/sin confirmar/i);assert.equal(writes,1);assert(amount.disabled);
  // The committed response was lost, then the feature was paused on another connection.
  await db.exec('reset role');await db.exec(fs.readFileSync('drafts/certificado-solo-lectura-prototipo.sql','utf8'));await asA();
  await button.onclick();
  assert.equal(writes,1,'The open editor confirms by reading; it does not attempt another write after the pause');
  assert.equal(saveObserved.revision,3);assert.equal(Number(saveObserved.amount),58000);
  assert.equal((await db.query("select count(*)::int n from tc_certification_checkpoints where work_id=$1",[WA])).rows[0].n,3);
  assert.equal(await Cert.at(request,WA,'2026-12-01'),61000);
  assert.equal(await Cert.at(request,WA,'2026-12-04'),58000);
  v5Ready=false;await Cert.mount(host,opts);
  assert(host.querySelector('[data-cert-save]').disabled);
  await host.querySelector('[data-cert-save]').onclick();assert.equal(writes,1,'Without the V5 capability the editor never writes');
  await db.exec('reset role');await db.exec(fs.readFileSync('drafts/certificado-solo-lectura-prototipo.sql','utf8'));await asA();
  v5Ready=true;
  const feature=(await db.query('select tc_certification_features() result')).rows[0].result;
  assert.deepEqual(feature,{certification_checkpoint:1,backup_version:5,certification_write:false});
  assert.equal(await Cert.at(request,WA,'2026-12-04'),58000);
  assert.equal((await snapshot(5)).counts.tc_certification_checkpoints,3);
  await Cert.mount(host,opts);assert(host.querySelector('[data-cert-save]').disabled);
  assert.match(host.querySelector('[data-cert-status]').textContent,/solo lectura/);
  for(const old of [3,4])await assert.rejects(snapshot(old),/copia completa/);
  const pausedArchive=await snapshot(5);
  await wipeA();
  assert.equal((await restore(5,pausedArchive)).rows[0].result.certification_checkpoints,3);
  assert.deepEqual((await snapshot(5)).tables,pausedArchive.tables);
  assert.equal(await Cert.at(request,WA,'2026-12-01'),61000);
  assert.equal(await Cert.at(request,WA,'2026-12-04'),58000);
  console.log('PASS PAUSA: una escritura, confirmación por lectura desde el editor abierto, tres cierres y restauración V5 exactos.');

  await wipeA();
  assert.equal((await restore(4,v4)).rows[0].result.restored,true);
  assert.equal((await snapshot(5)).counts.tc_certification_checkpoints,0,'A genuine previous-format archive remains recoverable');
  await db.exec('reset role');
  assert.equal((await db.query('select amount::float8 amount from tc_certification_checkpoints where id=$1',[RB])).rows[0].amount,27000);
  if(catalog)console.log('PASS CATÁLOGO: huellas de las funciones instaladas verificadas y restauración probada únicamente en la base ficticia local.');
  console.log('PASS PROTOTIPO: V5 conserva dos certificados exactos y 23 tablas anteriores; V4 compatible al recuperar, exportación antigua y edición insegura bloqueadas, fallo tardío revierte todo.');
 }finally{await db.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
