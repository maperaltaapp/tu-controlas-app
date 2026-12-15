'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {PGlite}=require('@electric-sql/pglite'),{webcrypto}=require('node:crypto');
if(!globalThis.crypto)globalThis.crypto=webcrypto;
const V4=require('../client-backup-v4.js'),V5=require('../certification-backup-v5-draft.js');
const {build,inspectWork}=require('./reconciliation-backup-v6-lab.cjs');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',
 W='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',S='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 R='cccccccc-cccc-4ccc-8ccc-cccccccccccc',R2='dddddddd-dddd-4ddd-8ddd-dddddddddddd',
 J='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',K='ffffffff-ffff-4fff-8fff-ffffffffffff',
 at='2026-12-15T07:50:00Z',RT='tc_cost_reconciliations',AT='tc_cost_reconciliation_adjustments';
const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
(async()=>{
 const db=new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
  create schema auth;create schema elite_private;create table auth.users(id uuid primary key);
  create function auth.uid() returns uuid language sql stable as $$
   select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
  grant usage on schema auth to authenticated;
  create table public.elite_works(id uuid primary key,user_id uuid not null references auth.users(id),name text,unique(id,user_id));
  alter table public.elite_works enable row level security;
  create policy owning_work on public.elite_works to authenticated using(user_id=auth.uid()) with check(user_id=auth.uid());
  grant select,insert,delete on public.elite_works to authenticated;
  ${V5.sources.filter(([t])=>t!=='elite_works').map(([t,k])=>
    'create table public.'+t+'(user_id uuid,'+(k==='user_id'?'':k==='user_id,group_key'?'group_key text,':'id uuid,work_id uuid,')+
    (t==='elite_works'?'name text,':'')+'placeholder text);grant select on public.'+t+' to authenticated;').join('')}
  `);
  const v5=read('drafts/certificado-copia-v5-prototipo.sql').split('create function public.tc_restore_empty_owner_v5')[0];
  await db.exec(v5+'commit;');
  await db.exec(read('supabase/migrations/20261214163539_cost_reconciliation_history.sql'));
  await db.exec(read('drafts/reconciliation-backup-v6-lab.sql'));
  await db.exec(`create table elite_private.tc_restore_context_v3(txid bigint,backend_pid integer,user_id uuid);
   alter table public.elite_work_plans add column reference_versions jsonb;
   alter table public.elite_holiday_calendars add column revision integer;`);
  await db.exec(require('./build-reconciliation-work-restore-v6-lab.cjs'));
  const integrated=`select elite_private.tc_recover_work_transaction_v6_lab($1,$2::jsonb,'[]','[]') n`;

  const rSql='select elite_private.tc_restore_reconciliation_rows_v6_lab($1,$2::jsonb,$3::jsonb) n';
  const exportSql='select elite_private.tc_export_reconciliation_backup_v6_lab() doc';
  await db.query('insert into auth.users values($1),($2)',[A,B]);
  await db.query('insert into public.elite_works values($1,$2,\'Obra A\'),($3,$4,\'Obra B\')',[W,A,S,B]);
  const EMPTY='12345678-4321-4321-8321-000000000001';
  await db.query('insert into public.elite_works values($1,$2,\'Otra obra de B\')',[EMPTY,B]);
  const as=async(u)=>db.exec(`reset role;set request.jwt.claim.sub='${u}';set role authenticated`);
  await as(A);
  await assert.rejects(db.query(exportSql),/permission denied/);
  await db.exec('reset role;grant usage on schema elite_private to authenticated;grant execute on function elite_private.tc_export_reconciliation_backup_v6_lab(),elite_private.tc_restore_reconciliation_rows_v6_lab(uuid,jsonb,jsonb) to authenticated;');
  const rec=async(id,work)=>db.query('insert into public.tc_cost_reconciliations(id,work_id,as_of,source_fingerprint,source_name,comparison,created_at) values($1,$2,$3,$4,$5,$6,$7)',
   [id,work,'2026-12-15','a'.repeat(64),'obra.csv',JSON.stringify([{label:'Fila uno',source_values:{actual:null}}]),at]);
  await as(B);await rec(R2,S);const beforeB=(await db.query(exportSql)).rows[0].doc;
  await as(A);await rec(R,W);
  for(const [id,rev,prev,old,cur] of [[J,1,null,null,45],[K,2,J,45,null]]){
   await db.query('insert into public.tc_cost_reconciliation_adjustments(id,work_id,reconciliation_id,line_index,field_key,revision,previous_adjustment_id,previous_value,adjusted_value,justification,source_reference,created_at) values($1,$2,$3,0,\'actual\',$4,$5,$6::jsonb,$7::jsonb,\'Factura revisada\',\'Fila 1\',$8)',
    [id,W,R,rev,prev,JSON.stringify(old),JSON.stringify(cur),at]);
  }
  const payload=(await db.query(exportSql)).rows[0].doc,snap=(await build(payload,A)).snapshot;
  assert.equal(snap.tables[RT][0].id,R);assert.equal(snap.tables[AT].length,2);
  assert(!JSON.stringify(snap).includes(R2),'account B absent from export');
  const work=await inspectWork(snap,A,W),reverse=[...work.adjustments].reverse();
  assert.equal(work.history,'included');assert.equal(work.reconciliations.length,1);assert.equal(reverse[0].revision,2);
  await assert.rejects(inspectWork(snap,B,W),/otra cuenta/i);
  const tampered=structuredClone(snap);tampered.tables[AT][0].justification='Otra';
  await assert.rejects(inspectWork(tampered,A,W),/integridad/i);
  const base=(await db.query('select public.tc_export_owner_v5() doc')).rows[0].doc;
  const oldV5=(await V5.build({userId:A,read:async()=>base})).snapshot;
  const {[V5.sources.at(-1)[0]]:_,...v4tables}=base.tables,{[V5.sources.at(-1)[0]]:__,...v4counts}=base.counts;
  const oldV4=(await V4.build({userId:A,read:async()=>({...base,version:4,tables:v4tables,counts:v4counts})})).snapshot;
  assert.deepEqual(await inspectWork(oldV4,A,W),{version:4,history:'not_in_format'});
  assert.deepEqual(await inspectWork(oldV5,A,W),{version:5,history:'not_in_format'});
  const args=(rs=work.reconciliations,ad=reverse,w=W)=>[w,JSON.stringify(rs),JSON.stringify(ad)];
  await assert.rejects(db.query(rSql,args()),/No se sobrescribe/);
  await as(B);await assert.rejects(db.query(rSql,args()),/no pertenece/);
  await assert.rejects(db.query(rSql,args(undefined,undefined,EMPTY)),/ajena/);
  await as(A);await db.query('delete from public.elite_works where id=$1',[W]);
  const recreate=()=>db.query("insert into public.elite_works values($1,$2,'Obra A')",[W,A]);
  await db.exec('begin');await recreate();
  await assert.rejects(db.query(rSql,args(undefined,[reverse[0]])),/historial cambió/);
  await db.exec('rollback');
  assert.equal((await db.query('select id from public.elite_works where id=$1',[W])).rows.length,0);
  assert.equal((await db.query('select id from public.tc_cost_reconciliations where id=$1',[R])).rows.length,0);
  await db.exec('begin');await recreate();
  assert.equal((await db.query(rSql,args())).rows[0].n,3);
  await db.exec('commit');
  const after=(await db.query(exportSql)).rows[0].doc;
  assert.deepEqual(after.tables[RT],payload.tables[RT]);assert.deepEqual(after.tables[AT],payload.tables[AT]);
  await as(B);const afterB=(await db.query(exportSql)).rows[0].doc;
  assert.deepEqual(afterB.tables,beforeB.tables);
  const names=['elite_works','elite_tasks','elite_work_plans','elite_plan_versions','elite_plan_exceptions',
   'elite_work_checklist_items','elite_daily_reports','elite_incidents','elite_contract_plan_versions','elite_contract_plan_drafts',
   'elite_work_contractors','elite_work_economic_entries','tc_cost_forecast_snapshots','elite_history'];
  const selected={...Object.fromEntries(names.map(name=>[name,[]])),elite_works:payload.tables.elite_works};
  await as(A);await db.query('delete from public.elite_works where id=$1',[W]);await db.exec('reset role');
  const scope={...selected,[RT]:work.reconciliations,[AT]:reverse};
  await assert.rejects(db.query(integrated,[W,JSON.stringify({...selected,[RT]:work.reconciliations})]),/dos tablas/);
  await assert.rejects(db.query(integrated,[W,JSON.stringify({...scope,[AT]:[reverse[0]]})]),/historial cambió/);
  assert.equal((await db.query('select id from public.elite_works where id=$1',[W])).rows.length,0);
  assert.equal((await db.query(integrated,[W,JSON.stringify(scope)])).rows[0].n,4);
  const extended=(await db.query(exportSql)).rows[0].doc;
  assert.deepEqual(extended.tables[RT],payload.tables[RT]);assert.deepEqual(extended.tables[AT],payload.tables[AT]);
  await as(A);await db.query('delete from public.elite_works where id=$1',[W]);await db.exec('reset role');
  assert.equal((await db.query(integrated,[W,JSON.stringify(selected)])).rows[0].n,1);
  assert.equal((await db.query(exportSql)).rows[0].doc.tables[RT].length,0);
  await as(B);assert.deepEqual((await db.query(exportSql)).rows[0].doc.tables,beforeB.tables);
  console.log('PASS: existing individual-work transaction extended; V4-style envelope, V6 count, exact data, incomplete envelope and invalid revision rollback.');
  console.log('PASS: V4/V5 verification and V6 same-owner round trip, JSON null, original order-independent revisions, unmodified timestamps and justifications, atomic rollback, no overwriting, separate account unchanged.');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
