/* Business consistency, using only invented rows in memory. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {PGlite}=require('@electric-sql/pglite');

(async()=>{
 const db=new PGlite(),[owner,other,work,neighbor,outsider,company,otherCompany,concept,activity,otherActivity,reservation,otherReservation]=Array.from({length:12},randomUUID);
 const role=`set role authenticated;set request.jwt.claim.sub='${owner}';`;
 const args=[work,company,null,activity,concept,'2026-12-10',null];
 const context=async (input=args)=>(await db.query('select public.tc_assignment_review_context($1,$2,$3,$4,$5,$6,$7) as token',input)).rows[0].token;
 const tableDefs={
  elite_works:'id uuid primary key,user_id uuid,archived_at timestamptz',
  elite_contractors:'id uuid primary key,user_id uuid,archived_at timestamptz',
  elite_incidents:'id uuid primary key,user_id uuid,contractor_id uuid,updated_at timestamptz',
  elite_work_contractors:'id uuid primary key,user_id uuid,work_id uuid,contractor_id uuid,concept_id uuid,activity_id text,entry_date date,planned_end date,planned_quantity numeric,concept_unit text,unlinked_at timestamptz,notes text,incident_review jsonb,name text,scope text,kind text,updated_at timestamptz default now()',
  elite_work_plans:'work_id uuid primary key,user_id uuid,working_calendar jsonb,phases jsonb',
  elite_holiday_calendars:'user_id uuid primary key,revision bigint'
 };
 try{
  await db.exec(`create role authenticated;create role anon;
   create schema auth;create schema elite_private;create function auth.uid() returns uuid language sql stable as $$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;`);
  for(const [name,columns] of Object.entries(tableDefs)){
   await db.exec(`create table public.${name}(${columns});alter table public.${name} enable row level security;
    grant select on public.${name} to authenticated;
    create policy own on public.${name} for select to authenticated using(user_id=(select auth.uid()));`);
  }
  await db.exec(fs.readFileSync(path.join(__dirname,'reservation-review-context.sql'),'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname,'reservation-review-guard.sql'),'utf8'));
  await db.exec(fs.readFileSync(path.join(__dirname,'reservation-review-write.sql'),'utf8'));
  await db.exec('grant insert,update on public.elite_work_contractors to authenticated;create policy own_insert on public.elite_work_contractors for insert to authenticated with check(user_id=(select auth.uid()));create policy own_update on public.elite_work_contractors for update to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()));');
  await db.query('insert into elite_works select * from unnest($1::uuid[],$2::uuid[],$3::timestamptz[])',[[work,neighbor,outsider],[owner,owner,other],[null,null,null]]);
  await db.query('insert into elite_contractors values($1,$2,null),($3,$4,null)',[company,owner,otherCompany,other]);
  for(const [w,id,uid] of [[work,activity,owner],[neighbor,otherActivity,owner],[outsider,otherActivity,other]])
   await db.query('insert into elite_work_plans values($1,$2,$3,$4)',[w,uid,JSON.stringify({weekdays:[1,2,3,4,5]}),JSON.stringify([{id}])]);
  await db.query('insert into elite_holiday_calendars values($1,1)',[owner]);
  await db.query("insert into elite_work_contractors(id,user_id,work_id,contractor_id,concept_id,activity_id,entry_date,planned_end,planned_quantity,concept_unit,unlinked_at,notes) values($1,$2,$3,$4,$5,$6,'2026-12-10',null,2,'ud',null,'Inicio')",[reservation,owner,neighbor,company,concept,otherActivity]);
  await db.query("insert into elite_work_contractors(id,user_id,work_id,contractor_id,concept_id,activity_id,entry_date,planned_end,planned_quantity,concept_unit,unlinked_at,notes) values($1,$2,$3,$4,$5,$6,'2026-12-10',null,2,'ud',null,'Otra cuenta')",[otherReservation,other,outsider,company,concept,otherActivity]);
  await db.exec(role);
  const initial=await context(),generalArgs=[work,company,null,null,null,null,null],generalStart=await context(generalArgs);
  assert.match(initial,/^[a-f0-9]{64}$/);assert.notEqual(initial,generalStart);
  await db.exec("set time zone 'Pacific/Auckland'");assert.equal(await context(),initial);
  const mutate=async (sql,bind)=>{await db.exec('reset role');await db.query(sql,bind);await db.exec(role)};
  await mutate('update elite_work_contractors set notes=$2 where id=$1',[reservation,'Cambió solo la nota']);
  assert.equal(await context(),initial);
  await mutate('update elite_work_contractors set planned_quantity=3 where id=$1',[otherReservation]);
  assert.equal(await context(),initial);
  await mutate('update elite_work_contractors set planned_quantity=3 where id=$1',[reservation]);
  const quantity=await context();assert.notEqual(quantity,initial);assert.equal(await context(generalArgs),generalStart);
  await mutate('update elite_holiday_calendars set revision=2 where user_id=$1',[owner]);
  const calendar=await context();assert.notEqual(calendar,quantity);
  await mutate('update elite_works set archived_at=now() where id=$1',[neighbor]);
  assert.notEqual(await context(),calendar);
  const issue=randomUUID();
  await mutate("insert into elite_incidents values($1,$2,$3,'2026-12-10T09:30:00Z')",[issue,owner,company]);
  const generalIssue=await context(generalArgs);assert.notEqual(generalIssue,generalStart);
  await db.exec("set time zone 'Europe/Madrid'");assert.equal(await context(generalArgs),generalIssue);
  await assert.rejects(context([outsider,company,null,null,null,null,null]),/No se pudo comprobar la asignación/);
  await assert.rejects(context([work,otherCompany,null,null,null,null,null]),/No se pudo comprobar la asignación/);
  assert.notEqual(await context([work,company,null,activity,concept,'2026-12-11',null]),await context());
  const requestId=randomUUID(),insertGeneral=async (expect,confirmation={})=>db.query(
   'insert into public.elite_work_contractors(id,user_id,work_id,contractor_id,incident_review) values($1,$2,$3,$4,$5::jsonb) returning incident_review',
   [requestId,owner,work,company,JSON.stringify({...confirmation,context_v1:expect})]);
  const attempt=[work,company,requestId,null,null,null,null],stale=await context(attempt);
  await mutate("update elite_incidents set updated_at='2026-12-10T09:32:00Z' where id=$1",[issue]);
  await assert.rejects(insertGeneral(stale),/cambiaron/);
  assert.equal((await db.query('select count(*)::int as n from elite_work_contractors where id=$1',[requestId])).rows[0].n,0);
  const updated=await context(attempt),committed=(await insertGeneral(updated,{count:1,fingerprint:'ui-example'})).rows[0].incident_review;
  assert.deepEqual(committed,{count:1,fingerprint:'ui-example'});
  await assert.rejects(insertGeneral(updated,{count:1,fingerprint:'ui-example'}),/duplicate key/);
  assert.equal((await db.query('select count(*)::int as n from elite_work_contractors where id=$1',[requestId])).rows[0].n,1);
  const gatewayId=randomUUID(),gateway=[work,company,gatewayId,null,null,null,null];
  const body={id:gatewayId,work_id:work,contractor_id:company,name:'Vínculo QA',scope:'',kind:'subcontractor',notes:'',incident_review:{context_v1:await context(gateway)}};
  const saveGateway=(value,expected=null)=>db.query('select * from public.tc_save_assignment_reviewed($1::jsonb,$2::timestamptz)',[value,expected]);
  const created=(await saveGateway(body)).rows[0];assert.equal(created.id,gatewayId);assert.equal(created.incident_review,null);
  assert.deepEqual((await saveGateway({...body,notes:'Revisión incorrecta'},'2000-01-01')).rows,[]);
  const edited=(await saveGateway({...body,notes:'Nota válida'},created.updated_at)).rows[0];
  assert.equal(edited.notes,'Nota válida');
  await db.exec('reset role');
  await db.exec(fs.readFileSync(path.join(__dirname,'reservation-review-rollback.sql'),'utf8'));
  const gone=(await db.query("select to_regprocedure('public.tc_assignment_review_context(uuid,uuid,uuid,text,uuid,date,date)') is null as ok")).rows[0].ok;
  assert.equal(gone,true);
  assert.deepEqual((await db.query('select incident_review from elite_work_contractors where id=$1',[requestId])).rows[0].incident_review,committed);
  await assert.rejects(saveGateway(body),/does not exist/);
  assert.equal((await db.query('select notes from elite_work_contractors where id=$1',[gatewayId])).rows[0].notes,'Nota válida');
  await db.exec(role);
  const oldClientId=randomUUID();
  await db.query('insert into elite_work_contractors(id,user_id,work_id,contractor_id) values($1,$2,$3,$4)',[oldClientId,owner,work,company]);
  console.log('PASS: relevant context, stale review leaves no row, accepted review has no saved token. Rollback leaves history intact and permits an old-client save.');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1;});
