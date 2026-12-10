const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');
const C=require('./work-calendar');
const H=require('./shared-holidays');

(async()=>{
 const db=new PGlite(),user=randomUUID();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
  for(const file of ['tasks-schema','native-schema','subcontractor-controls','planning-schema','gantt-v2-schema','gantt-task-progress','gantt-hierarchy-schema','gantt-remove-activity','gantt-contract-schema','gantt-working-calendar','gantt-shared-holidays','gantt-dependencies','gantt-reopen-progress','gantt-zero-weights']){
   await db.exec(fs.readFileSync(file+'.sql','utf8'));
  }
  const legacyDefinitions=async()=>JSON.stringify((await db.query("select proname,pg_get_functiondef(oid) source from pg_proc where pronamespace='public'::regnamespace and proname in ('elite_save_gantt','elite_save_work_calendar','elite_save_shared_holidays') order by proname")).rows);
  const oldDefinitions=await legacyDefinitions();
  await db.exec(fs.readFileSync('supabase/migrations/20261208213407_gantt_reviewed_availability.sql','utf8'));
  assert.equal(await legacyDefinitions(),oldDefinitions);
  await db.query('insert into auth.users values($1,$2)',[user,'qa@example.invalid']);
  const work=async name=>(await db.query('insert into elite_works(user_id,name) values($1,$2) returning id',[user,name])).rows[0].id;
  const a=await work('Obra ficticia A'),b=await work('Obra ficticia B'),c=await work('Calendario ficticio');
  const company=(await db.query("insert into elite_contractors(user_id,name,kind,capacity) values($1,'Empresa QA','subcontractor',4) returning id",[user])).rows[0].id;
  const calendarCompany=(await db.query("insert into elite_contractors(user_id,name,kind,capacity) values($1,'Empresa calendario QA','subcontractor',4) returning id",[user])).rows[0].id;
  await db.exec(`set role authenticated;set request.jwt.claim.sub='${user}';`);
  const row=(start,end,duration,weight=100)=>({id:randomUUID(),name:'Actividad ficticia',start,end,duration_days:duration,
   weight,depends_on:[],observations:[],contractor_id:company,request_status:'pending'});
  const reviewed=async(w,p,revision,accepted=null)=>(await db.query("select * from tc_save_gantt_reviewed($1,$2::jsonb,$3,false,false,'',$4::jsonb)",
   [w,JSON.stringify(p),revision,accepted===null?null:JSON.stringify(accepted)])).rows[0];
  const ordinary=async(w,p,revision)=>(await db.query("select * from elite_save_gantt($1,$2::jsonb,$3,false,false,'')",[w,JSON.stringify(p),revision])).rows[0];
  const pending=async(w,p,revision,offered=null)=>{
   let conflicts;
   await assert.rejects(reviewed(w,p,revision,offered),err=>{
    assert.equal(err.message,'GANTT_AVAILABILITY_REVIEW');
    conflicts=JSON.parse(err.detail);
    return true;
   });
   return conflicts;
  };
  const snapshot=async()=>Promise.all(['elite_work_plans','elite_works','elite_tasks','elite_history','elite_plan_versions','elite_plan_exceptions'].map(async table=>{
   const r=await db.query('select coalesce(jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text),\'[]\') values from '+table+' t');
   return r.rows[0].values;
  }));
  const first=row('2026-12-09','2026-12-11',3);
  const old=await ordinary(a,[first],0);
  const next=[{...old.phases[0],weight:50},row('2026-12-10','2026-12-14',3,50)];
  const before=await snapshot(),shown=await pending(a,next,old.revision);
  assert.deepEqual(await snapshot(),before,'reject rolls back the canonical write, history, linked tasks and revisions');
  assert.equal(shown.length,1);assert.equal(shown[0].from,'2026-12-10');assert.equal(shown[0].to,'2026-12-11');

  // Emulate another completed write between showing and confirming; both writes use fictional data.
  await ordinary(b,[row('2026-12-11','2026-12-14',2)],0);
  const newer=await snapshot(),changed=await pending(a,next,old.revision,shown);
  assert(changed.length>shown.length);
  assert.deepEqual(await snapshot(),newer,'stale review did not roll back separate, already committed work');
  const saved=await reviewed(a,next,old.revision,changed);
  assert.equal(saved.revision,old.revision+1);
  assert.equal(saved.phases[0].task_id,old.phases[0].task_id);
  assert(saved.phases[1].task_id);
  const reviews=await db.query('select conflicts from elite_plan_exceptions where work_id=$1',[a]);
  assert.deepEqual(reviews.rows.map(r=>r.conflicts),[changed]);
  const rename=saved.phases.map(p=>({...p,name:'Renombrada sin cambiar fechas'}));
  await reviewed(a,rename,saved.revision);
  await assert.rejects(reviewed(a,rename,old.revision),/cambió/);
  const originalCalendar=H.compose({anchor:'2026-12-10',weekdays:[1,2,3,4,5],exceptions:[]});
  const proposedCalendar=H.compose({anchor:'2026-12-09',weekdays:[1,2,3,4,5],exceptions:[]});
  const scheduled=[
   {...row('2026-12-09','2026-12-09',1,50),contractor_id:calendarCompany},
   {...row('2026-12-10','2026-12-10',1,50),contractor_id:calendarCompany,calendar_anchor:true}
  ];
  const existing=(await db.query("select * from elite_save_work_calendar($1,0,$2::jsonb,$3::jsonb,'')",
   [c,JSON.stringify(originalCalendar),JSON.stringify(scheduled)])).rows[0];
  const moved=existing.phases.map(p=>p.calendar_anchor?{...p,start:C.next(proposedCalendar.anchor,proposedCalendar),end:proposedCalendar.anchor}:p);
  const reviewCalendar=accepted=>db.query("select * from tc_save_work_calendar_reviewed($1,$2,$3::jsonb,$4::jsonb,'',$5::jsonb)",
   [c,existing.revision,JSON.stringify(proposedCalendar),JSON.stringify(moved),accepted&&JSON.stringify(accepted)]);
  const calendarBefore=await snapshot();
  let issues;
  await assert.rejects(reviewCalendar(null),error=>{assert.equal(error.message,'GANTT_AVAILABILITY_REVIEW');issues=JSON.parse(error.detail);return true;});
  assert.equal(issues.length,1);assert.equal(issues[0].from,'2026-12-09');
  assert.deepEqual(await snapshot(),calendarBefore,'an unaccepted calendar change preserves all persisted records');
  const changedCalendar=(await reviewCalendar(issues)).rows[0];
  assert.equal(changedCalendar.working_calendar.anchor,proposedCalendar.anchor);
  assert.equal(changedCalendar.revision,existing.revision+1);
  assert.deepEqual(changedCalendar.phases.map(p=>p.task_id),existing.phases.map(p=>p.task_id));
  const exceptions=[...H.official,{date:'2026-12-09',name:'Festivo de prueba',working:false}];
  const simulation=(await db.query("select elite_save_shared_holidays($1::jsonb,0,null,true,'') preview",
   [JSON.stringify(exceptions)])).rows[0].preview;
  const sharedSave=accepted=>db.query("select tc_save_shared_holidays_reviewed($1::jsonb,0,$2::jsonb,'',$3::jsonb) result",
   [JSON.stringify(exceptions),JSON.stringify(simulation.expected_plans),accepted&&JSON.stringify(accepted)]);
  const sharedBefore=await snapshot();
  let commonIssues;
  await assert.rejects(sharedSave(null),error=>{assert.equal(error.message,'GANTT_AVAILABILITY_REVIEW');commonIssues=JSON.parse(error.detail);return true;});
  assert.deepEqual(await snapshot(),sharedBefore,'all affected plans and tasks are intact after common calendar rejection');
  assert.equal((await db.query('select count(*)::int n from elite_holiday_calendars')).rows[0].n,0);
  assert(commonIssues.some(i=>i.activities.every(q=>q.work_id===c)&&i.from==='2026-12-10'));
  assert.equal((await sharedSave(commonIssues)).rows[0].result.revision,1);
  assert.equal((await db.query('select count(*)::int n from elite_holiday_calendars')).rows[0].n,1);
  await db.exec(`reset role;
   create table public.elite_incidents(id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid(),contractor_id uuid not null,updated_at timestamptz not null default now());
   alter table public.elite_incidents enable row level security;
   grant select,insert on public.elite_incidents to authenticated;
   create policy qa_incidents_owner on public.elite_incidents for all to authenticated
    using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));`);
  await db.exec(fs.readFileSync('proposals/p2-2-availability/gantt-incidents-review.sql','utf8'));
  const d=await work('Revisión de contratas de Gantt QA');
  await db.exec('set role authenticated');
  const committed=await ordinary(d,[row('2027-01-11','2027-01-11',1)],0);
  const reviewDraft=committed.phases.map(p=>({...p,start:'2027-01-12',end:'2027-01-12'}));
  const readIncidentContext=async ids=>(await db.query('select public.tc_gantt_incident_review_context($1,$2::uuid[]) token',[d,ids])).rows[0].token;
  const saveWithIncidents=(draft,rev,token)=>db.query("select * from public.tc_save_gantt_assignments_reviewed($1,$2::jsonb,$3,false,false,'',null,$4)",
   [d,JSON.stringify(draft),rev,token]);
  const seenIncidents=await readIncidentContext([company]);
  assert.equal(await readIncidentContext([company,company]),seenIncidents);
  await db.query('insert into public.elite_incidents(contractor_id) values($1)',[company]);
  const afterIncident=await snapshot();
  await assert.rejects(saveWithIncidents(reviewDraft,committed.revision,seenIncidents),/incidencias de la planificación cambiaron/);
  assert.deepEqual(await snapshot(),afterIncident,'Stale incidents abort the canonical Gantt write and linked tasks');
  const currentIncidents=await readIncidentContext([company]);assert.notEqual(currentIncidents,seenIncidents);
  const confirmedDates=(await saveWithIncidents(reviewDraft,committed.revision,currentIncidents)).rows[0];
  assert.equal(confirmedDates.phases[0].start,'2027-01-12');
  assert.equal(confirmedDates.phases[0].task_id,committed.phases[0].task_id);
  await db.exec('reset role');
  await db.exec(`drop function public.tc_save_gantt_assignments_reviewed(uuid,jsonb,integer,boolean,boolean,text,jsonb,text);
   drop function public.tc_gantt_incident_review_context(uuid,uuid[]);set role authenticated;`);
  const beforeRollback=await snapshot();
  await db.exec('reset role');
  await db.exec(fs.readFileSync('gantt-overlap-rollback.sql','utf8'));
  assert.equal(await legacyDefinitions(),oldDefinitions);
  await db.exec('set role authenticated');
  assert.deepEqual(await snapshot(),beforeRollback);
  console.log('PASS: exact migration; Gantt/calendar acceptance, atomic rejection, original functions and audit history preserved after rollback.');
 }finally{await db.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
