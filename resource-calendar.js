/* Recorded resource quantities, grouped independently by company, concept and unit. */
(function(root){
'use strict';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=new Intl.NumberFormat('es-ES',{maximumFractionDigits:3});
function series(reports,work,cut,activity=''){
 const groups=new Map(),seen=new Set();
 for(const r of reports){
  if(r.work_id!==work||r.report_date>cut||!/^\d{4}-\d{2}-\d{2}$/.test(r.report_date)||seen.has(r.id))continue;
  seen.add(r.id);
  for(const a of r.activities||[]){
   if(activity&&a.activity_id!==activity||!a.contractor_id||!a.concept_id||!a.concept_unit||!Number.isFinite(a.actual_quantity)||a.actual_quantity<0||a.actual_quantity>999999999.999)continue;
   const key=JSON.stringify([a.contractor_id,a.concept_id,a.concept_unit]);
   if(!groups.has(key))groups.set(key,{key,name:a.concept_name||'Recurso',company:a.contractor_name||'Empresa',unit:a.concept_unit,days:new Map()});
   const g=groups.get(key),q=BigInt(a.actual_quantity.toFixed(3).replace('.',''));
   g.days.set(r.report_date,(g.days.get(r.report_date)||0n)+q);
  }
 }
 return [...groups.values()].map(g=>{let total=0n;return {...g,points:[...g.days].sort(([a],[b])=>a.localeCompare(b)).map(([date,q])=>{total+=q;return {date,quantity:Number(q)/1000,total:Number(total)/1000}}),total:Number([...g.days.values()].reduce((a,b)=>a+b,0n))/1000}}).sort((a,b)=>a.company.localeCompare(b.company,'es')||a.name.localeCompare(b.name,'es'));
}
function mount(body,{work,date,valid,read}){
 if(body.querySelector('[data-resource-panel]'))return;
 const fold=document.createElement('details');fold.className='ec-card ec-fold';fold.dataset.resourcePanel='';fold.innerHTML='<summary>Recursos de la obra</summary><div data-resources-content></div>';body.append(fold);
 let loaded=false,reports=[],month=date.slice(0,7),activity='',selected='';
 const host=fold.lastElementChild,current=()=>valid()&&fold.isConnected;
 function paint(){
  if(!current())return;
  const all=series(reports,work,date),filtered=series(reports,work,date,activity),activities=new Map();
  for(const r of reports)for(const a of r.activities||[])if(a.activity_id)activities.set(a.activity_id,a.activity_name||'Actividad');
  if(!filtered.some(g=>g.key===selected))selected=filtered[0]?.key||'';
  const start=new Date(month+'-01T00:00:00Z'),offset=(start.getUTCDay()+6)%7,days=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  host.innerHTML='<div class="rc-controls"><button type="button" data-month="-1" aria-label="Mes anterior">‹</button><label>Mes<input type="month" data-month-input value="'+esc(month)+'"></label><button type="button" data-month="1" aria-label="Mes siguiente">›</button></div><p class="small">Cantidades registradas en Partes · Todas las actividades</p><div class="rc-grid">'+['L','M','X','J','V','S','D'].map(d=>'<b>'+d+'</b>').join('')+Array.from({length:offset},()=>'<div aria-hidden="true"></div>').join('')+Array.from({length:days},(_,i)=>{const day=month+'-'+String(i+1).padStart(2,'0'),items=all.flatMap(g=>{let p=g.points.find(p=>p.date===day);return p?['<div class="rc-item" title="'+esc(g.company)+'">'+esc(g.name)+'<br><strong>'+number.format(p.quantity)+' '+esc(g.unit)+'</strong></div>']:[]});return '<div class="rc-day"><time datetime="'+day+'">'+(i+1)+'</time>'+items.join('')+'</div>'}).join('')+'</div><h3>Acumulado de recursos</h3><div class="rc-filters"><label>Actividad<select data-activity><option value="">Toda la obra</option>'+[...activities].map(([id,name])=>'<option value="'+esc(id)+'" '+(activity===id?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label><label>Recurso<select data-resource>'+filtered.map(g=>'<option value="'+esc(g.key)+'" '+(selected===g.key?'selected':'')+'>'+esc(g.name+' · '+g.company+' · '+g.unit)+'</option>').join('')+'</select></label></div><div data-resource-chart></div><h3>Total al '+esc(date)+'</h3><ul class="rc-totals">'+filtered.map(g=>'<li>'+esc(g.name+' · '+g.company)+' <strong>'+number.format(g.total)+' '+esc(g.unit)+'</strong></li>').join('')+'</ul>';
  if(!all.length)host.querySelector('.rc-grid').insertAdjacentHTML('afterend','<p>No hay cantidades de recursos registradas hasta esta fecha.</p>');
  const g=filtered.find(g=>g.key===selected),chart=host.querySelector('[data-resource-chart]');
  if(g){const points=g.points,first=Date.parse(points[0].date),last=Date.parse(date),max=Math.max(g.total,1),x=d=>48+(Date.parse(d)-first)/Math.max(last-first,86400000)*500,y=n=>180-n/max*145;let path='M48 180';for(const p of points)path+=' H'+x(p.date)+' V'+y(p.total);path+=' H548';chart.innerHTML='<svg viewBox="0 0 600 230" role="img" aria-label="'+esc('Acumulado de '+g.name+' en '+g.unit)+'"><path d="M48 25V180H548" fill="none" stroke="#9caebb"/><path d="'+path+'" fill="none" stroke="#244d70" stroke-width="2.5"/><g fill="#526578" font-size="12"><text x="5" y="25">'+number.format(max)+'</text><text x="25" y="184">0</text><text x="48" y="205">'+esc(points[0].date)+'</text><text x="548" y="205" text-anchor="end">'+esc(date)+'</text><text x="48" y="224">Acumulado ('+esc(g.unit)+')</text></g></svg><details><summary>Ver valores por fecha</summary><table><thead><tr><th>Fecha</th><th>Cantidad</th><th>Acumulado</th></tr></thead><tbody>'+points.map(p=>'<tr><td>'+esc(p.date)+'</td><td>'+number.format(p.quantity)+'</td><td>'+number.format(p.total)+' '+esc(g.unit)+'</td></tr>').join('')+'</tbody></table></details>'}else chart.textContent='Sin cantidades para esta actividad.';
  host.querySelector('[data-activity]').onchange=e=>{activity=e.target.value;paint()};host.querySelector('[data-resource]').onchange=e=>{selected=e.target.value;paint()};
  host.querySelector('[data-month-input]').onchange=e=>{if(/^\d{4}-\d{2}$/.test(e.target.value)){month=e.target.value;paint()}};
  for(const button of host.querySelectorAll('[data-month]'))button.onclick=()=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+Number(button.dataset.month));month=d.toISOString().slice(0,7);paint()};
 }
 async function load(){if(!current()||loaded)return;host.innerHTML='<p role="status">Cargando recursos…</p>';try{const rows=await read();if(!current())return;reports=rows;loaded=true;paint()}catch(e){if(!current())return;host.innerHTML='<p role="status">No se pudieron cargar los recursos.</p><button type="button">Reintentar</button>';host.querySelector('button').onclick=load}}
 fold.ontoggle=()=>{if(fold.open)load()};
}
root.TCResourceCalendar={series,mount};if(typeof module==='object')module.exports=root.TCResourceCalendar;
})(typeof window==='undefined'?globalThis:window);
