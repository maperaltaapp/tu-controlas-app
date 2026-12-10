/* Business race, with two real connections in the disposable QA PostgreSQL container. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const container=process.env.TC_QA_POSTGRES_CONTAINER;
assert.match(container||'',/^[a-f0-9]{12,64}$/,'Run with the isolated QA service');
const db='tu_controlas_assignment_review_ci';
function psql(tag,dbname=db){
 const child=spawn('docker',['exec','-i','-e','PGAPPNAME='+tag,container,'psql','-X','-q','-U','postgres','-d',dbname,'-v','ON_ERROR_STOP=1','-At']);
 const io={child,out:'',err:''};
 child.stdout.on('data',d=>io.out+=d);
 child.stderr.on('data',d=>io.err+=d);
 io.exited=new Promise((resolve,reject)=>{child.on('error',reject);child.on('close',resolve)});
 return io;
}
async function run(sql,dbname){
 const io=psql('tc-reservation-admin',dbname);
 io.child.stdin.end(sql+'\n');
 assert.equal(await io.exited,0,io.err);
 return io.out.trim();
}
const wait=async ready=>{
 for(let i=0;i<60;i++){if(await ready())return;await new Promise(r=>setTimeout(r,150));}
 throw Error('Timed out waiting for the QA transaction');
};

(async()=>{
 await run('create database '+db,'postgres');
 await run(`
  do $$begin
   if not exists(select 1 from pg_roles where rolname='anon') then create role anon; end if;
   if not exists(select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
  end$$;
  create schema auth;create schema elite_private;
  create function auth.uid() returns uuid language sql stable as $$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;
  create table public.elite_works(id uuid primary key,user_id uuid,archived_at timestamptz);
  create table public.elite_contractors(id uuid primary key,user_id uuid,archived_at timestamptz);
  create table public.elite_incidents(id uuid primary key,user_id uuid,contractor_id uuid,updated_at timestamptz);
  create table public.elite_work_contractors(id uuid primary key,user_id uuid,work_id uuid,contractor_id uuid,
   concept_id uuid,activity_id uuid,entry_date date,planned_end date,planned_quantity numeric,concept_unit text,
   unlinked_at timestamptz,notes text,incident_review jsonb);
  create table public.elite_work_plans(work_id uuid primary key,user_id uuid,working_calendar jsonb,phases jsonb);
  create table public.elite_holiday_calendars(user_id uuid primary key,revision bigint);
  grant select on all tables in schema public to authenticated;
  grant insert on public.elite_work_contractors,public.elite_incidents to authenticated;`);
 for(const name of ['reservation-review-context.sql','reservation-review-guard.sql'])
  await run(fs.readFileSync(path.join(__dirname,name),'utf8'));
 const [owner,work,company,assignment,incident]=Array.from({length:5},randomUUID);
 const role=`set role authenticated;set request.jwt.claim.sub='${owner}';`;
 const args=`'${work}','${company}','${assignment}',null,null,null,null`;
 const get=()=>run(role+`select public.tc_assignment_review_context(${args});`);
 const write=token=>role+`insert into public.elite_work_contractors(id,user_id,work_id,contractor_id,incident_review)
 values('${assignment}','${owner}','${work}','${company}',jsonb_build_object('context_v1','${token}','count',1));`;
 await run(`insert into elite_works values('${work}','${owner}',null);
  insert into elite_contractors values('${company}','${owner}',null);`);
 const shown=await get();
 const writer=psql('tc-reservation-concurrent-writer');let reviewer;
 try{
  writer.child.stdin.write('begin;'+role+`insert into elite_incidents values('${incident}','${owner}','${company}',now());\n\\echo WRITER_READY\n`);
  await wait(()=>writer.out.includes('WRITER_READY'));
  reviewer=psql('tc-reservation-concurrent-reviewer');
  reviewer.child.stdin.end(write(shown)+'\n');
  await wait(async()=>await run("select count(*) from pg_stat_activity where application_name='tc-reservation-concurrent-reviewer' and wait_event_type='Lock' and wait_event='advisory';")==='1');
  writer.child.stdin.end('commit;\n');
  assert.equal(await writer.exited,0,writer.err);
  assert.notEqual(await reviewer.exited,0,reviewer.err);
  assert.match(reviewer.err,/disponibilidad o las incidencias cambiaron/);
  assert.equal(await run('select count(*) from elite_work_contractors'),'0');
  const current=await get();assert.notEqual(current,shown);
  await run(write(current));
  assert.equal(await run("select count(*) from elite_work_contractors where incident_review->>'count'='1' and not (incident_review?'context_v1');"),'1');
  console.log('PASS: a committed incident from another transaction invalidates the shown review without storing a reservation.');
 }finally{if(!writer.child.killed)writer.child.kill();if(reviewer&&!reviewer.child.killed)reviewer.child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
