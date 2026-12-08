/* Two actual PostgreSQL connections, against the disposable CI service only. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {randomUUID}=require('node:crypto');
const {spawn}=require('node:child_process');
const container=process.env.TC_QA_POSTGRES_CONTAINER;
assert.match(container||'',/^[a-f0-9]{12,64}$/,'Run against the isolated container from the QA workflow');
const database='tu_controlas_gantt_ci';
function psql(db=database,tag='tc-overlap-test'){
 const child=spawn('docker',['exec','-i','-e','PGAPPNAME='+tag,container,'psql','-X','-q','-U','postgres','-d',db,'-v','ON_ERROR_STOP=1','-At']);
 const record={child,out:'',err:''};
 child.stdout.on('data',d=>record.out+=d);
 child.stderr.on('data',d=>record.err+=d);
 record.exited=new Promise((resolve,reject)=>{
  child.on('error',reject);child.on('close',code=>resolve(code));
 });
 return record;
}
async function script(sql,db,tag){
 const p=psql(db,tag);p.child.stdin.end(sql+'\n');p.code=await p.exited;
 return p;
}
async function ok(sql,db){
 const p=await script(sql,db);assert.equal(p.code,0,p.err);return p.out.trim();
}
const wait=async ready=>{
 for(let i=0;i<45;i++){if(await ready())return;await new Promise(r=>setTimeout(r,150));}
 throw Error('Timed out waiting for the scheduled QA database transaction');
};
const json=value=>"'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
(async()=>{
 await ok('create database '+database,'postgres');
 await ok(`create role anon;create role authenticated;create role service_role bypassrls;
  create schema auth;create table auth.users(id uuid primary key,email text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;`);
 for(const f of ['tasks-schema','native-schema','subcontractor-controls','planning-schema','gantt-v2-schema','gantt-task-progress','gantt-hierarchy-schema','gantt-remove-activity','gantt-contract-schema','gantt-working-calendar','gantt-shared-holidays','gantt-dependencies','gantt-reopen-progress','gantt-zero-weights','gantt-overlap-preview','gantt-overlap-save','gantt-overlap-calendars'])
  await ok(fs.readFileSync(f+'.sql','utf8'));
 const u=randomUUID(),a=randomUUID(),b=randomUUID(),cid=randomUUID();
 const session=`set role authenticated;set request.jwt.claim.sub='${u}';`;
 const row=(start,end,duration,weight=100)=>({id:randomUUID(),name:'Ensayo QA',start,end,weight,duration_days:duration,
  depends_on:[],observations:[],contractor_id:cid,request_status:'pending'});
 const first=row('2026-12-09','2026-12-11',3);
 await ok(`insert into auth.users values('${u}','qa@example.invalid');
  insert into elite_works(id,user_id,name) values('${a}','${u}','Obra ficticia A'),('${b}','${u}','Obra ficticia B');
  insert into elite_contractors(id,user_id,name,kind,capacity) values('${cid}','${u}','Empresa ficticia','subcontractor',4);`);
 // Read the canonical assigned task before drafting a second activity.
 const saved=JSON.parse(await ok(session+`select to_jsonb(p) from public.elite_save_gantt('${a}',${json([first])},0,false,false,'') p;`));
 const next=[{...saved.phases[0],weight:50},row('2026-12-10','2026-12-14',3,50)];
 const reviewed=accepted=>session+`select revision from public.tc_save_gantt_reviewed('${a}',${json(next)},${saved.revision},false,false,'',${accepted?json(accepted):'null'});`;
 const firstReview=await script(reviewed(null));
 assert.notEqual(firstReview.code,0);assert.match(firstReview.err,/GANTT_AVAILABILITY_REVIEW/);
 const shown=JSON.parse(firstReview.err.match(/DETAIL:\s*(\[.*\])/)[1]);
 assert.equal(shown.length,1);

 const writer=psql(database,'tc-gantt-concurrent-writer');
 let reviewer;
 try{
  writer.child.stdin.write('begin;'+session+`select revision from public.elite_save_gantt('${b}',${json([row('2026-12-11','2026-12-14',2)])},0,false,false,'');\n\\echo WRITER_READY\n`);
  await wait(()=>writer.out.includes('WRITER_READY'));
  reviewer=psql(database,'tc-gantt-concurrent-reviewer');
  reviewer.child.stdin.end(reviewed(shown)+'\n');
  await wait(async()=>await ok("select count(*) from pg_stat_activity where application_name='tc-gantt-concurrent-reviewer' and wait_event_type='Lock' and wait_event='advisory';")==='1');
  writer.child.stdin.end('commit;\n');
  assert.equal(await writer.exited,0,writer.err);
  assert.notEqual(await reviewer.exited,0);
  assert.match(reviewer.err,/GANTT_AVAILABILITY_REVIEW/);
  const updated=JSON.parse(reviewer.err.match(/DETAIL:\s*(\[.*\])/)[1]);
  assert(updated.length>shown.length);
  assert.equal(Number(await ok(`select revision from elite_work_plans where work_id='${a}';`)),saved.revision);
  assert.equal(await ok(`select count(*) from elite_work_plans where work_id='${b}';`),'1');
  await ok(reviewed(updated));
  assert.equal(Number(await ok(`select revision from elite_work_plans where work_id='${a}';`)),saved.revision+1);
  console.log('PASS: PostgreSQL serializes two Gantt transactions and rejects stale acceptance before saving.');
 }finally{if(!writer.child.killed)writer.child.kill();if(reviewer&&!reviewer.child.killed)reviewer.child.kill();}
})().catch(err=>{console.error(err);process.exitCode=1;});
