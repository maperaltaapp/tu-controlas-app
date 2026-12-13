/* Work dashboard: read-only, explicit missing data, no synthetic financial records. */
(function(root){
'use strict';
const valid=n=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const divide=(a,b)=>valid(a)&&valid(b)&&b>0?a/b:null;
function leaves(rows){const parents=new Set(rows.map(p=>p.parent_id).filter(Boolean));return rows.filter(p=>!parents.has(p.id)&&!p.is_group&&!p.milestone)}
function observation(p,date){return (p.observations||[]).filter(o=>o.date<=date&&valid(o.percent)&&o.percent<=100).sort((a,b)=>a.date.localeCompare(b.date)).at(-1)}
function metrics(plan,date){
 const rows=leaves(plan.phases||[]),measured=rows.map(p=>({p,o:observation(p,date)})),weights=rows.reduce((s,p)=>s+(valid(p.weight)?p.weight:0),0),complete=rows.length>0&&Math.abs(weights-100)<.01&&measured.every(x=>x.o);
 const physical=complete?measured.reduce((s,x)=>s+x.p.weight*x.o.percent/100,0):null;
 const baseline=leaves(plan.baseline||[]),fixed=!!plan.baseline_at&&baseline.length>0,baselineWeight=baseline.reduce((s,p)=>s+(valid(p.weight)?p.weight:0),0);
 const planned=fixed&&Math.abs(baselineWeight-100)<.01&&baseline.every(p=>/^\d{4}-\d{2}-\d{2}$/.test(p.start||'')&&/^\d{4}-\d{2}-\d{2}$/.test(p.end||'')&&p.end>=p.start)?baseline.reduce((s,p)=>{const day=d=>Date.parse(d+'T00:00:00Z')/86400000;return s+p.weight*Math.max(0,Math.min(1,(day(date)-day(p.start)+1)/(day(p.end)-day(p.start)+1)))},0):null;
 // Existing budget/economic_observations fields do not identify cost vs revenue.
 // Do not relabel those ambiguous amounts as BAC, EV, AC, or certification.
 return {physical,planned,coverage:measured.filter(x=>x.o).length,total:rows.length,lastMeasurement:measured.map(x=>x.o?.date).filter(Boolean).sort().at(-1)||null,pv:null,ev:null,ac:null,bac:null,cpi:null,spi:null,eac:null,contract:null,production:null,certified:null,pending:null,margin:null};
}
function physicalSeries(plan,date){
 const phases=leaves(plan?.phases||[]),baseline=leaves(plan?.baseline||[]);
 const day=value=>{if(!/^\d{4}-\d{2}-\d{2}$/.test(value||''))return null;const n=Date.parse(value+'T00:00:00Z');return Number.isFinite(n)?Math.floor(n/86400000):null};
 const dayDate=n=>new Date(n*86400000).toISOString().slice(0,10),cut=day(date);
 if(!phases.length||!baseline.length||cut===null)return null;
 const sum=rows=>rows.reduce((total,row)=>total+(valid(row.weight)?row.weight:0),0);
 if(Math.abs(sum(phases)-100)>.01||Math.abs(sum(baseline)-100)>.01)return null;
 if(baseline.some(row=>day(row.start)===null||day(row.end)===null||row.end<row.start))return null;
 const start=Math.min(...baseline.map(row=>day(row.start))),finish=Math.max(cut,...baseline.map(row=>day(row.end)));
 const actualDates=[...new Set(phases.flatMap(row=>(row.observations||[]).filter(o=>day(o.date)!==null&&day(o.date)<=cut&&valid(o.percent)&&o.percent<=100).map(o=>o.date)))].sort();
 const actualAt=value=>{const measured=phases.map(p=>({p,o:observation(p,value)}));if(measured.some(x=>!x.o))return null;return measured.reduce((total,x)=>total+x.p.weight*x.o.percent/100,0)};
 const actual=actualDates.filter(d=>actualAt(d)!==null).map(d=>({date:d,value:actualAt(d)}));
 const dates=[...new Set([dayDate(start),dayDate(finish),...baseline.flatMap(p=>[p.start,p.end]),...actualDates,date].filter(d=>day(d)!==null&&day(d)>=start&&day(d)<=finish))].sort();
 const planned=dates.map(d=>({date:d,value:baseline.reduce((total,p)=>{const from=day(p.start),to=day(p.end),at=day(d),fraction=at<from?0:at>=to?1:(at-from+1)/(to-from+1);return total+p.weight*Math.max(0,Math.min(1,fraction))},0)}));
 let trend=[];if(actual.length>=2){const recent=actual.slice(-4),xs=recent.map(p=>day(p.date)),ys=recent.map(p=>p.value),xbar=xs.reduce((a,b)=>a+b,0)/xs.length,ybar=ys.reduce((a,b)=>a+b,0)/ys.length,den=xs.reduce((a,x)=>a+(x-xbar)**2,0),slope=den?xs.reduce((a,x,i)=>a+(x-xbar)*(ys[i]-ybar),0)/den:0,last=actual.at(-1),end=Math.max(day(last.date),finish);trend=[{date:last.date,value:last.value},{date:dayDate(end),value:Math.max(0,Math.min(100,last.value+slope*(end-day(last.date))))}]}
 return {start:dayDate(start),end:dayDate(finish),planned,actual,trend};
}
function financialMetrics({pv=null,ev=null,ac=null,bac=null,contract=null,production=null,certified=null}={}){
 const cpi=divide(ev,ac),spi=divide(ev,pv),eac=cpi>0&&valid(bac)?bac/cpi:null;
 return {pv,ev,ac,bac,cpi,spi,eac,contract,production,certified,pending:valid(production)&&valid(certified)?production-certified:null,margin:valid(contract)&&valid(eac)?contract-eac:null};
}
root.TCWorkDashboard={metrics,financialMetrics,physicalSeries};
if(typeof document==='undefined')return;
const icons={chart:'M4 18V12m6 6V6m6 12V9m5 12H2V3',calendar:'M4 5h16v16H4zM4 10h16M8 3v5m8-5v5',layers:'m12 3 10 5-10 5L2 8zM2 12l10 5 10-5M2 16l10 5 10-5',money:'M4 6h16v14H4zM8 6V3h8v3M8 11h8m-8 4h5',check:'m7 12 3 3 7-7M21 12a9 9 0 1 1-9-9',clock:'M12 7v5l4 2M21 12a9 9 0 1 1-9-9',file:'M5 3h10l4 4v14H5zM14 3v5h5M8 12h8m-8 4h6'};
const icon=k=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icons[k]||icons.chart}"/></svg>`;
const money=n=>n==null?'Sin datos':new Intl.NumberFormat('es-ES',{style:'currency',currency:'EUR',maximumFractionDigits:0}).format(n);
const percent=n=>n==null?'Sin datos':new Intl.NumberFormat('es-ES',{maximumFractionDigits:1}).format(n)+' %';
const card=(key,label,type,n,reason,tone='')=>`<article class="evm-kpi ${tone}"><div class="evm-kpi-head">${icon(type)}<div><b>${key}</b><span>${label}</span></div></div><strong class="${n==null?'evm-missing':''}">${n==null?(['CPI','SPI','Previsión'].includes(key)?'No calculable':'Sin datos'):['CPI','SPI'].includes(key)?new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(n):money(n)}</strong><small>${esc(reason)}</small></article>`;
const panel=(title,type,body,cls='')=>`<section class="evm-panel ${cls}"><h2>${icon(type)}${title}</h2>${body}</section>`;
const progress=(label,n,color,note)=>`<div class="evm-progress"><div><span>${label}</span><b>${percent(n)}</b></div><div class="evm-track ${n==null?'is-empty':''}" ${n==null?'':`role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${n}"`}><i style="width:${n??0}%;background:${color}"></i></div><small>${esc(note)}</small></div>`;
const physicalChart=series=>{
 if(!series?.planned?.length)return '<div class="evm-chart-wrap"><div class="evm-chart-message"><strong>Planificación contractual no disponible</strong><p>Se necesita una línea base válida. El avance físico y sus mediciones se conservan.</p></div></div>';
 const W=680,H=250,L=38,R=12,T=14,B=34,x0=Date.parse(series.start+'T00:00:00Z'),x1=Date.parse(series.end+'T00:00:00Z'),span=Math.max(86400000,x1-x0);
 const x=d=>L+(Date.parse(d+'T00:00:00Z')-x0)/span*(W-L-R),y=v=>T+(100-Math.max(0,Math.min(100,v)))/100*(H-T-B);
 const path=rows=>{if(!rows.length)return '';let d='M'+x(rows[0].date).toFixed(1)+' '+y(rows[0].value).toFixed(1);for(let i=1;i<rows.length;i++){const p=rows[i],prev=rows[i-1],mx=(x(prev.date)+x(p.date))/2,my=(y(prev.value)+y(p.value))/2;d+=' Q'+mx.toFixed(1)+' '+my.toFixed(1)+' '+x(p.date).toFixed(1)+' '+y(p.value).toFixed(1)}return d};
 const grid=[0,50,100].map(v=>'<g><line x1="'+L+'" x2="'+(W-R)+'" y1="'+y(v)+'" y2="'+y(v)+'"/><text x="'+(L-8)+'" y="'+(y(v)+4)+'" text-anchor="end">'+v+'%</text></g>').join('');
 const format=d=>new Date(d+'T12:00:00').toLocaleDateString('es-ES',{day:'2-digit',month:'short'});
 return '<div class="evm-physical-chart"><svg viewBox="0 0 '+W+' '+H+'" role="img" aria-label="Curvas de avance físico planificado y real"><g class="evm-physical-grid">'+grid+'</g><path class="evm-plan-line" d="'+path(series.planned)+'"/>'+(series.actual.length?'<path class="evm-real-line" d="'+path(series.actual)+'"/>'+series.actual.map(p=>'<circle class="evm-real-dot" cx="'+x(p.date)+'" cy="'+y(p.value)+'" r="3.5"/>').join(''):'')+(series.trend.length?'<path class="evm-trend-line" d="'+path(series.trend)+'"/>':'')+'<text x="'+L+'" y="'+(H-8)+'">'+format(series.start)+'</text><text x="'+(W-R)+'" y="'+(H-8)+'" text-anchor="end">'+format(series.end)+'</text></svg><div class="evm-legend evm-physical-legend"><div><i class="plan"></i><span>Planificado</span></div><div><i class="real"></i><span>Real</span></div>'+(series.trend.length?'<div><i class="trend"></i><span>Tendencia real</span></div>':'')+'</div></div>';
};
const stat=(label,value,note)=>`<div class="evm-stat"><span>${label}</span><strong class="${value==null?'evm-missing':''}">${money(value)}</strong><small>${note}</small></div>`;
const oldDetail=detail;
root.tcWorkRecord=id=>oldDetail(id);
function render(id){
 const work=NATIVE_WORKS.find(w=>w.id===id);if(!work)return;mode='works';selectSection('works');workDetailId=id;
 const date=planningToday(),plan=planOf(id),m=metrics(plan,date),physical=physicalSeries(plan,date),dateLabel=d=>d?new Date(d+'T12:00:00').toLocaleDateString('es-ES'):'Sin mediciones';
 $('title').textContent='Panel de obra';
 $('content').innerHTML=`<div class="evm-dashboard"><header class="evm-heading"><div><span class="evm-eyebrow">PANEL DE OBRA</span><h1>Control de Avance</h1><p>Valor ganado · EVM</p></div><span class="evm-data-badge">${m.physical!=null?'Mediciones disponibles':m.coverage?'Mediciones parciales':'Sin mediciones físicas'}</span></header><div class="evm-toolbar"><div><button class="evm-back" id="evmBack" aria-label="Volver a las obras">←</button><label for="evmWork">Obra</label><select id="evmWork">${NATIVE_WORKS.filter(w=>!w.archived_at||w.id===id).map(w=>`<option value="${esc(w.id)}" ${w.id===id?'selected':''}>${esc(w.name)}</option>`).join('')}</select></div><span>${icon('calendar')}Corte de datos: <b>${dateLabel(date)}</b></span></div><div class="evm-kpis">${card('PV','Valor planificado','calendar',m.pv,'Falta planificación de costes')}${card('EV','Valor ganado','layers',m.ev,'Falta el coste planificado')}${card('AC','Coste real acumulado','money',m.ac,'Falta coste real acumulado')}${card('BAC','Presupuesto de coste','file',m.bac,'Pendiente de identificar y aprobar')}${card('CPI','EV / AC','check',m.cpi,'No calculable','evm-cost')}${card('SPI','EV / PV','clock',m.spi,'No calculable','evm-schedule')}${card('Previsión','Coste final por tendencia','chart',m.eac,'No calculable')}</div><div class="evm-main">${panel('Avance físico · Planificado y real','chart',physicalChart(physical),'evm-curve')}<div class="evm-side">${panel('Avance físico de la obra','layers',progress('Real · medición ponderada',m.physical,'#35865a',m.physical==null?`${m.coverage} de ${m.total} actividades con medición; total no calculable`:'Última medición: '+dateLabel(m.lastMeasurement))+progress('Previsto · planificación original',m.planned,'#256b7c',m.planned==null?'Falta una planificación original completa':'Previsión lineal por días; ponderación original'))}${panel('Previsión de cierre','file',`<div class="evm-forecast">${stat('Coste final por tendencia',m.eac,'Requiere BAC y CPI válidos')}${stat('Margen final estimado',m.margin,'Requiere contrato y coste final estimado')}</div>`)}</div></div><div class="evm-bottom">${panel('Contrato y certificación','file',`<div class="evm-contract">${stat('Importe contratado',m.contract,'Ingreso contractual')}${stat('Producción contractual',m.production,'Valor a precios de venta')}${stat('Certificado al cliente',m.certified,'Acumulado aprobado')}${stat('Pendiente de certificar',m.pending,'Producción menos certificado')}</div>`)}${panel('Indicadores y situación','chart',`<div class="evm-status"><div>${icon('check')}<span>Coste · CPI</span><b>Sin datos</b><small>No evaluable</small></div><div>${icon('clock')}<span>Plazo · SPI</span><b>Sin datos</b><small>No evaluable</small></div></div>`)}</div><footer class="evm-footer"><span>El avance físico procede de mediciones, no del tiempo transcurrido.</span><div><button id="evmRecord">Ficha de obra</button><button id="evmPlan">Abrir planificación</button></div></footer><details class="evm-method"><summary>Fuentes, datos pendientes y criterios de cálculo</summary><p>Fuente del avance: mediciones fechadas de las actividades finales del Gantt. Las fases contenedoras no se suman otra vez. Una actividad sin medición no se considera automáticamente al 0 %.</p><p>Los campos actuales «Coste previsto» y «Coste real acumulado» no distinguen coste de producción. Por eso no se convierten automáticamente en BAC o AC. Faltan fuentes identificadas de presupuesto de coste aprobado, coste real, importe contractual, producción y certificaciones.</p><p>Con esas fuentes: CPI = EV / AC; SPI = EV / PV; EAC = BAC / CPI, suponiendo que se mantiene la eficiencia de coste. Un denominador cero o un dato ausente deja el resultado como «No calculable».</p><p>EV/BAC es un porcentaje ponderado por coste y solo podrá mostrarse cuando exista la base económica correspondiente.</p></details></div>`;
 $('evmBack').onclick=()=>works();$('evmWork').onchange=e=>render(e.target.value);$('evmRecord').onclick=()=>oldDetail(id);$('evmPlan').onclick=()=>gCanPlan(work)?openPlanning(id):editPlan(id);
}
detail=render;
})(typeof window==='undefined'?globalThis:window);
