(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.ElitePlanning=api})(typeof window==='undefined'?this:window,function(){
 'use strict';
 const DAY=86400000;
 function day(s){if(!/^\d{4}-\d{2}-\d{2}$/.test(s||''))throw Error('Indica una fecha válida.');const d=Date.parse(s+'T00:00:00Z');if(!Number.isFinite(d)||new Date(d).toISOString().slice(0,10)!==s)throw Error('Fecha no válida.');return d/DAY}
 const date=n=>new Date(n*DAY).toISOString().slice(0,10);
 function validate(phases){if(!Array.isArray(phases)||phases.length>100)throw Error('Máximo 100 fases fundamentales.');const ids=new Set();for(const p of phases){if(!p.id||ids.has(p.id))throw Error('Identificador de fase repetido.');ids.add(p.id);if(!p.name?.trim())throw Error('Indica el nombre de cada fase.');if(day(p.end)<day(p.start))throw Error('El fin de una fase debe ser posterior al inicio.');if(day(p.end)-day(p.start)>3660)throw Error('Una fase no puede superar diez años.');if(!Number.isFinite(p.weight)||p.weight<0||p.weight>100)throw Error('Cada fase necesita una ponderación física entre 0 y 100 %.');if(!Array.isArray(p.depends_on||[])||(p.depends_on||[]).some(id=>id===p.id))throw Error('Dependencia no válida.');for(const o of p.observations||[]){day(o.date);if(!Number.isFinite(o.percent)||o.percent<0||o.percent>100)throw Error('Avance físico no válido.');}const od=(p.observations||[]).map(o=>o.date);if(new Set(od).size!==od.length)throw Error('Solo una medición por fase y día.');}
 if(phases.length&&Math.abs(phases.reduce((s,p)=>s+p.weight,0)-100)>0.001)throw Error('La ponderación física total debe sumar 100 %.');
 const byId=new Map(phases.map(p=>[p.id,p])),visiting=new Set(),done=new Set(),order=[];
 function visit(p){if(done.has(p.id))return;if(visiting.has(p.id))throw Error('Las dependencias forman un ciclo.');visiting.add(p.id);for(const id of p.depends_on||[]){if(!byId.has(id))throw Error('La fase precedente no existe.');visit(byId.get(id));}visiting.delete(p.id);done.add(p.id);order.push(p);}
 phases.forEach(visit);return order;
 }
 // Explicit finish-to-start dependencies. Dates are inclusive calendar days.
 function propagate(phases){const order=validate(phases),copy=new Map(phases.map(p=>[p.id,JSON.parse(JSON.stringify(p))]));for(const p of order){const row=copy.get(p.id),duration=day(row.end)-day(row.start);const earliest=Math.max(day(row.start),...(row.depends_on||[]).map(id=>day(copy.get(id).end)+1));row.start=date(earliest);row.end=date(earliest+duration);}return phases.map(p=>copy.get(p.id));}
 function latestObservation(p,on){const list=(p.observations||[]).filter(o=>o.date<=on).sort((a,b)=>a.date.localeCompare(b.date));return list.at(-1)?.percent||0;}
 function progress(phases,on,planned=false){day(on);if(!phases.length||(!planned&&!phases.some(p=>(p.observations||[]).some(o=>o.date<=on))))return null;return phases.reduce((sum,p)=>{const value=planned?Math.max(0,Math.min(1,(day(on)-day(p.start)+1)/(day(p.end)-day(p.start)+1)))*100:latestObservation(p,on);return sum+p.weight*value/100},0);}
 function summary(plan,today){const current=plan.phases||[],baseline=plan.baseline||[];validate(current);if(baseline.length)validate(baseline);const originalEnd=baseline.length?baseline.reduce((m,p)=>p.end>m?p.end:m,''):null,currentEnd=current.length?current.reduce((m,p)=>p.end>m?p.end:m,''):null;const delta=originalEnd&&currentEnd?day(currentEnd)-day(originalEnd):null;const planned=baseline.length?progress(baseline,today,true):null,actual=current.length?progress(current,today):null;return {originalEnd,currentEnd,delta,planned,actual,deviation:planned===null||actual===null?null:actual-planned,status:delta===null?'Sin planificación original':delta>0?delta+' días de retraso':delta<0?-delta+' días adelantada':'En plazo'};}
 function curve(plan,today){const baseline=plan.baseline||[],phases=plan.phases||[];if(!phases.length)return [];const first=Math.min(...[...baseline,...phases].map(p=>day(p.start)));const days=new Set([date(first-1),today,...baseline.flatMap(p=>[date(day(p.start)-1),p.end]),...phases.flatMap(p=>(p.observations||[]).filter(o=>o.date<=today).map(o=>o.date))]);return [...days].sort().map(d=>({date:d,planned:baseline.length?progress(baseline,d,true):null,actual:d<=today?progress(phases,d):null}));}
 // Multiple phases on the same work consume one capacity slot, not one each.
 function capacity(plans,contractors){const intervals=plans.filter(p=>!p.archived).flatMap(p=>(p.phases||[]).filter(f=>f.contractor_id).map(f=>({work:p.work_id,phase:f.id,contractor:f.contractor_id,start:day(f.start),end:day(f.end)})));const issues=[];for(const c of contractors){const rows=intervals.filter(r=>r.contractor===c.id);const boundaries=[...new Set(rows.flatMap(r=>[r.start,r.end+1]))].sort((a,b)=>a-b);for(let i=0;i<boundaries.length-1;i++){const start=boundaries[i],end=boundaries[i+1]-1,works=[...new Set(rows.filter(r=>r.start<=start&&r.end>=start).map(r=>r.work))];if(works.length>c.capacity){const previous=issues.at(-1);if(previous&&previous.contractor_id===c.id&&day(previous.end)+1===start&&JSON.stringify(previous.works)===JSON.stringify(works)){previous.end=date(end);previous.days=day(previous.end)-day(previous.start)+1;}else issues.push({contractor_id:c.id,name:c.name,start:date(start),end:date(end),days:end-start+1,works,capacity:c.capacity});}}}return issues;}

 // Candidate for task-level contractor warnings. Kept separate from the legacy
 // capacity rule until the database, review keys and UI are switched together.
 // workingDay(plan,date) MUST resolve the actual working calendar of each work.
 function assignmentOverlaps(plans,contractors,{workingDay,from=null}={}){
  if(typeof workingDay!=='function')throw Error('Se necesita el calendario laboral de cada obra.');
  const lower=from==null?-Infinity:day(from),byContractor=new Map(),issues=[];
  const companies=new Map(contractors.filter(c=>c.kind!=='supplier').map(c=>[c.id,c]));
  const cmp=(a,b)=>a<b?-1:a>b?1:0;
  for(const plan of plans){
   if(plan.archived||plan.archived_at)continue;
   const phases=plan.phases||[],parents=new Set(phases.map(p=>p.parent_id).filter(Boolean));
   for(const p of phases){
    if(!companies.has(p.contractor_id)||p.is_group||parents.has(p.id))continue;
    const start=day(p.start),end=day(p.end);
    if(end<start||end-start>3660)throw Error('Intervalo de actividad no válido.');
    if(end<lower)continue;
    const r={plan,work_id:plan.work_id,activity_id:p.id,name:p.name,start:p.start,end:p.end,lo:Math.max(start,lower),hi:end};
    if(!byContractor.has(p.contractor_id))byContractor.set(p.contractor_id,[]);
    byContractor.get(p.contractor_id).push(r);
   }
  }
  for(const [contractorId,rows] of [...byContractor].sort((a,b)=>cmp(a[0],b[0]))){
   const company=companies.get(contractorId),boundaries=[...new Set(rows.flatMap(r=>[r.lo,r.hi+1]))].sort((a,b)=>a-b);
   let prior=null;
   for(let i=0;i<boundaries.length-1;i++){
    const lo=boundaries[i],hi=boundaries[i+1]-1,candidates=rows.filter(r=>r.lo<=lo&&r.hi>=lo);
    if(candidates.length<2){prior=null;continue}
    for(let n=lo;n<=hi;n++){
     const d=date(n),seen=new Set();
     const active=candidates.filter(r=>workingDay(r.plan,d)).sort((a,b)=>cmp(JSON.stringify([a.work_id,a.activity_id]),JSON.stringify([b.work_id,b.activity_id]))).filter(r=>{const k=JSON.stringify([r.work_id,r.activity_id]);if(seen.has(k))return false;seen.add(k);return true});
     if(active.length<2){prior=null;continue}
     const assignments=active.map(r=>({work_id:r.work_id,activity_id:r.activity_id,name:r.name,start:r.start,end:r.end}));
     const identity=JSON.stringify(assignments.map(r=>[r.work_id,r.activity_id,r.start,r.end]));
     if(prior&&prior.identity===identity&&day(prior.end)+1===n){prior.end=d;prior.days++;continue}
     prior={contractor_id:contractorId,name:company.name,start:d,end:d,days:1,works:[...new Set(active.map(r=>r.work_id))],assignments,identity};
     issues.push(prior);
    }
   }
  }
  return issues.map(({identity,...issue})=>({...issue,signature:JSON.stringify(['assignment-overlap-v2',issue.contractor_id,issue.start,issue.end,identity])}));
 }
 function requests(plan,work,contractors,today){if(!plan.confirmed_at)return [];const byId=new Map(contractors.map(c=>[c.id,c]));return (plan.phases||[]).map(p=>{const c=byId.get(p.contractor_id),missing=[];if(!c)missing.push('Subcontrata');if(!c?.email)missing.push('Correo del destinatario');if(!work.name)missing.push('Nombre de obra');if(!p.scope?.trim())missing.push('Alcance');if(!Number.isInteger(p.contact_days)||p.contact_days<0)missing.push('Antelación de contacto');const contact=Number.isInteger(p.contact_days)?date(day(p.start)-p.contact_days):null;return {phase_id:p.id,to:c?.email||'',subject:'Solicitud de disponibilidad · '+work.name,body:'Buenos días,\n\nSolicitamos confirmar disponibilidad para '+p.name+' en la obra '+work.name+', del '+p.start+' al '+p.end+'.\n\nAlcance: '+(p.scope||'PENDIENTE DE DEFINIR')+'.\n\nPor favor, indiquen disponibilidad y propuesta.\n\nGracias.',contact_date:contact,due:contact?contact<=today:false,missing,status:p.request_status||'pending',confirmed_at:p.contractor_confirmed_at||null};});}
 return {day,date,validate,propagate,progress,summary,curve,capacity,assignmentOverlaps,requests};
});
