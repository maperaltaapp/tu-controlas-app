const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const C=require('./work-calendar');
const preview=require('./gantt-overlap-preview');
const sql=fs.readFileSync('gantt-working-calendar.sql','utf8');
const day=sql.match(/create or replace function elite_private\.work_day\(.*?\$\$;/s)?.[0];
assert(day,'Load production calendar rule, not a second fake implementation');
const date=n=>C.date(C.day('2026-12-07')+n);
const makeCalendar=(weekdays=[1,2,3,4,5],exceptions=[])=>({anchor:date(0),weekdays,exceptions});
const exception=(n,working)=>({date:date(n),working,name:'Excepción ficticia'});
const company=id=>({id,kind:'subcontractor'});
const companies=[company('shared'),{...company('known'),capacity:4},{id:'supply',kind:'supplier'},{...company('retired'),archived_at:'2026-12-01'}];
const row=(id,lo,hi,contractor_id='shared',extra={})=>({id,start:date(lo),end:date(hi),contractor_id,...extra});
const plan=(work_id,phases,working_calendar=makeCalendar(),extra={})=>({work_id,phases,working_calendar,...extra});
const slots=out=>out.map(x=>[x.activities.map(r=>r.work_id+'-'+r.id).join('/'),x.from,x.to]);

(async()=>{
 const db=new PGlite();
 try{
  await db.exec('create schema elite_private;'+day+fs.readFileSync('gantt-overlap-preview.sql','utf8'));
  const check=async (plans,target,proposed)=>{
   const args=[plans,companies,target].map((x,i)=>i===2?x:JSON.stringify(x));
   if(proposed)args.push(JSON.stringify(proposed));
   const asExpr=proposed?'tc_gantt_new_overlap_preview($1::jsonb,$2::jsonb,$3,$4::jsonb)':'tc_gantt_overlap_preview($1::jsonb,$2::jsonb,$3)';
   const actual=(await db.query('select elite_private.'+asExpr+' as issues',args)).rows[0].issues;
   const expected=proposed?preview.newlyIntroduced(plans,companies,target,proposed):preview.overlaps(plans,companies,target);
   assert.deepEqual(actual,expected);
   return actual;
  };
  assert.deepEqual(slots(await check([plan('a',[row('one',2,4),row('two',3,5)])],'a')),[['a-one/a-two',date(3),date(4)]]);
  assert.deepEqual(slots(await check([plan('a',[row('one',2,4)]),plan('b',[row('two',4,6)])],'a')),[['a-one/b-two',date(4),date(4)]]);
  assert.deepEqual(await check([plan('a',[row('one',1,3)]),plan('b',[row('two',4,6)])],'a'),[]);
  assert.deepEqual(await check([plan('a',[row('one',4,5)]),plan('b',[row('two',5,7)])],'a'),[]);
  assert.deepEqual(await check([plan('a',[row('one',4,5)],makeCalendar([1,2,3,4,5],[exception(5,true)])),plan('b',[row('two',5,7)])],'a'),[]);
  assert.deepEqual(slots(await check([plan('a',[row('one',4,7)],makeCalendar([1,2,3,4,5],[exception(5,true)])),plan('b',[row('two',4,7)],null)],'a')),
   [['a-one/b-two',date(4),date(5)],['a-one/b-two',date(7),date(7)]]);
  assert.deepEqual(slots(await check([plan('a',[row('one',0,4),row('two',1,4)],makeCalendar([1,2,3,4,5],[exception(2,false)]))],'a')),
   [['a-one/a-two',date(1),date(1)],['a-one/a-two',date(3),date(4)]]);
  for(const id of ['supply','retired','missing']){
   assert.deepEqual(await check([plan('a',[row('one',0,4,id),row('two',0,4,id)])],'a'),[]);
  }
  assert.equal((await check([plan('a',[row('one',0,4,'known'),row('two',0,4,'known')])],'a')).length,1);
  assert.deepEqual(await check([plan('a',[row('one',0,4),row('group',0,4,'shared',{is_group:true}),row('parent',0,4),row('child',0,4,'',{parent_id:'parent'})]),plan('b',[row('two',0,4)],undefined,{archived_at:'2026-12-01'})],'a'),[]);
  const a=plan('a',[row('one',0,4),row('two',0,4)]),b=plan('b',[row('remote',2,7)]);
  assert.deepEqual(await check([a,b],'a',{...a,phases:a.phases.toReversed().map(x=>({...x,name:'Renombrado'}))}),[]);
  assert.deepEqual(await check([a,b],'a',plan('a',[row('one',0,4)])),[]);
  assert.equal((await check([a,b],'a',plan('a',[row('one',0,4),row('two',0,4),row('three',3,4)]))).length,3);
  assert.equal((await check([a,b],'a',plan('a',[row('one',0,4),row('two',1,4)]))).length,2);
  assert.deepEqual(await check([b], 'a', a).then(o=>o.length),3);
  const review=async(plans,proposal,accepted)=>(
   await db.query('select elite_private.tc_gantt_overlap_review($1::jsonb,$2::jsonb,$3,$4::jsonb,$5::jsonb) as decision',
    [JSON.stringify(plans),JSON.stringify(companies),'a',JSON.stringify(proposal),accepted===null?null:JSON.stringify(accepted)])
  ).rows[0].decision;
  const before=plan('a',[row('one',0,4)]);
  const proposed=plan('a',[row('one',0,4),row('two',1,4)]);
  const first=await review([before],proposed,null);
  assert.equal(first.allowed,false);assert.equal(first.issues.length,1);
  assert.equal((await review([before],proposed,first.issues)).allowed,true);
  const detected=await review([before,b],proposed,first.issues);
  assert.equal(detected.allowed,false,'A newly overlapping activity invalidates earlier acceptance');
  assert.equal(detected.issues.length,2);
  assert.equal((await review([before,b],proposed,detected.issues)).allowed,true);
  assert.equal((await review([before,b],before,[])).allowed,true,'Unchanged overlaps do not block unrelated saves');

  let seed=127;
  const rand=n=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)%n);
  for(let trial=0;trial<54;trial++){
   const ps=['a','b','c'].map(w=>plan(w,Array.from({length:6},(_,i)=>{
    const start=rand(13);
    return row(String(i),start,start+rand(8),companies[rand(companies.length)].id);
   }),trial%6===0?null:makeCalendar([1,2,3,4,5],[exception(rand(10),!!rand(2))]),{archived:w==='c'&&trial%5===0}));
   const copy=structuredClone(ps[0]);
   copy.phases[0].end=date(21);
   await check(ps,'a');await check(ps,'a',copy);
  }
  console.log('PASS: Gantt overlap JS/SQL parity, accepted baseline delta, same/cross work, inclusive weekdays, exceptions, archive, supply company, parent rows and no capacity inference; 108 generated comparisons.');
 }finally{await db.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
