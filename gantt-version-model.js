/* Stable activity identity across planning families; no matching by display name. */
(function(root){
'use strict';
const copy=value=>structuredClone(value);
function numbers(rows){const map=new Map(rows.map(r=>[r.id,r])),result=new Map(),counts=new Map();for(const row of rows){const key=row.parent_id||null;counts.set(key,(counts.get(key)||0)+1);result.set(row.id,{parent:map.has(key)?key:null,index:counts.get(key)})}const out=new Map();for(const row of rows){let id=row.id,path=[],seen=new Set();while(id){if(seen.has(id))throw Error('La jerarquía forma un ciclo.');seen.add(id);const p=result.get(id);if(!p)break;path.unshift(p.index);id=p.parent}out.set(row.id,path.join('.'))}return out}
function refs(plan,legacy=[]){const versions=[...(plan.reference_versions||[])];if(plan.baseline_at&&(plan.baseline||[]).length)versions.push({id:'initial-v0',kind:'planned',version:0,status:'approved',title:'Planificación inicial',approved_date:plan.baseline_at.slice(0,10),phases:plan.baseline,legacy:true});for(const v of legacy)versions.push({id:'contract-'+v.id,kind:'contractual',version:Math.max(0,v.revision-1),status:'approved',title:v.title,approved_date:v.approved_date,legacy:true,phases:v.items.map((p,i)=>({...p,id:p.source_activity_id||p.activity_ids?.length===1&&p.activity_ids[0]||'unmapped-'+i,level:1,weight:0}))});return versions.sort((a,b)=>a.version-b.version)}
function latest(versions,kind){return versions.filter(v=>v.kind===kind&&v.status==='approved').sort((a,b)=>b.version-a.version||String(b.approved_date).localeCompare(String(a.approved_date)))[0]||null}
function match(row,version){return version?.phases.find(p=>p.id===row.id)||null}
function deviation(row,version,calendar,C){const ref=match(row,version);if(!ref)return null;const delta=(a,b)=>{if(!calendar||!C)return (Date.parse(a)-Date.parse(b))/86400000;if(a===b)return 0;return a>b?C.count(C.date(C.day(b)+1),a,calendar):-C.count(C.date(C.day(a)+1),b,calendar)};return {reference:ref,start:delta(row.start,ref.start),end:delta(row.end,ref.end)}}
function insert(rows,created,{predecessor=null,successor=null,position=null,parent=null,lag=0,type='FS'}={}){
 const next=copy(rows);if(!Number.isInteger(lag)||Math.abs(lag)>3660)throw Error('Desfase no válido.');
 const prev=next.find(r=>r.id===predecessor),container=next.find(r=>r.id===parent);
 if(predecessor&&!prev)throw Error('Predecesora no encontrada.');
 if(container&&Number(container.level||1)>=3)throw Error('El máximo es tres niveles.');
 const row={...copy(created),level:container?Number(container.level||1)+1:1,parent_id:container?.id||null,depends_on:prev?[prev.id]:[],dependency_links:prev?[{id:prev.id,type,lag}]:[],lag_days:0};
 const successors=prev?next.filter(r=>(r.depends_on||[]).includes(prev.id)):[];
 if(successor==='auto'){
  if(successors.length>1)throw Error('Elige la sucesora o conserva las ramificaciones.');
  successor=successors[0]?.id||null;
 }
 if(successor){const target=successors.find(r=>r.id===successor);if(!target)throw Error('La sucesora no pertenece a esta cadena.');const links=target.dependency_links||target.depends_on.map(id=>({id,type:'FS',lag:Number(target.lag_days||0)}));target.dependency_links=links.map(e=>e.id===prev.id?{...e,id:row.id}:e);target.depends_on=target.dependency_links.map(e=>e.id)}
 let at=position?next.findIndex(r=>r.id===position)+1:next.length;
 if(position&&at===0)throw Error('Posición no encontrada.');
 next.splice(at,0,row);return next;
}
function durationWeights(rows,C,calendar){
 const next=copy(rows),parents=new Set(next.map(p=>p.parent_id).filter(Boolean));
 const leaves=next.filter(p=>!p.is_group&&!p.milestone&&!parents.has(p.id));
 const values=leaves.map(p=>C.duration(p,calendar));
 if(values.some(n=>!Number.isFinite(n)||n<0))return next;
 const sum=values.reduce((a,b)=>a+b,0);
 if(!sum)return next;
 // Largest remainder: integer hundredths of a percentage point, never a negative residual.
 const shares=values.map((v,i)=>({i,raw:v/sum*10000}));
 const cents=shares.map(x=>Math.floor(x.raw));
 const rest=10000-cents.reduce((a,b)=>a+b,0);
 for(const x of shares.slice().sort((a,b)=>(b.raw-Math.floor(b.raw))-(a.raw-Math.floor(a.raw))||a.i-b.i).slice(0,rest))cents[x.i]++;
 leaves.forEach((p,i)=>p.weight=cents[i]/100);
 return next;
}
function weightSource(rows,snapshots=[],entries=[],on='9999-12-31',scope=undefined){
 const weights=root.TCWeights||(typeof require==='function'?require('./economic-weights.js'):null);
 snapshots=snapshots.concat(weights?.worksheetSources(snapshots,on,scope)||[]);
 const leaves=rows.filter(p=>!p.is_group&&!p.milestone&&!rows.some(c=>c.parent_id===p.id));
 if(!leaves.length)return null;
 if(!weights)return null;
 const complete=record=>{
  const lines=record.activity_costs;
  if(!Array.isArray(lines)||lines.length!==leaves.length)return null;
  const costs=new Map();
  for(const line of lines){
   if(!line||costs.has(line.activity_id)||!weights.confirmedAmount(line.amount))return null;
   costs.set(line.activity_id,Number(line.amount));
  }
  const amounts=leaves.map(p=>costs.get(p.id));
  if(amounts.includes(undefined)||!amounts.some(n=>n>0))return null;
  if(Object.hasOwn(record,'total_cost')&&!weights.matchesTotal(amounts,record.total_cost))return null;
  return amounts;
 };
 let pending=false;
 for(const [kind,types] of [['forecast',['forecast']],['planned',['baseline','pm_initial']],['offer',['offer']]]){
  const candidates=snapshots.filter(s=>types.includes(s.snapshot_type)&&s.as_of<=on).sort((a,b)=>String(b.as_of).localeCompare(String(a.as_of))||String(b.created_at).localeCompare(String(a.created_at)));
  for(const record of candidates){const amounts=complete(record);if(amounts)return {kind,id:record.id,date:record.as_of,rows:leaves,amounts,pending:pending||candidates[0]!==record};pending=true}
 }
 const amounts=leaves.map(p=>{const lines=entries.filter(e=>e.kind==='budget'&&e.activity_id===p.id&&e.entry_date<=on);return lines.length&&lines.every(e=>weights.confirmedAmount(e.amount))?lines.reduce((n,e)=>n+Number(e.amount),0):undefined});
 return amounts.every(n=>Number.isFinite(n)&&n>=0)&&amounts.reduce((n,x)=>n+x,0)>0?{kind:'offer',rows:leaves,amounts,pending:false}:null;
}
function activePlan(plan,on='9999-12-31'){
 const approved=refs(plan).filter(v=>v.kind==='planned'&&v.status==='approved'&&(!v.approved_date||v.approved_date<=on));
 const version=latest(approved,'planned');
 if(!version||version.legacy)return plan;
 return {...plan,baseline:copy(version.phases),baseline_at:version.approved_date,baseline_calendar:version.calendar??null,reference_economic_id:version.economic_id||null,reference_scope:version.scope,reference_version:version.version};
}
const api={numbers,refs,latest,match,deviation,insert,durationWeights,activePlan,weightSource};root.TCGanttVersions=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
