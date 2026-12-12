/* Suitability test in disposable PGlite only. No callable production restore. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict');
const {PGlite}=require('@electric-sql/pglite');
const V4=require('../client-backup-v4.js');
const {evaluation}=require('./restore-one-work-check.cjs');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222';
const W='33333333-3333-4333-8333-333333333333',OTHER='44444444-4444-4444-8444-444444444444',FOREIGN='55555555-5555-4555-8555-555555555555';
const ROOT='66666666-6666-4666-8666-666666666666',CHILD='77777777-7777-4777-8777-777777777777',LINK='88888888-8888-4888-8888-888888888888',LATE='99999999-9999-4999-8999-999999999999';
const files=['elite_works','elite_tasks','elite_work_contractors','elite_history'];
async function archive(userId,rows){
 const tables=Object.fromEntries(V4.sources.map(([name])=>[name,rows[name]||[]]));
 const counts=Object.fromEntries(Object.entries(tables).map(([name,value])=>[name,value.length]));
 return (await V4.build({userId,read:async()=>({owner_id:userId,tables,counts,exported_at:'2026-12-09T08:00:00Z'})})).snapshot;
}
async function ownerRows(conn,userId){
 const result={};
 for(const table of files)result[table]=(await conn.query('select * from public.'+table+' where user_id=$1 order by id',[userId])).rows;
 return result;
}
async function trial(db,selected,owner,{lateFailure=false}={}){
 return db.transaction(async tx=>{
  // The destination is reassessed inside the same transaction. Do not copy
  // account configuration, calendars or any records from other works.
  const destination=await archive(owner,await ownerRows(tx,owner));
  const result=await evaluation({source:selected,destination,workId:W,userId:owner});
  if(!result.checkedSubsetConsistent)throw Error('Restauración no apta: '+result.reasons.join(', '));
  const work=selected.tables.elite_works.find(row=>row.id===W);
  const links=selected.tables.elite_work_contractors.filter(row=>row.work_id===W);
  const tasks=selected.tables.elite_tasks.filter(row=>row.work_id===W);
  await tx.query('insert into public.elite_works(id,user_id,name) values($1,$2,$3)',[work.id,owner,work.name]);
  // Actual production foreign keys require links before their dependent tasks
  // and a task predecessor before its recurrent successor.
  for(const row of links)await tx.query('insert into public.elite_work_contractors(id,user_id,work_id,name) values($1,$2,$3,$4)',[row.id,owner,W,row.name]);
  const pending=new Map(tasks.map(row=>[row.id,row]));
  while(pending.size){
   const ready=[...pending.values()].filter(row=>!row.previous_task_id||!pending.has(row.previous_task_id));
   if(!ready.length)throw Error('Ciclo de tareas.');
   for(const row of ready){
    await tx.query(`insert into public.elite_tasks(id,user_id,work_id,title,category,previous_task_id,control_id,control_step)
                    values($1,$2,$3,$4,'work',$5,$6,$7)`,[row.id,owner,W,row.title,row.previous_task_id??null,row.control_id??null,row.control_step??null]);
    pending.delete(row.id);
   }
  }
  if(lateFailure)await tx.query("insert into public.elite_work_contractors(id,user_id,work_id,name) values($1,$2,$3,'')",[LATE,owner,W]);
  return {tasks:tasks.length,links:links.length};
 });
}
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key);
   create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
   grant usage on schema auth to authenticated;`);
  for(const file of ['tasks-schema','native-schema','subcontractor-controls'])await db.exec(fs.readFileSync(file+'.sql','utf8'));
  await db.query('insert into auth.users values($1),($2)',[A,B]);
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Obra A existente'),($3,$4,'Obra B existente')",[OTHER,A,FOREIGN,B]);
  await db.query("insert into public.elite_tasks(user_id,work_id,title,category) values($1,$2,'No modificar A','work'),($3,$4,'No modificar B','work')",[A,OTHER,B,FOREIGN]);
  const owner=user_id=>v=>({...v,user_id}),a=owner(A);
  const source=await archive(A,{
   elite_works:[a({id:W,name:'Obra recuperada'}),a({id:OTHER,name:'Obra A de la copia antigua'})],
   elite_work_contractors:[a({id:LINK,work_id:W,name:'Asignación de prueba'})],
   elite_tasks:[
    a({id:CHILD,work_id:W,title:'Tarea posterior',previous_task_id:ROOT}),
    a({id:ROOT,work_id:W,title:'Tarea anterior',control_id:LINK,control_step:'mail'})
   ]});
  const oldA=await ownerRows(db,A),oldB=await ownerRows(db,B);
  await assert.rejects(trial(db,source,A,{lateFailure:true}),/check constraint/i);
  assert.deepEqual(await ownerRows(db,A),oldA,'The work, assignments, tasks and generated history all roll back');
  assert.deepEqual(await ownerRows(db,B),oldB);
  assert.deepEqual(await trial(db,source,A),{tasks:2,links:1});
  assert.deepEqual(await ownerRows(db,B),oldB,'Every record of customer B remains unchanged');
  const currentA=await ownerRows(db,A);
  for(const [table,rows] of Object.entries(oldA))for(const old of rows)assert.deepEqual(currentA[table].find(r=>r.id===old.id),old,'No existing row in A changes');
  assert.equal(currentA.elite_tasks.find(r=>r.id===CHILD).previous_task_id,ROOT);
  assert.equal(currentA.elite_tasks.find(r=>r.id===ROOT).control_id,LINK);
  assert.equal(currentA.elite_works.find(r=>r.id===OTHER).name,'Obra A existente');
  await assert.rejects(trial(db,source,A),/work-already-present/);
  assert.deepEqual(await ownerRows(db,A),currentA,'A repeat does not change any records');
  console.log('PASS local one-work transaction: actual work/task/link constraints, late rollback, existing works untouched, replays rejected.');
 }finally{await db.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
