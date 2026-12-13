/* V1 panel económico progresivo. Sample stays in memory; NEVER writes real works. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCEconomy=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const root=typeof window==='undefined'?globalThis:window;
const DEMO='__prueba__',DAY=86400000,VALID=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const day=s=>Date.parse(s+'T00:00:00Z')/DAY,iso=n=>new Date(n*DAY).toISOString().slice(0,10);
const civilDay=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(day(s))&&iso(day(s))===s;
const validSpan=row=>civilDay(row.start)&&civilDay(row.end)&&row.start<=row.end;
const validObservation=(o,cut)=>!!o&&o.date<=cut&&civilDay(o.date)&&VALID(o.percent)&&o.percent<=100;
const leaves=rows=>{const parents=new Set(rows.map(r=>r.parent_id).filter(Boolean));return rows.filter(r=>!r.is_group&&!r.milestone&&!parents.has(r.id))};
const observed=(row,date)=>(row.observations||[]).filter(o=>validObservation(o,date)).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)?.percent??null;
// A legacy daily report can explicitly record progress for the whole work.
function reportMeasurements(reports,date){
 const points=new Map(),ambiguous=new Set();
 for(const r of reports){
  const at=r.report_date,raw=r.progress_pct;
  if(!civilDay(at)||at>date)continue;
  const real=typeof raw==='string'&&/^\d{1,3}(?:\.\d{1,2})?$/.test(raw)?Number(raw):raw;
  if(!VALID(real)||real>100||ambiguous.has(at))continue;
  if(points.has(at)&&points.get(at).real!==real){points.delete(at);ambiguous.add(at);continue}
  points.set(at,{date:at,real});
 }
 return [...points.values()].sort((a,b)=>a.date.localeCompare(b.date));
}
const lacksActivities=plan=>!leaves(plan.phases||[]).length&&!leaves(plan.baseline||[]).length;
function physicalMeasurement(plan,date,rows=leaves(plan.phases||[])){
 return summarizeMeasurements(rows,rows.map(r=>observed(r,date)));
}
function measurementWeights(rows){
 const weights=rows.map(row=>row.weight);
 const total=weights.reduce((sum,value)=>sum+Number(value),0);
 return {weights,valid:weights.every(VALID)&&Math.abs(total-100)<=.01};
}
function summarizeMeasurements(rows,measured,prepared=measurementWeights(rows),count=measured.filter(v=>v!==null).length){
 const result={value:null,count,total:rows.length,coverage:null,complete:count>0&&count===rows.length};
 if(!count||!prepared.valid)return result;
 let contribution=0,coverage=0,complete=true;
 for(let i=0;i<measured.length;i++){
  const value=measured[i],weight=prepared.weights[i];
  if(value!==null){coverage+=weight;contribution+=weight*value/100;}
  else if(weight>0)complete=false;
 }
 return {...result,complete,coverage:Math.min(100,coverage),value:coverage>0?Math.min(100,contribution):null};
}
function physical(plan,date){const m=physicalMeasurement(plan,date);return m.complete?m.value:null;}
function scheduleFraction(calendar,rows){
 const dates=rows.flatMap(row=>[day(row.start),day(row.end)]),start=Math.min(...dates),end=Math.max(...dates);
 const counts=[0];
 if(calendar&&root.TCWorkCalendar&&end-start<=3660){
  for(let n=start;n<=end;n++)counts.push(counts.at(-1)+Number(root.TCWorkCalendar.working(iso(n),calendar)));
 }
 const index=n=>counts.length>1?counts[n-start]:n,bounds=new Map(),datesIndex=new Map();
 return (row,date)=>{
  if(!bounds.has(row)){
   const first=index(day(row.start));
   bounds.set(row,{first,duration:index(day(row.end)+1)-first});
  }
  const {first,duration}=bounds.get(row);
  if(!Number.isFinite(duration)||duration<=0)return NaN;
  if(date<row.start)return 0;
  if(date>=row.end)return 1;
  if(!datesIndex.has(date))datesIndex.set(date,index(day(date)+1));
  return (datesIndex.get(date)-first)/duration;
 };
}
// Sum each workday's planned direct-cost rate once across a dense V0 series.
function initialCostSeries(rows,costs,calendar,dates,exactDate){
 const contributing=[];
 for(const row of rows){
  const amount=costs.get(row.id);
  if(amount>0)contributing.push({row,amount});
 }
 if(!contributing.length)return dates.map(()=>0);
 const direct=()=>{
  const fraction=scheduleFraction(calendar,contributing.map(entry=>entry.row));
  return date=>contributing.reduce((n,{row,amount})=>n+amount*fraction(row,date),0);
 };
 const spans=contributing.map(({row,amount})=>({start:day(row.start),end:day(row.end),amount}));
 const from=Math.min(...spans.map(s=>s.start)),to=Math.max(...spans.map(s=>s.end));
 const total=contributing.reduce((n,{amount})=>n+amount,0);
 // Sparse, invalid or very large cases keep the original arithmetic, including NaN for unavailable data.
 if(dates.length<16||to-from>3660||total>1e8||spans.some(s=>!Number.isFinite(s.start)||!Number.isFinite(s.end)||s.end<s.start))
  return dates.map(direct());
 const span=to-from+1,points=Array.from({length:span},(_,i)=>iso(from+i));
 const working=points.map(date=>!calendar||!root.TCWorkCalendar||root.TCWorkCalendar.working(date,calendar));
 const count=[0];
 for(const yes of working)count.push(count.at(-1)+Number(yes));
 const workdays=count.at(-1),rates=new Float64Array(workdays+1),activeDelta=new Int32Array(workdays+1),settled=new Float64Array(workdays+1),ended=new Int32Array(workdays+1);
 for(const {start,end,amount} of spans){
  const a=count[start-from],b=count[end-from+1],duration=b-a;
  if(!duration)return dates.map(()=>NaN);
  const rate=amount/duration;
  rates[a]+=rate;rates[b]-=rate;activeDelta[a]++;activeDelta[b]--;settled[b]+=amount;ended[b]++;
 }
 let rate=0,active=0,accumulated=0,completed=0,finished=0;
 const values=[0];
 for(let i=0;i<workdays;i++){
  rate+=rates[i];active+=activeDelta[i];
  completed+=settled[i+1];finished+=ended[i+1];
  if(!active)rate=0;
  if(active)accumulated=Math.max(accumulated,Math.min(total,accumulated+rate));
  if(active+activeDelta[i+1]===0)accumulated=finished===spans.length?total:completed;
  values.push(accumulated);
 }
 // The value printed at the cut preserves the exact original sum and rounding.
 const exact=dates.includes(exactDate)?direct()(exactDate):null;
 return dates.map(date=>{
  if(date===exactDate)return exact;
  const n=day(date);
  return n<from?0:n>=to?total:values[count[n-from+1]];
 });
}
function plannedSchedule(plan,rows,fraction){
 if(!plan.baseline_at||!rows.length)return ()=>null;
 // A plotted reference never changes over its dates. Validate coverage and prepare positive rows once.
 const contributing=[];let totalWeight=0;
 for(const row of rows){
  const weight=row.weight;
  if(!VALID(weight))return ()=>null;
  totalWeight+=weight;
  if(weight>0){if(!validSpan(row))return ()=>null;contributing.push({row,weight});}
 }
 if(Math.abs(totalWeight-100)>.01)return ()=>null;
 fraction??=scheduleFraction(plan.baseline_calendar??plan.working_calendar,contributing.map(entry=>entry.row));
 return date=>{
  const total=contributing.reduce((n,{row,weight})=>n+weight*fraction(row,date),0);
  return Number.isFinite(total)?total:null;
 };
}
function planned(plan,date,fraction,rows=leaves(plan.baseline||[])){
 return plannedSchedule(plan,rows,fraction)(date);
}
function curve(plan,asOf){
 const actual=leaves(plan.phases||[]),baseline=leaves(plan.baseline||[]),rows=[...actual,...baseline].filter(validSpan);
 // Index the timestamped changes once. Same-day replacements retain their stored order.
 const prepared=measurementWeights(actual),measured=new Set(),latest=actual.map(()=>null),events=new Map();
 for(const [i,row] of actual.entries())for(const entry of row.observations||[]){
  if(!validObservation(entry,asOf))continue;
  if(prepared.weights[i]>0)measured.add(entry.date);
  if(!events.has(entry.date))events.set(entry.date,[]);
  events.get(entry.date).push([i,entry.percent]);
 }
 const dates=[...events.keys()].sort();
 let next=0,count=0;
 const from=Math.min(...rows.map(r=>day(r.start)-1),...Array.from(measured,day)),to=Math.max(day(asOf),...rows.map(r=>day(r.end)));
 const plannedAt=plannedSchedule(plan,baseline),points=[];
 if(to-from<=3660)for(let n=from;n<=to;n++){
  const date=iso(n);
  let m=null;
  if(measured.has(date)){
   while(next<dates.length&&dates[next]<=date){
    for(const [i,value] of events.get(dates[next])){if(latest[i]===null)count++;latest[i]=value;}
    next++;
   }
   m=summarizeMeasurements(actual,latest,prepared,count);
  }
  points.push({date,planned:plannedAt(date),real:m?.value??null,partial:!!m&&!m.complete});
 }
 const samples=points.filter(p=>p.real!==null&&!p.partial);
 // Smooth each interior observation towards the local slope, respecting unequal intervals.
 const trend=samples.length<3?[]:samples.map((p,i)=>{
  if(!i||i===samples.length-1)return p;
  const a=samples[i-1],b=samples[i+1],t=(day(p.date)-day(a.date))/(day(b.date)-day(a.date));
  return {date:p.date,real:(p.real+a.real+(b.real-a.real)*t)/2};
 });
 const estimate=progressTrend(samples,asOf,from);
 if(estimate.projection)for(let n=to+1;n<=day(estimate.projection.to);n++){const date=iso(n);points.push({date,planned:plannedAt(date),real:null});}
 return {points,trend:[...trend,...estimate.trend.slice(1)],projection:estimate.projection};
}
// Extrapolate only from three comparable, confirmed readings and a positive pace.
function progressTrend(samples,asOf,from){
 const empty={trend:[],projection:null},recent=samples.slice(-3),last=recent.at(-1);
 if(recent.length!==3||last.real>=100||!recent.every((p,i)=>!i||p.real>=recent[i-1].real))return empty;
 // Keep confirmed history, but do not carry an old pace through a newly measured standstill.
 if(last.real<=recent[1].real)return empty;
 const origin=day(recent[0].date),xs=recent.map(p=>day(p.date)-origin),meanX=xs.reduce((a,b)=>a+b,0)/3,meanY=recent.reduce((n,p)=>n+p.real,0)/3;
 const variance=xs.reduce((n,x)=>n+(x-meanX)**2,0),rate=variance?recent.reduce((n,p,i)=>n+(xs[i]-meanX)*(p.real-meanY),0)/variance:0;
 const start=day(last.date),finish=rate>0?start+Math.ceil((100-last.real)/rate):NaN;
 if(!Number.isFinite(finish)||finish<=day(asOf)||finish-from>3660)return empty;
 const trend=[last];
 for(let n=start+1;n<=finish;n++)trend.push({date:iso(n),real:n===finish?100:Math.min(100,last.real+rate*(n-start))});
 return {trend,projection:{from:last.date,to:iso(finish)}};
}
function reportProgressCurve(measurements,date){
 const confirmed=measurements.filter(p=>p.date<=date);
 const estimate=progressTrend(confirmed,date,day(confirmed[0]?.date));
 const points=estimate.projection?[...confirmed,{date:estimate.projection.to,real:null}]:confirmed;
 return {points,...estimate,workMeasurements:true};
}
function finance(plan,entries,date){
 const rows=leaves(plan.phases||[]),budget=new Map(),actual=new Map(),totals=new Map();
 for(const entry of entries){
  if(!(entry.entry_date<=date))continue;
  const amount=Number(entry.amount);
  if(!VALID(amount))continue;
  const kind=entry.kind;
  totals.set(kind,(totals.get(kind)??0)+amount);
  const target=kind==='budget'?budget:kind==='actual'?actual:null;
  if(target){
   const id=entry.activity_id;
   target.set(id,(target.get(id)??0)+amount);
  }
 }
 const b=rows.map(p=>budget.get(p.id)??null),a=rows.map(p=>actual.get(p.id)??null);
 const completeB=rows.length>0&&b.every(n=>n!==null),completeA=rows.length>0&&a.every(n=>n!==null);
 const baseline=new Map(leaves(plan.baseline||[]).map(p=>[p.id,p])),measured=rows.map(p=>observed(p,date));
 const bac=completeB?b.reduce((n,x)=>n+x,0):null;
 const ac=completeA?a.reduce((n,x)=>n+x,0):!rows.length?totals.get('actual')??null:null;
 const ev=completeB&&measured.every(v=>v!==null)?rows.reduce((n,p,i)=>n+b[i]*measured[i]/100,0):null;
 let pv=null;
 if(completeB&&plan.baseline_at&&rows.every(p=>baseline.has(p.id)))pv=rows.reduce((n,p,i)=>{
  const original=baseline.get(p.id);
  return n+b[i]*Math.max(0,Math.min(1,(day(date)-day(original.start)+1)/(day(original.end)-day(original.start)+1)));
 },0);
 const divide=(a,b)=>VALID(a)&&VALID(b)&&b>0?a/b:null,cpi=divide(ev,ac),spi=divide(ev,pv),eac=VALID(bac)&&cpi>0?bac/cpi:null;
 return {bac,ac,ev,pv,cpi,spi,eac,contract:totals.get('contract')??null,certified:totals.get('certified')??null,
  rows:rows.map((p,i)=>({id:p.id,name:p.name,weight:p.weight,progress:measured[i],budget:b[i],actual:a[i]}))};
}
function example(){
 const parts=[['Preparación',20,'2026-11-01','2026-11-08',100,12000,10500],['Cimentación',35,'2026-11-07','2026-11-20',80,36000,32000],['Estructura',30,'2026-11-18','2026-12-03',30,30000,18000],['Remates',15,'2026-12-04','2026-12-20',0,12000,3000]];
 const phases=parts.map((r,i)=>({id:'prueba-'+i,name:r[0],weight:r[1],start:r[2],end:r[3],observations:[{date:'2026-11-01',percent:0},{date:'2026-11-12',percent:Math.round(r[4]*.72)},{date:'2026-11-18',percent:Math.round(r[4]*.875)},{date:'2026-11-24',percent:r[4]}]}));
 const baseline=phases.map(p=>({id:p.id,name:p.name,weight:p.weight,start:p.start,end:p.end}));
 phases.at(-1).end='2026-12-23';
 // A chronological, fully fictional ledger makes the shared real series visible.
 const actualByDate=[['2026-11-01',0,0],['2026-11-05',0,4500],['2026-11-10',0,6000],['2026-11-10',1,7000],
  ['2026-11-15',1,12000],['2026-11-19',1,13000],['2026-11-19',2,7500],['2026-11-24',2,10500],['2026-11-24',3,3000]];
 const entries=[...parts.map((r,i)=>({kind:'budget',activity_id:'prueba-'+i,amount:r[5],entry_date:'2026-11-01'})),
  ...actualByDate.map(([entry_date,i,amount])=>({kind:'actual',activity_id:'prueba-'+i,amount,entry_date}))];
 entries.push({kind:'contract',activity_id:null,amount:118000,entry_date:'2026-11-01'},{kind:'certified',activity_id:null,amount:42000,entry_date:'2026-11-24'});
 return {work:{id:DEMO,name:'Prueba',execution_state:'execution'},plan:{phases,baseline,baseline_at:'2026-11-01T00:00:00Z'},entries,date:'2026-11-24',demo:true};
}
const escape=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const currency=digits=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',minimumFractionDigits:digits,maximumFractionDigits:digits});
const wholeEuros=currency(0),withCents=currency(2);
const euro=n=>!Number.isFinite(n)?'Sin datos':(Math.round(Math.abs(n)*100)%100?withCents:wholeEuros).format(n);
const percent=n=>!Number.isFinite(n)?'Sin datos':new Intl.NumberFormat('es-ES',{maximumFractionDigits:1}).format(n)+' %';
const decimal=n=>!Number.isFinite(n)?'No calculable':new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(n);
// Approximate the complete historical series, not each daily rise or pause.
// This shape is for display only: the source points and every numeric indicator stay exact.
function approximateSeries(points,kind,cut){
 const values=points.filter(p=>Number.isFinite(p[kind])).map(p=>[day(p.date),p[kind]]);
 if(values.length<3)return values;
 let start=0,end=values.length-1;
 // The baseline ends on actual planned completion, not the end of the plot or forecast.
 if(kind==='planned'){
  while(start+1<end&&values[start][1]===values[start+1][1])start++;
  while(end-1>start&&values[end][1]===values[end-1][1])end--;
 }
 // Keep both sides smooth while passing through the same day and value as the worksheet.
 const cutDay=cut?day(cut):null,anchor=values.findIndex(([date])=>date===cutDay);
 if(anchor>start&&anchor<end){
  return fitSegment(values,start,anchor).concat(fitSegment(values,anchor,end).slice(1));
 }
 return fitSegment(values,start,end);
}
function fitSegment(values,start,end){
 const left=values[start][0],right=values[end][0];
 if(right<=left)return values.slice(start,end+1);
 // Sample in calendar time, then fit a bounded Bernstein curve. For cumulative
 // inputs its shape stays monotone, while short plateaus and jumps are smoothed.
 const degree=Math.min(12,2*(end-start));
 const control=[];let cursor=start;
 for(let i=0;i<=degree;i++){
  const t=left+(right-left)*i/degree;
  while(cursor+1<end&&values[cursor+1][0]<t)cursor++;
  const [a,u]=values[cursor],[b,v]=values[cursor+1];
  control.push(u+(v-u)*(t-a)/(b-a));
 }
 return Array.from({length:25},(_,i)=>{
  if(i===0||i===24)return values[i===0?start:end];
  const t=i/24,blend=control.slice();
  for(let n=degree;n>0;n--)for(let j=0;j<n;j++)blend[j]+=(blend[j+1]-blend[j])*t;
  return [left+(right-left)*t,blend[0]];
 });
}
// Accumulate the daily rate using range events and fixed-point sub-cents.
function futureCostPoints(balance,from,finish,ac,calendar){
 const span=finish-from;
 const base=[{date:iso(from),value:ac/100}];
 const legacy=()=>{
  const fraction=scheduleFraction(calendar,balance);
  if(balance.some(row=>!Number.isFinite(fraction(row,row.start))))return [];
  return base.concat(Array.from({length:span},(_,i)=>{
   const date=iso(from+i+1),cost=balance.reduce((sum,row)=>sum+row.amount*fraction(row,date),0);
   return {date,value:(ac+Math.round(cost))/100};
  }));
 };
 const total=balance.reduce((n,row)=>n+row.amount,0);
 if(!Number.isSafeInteger(total)||!Number.isSafeInteger(ac+total))return legacy();
 const precision=1000000000n,half=precision/2n;
 // Floor error is <1 sub-cent unit per active row/day; also cover the original Number summation error.
 const uncertainty=BigInt(Math.ceil(total*Number.EPSILON*(balance.length+5)*4*Number(precision)))+BigInt(balance.length*span);
 if(uncertainty>=half)return legacy();
 const days=Array.from({length:span},(_,i)=>iso(from+i+1));
 const daysWorked=[0],wins=[];
 for(const date of days){
  const working=calendar&&root.TCWorkCalendar?root.TCWorkCalendar.working(date,calendar):true;
  wins.push(working);daysWorked.push(daysWorked.at(-1)+Number(working));
 }
 const deltas=Array(span+1).fill(0n);
 for(const row of balance){
  const start=day(row.start)-from-1,end=day(row.end)-from;
  const duration=daysWorked[end]-daysWorked[start];
  if(!Number.isFinite(duration)||duration<=0)return [];
  const rate=BigInt(row.amount)*precision/BigInt(duration);
  deltas[start]+=rate;deltas[end]-=rate;
 }
 let rate=0n,accumulated=0n,direct=null;
 for(let i=0;i<span;i++){
  rate+=deltas[i];if(wins[i])accumulated+=rate;
  const remainder=accumulated%precision;
  let amount;
  if(i===span-1)amount=total;
  else if(remainder>=half-uncertainty&&remainder<=half+uncertainty){
   // Very near a half-cent use the original order of operations to return the same cent.
   direct??=scheduleFraction(calendar,balance);
   amount=Math.round(balance.reduce((sum,row)=>sum+row.amount*direct(row,days[i]),0));
  }else amount=Number((accumulated+half)/precision);
  base.push({date:days[i],value:(ac+amount)/100});
 }
 return base;
}
// Distribute future direct cost only when all remaining cents can be reconciled.
function costProjection({plan,date,actual,forecast,worksheet,entries=[]}){
 const cents=n=>n===null||n===undefined||n===''||!VALID(Number(n))?null:Math.round(Number(n)*100);
 const rows=leaves(plan.phases||[]),byId=new Map(rows.map(row=>[row.id,row]));
 const end=rows.map(row=>row.end).filter(d=>Number.isFinite(day(d))).sort().at(-1);
 const ac=cents(actual),total=cents(forecast?.total_cost);
 if(!end||end<=date||total===null||ac!==null&&total<ac)return null;
 const result={end,total:total/100,points:[]};
 if(ac===null)return result;
 const remaining=total-ac;
 let lines=forecast.activity_costs||[];
 if(worksheet){
  const input=worksheet.worksheet_meta.input;
  if(input.actual_mode!=='records')return result;
  const spent=new Map();
  for(const entry of entries){
   if(entry.kind!=='actual'||entry.entry_date>date)continue;
   const amount=cents(entry.amount);
   if(amount===null)return result;
   spent.set(entry.activity_id??null,(spent.get(entry.activity_id??null)||0)+amount);
  }
  if(spent.has(null)||[...spent.keys()].some(id=>!byId.has(id))||[...spent.values()].reduce((a,b)=>a+b,0)!==ac)return result;
  lines=input.rows.map(row=>{
   const value=cents(row.updated),cost=spent.get(row.activity_id)||0;
   return {activity_id:row.activity_id,remaining_cost:value===null||value<cost?null:(value-cost)/100};
  });
 }else if(cents(forecast.actual_cost)!==ac||cents(forecast.remaining_cost)!==remaining)return result;
 const from=day(date),finish=day(end);
 if(!Number.isFinite(from)||finish-from>3660||!lines.length)return result;
 const seen=new Set(),balance=[];
 let assigned=0;
 for(const line of lines){
  const amount=cents(line.remaining_cost),row=byId.get(line.activity_id);
  if(amount===null||seen.has(line.activity_id))return result;
  seen.add(line.activity_id);
  if(!amount)continue;
  if(!row||!Number.isFinite(day(row.start))||!Number.isFinite(day(row.end))||row.end<=date||row.end<row.start)return result;
  balance.push({start:iso(Math.max(from+1,day(row.start))),end:row.end,amount});
  assigned+=amount;
 }
 if(assigned!==remaining)return result;
 result.points=futureCostPoints(balance,from,finish,ac,plan.working_calendar);
 return result;
}
function rateCostProjection({actual,pmi,physicalAtCut,displayedPhysical,date,sameBaseline}){
 const end=physicalAtCut?.to;
 const total=pmi?.eacTrend;
 if(!sameBaseline||!pmi?.validBaseline||!VALID(actual)||actual<=0||!VALID(total)||total<actual||total>1e10||
  !VALID(pmi.ac)||Math.round(pmi.ac*100)!==Math.round(actual*100)||!end||end<=date||
  displayedPhysical?.from!==physicalAtCut.from||displayedPhysical?.to!==end)return null;
 return {end,total,points:[{date,real:actual},{date:end,real:total}]};
}
function costAxisLimit(value){
 if(!Number.isFinite(value)||value<=0)return 5;
 const raw=value/5,base=10**Math.floor(Math.log10(raw));
 const unit=[1,2,2.5,5,10].find(n=>n*base>=raw)||10;
 return unit*base*5;
}
function partsEstimateCard(entries,date,reports=[]){
 const seriesByCompany=root.TCExecutionCosts?.estimatedPartsTimeline(entries,date,reports);
 if(!seriesByCompany?.size)return '';
 const cutLabel=new Intl.DateTimeFormat('es-ES',{timeZone:'Europe/Madrid',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date(date+'T12:00:00Z'));
 const dates=[...new Set([date,...[...seriesByCompany.values()].flatMap(series=>[...series.keys()])])]
  .filter(d=>civilDay(d)&&d<=date).sort();
 if(!dates.length)return '';
 const first=day(dates[0]),last=day(dates.at(-1)),span=Math.max(1,last-first),x=n=>70+(day(n)-first)/span*570;
 const values=new Map();let maximum=0;
 for(const [company,changes] of seriesByCompany){
  let total=0;const points=[];let started=false;
  for(const d of dates){
   total=Math.round((total+(changes.get(d)||0))*100)/100;
   if(changes.has(d))started=true;
   if(started){points.push({date:d,value:total});maximum=Math.max(maximum,total);}
  }
  values.set(company,points);
 }
 if(!maximum)return '';
 const limit=costAxisLimit(maximum),y=value=>190-value/limit*165;
 const palette=['#246c9e','#c46b1b','#16835d','#7540a5','#687887','#b74444','#148b99','#927523'];
 const format=value=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:0,notation:value>=1000000?'compact':'standard'}).format(value);
 const exact=value=>new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR'}).format(value);
 const grid=Array.from({length:5},(_,i)=>{const amount=limit*i/4,at=y(amount);return `<line x1="70" x2="640" y1="${at}" y2="${at}" stroke="#e0e6ed"/><text x="64" y="${at+4}" text-anchor="end">${escape(format(amount))}</text>`}).join('');
 const middle=Math.floor((dates.length-1)/2),midX=x(dates[middle]);
 const dateIndexes=dates.length===1?[0]:midX>185&&midX<525?[0,middle,dates.length-1]:[0,dates.length-1];
 const crossesYear=dates[0].slice(0,4)!==date.slice(0,4);
 const xLabels=dateIndexes.map(i=>`<text x="${x(dates[i])}" y="218" text-anchor="${i===0?'start':i===dateIndexes.at(-1)?'end':'middle'}">${dates[i].slice(8,10)}/${dates[i].slice(5,7)}${crossesYear?'/'+dates[i].slice(2,4):''}</text>`).join('');
 const lines=[...values].map(([company,points],i)=>{
  const color=palette[i%palette.length],path=points.map((p,j)=>(j?'H':'M')+x(p.date).toFixed(2)+(j?' V':' ')+y(p.value).toFixed(2)).join(' ');
  const total=points.at(-1)?.value??0;
  return (points.length===1?`<circle cx="${x(points[0].date)}" cy="${y(total)}" r="3" fill="${color}"/>`:'')+`<path data-estimate-company="${escape(company)}" d="${path}" fill="none" stroke="${color}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" vector-effect="non-scaling-stroke"><title>${escape(company)} · ${escape(exact(total))} al corte</title></path>`;
 }).join('');
 const legend=[...values.keys()].map((company,i)=>{const total=values.get(company).at(-1)?.value??0;return `<li><i style="--estimate-color:${palette[i%palette.length]}"></i><span>${escape(company)}</span><strong>${escape(exact(total))}</strong></li>`}).join('');
 return `<section class="ec-card ec-parts-estimates" aria-labelledby="ecPartsEstimateTitle"><h2 id="ecPartsEstimateTitle">Costes estimados de Partes por empresa</h2><p class="ec-source">Valoraciones de partes · corte ${escape(cutLabel)} · excluidas del coste real acumulado</p><div class="ec-parts-estimate-plot"><svg viewBox="0 0 680 235" role="img" aria-label="Coste estimado acumulado de Partes por empresa hasta ${escape(cutLabel)}">${grid}${xLabels}${lines}<line x1="${x(date)}" x2="${x(date)}" y1="20" y2="190" stroke="#9caabb" stroke-dasharray="4 4"/></svg></div><ul class="ec-parts-estimate-legend">${legend}</ul></section>`;
}
function graph(data,amountScale=null){
 const points=data.points;if(!points.some(p=>Number.isFinite(p.real)||Number.isFinite(p.planned)||Number.isFinite(p.forecast)))return '';
 const lo=day(points[0].date),hi=day(points.at(-1).date);
 const xDay=n=>Number(((n-lo)/Math.max(1,hi-lo)*100).toFixed(3)),x=date=>xDay(day(date)),y=value=>Number((100-value).toFixed(3));
 const path=(kind,source=points,fit=false)=>{
  const values=fit?approximateSeries(source,kind,data.cut):source.filter(p=>Number.isFinite(p[kind])).map(p=>[day(p.date),p[kind]]);
  const pts=values.map(([n,v])=>[xDay(n),y(v)]);
  if(!pts.length)return '';
  const slopes=pts.slice(1).map(([u,v],i)=>(v-pts[i][1])/(u-pts[i][0]));
  const tangent=i=>{
   const l=slopes[i-1]??slopes[i],r=slopes[i]??l;
   return l*r>0?2*l*r/(l+r):0;
  };
  let line='M'+pts[0].join(' ');
  for(let i=1;i<pts.length;i++){
   const [a,b]=pts[i-1],[u,v]=pts[i],h=(u-a)/3;
   line+=' C'+[a+h,b+tangent(i-1)*h,u-h,v-tangent(i)*h,u,v].map(n=>+n.toFixed(4)).join(' ');
  }
  return line;
 };
 const realPoints=amountScale===null?points.filter(p=>Number.isFinite(p.real)):[];
 const singleReal=realPoints.length===1?realPoints[0]:null;
 const label=amountScale===null?(data.workMeasurements?'Curva de avance real de la obra':'Curva de avance previsto y real por partidas'):'Curva S de costes: Plan inicial, Real acumulado, Plan actualizado y Tendencia CPI';
 let svg='<div class="ec-plot"><svg class="ec-chart" role="img" aria-label="'+label+'"><title>'+label+'</title>';
 for(const tick of amountScale===null?[0,25,50,75,100]:[0,20,40,60,80,100]){
  const caption=amountScale===null?tick+'%':new Intl.NumberFormat('es-ES',{notation:'compact',maximumFractionDigits:1}).format(amountScale*tick/100)+' €';
  svg+=`<line x2="100%" y1="${y(tick)}%" y2="${y(tick)}%" stroke="#e0e6ed"/><text x="0" dx="-7" y="${y(tick)}%" dy=".32em" text-anchor="end">${caption}</text>`;
 }
 const intervals=Math.min(4,Math.max(0,hi-lo));
 const ticks=amountScale===null?Array.from({length:intervals+1},(_,i)=>iso(lo+Math.round((hi-lo)*i/Math.max(1,intervals)))):
  [...new Set([iso(lo),data.cut,iso(hi)].filter(d=>d&&day(d)>=lo&&day(d)<=hi))].filter(d=>d===data.cut||!data.cut||Math.abs(x(d)-x(data.cut))>=18).sort();
 for(const date of ticks){
  const pos=x(date),anchor=pos<12?'start':pos>88?'end':'middle';
  svg+=`<text x="${pos}%" y="100%" dy="16" text-anchor="${anchor}">${date.slice(8,10)}/${date.slice(5,7)}</text>`;
 }
 if(data.cut&&day(data.cut)>=lo&&day(data.cut)<=hi)svg+=`<line data-cut x1="${x(data.cut)}%" x2="${x(data.cut)}%" y2="100%" stroke="#9caabb" stroke-dasharray="4 4"><title>Corte: ${escape(data.cut)}</title></line>`;
 // Only the line geometry scales. Axis labels keep the same readable size at every width.
 svg+='<svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none" overflow="visible">';
 const draw=(name,color,d,dash='')=>d?`<path data-series="${name}" d="${d}" stroke="${color}" fill="none" stroke-width="${amountScale===null?2.1:2.6}" stroke-linecap="round" stroke-linejoin="round"${dash?' stroke-dasharray="'+dash+'"':''} vector-effect="non-scaling-stroke"/>`:'';
 svg+=draw('planned','#246c9e',path('planned',points,true));
 if(!singleReal)svg+=draw('recorded','#16835d',path('real',points,true));
 if(data.updated?.length>1)svg+=draw('updated','#7540a5',path('updated',data.updated,true),'5 4');
 if(data.trend.length>1)svg+=draw('cpi','#bf610f',path('real',data.trend),'5 5');
 svg+='</svg>';
 // One observation has a location but no slope. Keep the indication 8 px wide, not a time interval.
 if(singleReal)svg+=`<svg x="${x(singleReal.date)}%" y="${y(singleReal.real)}%" width="1" height="1" overflow="visible"><line data-series="recorded" data-single-measurement x1="-4" x2="4" y1="0" y2="0" stroke="#16835d" stroke-width="2.1" stroke-linecap="round"><title>${escape(singleReal.date)} · ${percent(singleReal.real)}</title></line></svg>`;
 if(amountScale!==null){
  const lastReal=points.findLast(p=>Number.isFinite(p.real));
  if(lastReal)svg+=`<circle data-cost-end="recorded" cx="${x(lastReal.date)}%" cy="${y(lastReal.real)}%" r="2.6" fill="#16835d"><title>${lastReal.date} · ${euro(lastReal.real*amountScale/100)}</title></circle>`;
  for(const [name,color,at] of [['planned','#246c9e',data.closings?.planned],['updated','#7540a5',data.closings?.updated],['cpi','#bf610f',data.closings?.cpi]]){
   if(!at?.date||!Number.isFinite(at.value))continue;
   svg+=`<circle data-cost-end="${name}" cx="${x(at.date)}%" cy="${y(at.value)}%" r="2.8" fill="${color}"><title>${at.date} · ${euro(at.value*amountScale/100)}</title></circle>`;
  }
 }

 return svg+'</svg></div>';
}
const referenceDayFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Madrid',year:'numeric',month:'2-digit',day:'2-digit'});
function referenceDay(value){
 if(typeof value!=='string')return null;
 if(/^\d{4}-\d{2}-\d{2}$/.test(value)){
  const key=new Date(value+'T00:00:00Z');
  return Number.isFinite(key.getTime())&&key.toISOString().slice(0,10)===value?value:null;
 }
 if(!/^\d{4}-\d{2}-\d{2}T/.test(value)||!/(?:Z|[+-]\d{2}:\d{2})$/.test(value))return null;
 const timestamp=new Date(value);
 return Number.isFinite(timestamp.getTime())?referenceDayFormat.format(timestamp):null;
}
function costInitialReference(original,forecasts,date,margin){
 const versions=original.reference_versions||[];
 const v0=versions.find(v=>v.kind==='planned'&&v.version===0&&v.status==='approved');
 const approved=referenceDay(v0?v0.approved_date:original.baseline_at);
 if(!approved||approved>date)return null;
 const rows=leaves(v0?.phases||original.baseline||[]);
 const inCut=record=>{const key=referenceDay(record.as_of);return key!==null&&key<=date};
 const otherCostIds=new Set(versions.filter(version=>version!==v0).map(version=>version.economic_id).filter(Boolean));
 // A new V0 must identify its own cost. An unrelated later baseline is
 // not an initial estimate even when it happens to contain the same tasks.
 const initial=v0
  ?v0.economic_id
   ?forecasts.find(f=>f.id===v0.economic_id&&['baseline','pm_initial'].includes(f.snapshot_type)&&inCut(f))
   :margin.worksheetInitialBaseline(v0,forecasts,date)
  :margin.first(forecasts.filter(f=>inCut(f)&&!otherCostIds.has(f.id)),'baseline',date);
 const costs=new Map(),ids=new Set(rows.map(row=>row.id)),lines=initial?.activity_costs;
 const cents=value=>{
  const n=typeof value==='number'?value:typeof value==='string'&&/^\d+(?:\.\d+)?$/.test(value.trim())?Number(value):NaN;
  return VALID(n)&&n<=10000000000?Math.round(n*100):null;
 };
 const empty={rows,initial:null,calendar:v0?.calendar??null,costs:new Map()};
 if(!ids.size||ids.size!==rows.length||!Array.isArray(lines)||lines.length!==rows.length)return empty;
 let total=0;
 for(const line of lines){
  const n=cents(line.amount);
  if(n===null||!ids.has(line.activity_id)||costs.has(line.activity_id))return empty;
  total+=n;costs.set(line.activity_id,n/100);
 }
 if(total!==cents(initial.total_cost))return empty;
 return {rows,initial,calendar:v0?.calendar??null,costs};
}
function initialBarReference(original,selected,margin,lib){
 const versioned=(original.reference_versions||[]).some(version=>version.kind==='planned'&&version.status==='approved'&&!version.legacy);
 // Existing unversioned works keep the editable initial column. With formal
 // versions, the bar named Plan inicial can only represent the same V0 as the curve.
 const record=versioned?selected?.initial||null:margin.initial;
 const total=record?lib.effectiveCost(Number(record.total_cost),margin.kPercent,record.cost_includes_indirect):null;
 const sale=record?.forecast_revenue;
 const percent=versioned?lib.margin(sale==null||sale===''?null:Number(sale),total):margin.initialMargin;
 return {record,total,percent,label:versioned?'Planificación V0 · Aprobada':null,
  source:versioned?(record?'Planificación V0 · '+referenceDay(record.as_of):'Sin coste inicial V0 verificado'):null};
}
function applyWorksheetAmounts(finance,meta,actual){
 finance.ac=actual;finance.bac=meta.totals.offer;
 const offers=new Map(),manual=meta.input.actual_mode==='manual';
 for(const line of meta.input.rows){
  const id=line.activity_id;
  if(!offers.has(id))offers.set(id,line.offer??null);
 }
 for(const row of finance.rows){
  row.budget=offers.get(row.id)??null;
  if(manual)row.actual=null;
 }
 return finance;
}
function saleSaveState(before,rows,pending,{id,owner,cut}){
 const cents=n=>Math.round(Number(n)*100);
 if(rows.some(r=>!r.id||r.user_id!==owner||r.work_id!==id||r.kind!=='contract'||r.activity_id!=null||
  r.source_name!=='Entrada manual'||referenceDay(r.entry_date)!==r.entry_date||r.entry_date>cut||r.amount==null||String(r.amount).trim()===''||!VALID(Number(r.amount)))||
  new Set(rows.map(r=>r.id)).size!==rows.length)return 'conflict';
 const sorted=[...rows].sort((a,b)=>a.id.localeCompare(b.id));
 const exactIds=sorted.length===before.length&&sorted.every((row,i)=>row.id===before[i].id&&row.source_name===before[i].source_name);
 if(exactIds&&sorted.every((row,i)=>cents(row.amount)===cents(before[i].amount)))return 'unchanged';
 if(sorted.length&&(exactIds||!before.length&&sorted.length===1)&&
  cents(sorted[0].amount)===cents(pending)&&sorted.slice(1).every(row=>cents(row.amount)===0))return 'saved';
 return 'conflict';
}
if(typeof document==='undefined')return {DEMO,physical,physicalMeasurement,reportMeasurements,reportProgressCurve,lacksActivities,planned,curve,finance,example,graph,approximateSeries,costProjection,rateCostProjection,costAxisLimit,partsEstimateCard,costInitialReference,initialBarReference,applyWorksheetAmounts,initialCostSeries,saleSaveState};

const marginLib=root.TCCostMargin,weightLib=root.TCWeights;
if(!marginLib||!weightLib||!root.TCExecutionCosts)throw Error('Falta el módulo de previsiones económicas o ponderación');
const validView=view=>view.host===$('ecPanel')&&view.epoch===sessionEpoch&&view.owner===session?.user?.id
 &&mode==='works'&&workDetailId===(view.id===DEMO?null:view.id);
function setSummaryPlan(data,original){
 data.originalPlan=original;
 const active=data.demo?original:root.TCGanttVersions?.activePlan(original,data.date)||original;
 data.plan=!data.demo&&root.tcCalendarForWork?{...active,working_calendar:root.tcCalendarForWork(data.work.id)}:active;
}
function validLedgerEntry(entry){
 const value=entry?.amount;
 return civilDay(entry?.entry_date)&&(typeof value==='number'||typeof value==='string')&&
  /^\d+(?:\.\d{1,2})?$/.test(String(value))&&Number(value)<=1e10;
}
const readEntries=async id=>{
 const received=await readAll('elite_work_economic_entries','work_id=eq.'+encodeURIComponent(id)+'&order=entry_date.asc,id.asc');
 // Use the same confirmed postings in the chart, sheet and PMI; an absent amount is not zero.
 const raw=received.filter(validLedgerEntry),active=root.TCExecutionCosts.active(raw).filter(row=>!row._derived);
 Object.defineProperty(active,'raw',{value:raw});return active;
};
const readForecasts=id=>readAll('tc_cost_forecast_snapshots','work_id=eq.'+encodeURIComponent(id)+'&order=as_of.asc,created_at.asc');
const metric=(name,value,description)=>'<article class="ec-metric"><span>'+escape(name)+'</span><strong>'+escape(value)+'</strong>'+(description?'<small>'+escape(description)+'</small>':'')+'</article>';
function inputCell(data,kind,activity,value,name='obra'){
 const sources=data.entries.filter(e=>e.kind===kind&&(e.activity_id||null)===(activity||null)),locked=data.demo||sources.some(e=>e._covered||e.source_name!=='Entrada manual'||e.entry_date>data.date);
 return '<input class="ec-input-cell" type="number" min="0" max="10000000000" step=".01" aria-label="'+escape((kind==='budget'?'Coste de oferta':kind==='actual'?'Coste real acumulado':kind==='contract'?'Precio de venta':'Certificado')+' · '+name)+'" data-cost-kind="'+kind+'" data-cost-activity="'+escape(activity||'')+'" value="'+(value===null?'':value)+'" placeholder="Sin datos" '+(locked?'readonly title="'+(data.demo?'Ejemplo de demostración':sources.some(e=>e._derived||e._covered)?'Modifica la valoración de origen en Costes de partes':'Importe importado o con movimientos posteriores al corte')+'"':'')+'>';
}
function costCard(data,margin,pmi,progressData,scope,selected){
 const {entries,date,plan,forecasts}=data;
 const rows=selected?.rows||[],initial=selected?.initial;
 const costs=selected?.costs??new Map();
 const hasPlan=!!initial;
 // Initial costs follow the saved V0 calendar; projections use the live calendar.
 const raw=Array.isArray(data.ledger)?data.ledger:null;
 const actual=raw?root.TCExecutionCosts.actualTimeline(raw,date):new Map();
 if(!raw)for(const e of entries)if(e.kind==='actual'&&e.entry_date<=date)actual.set(e.entry_date,(actual.get(e.entry_date)||0)+Number(e.amount));
 if(data.worksheet?.worksheet_meta.input.actual_mode==='manual'){
  actual.clear();
  const checkpoints=new Map();
  for(const snapshot of [...root.TCCostSheet.history(forecasts,date)].reverse())if(snapshot.worksheet_meta.input.actual_mode==='manual'&&snapshot.worksheet_meta.actual_cost!==null)checkpoints.set(snapshot.as_of,snapshot.worksheet_meta.actual_cost);
  let previous=0;for(const [cut,value] of [...checkpoints].sort((a,b)=>a[0].localeCompare(b[0]))){actual.set(cut,value-previous);previous=value}
 }
 const manual=data.worksheet?.worksheet_meta.input.actual_mode==='manual';
 const realAtCut=manual?data.worksheetActual:raw?root.TCCostSheet.registeredActual(raw,date):actual.size?[...actual.values()].reduce((a,b)=>a+b,0):null;
 const projection=scope.allowSchedule?costProjection({plan,date,actual:realAtCut,forecast:margin.forecast,worksheet:data.worksheet,entries}):null;
 const end=projection?.end;
 const final=VALID(margin.forecast?.total_cost)?margin.forecast.total_cost:null;
 const initialEnd=hasPlan?rows.map(row=>row.end).sort().at(-1):null;
 const initialTotal=hasPlan?[...costs.values()].reduce((a,b)=>a+b,0):null;
 const displayedPhysical=progressData.progressProjection;
 const sameCut=plan===progressData.plan&&date===progressData.date;
 const estimate=rateCostProjection({date,actual:realAtCut,pmi,
  physicalAtCut:displayedPhysical&&(sameCut?displayedPhysical:curve(plan,date).projection),displayedPhysical,
  sameBaseline:!!initial&&(initial===margin.baseline||!!initial.id&&initial.id===margin.baseline?.id)});
 const dates=new Set([...actual.keys(),date]);
 if(end)dates.add(end);
 if(estimate)dates.add(estimate.end);
 if(hasPlan){
  const a=Math.min(...rows.map(row=>day(row.start)))-1,b=Math.max(...rows.map(row=>day(row.end)));
  if(b-a<=3660)for(let d=a;d<=b;d++)dates.add(iso(d));
 }
 let sum=0;
 const orderedDates=[...dates].sort();
 const initialPoints=hasPlan?initialCostSeries(rows,costs,selected?.calendar??plan.working_calendar,orderedDates,date):[];
 const points=orderedDates.map((d,i)=>{
  sum=Math.round((sum+(actual.get(d)||0))*100)/100;
  return {date:d,planned:hasPlan?initialPoints[i]:null,
   real:actual.has(d)||d===date&&actual.size?sum:null,forecast:d===end?final:null};
 });
 const max=costAxisLimit(Math.max(1,estimate?.total??0,initialTotal??0,...points.flatMap(p=>[p.planned,p.real,p.forecast]).filter(Number.isFinite)));
 const scale=n=>Number.isFinite(n)?n/max*100:null;
 const closings={
  planned:{date:initialEnd,value:scale(initialTotal)},
  updated:{date:end,value:scale(final)},
  cpi:{date:estimate?.end,value:scale(estimate?.total)}
 };
 const chart=hasPlan||actual.size||end||estimate?graph({cut:date,closings,
  points:points.map(p=>({date:p.date,planned:scale(p.planned),real:scale(p.real),forecast:scale(p.forecast)})),
  updated:projection?.points.map(p=>({date:p.date,updated:scale(p.value)})),
  trend:estimate?.points.map(p=>({date:p.date,real:scale(p.real)}))??[]
 },max):'';
 const endpoint=(key,label,amount,date,secondary='')=>`<div class="ec-cost-endpoint" data-cost-key="${key}"><dt><i class="ec-color-${key==='planned'?'blue':key==='updated'?'violet':'orange'}"></i>${label}</dt><dd${Number.isFinite(amount)&&euro(amount).length>=13?' data-long-amount':''}>${euro(amount)}</dd>${date||secondary?`<small>${date?`<time datetime="${date}">${escape(workDateLabel(date))}</time>`:''}${date&&secondary?' · ':''}${secondary}</small>`:''}</div>`;
 return `<section class="ec-card ec-cost"><h2>Curva S de costes</h2>
 <dl class="ec-lead-values"><div><dt><i class="ec-color-green"></i>Real acumulado</dt><dd>${euro(realAtCut)}</dd></div><div><dt>Plan inicial al corte</dt><dd>${euro(points.find(p=>p.date===date)?.planned)}</dd></div></dl>
 <p class="ec-source ec-cost-cut-date">Fecha de corte: <time datetime="${date}">${escape(workDateLabel(date))}</time></p>
 <dl class="ec-cost-endpoints" aria-label="Coste al cierre">${endpoint('planned','Plan inicial',initialTotal,initialEnd)}${endpoint('updated','Plan actualizado',final,end,final===null?'':!end?'Sin fecha de fin':!projection.points.length?'Sin reparto':'' )}${endpoint('cpi','Tendencia CPI',estimate?.total,estimate?.end)}</dl>${chart}</section>`;
}

function comparisonValue(value,format){
 if(value===null)return '<b>—</b>';
 const exact=format(value),match=exact.match(/^(.*?)\s*([€%])$/);
 if(!match)return '<b>'+escape(exact)+'</b>';
 const compact=match[2]==='€'&&Math.abs(value)>=1e6
  ?new Intl.NumberFormat('es-ES',{notation:'compact',maximumFractionDigits:1}).format(value):null;
 return '<b aria-label="'+escape(exact)+'" title="'+escape(exact)+'"><span aria-hidden="true" class="ec-bar-number'+(compact?' ec-bar-number-full':'')+'">'+escape(match[1])+'</span>'+
  (compact?'<span class="ec-bar-number ec-bar-number-compact" aria-hidden="true">'+escape(compact)+'</span>':'')+
  '<span class="ec-bar-unit" aria-hidden="true"> '+escape(match[2])+'</span></b>';
}
function comparison(title,values,format,initialSource){
 const min=Math.min(0,...values.filter(Number.isFinite)),max=Math.max(0,...values.filter(Number.isFinite)),span=max-min||1,base=-min/span*100;
 const labels=['Oferta','Plan inicial','<span class="ec-bar-label-full">Plan actualizado</span><abbr class="ec-bar-label-short" title="Plan actualizado">Previsto</abbr>'];
 return `<section><h3>${title}</h3><div class="compare-bars">${values.map((v,i)=>`<div>${comparisonValue(v,format)}<div class="bar-space" style="--zero:${base}%"><i style="bottom:${base+Math.min(v,0)/span*100}%;height:${Math.abs(v)/span*100}%;background:${title==='Márgenes'?(v<0?'#ae4141':'#197764'):['#8299ac','#367bb0','#18395a'][i]}"></i></div><small${i===1&&initialSource?` title="${escape(initialSource)}"`:''}>${labels[i]}</small></div>`).join('')}</div></section>`;
}
function progressCard(data,chart=curve(data.plan,data.date)){
 const {plan,date}=data,measurement=physicalMeasurement(plan,date);
 const readings=(data.reportMeasurements||[]).filter(point=>point.date<=date),historic=readings.length>0;
 if(historic)chart=reportProgressCurve(readings,date);
 const actual=historic?readings.at(-1).real:measurement.value,target=planned(plan,date);
 const partial=!historic&&actual!==null&&!measurement.complete,delta=actual===null||target===null||partial?null:actual-target;
 const rows=leaves(plan.phases||[]),measured=measurement.count;
 const last=historic?readings.at(-1).date:rows.flatMap(p=>(p.observations||[]).filter(o=>validObservation(o,date)).map(o=>o.date)).sort().at(-1);
 const count=historic?readings.length:0;
 const coverage=historic?(count+(count===1?' medición de parte':' mediciones de partes')):measured?`Medición en ${measured} de ${rows.length} partidas`:'Sin mediciones';
 const gap=delta===null?'':new Intl.NumberFormat('es-ES',{maximumFractionDigits:1,signDisplay:'exceptZero'}).format(delta)+' pp frente al plan';
 const milestone=(plan.phases||[]).filter(p=>p.milestone&&p.end>=date&&p.activity_status!=='done').sort((a,b)=>a.end.localeCompare(b.end))[0];
 const hasCurve=chart.points.some(p=>Number.isFinite(p.planned)||Number.isFinite(p.real));
 return `<section class="ec-card ec-progress" aria-labelledby="ecProgressTitle">
  <h2 id="ecProgressTitle">Avance físico</h2><small class="ec-source">${plan.baseline_at?'Planificación V'+(Number(plan.reference_version)||0):'Sin referencia de planificación aprobada'}</small>
 <p class="ec-source ec-progress-cut-date">Fecha de corte: <time datetime="${escape(date)}">${escape(workDateLabel(date))}</time></p>
 <dl class="ec-lead-values"><div><dt>${partial?'Avance confirmado (parcial)':'Real medido'}</dt><dd>${percent(actual)}</dd></div><div><dt>Previsto</dt><dd>${percent(target)}</dd></div></dl>
  ${gap?`<p class="ec-difference">${gap}</p>`:''}
  ${graph({...chart,cut:date,trend:chart.projection?chart.trend.filter(p=>p.date>=chart.projection.from):[]})}
 ${hasCurve?`<div class="ec-legend">${target===null?'':'<span><i class="ec-color-blue"></i>Plan · aproximación</span>'}${actual!==null?'<span><i class="ec-color-green"></i>'+ (partial?'Avance confirmado':'Real medido') +'</span>':''}${chart.projection?'<span><i class="ec-color-orange"></i>Tendencia aproximada</span>':''}</div>`:''}
 ${chart.projection?`<p class="ec-source">Fin estimado al 100 %: ${escape(workDateLabel(chart.projection.to))}</p>`:''}
  <p class="ec-source">${coverage}${last?' · Última medición '+escape(workDateLabel(last)):''}</p>
  ${data.measurementError?'<p class="ec-source" role="status">No se pudieron cargar las mediciones de partes.</p>':''}
  ${milestone?`<p class="ec-source">Próximo hito · ${escape(milestone.name)} · ${escape(workDateLabel(milestone.end))}</p>`:''}
 </section>`;
}
function partsDetail(data,f){
 const weights=data.forecastError?{weights:null,costs:[],reason:'Pendiente de cargar los costes planificados de referencia.'}:weightLib.derive(data.plan,data.entries,data.forecasts,data.date);
 if(!f.rows.length)return '<p>Esta obra todavía no tiene partidas en el Gantt.</p>';
 const percentage=v=>Number.isFinite(v)?new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(v)+' %':'Sin datos';
 const proposed=['approved','budget'].includes(weights.source)&&weights.weights?.some((w,i)=>Math.abs(w-f.rows[i].weight)>.005);
 const approved=!!marginLib.latest(data.forecasts,'baseline',data.date)&&weights.costs.length===f.rows.length;
 const rows=f.rows.map((r,i)=>`<tr><th scope="row">${escape(r.name)}</th><td>${percent(r.progress)}</td><td>${percentage(r.weight)}</td>
  ${proposed?`<td>${percentage(weights.weights[i])}</td>`:''}${approved?`<td>${euro(weights.costs[i])}</td>`:''}<td>${euro(r.budget)}</td><td>${euro(r.actual)}</td></tr>`).join('');
 const totalWeight=f.rows.reduce((n,r)=>n+r.weight,0);
 return `${data.worksheet?.worksheet_meta.input.actual_mode==='manual'?'<p class="ec-source">Real acumulado manual sin distribución por partidas.</p>':''}<div class="ec-table-scroll" tabindex="0" aria-label="Avance y costes por partida"><table class="ec-entry-table">
  <thead><tr><th scope="col">Partida</th><th>Avance real</th><th>Ponderación en Gantt</th>${proposed?'<th>Ponderación por coste</th>':''}${approved?'<th>Coste planificado</th>':''}<th>Coste de oferta</th><th>Coste real acumulado</th></tr></thead><tbody>${rows}</tbody>
  <tfoot><tr><th scope="row">Total</th><td>${percent(physical(data.plan,data.date))}</td><td>${percentage(totalWeight)}</td>${proposed?'<td>100 %</td>':''}${approved?`<td>${euro(weights.costs.reduce((a,b)=>a+b,0))}</td>`:''}<td>${euro(f.bac)}</td><td>${euro(f.ac)}</td></tr></tfoot></table></div>`;
}
function indicators(f,margin,pmi){
 return (pmi.validBaseline?'':'<p>Indicadores pendientes de costes planificados de referencia.</p>')+'<div class="ec-stats">'+metric('SPI · Plazo',decimal(pmi.spi),'Valor ganado / planificado')+metric('CPI · Coste',decimal(pmi.cpi),'Valor ganado / coste real')+
   metric('Valor planificado (PV)',euro(pmi.pv))+metric('Valor ganado (EV)',euro(pmi.ev))+metric('Coste real acumulado',euro(f.ac))+
   metric('Coste planificado de referencia (BAC)',euro(pmi.bac),margin.baseline?.approval_reference)+metric('Coste final por tendencia',euro(pmi.eacTrend),'BAC / CPI')+
   metric('Importe contratado',euro(f.contract))+metric('Certificado acumulado',euro(f.certified))+'</div>';
}
const certDraftEnabled=()=>typeof tcCertificationDraftEnabled==='function'&&tcCertificationDraftEnabled();
const summaryCut=data=>root.TCCostSheet.history(data.forecasts,data.date)[0]?.as_of??data.date;
async function refreshCertification(view){
 if(!validView(view)||view.data.demo||!certDraftEnabled())return;
 const data=view.data,cut=summaryCut(data),sequence=(view.certSequence||0)+1;view.certSequence=sequence;
 const current=()=>validView(view)&&view.page==='summary'&&view.certSequence===sequence&&summaryCut(data)===cut;
 try{
  if(!await root.TCCertificationDraft.availability(eliteRequest))throw Error('Copia V5 no disponible.');
  if(!current())return;
  const amount=await root.TCCertificationDraft.at(eliteRequest,view.id,cut);
  if(!current())return;
  data.certification={cut,amount,error:false};
 }catch{
  if(!current())return;
  data.certification={cut,amount:null,error:true};
 }
 const body=$('ecBody'),folds=[...body.querySelectorAll('details.ec-fold')];
 renderSummary(body,data);
 for(const fold of folds){if(fold.dataset.resourcePanel!==undefined)body.append(fold);else if(fold.id)body.querySelector('#'+CSS.escape(fold.id))?.replaceWith(fold);}
}
async function loadPartEstimates(view,body){
 const data=view.data,cut=summaryCut(data),token=Symbol();
 view.estimateToken=token;
 const current=()=>validView(view)&&view.page==='summary'&&view.estimateToken===token&&summaryCut(data)===cut;
 try{
  const reports=await readAll('elite_daily_reports','work_id=eq.'+encodeURIComponent(view.id)+'&report_date=lte.'+cut+'&jornal_estimates=neq.[]&order=report_date.asc,id.asc','id,user_id,work_id,report_date,activities,jornal_estimates');
  if(!current())return;
  if(reports.some(r=>r.work_id!==view.id||r.user_id!==view.owner))throw Error();
  data.estimateReports=reports;
  const html=partsEstimateCard(data.entries.raw||[],cut,reports);
  body.querySelector('.ec-parts-estimates')?.remove();
  if(html)body.querySelector('.comparison')?.insertAdjacentHTML('beforebegin',html);
 }catch{
  if(current()){
   $('ecRetry').hidden=false;
   $('ecLoadStatus').textContent+=' No se pudieron completar las estimaciones de Partes.';
  }
 }
}
function mountCertification(view){
 const host=$('ecCertificationDraft');
 if(!host||host.dataset.started||!certDraftEnabled()||view.data.demo)return;
 host.dataset.started='true';
 if(view.data.work.archived_at)return;
 root.TCCertificationDraft.mount(host,{request:eliteRequest,work:view.id,owner:view.owner,today:planningToday(),cut:summaryCut(view.data),
  guard:()=>validView(view)&&host.isConnected&&view.page==='entry'&&view.entrySection==='contract',
  onBusy:busy=>{view.saving=busy;if(validView(view))$('ecEntryToggle').disabled=busy},
  onSaved:()=>{view.data.certification=null;}
 });
}
function renderSummary(body,data){
 const progressData={...data},worksheet=root.TCCostSheet.history(data.forecasts,data.date)[0],ledger=data.entries.raw;
 if(ledger)data={...data,entries:root.TCExecutionCosts.activeAt(ledger,data.date),ledger};
 let worksheetActual=undefined;
 if(worksheet){
  const cut=worksheet.as_of,raw=ledger||data.entries;
  const entries=root.TCExecutionCosts.activeAt(raw,cut);
  worksheetActual=worksheet.worksheet_meta.input.actual_mode==='manual'?worksheet.worksheet_meta.actual_cost:root.TCCostSheet.registeredActual(raw,cut);
  const total=worksheet.worksheet_meta.totals.updated;
  const meta={...worksheet.worksheet_meta,actual_cost:worksheetActual,remaining_cost:worksheetActual===null||total===null||total<worksheetActual?null:Math.round((total-worksheetActual)*100)/100,
   totals:{...worksheet.worksheet_meta.totals,updated:total!==null&&worksheetActual!==null&&total<worksheetActual?null:total}};
  // The financial cutoff uses the reference approved by that date, not the one used by today's physical view.
  const source=data.originalPlan||data.plan;
  const atCut=root.TCGanttVersions?.activePlan(source,cut)||source;
  const plan={...atCut,working_calendar:data.plan.working_calendar};
  const baselineDay=referenceDay(plan.baseline_at);
  if(plan.baseline_at&&(!baselineDay||baselineDay>cut)){plan.baseline=[];plan.baseline_at=null;}
  data={...data,plan,date:cut,entries,ledger:raw,worksheet,worksheetActual,forecasts:data.forecasts.map(r=>r.id===worksheet.id?{...r,worksheet_meta:meta}:r)};
 }
 // The worksheet cutoff is the single economic and physical snapshot date.
 // Keep the already visible physical card and its later refresh on this same plan/version.
 progressData.date=data.date;progressData.plan=data.plan;
 const stamp=body.closest('#ecPanel')?.querySelector('.ec-cutoff time');
 if(stamp){stamp.dateTime=data.date;stamp.textContent=workDateLabel(data.date)}
 const alignedCurve=curve(progressData.plan,progressData.date);
 progressData.progressProjection=alignedCurve.projection;
 progressData.progressPlan=progressData.plan;
 progressData.progressHtml=progressCard(progressData,alignedCurve);
 const f=finance(data.plan,data.entries,data.date);
 if(!data.demo&&certDraftEnabled())f.certified=data.certification?.cut===data.date?data.certification.amount:null;
 if(worksheetActual!==undefined)applyWorksheetAmounts(f,worksheet.worksheet_meta,worksheetActual);
 const versionRows=root.TCGanttVersions?.refs(data.originalPlan||data.plan)||[];
 const contractReference=root.TCGanttVersions?.latest(root.TCGanttVersions.refs(data.plan).filter(v=>!v.approved_date||v.approved_date<=data.date),'contractual');const inputs={records:data.forecasts,date:data.date,offerCost:f.bac,contract:f.contract,planningVersions:versionRows,...(contractReference&&!contractReference.legacy?{offerEconomicId:contractReference.economic_id||null,offerReferenceLabel:`Contractual V${contractReference.version} · Aprobada`,offerScope:contractReference.scope}:{}),...(Object.hasOwn(data.plan,'reference_economic_id')?{referenceEconomicId:data.plan.reference_economic_id,plannedReferenceLabel:`Planificación V${data.plan.reference_version} · Aprobada`,plannedScope:data.plan.reference_scope}:{})},margin=marginLib.summary(inputs);
 // Only an explicitly entered total can replace coverage by actual activity postings.
 const manualActual=worksheet?.worksheet_meta.input.actual_mode==='manual'?worksheetActual:undefined;
 const pmi=marginLib.evm(data.plan,data.entries,data.date,margin.baseline,manualActual);
 const scope=marginLib.worksheetComparison(margin.forecast?worksheet:null,versionRows,progressData.plan.reference_scope);
 const scopeInfo=(scope.label?`<p class="ec-source">Previsión guardada con ${escape(scope.label)}${scope.scope?' · '+escape(scope.scope):''}</p>`:'')+
  (scope.note?`<p class="ec-source" data-ec-scope-note>${escape(scope.note)}</p>`:'');
 const comparisonResult=marginLib.closingCostComparison(worksheet,versionRows,data.forecasts,data.date,scope,margin);
 const costDelta=comparisonResult.difference;
 const comparisonNote=data.forecastError?'':Number.isFinite(costDelta)
  ?'<p class="ec-source" data-ec-cost-comparison>'+escape(new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',signDisplay:'exceptZero',maximumFractionDigits:2}).format(costDelta))+' frente al plan inicial</p>'
  :comparisonResult.reason==='basis'?'<p class="ec-source" data-ec-cost-comparison>Indirectos no comparables entre el plan inicial y el actualizado.</p>'
  :comparisonResult.reason==='unverified'&&scope.initialRelation!=='unknown'?'<p class="ec-source" data-ec-cost-comparison>No se ha podido confirmar la referencia del coste inicial.</p>':'';
 const changedPlan=marginLib.approvedRevisionComparison(worksheet,versionRows,data.forecasts,data.date,scope,margin);
 const changeDetail=()=>{
  if(!changedPlan)return '';
  const signed=new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',signDisplay:'exceptZero',maximumFractionDigits:2});
  const via='V'+changedPlan.to;
  return '<div class="ec-stats" data-ec-revision-comparison>'+
   metric('Cambio del plan aprobado · V0 → '+via,signed.format(changedPlan.revisionDifference))+
   metric('Desviación prevista frente a '+via,signed.format(changedPlan.executionDifference))+'</div>';
 };
 const pending='<p>Previsiones pendientes de cargar.</p>';
 const original=data.originalPlan||data.plan;
 const selected=costInitialReference(original,data.forecasts,data.date,marginLib);
 const opening=initialBarReference(original,selected,margin,marginLib);
 const initialScope=(original.reference_versions||[]).find(v=>v.kind==='planned'&&v.version===0&&v.status==='approved')?.scope;
 const indirects=data.forecastError?pending:marginLib.indirectHTML(opening.label?{...inputs,plannedReferenceLabel:opening.label,plannedScope:initialScope}:inputs,{...margin,initial:opening.record});
 const sections=[
  ['ecForecast','Desglose de la previsión de cierre',()=>data.forecastError?pending:marginLib.forecastDetail(margin.forecast,margin.kPercent,f.contract)+changeDetail()],
  ['ecParts','Avance, ponderación y costes por partida',()=>partsDetail(data,f)],
  ['ecIndicators','Costes e indicadores de plazo y coste',()=>indicators(f,margin,pmi)],
  ['ecHistory','Historial de márgenes y previsiones',()=>data.forecastError?pending:marginLib.marginHistory(data.forecasts,data.date,margin)]
 ];
 const costsHTML=costCard(data,margin,pmi,progressData,scope,selected);
 const partsEstimatesHTML=data.ledger?partsEstimateCard(data.ledger,data.date,data.estimateReports):'';
 const detailsHTML='<section class="ec-card comparison"><h2>Previsión de cierre</h2>'+(worksheet?'<p class="ec-source">Corte económico: '+escape(workDateLabel(data.date))+'</p>':'')+scopeInfo+'<div class="compare-pair">'+
  comparison('Márgenes',[margin.offerMargin,opening.percent,margin.forecast?margin.currentMargin:null],percent,opening.source)+
  comparison('Costes',[margin.offerCostWithK,opening.total,margin.forecast?margin.finalCost:null],euro,opening.source)+'</div>'+comparisonNote+indirects+'</section>'+
  '<section class="ec-card"><h2>Plazo y coste</h2><div class="brief-values">'+metric('Plazo · SPI',decimal(pmi.spi))+metric('Coste · CPI',decimal(pmi.cpi))+'</div></section>'+
  '<section class="ec-card"><h2>Certificación y contrato</h2><div class="brief-values">'+metric('Precio de venta',euro(f.contract))+metric('Certificado acumulado',euro(f.certified),f.contract>0&&f.certified!=null?percent(f.certified/f.contract*100):'')+'</div>'+(certDraftEnabled()&&data.certification?.error?'<p role="status">No se pudo consultar la certificación.</p>':'')+'</section>'+
  sections.map(([id,title])=>`<details id="${id}" class="ec-card ec-fold"><summary>${title}</summary><div></div></details>`).join('');
 // Keep the already visible chart in place when only the economic data arrives.
 const placeholder=body.querySelector('[data-ec-costs-loading]');
 if(placeholder&&placeholder.previousElementSibling===progressData.firstProgressCard&&progressData.firstProgressPlan===progressData.plan){
  placeholder.outerHTML=costsHTML;
  body.insertAdjacentHTML('beforeend',partsEstimatesHTML+detailsHTML);
 }else body.innerHTML='<div class="ec-overview">'+progressData.progressHtml+costsHTML+'</div>'+partsEstimatesHTML+detailsHTML;
 progressData.firstProgressCard=null;progressData.firstProgressPlan=null;
 for(const [id,,renderDetail] of sections){
  const fold=$(id);
  fold.ontoggle=()=>{if(fold.open){fold.lastElementChild.innerHTML=renderDetail();fold.ontoggle=null}};
 }
}
function entryIcon(path){return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="'+path+'"/></svg>'}
function entryPage(data,saleRetry=false){
 const f=finance(data.plan,data.entries,data.date),locked=data.demo||data.entriesError||data.forecastError||workFinalized(data.work);
 const rows=f.rows.map(r=>`<tr><th scope="row">${escape(r.name)}</th><td>${inputCell(data,'budget',r.id,r.budget,r.name)}</td><td>${inputCell(data,'actual',r.id,r.actual,r.name)}</td></tr>`).join('');
 return `<section class="ec-card ec-entry" aria-labelledby="ecEntryTitle">
  <button type="button" class="light ec-entry-back" id="ecEntryBack" hidden>← Ingreso de datos</button><h2 id="ecEntryTitle" tabindex="-1">Ingreso de datos</h2>
  <div id="ecEntryMenu" class="ec-entry-actions">
   ${data.demo||data.work.archived_at?'':`<button type="button" id="ecWorkEdit" class="light">${entryIcon('M4 20h4L20 8l-4-4L4 16zM13 7l4 4')}Datos de la obra</button>`}
   ${!data.demo&&(!data.work.archived_at||workFinalized(data.work))?`<button type="button" id="ecWorkLifecycle" class="light">${workFinalized(data.work)?'Reactivar obra':'Finalizar obra'}</button>`:''}
   ${data.demo?'':`<button type="button" id="ecWorkDelete" class="light">Eliminar obra</button>`}
   ${data.demo?'':`<button type="button" id="ecCompanies" class="light">${entryIcon('M4 20V6l10-3v17m0-11h6v11M2 20h20M8 8h2m-2 4h2')}Empresas asignadas</button>`}
   <button type="button" id="ecDirects" class="light" data-entry-page="costs"${workFinalized(data.work)?' disabled':''}>${entryIcon('M18 5c-7-5-12 1-12 7s5 11 12 7M3 10h11M3 14h10')}Costes directos</button>
   ${data.demo?'':`<button type="button" id="ecReportCosts" class="light"${locked?' disabled':''}>${entryIcon('M5 3h14v18H5zM8 7h8M8 11h8M8 15h5')}Costes de partes</button>`}
   <button type="button" id="ecKEdit" class="light"${locked?' disabled':''}>${entryIcon('M3 7h8m4 0h6M3 17h3m4 0h11M11 4h4v6h-4zM6 14h4v6H6z')}Costes indirectos · factor K</button>
   <button type="button" id="ecWeightsEdit" class="light"${locked||!f.rows.length?' disabled':''}>${entryIcon('M3 19h18M6 15V9m6 6V4m6 11v-4')}Ponderación de partidas</button>
   <button type="button" id="ecContractValues" class="light" data-entry-page="contract">${entryIcon('M5 3h14v18H5zM8 7h8M8 11h8M8 15h5')}Certificación y contrato</button>
  </div>
  <fieldset id="ecEntryFields"${locked?' disabled':''}><legend class="sr-only">Datos de la obra</legend>
   <div data-entry-section="costs" hidden>
    ${data.demo?'<p class="small">Ejemplo de demostración. La planilla se edita dentro de una obra.</p>':'<div id="ecSheetMount"></div>'}
   </div>
   <div data-entry-section="contract" hidden>
    <div class="ec-contract-fields"><label>Precio de venta (€)${inputCell(data,'contract',null,f.contract)}</label>${certDraftEnabled()&&!data.demo?'':`<label>Certificado acumulado (€)${inputCell(data,'certified',null,f.certified)}</label>`}</div><button type="button" class="light" id="ecConfirmSale"${saleRetry?'':' hidden'}>Comprobar guardado del precio</button>${certDraftEnabled()&&!data.demo?'<div id="ecCertificationDraft"></div>':''}
   </div>
  </fieldset><p id="ecCellStatus" role="status" aria-live="polite"></p></section>`;
}
function entrySection(view,section=null,focus=false,render=false){
 if(!validView(view)||(view.saving&&!render))return;
 view.entrySection=section;
 const titles={costs:'Costes directos',contract:'Certificación y contrato'};
 $('ecEntryTitle').textContent=titles[section]||'Ingreso de datos';
 $('ecEntryMenu').hidden=!!section;$('ecEntryBack').hidden=!section;
 document.querySelectorAll('[data-entry-section]').forEach(el=>el.hidden=el.dataset.entrySection!==section);
 if(section==='costs')mountCostSheet(view);
 if(section==='contract')mountCertification(view);
 if(focus)$('ecEntryTitle').focus({preventScroll:true});
}
function mountCostSheet(view){
 const host=$('ecSheetMount');if(!host||host.dataset.sheetStarted||view.data.demo||view.data.entriesError||view.data.forecastError)return;
 host.dataset.sheetStarted='true';
 root.TCCostSheetUI.mount(host,{workId:view.id,owner:view.owner,date:planningToday(),guard:()=>validView(view),onDirty:()=>{view.sheetDirty=true},onBusy:busy=>{view.saving=busy;if(validView(view))$('ecEntryToggle').disabled=busy},onSaved:async()=>{
  const [entries,forecasts]=await Promise.all([readEntries(view.id),readForecasts(view.id)]);if(!validView(view))return;
  view.data.entries=entries;view.data.forecasts=forecasts;
  const weighting=await root.tcReweightGantt?.(view.id,forecasts,entries);if(!validView(view))return;
  setSummaryPlan(view.data,planOf(view.id));
  view.saving=false;view.sheetDirty=false;showPage(view,'entry');$('ecCellStatus').textContent=weighting?.error?'Costes guardados. Ponderación pendiente: '+weighting.error:weighting?.manual?'Costes guardados. Se mantiene la ponderación manual.':'Costes guardados.';
 }});
}
async function openWorkCompanies(view){
 if(!validView(view)||view.data.demo)return;
 const work=view.data.work;
 const dialog=dialogForm(`<div class="tc-catalog"><div class="top"><h2>Empresas asignadas</h2><button id="closeTask" aria-label="Volver al ingreso de datos" class="light" type="button">Volver</button></div><p class="small">${escape(work.name)}</p><div id="ecCompanyList" role="status">Cargando empresas…</div>${work.archived_at?'':'<button id="ecCompanyNew" type="button" class="dark" disabled>+ Asignar empresa</button>'}</div>`);
 const current=()=>dialog.isConnected&&validView(view);
 const list=dialog.querySelector('#ecCompanyList'),add=dialog.querySelector('#ecCompanyNew');
 const reopen=()=>openWorkCompanies(view);
 dialog.querySelector('#closeTask').onclick=()=>{if(current())closeTaskDialog()};
 const edit=id=>{if(current())editWorkContractor(id,null,{workId:view.id,onSaved:reopen,onBack:reopen})};
 try{
  const rows=await readAll('elite_work_contractors','work_id=eq.'+encodeURIComponent(view.id)+'&order=created_at.asc,id.asc');
  if(!current())return;
  const active=rows.filter(row=>!row.unlinked_at),history=rows.filter(row=>row.unlinked_at);
  WORK_CONTRACTORS=WORK_CONTRACTORS.filter(row=>row.work_id!==view.id).concat(active);
  const groups=new Map(),names=new Map(CONTRACTORS.map(company=>[company.id,company.name]));
  for(const row of active){
   const key=row.contractor_id||row.id;
   if(!groups.has(key))groups.set(key,{name:assignmentDisplayName(row,names),rows:[]});
   groups.get(key).rows.push(row);
  }
  const plannedDate=value=>{const key=String(value||'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(key)&&Number.isFinite(Date.parse(key+'T00:00:00Z'))?workDateLabel(key):''};
  const summary=row=>{
   const from=plannedDate(row.entry_date),to=plannedDate(row.planned_end);
   const quantity=row.planned_quantity==null?'':'Cantidad prevista: '+new Intl.NumberFormat('es-ES',{maximumFractionDigits:3}).format(Number(row.planned_quantity))+' '+(row.concept_unit||'');
   const period=from&&to?'Periodo previsto: '+from+' – '+to:from?'Entrada prevista: '+from:to?'Fin previsto: '+to:'';
   return {title:row.concept_name||row.activity_name||'Asignación general a obra',details:[row.concept_name?row.activity_name:'',quantity,period].filter(Boolean).join(' · ')};
  };
  const label=row=>{const item=summary(row);return `<b>${escape(item.title)}</b>${item.details?`<span class="small">${escape(item.details)}</span>`:''}`};
  list.innerHTML=[...groups.values()].sort((a,b)=>a.name.localeCompare(b.name,'es')).map(group=>`<section class="ec-company-group"><h3>${escape(group.name)}</h3><div class="tc-catalog-list">${group.rows.map(row=>`<div class="ec-assignment-actions">${work.archived_at?`<p>${label(row)}</p>`:`<button type="button" class="light" data-ec-assignment="${escape(row.id)}">${label(row)}</button>`}<button type="button" class="light" data-ec-terms="${escape(row.id)}">Historial de precios</button></div>`).join('')}</div></section>`).join('')||'<p class="small">Sin empresas asignadas.</p>';
  if(history.length){
   const date=new Intl.DateTimeFormat('es-ES',{dateStyle:'short',timeZone:'Europe/Madrid'});
   list.insertAdjacentHTML('beforeend',`<details><summary>Asignaciones retiradas (${history.length})</summary><ul>${history.map(row=>`<li>${escape(row.name)} · ${escape([summary(row).title,summary(row).details].filter(Boolean).join(' · '))} · ${date.format(new Date(row.unlinked_at))} <button type="button" class="light" data-ec-terms="${escape(row.id)}">Historial de precios</button></li>`).join('')}</ul></details>`);
  }
  list.querySelectorAll('[data-ec-assignment]').forEach(button=>button.onclick=()=>edit(button.dataset.ecAssignment));
  const termsStatus=document.createElement('p');
  termsStatus.className='status err';termsStatus.setAttribute('role','status');
  list.append(termsStatus);
  const buttons=[...list.querySelectorAll('[data-ec-terms]')];
  let openingTerms=false;
  for(const button of buttons)button.onclick=async()=>{
   if(!current()||openingTerms)return;
   openingTerms=true;buttons.forEach(b=>b.disabled=true);termsStatus.textContent='';
   const id=button.dataset.ecTerms,workId=view.id,owner=view.owner;
   try{
    const query='work_id=eq.'+encodeURIComponent(workId)+'&id=eq.'+encodeURIComponent(id)+'&user_id=eq.'+encodeURIComponent(owner);
    const fresh=await readAll('elite_work_contractors',query);
    if(!current())return;
    if(fresh.length!==1||fresh[0].id!==id||fresh[0].work_id!==workId||fresh[0].user_id!==owner){
     termsStatus.textContent='La asignación ya no está disponible. Volvé a abrir Empresas asignadas.';
     return;
    }
    // A row retired in the meantime must open as history, never as an editable rate.
    root.TCCompanyTerms.open(fresh[0],{guard:()=>validView(view),onBack:reopen,readOnly:true,splitReady:true});
   }catch{
    if(current())termsStatus.textContent='No se pudieron cargar las condiciones vigentes. Volvé a abrir el historial.';
   }finally{
    openingTerms=false;if(current())buttons.forEach(b=>b.disabled=false);
   }
  };
  if(add){add.disabled=false;add.onclick=()=>edit(null)}
 }catch(error){if(current()){list.textContent='No se pudieron cargar las empresas de la obra. '+error.message;const retry=document.createElement('button');retry.type='button';retry.className='light';retry.textContent='Reintentar';retry.onclick=()=>{if(current())reopen()};list.append(retry)}}
}
function permitCostExit(view,destination){
 if(!validView(view)||view.saving)return false;
 if(view.sheetDirty){
  if(!confirm('Hay cambios de costes sin guardar. ¿Descartarlos y '+destination+'?'))return false;
  view.sheetDirty=false;
 }
 return true;
}
function showPage(view,page,focus=false){
 if(!validView(view))return;
 if(page!=='entry'&&!permitCostExit(view,'volver al resumen'))return;
 view.page=page;
 const entry=page==='entry',body=$('ecBody'),toggle=$('ecEntryToggle'),data=view.data;
 const cutLabel=view.host.querySelector('.ec-cutoff');if(cutLabel)cutLabel.hidden=entry;
 toggle.className=entry?'light':'dark';
 toggle.textContent=entry?'Volver al resumen':'Ingresar datos';
 if(entry)body.innerHTML=entryPage(data,!!view.pendingSale);else {
 renderSummary(body,data);void refreshCertification(view);
 if(!data.demo&&!data.entriesError)void loadPartEstimates(view,body);
 if(!data.demo)root.TCResourceCalendar?.mount(body,{work:view.id,date:data.date,valid:()=>validView(view)&&view.page!=='entry',read:()=>readAll('elite_daily_reports','work_id=eq.'+encodeURIComponent(view.id)+'&report_date=lte.'+data.date+'&order=report_date.asc,id.asc')});
 }

 if(focus){const title=body.querySelector('h2');if(title){title.tabIndex=-1;title.focus({preventScroll:true})}}
 if(entry){
  if($('ecCompanies'))$('ecCompanies').onclick=()=>openWorkCompanies(view);
  if($('ecReportCosts'))$('ecReportCosts').onclick=()=>root.TCExecutionCosts.open(view.id,{guard:()=>validView(view),onSaved:async()=>{if(!validView(view))return;try{const entries=await readEntries(view.id);if(validView(view)){view.data.entries=entries;showPage(view,view.page)}}catch(e){if(validView(view)){$('ecLoadStatus').textContent='No se pudo actualizar el resumen. Actualiza antes de continuar.';$('ecRetry').hidden=false;view.data.entriesError=true}}}});

  if($('ecWorkEdit'))$('ecWorkEdit').onclick=()=>{if(validView(view)&&!view.saving)openWorkForm(view.id)};
  if($('ecWorkLifecycle'))$('ecWorkLifecycle').onclick=event=>{
   if(validView(view)&&!view.saving&&!view.sheetDirty)setWorkFinalized(view.id,event.currentTarget,()=>validView(view));
  };
  if($('ecWorkDelete'))$('ecWorkDelete').onclick=()=>{if(validView(view)&&!view.saving&&!view.sheetDirty)confirmDeleteWork(view.id);};

  $('ecEntryBack').onclick=()=>entrySection(view,null,true);
  body.querySelectorAll('[data-entry-page]').forEach(button=>button.onclick=()=>entrySection(view,button.dataset.entryPage,true));
  entrySection(view,view.entrySection||null,false,true);
 }else view.entrySection=null;
 if(!entry||data.demo||data.entriesError||data.forecastError)return;
 $('ecKEdit').onclick=()=>openMarginForm(view,data.plan,data.entries,data.forecasts,'k_setting');
 $('ecWeightsEdit').onclick=()=>openWeightsForm(view,data.plan,data.entries,data.forecasts);
 body.querySelectorAll('[data-cost-kind]:not([readonly])').forEach(input=>input.onchange=()=>saveCell(view,input));
 const confirmSale=$('ecConfirmSale'),saleInput=body.querySelector('[data-cost-kind="contract"]:not([readonly])');
 if(confirmSale&&saleInput)confirmSale.onclick=()=>saveCell(view,saleInput);
}
async function saveSale(view,input,total,sources){
 const status=$('ecCellStatus'),fields=$('ecEntryFields'),retry=$('ecConfirmSale'),cut=view.data.date;
 const scope={id:view.id,owner:view.owner,cut};
 const rowsOf=entries=>entries.filter(r=>r.kind==='contract'&&r.activity_id==null);
 const read=async pending=>{
  const entries=await readEntries(view.id);
  return {entries,state:saleSaveState(pending.before,rowsOf(entries),pending.total,scope)};
 };
 const failed='No se pudo confirmar el precio. Pulsa Comprobar guardado del precio.';
 const conflict='El precio o su origen cambió. Actualiza antes de volver a guardar.';
 const finish=entries=>{view.data.entries=entries;view.pendingSale=null;retry.hidden=true;input.value=String(total);status.textContent='Importe guardado.'};
 view.saving=true;fields.disabled=true;$('ecEntryToggle').disabled=true;
 try{
  if(view.pendingSale){
   status.textContent='Comprobando guardado del precio…';
   const checked=await read(view.pendingSale).catch(()=>null);
   if(!validView(view))return;
   if(!checked)throw Error(failed);
   if(checked.state==='saved'){
    if(view.pendingSale.total!==total)throw Error('El precio anterior quedó guardado. El nuevo no se envió. Actualiza antes de cambiarlo.');
    finish(checked.entries);return;
   }
   if(checked.state!=='unchanged')throw Error(conflict);
   view.pendingSale=null;
  }
  status.textContent='Guardando…';
  let response;
  try{
   response=await eliteRequest('/rest/v1/rpc/tc_set_manual_cost',{method:'POST',body:JSON.stringify({target_work:view.id,target_activity:null,target_kind:'contract',expected_rows:sources,new_total:total})});
  }catch(error){
   if(error.status>=400&&error.status<500&&error.status!==408)throw error;
  }
  if(!validView(view))return;
  view.pendingSale={before:sources,total};retry.hidden=false;
  const checked=await read(view.pendingSale).catch(()=>null);
  if(!validView(view))return;
  if(!checked)throw Error(failed);
  if(checked.state==='saved'||checked.state==='unchanged'&&sources.length>0&&response!=null&&Number(response)===total&&
   Math.round(Number(sources[0].amount)*100)===Math.round(total*100)&&sources.slice(1).every(row=>Number(row.amount)===0)){
   finish(checked.entries);return;
  }
  throw Error(checked.state==='conflict'?conflict:failed);
 }catch(error){if(validView(view)){status.textContent=error.message;$('ecRetry').hidden=false}}
 finally{view.saving=false;fields.disabled=false;if(validView(view))$('ecEntryToggle').disabled=false}
}
async function saveCell(view,input){
 if(!validView(view)||view.saving)return;
 const raw=input.value.trim(),total=Number(raw),activity=input.dataset.costActivity||null,kind=input.dataset.costKind;
 const status=$('ecCellStatus'),fields=$('ecEntryFields');
 if(!raw||!VALID(total)||total>1e10||input.validity?.stepMismatch){status.textContent='Introduce un importe entre 0 y 10.000.000.000 con un máximo de dos decimales.';return}
 const matches=e=>e.kind===kind&&(e.activity_id||null)===activity;
 const sources=view.data.entries.filter(matches).sort((a,b)=>a.id.localeCompare(b.id)).map(e=>({id:e.id,amount:Number(e.amount),source_name:e.source_name}));
 if(kind==='contract'&&activity===null)return saveSale(view,input,total,sources);
 view.saving=true;fields.disabled=true;$('ecEntryToggle').disabled=true;status.textContent='Guardando…';
 try{
  await eliteRequest('/rest/v1/rpc/tc_set_manual_cost',{method:'POST',body:JSON.stringify({target_work:view.id,target_activity:activity,target_kind:kind,expected_rows:sources,new_total:total})});
  if(!validView(view))return;
  const live=await readEntries(view.id);if(!validView(view))return;
  const verified=live.filter(matches);
  if(!verified.length||Math.abs(verified.reduce((n,e)=>n+Number(e.amount),0)-total)>.001)throw Error('No se verificó el importe. Actualiza antes de reintentar.');
  view.data.entries=live;input.value=String(total);status.textContent='Importe guardado.';
  if(view.page!=='entry')showPage(view,view.page);
 }catch(e){if(validView(view)){status.textContent=e.message;if(view.page==='entry')$('ecRetry').hidden=false}}
 finally{view.saving=false;fields.disabled=false;if(validView(view))$('ecEntryToggle').disabled=false}
}
async function show(id=DEMO,page='summary'){
 const demo=id===DEMO,sample=demo?example():null,work=sample?.work||NATIVE_WORKS.find(w=>w.id===id);
 if(!work){works();return}
 if(!demo&&(!session?.user?.id||!session.access_token))return;
 mode='works';selectSection('works');workDetailId=demo?null:id;$('title').textContent='Panel de Control';
 const options=[...NATIVE_WORKS.filter(w=>!w.archived_at||w.id===id),{id:DEMO,name:'Prueba (ejemplo)'}];
 const date=sample?.date||planningToday();
 $('content').innerHTML=`<section class="ec-panel-root" id="ecPanel"><div class="tc-tool-sticky">${controlPanelTabs(true)}
  <div class="ec-actions"><label>Obra<select id="ecWork">${options.map(w=>`<option value="${escape(w.id)}" ${w.id===id?'selected':''}>${escape(w.name)}</option>`).join('')}</select></label>
  <button type="button" id="ecEntryToggle" class="dark" aria-controls="ecBody" disabled>Ingresar datos</button></div></div>
  <div class="ec-context"><span class="ec-cutoff">Avance físico al <time datetime="${date}">${workDateLabel(date)}</time></span>${demo?'<span class="ec-demo-label">Datos de ejemplo · Solo lectura</span>':''}</div>
  <div id="ecLoadStatus" role="status"></div><button type="button" id="ecRetry" class="light" hidden>Actualizar datos</button>
  <div id="ecBody"><p role="status">Cargando el avance de la obra…</p></div></section>`;
 const view={id,owner:session?.user?.id,epoch:sessionEpoch,host:$('ecPanel'),page:page==='weights'?'entry':page,saving:false};
 $('ecWork').onchange=e=>{
  const field=e.currentTarget,selected=field.value;
  if(selected===view.id)return;
  if(!permitCostExit(view,'cambiar de obra')){field.value=view.id;return;}
  return show(selected);
 };
 $('tcWorksTab').onclick=()=>{if(permitCostExit(view,'volver a Obras'))openWorkPortfolio()};
 $('tcAdvanceTab').onclick=()=>{if(view.data&&!view.saving)showPage(view,'summary')};
 $('ecRetry').onclick=()=>{if(permitCostExit(view,'actualizar los datos'))return show(id,view.page)};
 const data={work,date,demo,entries:[],forecasts:[],entriesError:false,forecastError:false};
 setSummaryPlan(data,sample?.plan||planOf(id));
 const chart=curve(data.plan,data.date);
 data.progressPlan=data.plan;data.progressProjection=chart.projection;data.progressHtml=progressCard(data,chart);
 if(!demo){
  const body=$('ecBody');
  body.innerHTML='<div class="ec-overview">'+data.progressHtml+'<section class="ec-card" data-ec-costs-loading><p role="status">Cargando costes y previsiones…</p></section></div>';
  data.firstProgressCard=body.querySelector('.ec-progress');data.firstProgressPlan=data.plan;
 }
 // Query only explicit work-level measurements, never notes, resource rows or activity percentages.
 const history=!demo&&lacksActivities(data.plan)?(async()=>{
  try{
   const rows=await readAll('elite_daily_reports','work_id=eq.'+encodeURIComponent(id)+'&report_date=lte.'+date+'&progress_pct=not.is.null&order=report_date.asc,id.asc','id,user_id,work_id,report_date,progress_pct');
   if(rows.some(r=>r.work_id!==id||r.user_id!==view.owner))throw Error('Mediciones de otra obra.');
   const readings=reportMeasurements(rows,date);
   if(validView(view)&&readings.length){data.reportMeasurements=readings;refreshProgress()}
  }catch{
   if(validView(view)){
    data.measurementError=true;refreshProgress();
    $('ecRetry').hidden=false;
   }
  }
 })():null;
 function refreshProgress(){
  if(view.data&&view.page==='summary'&&summaryCut(data)!==data.date){
   const cut=summaryCut(data),old=$('ecBody').querySelector('.ec-progress');
   if(old)old.outerHTML=progressCard({...data,date:cut});
   return;
  }
  const currentCurve=curve(data.plan,data.date);
  data.progressProjection=currentCurve.projection;
  data.progressHtml=progressCard(data,currentCurve);
  const old=$('ecBody').querySelector('.ec-progress');
  if(old){old.outerHTML=data.progressHtml;if(old===data.firstProgressCard)data.firstProgressCard=$('ecBody').querySelector('.ec-progress')}
 }
 if(demo){
  data.entries=sample.entries;
  data.forecasts=[
   {snapshot_type:'offer',as_of:'2026-11-01',total_cost:90000,forecast_revenue:118000},
   {snapshot_type:'pm_initial',as_of:'2026-11-02',total_cost:94000,forecast_revenue:118000},
   {snapshot_type:'baseline',as_of:'2026-11-02',total_cost:94000,approval_reference:'Ejemplo ficticio',activity_costs:[{activity_id:'prueba-0',amount:13000},{activity_id:'prueba-1',amount:38000},{activity_id:'prueba-2',amount:31000},{activity_id:'prueba-3',amount:12000}]},
   {snapshot_type:'forecast',as_of:'2026-11-24',total_cost:99000,actual_cost:63500,remaining_cost:35500,forecast_revenue:118000,activity_costs:[{activity_id:'prueba-2',remaining_cost:17000},{activity_id:'prueba-3',remaining_cost:18500}]}
  ];
 }else{
  const [ledger,forecasts]=await Promise.allSettled([readEntries(id),readForecasts(id)]);
  if(!validView(view))return;
  data.entriesError=ledger.status==='rejected';data.forecastError=forecasts.status==='rejected';
  data.entries=ledger.value||[];data.forecasts=forecasts.value||[];
  if(data.entriesError||data.forecastError){
   const missing=[data.entriesError&&'costes',data.forecastError&&'previsiones'].filter(Boolean).join(' y ');
   $('ecLoadStatus').textContent='No se pudieron cargar los datos de '+missing+'. Actualiza para volver a intentar.';
   $('ecLoadStatus').className='ec-warning';$('ecRetry').hidden=false;
  }
 }
 view.data=data;
 const toggle=$('ecEntryToggle');toggle.disabled=false;
 toggle.onclick=()=>{if(view.saving)return;showPage(view,view.page==='entry'?'summary':'entry',true)};
 showPage(view,view.page);
 if(page==='weights'&&!demo&&!data.entriesError&&!data.forecastError)openWeightsForm(view,data.plan,data.entries,data.forecasts);
 await history;
}

function openWeightsForm(view,plan,entries,forecasts){
 if(!validView(view)||view.saving)return;
 const on=planningToday(),current=planOf(view.id),base=weightLib.derive(current,entries,forecasts,on);
 const currentLeaves=weightLib.leaves(current.phases),originalWeights=currentLeaves.map(p=>Number(p.weight));
 if(!currentLeaves.length){statusMessage('Primero crea las partidas del Gantt.',true);return}
 let weights=base.weights&&base.weights.length===currentLeaves.length?[...base.weights]:[...originalWeights];
 let method=base.source==='manual'?'manual':'cost';
 let costSnapshot=weightLib.derive(current,entries,forecasts,on,false);
 const economicSources=['approved','budget','forecast','worksheet_forecast','worksheet_planned','worksheet_offer'];
 if(!economicSources.includes(costSnapshot.source)){
  const calendar=tcCalendarForWork(view.id);
  const durationValues=currentLeaves.map(p=>root.TCWorkCalendar.duration(p,calendar));
  if(durationValues.every(n=>Number.isFinite(n)&&n>=0)&&durationValues.some(n=>n>0)){
   costSnapshot={source:'duration',weights:weightLib.allocate(durationValues)};
   if(base.source!=='manual'){weights=[...costSnapshot.weights];method='duration'}
  }
 }
 const automaticAvailable=!!costSnapshot.weights&&[...economicSources,'duration'].includes(costSnapshot.source);
 const formatter=n=>new Intl.NumberFormat('es-ES',{minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
 const rows=currentLeaves.map((p,i)=>'<tr><td>'+escape(p.name)+'</td><td><input data-w-index="'+i+'" type="number" step="0.01" min="0" max="100" value="'+(weights[i]??'')+'" aria-label="Ponderación de '+escape(p.name)+'"></td></tr>').join('');
 const message=!automaticAvailable&&method==='manual'?'Sin ponderación automática':'';
 dialogForm('<form id="ecWeightsForm"><div class="top"><h2>Ponderación de partidas</h2><button id="closeTask" type="button" class="light">✕</button></div>'+(message?'<p class="small">'+escape(message)+'</p>':'')+'<div class="ec-table-scroll"><table class="ec-entry-table"><thead><tr><th>Partida</th><th><span class="ec-weight-heading">Ponderación (%)</span></th></tr></thead><tbody>'+rows+'</tbody></table></div><div class="ec-weight-total"><strong>Total: <span id="ecWeightsTotal"></span></strong><span id="ecWeightsMethod"></span></div><div class="ec-weight-actions"><button type="button" class="light" id="ecWeightsReset">Volver a automático</button><button type="submit" class="dark" id="ecWeightsSave">Guardar</button></div><p id="ecWeightsError" class="status err" role="alert"></p></form>');
 const form=$('ecWeightsForm');if(!form)return;const inputs=[...form.querySelectorAll('[data-w-index]')];
 const alive=()=>validView(view)&&$('ecWeightsForm')===form&&planOf(view.id).revision===current.revision;
 const messageEl=$('ecWeightsError');
 const render=()=>{
  inputs.forEach((field,i)=>field.value=formatter(weights[i]).replace(',','.'));
  $('ecWeightsTotal').textContent=formatter(weights.reduce((a,b)=>a+b,0))+' %';
  $('ecWeightsMethod').textContent=method==='manual'?'Ajuste manual':weightLib.sourceLabel(costSnapshot);
  const unavailable=weights.some(w=>!Number.isFinite(w)||w<0||w>100)||weights.reduce((n,w)=>n+Math.round(w*100),0)!==10000||method!=='manual'&&!automaticAvailable;
  $('ecWeightsSave').disabled=unavailable;
  messageEl.textContent=unavailable?'Las ponderaciones deben sumar 100 % y estar entre 0 y 100 %.':'';
 };
 inputs.forEach((field,i)=>field.onchange=()=>{
  if(!alive())return;
  try{
   const raw=field.value.trim(),requested=Number(raw);
   if(!raw)throw Error('Indica el porcentaje de la partida.');
   weights=weightLib.proportionalAdjust(weights,i,requested);method='manual';render();
  }catch(err){messageEl.textContent=err.message;field.value=formatter(weights[i]).replace(',','.')}
 });
 $('ecWeightsReset').disabled=!automaticAvailable;
 $('ecWeightsReset').onclick=()=>{
  if(!alive())return;
  if(!automaticAvailable)return;
  weights=[...costSnapshot.weights];method=costSnapshot.source==='duration'?'duration':'cost';render();
 };
 render();
 form.onsubmit=async e=>{
  e.preventDefault();if(!alive()||view.saving)return;
  let next;
  try{
   next=weightLib.apply(current,currentLeaves,weights,method);
   next=ElitePlanning.derive(next);ElitePlanning.validate(next);
   if((current.phases||[]).some(p=>!p.task_id&&!p.is_group&&!current.phases.some(c=>c.parent_id===p.id))
     &&!confirm('Este Gantt contiene actividades sin tarea vinculada. Guardarlo puede crear tareas vinculadas. ¿Continuar?'))return;
   if(!confirm('¿Guardar esta ponderación? Se actualizará el avance de la obra, conservando la planificación inicial.'))return;
  }catch(err){messageEl.textContent=err.message;return}
  view.saving=true;$('ecWeightsSave').disabled=true;
  try{
   if(!alive())throw Error('La planificación cambió. Vuelve a abrir el editor.');
   await eliteRequest('/rest/v1/rpc/elite_save_gantt',{method:'POST',body:JSON.stringify({target_work:view.id,new_phases:next,expected_revision:current.revision,freeze_baseline:false,confirm_work:!!current.confirmed_at,exception_reason:''})});
   if(!validView(view))return;
   const refreshed=await readAll('elite_work_plans','work_id=eq.'+encodeURIComponent(view.id));
   if(!validView(view))return;
   const saved=refreshed[0];
   if(!saved||saved.revision!==current.revision+1)throw Error('No se verificó la actualización del Gantt.');
   const actual=new Map(weightLib.leaves(saved.phases).map(p=>[p.id,p]));
   if(currentLeaves.some((p,i)=>!actual.has(p.id)||Math.abs(Number(actual.get(p.id).weight)-weights[i])>.001||actual.get(p.id).weight_source!==method))
    throw Error('Las ponderaciones guardadas no coinciden. Actualiza la obra antes de volver a guardar.');
   await fetchOwnTasks();if(!validView(view))return;
   WORK_PLANS=WORK_PLANS.map(p=>p.work_id===view.id?saved:p);
   setSummaryPlan(view.data,saved);closeTaskDialog();showPage(view,view.page);
  }catch(err){if(validView(view)&&$('ecWeightsForm')===form){messageEl.textContent=err.message;$('ecWeightsSave').disabled=false}}
  finally{view.saving=false}
 };
}

function openMarginForm(view,plan,records,forecasts,presetKind=null){
 if(!validView(view)||view.saving)return;
 const economicCut=presetKind==='k_setting'?(root.TCCostSheet.history(forecasts,planningToday())[0]?.as_of||planningToday()):planningToday();
 const info={id:view.id,plan,date:economicCut,finance:finance(plan,records,economicCut),forecasts,financeAt:date=>finance(plan,records,date)};
 dialogForm(presetKind==='k_setting'?marginLib.kFormHTML(forecasts,info.date):marginLib.formHTML({plan,finance:info.finance,records:forecasts,date:info.date}));
 const form=$('ecMarginForm');if(!form)return;if(presetKind)form.querySelector('#ecMarginKind').value=presetKind;if(presetKind!=='k_setting')marginLib.configureForm(form,info);
 const editingK=presetKind==='k_setting',current=()=>validView(view)&&$('ecMarginForm')===form;
 const kValue=value=>value==null?null:Number(value);
 const sameK=(row,pending)=>row?.id===pending.id&&row.user_id===view.owner&&row.work_id===view.id&&row.snapshot_type==='k_setting'&&row.as_of===pending.as_of&&Object.hasOwn(row,'k_indirect_pct')&&kValue(row.k_indirect_pct)===kValue(pending.k_indirect_pct)&&row.total_cost!=null&&Number(row.total_cost)===0;
 const kUnconfirmed=()=>Error('No se pudo confirmar el factor K. Vuelve a pulsar Guardar para comprobarlo.');
 async function checkK(pending){
  let rows;
  try{rows=await readAll('tc_cost_forecast_snapshots','id=eq.'+encodeURIComponent(pending.id)+'&work_id=eq.'+encodeURIComponent(view.id)+'&user_id=eq.'+encodeURIComponent(view.owner))}
  catch{throw kUnconfirmed()}
  if(!Array.isArray(rows))throw kUnconfirmed();
  if(!rows.length)return null;
  if(rows.length!==1||!sameK(rows[0],pending))throw Error('El factor K guardado no coincide. Actualiza antes de continuar.');
  return rows[0];
 }
 form.onsubmit=async e=>{
  e.preventDefault();if(!current()||view.saving)return;
  let payload;try{payload=marginLib.parseForm(form,info)}catch(err){$('ecMarginError').textContent=err.message;return}
  if(presetKind!=='k_setting'&&!confirm('¿Guardar esta previsión? Se añadirá una versión histórica y no se sobrescribirán los datos anteriores.'))return;
  view.saving=true;$('ecMarginSave').disabled=true;
  try{
   let created;
   if(editingK){
    let pending=view.pendingK;
    if(pending){
     const row=await checkK(pending);if(!current())return;
     if(pending.as_of!==payload.as_of||kValue(pending.k_indirect_pct)!==kValue(payload.k_indirect_pct)){
      throw Error(row?'El factor K anterior sí se guardó. El nuevo valor no se envió.':'Comprueba primero el valor anterior del factor K.');
     }
     if(row)created=[row];
    }else pending=view.pendingK={...payload,id:crypto.randomUUID()};
    if(!created){
     try{created=await eliteRequest('/rest/v1/tc_cost_forecast_snapshots',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(pending)});}
     catch(error){
      if(!current())return;
      if(error.status>=400&&error.status<500&&error.status!==408&&error.status!==409){view.pendingK=null;throw error;}
     }
     if(!current())return;
     if(created?.length!==1||!sameK(created[0],pending)){
      const row=await checkK(pending);if(!current())return;
      if(!row)throw kUnconfirmed();created=[row];
     }
    }
   }else created=await eliteRequest('/rest/v1/tc_cost_forecast_snapshots',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(payload)});
   if(!current())return;
   if(!Array.isArray(created)||created.length!==1||!created[0].id)throw Error('No se confirmó el registro. Actualiza antes de volver a guardar.');
   const verified=await readForecasts(view.id);
   if(!current())return;
   if(!verified.some(x=>editingK?sameK(x,view.pendingK):x.id===created[0].id))throw editingK?kUnconfirmed():Error('No se verificó la lectura posterior. Actualiza antes de reintentar.');
   if(editingK)view.pendingK=null;
   view.data.forecasts=verified;
   const weighting=await root.tcReweightGantt?.(view.id,verified,view.data.entries);if(!current())return;
   setSummaryPlan(view.data,planOf(view.id));
   closeTaskDialog();showPage(view,view.page);if(weighting?.error)statusMessage('Costes guardados. Ponderación pendiente: '+weighting.error,true);else if(weighting?.manual)statusMessage('Costes guardados. Se mantiene la ponderación manual.');
  }catch(err){if(current()&&$('ecMarginError')){$('ecMarginError').textContent=err.message.replace('Fija primero la línea base de fechas del Gantt.','Primero guarda la planificación inicial en el Gantt.').replace('La línea base de costes debe cubrir todas las partidas ejecutables.','El coste planificado de referencia debe cubrir todas las partidas ejecutables.').replace('Partida no incluida en el Gantt de esta obra y su línea base.','La partida debe estar en el Gantt de la obra y en su planificación inicial.');$('ecMarginSave').disabled=false}}
  finally{view.saving=false}
 };
}
function row(info,activity,kind,amount,sourceName,sourceLine){return {work_id:info.id,activity_id:activity,kind,amount:Math.round(amount*100)/100,entry_date:planningToday(),source_name:sourceName,source_line:sourceLine}}
async function save(info,records){
 if(!validView(info)||info.saving)throw Error('La cuenta o la obra cambió. Abre el formulario nuevamente.');
 info.saving=true;try{
  const created=await eliteRequest('/rest/v1/elite_work_economic_entries',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(records)});
  if(!validView(info))return;
  if(created?.length!==records.length)throw Error('La base no confirmó todos los importes. Actualiza antes de reintentar.');
  const live=await readEntries(info.id);
  if(!validView(info))return;
  const ids=new Set(live.map(e=>e.id));if(created.some(e=>!ids.has(e.id)))throw Error('No se verificó la lectura posterior de importes.');
  info.data.entries=live;closeTaskDialog();showPage(info,info.page);
 }finally{info.saving=false}
}
function manual(info,plan){
 if(!validView(info))return;const rows=leaves(plan.phases||[]);if(!rows.length){statusMessage('Primero introduce las partidas en el Gantt.',true);return}
 let body='<form id="ecManualForm"><div class="top"><h2>Ingresar datos económicos</h2><button type="button" id="closeTask" class="light">✕</button></div><p class="small">Cada importe se SUMA a lo registrado. Usa 0 para registrar un coste nulo. No mezclar bases imponibles con importes IVA incluido.</p>';
 rows.forEach((p,i)=>{body+='<section class="ec-entry-row"><b>'+escape(p.name)+'</b> · '+percent(p.weight)+'<div class="form-pair"><label>Nuevo coste de oferta (€)<input id="ecB'+i+'" type="number" min="0" step="0.01" placeholder="Sin cambio"></label><label>Nuevo coste real €<input id="ecA'+i+'" type="number" min="0" step="0.01" placeholder="Sin cambio"></label></div></section>'});
 body+='<p id="ecError" class="status err"></p><button id="ecSave" class="dark">Confirmar importes</button></form>';dialogForm(body);
 $('ecManualForm').onsubmit=async e=>{e.preventDefault();if(!validView(info)||info.saving)return;const payload=[];for(let i=0;i<rows.length;i++)for(const kind of ['budget','actual']){const raw=$(kind==='budget'?'ecB'+i:'ecA'+i).value.trim();if(!raw)continue;const n=Number(raw);if(!VALID(n)||n>1e10){$('ecError').textContent='Revisa el importe.';return}payload.push(row(info,rows[i].id,kind,n,'Entrada manual',crypto.randomUUID()))}
 if(!payload.length){$('ecError').textContent='Introduce al menos un importe.';return}if(!confirm('¿Incorporar '+payload.length+' nuevos importes? Se sumarán a los anteriores. Revisa posibles duplicados.'+(info.data.entries.some(e=>e._derived)?' Ya hay costes valorados de partes. Confirma solo importes adicionales que no los incluyan.':'')))return;
 $('ecSave').disabled=true;try{await save(info,payload)}catch(err){if(validView(info)){$('ecError').textContent=err.message;$('ecSave')?.removeAttribute('disabled')}}};
}
function importDialog(info,plan){
 if(!validView(info))return;const phases=leaves(plan.phases||[]);if(!phases.length){statusMessage('Primero introduce las partidas del Gantt.',true);return}
 dialogForm('<form id="ecImportForm"><div class="top"><h2>Importar Excel o PDF</h2><button id="closeTask" class="light" type="button">✕</button></div><p class="small">CSV, XLSX o PDF con texto. El archivo no se almacena en Supabase. La interpretación necesita revisión: IVA, subtotales, cantidades y precios unitarios pueden confundirse.</p><label>Tipo<select id="ecType"><option value="budget">Coste previsto</option><option value="actual">Coste real / factura</option></select></label><label>Archivo<input id="ecDocument" type="file" accept=".csv,.xlsx,.pdf,.tsv,.txt"></label><button type="button" id="ecParse" class="light">Interpretar</button><div id="ecPreview"></div><p id="ecImportError" class="status err"></p><button id="ecAccept" class="dark" disabled>Confirmar importes</button></form>');
 const form=$('ecImportForm');let proposal=null;
 $('ecParse').onclick=async()=>{
  const file=$('ecDocument').files?.[0];if(!file){$('ecImportError').textContent='Selecciona un archivo.';return}
  const pdf=/\.pdf$/i.test(file.name),consent=pdf?confirm('El intérprete PDF.js se descargará desde cdnjs para procesar este PDF en el navegador. ¿Autorizar esta dependencia externa?'):false;
  if(pdf&&!consent)return;
  $('ecParse').disabled=true;$('ecImportError').textContent='';$('ecAccept').disabled=true;
  try{
   proposal=await TCEconomicImport.read(file,$('ecType').value,phases,consent);
   if(!validView(info)||$('ecImportForm')!==form)return;
   let output='<div class="ec-import-preview"><h3>'+proposal.entries.length+' importes detectados</h3>'+proposal.warnings.map(w=>'<p class="small">'+escape(w)+'</p>').join('')+'<div class="ec-table-scroll"><table><thead><tr><th>Concepto detectado</th><th>Partida Gantt</th><th>Importe €</th></tr></thead><tbody>';
   proposal.entries.forEach((p,i)=>{output+='<tr><td>'+escape(p.description)+'</td><td><select data-economy-phase="'+i+'"><option value="">Vincular actividad…</option>'+phases.map(a=>'<option value="'+escape(a.id)+'">'+escape(a.name)+'</option>').join('')+'</select></td><td><input data-economy-amount="'+i+'" type="number" step=".01" min="0" value="'+p.amount+'"></td></tr>'});
   output+='</tbody></table></div></div>';$('ecPreview').innerHTML=output;
   proposal.entries.forEach((p,i)=>{$('ecPreview').querySelector('[data-economy-phase="'+i+'"]').value=p.activity_id||''});
   $('ecAccept').disabled=proposal.entries.length===0;
  }catch(err){if(validView(info))$('ecImportError').textContent=err.message}
  finally{if(validView(info)&&$('ecImportForm')===form)$('ecParse').disabled=false}
 };
 form.onsubmit=async e=>{
  e.preventDefault();if(!validView(info)||!proposal||info.saving)return;
  const records=[];for(let i=0;i<proposal.entries.length;i++){
   const original=proposal.entries[i],id=$('ecPreview').querySelector('[data-economy-phase="'+i+'"]').value,value=$('ecPreview').querySelector('[data-economy-amount="'+i+'"]').value;
   const n=Number(value);if(!id||!phases.some(p=>p.id===id)||!value.trim()||!VALID(n)||n>1e10){$('ecImportError').textContent='Asigna todas las partidas y revisa sus importes.';return}
   records.push(row(info,id,original.kind,n,proposal.filename,String(original.line)));
  }
  if(!confirm('¿Añadir '+records.length+' importes de '+proposal.filename+'? La aplicación no conoce de forma fiable IVA, descuentos ni duplicados de archivos con otro nombre.'+(records.some(r=>r.kind==='actual')&&info.data.entries.some(e=>e._derived)?' Ya hay costes de partes: confirma solo costes adicionales que no los incluyan.':'')))return;
  $('ecAccept').disabled=true;try{await save(info,records)}catch(err){if(validView(info)){$('ecImportError').textContent=err.message;$('ecAccept').disabled=false}}
 };
}
detail=function(id){show(id)};
root.tcEconomyPrueba=()=>show(DEMO);root.tcOpenEconomy=(id,page)=>show(id||NATIVE_WORKS.find(w=>!w.archived_at&&w.execution_state==='execution')?.id||NATIVE_WORKS.find(w=>!w.archived_at)?.id||DEMO,page);
const menu=document.getElementById('eliteMenu');if(menu&&!menu.querySelector('#ecPrueba')){const button=document.createElement('button');button.id='ecPrueba';button.textContent='Control de Avance · Prueba';button.type='button';button.onclick=()=>{menu.hidden=true;show(DEMO)};menu.append(button)}
return {DEMO,physical,physicalMeasurement,reportMeasurements,lacksActivities,planned,curve,finance,example,graph,approximateSeries};
});
