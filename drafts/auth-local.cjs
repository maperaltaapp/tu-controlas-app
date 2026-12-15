const assert=require('node:assert/strict'),{randomUUID}=require('node:crypto')
const {API_URL,ANON_KEY}=process.env
assert.equal(new URL(API_URL).hostname,'127.0.0.1')
async function api(path,token,body,method=body?'POST':'GET'){
 const r=await fetch(API_URL+path,{method,headers:{apikey:ANON_KEY,Authorization:'Bearer '+(token||ANON_KEY),'Content-Type':'application/json',Prefer:'return=representation'},body:body&&JSON.stringify(body)})
 if(!r.ok){const e=await r.json();throw Error(path.split('?')[0]+' '+r.status+' '+e.code+' '+e.message)}
 return r.json()
}
async function account(){
 const data={email:randomUUID()+'@example.com',password:randomUUID()+'Aa!9'}
 await api('/auth/v1/signup',null,data)
 const {access_token:t,user}=await api('/auth/v1/token?grant_type=password',null,data)
 assert(t&&user.id)
 const [w]=await api('/rest/v1/elite_works',t,{name:'QA'})
 const [task]=await api('/rest/v1/elite_tasks',t,{title:'QA',category:'work',work_id:w.id})
 assert.equal(w.user_id,user.id);assert.equal(task.user_id,user.id)
 return {t,w,task}
}
;(async()=>{
 const a=await account(),b=await account()
 for(const [x,y] of [[a,b],[b,a]])for(const [table,key,field] of [['elite_works','w','name'],['elite_tasks','task','title']]){
  const p='/rest/v1/'+table+'?id=eq.'+y[key].id
  assert.deepEqual(await api(p,x.t),[])
  assert.deepEqual(await api(p,x.t,{[field]:'QA2'},'PATCH'),[])
  assert.equal((await api(p,y.t))[0][field],'QA')
 }
 const A=a.w.user_id
 const payload=work=>{
 const names=['elite_works','elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions','elite_work_checklist_items',
 'elite_daily_reports','elite_incidents','elite_contract_plan_versions','elite_contract_plan_drafts','elite_work_contractors',
 'elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history'];
 const tables=Object.fromEntries(names.map(n=>[n,[]]));
 tables.elite_works=[{id:work,user_id:A,name:'Obra de la copia'}];
 return JSON.stringify({protocol:'tc-one-work-v1',owner_id:A,work_id:work,source_sha256:'a'.repeat(64),tables,shared:{companies:[],calendar:[]}});
};

 const target_work=randomUUID(),raw_body=payload(target_work),rpc=(name,user,data)=>api('/rest/v1/rpc/tc_work_restore_v1_'+name,user.t,data)
 const before=await api('/rest/v1/elite_works',b.t)
 const review=await rpc('prepare',a,{target_work,raw_body})
 const target_review=review.review_ref;assert(target_review)
 const result=await rpc('confirm',a,{target_work,raw_body,target_review})
 assert.deepEqual(await rpc('confirm',a,{target_work,raw_body,target_review}),result)
 assert.equal((await api('/rest/v1/elite_works?id=eq.'+target_work,a.t)).length,1)
 assert.deepEqual(await api('/rest/v1/elite_works',b.t),before)
 console.log('PASS selected work restore via local Supabase Auth and PostgREST; replay and second account intact')
 console.log('PASS local Supabase Auth + PostgREST two independent logins, own creation, cross-account isolation of works and tasks both directions')
})().catch(e=>{console.error(e.message);process.exitCode=1})
