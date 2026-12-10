/* V4 recovery test against the deployed-function-based source in an isolated PG fixture.
   This test never contacts a customer Supabase database. */
const assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
const V4=require('./client-backup-v4.js');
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
  await db.query("insert into elite_works(id,user_id,name) values($1,$2,'A'),($3,$4,'B')",[WA,A,WB,B]);
  await db.exec('alter table elite_works add column workspace_layout jsonb;alter table elite_works add column archived_at timestamptz;alter table elite_work_contractors add column unlinked_at timestamptz;alter table elite_work_contractors add column contractor_id uuid;alter table elite_work_contractors add column concept_id uuid;alter table elite_work_contractors add column economic_terms jsonb;');
  const layoutA={work_details:{number:'02608',location:'Museros, Valencia',address:'Calle de prueba 1',documents:[{id:'doc-1',name:'Planos',url:'https://drive.google.com/file/d/example/view'}]},checklist_types:{prep:'Planificación'}};
  const layoutB={work_details:{number:'B-02',location:'Castellón'}};
  await db.query('update elite_works set workspace_layout=$2::jsonb where id=$1',[WA,JSON.stringify(layoutA)]);
  await db.query('update elite_works set workspace_layout=$2::jsonb where id=$1',[WB,JSON.stringify(layoutB)]);
  await db.query("insert into elite_work_contractors(id,user_id,work_id,name,unlinked_at) values('assignment-A-retired',$1,$2,'Empresa retirada','2026-12-01T10:00:00Z'),('assignment-A-active',$1,$2,'Empresa activa',null),('assignment-B',$3,$4,'Empresa B','2026-11-01T08:00:00Z')",[A,WA,B,WB]);

  const terms=[{id:'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',mode:'unit',unit:'h',price:40.125,valid_from:'2026-11-01',reference:'Contrato QA',note:'Condiciones originales'},{id:'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',mode:'unit',unit:'h',price:45,valid_from:'2026-12-01',reference:'Revisión QA',note:'Nueva tarifa'}];
  await db.query("update elite_work_contractors set economic_terms=$1::jsonb where id='assignment-A-active'",[JSON.stringify(terms)]);
  await db.exec(fs.readFileSync('company-contract-terms.sql','utf8'));
  await db.exec(fs.readFileSync('company-assignment-reviews.sql','utf8'));
  const assignmentReview={count:2,fingerprint:'a'.repeat(64),availability_count:1,reviewed_at:'2026-12-01T10:00:00Z'};
  const retiredReview={count:1,fingerprint:'b'.repeat(64),reviewed_at:'2026-11-28T10:00:00Z'};
  await db.query("update elite_work_contractors set incident_review=$1::jsonb where id='assignment-A-active'",[JSON.stringify(assignmentReview)]);
  await db.query("update elite_work_contractors set incident_review=$1::jsonb where id='assignment-A-retired'",[JSON.stringify(retiredReview)]);
  const start=[{id:'p1',start:'2026-11-01',end:'2026-11-10',weight:40},{id:'p2',start:'2026-11-01',end:'2026-11-10',weight:60}];
  await db.query("insert into elite_work_plans(work_id,user_id,phases,baseline,baseline_at) values($1,$2,$3::jsonb,$3::jsonb,now()),($4,$5,$3::jsonb,$3::jsonb,now())",[WA,A,JSON.stringify(start),WB,B]);
  const add=async(work,owner,kind,amount,revenue,actual,remaining,lines,reference)=>db.query(
   'insert into tc_cost_forecast_snapshots(work_id,user_id,snapshot_type,as_of,total_cost,forecast_revenue,actual_cost,remaining_cost,activity_costs,approval_reference) values($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10) returning id',
   [work,owner,kind,'2026-11-26',amount,revenue,actual,remaining,JSON.stringify(lines||[]),reference]);
  await add(WA,A,'offer',120000,150000,null,null,[],null);
  await add(WA,A,'pm_initial',125000,150000,null,null,[],null);
  await add(WA,A,'baseline',125000,null,null,null,[{activity_id:'p1',amount:50000},{activity_id:'p2',amount:75000}],'Acta');
  await add(WA,A,'forecast',127000,150000,54000,73000,[],null);
  await add(WB,B,'offer',90000,120000,null,null,[],null);
  // A historical BAC can refer to activities removed from the current Gantt.
  const changed=[{id:'p3',start:'2026-11-03',end:'2026-11-12',weight:50,company_incident_review:assignmentReview},{id:'p4',start:'2026-11-13',end:'2026-11-22',weight:50}];
  await db.query("update elite_work_plans set phases=$2::jsonb where work_id=$1",[WA,JSON.stringify(changed)]);
  await db.query("insert into elite_tasks(id,user_id,work_id,name) values('task-A',$1,$2,'Tarea A'),('task-B',$3,$4,'Tarea B')",[A,WA,B,WB]);
  const snapshot={format:'tu-controlas-structured-export',version:4,owner_id:A,counts:{},tables:{}};
  for(const [table] of V4.sources){const rows=(await db.query('select coalesce(jsonb_agg(to_jsonb(t)),\'[]\'::jsonb) items from public."'+table+'" t where t.user_id=$1',[A])).rows[0].items;snapshot.tables[table]=rows;snapshot.counts[table]=rows.length}
  assert.equal(V4.check(snapshot,A),9,'work+plan+task+2 assignments+4 economic versions');
  const readOwner=async owner=>{
   const tables={};
   for(const [table] of V4.sources)tables[table]=(await db.query(`select coalesce(jsonb_agg(to_jsonb(t)),'[]'::jsonb) items from public."${table}" t where t.user_id=$1`,[owner])).rows[0].items;
   return tables;
  };
  const bBefore=await readOwner(B);
  // Empty only customer A; keep B to prove isolation.
  for(const [table] of [...V4.sources].reverse())await db.query('delete from public."'+table+'" where user_id=$1',[A]);
  const otherBefore=(await db.query('select count(*)::int n from tc_cost_forecast_snapshots where user_id=$1',[B])).rows[0].n;
  // This is the deployed V3 function adapted only to V4, with explicit EXECUTE
  // granted exclusively in this isolated test database.
  const sql=fs.readFileSync('restore-empty-owner-v4-scoped.sql','utf8')+'\ngrant execute on function public.tc_restore_empty_owner_v4(jsonb) to authenticated;';
  await db.exec(sql);
  await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");
  const recover=data=>db.query('select public.tc_restore_empty_owner_v4($1::jsonb) result',[JSON.stringify(data)]);
 await db.exec('reset role');
 await db.exec(fs.readFileSync('restore-empty-owner-v3-installed.sql','utf8'));
 await db.exec(fs.readFileSync('restore-required-headers.sql','utf8'));
 await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");
 for(const field of ['format','version','owner_id'])for(const replacement of [undefined,null,'wrong']){
  const invalid=structuredClone(snapshot);if(replacement===undefined)delete invalid[field];else invalid[field]=replacement;
  await assert.rejects(recover(invalid),/incompatible|otra cuenta/i,'Invalid '+field+' must be denied before restoring');
 }
 for(const field of ['tables','counts'])for(const replacement of [undefined,null,[]]){
  const invalid=structuredClone(snapshot);if(replacement===undefined)delete invalid[field];else invalid[field]=replacement;
  await assert.rejects(recover(invalid),/tablas|copia/i,'Invalid '+field+' must be denied');
 }
  const result=(await recover(snapshot)).rows[0].result;
  assert.equal(result.restored,true);assert.equal(result.records,9);assert.equal(result.tables,23);
  const aRows=(await db.query("select snapshot_type,total_cost from tc_cost_forecast_snapshots where user_id=$1 order by snapshot_type",[A])).rows;
  assert.equal(aRows.length,4);assert.equal(aRows.find(r=>r.snapshot_type==='forecast').total_cost,'127000.00');
  await db.exec('reset role');
  assert.equal((await db.query('select count(*)::int n from tc_cost_forecast_snapshots where user_id=$1',[B])).rows[0].n,otherBefore,'Other client survives recovery');
  assert.equal((await db.query('select count(*)::int n from elite_private.tc_restore_context_v3')).rows[0].n,0,'Restore context was removed');
  const recovered=await readOwner(A);
  const ordered=rows=>rows.slice().sort((a,b)=>String(a.id||a.work_id||a.user_id).localeCompare(String(b.id||b.work_id||b.user_id)));
  for(const [table] of V4.sources)assert.deepEqual(ordered(recovered[table]),ordered(snapshot.tables[table]),'Exact restored records in '+table);
  assert.deepEqual(recovered.elite_works[0].workspace_layout,layoutA);
  assert.deepEqual(recovered.elite_work_contractors.find(row=>row.id==='assignment-A-active').economic_terms,terms);
  assert.deepEqual(recovered.elite_work_contractors.find(row=>row.id==='assignment-A-active').incident_review,assignmentReview);
  assert.deepEqual(recovered.elite_work_contractors.find(row=>row.id==='assignment-A-retired').incident_review,retiredReview);
  assert.deepEqual(recovered.elite_work_plans[0].phases[0].company_incident_review,assignmentReview);
  assert(!('context_v1' in recovered.elite_work_contractors.find(row=>row.id==='assignment-A-active').incident_review));
  assert.equal(recovered.elite_work_contractors.filter(row=>row.unlinked_at).length,1);
  assert.equal(recovered.elite_work_contractors.filter(row=>!row.unlinked_at).length,1);
  assert.deepEqual(await readOwner(B),bBefore,'Every table of B stays intact');

  await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");
  await assert.rejects(recover(snapshot),/ya tiene información/i,'Nonempty owners must not be overwritten');
  await db.exec("set request.jwt.claim.sub='"+B+"';");
  await assert.rejects(recover(snapshot),/otra cuenta/i,'Cannot import another owner');
  await db.exec('reset role;set role anon');
  await assert.rejects(recover(snapshot),/permission denied/i,'Anonymous role cannot invoke restore');
  await db.exec('reset role');
  // A file exported before the additive column still recovers without fabricating terms.
  for(const [table] of [...V4.sources].reverse())await db.query('delete from public."'+table+'" where user_id=$1',[A]);
  const older=structuredClone(snapshot);for(const row of older.tables.elite_work_contractors){delete row.economic_terms;delete row.incident_review;}
  await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");await recover(older);
  assert((await db.query('select economic_terms,incident_review from elite_work_contractors')).rows.every(row=>row.economic_terms===null&&row.incident_review===null));
  await db.exec('reset role');assert.deepEqual(await readOwner(B),bBefore);

  // Now exercise the complete reverse direction with B's own JSON export.
  // The destination is emptied only in PGlite; the app never deletes any data.
  const aBefore=await readOwner(A);
  const exportB=await V4.build({userId:B,read:async()=>({owner_id:B,exported_at:'2026-12-09T00:00:00Z',
   counts:Object.fromEntries(Object.entries(bBefore).map(([table,rows])=>[table,rows.length])),tables:bBefore})});
  const file=JSON.parse(exportB.json);
  assert(await V4.verify(file,B),'B’s serialized export retains its integrity hash');
  assert.equal(exportB.records,5);
  for(const [table] of [...V4.sources].reverse())await db.query('delete from public."'+table+'" where user_id=$1',[B]);
  // Fail after the work, plan and task have been inserted, not just at preflight.
  await db.exec(`create function public.qa_abort_restore() returns trigger language plpgsql as $$
   begin
    if not exists(select 1 from public.elite_works where user_id=new.user_id)
      or not exists(select 1 from public.elite_work_plans where user_id=new.user_id)
      or not exists(select 1 from public.elite_tasks where user_id=new.user_id) then
      raise exception 'QA setup: earlier tables were not yet written';
    end if;
    raise exception 'QA interruption after partial writes';
   end $$;
   create trigger qa_abort_restore after insert on public.tc_cost_forecast_snapshots
    for each row execute function public.qa_abort_restore();`);
  await db.exec("set role authenticated;set request.jwt.claim.sub='"+B+"';");
  await assert.rejects(recover(file),/QA interruption after partial writes/);
  await db.exec('reset role');
  for(const [table,rows] of Object.entries(await readOwner(B)))assert.equal(rows.length,0,'Rollback emptied '+table);
  for(const [table,rows] of Object.entries(await readOwner(A)))assert.deepEqual(ordered(rows),ordered(aBefore[table]),'A unchanged on failed B restoration: '+table);
  assert.equal((await db.query('select count(*)::int n from elite_private.tc_restore_context_v3')).rows[0].n,0);
  await db.exec('drop trigger qa_abort_restore on public.tc_cost_forecast_snapshots;drop function public.qa_abort_restore()');
  await db.exec("set role authenticated;set request.jwt.claim.sub='"+B+"';");
  const restoredB=(await recover(file)).rows[0].result;
  assert.equal(restoredB.restored,true);assert.equal(restoredB.records,5);assert.equal(restoredB.tables,23);
  await db.exec('reset role');
  for(const [table,rows] of Object.entries(await readOwner(B)))assert.deepEqual(ordered(rows),ordered(bBefore[table]),'Exact B recovery: '+table);
  for(const [table,rows] of Object.entries(await readOwner(A)))assert.deepEqual(ordered(rows),ordered(aBefore[table]),'A unchanged on successful B restoration: '+table);
  console.log('PASS: exact V4 recovery in both directions across 23 tables; late failure reverts all writes and the other account stays intact');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
