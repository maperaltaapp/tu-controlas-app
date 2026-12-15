// Disposable PostgreSQL only. Run with PG_BIN pointing at the server binaries and pg on NODE_PATH.
const assert=require('node:assert/strict')
const {randomUUID:id}=require('node:crypto')
const {writeFileSync,readFileSync,mkdtempSync,rmSync}=require('node:fs')
const {execFileSync}=require('node:child_process')
const {join}=require('node:path')
const {Client}=require('pg')
const dir=mkdtempSync('/tmp/tc-names-'), user=id(), task=id(), sessions=new Set()
function run(cmd,...args){
 execFileSync(join(process.env.PG_BIN,cmd),['-D',dir,...args],{env:{PATH:process.env.PATH,LANG:'C',HOME:dir}})
}
const password=id(),port=20000+Math.floor(Math.random()*25000)
let up=false
function start(){
 run('pg_ctl','-l',join(dir,'server.log'),'-o',"-h 127.0.0.1 -p "+port+" -c unix_socket_directories=''",'-w','start')
 up=true
}
function stop(){run('pg_ctl','-m','fast','-w','stop');up=false}
async function connect(){
 const c=new Client({host:'127.0.0.1',user:'pilot',database:'postgres',port,password,ssl:false,statement_timeout:5000})
 await c.connect();sessions.add(c)
 await c.query("select set_config('request.jwt.claim.sub',$1,false)",[user])
 return c
}
async function disconnect(){for(const c of sessions)await c.end();sessions.clear()}
async function state(c){
 return (await c.query('select title,updated_at::text stamp,revision,due_at::text due,remind_at::text reminder,(select count(*)::int from elite_private.name_log) events from elite_tasks')).rows[0]
}
async function apply(c,stamp,kind,name=null,op=id()){
 return (await c.query('select elite_private.task_name_change($1,$2,$3,$4,$5) as seq',[task,op,stamp,kind,name])).rows[0].seq
}
async function test(){
 const pw=dir+'.pw'
 writeFileSync(pw,password+'\n',{mode:0o600,flag:'wx'})
 try{run('initdb','-U','pilot','--pwfile='+pw,'--auth=scram-sha-256','--encoding=UTF8','--locale=C')}finally{rmSync(pw)}
 start()
 const a=await connect(), b=await connect()
 const source=file=>readFileSync(join(__dirname,file),'utf8')
 const trigger=source('../custom-reminders.sql').match(/create or replace function elite_private\.task_revision\(\)[\s\S]*?end \$\$;/i)[0]
 const schema=source('../tasks-schema.sql').match(/create table public\.elite_tasks \([\s\S]*?\n\);/i)[0]
 await a.query(`
 create schema auth;create schema elite_private;
 create function auth.uid() returns uuid language sql as $$select current_setting('request.jwt.claim.sub')::uuid$$;
 create table auth.users(id uuid primary key);insert into auth.users values('${user}');
 ${schema}
 alter table elite_tasks add work_id uuid,add previous_task_id uuid,add control_id uuid,add recurrence text default 'none',add remind_at timestamptz;
 create table elite_work_plans(user_id uuid,phases jsonb);
 ${trigger}
 create trigger elite_tasks_revision before update on elite_tasks for each row execute function elite_private.task_revision();
 insert into elite_tasks(id,title,category,due_at,remind_at) values('${task}','A','personal','2026-12-15 09:00Z','2026-12-14 08:00Z');
 ${source('task-name-history-local.sql')}`)
 const foreign=id()
 await b.query('insert into auth.users values($1)',[foreign])
 await b.query("select set_config('request.jwt.claim.sub',$1,false)",[foreign])
 await assert.rejects(apply(b,(await state(a)).stamp,'rename','Other'),/no disponible/)
 await b.query("select set_config('request.jwt.claim.sub',$1,false)",[user])
 const original=await state(a), op=id()
 // Disconnect before commit. Neither the title nor its event may survive.
 const lost=await connect()
 await lost.query('begin')
 await apply(lost,original.stamp,'rename','B',op)
 await lost.end();sessions.delete(lost)
 assert.deepEqual(await state(a),original)
 await a.query('begin')
 const first=await apply(a,original.stamp,'rename','B',op)
 const pending=assert.rejects(apply(b,original.stamp,'rename','Other'),/modificada/)
 let blocked=false
 for(let i=0;i<80&&!blocked;i++){
  blocked=(await a.query('select pg_backend_pid()=any(pg_blocking_pids($1)) as waiting',[b.processID])).rows[0].waiting
  if(!blocked)await new Promise(resolve=>setTimeout(resolve,10))
 }
 await a.query('commit');await pending;assert(blocked)
 assert.equal((await state(b)).title,'B')
 const second=id(), stamp=(await state(b)).stamp
 const [firstResult,retryResult]=await Promise.all([a,b].map(client=>apply(client,stamp,'rename','C',second)))
 assert.equal(firstResult,retryResult)
 await disconnect();stop();start()
 const c=await connect()
 assert.equal(await apply(c,original.stamp,'rename','B',op),first)
 await apply(c,stamp,'rename','C',second)
 const restored=await state(c)
 assert.equal(restored.events,2);assert.equal(restored.title,'C')
 for(const [kind,title] of [['undo','B'],['undo','A'],['redo','B'],['redo','C']]){
  await apply(c,(await state(c)).stamp,kind)
  const current=await state(c)
  assert.equal(current.title,title)
  for(const key of ['revision','due','reminder'])assert.equal(current[key],original[key])
 }
 // Age only the isolated history. Retain the newest event and all active undo/redo entries.
 await c.query("update elite_private.name_log set saved_at=now()-interval '91 days' where seq<(select max(seq) from elite_private.name_log)")
 const cleaned=await c.query(`with latest as (select distinct on(owner_id,task_id) * from elite_private.name_log order by owner_id,task_id,seq desc)
 delete from elite_private.name_log l where saved_at<now()-interval '90 days'
 and not exists(select 1 from latest x where x.seq=l.seq or l.seq=any(x.undo_stack||x.redo_stack))`)
 assert(cleaned.rowCount>0)
 await apply(c,(await state(c)).stamp,'undo')
 assert.equal((await state(c)).title,'B')
 await apply(c,(await state(c)).stamp,'redo')
 assert.equal((await state(c)).title,'C')
 console.log('PASS simulated 91-day retention, active history intact; cross-owner rename denied')
 const works=source('../native-schema.sql').match(/create table if not exists public\.elite_works \([\s\S]*?\n\);/i)[0]
 await c.query(works)
 await c.query("insert into elite_works(user_id,name) values($1,'A'),($2,'B')",[user,foreign])
 await c.query("insert into elite_tasks(user_id,title,category) values($1,'Keep','personal')",[foreign])
 const unchanged=async()=> (await c.query('select * from elite_works w join elite_tasks t using(user_id) where w.user_id=$1',[foreign])).rows
 const before=await unchanged()
 await assert.rejects(c.query('delete from auth.users where id=$1',[user]),e=>e.code==='23503')
 async function erase(owner,verified){
  if(owner!==verified)throw Error('Identity mismatch')
  await c.query('begin')
  try{
   for(const q of ['delete from elite_private.name_log where owner_id=$1','delete from elite_works where user_id=$1','delete from auth.users where id=$1'])await c.query(q,[owner])
   await c.query('commit')
  }catch(e){await c.query('rollback');throw e}
 }
 await assert.rejects(erase(user,foreign),/Identity mismatch/)
 await erase(user,user)
 assert.deepEqual(await unchanged(),before)
 assert.equal((await c.query('select (select count(*) from auth.users where id=$1)+(select count(*) from elite_tasks where user_id=$1)+(select count(*) from elite_works where user_id=$1)+(select count(*) from elite_private.name_log where owner_id=$1) as n',[user])).rows[0].n,'0')
 console.log('PASS limited account erasure rehearsal: works, tasks, history, auth fixture; owner B unchanged')
 console.log('PASS PostgreSQL sessions: disconnect, concurrent edit blocked, restart, retries, undo/redo and reminders')
}
test().catch(error=>{console.error(error.message);process.exitCode=1}).finally(async()=>{
 await disconnect();if(up)stop();rmSync(dir,{recursive:true,force:true})
})
