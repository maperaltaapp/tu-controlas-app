const assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite'),C=require('./execution-costs.js'),V4=require('./client-backup-v4.js');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',WA='33333333-3333-4333-8333-333333333333',WB='44444444-4444-4444-8444-444444444444',CO='55555555-5555-4555-8555-55555555555a',CON='66666666-6666-4666-8666-66666666666b',AS='77777777-7777-4777-8777-77777777777c',R='88888888-8888-4888-8888-88888888888d',T='99999999-9999-4999-8999-99999999999e';
const term={id:T,mode:'unit',unit:'h',price:40.125,valid_from:'2026-11-01',reference:'QA',note:'Tarifa original'},key=['m','Bomba QA',CO,CON],qty=n=>({activity_id:null,activity_name:'Bomba QA',contractor_id:CO,contractor_name:'Empresa QA',concept_id:CON,concept_name:'Bomba',concept_unit:'h',actual_quantity:n});
const E=require('./economic-v1.js');assert.equal(E.finance({phases:[]},[{kind:'actual',activity_id:null,amount:100.31,entry_date:'2026-11-10'}],'2026-11-10').ac,100.31);
assert.equal(C.amount(2.5,40.125),100.31);assert.equal(C.amount(1.5,4.125),6.19);assert.throws(()=>C.amount(1e11,1e10));assert.throws(()=>C.amount(1.0001,1));assert.equal(C.amount(999999999.999,0.0001),100000);assert.equal(C.groups({activities:[qty(1.25),qty(1.25)]})[0].quantity,2.5);assert.equal(C.groups({activities:[qty(1),{...qty(1),actual_quantity:null}]})[0].quantity,null);
assert.equal(C.fixedAmount(40,1000),400);assert.equal(C.fixedAmount(100,10.125),10.13);assert.equal(C.fixedAmount(.001,1000),.01);for(const n of ['',null,-1,100.001,1.0001])assert.throws(()=>C.fixedAmount(n,1000));
// History rows keep original ordering, orphan warnings and the newest revision.
const valuationFixture=(id,reportId,activityKey,{previous,voided=false}={})=>({id,kind:'accrual',valuation:{input:{report_id:reportId,activity_key:activityKey,previous_id:previous,void:voided},snapshot:{activity:'Histórica',company:'Empresa QA',resource:'Recurso QA'}}});
const costFixtureReports=[{id:'p1',work_id:WA,report_date:'2026-11-10',activities:[qty(2.5)]},{id:'p2',work_id:WA,report_date:'2026-11-09',activities:[qty(1)]}];
const first=valuationFixture('old','p1',key),second=valuationFixture('new','p1',key,{previous:'old'}),orphan=valuationFixture('orphan','p1',['m','Otro recurso',CO,CON]),voided=valuationFixture('void','p1',['m','Anulado',CO,CON],{voided:true});
const relevant={id:AS,work_id:WA,contractor_id:CO,concept_id:CON,economic_terms:[term]};
const fixture=[first,second,orphan,voided];
const panelRows=C.valuationRows(costFixtureReports,[{...relevant,id:'other',work_id:'other-work'},relevant],fixture);
assert.deepEqual(panelRows.map(r=>[r.report.id,r.group.name,r.prior?.id,!!r.orphan,r.options.length]),[['p1','Bomba QA','new',false,1],['p1','Histórica','orphan',true,0],['p2','Bomba QA',undefined,false,1]]);
assert.equal(panelRows[0].options[0].total,100.31);
const fixedAssignment={id:AS,economic_terms:[{mode:'fixed',price:1000,valid_from:'2026-11-01'},{mode:'fixed',price:1500,valid_from:'2026-12-01'}]},fixedRows=[{id:'one',kind:'accrual',amount:400,valuation:{input:{assignment_id:AS,void:false},snapshot:{mode:'fixed'}}},{id:'two',kind:'accrual',amount:300,valuation:{input:{assignment_id:AS,previous_id:'one',void:false},snapshot:{mode:'fixed'}}}];
assert.deepEqual(C.fixedBalance(fixedAssignment,fixedRows,'2026-11-10'),{ceiling:1000,spent:300,remaining:700});assert.equal(C.fixedBalance(fixedAssignment,fixedRows,'2026-12-01','two').remaining,1500);assert.equal(C.preview({work_id:WA,report_date:'2026-11-10'},{key,quantity:null,unit:'h'},[{...fixedAssignment,work_id:WA,contractor_id:CO,concept_id:CON}])[0].error,'');
// A late UTC retirement belongs to the next civil date in Madrid, with summer and winter offsets.
for(const [retired,on,after] of [
 ['2026-07-01T22:30:00Z','2026-07-02','2026-07-03'],
 ['2026-11-11T23:30:00Z','2026-11-12','2026-11-13'],
 ['2026-11-12T00:30:00+01:00','2026-11-12','2026-11-13']
]){
 const assignment={id:AS,work_id:WA,contractor_id:CO,concept_id:CON,unlinked_at:retired,economic_terms:[{...term,valid_from:'2026-01-01'}]};
 assert.equal(C.preview({work_id:WA,report_date:on},{key,quantity:2.5,unit:'h'},[assignment])[0]?.total,100.31);
 assert.equal(C.preview({work_id:WA,report_date:after},{key,quantity:2.5,unit:'h'},[assignment]).length,0);
}
(async()=>{const db=new PGlite();try{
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
let saved=(await value({id:id(1),keyOverride:[key[0],key[1],key[2].toUpperCase(),key[3].toUpperCase()]})).rows[0].result;assert.deepEqual(saved.valuation.input.activity_key,key);assert.equal(Number(saved.amount),100.31);assert.equal(saved.valuation.snapshot.quantity,2.5);assert.equal(saved.activity_id,null);
assert.equal((await value({id:id(1)})).rows[0].result.id,id(1));assert.equal((await db.query("select count(*)::int n from elite_work_economic_entries")).rows[0].n,1);
await assert.rejects(value({id:id(1),covered:true}),/otra valoración/);
await assert.rejects(db.query("insert into elite_work_economic_entries(id,user_id,work_id,kind,amount,source_name,source_line,valuation) values($1,$2,$3,'accrual',0,'Partes valorados','fake',$4::jsonb)",[id(21),A,WA,JSON.stringify({input:{...saved.valuation.input,previous_id:''}})]),/Referencia económica/);await assert.rejects(value({id:id(2)}),/valoración cambió/);
await assert.rejects(db.query("update elite_work_economic_entries set amount=1 where id=$1",[id(1)]),/revisión/);await assert.rejects(db.query('delete from elite_work_economic_entries where id=$1',[id(1)]),/permission denied/);await assert.rejects(db.query('delete from elite_daily_reports where id=$1',[R]),/históricas/);
await db.query("update elite_daily_reports set activities=$2::jsonb,updated_at='2026-11-11T10:00:00Z' where id=$1",[R,JSON.stringify([qty(3)])]);
await assert.rejects(value({id:id(2),prev:id(1)}),/cambiaron/);
saved=(await value({id:id(2),prev:id(1),report:'2026-11-11T10:00:00Z'})).rows[0].result;assert.equal(Number(saved.amount),120.38);
let raw=(await db.query('select * from elite_work_economic_entries')).rows;assert.equal(C.active(raw).length,1);assert.equal(Number(C.active(raw)[0].amount),120.38);
// Later tariffs never rewrite a saved execution value.
await db.query("update elite_work_contractors set economic_terms=$2::jsonb,updated_at='2026-12-01T10:00:00Z' where id=$1",[AS,JSON.stringify([term,{...term,id:id(90),price:99,valid_from:'2026-12-01'}])]);
assert.equal(Number((await db.query('select amount from elite_work_economic_entries where id=$1',[id(2)])).rows[0].amount),120.38);
await db.query("insert into elite_work_economic_entries(id,user_id,work_id,activity_id,kind,amount,entry_date,source_name,source_line) values($1,$2,$3,'leaf','actual',300,'2026-11-10','Coste registrado','1')",[id(40),A,WA]);
await assert.rejects(value({id:id(30),prev:id(2),covered:true,report:'2026-11-11T10:00:00Z',assignment:'2026-12-01T10:00:00Z'}),/Selecciona el coste/);
await value({id:id(3),prev:id(2),covered:true,coveredBy:id(40),report:'2026-11-11T10:00:00Z',assignment:'2026-12-01T10:00:00Z'});raw=(await db.query('select * from elite_work_economic_entries')).rows;assert.equal(C.active(raw).filter(r=>r._derived).length,0,'Part valuations are never promoted to actual costs');assert.equal(Number(C.active(raw)[0].amount),300);await assert.rejects(db.query('update elite_work_economic_entries set amount=1 where id=$1',[id(40)]),/concilia/);
await assert.rejects(value({id:id(4),prev:id(3),cancel:true,report:'2026-11-11T10:00:00Z',assignment:'2026-12-01T10:00:00Z'}),/motivo/);
await value({id:id(4),prev:id(3),cancel:true,coveredBy:id(40),reason:'Anulación QA',report:'2026-11-11T10:00:00Z',assignment:'2026-12-01T10:00:00Z'});
assert.equal(C.active((await db.query('select * from elite_work_economic_entries')).rows).filter(r=>r._derived).length,0);
await value({id:id(5),prev:id(4),report:'2026-11-11T10:00:00Z',assignment:'2026-12-01T10:00:00Z'});
await db.query("update elite_daily_reports set activities=$2::jsonb,updated_at='2026-11-12T10:00:00Z' where id=$1",[R,JSON.stringify([{activity_id:null,activity_name:'Bomba QA',contractor_id:CO}])]);
await assert.rejects(value({id:id(6),prev:id(5),report:'2026-11-12T10:00:00Z',assignment:'2026-12-01T10:00:00Z'}),/Anula primero/);
await value({id:id(6),prev:id(5),cancel:true,reason:'Recurso corregido',report:'2026-11-12T10:00:00Z',assignment:'2026-12-01T10:00:00Z'});
// Closed contract: distribute explicit approved percentages across reports; never multiply resources.
const FAS=id(70),FT=id(71),FR1=id(72),FR2=id(73),FR3=id(74),fixedTerm={id:FT,mode:'fixed',unit:null,price:1000,valid_from:'2026-11-01',reference:'Contrato QA',note:'Precio cerrado aprobado'};
await db.query("insert into elite_work_contractors(id,user_id,work_id,contractor_id,concept_id,name,concept_name,economic_terms,updated_at) values($1,$2,$3,$4,$5,'Empresa QA','Contrato QA',$6::jsonb,'2026-11-01T10:00:00Z')",[FAS,A,WA,CO,CON,JSON.stringify([fixedTerm])]);
for(const [rid,label,day] of [[FR1,'Hito A','2026-11-10'],[FR2,'Hito B','2026-11-11'],[FR3,'Hito C','2026-11-20']])await db.query('insert into elite_daily_reports values($1,$2,$3,$4,$5::jsonb,$6)',[rid,A,WA,day,JSON.stringify([{...qty(null),activity_name:label}]),day+'T10:00:00Z']);
const fixedValue=async({operation,rid=FR1,label='Hito A',day='2026-11-10',percent=40,prev=null,cancel=false,reason='Hito aprobado QA',terms=FT,assignment='2026-11-01T10:00:00Z'})=>db.query('select public.tc_value_report_resource($1,$2,$3,$4::jsonb,$5,$6,$7,$8,false,null,$9,$10,$11) result',[operation,rid,FAS,JSON.stringify(['m',label,CO,CON]),day+'T10:00:00Z',assignment,terms,prev,cancel,reason,percent]);
await assert.rejects(fixedValue({operation:id(75),reason:''}),/porcentaje aprobado/);
await assert.rejects(fixedValue({operation:id(75),percent:null}),/porcentaje aprobado/);
await assert.rejects(fixedValue({operation:id(75),percent:100.001}),/porcentaje aprobado/);
const fa=(await fixedValue({operation:id(75)})).rows[0].result;assert.equal(Number(fa.amount),400);assert.equal(fa.valuation.snapshot.mode,'fixed');assert.equal(fa.valuation.snapshot.quantity,40);
assert.equal((await fixedValue({operation:id(75)})).rows[0].result.id,id(75),'Closed-price retries are idempotent');
await assert.rejects(fixedValue({operation:id(76),rid:FR2,label:'Hito B',day:'2026-11-11',percent:70}),/importe pactado/);
await fixedValue({operation:id(76),rid:FR2,label:'Hito B',day:'2026-11-11',percent:60});
await fixedValue({operation:id(77),prev:id(75),percent:30});assert.equal(Number((await db.query('select amount from elite_work_economic_entries where id=$1',[id(75)])).rows[0].amount),400,'Previous closed valuations remain unchanged');
await fixedValue({operation:id(78),rid:FR2,label:'Hito B',day:'2026-11-11',percent:null,prev:id(76),cancel:true,reason:'Hito anulado'});
await fixedValue({operation:id(79),rid:FR2,label:'Hito B',day:'2026-11-11',percent:70,prev:id(78)});
const FT2=id(80);await db.query("update elite_work_contractors set economic_terms=$2::jsonb,updated_at='2026-11-15T10:00:00Z' where id=$1",[FAS,JSON.stringify([fixedTerm,{...fixedTerm,id:FT2,price:1500,valid_from:'2026-11-15',note:'Adicional aprobado QA'}])]);
await fixedValue({operation:id(81),rid:FR3,label:'Hito C',day:'2026-11-20',percent:20,terms:FT2,assignment:'2026-11-15T10:00:00Z'});
assert.equal(Number((await db.query('select amount from elite_work_economic_entries where id=$1',[id(81)])).rows[0].amount),300,'New conditions value only the new approval');
assert.equal(C.active((await db.query('select * from elite_work_economic_entries')).rows).filter(r=>r._derived&&r.valuation.snapshot.mode==='fixed').reduce((n,r)=>n+Number(r.amount),0),1300);
await db.exec("set request.jwt.claim.sub='"+B+"'");assert.equal((await db.query('select * from elite_work_economic_entries')).rows.length,0);await assert.rejects(value({id:id(8)}),/no pertenece/);
await db.exec('reset role;set role anon');await assert.rejects(value({id:id(8)}),/permission denied/);await db.exec('reset role');
// All 23 existing snapshot tables include the added column; recovery keeps frozen values.
const present=new Set(['elite_works','elite_work_plans','elite_work_contractors','elite_daily_reports','elite_work_economic_entries']);
for(const [table] of V4.sources){if(present.has(table))continue;if(table==='tc_cost_forecast_snapshots'){await db.exec(fs.readFileSync('tc-cost-forecast-schema.sql','utf8'));continue}await db.exec('create table public."'+table+'"(id text,user_id uuid,work_id text,group_key text);alter table public."'+table+'" enable row level security;grant select on public."'+table+'" to authenticated;create policy owner on public."'+table+'" to authenticated using(auth.uid()=user_id);')}
const snapshot={format:'tu-controlas-structured-export',version:4,owner_id:A,counts:{},tables:{}};for(const [table] of V4.sources){const rows=(await db.query('select coalesce(jsonb_agg(to_jsonb(t)),\'[]\'::jsonb) items from public."'+table+'" t where user_id=$1',[A])).rows[0].items;snapshot.tables[table]=rows;snapshot.counts[table]=rows.length}
await db.query('delete from elite_works where id=$1',[WA]);await db.query('delete from elite_work_plans where user_id=$1',[A]);
await db.exec(fs.readFileSync('restore-empty-owner-v4-scoped.sql','utf8')+'\ngrant execute on function public.tc_restore_empty_owner_v4(jsonb) to authenticated;');await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"'");
const result=(await db.query('select public.tc_restore_empty_owner_v4($1::jsonb) result',[JSON.stringify(snapshot)])).rows[0].result;assert.equal(result.restored,true);
const restored=(await db.query('select to_jsonb(t) item from elite_work_economic_entries t order by id')).rows.map(r=>r.item),original=snapshot.tables.elite_work_economic_entries.sort((a,b)=>a.id.localeCompare(b.id));assert.deepEqual(JSON.parse(JSON.stringify(restored)),original);
await db.exec('reset role');assert.equal((await db.query('select name from elite_works where id=$1',[WB])).rows[0].name,'B');
// Existing Auth FKs use NO ACTION: the authorized purge removes owned works before Auth.
await db.query('delete from elite_works where id=$1',[WA]);
const archiveV3=structuredClone(snapshot);archiveV3.version=3;delete archiveV3.tables.tc_cost_forecast_snapshots;delete archiveV3.counts.tc_cost_forecast_snapshots;
await db.exec(fs.readFileSync('restore-empty-owner-v3-installed.sql','utf8')+'\ngrant execute on function public.tc_restore_empty_owner_v3(jsonb) to authenticated;');
await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");assert.equal((await db.query('select public.tc_restore_empty_owner_v3($1::jsonb) result',[JSON.stringify(archiveV3)])).rows[0].result.restored,true);
assert.deepEqual((await db.query('select to_jsonb(t) item from elite_work_economic_entries t order by id')).rows.map(r=>r.item),original);
await db.exec('reset role');await db.query('delete from elite_works where id=$1',[WA]);
const older=structuredClone(snapshot);older.tables.elite_work_economic_entries=older.tables.elite_work_economic_entries.filter(r=>r.kind!=='accrual').map(r=>{delete r.valuation;return r});older.counts.elite_work_economic_entries=older.tables.elite_work_economic_entries.length;
await db.exec("set role authenticated;set request.jwt.claim.sub='"+A+"';");await db.query('select public.tc_restore_empty_owner_v4($1::jsonb)',[JSON.stringify(older)]);assert((await db.query('select valuation from elite_work_economic_entries')).rows.every(r=>r.valuation===null));
await db.exec('reset role');await db.query('delete from elite_works where id=$1',[WA]);await db.query('delete from auth.users where id=$1',[A]);assert.equal((await db.query('select count(*)::int n from elite_work_economic_entries')).rows[0].n,0,'Valuation history must not block an authorized account erasure');assert.equal((await db.query('select count(*)::int n from auth.users where id=$1',[B])).rows[0].n,1);
console.log('PASS: grouped actual quantities × historical unit tariff, half-up rounding, idempotency, immutable revisions, void/covered reconciliation, stale sources, owner A/B/anon and frozen V4 recovery.');
}finally{await db.close()}})().catch(e=>{console.error(e);process.exit(1)});

