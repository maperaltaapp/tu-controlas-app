const vm=require('node:vm'),assert=require('node:assert/strict');
const html=require('node:fs').readFileSync('index.html','utf8');
const src=html.slice(html.indexOf('function watchTaskChanges'),html.indexOf('const gRenderFullEditor='));
let remote=[{id:'a',updated_at:'1'}];
function device(){
 const events={},on=(name,f)=>events[name]=f;
 const c={madridDay:()=>"2026-12-14",sessionEpoch:1,session:{user:{id:'A'},access_token:'fixture'},mode:'tasks',nativeReady:true,taskCompletionBusy:new Set(),document:{addEventListener:on,querySelector:()=>null},window:{addEventListener:on},navigator:{},AbortSignal,setTimeout(){},OWN_TASKS:remote,eliteRequest:async()=>remote,fetchOwnTasks:async()=>{c.OWN_TASKS=remote},renderTaskResults:()=>c.draws++,draws:0};
 vm.runInNewContext(src,c);return {c,events}
}
(async()=>{
 const a=device(),b=device();
 for(const [from,to] of [[a,b],[b,a]]){
 remote=from.c.OWN_TASKS=[{id:'a',updated_at:String(+remote[0].updated_at+1),completed:!remote[0].completed}];
 to.c.document.hidden=true;await to.events.online();assert.notEqual(to.c.OWN_TASKS,remote);
 to.c.document.hidden=false;await to.events.visibilitychange();assert.equal(to.c.OWN_TASKS,remote);await to.events.online();assert.equal(to.c.draws,1);
 }
 a.c.eliteRequest=async()=>{a.c.sessionEpoch++;return []};await a.events.online();assert.equal(a.c.draws,1);
 console.log('PASS simulated bidirectional completion, reopen, resume, unchanged snapshot and session switch');
})().catch(e=>{console.error(e);process.exitCode=1});
