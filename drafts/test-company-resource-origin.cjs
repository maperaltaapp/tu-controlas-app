const assert=require('node:assert/strict'),fs=require('node:fs'),crypto=require('node:crypto'),{PGlite}=require('@electric-sql/pglite');
const history=require('../company-catalog.js').companyConditionHistory;
(async()=>{
 const real=process.env.TC_RESOURCE_QA_POSTGRES;
 const pg=real?require(process.env.TC_RESOURCE_QA_PG_MODULE):null;
 if(real&&!/^postgresql:\/\/127\.0\.0\.1:\d+\/postgres$/.test(real))throw Error('Use an isolated local PostgreSQL server.');
 const connect=async()=>{const c=new pg.Client({connectionString:real,user:process.env.USER});await c.connect();return Object.assign(c,{exec:c.query.bind(c),close:c.end.bind(c)});};
 const db=real?await connect():new PGlite();
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
  create schema auth;create table auth.users(id uuid primary key,email text);
  create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
  grant usage on schema auth to authenticated;grant execute on function auth.uid() to authenticated;`);
  for(const file of ['tasks-schema.sql','native-schema.sql','subcontractor-controls.sql','planning-schema.sql','followup-schema.sql','registry-schema.sql','company-catalog.sql','company-resource-assignments.sql','work-assignment-unlink.sql','incidents-schema.sql','company-incidents.sql','incident-activities.sql','resource-activity-links.sql','company-contract-terms.sql','drafts/company-resource-origin.sql'])await db.exec(fs.readFileSync(file,'utf8'));
  // The newer fixed-price migration keeps this validator on the exact same trigger.
  const deployedTerms=fs.readFileSync('fixed-price-activity-split.sql','utf8');
  await db.exec(deployedTerms.slice(deployedTerms.indexOf('create or replace function elite_private.tc_check_assignment_terms()'),
    deployedTerms.indexOf('revoke all on function elite_private.tc_check_assignment_terms()')));
  const fingerprints=async()=>(await db.query("select proname,md5(prosrc) h from pg_proc where proname in ('tc_check_company_catalog','tc_check_assigned_concept','tc_check_assignment_terms') order by proname")).rows;
  const before=await fingerprints();
  assert.equal(before.find(x=>x.proname==='tc_check_assignment_terms').h,'d2ea55b786088337ed9607a8990929d6');
  const [owner,other]=[crypto.randomUUID(),crypto.randomUUID()];
  await db.query("insert into auth.users values($1,'a@example.invalid'),($2,'b@example.invalid')",[owner,other]);
  const as=async id=>{await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[id]);};
  const one=async(s,args)=> (await db.query(s,args)).rows[0];
  await as(owner);
  const a=await one("insert into elite_works(name) values('Obra A') returning *"),b=await one("insert into elite_works(name) values('Obra B') returning *");
  const company=await one("insert into elite_contractors(name,kind,capacity) values('Empresa QA','subcontractor',1) returning *");
  const old={id:crypto.randomUUID(),mode:'fixed',unit:'contrato',price:1200,valid_from:'2026-03-01',reference:'GEN',note:'Contrato general anterior'};
  const term={id:crypto.randomUUID(),mode:'unit',unit:'h',price:85.025,valid_from:'2026-06-02',reference:'REC',note:'Tarifa de bombeo'};
  const general=(w,terms)=>one("insert into elite_work_contractors(work_id,contractor_id,name,kind,economic_terms) values($1,$2,'Empresa QA','subcontractor',$3) returning *,updated_at::text stamp",[w,company.id,terms?JSON.stringify(terms):null]);
  const src=await general(a.id,[old]),dest=await general(b.id);
  const resource={name:'Bomba eléctrica',kind:'machine',unit:'h'};
  const write=(w,g,res,t)=>one('select tc_save_contract_resource($1,$2,$3,$4,$5) result',[w,g.id,g.stamp,JSON.stringify(res),JSON.stringify(t)]);
  await assert.rejects(write(a.id,src,resource,{...term,price:-1}),/no válido/);
  assert.deepEqual((await one('select catalog from elite_contractors where id=$1',[company.id])).catalog??[],[],'Failed revision leaves no catalog entry');
  const {result:saved}=await write(a.id,src,resource,term),id=saved.assignment.concept_id;
  assert.equal(saved.company.catalog.length,1);assert.equal(saved.company.catalog[0].id,id);assert.deepEqual(saved.assignment.economic_terms,[term]);
  assert.deepEqual((await write(a.id,src,resource,term)).result,saved,'An identical retry neither duplicates nor overwrites');
  const rows=(await db.query('select * from elite_work_contractors order by id')).rows;
  assert.deepEqual(rows.find(r=>r.id===src.id).economic_terms,[old]);
  assert.equal(rows.find(r=>r.id===dest.id).economic_terms,null,'No tariff carried to the second work');
  assert.equal(rows.find(r=>r.id===dest.id).contractor_id,saved.company.id,'Second work can read the same active catalog');
  assert.deepEqual(history(rows,[a,b],company.id,owner).map(x=>[x.work,x.resource,x.date]),[['Obra A','Bomba eléctrica','2026-06-02'],['Obra A','Contrato','2026-03-01']]);
  const distinct={...term,id:crypto.randomUUID(),price:95.1};
  const {result:second}=await write(b.id,dest,{...resource,name:'BOMBA ELECTRICA'},distinct);
  assert.equal(second.assignment.concept_id,id);assert.equal(second.company.catalog.length,1);assert.equal(second.assignment.economic_terms[0].price,95.1);
  if(real){
   const peer=await connect();
   try{
    await peer.exec('set role authenticated');
    await peer.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
    const distinctResource={name:'Cuadrilla QA',kind:'labor',unit:'jornal'},distinctTerm={...term,id:crypto.randomUUID(),unit:'jornal'};
    await db.exec('begin');
    const pending=await write(a.id,src,distinctResource,distinctTerm);
    let completed=false;
    const retry=peer.query('select tc_save_contract_resource($1,$2,$3,$4,$5) result',[a.id,src.id,src.stamp,JSON.stringify(distinctResource),JSON.stringify(distinctTerm)]).finally(()=>{completed=true});
    await new Promise(resolve=>setTimeout(resolve,150));
    assert.equal(completed,false,'The catalog lock makes the simultaneous save wait');
    await db.exec('commit');
    assert.deepEqual((await retry).rows[0],pending,'Concurrent retries return one identical save');
    assert.equal((await one('select count(*)::int n from elite_work_contractors where concept_id=$1',[pending.result.assignment.concept_id])).n,1);
   }finally{await db.exec('rollback');await peer.close()}
  }
  await as(other);
  assert.equal((await db.query('select * from elite_contractors')).rows.length,0);
  assert.equal((await db.query('select * from elite_work_contractors')).rows.length,0);
  await as(owner);
  const business=async()=>({rows:(await db.query('select * from elite_work_contractors order by id')).rows,catalog:(await db.query('select id,catalog from elite_contractors order by id')).rows});
  const retained=await business();
  await db.exec('reset role');await db.exec(fs.readFileSync('drafts/company-resource-origin-rollback.sql','utf8'));
  assert.equal((await db.query("select to_regprocedure('public.tc_save_contract_resource(uuid,uuid,timestamptz,jsonb,jsonb)') is null absent")).rows[0].absent,true);
  assert.deepEqual(await fingerprints(),before,'Rollback does not touch the installed functions');
  await as(owner);assert.deepEqual(await business(),retained,'Rollback retains catalog and contract history');
  console.log('PASS migration rollback preserves exact stored records and all previous validators.');
  if(real)console.log('PASS on real PostgreSQL: two independent connections and verified concurrent retry.');
  console.log('PASS atomic resource and tariff, historical contract preserved, precise retry, reuse in another work without copying its price, private data.');
 }finally{await db.close()}
})().catch(err=>{console.error(err.message,err.stack);process.exitCode=1;});
