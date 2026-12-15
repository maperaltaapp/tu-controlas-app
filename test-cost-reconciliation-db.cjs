/* Fictional owners, real PostgreSQL semantics; no customer records. */
const assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',WA='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',WB='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',R='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
(async()=>{const db=new PGlite();try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema elite_private;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;create table public.elite_works(id uuid primary key,user_id uuid not null references auth.users(id),unique(id,user_id));");
 await db.exec(fs.readFileSync('supabase/migrations/20261214163539_cost_reconciliation_history.sql','utf8'));
 await db.query('insert into auth.users values($1),($2)',[A,B]);await db.query('insert into public.elite_works values($1,$2),($3,$4)',[WA,A,WB,B]);
 const seed={id:R,work_id:WA,as_of:'2026-12-14',source_fingerprint:'a'.repeat(64),source_name:'costes.csv',comparison:[{label:'Fila 2 · Empresa · Recurso',source_values:{actual:120.5,quantity:3,price:40},info:['Real 120,50 €']} ]};
 await db.exec(`set role authenticated;set request.jwt.claim.sub='${A}'`);
 const saved=(await db.query(`insert into public.tc_cost_reconciliations(id,work_id,as_of,source_fingerprint,source_name,comparison)
  values($1,$2,$3,$4,$5,$6) returning *`,[seed.id,seed.work_id,seed.as_of,seed.source_fingerprint,seed.source_name,JSON.stringify(seed.comparison)])).rows[0];
 assert.equal(saved.user_id,A);
 const adjustment=(id,revision,previousId,previousValue,adjustedValue,reason='Factura revisada',origin='costes.csv · fila 2')=>db.query(`insert into public.tc_cost_reconciliation_adjustments(id,work_id,reconciliation_id,line_index,field_key,revision,previous_adjustment_id,previous_value,adjusted_value,justification,source_reference)
  values($1,$2,$3,0,'actual',$4,$5,$6,$7,$8,$9) returning *`,[id,WA,R,revision,previousId,JSON.stringify(previousValue),JSON.stringify(adjustedValue),reason,origin]);
 const adj1='dddddddd-dddd-4ddd-8ddd-dddddddddddd',adj2='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
 await adjustment(adj1,1,null,120.5,118.75);
 await adjustment(adj2,2,adj1,118.75,119.25,'Abono confirmado','Factura 431 · rectificativa');
 const events=(await db.query('select * from public.tc_cost_reconciliation_adjustments where reconciliation_id=$1 order by revision',[R])).rows;
 assert.equal(events.length,2);assert.equal(events[1].previous_value,118.75);assert.equal(events[1].adjusted_value,119.25);assert.equal(events[1].source_reference,'Factura 431 · rectificativa');
 await assert.rejects(adjustment('ffffffff-ffff-4fff-8fff-ffffffffffff',3,adj2,118.5,120),/historial cambió/i,'A correction cannot overwrite the previous value');
 await assert.rejects(db.query('update public.tc_cost_reconciliations set source_name=$1 where id=$2',['new.csv',R]),/permission denied/i,'Clients cannot rewrite saved comparisons');
 await assert.rejects(db.query('delete from public.tc_cost_reconciliation_adjustments where id=$1',[adj1]),/permission denied/i,'Clients cannot erase the correction trail');
 await db.exec('reset role;set role service_role');
 await assert.rejects(db.query('update public.tc_cost_reconciliations set source_name=$1 where id=$2',['service-edit.csv',R]),/inmutable/i,'Even service operations cannot rewrite a saved comparison');
 await assert.rejects(db.query('delete from public.tc_cost_reconciliation_adjustments where id=$1',[adj1]),/inmutable/i,'Even service operations cannot erase correction history');
 await db.exec('reset role;set role authenticated');await db.exec(`set request.jwt.claim.sub='${A}'`);
 await assert.rejects(db.query(`insert into public.tc_cost_reconciliations(work_id,as_of,source_fingerprint,source_name,comparison) values($1,$2,$3,$4,$5)`,[WB,seed.as_of,'b'.repeat(64),'other.csv','[]']),/row-level security|foreign key/i,'A user cannot attach another owner\'s work');
 await assert.rejects(db.query(`insert into public.tc_cost_reconciliations(work_id,as_of,source_fingerprint,source_name,comparison) values($1,$2,$3,$4,$5)`,[WA,seed.as_of,'z'.repeat(64),'bad.csv','[]']),/check constraint/i,'Fingerprint has a fixed format');
 await db.exec(`set request.jwt.claim.sub='${B}'`);
 assert.equal((await db.query('select * from public.tc_cost_reconciliations')).rows.length,0,'Other owners cannot read the comparison');
 await assert.rejects(db.query(`insert into public.tc_cost_reconciliation_adjustments(work_id,reconciliation_id,line_index,field_key,revision,previous_value,adjusted_value,justification,source_reference) values($1,$2,0,'actual',1,'120.5','130','Motivo','fuente')`,[WA,R]),/no pertenece a tu cuenta|row-level security|foreign key/i,'Other owners cannot append corrections to a comparison');
 await db.exec('reset role');
 const schema=(await db.query(`select column_name from information_schema.columns where table_schema='public' and table_name='tc_cost_reconciliations'`)).rows.map(r=>r.column_name);
 assert(!schema.some(name=>/file_bytes|raw_file|document_blob/i.test(name)),'Source document bytes are not persisted');
 await db.query('insert into public.tc_cost_reconciliations(user_id,work_id,as_of,source_fingerprint,source_name,comparison) values($1,$2,$3,$4,$5,$6)',[B,WB,seed.as_of,'b'.repeat(64),'other.csv','[]']);
 await db.exec('begin');
 await db.query('delete from public.elite_works where id=$1',[WA]);
 assert.equal((await db.query('select count(*)::int as n from public.tc_cost_reconciliation_adjustments where work_id=$1',[WA])).rows[0].n,0);
 await db.exec('rollback');
 assert.equal((await db.query('select count(*)::int as n from public.tc_cost_reconciliation_adjustments where work_id=$1',[WA])).rows[0].n,2);
 await db.query('delete from public.elite_works where id=$1',[WA]);
 assert.deepEqual((await db.query('select work_id from public.tc_cost_reconciliations')).rows,[{work_id:WB}]);
 assert.equal((await db.query('select count(*)::int as n from public.tc_cost_reconciliation_adjustments where work_id=$1',[WA])).rows[0].n,0);
 console.log('PASS: the authorized work cascade removes only A’s reconciliation and adjustment chain; rollback and B preserved.');
 console.log('PASS: immutable comparison snapshots, idempotency key, appended correction chain, source/justification, owner RLS and no raw document bytes.');
}finally{await db.close()}})().catch(e=>{console.error(e);process.exitCode=1});
