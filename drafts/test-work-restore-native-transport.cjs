/* Disposable PGlite test: real transaction and an atomic test receipt. No network. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),crypto=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');
const V4=require('../client-backup-v4.js'),{prepare,PROTOCOL}=require('./work-restore-flow-lab.js');
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const [A,B,W,OTHER,FOREIGN,LATE]=Array.from({length:6},(_,i)=>id(i+1)),SA=id(20),SB=id(21),SA2=id(22);
const stamp='2026-12-10T18:00:00Z';
const hash=body=>crypto.createHash('sha256').update(body).digest('hex');
async function snapshot(idWork){
 const actual={elite_works:[{id:idWork,user_id:A,name:'Obra de la copia'},{id:OTHER,user_id:A,name:'No sobrescribir esta otra obra'}],
  elite_tasks:[
   {id:id(idWork===W?10:12),work_id:idWork,user_id:A,title:'Nueva tarea',category:'work'},
   {id:id(11),work_id:OTHER,user_id:A,title:'No importar esta tarea',category:'work'}]};
 const tables=Object.fromEntries(V4.sources.map(([name])=>[name,actual[name]||[]]));
 const counts=Object.fromEntries(Object.entries(tables).map(([name,value])=>[name,value.length]));
 return V4.build({userId:A,read:async()=>({owner_id:A,tables,counts,exported_at:stamp})});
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
  for(const name of ['tasks-schema','native-schema','subcontractor-controls','planning-schema'])
   await db.exec(fs.readFileSync(name+'.sql','utf8'));
  await db.exec(`create table public.elite_holiday_calendars(user_id uuid primary key,revision integer not null,exceptions jsonb not null,updated_at timestamptz not null);
   create table elite_private.tc_restore_context_v3(txid bigint primary key,backend_pid integer not null,user_id uuid not null,created_at timestamptz not null default now());`);
  for(const name of ['work-restore-envelope-lab','work-restore-transaction-lab','work-restore-receipt-lab','work-restore-reference-lab','work-restore-review-lab'])
   await db.exec(fs.readFileSync('drafts/'+name+'.sql','utf8'));
  const permissions=(await db.query("select has_function_privilege('authenticated','elite_private.tc_commit_work_restore_lab(text,text,uuid,text,text,jsonb,jsonb)','EXECUTE') as write,has_function_privilege('authenticated','elite_private.tc_work_restore_receipt_lab(uuid,text,text,text)','EXECUTE') as read")).rows[0];
  assert.deepEqual(permissions,{write:false,read:false});
  await db.query("insert into auth.users(id,email) values($1,'a@example.invalid'),($2,'b@example.invalid')",[A,B]);
  await db.query("insert into auth.sessions(id,user_id) values($1,$2),($3,$4),($5,$2)",[SA,A,SB,B,SA2]);
  await db.query("insert into public.elite_works(id,user_id,name) values($1,$2,'Obra presente'),($3,$4,'Obra de otra cuenta')",[OTHER,A,FOREIGN,B]);
  const original=(await db.query('select * from public.elite_works order by id')).rows;
  const setSession=async(tx,owner,sid)=>{
   await tx.query("select set_config('request.jwt.claim.sub',$1,true),set_config('request.jwt.claims',$2,true)",
    [owner,JSON.stringify({session_id:sid})]);
  };
  function adapter({forceLateFailure=false}={}){
   let checked=null,attempts=0,readbacks=0,saved=null;
   const send=async(binding,body)=>db.transaction(async tx=>{
    await setSession(tx,A,SA);
    const {rows:[result]}=await tx.query('select elite_private.tc_confirm_work_restore_lab($1,$2,$3) receipt',
     [body,binding.work_id,binding.review_ref]);
    if(forceLateFailure)throw Error('Fallo QA después de formar el recibo y antes del commit');
    return result.receipt;
   });
   const transport={mode:'local-qa',
    capability:async()=>({protocol:PROTOCOL,owner_id:A,session_ref:SA,expires_at:7000}),
    inspect:async({binding,body})=>{
     const payload=JSON.parse(body);
     assert.equal(binding.digest,hash(body));assert.equal(binding.work_id,payload.work_id);
     assert(!body.includes(OTHER));assert.deepEqual(payload.shared,{companies:[],calendar:[]});
     checked=await db.transaction(async tx=>{
      await setSession(tx,A,SA);
      return (await tx.query('select elite_private.tc_prepare_work_restore_lab($1,$2) review',[body,payload.work_id])).rows[0].review;
     });
     return checked;
    },
    recover:async({binding,body})=>{
     attempts++;
     assert(checked&&Object.keys(binding).every(key=>checked[key]===binding[key])&&hash(body)===binding.digest);
     saved={binding,body};
     await send(binding,body);
     throw Error('Se perdió la respuesta después de confirmar el commit QA');
    },
    receipt:async (key,owner=A,sid=SA)=>{
     readbacks++;
     return db.transaction(async tx=>{
      await setSession(tx,owner,sid);
      return (await tx.query('select elite_private.tc_get_confirmed_work_restore_lab($1,$2) receipt',
       [key.work_id,key.review_ref])).rows[0].receipt;
     });
    }};
   return {transport,attempts:()=>attempts,readbacks:()=>readbacks,
    resendSame:()=>send(saved.binding,saved.body),
    alteredBody:()=>send(saved.binding,saved.body+' '),
    wrongReceipt:()=>transport.receipt({...saved.binding,review_ref:id(90)}),
    wrongWork:()=>transport.receipt({...saved.binding,work_id:OTHER}),
    wrongSession:()=>transport.receipt(saved.binding,A,SA2),
    wrongOwner:()=>transport.receipt(saved.binding,B,SB)};
  }
  async function make(target,serv){
   const copy=await snapshot(target);
   return prepare({file:{text:async()=>copy.json},userId:A,workId:target,expectedHash:copy.snapshot.integrity.sha256,
    guard:()=>true,transport:serv.transport,now:()=>1000});
  }
  const bad=adapter({forceLateFailure:true}),failed=await make(LATE,bad);
  assert.deepEqual(await failed.confirmAndRecover(()=>true),{state:'unconfirmed'});
  assert.deepEqual((await db.query('select * from public.elite_works order by id')).rows,original);
  assert.equal((await db.query('select count(*)::int n from elite_private.tc_lab_work_restore_results')).rows[0].n,0);
  assert.equal(bad.attempts(),1);
  const good=adapter(),flow=await make(W,good);
  assert.deepEqual(await flow.confirmAndRecover(()=>true),{state:'confirmed'});
  assert.deepEqual(await flow.confirmAndRecover(()=>true),{state:'confirmed'});
  const committed=(await db.query('select * from public.elite_works order by id')).rows;
  assert.deepEqual(committed.filter(row=>row.id!==W),original);
  assert.equal(committed.find(row=>row.id===W).name,'Obra de la copia');
  assert.deepEqual((await db.query('select title from public.elite_tasks')).rows,[{title:'Nueva tarea'}]);
  assert.equal((await db.query('select count(*)::int n from elite_private.tc_lab_work_restore_results')).rows[0].n,1);
  assert.equal((await db.query('select count(*)::int n from elite_private.tc_restore_context_v3')).rows[0].n,0);
  assert.equal(good.attempts(),1);assert.equal(good.readbacks(),1);
  assert.equal((await good.resendSame()).state,'committed','Same reviewed request returns its original receipt');
  await assert.rejects(good.alteredBody(),/no corresponde al expediente/);
  assert.equal(await good.wrongReceipt(),null);
  assert.equal(await good.wrongWork(),null);
  assert.equal(await good.wrongSession(),null);
  assert.equal(await good.wrongOwner(),null);
  assert.equal((await db.query('select count(*)::int n from elite_private.tc_lab_work_restore_results')).rows[0].n,1);
  assert.deepEqual((await db.query('select * from public.elite_works order by id')).rows,committed);
  console.log('PASS native QA transport: selected records and exact receipt commit together; a lost response never repeats the write; forced late failure leaves no records or receipt.');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
