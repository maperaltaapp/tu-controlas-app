/* Fictional owners, real PostgreSQL semantics; no customer reads or writes. */
const assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',WA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',WB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
(async()=>{const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema elite_private;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create table elite_private.tc_restore_context_v3(txid bigint,backend_pid integer,user_id uuid);");
 await db.exec("create table elite_works(id uuid primary key,user_id uuid not null references auth.users(id),name text,updated_at timestamptz not null default now(),archived_at timestamptz,unique(id,user_id));create table elite_work_plans(work_id uuid primary key,user_id uuid not null,phases jsonb not null,baseline jsonb not null,baseline_at timestamptz,revision integer not null default 1,reference_versions jsonb default '[]');create table elite_work_economic_entries(id uuid primary key default gen_random_uuid(),user_id uuid not null default auth.uid(),work_id uuid not null,activity_id text,kind text,amount numeric check(amount>=0 and amount<=10000000000),entry_date date,valuation jsonb);");
 for(const table of ['elite_works','elite_work_plans','elite_work_economic_entries'])await db.exec(`alter table ${table} enable row level security;grant ${table==='elite_work_plans'?'select':'select,insert,update'} on ${table} to authenticated;create policy fixture_owner on ${table} to authenticated using(auth.uid()=user_id) with check(auth.uid()=user_id);`);
 await db.query('insert into auth.users values($1),($2)',[A,B]);await db.query("insert into elite_works(id,user_id,name) values($1,$2,'A'),($3,$4,'B')",[WA,A,WB,B]);
 for(const file of ['tc-cost-forecast-schema.sql','tc-indirect-k-schema.sql','forecast-activities.sql','cost-sheet.sql','cost-sheet-reference-context.sql'])await db.exec(fs.readFileSync(file,'utf8'));
 await db.exec(`set role authenticated;set request.jwt.claim.sub='${A}'`);
 const fixture=async(sql,params)=>{await db.exec('reset role');try{return await db.query(sql,params)}finally{await db.exec('set role authenticated')}};
 const uuid=async()=>(await db.query('select gen_random_uuid() id')).rows[0].id;
 const context=async work=>(await db.query('select tc_cost_sheet_context($1) data',[work])).rows[0].data;
 let clientRule=null;
 const save=async(input,{operation=null,work=WA,cut='2026-11-24',expected=null,marker=clientRule}={})=>{
  const canonical=expected||await context(work);
  const supplied=input.actual_mode==='records'&&marker!=null?{...canonical,tc_accrual_rule:marker}:canonical;
  return (await db.query('select tc_save_cost_sheet($1,$2,$3,$4,$5) data',[operation||await uuid(),work,cut,JSON.stringify(supplied),JSON.stringify(input)])).rows[0].data;
 };
 const input={rows:[{id:'custom-1',activity_id:null,name:'Obra completa',offer:90000,initial:94000,updated:99000}],actual_mode:'manual',manual_actual:63500,includes_indirect:{offer:false,initial:false,updated:false}};
 await assert.rejects(db.query('update elite_work_plans set revision=revision'),/permission denied/i,'Clients keep read-only planning privileges');
 const operation=await uuid(),before=await context(WA);const saved=await save(input,{operation,expected:before});
 assert.deepEqual(saved.worksheet_meta.totals,{offer:90000,initial:94000,updated:99000});assert.equal(saved.worksheet_meta.actual_cost,63500);assert.equal(saved.worksheet_meta.remaining_cost,35500);assert.equal(saved.worksheet_meta.sale_total,null);assert.equal(saved.total_cost,0,'Inert revision is not a forecast or expense');
 assert.equal((await save(input,{operation,expected:before})).id,saved.id,'Lost response retry is idempotent');
 await assert.rejects(save({...input,manual_actual:1},{operation}),/otros datos/);
 await assert.rejects(save(input,{expected:before}),/cambiaron/);
 await assert.rejects(save({...input,manual_actual:100000}),/menor/);
 await assert.rejects(save({...input,rows:[{...input.rows[0],updated:12.345}]}),/decimales/);
 await assert.rejects(save({...input,rows:[input.rows[0],input.rows[0]]}),/duplicadas/);
 await assert.rejects(save({...input,actual_mode:'records'}),/acumulado/);
 const zero=await save({...input,rows:[{...input.rows[0],offer:0,initial:0,updated:0}],manual_actual:0});assert.equal(zero.worksheet_meta.remaining_cost,0,'Explicit zero stays known');
 const partial=await save({...input,rows:[{...input.rows[0],offer:null,initial:0,updated:null}],manual_actual:null});
 assert.deepEqual(partial.worksheet_meta.totals,{offer:null,initial:0,updated:null});assert.equal(partial.worksheet_meta.remaining_cost,null);
 const partial2=await save({...input,rows:[{...input.rows[0],updated:null},{...input.rows[0],id:'custom-2',offer:1,initial:null,updated:1}],manual_actual:0});assert.equal(partial2.worksheet_meta.totals.updated,null,'Partial totals never masquerade as complete budgets');
 assert.equal((await db.query("select count(*)::int n from elite_work_economic_entries")).rows[0].n,0,'Manual AC is a checkpoint, not a new expense');
 const entry=async(kind,amount,date,valuation=null)=>(await db.query('insert into elite_work_economic_entries(work_id,kind,amount,entry_date,valuation) values($1,$2,$3,$4,$5) returning id',[WA,kind,amount,date,valuation])).rows[0].id;
 const sourceContext=await context(WA);await entry('contract',118000,'2026-11-01');await assert.rejects(save(input,{expected:sourceContext}),/cambiaron/);await entry('actual',60000,'2026-11-01');
 const previous=await entry('accrual',3500,'2026-11-20',{input:{void:false,covered:false,previous_id:null}});
 await entry('accrual',4500,'2026-11-25',{input:{void:false,covered:false,previous_id:previous}});
 await entry('accrual',50000,'2026-11-21',{input:{void:false,covered:true,covered_by:'source'}});
 await entry('accrual',2000,'2026-11-21',{input:{void:true,covered:false}});
 const records={...input,actual_mode:'records',manual_actual:null};
 const fromRecords=await save(records);assert.equal(fromRecords.worksheet_meta.actual_cost,63500,'Cut precedes replacement: prior valuation stays active; covered/void excluded');assert.equal(fromRecords.worksheet_meta.sale_total,118000);assert.equal((await save(records,{cut:'2026-11-25'})).worksheet_meta.actual_cost,64500);
 await db.query("insert into tc_cost_forecast_snapshots(work_id,snapshot_type,as_of,total_cost,forecast_revenue) values($1,'offer','2026-11-01',90000,118000)",[WA]);
 assert.equal((await db.query("select count(*)::int n from tc_cost_forecast_snapshots where snapshot_type='offer'")).rows[0].n,1,'Legacy types remain valid and unmodified');
 const phases=[{id:'p1',name:'Primera',start:'2026-11-01',end:'2026-11-10',weight:100}];
 await fixture('insert into elite_work_plans(work_id,user_id,phases,baseline,baseline_at) values($1,$2,$3,$3,now())',[WA,A,JSON.stringify(phases)]);
 await assert.rejects(save(input),/Gantt actual/);
 await fixture("update elite_work_plans set reference_versions=$2 where work_id=$1",[WA,JSON.stringify([{id:'planned-0',kind:'planned',version:0,status:'approved',scope:'Alcance original',approved_date:'2026-11-01',economic_id:null},{id:'planned-1',kind:'planned',version:1,status:'approved',scope:'Alcance posterior',approved_date:'2026-11-25',economic_id:null}])]);
 const ganttInput={...input,rows:[{...input.rows[0],id:'p1',activity_id:'p1'}]};const ganttSaved=await save(ganttInput);assert.equal(ganttSaved.worksheet_meta.planning.reference_scope,'Alcance original');assert.equal(ganttSaved.worksheet_meta.planning.reference_id,'planned-0');assert.equal((await save(ganttInput,{cut:'2026-11-25'})).worksheet_meta.planning.reference_scope,'Alcance posterior','Select the approved scope at the economic cut');
 await fixture('update elite_work_plans set reference_versions=null where work_id=$1',[WA]);assert.equal((await save(ganttInput)).worksheet_meta.planning.reference_scope,null,'Legacy NULL reference history remains usable without invented scope');
 const stale=await context(WA);await fixture("update elite_work_plans set revision=revision+1 where work_id=$1",[WA]);await assert.rejects(save(ganttInput,{expected:stale}),/cambiaron/);
 await assert.rejects(save({...ganttInput,rows:[{...ganttInput.rows[0],activity_id:'foreign'}]}),/Gantt actual/);
 await assert.rejects(save(ganttInput,{cut:'2100-01-01'}),/corte/);
 await assert.rejects(db.query('delete from tc_cost_forecast_snapshots where id=$1',[saved.id]),/permission denied/i);
 await assert.rejects(db.query('update tc_cost_forecast_snapshots set worksheet_meta=null where id=$1',[saved.id]),/permission denied/i);
 await assert.rejects(save(input,{work:WB}),/no disponible/);
 await db.exec(`set request.jwt.claim.sub='${B}'`);assert.equal((await db.query('select * from tc_cost_forecast_snapshots')).rows.length,0);await save(input,{work:WB});
 await db.exec('reset role');
 const archived=await db.query('select * from tc_cost_forecast_snapshots where id=$1',[ganttSaved.id]);await db.query('delete from tc_cost_forecast_snapshots where id=$1',[ganttSaved.id]);
 await db.query('insert into tc_cost_forecast_snapshots select * from jsonb_populate_record(null::tc_cost_forecast_snapshots,$1)',[JSON.stringify(archived.rows[0])]);assert.deepEqual((await db.query('select worksheet_meta from tc_cost_forecast_snapshots where id=$1',[ganttSaved.id])).rows[0].worksheet_meta,ganttSaved.worksheet_meta,'Trusted recovery preserves historical metadata after plan changes');
 console.log('Guard hash before:',(await db.query("select md5(prosrc) hash from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure")).rows[0].hash);
 // Only the disposable PostgreSQL fixture may receive the proposed guard patch.
 const guardBefore=(await db.query("select md5(prosrc) digest,proacl::text acl,prosecdef security_definer from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure")).rows[0];
 await db.exec(fs.readFileSync('supabase/migrations/20261210165942_beta_f10_registered_costs_invoice_cutoff_v2.sql','utf8'));
 clientRule='cutoff-v2';
 const guardAfter=(await db.query("select md5(prosrc) digest,proacl::text acl,prosecdef security_definer from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure")).rows[0];
 assert.equal(guardAfter.acl,guardBefore.acl);assert.equal(guardAfter.security_definer,guardBefore.security_definer);
 console.log('Guard hash after:',guardAfter.digest);
 const v2Guard=guardAfter;
 await db.exec(fs.readFileSync('supabase/migrations/20261213100000_cost_sheet_posted_actual_only.sql','utf8'));
 clientRule='cutoff-v3';
 const v3Guard=(await db.query("select md5(prosrc) digest,proacl::text acl,prosecdef security_definer from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure")).rows[0];
 assert.equal(v3Guard.acl,v2Guard.acl);assert.equal(v3Guard.security_definer,v2Guard.security_definer);console.log('Guard hash v3:',v3Guard.digest);

 await db.exec(`set role authenticated;set request.jwt.claim.sub='${A}'`);
 const WC='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
 await fixture("insert into elite_works(id,user_id,name) values($1,$2,'Corte ficticio')",[WC,A]);
 const posting=async(kind,amount,date,valuation=null)=> (await db.query(
  "insert into elite_work_economic_entries(work_id,activity_id,kind,amount,entry_date,valuation) values($1,'leaf',$2,$3,$4,$5) returning id",
  [WC,kind,amount,date,valuation])).rows[0].id;
 const invoice=await posting('actual',300,'2026-11-20');
 const company='Empresa QA',snapshot={company};
 const first=await posting('accrual',120.38,'2026-11-10',{input:{void:false,covered:true,covered_by:invoice},snapshot});
 const assumptionsFixture={...records,rows:[{id:'general',activity_id:null,name:'Previsión de prueba',offer:600,initial:800,updated:1000}]};
 const frozen=await save(assumptionsFixture,{work:WC,cut:'2026-11-15'});
 assert.equal(frozen.worksheet_meta.actual_cost,null,'A frozen records-mode worksheet excludes estimated Part costs under the new rule');
 await posting('accrual',49.62,'2026-11-12',{input:{void:false,covered:true,covered_by:invoice},snapshot});
 await posting('actual',25,'2026-11-21');
 const rows=(await db.query('select to_jsonb(e) item from elite_work_economic_entries e where work_id=$1 order by entry_date,id',[WC])).rows.map(r=>r.item);
 const C=require('./execution-costs.js'),S=require('./cost-sheet.js'),M=require('./economic-margin.js'),E=require('./economic-v1.js');
 const phase={id:'leaf',start:'2026-11-01',end:'2026-11-30',weight:100,observations:[{date:'2026-11-09',percent:50}]};
 const plan={phases:[phase],baseline:[phase],baseline_at:'2026-11-01'};
 const approved={snapshot_type:'baseline',as_of:'2026-11-01',total_cost:1000,activity_costs:[{activity_id:'leaf',amount:1000}]};
 const cutoverDay='2026-11-19',beforeCutover=await context(WC),versionedOperation=await uuid();
 await assert.rejects(save(assumptionsFixture,{operation:versionedOperation,work:WC,cut:cutoverDay,marker:null}),/Actualiza la app/,'An old tab cannot save the new registered-cost rule');
 await assert.rejects(save(assumptionsFixture,{operation:versionedOperation,work:WC,cut:cutoverDay,marker:'unknown'}),/Actualiza la app/);
 // An authenticated table insert must respect the same application compatibility rule.
 await assert.rejects(db.query(
  "insert into tc_cost_forecast_snapshots(id,work_id,snapshot_type,as_of,total_cost,worksheet_meta) values($1,$2,'worksheet',$3,0,$4)",
  [versionedOperation,WC,cutoverDay,JSON.stringify({input:assumptionsFixture,expected_context:beforeCutover})]
 ),/Actualiza la app/);
 assert.deepEqual(await context(WC),beforeCutover,'Rejected attempts create no worksheet');
 const versioned=await save(assumptionsFixture,{operation:versionedOperation,work:WC,cut:cutoverDay,expected:beforeCutover});
 assert.deepEqual(versioned.worksheet_meta.context,beforeCutover,'Transport marker never persists');
 const reread=await save(assumptionsFixture,{operation:versionedOperation,work:WC,cut:cutoverDay,expected:beforeCutover});
 assert.deepEqual(reread,versioned,'A verified duplicate request returns the same worksheet');
 assert.deepEqual(await save(assumptionsFixture,{operation:versionedOperation,work:WC,cut:cutoverDay,marker:null}),versioned,
  'An old retry for an already stored ID returns the confirmed worksheet without another write');
 const manualDuringCutover=await save({...assumptionsFixture,actual_mode:'manual',manual_actual:99},{work:WC,cut:cutoverDay,marker:null});
 assert.equal(manualDuringCutover.worksheet_meta.actual_cost,99,'Manual sheets remain independent of the rule');
 const outcomes=[];
 for(const [cut,wanted] of [['2026-11-09',null],['2026-11-10',null],['2026-11-19',null],['2026-11-20',300],['2026-11-21',325]]){
  const ledgerAt=C.activeAt(rows,cut);
  const browser=S.calculation(assumptionsFixture,rows,cut),server=(await save(assumptionsFixture,{work:WC,cut})).worksheet_meta;
  const finance=E.finance(plan,ledgerAt,cut),pmi=M.evm(plan,ledgerAt,cut,approved);
  outcomes.push({cut,wanted,sheet:browser.actual_cost,server:server.actual_cost,finance:finance.ac,pmi:pmi.ac,
   remaining:server.remaining_cost,expectedRemaining:wanted===null?null:1000-wanted,
   cpi:pmi.cpi,expectedCpi:wanted===null?null:500/wanted});
 }
 console.log(JSON.stringify(outcomes,null,2));
 const rereadFrozen=(await db.query('select worksheet_meta from tc_cost_forecast_snapshots where id=$1',[frozen.id])).rows[0].worksheet_meta;
 assert.deepEqual(rereadFrozen,frozen.worksheet_meta,'Reconciliation never overwrites a frozen worksheet');
 const mismatches=outcomes.filter(x=>[x.sheet,x.server,x.finance,x.pmi].some(a=>a!==x.wanted)||x.cpi!==x.expectedCpi||x.remaining!==x.expectedRemaining);
 assert.deepEqual(mismatches,[],'Only posted expenses contribute to the worksheet, cost curve and PMI; estimates remain out until an invoice is posted');
 assert.deepEqual([...C.actualTimeline(rows,'2026-11-21')],[['2026-11-20',300],['2026-11-21',25]]);
 const estimateTimeline=C.estimatedPartsTimeline(rows,'2026-11-21');
 assert.deepEqual([...estimateTimeline.get('Empresa QA')],[['2026-11-10',120.38],['2026-11-12',49.62],['2026-11-20',-170]],'Part estimates stay grouped by their company and disappear when the linked invoice is dated');
 // A work-level valuation may be linked to an invoice assigned to an activity.
 const WQ='cccccccc-1111-4ccc-8ccc-cccccccccccc';
 await fixture("insert into elite_works(id,user_id,name) values($1,$2,'Control de casos de conciliación')",[WQ,A]);
 const extra=async(activity,kind,amount,day,v=null)=> (await db.query('insert into elite_work_economic_entries(work_id,activity_id,kind,amount,entry_date,valuation) values($1,$2,$3,$4,$5,$6) returning id',[WQ,activity,kind,amount,day,v])).rows[0].id;
 const invoice2=await extra('leaf','actual',50,'2026-11-26');
 const workAccrual=await extra(null,'accrual',20,'2026-11-11',{input:{void:false,covered:true,covered_by:invoice2}});
 await extra('wrong','accrual',999,'2026-11-11',{input:{void:false,covered:true,covered_by:invoice2}});
 await extra(null,'accrual',444,'2026-11-11',{input:{void:false,covered:true,covered_by:'missing'}});
 const getRows=async()=> (await db.query('select to_jsonb(e) item from elite_work_economic_entries e where work_id=$1 order by entry_date,id',[WQ])).rows.map(r=>r.item);
 assert.equal((await save(assumptionsFixture,{work:WQ,cut:'2026-11-20'})).worksheet_meta.actual_cost,null,'A linked estimate is not registered actual cost');
 assert.equal(S.registeredActual(await getRows(),'2026-11-20'),null);
 assert.equal(S.registeredActual(await getRows(),'2026-11-26'),50);
 await extra(null,'accrual',0,'2026-11-11',{input:{void:true,covered:false,previous_id:workAccrual}});
 assert.equal((await save(assumptionsFixture,{work:WQ,cut:'2026-11-20'})).worksheet_meta.actual_cost,null);
 assert.equal(S.registeredActual(await getRows(),'2026-11-20'),null);
 assert.deepEqual([...C.actualTimeline(await getRows(),'2026-11-26')],[['2026-11-26',50]]);
 await assert.rejects(extra('leaf','actual',-25,'2026-11-27'),/check constraint/i,'Negative credit rows are not supported by the current ledger');
 await db.exec('reset role');
 await db.exec(fs.readFileSync('proposals/estimated-part-costs/rollback.sql','utf8'));
 const v2Restored=(await db.query("select md5(prosrc) digest,proacl::text acl,prosecdef security_definer from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure")).rows[0];
 assert.deepEqual(v2Restored,v2Guard,'The v3 rollback restores the exact cutoff-v2 function and permissions');
 await db.exec(fs.readFileSync('proposals/beta-f10-corte-factura/rollback.sql','utf8'));
 const restored=(await db.query("select md5(prosrc) digest,proacl::text acl,prosecdef security_definer from pg_proc where oid='elite_private.tc_check_cost_sheet()'::regprocedure")).rows[0];
 assert.deepEqual(restored,guardBefore,'Rollback restores the exact original guard and existing permissions');
 await db.exec(`set role authenticated;set request.jwt.claim.sub='${A}'`);
 const rollbackContext=await context(WC);
 await assert.rejects(save(assumptionsFixture,{work:WC,cut:cutoverDay,expected:rollbackContext}),/cambiaron/,'A new tab cannot save the new registered-cost rule to the old server');
 assert.deepEqual(await context(WC),rollbackContext,'Old server rejects the new marker without creating a row');
 assert.equal((await save(assumptionsFixture,{work:WC,cut:cutoverDay,marker:null})).worksheet_meta.actual_cost,null);
 console.log('PASS cutover: both mixed versions reject registered-cost writes; manual saves, canonical context, idempotency and rollback preserved.');
 assert.deepEqual((await db.query('select worksheet_meta from tc_cost_forecast_snapshots where id=$1',[frozen.id])).rows[0].worksheet_meta,frozen.worksheet_meta);

 await db.exec('set role anon');await assert.rejects(context(WA),/permission denied/i);await assert.rejects(save(input,{expected:before}),/permission denied/i);
 console.log('PASS: atomic immutable cost worksheet, null/zero, exact totals, AC checkpoint vs records, economic cut/revisions, idempotency, stale data and owner isolation');
 }finally{await db.close()}})().catch(e=>{console.error(e);process.exitCode=1});
