/* Local vector PDF export: no upload, no data writes and no dependence on viewport. */
(function(root){
'use strict';
const day=s=>{const n=Date.parse(s+'T00:00:00Z')/86400000;if(!/^\d{4}-\d{2}-\d{2}$/.test(s||'')||!Number.isFinite(n)||date(n)!==s)throw Error('Fecha no válida.');return n},date=n=>new Date(n*86400000).toISOString().slice(0,10);
const displayDate=s=>String(s).split('-').reverse().join('/');
const pendingColor='0.28 0.48 0.68',barBorder='0.15 0.30 0.45',doneColor='0.46 0.65 0.60',grayText='0.36 0.41 0.45',weekColor='0.74 0.80 0.85',closedColor='0.93 0.94 0.95',linkColor='0.32 0.40 0.48';
const esc=s=>'('+String(s??'').replace(/[–—→−]/g,'-').replace(/[^\x20-\xFF]/g,'?').replace(/[\\()\x80-\xFF]/g,c=>c.charCodeAt(0)>127?'\\'+c.charCodeAt(0).toString(8).padStart(3,'0'):'\\'+c)+')';
function wrap(s,max){const words=String(s||'').split(/\s+/),out=[];let line='';for(let word of words){if(line.length+word.length+1>max&&line){out.push(line);line=''}while(word.length>max){if(line){out.push(line);line=''}out.push(word.slice(0,max));word=word.slice(max)}if(word)line+=(line?' ':'')+word}if(line)out.push(line);return out.length?out:['']}
function activityNumbers(rows){
  const ids=new Set(rows.map(row=>row.id)),siblings=new Map(),parts=new Map(),numbers=new Map();
  for(const row of rows){
    const parent=ids.has(row.parent_id)?row.parent_id:null;
    const position=(siblings.get(parent)||0)+1;
    siblings.set(parent,position);
    parts.set(row.id,{parent,position});
  }
  for(const {id} of rows){
    const path=[],seen=new Set();
    let current=id;
    while(parts.has(current)&&!seen.has(current)){
      seen.add(current);
      const {parent,position}=parts.get(current);
      path.unshift(position);
      current=parent;
    }
    numbers.set(id,path.join('.'));
  }
  return numbers;
}
function layout(rows,options={}){
 if(!rows?.length)throw Error('No hay actividades para imprimir.');
 const paper=options.paper==='A4'?'A4':'A3',[width,height]=paper==='A3'?[1191,842]:[842,595],margin=28,nameWidth=Math.min(paper==='A3'?211:178,Math.max(paper==='A3'?166:146,124+Math.max(...rows.map(p=>String(p.name??'').length))*1.18)),dateWidth=49,daysWidth=30,table=nameWidth+2*dateWidth+daysWidth,timeline=width-margin*2-table;
 const bounds=[...rows,...(options.references||[]).flatMap(v=>v.phases.filter(p=>rows.some(r=>r.id===p.id)))],fullLo=Math.min(...bounds.map(p=>day(p.start))),fullHi=Math.max(...bounds.map(p=>day(p.end)))+1,lo=options.start?day(options.start):fullLo,hi=options.end?day(options.end)+1:fullHi;
 if(hi<=lo||hi-lo>3661)throw Error('Elige un intervalo de hasta diez años.');
 const active=rows.filter(p=>day(p.start)<hi&&day(p.end)>=lo);
 if(!active.length)throw Error('No hay actividades en ese intervalo.');
 const scale=options.scale||'fit',fit=scale==='fit',span=scale==='day'?Math.max(1,Math.floor(timeline/20)):scale==='week'?Math.max(7,Math.floor(timeline/5)):scale==='month'?Math.max(28,Math.floor(timeline/1.5)):hi-lo,columns=[];
 for(let from=lo;from<hi;from+=span)columns.push({lo:from,hi:Math.min(hi,from+span)});
 const body=height-166,numbers=activityNumbers(rows);
 const measure=factor=>active.map(p=>{
  const indent=Math.min(16,Math.max(0,(Number(p.level||1)-1)*7));
  const number=numbers.get(p.id)||'';
  const available=nameWidth-18-indent;
  const nameLines=wrap(number+'  '+p.name,Math.max(1,Math.floor(available/(4.5*factor))));
  const contractorLines=options.contractors&&p.contractor_name?wrap(p.contractor_name,Math.max(1,Math.floor(available/(4*factor)))):[];
  return {row:p,index:rows.indexOf(p)+1,nameLines,contractorLines,fontScale:factor,height:(factor===1?Math.max(30,(nameLines.length+contractorLines.length)*11+12):Math.max(16,(nameLines.length+contractorLines.length)*9+2)*factor)};
 });
 let measured=measure(1);
 if(fit&&measured.reduce((n,r)=>n+r.height,0)>body){
  let low=0,high=1;
  for(let i=0;i<24;i++){
   const factor=(low+high)/2,candidate=measure(factor);
   if(candidate.reduce((n,r)=>n+r.height,0)<=body)low=factor;else high=factor;
  }
  measured=measure(low);
 }
 const chunks=[];let chunk=[],used=0;
 for(const item of measured){
  if(!fit&&used+item.height>body&&chunk.length){chunks.push(chunk);chunk=[];used=0}
  chunk.push(item);used+=item.height;
 }
 if(chunk.length)chunks.push(chunk);
 return {paper,width,height,margin,table,timeline,nameWidth,dateWidth,lo,hi,fit,pages:columns.flatMap((column,ci)=>chunks.map((chunk,ri)=>({column,rows:chunk,timePage:ci+1,rowPage:ri+1,timePages:columns.length,rowPages:chunks.length})))};
}
function pdf(work,rows,options={}){if(options.contractual)options={...options,contractors:false,progress:false,calendar:null};const model=layout(rows,options),{width:W,height:H,margin:M,table:T,timeline:TW}=model,streams=[];const all=new Map(rows.map(p=>[p.id,p]));for(const [pi,page] of model.pages.entries()){const ops=[],{lo,hi}=page.column,px=TW/(hi-lo),x0=M+T,top=H-116,positions=new Map();const text=(value,x,y,size=8,color='0.12 0.2 0.3')=>ops.push(`${color} rg BT /F1 ${size} Tf ${x.toFixed(2)} ${y.toFixed(2)} Td ${esc(value)} Tj ET`),line=(x,y,xx,yy,color='0.84 0.88 0.92')=>ops.push(`${color} RG 0.5 w ${x.toFixed(2)} ${y.toFixed(2)} m ${xx.toFixed(2)} ${yy.toFixed(2)} l S`),rect=(x,y,w,h,color)=>ops.push(`${color} rg ${x.toFixed(2)} ${y.toFixed(2)} ${w.toFixed(2)} ${h.toFixed(2)} re f`),at=n=>x0+(Math.max(lo,Math.min(hi,n))-lo)*px;
const heading=(options.title?.trim()||work.name)+' · '+(options.planningLabel||(options.contractual?'Planificación Contractual':'Planificación Actualizada'));
const planningDateLabel=!options.contractual&&options.planningDate!==undefined?'Fecha de Planificación: '+(options.planningDate?displayDate(options.planningDate):'-'):'';
// One text run: the date follows the actual glyph widths, not an estimated x offset.
const fullHeading=planningDateLabel?heading+' · '+planningDateLabel:heading;
const headingSize=Math.min(19,(W-2*M)/(fullHeading.length*0.68));
text(fullHeading,M,H-39,headingSize);
const fromLabel='Fecha de Inicio: '+displayDate(date(Math.min(...rows.map(p=>day(p.start)))));
const toLabel='Fecha de Finalización: '+displayDate(date(Math.max(...rows.map(p=>day(p.end)))));
text(fromLabel,M,H-60,10);text(toLabel,M+fromLabel.length*5.15+11,H-60,10);
line(M,H-73,W-M,H-73,'0.16 0.31 0.46');
rect(M,top,T+TW,25,'0.91 0.94 0.97');text('ACTIVIDAD',M+6,top+9,8);const cols=[M+model.nameWidth+5,M+model.nameWidth+model.dateWidth+5,M+model.nameWidth+model.dateWidth*2+5];text('INICIO',cols[0],top+9);text('FIN',cols[1],top+9);text('DÍAS',cols[2],top+9);
const weeks=[];
for(let n=lo;n<hi;n++){if(new Date(n*86400000).getUTCDay()===1)weeks.push(n)}
const labelWidth=41;
let lastLabel=-Infinity;
if(!weeks.length||at(weeks[0])-at(lo)>=labelWidth){text(displayDate(date(lo)),at(lo)+2,top+9,7);lastLabel=at(lo)}
for(const tick of weeks){const x=at(tick);if(x-lastLabel>=labelWidth&&x+labelWidth<=W-M){text(displayDate(date(tick)),x+2,top+9,7);lastLabel=x}}
let y=top;for(const item of page.rows){const p=item.row,next=y-item.height,cy=(y+next)/2;positions.set(p.id,{cy:options.references?.length?cy+3*item.fontScale:cy,y,next,p,f:item.fontScale});if(item.index%2===0)rect(M,next,T+TW,item.height,'0.97 0.98 0.99');if(options.calendar){for(let n=lo;n<hi;n++){const s=date(n),e=options.calendar.exceptions?.find(e=>e.date===s),working=e?e.working:options.calendar.weekdays.includes(new Date(n*86400000).getUTCDay());if(!working)rect(at(n),next,px,item.height,closedColor)}}for(const monday of weeks)if(monday>lo)line(at(monday),y,at(monday),next,weekColor);const f=item.fontScale,leading=f===1?11:9,barY=positions.get(p.id).cy,barHalf=(options.references?.length?4:5)*f;let ty=y-(f===1?12:9)*f;const indent=Math.min(16,Math.max(0,(Number(p.level||1)-1)*7));for(const s of item.nameLines){text(s,M+6+indent,ty,8*f);ty-=leading*f}for(const s of item.contractorLines){text(s,M+6+indent,ty,7*f,grayText);ty-=leading*f}text(displayDate(p.start),cols[0],cy,7*f);text(displayDate(p.end),cols[1],cy,7*f);text(p.milestone?'Hito':String(p.duration_days??day(p.end)-day(p.start)+1),cols[2],cy,7*f);const start=day(p.start),end=day(p.end)+1;if(start<hi&&end>lo){const bx=at(start),bw=Math.max(1,at(end)-bx);if(p.milestone){const mx=Math.min(W-M-barHalf,Math.max(x0+barHalf,bx));ops.push(`0.15 0.39 0.67 rg ${mx} ${barY+barHalf} m ${mx+barHalf} ${barY} l ${mx} ${barY-barHalf} l ${mx-barHalf} ${barY} l h f`)}else{const progress=options.progress&&Number.isFinite(p.progress)?Math.max(0,Math.min(100,p.progress)):null;
rect(bx,barY-barHalf,bw,2*barHalf,p.is_group&&!options.progress?'0.25 0.34 0.45':options.contractual?'0.36 0.59 0.82':pendingColor);
if(progress!==null){
const progressWidth=at(start+(end-start)*progress/100)-bx;
if(progressWidth>0)rect(bx,barY-barHalf,progressWidth,2*barHalf,doneColor);

}
// Stroke after both fills, so completed and pending bars share the same visible border.
if(!options.contractual)ops.push(`${barBorder} RG ${Math.min(0.65,0.65*f).toFixed(2)} w ${bx.toFixed(2)} ${(barY-barHalf).toFixed(2)} ${bw.toFixed(2)} ${(2*barHalf).toFixed(2)} re S`);
if(start<lo)text('<',bx+1,cy+8*f,7*f);if(end>hi)text('>',x0+TW-6,cy+8*f,7*f)}}for(const ref of options.references||[]){const match=ref.phases.find(r=>r.id===p.id);if(!match)continue;const color=ref.kind==='contractual'?'0.75 0.18 0.15':'0.83 0.42 0.07',yy=barY-(ref.kind==='contractual'?6:9)*f,from=day(match.start),until=day(match.end)+1;if(from<hi&&until>lo){const x=at(from),xx=at(until);line(x,yy,xx,yy,color);line(x,yy-f,x,yy+f,color);line(xx,yy-f,xx,yy+f,color)}}line(M,next,W-M,next);y=next}
line(x0,top,x0,y);for(const x of cols)line(x-5,top,x-5,y);
// Week separators use the same thin stroke as the rest of the table.
for(const monday of weeks)if(monday>lo)line(at(monday),top+25,at(monday),top,weekColor);
// Optional orthogonal arrows join actual bars only, never the comparison references.
if(options.links===true)for(const item of page.rows){
 const p=item.row,target=positions.get(p.id),edges=p.dependency_links||(p.depends_on||[]).map(id=>({id,type:'FS'}));
 for(const edge of edges){
  const pred=all.get(edge.id),source=positions.get(edge.id);if(!pred||!source||source===target)continue;
  const fromDay=day(edge.type==='SS'?pred.start:pred.end)+(edge.type==='SS'||pred.milestone?0:1),toDay=day(p.start);
  if(fromDay<lo||fromDay>hi||toDay<lo||toDay>=hi)continue;
  const left=x0,right=W-M,sy=source.cy,ty=target.cy;
  const aim=Math.max(left+2,Math.min(right-2,at(toDay))),sx=Math.min(right-1,Math.max(left+1,at(fromDay)));
  const elbow=sx+Math.min(7,(aim-sx)/2);
  const pts=aim-sx>=8?[[sx,sy],[elbow,sy],[elbow,ty],[aim,ty]]:(()=>{
   const upper=ty<sy,half=(options.references?.length?4:5)*target.f,gap=Math.max(2,2*target.f),edgeY=ty+(upper?half:-half);
   const elbowX=Math.max(left+1,Math.min(right-1,sx+(edge.type==='SS'?-5:5)));
   const join=Math.max(left+2,Math.min(right-2,aim+(p.milestone?0:2)));
   const midY=edgeY+(upper?gap:-gap);return [[sx,sy],[elbowX,sy],[elbowX,midY],[join,midY],[join,edgeY]];
  })();
  const tip=pts.at(-1),prev=pts.at(-2),len=Math.hypot(tip[0]-prev[0],tip[1]-prev[1]);if(!len)continue;
  const ux=(tip[0]-prev[0])/len,uy=(tip[1]-prev[1])/len,size=Math.min(3.2,len),x=tip[0]-ux*size,yy=tip[1]-uy*size;
  for(let i=1;i<pts.length;i++)line(...pts[i-1],...pts[i],linkColor);
  const boundedX=v=>Math.max(left,Math.min(right,v)).toFixed(2);
  ops.push(`${linkColor} rg ${boundedX(tip[0])} ${tip[1].toFixed(2)} m ${boundedX(x-uy*1.65)} ${(yy+ux*1.65).toFixed(2)} l ${boundedX(x+uy*1.65)} ${(yy-ux*1.65).toFixed(2)} l h f`);
 }
}
if(!model.fit)text('Página '+(pi+1)+' / '+model.pages.length+' · Filas '+page.rowPage+'/'+page.rowPages+' · Periodo '+page.timePage+'/'+page.timePages,M,18,8);
if(options.progress){rect(M,35,12,6,doneColor);text('Avance realizado',M+16,34.8,8);rect(M+93,35,12,6,pendingColor);text('Pendiente',M+109,34.8,8)}
const legendX=M+(options.progress?181:0);
line(legendX,33,legendX,42,weekColor);text('Inicio de semana',legendX+5,34.8,8);
if(options.calendar){rect(legendX+82,35,12,6,closedColor);text('Fines de semana, festivos y no laborables',legendX+98,34.8,8)}
if((options.references||[]).length)text(options.references.map(v=>(v.kind==='contractual'?'Rojo: contractual':'Naranja: planificada')+' V'+v.version+' ('+(v.status==='approved'?'aprobada':'borrador')+')').join(' · '),legendX+(options.calendar?260:82),34.8,8);
streams.push(ops.join('\n'))}
const objects=['<< /Type /Catalog /Pages 2 0 R >>','','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'],refs=[];for(const stream of streams){const n=objects.length+1;refs.push(n+' 0 R');objects.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${n+1} 0 R >>`);objects.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)}objects[1]=`<< /Type /Pages /Kids [${refs.join(' ')}] /Count ${streams.length} >>`;let out='%PDF-1.4\n',offsets=[];objects.forEach((object,i)=>{offsets.push(out.length);out+=(i+1)+' 0 obj\n'+object+'\nendobj\n'});const xref=out.length;out+='xref\n0 '+(objects.length+1)+'\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+(objects.length+1)+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return new TextEncoder().encode(out)}
root.TCGanttPrint={layout,pdf,activityNumbers};if(typeof module!=='undefined')module.exports=root.TCGanttPrint;if(typeof document==='undefined')return;
let blobUrl=null;
root.gPrint=async function(){const workId=G2.work,epoch=sessionEpoch,identity=root.tcGanttViewIdentity?.(),active=()=>epoch===sessionEpoch&&G2.work===workId&&mode==='gantts'&&root.tcGanttViewIdentity?.()===identity,work=NATIVE_WORKS.find(w=>w.id===workId);if(G2.busy||G2.draft){gMessage('Guarda o actualiza el borrador antes de imprimir.',true);return}if(root.tcGanttAwaitReferences){const ready=await root.tcGanttAwaitReferences({forPrint:true});if(!active())return;if(!ready){gMessage('No se pudieron comprobar las referencias del PDF. Vuelve a pulsar Imprimir PDF.',true);return}}if(G2.busy||G2.draft)return;const selection=root.tcGanttPrintContext?.(),plan=selection?{...planOf(workId),phases:selection.phases}:planOf(workId);let versions=[];try{if(!selection)versions=await readAll('elite_contract_plan_versions','work_id=eq.'+workId+'&order=revision.desc')}catch(e){gMessage('No se pudieron cargar las revisiones contractuales: '+e.message,true);return}const planningDate=selection?.kind==='updated'&&root.tcGanttPlanningDate?await root.tcGanttPlanningDate():undefined;if(!active()||G2.busy||G2.draft||planOf(workId).revision!==plan.revision)return;dialogForm(`<form id="gpForm"><div class="top"><h2>Imprimir / PDF</h2><button id="closeTask" class="light" type="button">✕</button></div>${selection?'<input id="gpSource" type="hidden" value="internal">':`<label>Cronograma<select id="gpSource"><option value="internal">Vista seleccionada · revisión ${plan.revision}</option>${versions.map(v=>`<option value="${v.id}">Contractual ${v.revision} · ${String(v.title??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c])}</option>`).join('')}</select></label>`}<label>Título del PDF<input id="gpTitle" maxlength="160"></label><div class="form-pair"><label>Papel<select id="gpPaper"><option>A3</option><option>A4</option></select></label><div><input id="gpScale" type="hidden" value="fit"><strong>Ajustar a una hoja</strong></div></div><div class="form-pair"><label>Desde · vacío: todo<input id="gpStart" type="date"></label><label>Hasta · vacío: todo<input id="gpEnd" type="date"></label></div><div id="gpInternal"><label class="gp-toggle"><input id="gpProgress" type="checkbox" checked>Incluir avance</label><label class="gp-toggle"><input id="gpContractors" type="checkbox" checked>Mostrar subcontratas</label></div><label class="gp-toggle"><input id="gpLinks" type="checkbox">Mostrar vinculaciones</label><p class="small">Incluye todas las actividades del periodo en una hoja.</p><button class="light">Generar vista previa</button><div id="gpError" role="status" class="status err"></div><div id="gpPreview"></div></form>`);const $=id=>document.getElementById(id),form=$('gpForm');$('gpTitle').value=work.name;$('gpInternal').hidden=!!selection&&selection.kind!=='updated';const invalidate=()=>{$('gpPreview').replaceChildren();$('gpInternal').hidden=$('gpSource').value!=='internal'||!!selection&&selection.kind!=='updated'};form.addEventListener('input',invalidate);form.onsubmit=e=>{e.preventDefault();try{if(!active()||G2.busy||G2.draft)throw Error('Cambió la planificación. Vuelve a abrir la impresión.');const version=versions.find(v=>v.id===$('gpSource').value),internal=!version,source=internal?plan.phases:version.items.map((p,i)=>({id:'contract-'+i,name:p.name,start:p.start,end:p.end,milestone:p.milestone,level:1,depends_on:[]})),rows=source.map(p=>({...p,...(internal?{progress:gProgress(p),contractor_name:CONTRACTORS.find(c=>c.id===p.contractor_id)?.name||''}:{})})),options={planningDate,planningLabel:selection?.kind==='planned'?'Planificación '+(selection.version?.version===0?'inicial':'V'+selection.version?.version):selection?.kind==='contractual'?'Planificación contractual V'+selection.version?.version:'Planificación Actualizada',references:internal?selection?.references||[]:[],title:$('gpTitle').value,paper:$('gpPaper').value,scale:$('gpScale').value,start:$('gpStart').value,end:$('gpEnd').value,contractual:!internal||selection&&selection.kind!=='updated',reference:internal?(selection?.version?'V'+selection.version.version+' · '+(selection.version.status==='approved'?'Aprobada':'Borrador'):'Revisión '+plan.revision)+(selection?.economicDate?' · Costes: '+selection.economicDate:' · Sin costes vinculados'):'Revisión '+version.revision+' · Aprobada '+version.approved_date,progress:internal&&$('gpProgress').checked,contractors:internal&&$('gpContractors').checked,calendar:internal?tcCalendarForWork(workId):null,links:$('gpLinks').checked},bytes=pdf(work,rows,options),model=layout(rows,options);if(blobUrl)URL.revokeObjectURL(blobUrl);blobUrl=URL.createObjectURL(new Blob([bytes],{type:'application/pdf'}));$('gpPreview').innerHTML=`<p>${model.pages.length} página(s) · ${model.paper} horizontal</p>${Math.min(...model.pages.flatMap(p=>p.rows.map(r=>8*r.fontScale)))<6?'<p class="small">Texto reducido para ajustar todo a una hoja. Prueba en A3 o acota el intervalo para leerlo mejor.</p>':''}<div class="form-actions"><a class="dark" id="gpDownload">Descargar PDF</a><a class="light" id="gpOpen" target="_blank" rel="noopener">Abrir / Imprimir</a></div><iframe title="Vista previa del Gantt" style="width:100%;height:340px;border:1px solid #dbe3ee"></iframe>`;$('gpDownload').href=blobUrl;$('gpDownload').download='Gantt-'+work.name.replace(/[^a-zA-Z0-9_-]/g,'-')+'-'+(internal?'interno':'contractual-'+version.revision)+'.pdf';$('gpOpen').href=blobUrl;$('gpPreview').querySelector('iframe').src=blobUrl;$('gpError').textContent=''}catch(error){$('gpError').textContent=error.message}}};
const previous=gRender;gRender=function(){previous();const tools=document.querySelector('.g-tools');if(!tools)return;const button=document.createElement('button');button.className='light';button.id='gPrintButton';button.setAttribute('aria-label','Imprimir / PDF');button.title='Imprimir / PDF';button.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="M6 9V3h12v6M6 17H3V9h18v8h-3M6 14h12v7H6zM17 11h1"/></svg><span class="g-print-text">Imprimir / PDF</span>';button.disabled=!!G2.busy||!!G2.draft;button.onclick=gPrint;tools.append(button)};
})(typeof window==='undefined'?globalThis:window);
