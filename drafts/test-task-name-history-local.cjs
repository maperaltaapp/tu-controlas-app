const { PGlite } = require('@electric-sql/pglite')
const { randomUUID: id } = require('node:crypto')
const assert = require('node:assert/strict')
const db = new PGlite()
const user=id(), task=id()
async function scalar(sql, args=[]){
  return Object.values((await db.query(sql,args)).rows[0])[0]
}
const stamp=()=>scalar('select updated_at::text from elite_tasks')
const title=()=>scalar('select title from elite_tasks')
const change=async(kind,name=null,op=id(),version=null)=>scalar(
 'select elite_private.task_name_change($1,$2,$3,$4,$5)',[task,op,version??await stamp(),kind,name])
async function test(){
 await db.exec(`
 create schema auth;
 create schema elite_private;
 set request.jwt.claim.sub='${user}';
 create function auth.uid() returns uuid language sql as $$select current_setting('request.jwt.claim.sub')::uuid$$;
 create table elite_tasks(id uuid primary key,user_id uuid,work_id uuid,title text,updated_at timestamptz default now(),completed boolean default false,deleted_at timestamptz,recurrence text default 'none',previous_task_id uuid,control_id uuid,due_at date,remind_at date);
 create table elite_work_plans(user_id uuid,phases jsonb);
 create function touch_task() returns trigger language plpgsql as $$begin new.updated_at:=old.updated_at+interval '1 second';return new;end$$;
 create trigger touch before update on elite_tasks for each row execute function touch_task();
 insert into elite_tasks(id,user_id,work_id,title,due_at,remind_at) values('${task}','${user}',gen_random_uuid(),'A','2026-12-15','2026-12-14');`)
 await db.exec(require('node:fs').readFileSync(__dirname+'/task-name-history-local.sql','utf8'))
 const op=id(), original=await stamp()
 const first=await change('rename','B',op,original)
 await change('rename','C')
 assert.equal(await change('rename','B',op,original),first)
 assert.equal(await title(),'C')
 await assert.rejects(change('rename','D',op,original),/reutilizada/)
 await assert.rejects(change('rename','D',id(),original),/modificada/)
 for (const [action,expected] of [['undo','B'],['undo','A'],['redo','B'],['redo','C'],['undo','B']]){
   await change(action)
   assert.equal(await title(),expected)
 }
 await change('rename','D')
 await assert.rejects(change('redo'),/Sin cambio/)
 assert.equal(await scalar("select due_at='2026-12-15' and remind_at='2026-12-14' from elite_tasks"),true)
 await db.exec("update elite_tasks set due_at='2026-12-16'")
 await assert.rejects(change('undo'),/Sin cambio/)
 await db.exec(`insert into elite_work_plans values ('${user}','[{"task_id":"${task}"}]')`)
 await assert.rejects(change('rename','E'),/vinculada/)
 await db.exec('delete from elite_work_plans')
 for(const field of ["recurrence='weekly'",'completed=true','deleted_at=now()','previous_task_id=gen_random_uuid()','control_id=gen_random_uuid()']){
   await db.exec('update elite_tasks set '+field)
   await assert.rejects(change('rename','E'),/vinculada/)
   await db.exec('update elite_tasks set '+field.split('=')[0]+'=default')
 }
 await db.exec(`set request.jwt.claim.sub='${id()}'`)
 await assert.rejects(change('rename','E'),/no disponible/)
 await db.exec(`set request.jwt.claim.sub='${user}'`)
 await assert.rejects(change('rename','   '),/inválido/)
 for(let n=0;n<21;n++)await change('rename','T'+n)
 for(let n=0;n<20;n++)await change('undo')
 assert.equal(await title(),'T0')
 await assert.rejects(change('undo'),/Sin cambio/)
 await db.exec("alter table elite_private.name_log add constraint simulate_failure check(after_name<>'Fail')")
 await assert.rejects(change('rename','Fail'),/simulate_failure/)
 assert.equal(await title(),'T0')
 await change('redo')
 assert.equal(await title(),'T1')
 console.log('AUD-04 disposable history OK')
}
test().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>db.close())
