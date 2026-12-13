/* Recorded resource quantities, grouped independently by company, concept and unit. */
(function(root){
'use strict';
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number=new Intl.NumberFormat('es-ES',{maximumFractionDigits:3});
const viewState=new Map();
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
 const state=viewState.get(work)||{open:false,month:date.slice(0,7),activity:'',selected:''};viewState.set(work,state);
 const fold=document.createElement('details');fold.className='ec-card ec-fold';fold.dataset.resourcePanel='';fold.innerHTML='<summary>Recursos de la obra</summary><div data-resources-content></div>';fold.open=state.open;body.append(fold);
 let loaded=false,reports=[],{month,activity,selected}=state;
 const host=fold.lastElementChild,current=()=>valid()&&fold.isConnected;
 function paint(){
  if(!current())return;
  const all=series(reports,work,date),filtered=series(reports,work,date,activity),activities=new Map();
  for(const r of reports)for(const a of r.activities||[])if(a.activity_id)activities.set(a.activity_id,a.activity_name||'Actividad');
  if(!filtered.some(g=>g.key===selected))selected=filtered[0]?.key||'';
  const start=new Date(month+'-01T00:00:00Z'),offset=(start.getUTCDay()+6)%7,days=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
  host.innerHTML='<div class="rc-controls"><button type="button" data-month="-1" aria-label="Mes anterior">‹</button><label>Mes<input type="month" data-month-input value="'+esc(month)+'"></label><button type="button" data-month="1" aria-label="Mes siguiente">›</button></div><p class="small">Cantidades registradas en Partes · Todas las actividades</p><div class="rc-grid">'+['L','M','X','J','V','S','D'].map(d=>'<b>'+d+'</b>').join('')+Array.from({length:offset},()=>'<div aria-hidden="true"></div>').join('')+Array.from({length:days},(_,i)=>{const day=month+'-'+String(i+1).padStart(2,'0'),items=all.flatMap(g=>{let p=g.points.find(p=>p.date===day);return p?['<span class="rc-item" title="'+esc(g.company)+'">'+esc(g.name)+'<br><strong>'+number.format(p.quantity)+' '+esc(g.unit)+'</strong></span>']:[]});const content='<time datetime="'+day+'">'+(i+1)+'</time>'+items.join('');
   return items.length?'<button type="button" class="rc-day" data-day="'+day+'" aria-expanded="false">'+content+'</button>':'<div class="rc-day">'+content+'</div>'
  }).join('')+'</div><div class="rc-detail" hidden></div><h3>Acumulado de recursos</h3><div class="rc-filters"><label>Actividad<select data-activity><option value="">Toda la obra</option>'+[...activities].map(([id,name])=>'<option value="'+esc(id)+'" '+(activity===id?'selected':'')+'>'+esc(name)+'</option>').join('')+'</select></label><label>Recurso<select data-resource>'+filtered.map(g=>'<option value="'+esc(g.key)+'" '+(selected===g.key?'selected':'')+'>'+esc(g.name+' · '+g.company+' · '+g.unit)+'</option>').join('')+'</select></label></div><div data-resource-chart></div><h3>Total al '+esc(date)+'</h3><ul class="rc-totals">'+filtered.map(g=>'<li>'+esc(g.name+' · '+g.company)+' <strong>'+number.format(g.total)+' '+esc(g.unit)+'</strong></li>').join('')+'</ul>';
  if(!all.length)host.querySelector('.rc-grid').insertAdjacentHTML('afterend','<p>No hay cantidades de recursos registradas hasta esta fecha.</p>');
  const g=filtered.find(g=>g.key===selected),chart=host.querySelector('[data-resource-chart]');
  const detail=host.querySelector('.rc-detail');
  for(const button of host.querySelectorAll('[data-day]'))button.onclick=()=>{
   const day=button.dataset.day,open=button.getAttribute('aria-expanded')==='false';
   for(const other of host.querySelectorAll('[data-day]'))other.setAttribute('aria-expanded',String(open&&other===button));
   detail.hidden=!open;
   if(!open)return;
   const companies=new Map();
   for(const group of all){
    const point=group.points.find(p=>p.date===day);
    if(!point)continue;
    const id=JSON.parse(group.key)[0];
    if(!companies.has(id))companies.set(id,{name:group.company,rows:[]});
    companies.get(id).rows.push('<li>'+esc(group.name)+' <strong>'+number.format(point.quantity)+' '+esc(group.unit)+'</strong></li>');
   }
   detail.innerHTML='<button type="button">Cerrar</button><h4>'+day.split('-').reverse().join('/')+'</h4>'+[...companies.values()].map(c=>'<b>'+esc(c.name)+'</b><ul class="rc-totals">'+c.rows.join('')+'</ul>').join('');
   detail.querySelector('button').onclick=()=>{detail.hidden=true;button.setAttribute('aria-expanded','false');button.focus()};
   detail.querySelector('button').focus({preventScroll:true});
   detail.scrollIntoView({block:'center'});
  };
  if(g){
   const points=g.points,first=Date.parse(points[0].date),last=Date.parse(date),max=g.total||1;
   const x=t=>first===last?302:78+224*(t-first)/(last-first),y=n=>132-n/max*112;
   let path='M'+x(first)+' '+y(points[0].total);
   for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],mid=(x(Date.parse(a.date))+x(Date.parse(b.date)))/2;
    path+=' C'+mid+' '+y(a.total)+' '+mid+' '+y(b.total)+' '+x(Date.parse(b.date))+' '+y(b.total);
   }
   path+=' H302';
   const ticks=Array.from({length:5},(_,i)=>{
    const n=max*i/4,h=y(n),label=number.format(n);
    return '<path d="M78 '+h+'H302" stroke="#dee6ee"/><text x="72" y="'+(h+4)+'" text-anchor="end" '+(label.length>10?'textLength="69" lengthAdjust="spacingAndGlyphs"':'')+'>'+label+'</text>';
   }).join('');
   const count=Math.min(4,1+(last-first)/86400000);
   const dates=Array.from({length:count},(_,i)=>{
    const t=first+Math.round(i*(last-first)/86400000/Math.max(count-1,1))*86400000;
    return '<text x="'+x(t)+'" y="152" text-anchor="middle">'+new Date(t).toISOString().slice(5,10).split('-').reverse().join('/')+'</text>';
   }).join('');
   chart.innerHTML='<p class="small">Acumulado ('+esc(g.unit)+')</p><svg viewBox="0 0 322 162" role="img" aria-label="'+esc('Acumulado de '+g.name+' en '+g.unit)+'"><g fill="#425b73" font-size="12">'+ticks+dates+'</g><path d="'+path+'" stroke="#244d70" stroke-width="2.5" fill="none"/><circle cx="302" cy="'+y(g.total)+'" r="3" fill="#244d70"/></svg><details><summary>Ver valores por fecha</summary><table><thead><tr><th>Fecha</th><th>Cantidad</th><th>Acumulado</th></tr></thead><tbody>'+points.map(p=>'<tr><td>'+esc(p.date)+'</td><td>'+number.format(p.quantity)+'</td><td>'+number.format(p.total)+' '+esc(g.unit)+'</td></tr>').join('')+'</tbody></table></details>'}else chart.textContent='Sin cantidades para esta actividad.';
  host.querySelector('[data-activity]').onchange=e=>{activity=e.target.value;state.activity=activity;paint()};host.querySelector('[data-resource]').onchange=e=>{selected=e.target.value;state.selected=selected;paint()};
  host.querySelector('[data-month-input]').onchange=e=>{if(/^\d{4}-\d{2}$/.test(e.target.value)){month=e.target.value;state.month=month;paint()}};
  for(const button of host.querySelectorAll('[data-month]'))button.onclick=()=>{const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()+Number(button.dataset.month));month=d.toISOString().slice(0,7);state.month=month;paint()};
 }
 async function load(){if(!current()||loaded)return;host.innerHTML='<p role="status">Cargando recursos…</p>';try{const rows=await read();if(!current())return;reports=rows;loaded=true;paint()}catch(e){if(!current())return;host.innerHTML='<p role="status">No se pudieron cargar los recursos.</p><button type="button">Reintentar</button>';host.querySelector('button').onclick=load}}
 // Capture default summary toggles synchronously so a same-turn render preserves the user's fold state.
 fold.querySelector(':scope > summary').addEventListener('click',()=>{state.open=!fold.open});
 fold.ontoggle=()=>{state.open=fold.open;if(fold.open)load()};
 if(state.open)void load();
}
root.TCResourceCalendar={series,mount};if(typeof module==='object')module.exports=root.TCResourceCalendar;
})(typeof window==='undefined'?globalThis:window);
