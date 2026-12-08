const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');

(async()=>{
 const db=new PGlite(),user=randomUUID();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
  for(const file of ['tasks-schema','native-schema','subcontractor-controls','planning-schema','gantt-v2-schema','gantt-task-progress','gantt-hierarchy-schema','gantt-remove-activity','gantt-contract-schema','gantt-working-calendar','gantt-shared-holidays','gantt-dependencies','gantt-reopen-progress','gantt-zero-weights','gantt-overlap-preview','gantt-overlap-save']){
   await db.exec(fs.readFileSync(file+'.sql','utf8'));
  }
  await db.query('insert into auth.users values($1,$2)',[user,'qa@example.invalid']);
  const work=async name=>(await db.query('insert into elite_works(user_id,name) values($1,$2) returning id',[user,name])).rows[0].id;
  const a=await work('Obra ficticia A'),b=await work('Obra ficticia B');
  const company=(await db.query("insert into elite_contractors(user_id,name,kind,capacity) values($1,'Empresa QA','subcontractor',4) returning id",[user])).rows[0].id;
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
  console.log('PASS: canonical Gantt save, rollback of unaccepted overlap, stale acceptance, preserved tasks and single recorded acceptance.');
 }finally{await db.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
