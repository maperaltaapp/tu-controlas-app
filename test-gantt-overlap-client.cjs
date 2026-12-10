const assert=require('node:assert/strict');
const {send}=require('./gantt-overlap-save.js');
const req='/rest/v1/rpc/tc_save_gantt_reviewed',legacy='/rest/v1/rpc/elite_save_gantt';
const payload={target_work:'a',new_phases:[],expected_revision:3};
const phase=id=>({work_id:'a',id,start:'2026-12-09',end:'2026-12-10'});
const first=[{contractor_id:'qa',activities:[phase('1'),phase('2')],from:'2026-12-09',to:'2026-12-10'}];
const newer=[...first,{...first[0],activities:[phase('1'),phase('3')]}];
const challenge=value=>Object.assign(Error('GANTT_AVAILABILITY_REVIEW'),{details:JSON.stringify(value)});

(async()=>{
 for(const error of [Error('Red cortada'),Object.assign(Error('Permisos'),{status:403}),challenge({})]){
  const calls=[];
  await assert.rejects(send(payload,{request:async path=>{calls.push(path);throw error},review:async()=>{throw Error('No procede preguntar')}}));
  assert.deepEqual(calls,[req]);
 }
 const calls=[];
 assert.equal(await send(payload,{request:async path=>{
  calls.push(path);
  if(path===req)throw Object.assign(Error('Could not find public.tc_save_gantt_reviewed'),{status:404,code:'PGRST202'});
 }}),true);
 assert.deepEqual(calls,[req,legacy]);
 const states=[],seen=[];
 assert.equal(await send(payload,{request:async(path,o)=>{
  assert.equal(path,req);
  states.push(JSON.parse(o.body).accepted_overlaps);
  if(states.length===1)throw challenge(first);
  if(states.length===2)throw challenge(newer);
 },review:async issues=>{seen.push(issues);return true}}),true);
 assert.deepEqual(seen,[first,newer]);assert.deepEqual(states,[null,first,newer]);
 const guarded='/rest/v1/rpc/tc_save_gantt_assignments_reviewed',guardedCalls=[];
 const unavailable=Object.assign(Error('Missing public.tc_save_gantt_assignments_reviewed'),{status:404,code:'PGRST202'});
 await assert.rejects(send(payload,{incidentContext:'a'.repeat(64),request:async(path,o)=>{
  guardedCalls.push(path);assert.equal(JSON.parse(o.body).incident_context,'a'.repeat(64));throw unavailable;
 }}),e=>e===unavailable);
 assert.deepEqual(guardedCalls,[guarded],'A missing guarded RPC cannot fall back after the user reviewed incidents');
 let current=true,total=0;
 assert.equal(await send(payload,{request:async()=>{total++;throw challenge(first)},review:async()=>{current=false;return true},current:()=>current}),false);
 assert.equal(total,1);
 console.log('PASS: never replay ambiguous writes; ask again on changed conflicts; preserve old beta compatibility and session checks.');
})().catch(err=>{console.error(err);process.exitCode=1;});
