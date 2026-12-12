const assert=require('node:assert/strict');
const {parseHTML}=require('linkedom');
const cert=require('../certification-editor-draft.js');
const owner='11111111-1111-4111-8111-111111111111',work='22222222-2222-4222-8222-222222222222';
const id='33333333-3333-4333-8333-333333333333',cut='2026-12-01';
async function scenario(changes){
 const {document}=parseHTML('<main id="host"></main>'),host=document.querySelector('#host');
 let current={amount:42000,revision:1},writes=0,reads=0;
 const request=async(url,options={})=>{
  const body=options.body&&JSON.parse(options.body);
  if(url.endsWith('/tc_certification_features'))return {certification_checkpoint:1,backup_version:5,certification_write:true};
  if(url.endsWith('/tc_certified_at_cut')){
   reads++;const value=current.amount;
   if(changes.length){const next=changes.shift();current={amount:next,revision:current.revision+1};}
   return value;
  }
  if(url.includes('/tc_certification_checkpoints?'))return [{user_id:owner,work_id:work,revision:current.revision}];
  if(url.endsWith('/tc_record_certification_checkpoint')){
   writes++;
   assert.equal(body.expected_revision,current.revision);assert.equal(body.total,current.amount);
   return {id,user_id:owner,work_id:work,cutoff:cut,revision:current.revision+1,amount:body.total};
  }
  throw Error('Unexpected request in test: '+url);
 };
 await cert.mount(host,{request,owner,work,cut,today:'2026-12-12',newId:()=>id});
 const amount=host.querySelector('[data-cert-amount]'),button=host.querySelector('[data-cert-save]'),status=host.querySelector('[data-cert-status]');
 return {amount,button,status,reads,writes:()=>writes};
}
(async()=>{
 const retry=await scenario([61000]);assert.equal(retry.reads,2);assert.equal(retry.amount.value,'61000');assert.equal(retry.button.disabled,false);
 await retry.button.onclick();assert.equal(retry.writes(),1);
 const racing=await scenario([61000,58000]);assert.equal(racing.reads,2);assert.equal(racing.amount.value,'');assert.equal(racing.button.disabled,true);
 assert.match(racing.status.textContent,/está cambiando/);await racing.button.onclick();assert.equal(racing.writes(),0);
 console.log('PASS certified amount/revision: retry uses the current amount; repeated change disables saving.');
})().catch(error=>{console.error(error);process.exitCode=1;});
