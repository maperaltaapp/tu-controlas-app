/* Disposable fixture. Identifies dependencies of an individual restore. No callable restore endpoint. */
'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const V4=require('../client-backup-v4.js');
const {evaluation,selectedWorkRows}=require('./restore-one-work-check.cjs');
const beta=process.env.TC_WORK_RESTORE_TEST_BETA==='1',betaPath='proposals/beta-f8-work-restore/';
const SA='99999999-9999-4999-8999-999999999995';
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const [A,B,W,OTHER,FOREIGN,C,OLD,LIVE,LINK,RATE,V,P,F]=Array.from({length:13},(_,i)=>id(i+1)), OLD_ACTIVITY=id(20);
const SEP='2026-09-10';
const migrations=['tasks-schema','native-schema','subcontractor-controls','planning-schema','gantt-v2-schema','gantt-task-progress',
 'gantt-hierarchy-schema','gantt-remove-activity','gantt-contract-schema','gantt-working-calendar','gantt-shared-holidays',
 'gantt-dependencies','followup-schema','registry-schema','company-catalog','company-resource-assignments','work-assignment-unlink',
 'company-contract-terms','company-assignment-reviews','daily-report-activities','economic-entries-schema','tc-cost-forecast-schema','gantt-reference-versions',
 'checklist-schema','incidents-schema','incident-activities','resource-activity-links'];
const nativeTables=['elite_works','elite_contractors','elite_holiday_calendars','elite_work_plans','elite_plan_versions','elite_contract_plan_versions','tc_cost_forecast_snapshots',
 'elite_work_contractors','elite_daily_reports','elite_history','elite_tasks','elite_work_checklist_items','elite_incidents','elite_work_economic_entries'];
async function archive(userId,rows){
 const tables=Object.fromEntries(V4.sources.map(([name])=>[name,rows[name]||[]]));
 const counts=Object.fromEntries(Object.entries(tables).map(([name,value])=>[name,value.length]));
 return (await V4.build({userId,read:async()=>({owner_id:userId,tables,counts,exported_at:'2026-12-10T18:00:00Z'})})).snapshot;
}
async function ownerRows(conn,userId){
 const result={};
 for(const table of nativeTables)result[table]=(await conn.query('select * from public.'+table+' where user_id=$1 order by '+
  (table==='elite_work_plans'?'work_id':table==='elite_holiday_calendars'?'user_id':'id'),[userId])).rows;
 return result;
}
const catalog=[{id:OLD,name:'Bomba anterior',kind:'machine',unit:'h',active:false},{id:LIVE,name:'Bomba actual',kind:'machine',unit:'h',active:true}];
const rate=[{id:RATE,mode:'unit',unit:'h',price:73.125,valid_from:'2026-09-01',reference:'Acuerdo ficticio',note:'Tarifa anterior'}];
const plan=[{id:P,name:'Bombeo QA',level:1,start:SEP,end:SEP,weight:100,depends_on:[]}];
const work=(id,name)=>({id,user_id:A,name});
async function buildSelected(directory,{archiveConcept=false,modern=false,calendar=[]}){
 const concept=archiveConcept?catalog[0]:catalog[1];
 const activityId=archiveConcept?OLD_ACTIVITY:P,activityName=archiveConcept?'Bombeo retirado QA':plan[0].name;
 const approved={kind:'contractual',economic_id:F};
 const entries=modern?[{activity_id:P,activity_name:'Bombeo QA',progress_pct:null,observations:'Sin medición',
  contractor_id:C,contractor_name:directory.name,concept_id:concept.id,concept_name:concept.name,concept_unit:'h',actual_quantity:2,workers:0,machines:1}]:[];
 return archive(A,{
  elite_works:[work(W,'Obra de la copia'),work(OTHER,'Nombre antiguo que no se debe recuperar')],
  elite_contractors:[directory],
  elite_holiday_calendars:calendar,
  elite_work_plans:[{user_id:A,work_id:W,phases:plan,baseline:plan,revision:5,reference_versions:[approved]}],
  elite_plan_versions:[{id:80,user_id:A,work_id:W,revision:4,snapshot:{work_id:W,user_id:A,revision:4,phases:[{...plan[0],id:OLD_ACTIVITY,name:'Bombeo retirado QA'}]}}],
  elite_contract_plan_versions:[{id:V,user_id:A,work_id:W,revision:2,execution_revision:5,title:'Contractual QA',approved_date:SEP,approval_reason:'Histórica',items:plan}],
  tc_cost_forecast_snapshots:[{id:F,user_id:A,work_id:W,snapshot_type:'offer',as_of:SEP,total_cost:200,forecast_revenue:300}],
  elite_work_contractors:[{id:LINK,user_id:A,work_id:W,contractor_id:C,name:directory.name,concept_id:concept.id,
   concept_name:concept.name,concept_unit:'h',planned_quantity:2,entry_date:SEP,planned_end:SEP,economic_terms:rate,activity_id:activityId,activity_name:activityName,
   unlinked_at:archiveConcept?'2026-09-20T08:00:00Z':null,incident_review:{count:1,fingerprint:'a'.repeat(64),reviewed_at:'2026-09-03T08:00:00Z'}}],
  elite_daily_reports:[{id:id(14),user_id:A,work_id:W,report_date:SEP,format_version:modern?2:1,activities:entries,progress_pct:null}],
  elite_tasks:[
   {id:id(16),user_id:A,work_id:W,title:'Tarea posterior',category:'work',previous_task_id:id(15)},
   {id:id(15),user_id:A,work_id:W,title:'Tarea de recepción',category:'work',control_id:LINK,control_step:'mail'}],
  elite_work_checklist_items:[{id:id(17),user_id:A,work_id:W,section:'prep',title:'Lista archivada',due_date:SEP}],
  elite_incidents:[{id:id(18),user_id:A,work_id:W,report_id:id(14),incident_date:SEP,description:'Incidencia del parte histórico',status:'resolved',
   activity_id:activityId,activity_name:activityName}],
  elite_work_economic_entries:[{id:id(19),user_id:A,work_id:W,activity_id:P,kind:'actual',amount:73.13,entry_date:SEP,source_name:'Parte QA',source_line:'1'}],
  elite_history:[{id:50,user_id:A,entity_id:LINK,entity_type:'elite_work_contractors',action:'Actualización',title:'Asignación histórica',fields:['planned_quantity'],created_at:'2026-09-10T09:00:00Z'}]
 });
}
async function trial(db,selected,{failAfter=false,serverTransaction=false,betaTransaction=false}={}){
 return db.transaction(async tx=>{
  const destinationRows=await ownerRows(tx,A);
  if(betaTransaction)for(const table of ['elite_contractors','elite_holiday_calendars']){
   destinationRows[table]=(await tx.query('select to_jsonb(c) row from public.'+table+' c where user_id=$1',[A])).rows.map(c=>c.row);
  }
  const scope=await evaluation({source:selected,destination:await archive(A,destinationRows),workId:W,userId:A});
  if(!scope.checkedSubsetConsistent)throw Error('Copia no apta: '+scope.reasons.join(', '));
  const scoped=selectedWorkRows(selected.tables,W);
  const validation=(await tx.query('select elite_private.tc_check_work_restore_envelope_lab($1,$2,$3) n',[A,W,JSON.stringify(scoped)])).rows[0].n;
  assert.equal(validation,Object.values(scoped).reduce((n,rows)=>n+rows.length,0));
  if(betaTransaction){
   const shared={companies:selected.tables.elite_contractors.map(({id,updated_at})=>({id,updated_at})),
    calendar:selected.tables.elite_holiday_calendars.map(({revision,updated_at})=>({revision,updated_at}))};
   const raw=JSON.stringify({protocol:'tc-one-work-v1',owner_id:A,work_id:W,source_sha256:selected.integrity.sha256,tables:scoped,shared});
   await tx.exec('set local role authenticated');
   await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",[A,JSON.stringify({session_id:SA})]);
   const reviewed=(await tx.query('select public.tc_work_restore_v1_prepare($1,$2) review',[raw,W])).rows[0].review;
   const result=(await tx.query('select public.tc_work_restore_v1_confirm($1,$2,$3) receipt',[raw,W,reviewed.review_ref])).rows[0].receipt;
   assert.equal(result.records,validation);assert.equal(result.state,'committed');
   if(failAfter)throw Error('Fallo QA después de las escrituras');
   return;
  }
  if(serverTransaction){
   await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[A]);
   const {rows}=await tx.query('select elite_private.tc_recover_work_transaction_lab($1,$2,$3,$4) n',
    [W,JSON.stringify(scoped),JSON.stringify(selected.tables.elite_contractors),JSON.stringify(selected.tables.elite_holiday_calendars)]);
   assert.equal(rows[0].n,validation);
   if(failAfter)throw Error('Fallo QA después de las escrituras');
   return;
  }
  const [w]=scoped.elite_works;
  const [f]=scoped.tc_cost_forecast_snapshots;
  const [p]=scoped.elite_work_plans;
  const [v]=scoped.elite_contract_plan_versions;
  const [a]=scoped.elite_work_contractors;
  const [r]=scoped.elite_daily_reports;
  await tx.query('insert into public.elite_works(id,user_id,name) values($1,$2,$3)',[w.id,A,w.name]);
  await tx.query('insert into public.tc_cost_forecast_snapshots(id,user_id,work_id,snapshot_type,as_of,total_cost,forecast_revenue) values($1,$2,$3,$4,$5,$6,$7)',
   [f.id,A,W,f.snapshot_type,f.as_of,f.total_cost,f.forecast_revenue]);
  await tx.query('insert into public.elite_work_plans(user_id,work_id,phases,baseline,revision,reference_versions) values($1,$2,$3,$4,$5,$6)',
   [A,W,JSON.stringify(p.phases),JSON.stringify(p.baseline),p.revision,JSON.stringify(p.reference_versions)]);
  await tx.query('insert into public.elite_contract_plan_versions(id,user_id,work_id,revision,execution_revision,title,approved_date,approval_reason,items) values($1,$2,$3,$4,$5,$6,$7,$8,$9)',
   [v.id,A,W,v.revision,v.execution_revision,v.title,v.approved_date,v.approval_reason,JSON.stringify(v.items)]);
  await tx.query(`insert into public.elite_work_contractors(id,user_id,work_id,contractor_id,name,concept_id,concept_name,concept_unit,planned_quantity,entry_date,planned_end,economic_terms,unlinked_at,incident_review,activity_id,activity_name)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16)`,
   [a.id,A,W,a.contractor_id,a.name,a.concept_id,a.concept_name,a.concept_unit,a.planned_quantity,a.entry_date,a.planned_end,
    JSON.stringify(a.economic_terms),a.unlinked_at,JSON.stringify(a.incident_review),a.activity_id,a.activity_name]);
  await tx.query('insert into public.elite_daily_reports(id,user_id,work_id,report_date,format_version,activities,progress_pct) values($1,$2,$3,$4,$5,$6,$7)',
   [r.id,A,W,r.report_date,r.format_version,JSON.stringify(r.activities),r.progress_pct]);
  if(failAfter)throw Error('Fallo QA después de las escrituras');
 });
}
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text);
   create table auth.sessions(id uuid primary key,user_id uuid not null,not_after timestamptz);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select nullif(current_setting('request.jwt.claims',true),'')::jsonb$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
  for(const name of migrations)await db.exec(fs.readFileSync(name+'.sql','utf8'));
  await db.exec(fs.readFileSync('drafts/work-restore-envelope-lab.sql','utf8'));
  await db.exec(fs.readFileSync('drafts/work-restore-transaction-lab.sql','utf8'));
  await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[A,B]);
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Destino A'),($3,$4,'Otra cuenta')",[OTHER,A,FOREIGN,B]);
  await db.query("insert into public.elite_tasks(user_id,work_id,title,category) values($1,$2,'No modificar A','work'),($3,$4,'No modificar B','work')",[A,OTHER,B,FOREIGN]);
  const directory=(await db.query("insert into public.elite_contractors(id,user_id,name,kind,capacity,catalog) values($1,$2,'Proveedor QA','supplier',1,$3) returning *",
   [C,A,JSON.stringify(catalog)])).rows[0];
  const calendar=(await db.query("insert into public.elite_holiday_calendars(user_id,exceptions) values($1,$2) returning *",
   [A,JSON.stringify([{date:SEP,name:'Jornada de prueba',working:true}])])).rows;
  const beforeA=await ownerRows(db,A),beforeB=await ownerRows(db,B);
  const old=await buildSelected(directory,{archiveConcept:true,calendar});
  const selectedData=selectedWorkRows(old.tables,W);
  const envelope=data=>db.query('select elite_private.tc_check_work_restore_envelope_lab($1,$2,$3)',[A,W,JSON.stringify(data)]);
  const rejected=async(edit,message)=>{const copy=structuredClone(selectedData);edit(copy);await assert.rejects(envelope(copy),message)};
  await rejected(scope=>scope.elite_contractors=[directory],/tablas de cuenta/);
  await rejected(scope=>scope.elite_work_contractors[0].work_id=OTHER,/obra seleccionada/);
  await rejected(scope=>scope.elite_work_contractors[0].user_id=B,/no pertenece a la cuenta/);
  await rejected(scope=>scope.elite_work_contractors.push({...scope.elite_work_contractors[0]}),/identificadores repetidos/);
  await rejected(scope=>scope.elite_history.push({id:9,user_id:A,entity_type:'elite_work_contractors',entity_id:id(90)}),/evento no está vinculado/);
  await rejected(scope=>delete scope.elite_history,/Falta una tabla/);
  assert.deepEqual(await ownerRows(db,A),beforeA,'Validating the envelope does not write or change existing data.');
  await assert.rejects(trial(db,old),/concepto no está activo/i);
  assert.deepEqual(await ownerRows(db,A),beforeA,'Retired concept is a real native blocker without a historical-restore path.');
  const modern=await buildSelected(directory,{modern:true,calendar});
  await assert.rejects(trial(db,modern),/operación conjunta/i);
  assert.deepEqual(await ownerRows(db,A),beforeA,'A modern report rejection rolls back work, plan, approval, forecast, assignment, and generated events.');
  const control=await buildSelected(directory,{calendar});
  await assert.rejects(trial(db,control,{failAfter:true}),/después de las escrituras/i);
  assert.deepEqual(await ownerRows(db,A),beforeA,'Late failure reverts the entire selected work.');
  const guardSql=process.env.TC_QA_REPORT_RESTORE_GUARD;
  const installedGuard=process.env.TC_QA_INSTALLED_REPORT_GUARD;
  let selected=control, restoreOptions={};
  if(beta){
   await db.exec(fs.readFileSync(betaPath+'original-report-guard.sql','utf8'));
   await db.exec("create table elite_private.tc_restore_context_v3(txid bigint primary key,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now());revoke all on elite_private.tc_restore_context_v3 from public,anon,authenticated;");
   const lock=fs.readFileSync('proposals/p2-2-availability/release-candidate.sql','utf8')
    .match(/create function elite_private\.tc_lock_assignment_review_sources\(\)[\s\S]*?revoke all on function elite_private\.tc_lock_assignment_review_sources\(\) from public,anon,authenticated;/)?.[0];
   assert(lock);await db.exec(lock);
   for(const table of ['elite_contractors','elite_holiday_calendars'])await db.exec(
    'create trigger aa_tc_review_lock before insert or update or delete on public.'+table+' for each statement execute function elite_private.tc_lock_assignment_review_sources()');
   await db.exec(fs.readFileSync(betaPath+'candidate.sql','utf8'));
   await db.query('insert into auth.sessions(id,user_id) values($1,$2)',[SA,A]);
   await db.query('insert into elite_private.tc_work_restore_v1_beta(owner_id,enabled) values($1,true)',[A]);
   const catalog=(await db.query('select to_jsonb(c) row from public.elite_contractors c where id=$1',[C])).rows[0].row;
   const holidays=(await db.query('select to_jsonb(c) row from public.elite_holiday_calendars c where user_id=$1',[A])).rows.map(c=>c.row);
   selected=await buildSelected(catalog,{archiveConcept:true,modern:true,calendar:holidays});
   restoreOptions={betaTransaction:true};
   await assert.rejects(trial(db,selected,{...restoreOptions,failAfter:true}),/después de las escrituras/i);
   assert.deepEqual(await ownerRows(db,A),beforeA);
   assert.equal((await db.query('select count(*)::int n from elite_private.tc_work_restore_v1_result')).rows[0].n,0);
  }else if(guardSql&&installedGuard){
   await db.exec(fs.readFileSync(installedGuard,'utf8'));
   await db.exec("create table elite_private.tc_restore_context_v3(txid bigint primary key,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now());revoke all on elite_private.tc_restore_context_v3 from public,anon,authenticated;");
   // The existing draft checks the precise native guard fingerprint itself.
   await db.exec(fs.readFileSync(guardSql,'utf8'));
   await assert.rejects(trial(db,modern),/operación conjunta/i);
   assert.deepEqual(await ownerRows(db,A),beforeA);
   selected=await buildSelected(directory,{archiveConcept:true,modern:true,calendar});
   const originalScope=selectedWorkRows(selected.tables,W);
   const direct=async(rows,dependencies,holidays)=>db.transaction(async tx=>{
    await tx.query("select set_config('request.jwt.claim.sub',$1,true)",[A]);
    return tx.query('select elite_private.tc_recover_work_transaction_lab($1,$2,$3,$4) n',
     [W,JSON.stringify(rows),JSON.stringify(dependencies),JSON.stringify(holidays)]);
   });
   await assert.rejects(direct(originalScope,[],calendar),/Falta una empresa/);
   await assert.rejects(direct(originalScope,[{...directory,capacity:2}],calendar),/Cambió una empresa/);
   await assert.rejects(direct(originalScope,[directory],[]),/Cambió el calendario/);
   const missing=structuredClone(originalScope);missing.tc_cost_forecast_snapshots=[];
   await assert.rejects(direct(missing,[directory],calendar),/Falta la referencia económica/);
   const missingActivity=structuredClone(originalScope);missingActivity.elite_plan_versions=[];
   await assert.rejects(direct(missingActivity,[directory],calendar),/No se encontró la actividad/);
   const brokenTask=structuredClone(originalScope);brokenTask.elite_tasks[1].previous_task_id=id(16);
   await assert.rejects(direct(brokenTask,[directory],calendar),/ciclo de tareas/);
   assert.deepEqual(await ownerRows(db,A),beforeA,'Native dependency failures rolled back the full trial.');
   restoreOptions={serverTransaction:true};
   await assert.rejects(trial(db,selected,{...restoreOptions,failAfter:true}),/después de las escrituras/i);
   assert.deepEqual(await ownerRows(db,A),beforeA);
   assert.equal((await db.query('select count(*)::int n from elite_private.tc_restore_context_v3')).rows[0].n,0);
  }
  await trial(db,selected,restoreOptions);
  const after=await ownerRows(db,A);
  assert.deepEqual(await ownerRows(db,B),beforeB);
  for(const [table,rows] of Object.entries(beforeA))for(const old of rows){
   const key=table==='elite_work_plans'?'work_id':'id';
   assert.deepEqual(after[table].find(row=>row[key]===old[key]),old);
  }
  assert.equal(after.elite_work_plans.find(row=>row.work_id===W).reference_versions[0].economic_id,F);
  assert.equal(after.elite_contract_plan_versions.find(row=>row.id===V).execution_revision,5);
  assert.deepEqual(after.elite_work_contractors.find(row=>row.id===LINK).economic_terms,rate);
  assert.equal(after.elite_daily_reports.find(row=>row.work_id===W).progress_pct,null);
  if(beta||guardSql&&installedGuard){
   const link=after.elite_work_contractors.find(row=>row.id===LINK);
   assert.equal(link.concept_id,OLD);
   assert.equal(link.concept_name,'Bomba anterior');
   assert.equal(link.activity_id,OLD_ACTIVITY);
   assert.deepEqual(after.elite_plan_versions.find(row=>row.work_id===W).snapshot.phases,selected.tables.elite_plan_versions[0].snapshot.phases);
   assert.equal(new Date(link.unlinked_at).toISOString(),'2026-09-20T08:00:00.000Z');
   assert.equal(after.elite_daily_reports.find(row=>row.work_id===W).format_version,2);
   assert.deepEqual(after.elite_daily_reports.find(row=>row.work_id===W).activities,selected.tables.elite_daily_reports[0].activities);
   assert.deepEqual(after.elite_work_plans.find(row=>row.work_id===W).phases,plan);
   assert.equal(after.elite_tasks.find(row=>row.id===id(16)).previous_task_id,id(15));
   assert.equal(after.elite_tasks.find(row=>row.id===id(15)).control_id,LINK);
   assert.equal(after.elite_work_checklist_items.find(row=>row.id===id(17)).title,'Lista archivada');
   assert.equal(after.elite_incidents.find(row=>row.id===id(18)).report_id,id(14));
   assert.equal(after.elite_incidents.find(row=>row.id===id(18)).status,'resolved');
   assert.equal(after.elite_incidents.find(row=>row.id===id(18)).activity_id,OLD_ACTIVITY);
   assert.equal(after.elite_work_economic_entries.find(row=>row.id===id(19)).amount,'73.13');
   const historic=after.elite_history.find(row=>row.title==='Asignación histórica');
   assert.equal(historic.entity_id,LINK);assert.deepEqual(historic.fields,['planned_quantity']);
   assert.equal(new Date(historic.created_at).toISOString(),'2026-09-10T09:00:00.000Z');
   assert.equal((await db.query('select count(*)::int n from elite_private.tc_restore_context_v3')).rows[0].n,0);
  }
  await assert.rejects(trial(db,selected,restoreOptions),/work-already-present/);
  assert.deepEqual(await ownerRows(db,A),after);
  console.log('PASS native selected-work fixture: historical tariff, exact approved reference, rollback, replay refusal and no changes to other works.');
  console.log(beta?'PASS exact beta candidate: retired concept and modern report restored together, with historical links and rollback.':guardSql&&installedGuard?
   'PASS lab-only, with pinned #338: retired concept and modern report restored together without altering the Gantt or leaving a restore context.' :
   'BLOCKED by native triggers in simple restore: a retired concept and a modern daily report each reject the entire transaction.');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
