/* Disposable integration fixture from the installed V3 QA schema; never contacts Supabase. */
const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const Export=require('../client-backup-v3.js');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
(async()=>{
 const db=new PGlite();
 try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key,email text);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;");
 const migrations=['tasks-schema.sql','native-schema.sql','checklist-schema.sql','subcontractor-controls.sql','planning-schema.sql','gantt-v2-schema.sql','gantt-task-progress.sql','gantt-hierarchy-schema.sql','gantt-remove-activity.sql','gantt-contract-schema.sql','gantt-working-calendar.sql','gantt-shared-holidays.sql','gantt-dependencies.sql','followup-schema.sql','registry-schema.sql','incidents-schema.sql','daily-report-activities.sql','gantt-client-dates.sql','gantt-reopen-progress.sql','task-order.sql','delete-work.sql','tenant-reference-constraints.sql','economic-entries-schema.sql','final-package-schema.sql'];
 for(const file of migrations)await db.exec(fs.readFileSync(file,'utf8'));
 await db.exec("create table if not exists public.elite_capacity_reviews(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),alert_key text not null,approved_at timestamptz not null default now());");
 await db.exec("create table public.elite_ai_learnings(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),work_id uuid references elite_works(id),title text,status text not null default 'pending',version int not null default 1,created_at timestamptz default now(),updated_at timestamptz default now(),reviewed_at timestamptz);");
 await db.exec("create table public.elite_ai_corrections(id uuid primary key default gen_random_uuid(),user_id uuid not null references auth.users(id),work_id uuid references elite_works(id),linked_learning_id uuid references elite_ai_learnings(id),status text not null default 'awaiting_confirmation',version int not null default 1,created_at timestamptz default now(),updated_at timestamptz default now(),confirmed_at timestamptz);");
 await db.exec("create table public.elite_ai_learning_history(id bigint generated always as identity primary key,learning_id uuid not null references elite_ai_learnings(id),user_id uuid not null,version int,old_status text,new_status text,snapshot jsonb,created_at timestamptz default now());");
 await db.exec("create table public.elite_ai_correction_history(id bigint generated always as identity primary key,correction_id uuid not null references elite_ai_corrections(id),user_id uuid not null,version int,old_status text,new_status text,snapshot jsonb,created_at timestamptz default now());");
 await db.exec("create table public.elite_ai_agent_settings(user_id uuid primary key references auth.users(id),agent_name text,updated_at timestamptz default now());");
 await db.exec("create function elite_private.record_ai_learning() returns trigger language plpgsql security definer set search_path='pg_catalog','public','elite_private' as $$ begin insert into public.elite_ai_learning_history(learning_id,user_id,version,old_status,new_status,snapshot) values(new.id,new.user_id,new.version,case when TG_OP='UPDATE' then old.status else null end,new.status,to_jsonb(new));return null;end $$;");
 await db.exec("create function elite_private.audit_ai_correction() returns trigger language plpgsql security definer set search_path='pg_catalog','public','elite_private' as $$ begin insert into public.elite_ai_correction_history(correction_id,user_id,version,old_status,new_status,snapshot) values(new.id,new.user_id,new.version,case when TG_OP='UPDATE' then old.status else null end,new.status,to_jsonb(new));return null;end $$;");
 await db.exec(fs.readFileSync('restore-ai-context-v3.sql','utf8'));
 await db.exec('create trigger learn_before before insert or update on public.elite_ai_learnings for each row execute function elite_private.track_ai_learning();create trigger learn_after after insert or update on public.elite_ai_learnings for each row execute function elite_private.record_ai_learning();');
 await db.exec('create trigger corr_before before insert or update on public.elite_ai_corrections for each row execute function elite_private.stamp_ai_correction();create trigger corr_after after insert or update on public.elite_ai_corrections for each row execute function elite_private.audit_ai_correction();');
 for(const [table] of Export.sources){
  if(!table.startsWith('elite_ai_'))continue;
  await db.exec('alter table public."'+table+'" enable row level security;grant select,insert,update on public."'+table+'" to authenticated;create policy own on public."'+table+'" for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);');
 }
 await db.exec('grant select on public.elite_capacity_reviews to authenticated;alter table public.elite_capacity_reviews enable row level security;create policy own on public.elite_capacity_reviews for all to authenticated using (auth.uid()=user_id) with check (auth.uid()=user_id);');
 await db.exec(fs.readFileSync('client-snapshot-v3.sql','utf8'));
 await db.exec(fs.readFileSync('tc-cost-forecast-schema.sql','utf8'));
 await db.exec(fs.readFileSync('tc-indirect-k-schema.sql','utf8'));
 await db.exec(fs.readFileSync('cost-sheet.sql','utf8').split('\n')[3]);
 await db.exec(fs.readFileSync('client-snapshot-v4.sql','utf8'));
 await db.exec(fs.readFileSync('daily-report-optional-progress.sql','utf8'));
 const wanted={tc_restore_empty_owner_v3:'5030ea3e3dfbb6b28ad518d5b2f5fe8f',tc_restore_empty_owner_v4:'d00342fa338cb826ddc364426b5ec425',daily_activity_guard:'d09aac8571947143ec0ebd2b1ba5a0b5'};
 const catalog=JSON.parse(fs.readFileSync(process.env.TC_QA_RESTORE_CATALOG,'utf8'));
 assert.deepEqual(new Set(catalog.map(x=>x.proname)),new Set(Object.keys(wanted)));
 for(const f of catalog){
  assert.equal(f.revision,wanted[f.proname]);await db.exec(f.function_sql);
  assert.equal((await db.query('select md5(prosrc) hash from pg_proc where proname=$1',[f.proname])).rows[0].hash,f.revision);
 }
 await db.exec('grant execute on function public.tc_restore_empty_owner_v3(jsonb),public.tc_restore_empty_owner_v4(jsonb) to authenticated;');
 await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[A,B]);
 const wA=(await db.query("insert into elite_works(user_id,name) values($1,'Obra A en copia') returning id",[A])).rows[0].id;
 const wB=(await db.query("insert into elite_works(user_id,name) values($1,'Obra ajena B') returning id",[B])).rows[0].id;
 await db.query("insert into elite_tasks(user_id,work_id,title,category) values($1,$2,'A intacta','work'),($3,$4,'B intacta','work')",[A,wA,B,wB]);
 const phase='aaaabbbb-aaaa-4bbb-8aaa-aaaabbbbaaaa';
 await db.query('insert into elite_work_plans(user_id,work_id,phases) values($1,$2,$3::jsonb)',[A,wA,JSON.stringify([{id:phase,name:'Ensayo QA',weight:100,start:'2026-11-25',end:'2026-12-01'}])]);
 await db.query("insert into elite_work_economic_entries(user_id,work_id,activity_id,kind,amount,source_name,source_line) values($1,$2,$3,'budget',1250,'Ficticio','1')",[A,wA,phase]);
 await db.query("insert into tc_cost_forecast_snapshots(user_id,work_id,snapshot_type,as_of,total_cost,forecast_revenue) values($1,$2,'offer','2026-11-26',1250,1800)",[A,wA]);
 const company=(await db.query("insert into elite_contractors(user_id,name,kind,capacity) values($1,'Empresa QA','supplier',1) returning id",[A])).rows[0].id;
 await db.query("insert into elite_work_contractors(user_id,work_id,contractor_id,name) values($1,$2,$3,'Recurso QA')",[A,wA,company]);
 const as=owner=>db.exec("set role authenticated;set request.jwt.claim.sub='"+owner+"';");
 const part='aa112233-1111-4111-8111-111111111111';
 await as(A);
 const activity={activity_id:phase,activity_name:'Ensayo QA',workers:2,machines:0,observations:'',progress_pct:null};
 await db.query("select public.elite_save_daily_activities($1,$2,'2026-12-01',$3::jsonb,null,1)",[part,wA,JSON.stringify([activity])]);
 const snapshot=async version=>(await db.query('select public.tc_export_owner_v'+version+'() data')).rows[0].data;
 const originals={3:await snapshot(3),4:await snapshot(4)};
 assert.equal(originals[4].tables.elite_daily_reports[0].format_version,2);
 assert.equal(originals[4].tables.elite_daily_reports[0].activities[0].progress_pct,null);
 assert.equal(originals[4].tables.elite_daily_reports[0].progress_pct,null);
 await db.exec('reset role');await as(B);const beforeB=await snapshot(4);
 const wipe=async()=>{
  await db.exec('reset role');
  for(const name of ['tc_cost_forecast_snapshots','elite_work_economic_entries','elite_work_plans','elite_tasks','elite_history','elite_works','elite_contractors'])
   await db.query('delete from public.'+name+' where user_id=$1',[A]);
  await as(A);
 };
 const restore=(version,archive)=>db.query('select public.tc_restore_empty_owner_v'+version+'($1::jsonb) result',[JSON.stringify(archive)]);
 await wipe();
 await assert.rejects(restore(4,originals[4]),/operación conjunta/);
 assert.equal((await snapshot(4)).counts.elite_works,0);
 await db.exec('reset role');await db.exec(fs.readFileSync('drafts/report-restore-guard-candidate.sql','utf8'));
 for(const version of [3,4]){
  await as(A);
  const a=originals[version],r=(await restore(version,a)).rows[0].result;
  assert.equal(r.restored,true);assert.equal(r.tables,version===3?22:23);
  const after=await snapshot(version);
  for(const table of ['elite_works','elite_tasks','elite_work_plans','elite_work_contractors','elite_daily_reports','elite_work_economic_entries',...(version===4?['tc_cost_forecast_snapshots']:[])]){
   // The installed native trigger assigns a new optimistic-lock timestamp on INSERT.
   // Preserve the archived business data, creation times, IDs and relationships.
   const clean=rows=>rows.map(r=>{
    if(!['elite_tasks','elite_work_contractors','elite_daily_reports'].includes(table))return r;
    const {updated_at,...fields}=r;assert(updated_at);return fields;
   });
   assert.deepEqual(clean(after.tables[table]),clean(a.tables[table]),table+' must recover all archived business data');
  }
  await assert.rejects(restore(version,a),/ya tiene información/);await wipe();
 }
 const bad=structuredClone(originals[4]);bad.tables.elite_daily_reports[0].notes=null;
 await assert.rejects(restore(4,bad),/not-null constraint/i);
 assert(Object.values((await snapshot(4)).counts).every(n=>n===0));
 await db.exec('reset role');assert.equal((await db.query('select count(*)::int n from elite_private.tc_restore_context_v3')).rows[0].n,0);
 await as(B);assert.deepEqual((await snapshot(4)).tables,beforeB.tables);
 console.log('PASS native V3/V4 backup restore: format-2 report, Gantt, assignments and costs preserved exactly; late failure atomic; B untouched.');
 }finally{await db.close()}
})().catch(error=>{console.error(error);process.exit(1)});
