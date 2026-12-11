const assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite'),C=require('./execution-costs.js');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',WA='33333333-3333-4333-8333-333333333333',WB='44444444-4444-4444-8444-444444444444',CO='55555555-5555-4555-8555-55555555555a',CON='66666666-6666-4666-8666-66666666666b',AS='77777777-7777-4777-8777-77777777777c',R='88888888-8888-4888-8888-88888888888d',T='99999999-9999-4999-8999-99999999999e';
const term={id:T,mode:'unit',unit:'jornal',price:80,valid_from:'2026-11-01',reference:'QA',note:'Tarifa original'},key=['m','Bomba QA',CO,CON],qty=n=>({activity_id:null,activity_name:'Bomba QA',contractor_id:CO,contractor_name:'Empresa QA',concept_id:CON,concept_name:'Bomba',concept_unit:'jornal',actual_quantity:n});
(async()=>{
const connection=process.env.TC_JORNAL_QA_POSTGRES;
let db;
if(connection){
 if(!/^postgresql:\/\/127\.0\.0\.1:\d+\/postgres$/.test(connection))throw Error('Use an isolated local PostgreSQL server.');
 const {Client}=require(process.env.TC_JORNAL_QA_PG_MODULE),client=new Client({connectionString:connection,user:process.env.USER});
 await client.connect();db={exec:client.query.bind(client),query:client.query.bind(client),close:client.end.bind(client)};
}else db=new PGlite();
try{
await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema elite_private;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;
create table elite_private.tc_restore_context_v3(txid bigint,backend_pid int,user_id uuid,created_at timestamptz default now(),primary key(txid,backend_pid,user_id));revoke all on elite_private.tc_restore_context_v3 from public,anon,authenticated;
create table public.elite_works(id uuid primary key,user_id uuid references auth.users(id) on delete cascade,name text,archived_at timestamptz,unique(id,user_id));
create table public.elite_work_plans(work_id uuid primary key references elite_works(id) on delete cascade,user_id uuid,phases jsonb,baseline jsonb,baseline_at timestamptz);
create table public.elite_work_contractors(id uuid primary key,user_id uuid,work_id uuid references elite_works(id) on delete cascade,contractor_id uuid,concept_id uuid,concept_name text,name text,activity_id text,unlinked_at timestamptz,economic_terms jsonb,updated_at timestamptz);
create table public.elite_daily_reports(id uuid primary key,user_id uuid,work_id uuid references elite_works(id) on delete cascade,report_date date,activities jsonb,updated_at timestamptz);`);
for(const table of ['elite_works','elite_work_plans','elite_work_contractors','elite_daily_reports'])await db.exec(`alter table ${table} enable row level security;grant select,insert,update,delete on ${table} to authenticated;create policy owner on ${table} to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);`);
await db.exec(fs.readFileSync('economic-entries-schema.sql','utf8'));await db.exec(fs.readFileSync('execution-costs.sql','utf8'));await db.exec(fs.readFileSync('fixed-price-valuations.sql','utf8'));
await db.query('insert into auth.users values($1),($2)',[A,B]);await db.query("insert into elite_works(id,user_id,name) values($1,$2,'A'),($3,$4,'B')",[WA,A,WB,B]);
await db.query("insert into elite_work_plans values($1,$2,$3::jsonb,$3::jsonb,'2026-11-01')",[WA,A,JSON.stringify([{id:'leaf',start:'2026-11-01',end:'2026-11-30',weight:100}])]);
await db.query("insert into elite_work_contractors(id,user_id,work_id,contractor_id,concept_id,name,concept_name,economic_terms,updated_at) values($1,$2,$3,$4,$5,'Empresa QA','Bomba',$6::jsonb,'2026-11-01T10:00:00Z')",[AS,A,WA,CO,CON,JSON.stringify([term])]);
await db.query("insert into elite_daily_reports values($1,$2,$3,'2026-11-10',$4::jsonb,'2026-11-10T10:00:00Z')",[R,A,WA,JSON.stringify([qty(1.25),qty(1.25)])]);
await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"'");
const value=async({id,prev=null,covered=false,cancel=false,coveredBy=null,reason='',report='2026-11-10T10:00:00Z',assignment='2026-11-01T10:00:00Z',terms=T,keyOverride=key}={})=>db.query('select public.tc_value_report_resource($1,$2,$3,$4::jsonb,$5,$6,$7,$8,$9,$10,$11,$12) result',[id,R,AS,JSON.stringify(keyOverride),report,assignment,terms,prev,covered,coveredBy,cancel,reason]);
const id=n=>'aaaaaaaa-aaaa-4aaa-8aaa-'+String(n).padStart(12,'0');

await value({id:id(1)});
await db.exec('reset role');await db.exec(fs.readFileSync('drafts/jornal-estimates.sql','utf8'));
await db.query("insert into elite_works(id,user_id,name) values($1,$2,'A2')",[id(2),A]);
await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';set elite.daily_report_sync='on'");
const newReport=async (n,work,day,quantity)=>{
 const rows=(await db.query("insert into elite_daily_reports(id,user_id,work_id,report_date,activities,updated_at) values($1,$2,$3,$4,$5::jsonb,$6) returning jornal_estimates",
 [id(n),A,work,day,JSON.stringify([qty(quantity)]),day+'T10:00:00Z'])).rows;
 return rows[0].jornal_estimates;
};
const rate85={...term,id:id(13),price:85,valid_from:'2026-11-11'};
await db.query("update elite_work_contractors set economic_terms=$2::jsonb where id=$1",[AS,JSON.stringify([term,rate85])]);
const first=await newReport(3,WA,'2026-11-11',3);
assert.equal(first[0].basis,'pendiente');
assert.deepEqual(first[0].choices.map(x=>x.price).sort(),[80,85]);
const write=async(p)=> (await db.query('select public.tc_set_jornal_estimate($1,$2,$3,$4::jsonb,$5,$6,$7) report',[id(3),WA,'2026-11-11T10:00:00Z',JSON.stringify(key),p,null,'pendiente'])).rows[0].report;
assert.equal((await write(85)).jornal_estimates[0].amount,255);
assert.equal((await write(85)).jornal_estimates.length,1);
await assert.rejects(write(89),/precio cambiaron/);
const third=(await newReport(4,WA,'2026-11-12',3))[0];
assert.equal(third.amount,255);assert.equal(third.basis,'valoración anterior');
assert.equal((await newReport(5,WA,'2026-11-13',0))[0].amount,0);
assert.equal(await newReport(6,WA,'2026-11-14',null),null);
assert.equal((await newReport(7,id(2),'2026-11-11',3))[0].basis,'pendiente');
await db.query("update elite_work_contractors set economic_terms=$2::jsonb where id=$1",[AS,JSON.stringify([term,rate85,{...term,id:id(10),price:90,valid_from:'2026-11-15'}])]);
assert.equal((await newReport(8,WA,'2026-11-15',3))[0].basis,'pendiente');
await db.query("update elite_work_contractors set economic_terms=$2::jsonb where id=$1",[AS,JSON.stringify([term,rate85,{...term,id:id(14),valid_from:'2026-11-16'}])]);
assert.equal((await newReport(9,WA,'2026-11-16',3))[0].basis,'pendiente','A newly effective lower price must prompt, even if its value is in the history');
const result=(await db.query('select jornal_estimates from elite_daily_reports where id=$1',[id(3)])).rows[0].jornal_estimates[0];
assert.equal(result.amount,255);assert.equal(result.basis,'manual');
assert.equal((await db.query('select count(*)::int n from elite_work_economic_entries')).rows[0].n,1);
await db.exec("set request.jwt.claim.sub='"+B+"'");
assert.equal((await db.query('select id from elite_daily_reports where id=$1',[id(3)])).rows.length,0);
await db.exec('reset role');await db.exec(fs.readFileSync('drafts/jornal-estimates-rollback.sql','utf8'));
await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';set elite.daily_report_sync='on'");
assert.equal((await db.query('select jornal_estimates from elite_daily_reports where id=$1',[id(3)])).rows[0].jornal_estimates[0].amount,255);
assert.equal(await newReport(11,WA,'2026-11-17',3),null);
console.log('PASS rollback retains existing estimates and disables automatic creation.');
console.log('PASS persistent estimates in the report: first valuation, editable price, following parts unchanged, work isolation and ledger unchanged.');
}finally{await db.close()}})().catch(e=>{console.error(e.message,e.stack);process.exit(1)});
