const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',querySelectorAll:()=>[],querySelector:()=>null});return nodes.get(id)};let reader,rendered=0,opened=0,saved,apiPayload;const messages=[];
const c=vm.createContext({console,Date,structuredClone,crypto:{randomUUID:()=> 'report-new'},document:{getElementById:node,querySelectorAll:()=>[]},session:{access_token:'qa',user:{id:'a'}},sessionEpoch:0,nativeReady:true,NATIVE_WORKS:[{id:'a',name:'Obra de prueba',archived_at:null}],followBusy:false,followDraft:null,followWork:'a',DAILY_REPORTS:[],WORK_PLANS:[],OWN_TASKS:[],selectedSection:'followup',selectSection(name){c.selectedSection=name},sessionViewEnded(){c.session=null;c.sessionEpoch++},editDailyReport(){},renderFollowEditor(){},saveDailyReport(){},dialogForm(html){node('dailyLoading').innerHTML=html},closeTaskDialog(){nodes.delete('dailyForm')},esc:String,planningToday:()=> '2026-11-20',readAll:(...args)=>reader(...args),statusMessage:(...args)=>messages.push(args),openFollowup:async()=>{opened++}});c.window=c;vm.runInContext(fs.readFileSync('daily-report.js','utf8'),c);c.renderFollowEditor=()=>{rendered++;node('dailyForm')};
const p={phases:[{id:'group',name:'Fase',is_group:true},{id:'a',parent_id:'group',name:'A',start:'2026-11-19',end:'2026-11-20',observations:[{date:'2026-11-18',percent:20},{date:'2026-11-21',percent:90}]},{id:'b',name:'B',start:'2026-11-20',end:'2026-11-22',observations:[]}]};assert.deepEqual(Array.from(c.TCDailyActivities.leaves(p),x=>x.id),['a','b']);assert.equal(c.TCDailyActivities.scheduled(p,'2026-11-20').length,2);assert.equal(c.TCDailyActivities.scheduled(p,'2026-11-23').length,0);assert.equal(c.TCDailyActivities.progress(p.phases[1],'2026-11-20'),20);assert.equal(c.TCDailyActivities.progress(p.phases[2],'2026-11-20'),null);
{
 const calendar={anchor:'2026-11-19',weekdays:[1,2,3,4,5],exceptions:[{date:'2026-11-22',name:'Domingo abierto',working:true}]};
 const plan={...p,working_calendar:calendar};
 c.TCWorkCalendar=require('./work-calendar.js');
 c.TCHolidays={compose(c,shared){return {...c,exceptions:[...c.exceptions,...(shared?.exceptions||[])]}}};
 const names=(date,shared)=>Array.from(c.TCDailyActivities.scheduled(plan,date,shared),row=>row.id);
 assert.deepEqual(names('2026-11-21'),[],'No automatic suggestions on a closed Saturday');
 assert.deepEqual(names('2026-11-22'),['b'],'A saved workday exception is respected');
 assert.deepEqual(names('2026-11-20'),['a','b']);
 assert.deepEqual(names('2026-11-20',{exceptions:[{date:'2026-11-20',name:'Festivo común QA',working:false}]}),[]);
}
{
 const milestone={id:'h',name:'Entrega QA',milestone:true,start:'2026-11-20',end:'2026-11-20'};
 assert.deepEqual(Array.from(c.TCDailyActivities.scheduled({phases:[milestone]},'2026-11-20')),[]);
 assert.deepEqual(Array.from(c.TCDailyActivities.scheduled({phases:[milestone,p.phases[1]]},'2026-11-20'),a=>a.id),['a']);
 const original={activities:[{activity_id:'h',activity_name:'Entrega anterior',progress_pct:100,workers:5}]};
 assert.equal(c.TCDailyActivities.reusable(original,{phases:[milestone]},[]).length,0);
 assert.equal(original.activities[0].progress_pct,100);
 assert.equal(c.TCDailyActivities.leaves({phases:[milestone]})[0].id,'h','Existing records still resolve their original milestone');
}
(async()=>{let resolve;reader=table=>table==='elite_daily_reports'?new Promise(r=>resolve=r):Promise.resolve([]);let pending=c.editDailyReport(null,'a');c.selectSection('tasks');resolve([]);await pending;assert.equal(rendered,0);
reader=async table=>table==='elite_daily_reports'?[]:[p];await c.editDailyReport(null,'a');assert.equal(c.followDraft.activities.length,0,'Multiple planned activities require a choice');reader=async table=>table==='elite_daily_reports'?[]:[{...p,phases:p.phases.slice(0,2)}];await c.editDailyReport(null,'a');assert.equal(c.followDraft.activities.length,1);assert.equal(c.followDraft.activities[0].progress_pct,null,'Suggest the activity, not a new measurement');
reader=async()=>[];await c.editDailyReport(null,'a');assert.equal(c.followDraft.activities.length,0,'No invented activity');c.followDraft.activities.push({activity_id:null,activity_name:'Trabajo manual',progress_pct:30,observations:'Manual',workers:2,machines:0});for(const [id,value]of Object.entries({daName0:'Trabajo manual',daPercent0:'',daNote0:'Manual',daWorkers0:'2',daMachines0:'0'}))node(id).value=value;
c.eliteRequest=async(url,options)=>{apiPayload=JSON.parse(options.body);saved={id:apiPayload.target_report,work_id:'a',report_date:apiPayload.report_day,activities:apiPayload.new_activities,format_version:2,updated_at:'2026-11-20T12:00:00.123Z'};return {report:{...saved,updated_at:'2026-11-20T12:00:00.123456+00:00'},plan:null}};reader=async table=>table==='elite_daily_reports'?[saved]:[];await c.saveDailyReport({preventDefault(){}});assert.equal(opened,1);assert.equal(apiPayload.new_activities.length,1);assert.equal(apiPayload.expected_updated_at,null);assert.equal(apiPayload.expected_plan_revision,0);assert.equal(apiPayload.new_activities[0].progress_pct,null);assert(messages.some(m=>m[0]==='Parte guardado y verificado.'));assert.equal(c.followBusy,false);
reader=table=>table==='elite_daily_reports'?new Promise(r=>resolve=r):Promise.resolve([]);pending=c.editDailyReport(null,'a');c.sessionViewEnded();resolve([]);await pending;assert.equal(c.followDraft,null);assert.equal(c.followBusy,false);
console.log('PASS: planned/manual selection, no invented measurements, dated prior progress, multiple-activity choice, atomic RPC payload, timestamp readback normalization, verified save and stale navigation/logout guards.');})().catch(e=>{console.error(e);process.exitCode=1});
