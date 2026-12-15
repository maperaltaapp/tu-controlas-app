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
 console.log('PASS local Supabase Auth + PostgREST two independent logins, own creation, cross-account isolation of works and tasks both directions')
})().catch(e=>{console.error(e.message);process.exitCode=1})
