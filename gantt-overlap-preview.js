/* Gantt planning coincidences, distinct from resource capacity or reservations.
 * Parity with gantt-overlap-preview.sql. The caller supplies effective calendars.
 * This module is not used by the published app until both save and preview are wired.
 */
(function(root){
'use strict';
const cmp=(a,b)=>a<b?-1:a>b?1:0;
function reviewKey(issue){
 return [issue.contractor_id,...issue.activities.flatMap(r=>[r.work_id,r.id,r.start,r.end]),issue.from,issue.to].join('/');
}
function overlaps(plans,companies,target){
 const C=root.TCWorkCalendar;
 const active=new Set(companies.filter(c=>!c.archived_at&&c.kind!=='supplier').map(c=>c.id));
 const groups=new Map();
 for(const plan of plans){
  if(plan.archived||plan.archived_at)continue;
  const rows=plan.phases||[],parents=new Set(rows.map(r=>r.parent_id).filter(Boolean));
  for(const row of rows){
   if(!active.has(row.contractor_id)||!row.id||row.is_group||parents.has(row.id))continue;
   const lo=C.day(row.start),hi=C.day(row.end);
   if(hi<lo||hi-lo>3660)throw Error('Intervalo de actividad no válido.');
   if(!groups.has(row.contractor_id))groups.set(row.contractor_id,[]);
   groups.get(row.contractor_id).push({work_id:plan.work_id,id:row.id,start:row.start,end:row.end,lo,hi,calendar:plan.working_calendar});
  }
 }
 const issues=[];
 const sortRows=(a,b)=>cmp(a.work_id,b.work_id)||cmp(a.id,b.id);
 for(const [contractor_id,rows] of groups){
  for(const own of rows.filter(r=>r.work_id===target)){
   for(const other of rows){
    const order=sortRows(own,other);
    if(!order||(other.work_id===target&&order>0))continue;
    const [a,b]=order<0?[own,other]:[other,own];
    const lo=Math.max(a.lo,b.lo),hi=Math.min(a.hi,b.hi);
    let issue=null;
    for(let n=lo;n<=hi;n++){
     const d=C.date(n);
     if((a.calendar&&!C.working(d,a.calendar))||(b.calendar&&!C.working(d,b.calendar))){issue=null;continue;}
     if(issue){issue.to=d;continue;}
     const identify=({work_id,id,start,end})=>({work_id,id,start,end});
     issue={contractor_id,activities:[identify(a),identify(b)],from:d,to:d};
     issues.push(issue);
    }
   }
  }
 }
 return issues.sort((a,b)=>cmp(reviewKey(a),reviewKey(b)));
}
function newlyIntroduced(plans,companies,target,proposed){
 const previous=new Set(overlaps(plans,companies,target).map(reviewKey));
 return overlaps([...plans.filter(p=>p.work_id!==target),proposed],companies,target).filter(r=>!previous.has(reviewKey(r)));
}
const api={overlaps,newlyIntroduced};
root.TCGanttOverlapPreview=api;
if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);
