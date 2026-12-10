'use strict';
const assert=require('node:assert/strict'), crypto=require('node:crypto');
const V4=require('../client-backup-v4.js'),{prepare,PROTOCOL}=require('./work-restore-flow-lab.js');
const id=n=>String(n).padStart(8,'0')+'-0000-4000-8000-000000000001';
const [A,B,W,OTHER,C,D]=Array.from({length:6},(_,i)=>id(i+1));
const stamp='2026-12-01T10:00:00.123456Z';
async function archive(){
 const data={elite_works:[{id:W,user_id:A,name:'Obra que se recupera'},{id:OTHER,user_id:A,name:'Obra ajena a la selección'}],
  elite_contractors:[{id:C,user_id:A,updated_at:stamp,email:'proveedor@example.invalid'},{id:D,user_id:A,updated_at:stamp}],
  elite_work_contractors:[{id:id(8),user_id:A,work_id:W,contractor_id:C},{id:id(9),user_id:A,work_id:OTHER,contractor_id:D}],
  elite_daily_reports:[{id:id(10),user_id:A,work_id:W,format_version:2,activities:[{contractor_id:C,progress_pct:null}]}],
  elite_holiday_calendars:[{user_id:A,revision:7,updated_at:stamp,exceptions:[{date:'2026-12-15',name:'Datos compartidos'}]}]};
 const tables=Object.fromEntries(V4.sources.map(([n])=>[n,data[n]||[]]));
 const counts=Object.fromEntries(Object.entries(tables).map(([n,rows])=>[n,rows.length]));
 return V4.build({userId:A,read:async()=>({owner_id:A,tables,counts,exported_at:'2026-12-02T10:00:00Z'})});
}
function fixture({owner=A,capOk=true,loseRead=false,loseWrite=false,wrongReceipt=false,wrongPreview=false}={}){
 let time=1000,alive=true,writes=0,stored=null;
 const calls=[];
 const make=(key,extra)=>({...key,...extra});
 const session_ref='qa-session-a',expires_at=4000;
 const ref='qa-reviewed-one';
 const inspectBody=({binding,body})=>{
  const payload=JSON.parse(body);
  assert.equal(crypto.createHash('sha256').update(body).digest('hex'),binding.digest);
  assert.equal(payload.owner_id,owner);assert.equal(payload.work_id,W);
  assert.deepEqual(payload.tables.elite_works.map(row=>row.id),[W]);
  assert.deepEqual(payload.tables.elite_work_contractors.map(row=>row.contractor_id),[C]);
  assert(!body.includes(OTHER)&&!body.includes(D)&&!body.includes('proveedor@example.invalid')&&!body.includes('Datos compartidos'));
  assert.deepEqual(payload.shared,{companies:[{id:C,updated_at:stamp}],calendar:[{revision:7,updated_at:stamp}]});
  return Object.values(payload.tables).reduce((a,b)=>a+b.length,0);
 };
 const transport={mode:'local-qa',
  capability:async()=>({protocol:capOk?PROTOCOL:'old',owner_id:owner,session_ref,expires_at}),
  inspect:async request=>{calls.push('inspect');const records=inspectBody(request);
   return make(request.binding,{state:'ready',records,review_ref:ref,expires_at:3000,...(wrongPreview?{work_id:OTHER}:{})});},
  recover:async request=>{calls.push('recover');const records=inspectBody(request);
   writes++;stored=make(request.binding,{state:'committed',records});
   if(loseWrite)throw Error('Se perdió la respuesta de escritura QA');
   return {ok:true};
  },
  receipt:async key=>{calls.push('receipt');
   if(loseRead){loseRead=false;throw Error('Sin lectura QA');}
   return wrongReceipt?make(key,{state:'committed',digest:'a'.repeat(64),records:3}):stored;
  }};
 return {transport,now:()=>time,guard:()=>alive,setTime:x=>time=x,leave:()=>alive=false,writes:()=>writes,calls};
}
(async()=>{
 const copy=await archive(),file={size:Buffer.byteLength(copy.json),text:async()=>copy.json};
 const opts={file,userId:A,workId:W,expectedHash:copy.snapshot.integrity.sha256};
 const start=f=>prepare({...opts,transport:f.transport,guard:f.guard,now:f.now});
 assert.deepEqual(await prepare({...opts,guard:()=>true}),{state:'unavailable'});
 const old=fixture({capOk:false});assert.deepEqual(await start(old),{state:'unavailable'});assert.deepEqual(old.calls,[]);
 const other=fixture({owner:B});assert.deepEqual(await start(other),{state:'unavailable'});assert.deepEqual(other.calls,[]);
 const wrong=fixture({wrongPreview:true});assert.deepEqual(await start(wrong),{state:'blocked'});assert.equal(wrong.writes(),0);
 const cancel=fixture(),cancelFlow=await start(cancel);
 assert.deepEqual(await cancelFlow.confirmAndRecover(p=>{assert.equal(p.name,'Obra que se recupera');assert.equal(p.workId,W);assert.equal(p.sourceHash,opts.expectedHash);return false;}),{state:'cancelled'});
 assert.deepEqual(cancel.calls,['inspect']);
 const expired=fixture(),expiredFlow=await start(expired);
 await assert.rejects(expiredFlow.confirmAndRecover(()=>{expired.setTime(3001);return true;}),/caducó/);assert.equal(expired.writes(),0);
 const switched=fixture(),switchedFlow=await start(switched);
 await assert.rejects(switchedFlow.confirmAndRecover(()=>{switched.leave();return true;}),/Cambió la obra/);assert.equal(switched.writes(),0);
 const brokenHash=fixture();
 await assert.rejects(prepare({...opts,expectedHash:'f'.repeat(64),transport:brokenHash.transport,guard:brokenHash.guard,now:brokenHash.now}),/verificar la copia/);
 assert.equal(brokenHash.calls.length,0);
 const good=fixture({loseWrite:true,loseRead:true}),flow=await start(good);
 assert.deepEqual(await flow.confirmAndRecover(()=>true),{state:'unconfirmed'});
 assert.equal(good.writes(),1);
 assert.deepEqual(await flow.confirmAndRecover(()=>true),{state:'unconfirmed'});assert.equal(good.writes(),1);
 assert.deepEqual(await flow.verify(),{state:'confirmed'});
 assert.deepEqual(good.calls,['inspect','recover','receipt','receipt']);assert.equal(good.writes(),1);
 const mismatch=fixture({wrongReceipt:true}),mismatchFlow=await start(mismatch);
 assert.deepEqual(await mismatchFlow.confirmAndRecover(()=>true),{state:'unconfirmed'});assert.equal(mismatch.writes(),1);
 const together=fixture(),single=await start(together);
 await Promise.all([single.confirmAndRecover(async()=>true),single.confirmAndRecover(async()=>true)]);
 assert.equal(together.writes(),1);assert.equal(single.status().state,'confirmed');
 console.log('PASS scoped restore QA flow: matched session, exact selected data, confirmation/cancel and expiry; lost response verified without repeated write.');
})().catch(err=>{console.error(err);process.exitCode=1});
