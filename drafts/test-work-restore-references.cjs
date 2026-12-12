/* Business-reference checks in disposable PGlite, no database account access. */
'use strict';
const fs=require('node:fs'),assert=require('node:assert/strict'),{PGlite}=require('@electric-sql/pglite');
const make=()=>{
 const link={report_id:'report',assignment_id:'assignment',terms_id:'tarifa',covered_by:'factura',covered:true,previous_id:null,activity_key:['q','Trabajo',null,'concepto']};
 return {
  elite_work_plans:[{phases:[{id:'actual',task_id:'tarea'}]}],
  elite_plan_versions:[{snapshot:{phases:[{id:'retirada'}]}}],
  elite_tasks:[{id:'tarea'}],
  elite_daily_reports:[{id:'report',activities:[{activity_id:'retirada',progress_pct:null}]}],
  elite_incidents:[{id:'incident',report_id:'report'}],
  elite_work_contractors:[{id:'assignment',economic_terms:[{id:'tarifa',price:73.125}]}],
  elite_work_economic_entries:[{id:'factura',kind:'actual',valuation:null},
   {id:'valor-original',kind:'accrual',valuation:{input:link}},
   {id:'valor-revisado',kind:'accrual',valuation:{input:{...link,previous_id:'valor-original'}}}]
 };
};
(async()=>{
 const db=new PGlite();
 try{
  await db.exec('create role anon;create role authenticated;create schema elite_private;');
  await db.exec(fs.readFileSync('drafts/work-restore-reference-lab.sql','utf8'));
  const check=data=>db.query('select elite_private.tc_check_work_restore_references_lab($1)',[JSON.stringify(data)]);
  await check(make());
  const reject=(change,message)=>{const a=make();change(a);return assert.rejects(check(a),message)};
  await reject(d=>d.elite_tasks=[],/tarea vinculada al Gantt/);
  await reject(d=>d.elite_plan_versions=[],/actual o histórica/);
  await reject(d=>d.elite_incidents[0].report_id='no incluido',/parte vinculado/);
  await reject(d=>d.elite_work_contractors[0].economic_terms=[],/referencia de valoración/);
  await reject(d=>d.elite_work_economic_entries[0].kind='certified',/referencia de valoración/);
  await reject(d=>d.elite_work_economic_entries[1].valuation.input.covered_by=null,/referencia de valoración/);
  await reject(d=>d.elite_work_economic_entries[1].valuation.input.previous_id='valor-revisado',/ciclo/);
  await reject(d=>d.elite_work_economic_entries.push({...d.elite_work_economic_entries[2],id:'rama'}),/bifurcadas/);
  console.log('PASS work archive server references: exact Gantt task, historical report activity, incident, tariff, covered actual and coherent revisions.');
 }finally{await db.close()}
})().catch(err=>{console.error(err);process.exitCode=1});
