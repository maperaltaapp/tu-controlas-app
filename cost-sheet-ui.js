/* One editable worksheet; writes only an explicitly submitted immutable revision. */
(function(root){'use strict';
const model=root.TCCostSheet,esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])),labels={offer:'Oferta',initial:'Plan inicial',updated:'Plan actualizado'};
const euro=n=>n===null||n===undefined?'':new Intl.NumberFormat('es-ES',{maximumFractionDigits:2}).format(n)+' €';
const rpc=async(name,payload)=>eliteRequest('/rest/v1/rpc/'+name,{method:'POST',body:JSON.stringify(payload)});
async function mount(host,{workId,owner,date,guard,onSaved=()=>{},onBusy=()=>{},onDirty=()=>{}}){
 const token=crypto.randomUUID();host.dataset.sheetToken=token;
 const live=()=>host.isConnected&&host.dataset.sheetToken===token&&guard();
 host.innerHTML='<p role="status">Cargando costes…</p>';
 try{
  const before=await rpc('tc_cost_sheet_context',{target_work:workId});if(!live())return;
  const readEntries=()=>readAll('elite_work_economic_entries','work_id=eq.'+encodeURIComponent(workId)+'&order=entry_date.asc,id.asc');
  const [plans,loadedEntries,records,assignments]=await Promise.all([readAll('elite_work_plans','work_id=eq.'+encodeURIComponent(workId)),readEntries(),readAll('tc_cost_forecast_snapshots','work_id=eq.'+encodeURIComponent(workId)+'&order=as_of.asc,created_at.asc'),before&&Object.hasOwn(before,'contracts')?readAll('elite_work_contractors','work_id=eq.'+encodeURIComponent(workId)):[]]);
  let entries=loadedEntries;
  if(!live())return;
  if(plans.length>1||[...plans,...entries,...records,...assignments].some(r=>r.user_id!==owner||r.work_id!==workId))throw Error('No se pudieron verificar los datos de esta obra.');
  const after=await rpc('tc_cost_sheet_context',{target_work:workId});if(!live())return;
  if(JSON.stringify(before)!==JSON.stringify(after))throw Error('Los datos cambiaron durante la carga. Vuelve a cargar.');
  const plan=plans[0]||{phases:[]},prepared=model.seed({plan,entries,records,date}),state={input:prepared.input,date:prepared.date,context:after,operation:crypto.randomUUID(),pending:null,busy:false,contractCut:null,contractUndo:new Map()};
  const initialSeedDate=prepared.initialAvailableFrom;
  const initialSeed=initialSeedDate?new Map(prepared.input.rows.map(row=>[row.id,row.initial])):new Map();
  const seededIndirects=prepared.input.includes_indirect.initial;
  const needsReportCheck=a=>a.activity_id&&a.economic_terms?.some(t=>t.mode==='unit'||t.mode==='fixed'&&!Object.hasOwn(t,'activity_allocations'));
  const currentBalances=async(asOf)=>{
   const scoped=async table=>{
    const rows=await readAll(table,'work_id=eq.'+encodeURIComponent(workId));
    if(rows.some(r=>r.user_id!==owner||r.work_id!==workId))throw Error('No se pudieron verificar los datos de esta obra.');
    return rows;
   };
   const fresh=await scoped('elite_work_contractors');if(!live())return null;
   const reports=fresh.some(needsReportCheck)?await scoped('elite_daily_reports'):[];if(!live())return null;
   return model.contractBalances({assignments:fresh,entries,rows:state.input.rows,date:asOf,activities:plan.phases,reports});
  };
  const contextKey=(context,omitEntries=false)=>JSON.stringify(Object.keys(context||{}).sort().filter(key=>!omitEntries||key!=='entries').map(key=>[key,context[key]]));
  async function refreshEntriesOnly(){
   const current=await rpc('tc_cost_sheet_context',{target_work:workId});if(!live())return false;
   if(!current?.entries||current.entries===state.context?.entries||contextKey(current,true)!==contextKey(state.context,true))return false;
   const fresh=await readEntries();if(!live())return false;
   if(!Array.isArray(fresh)||fresh.some(row=>row.user_id!==owner||row.work_id!==workId))throw Error('No se pudieron verificar los costes de esta obra.');
   const checked=await rpc('tc_cost_sheet_context',{target_work:workId});if(!live())return false;
   if(contextKey(checked)!==contextKey(current))return false;
   entries=fresh;state.context=checked;return true;
  }
  render();
  function render(){
   if(!live())return;
   host.innerHTML=`<form class="ec-cost-sheet" novalidate><fieldset class="ec-sheet-fields"><legend class="sr-only">Planilla de costes directos</legend><div class="ec-sheet-top"><label>Fecha de corte<input data-sheet-date type="date" min="1900-01-01" max="${esc(date)}" value="${esc(state.date)}" required></label><div><span class="ec-sheet-label">Precio de venta</span><strong data-sheet-sale></strong></div></div><div class="ec-sheet-tools"><button type="button" class="light" data-sheet-import>Importar Excel/PDF</button>${assignments.some(a=>needsReportCheck(a)||a.economic_terms?.some(t=>t.activity_allocations?.length))?'<button type="button" class="light" data-sheet-contracts>Revisar contratos</button>':''}${model.leaves(plan.phases).length?'':'<button type="button" class="light" data-sheet-add>+ Partida</button>'}</div><div class="ec-sheet-scroll"><table class="ec-sheet-table"><thead><tr><th><span class="ec-sheet-heading">Partida</span></th>${model.columns.map(k=>'<th><span class="ec-sheet-heading">'+labels[k]+'</span></th>').join('')}</tr></thead><tbody>${state.input.rows.map((r,i)=>`<tr><th scope="row">${r.activity_id?esc(r.name):`<input data-sheet-name="${i}" aria-label="Nombre de partida ${i+1}" maxlength="500" value="${esc(r.name)}">${state.input.rows.length>1?`<button type="button" class="ec-sheet-remove" data-sheet-remove="${i}">Quitar</button>`:''}`}</th>${model.columns.map(k=>`<td><input data-sheet-row="${i}" data-sheet-column="${k}" type="text" inputmode="decimal" aria-label="${labels[k]} · ${esc(r.name)}" value="${r[k]===null?'':esc(r[k])}" autocomplete="off"></td>`).join('')}</tr>`).join('')}</tbody><tfoot><tr><th>Total</th>${model.columns.map(k=>'<td data-sheet-total="'+k+'"></td>').join('')}</tr></tfoot></table></div><div class="ec-sheet-actual"><label>Coste real acumulado<select data-sheet-mode><option value="records"${state.input.actual_mode==='records'?' selected':''}>De los registros al corte</option><option value="manual"${state.input.actual_mode==='manual'?' selected':''}>Acumulado manual al corte</option></select></label><label>Real acumulado (€)<input data-sheet-actual type="text" inputmode="decimal" autocomplete="off"></label><div><span class="ec-sheet-label">Pendiente estimado</span><strong data-sheet-remaining></strong></div></div>${prepared.warnings.length?'<p class="small">'+prepared.warnings.map(esc).join(' ')+'</p>':''}<p class="ec-sheet-cutoff-warning" data-sheet-cutoff-warning role="status" hidden></p><p class="status err" data-sheet-status role="status" aria-live="polite"></p><button class="dark" data-sheet-save type="submit">Guardar</button></fieldset></form><details class="ec-sheet-history"><summary>Historial de costes</summary>${historyHTML(records)}</details>`;
   const form=host.querySelector('form'),find=s=>form.querySelector(s);
   const dirty=()=>{state.operation=crypto.randomUUID();onDirty()};
   form.querySelectorAll('[data-sheet-row]').forEach(input=>input.oninput=()=>{
    dirty();
    const row=state.input.rows[+input.dataset.sheetRow],column=input.dataset.sheetColumn;
    if(column==='updated')state.contractUndo.delete(row.id); // A later manual edit owns this cell.
    if(column==='initial')initialSeed.delete(row.id);
    row[column]=input.value.trim().replace(',','.');recalculate();
   });
   form.querySelectorAll('[data-sheet-name]').forEach(input=>input.oninput=()=>{dirty();state.input.rows[+input.dataset.sheetName].name=input.value});
   form.querySelectorAll('[data-sheet-remove]').forEach(button=>button.onclick=()=>{if(state.busy)return;state.input.rows.splice(+button.dataset.sheetRemove,1);dirty();render()});
   if(find('[data-sheet-add]'))find('[data-sheet-add]').onclick=()=>{if(state.busy||state.input.rows.length>=200)return;state.input.rows.push({id:'custom:'+crypto.randomUUID(),activity_id:null,name:'Nueva partida',offer:null,initial:null,updated:null});dirty();render()};
   find('[data-sheet-date]').onchange=event=>{
    dirty();if(state.input.actual_mode==='manual'&&state.date!==event.target.value)state.input.manual_actual=null;
    state.date=event.target.value;syncInitialSeed();syncActual();recalculate();
   };
   find('[data-sheet-mode]').onchange=event=>{dirty();state.input.actual_mode=event.target.value;state.input.manual_actual=null;syncActual();recalculate()};
   find('[data-sheet-actual]').oninput=event=>{dirty();state.input.manual_actual=event.target.value.trim().replace(',','.');recalculate()};
   find('[data-sheet-import]').onclick=()=>{if(live())importDialog(state.input,{live,readScope:async()=>{
    const cut=state.date;
    if(!/^\d{4}-\d{2}-\d{2}$/.test(cut))throw Error('Revisa la fecha de corte.');
    const [reports,freshAssignments]=await Promise.all([
     readAll('elite_daily_reports','work_id=eq.'+encodeURIComponent(workId)+'&report_date=lte.'+encodeURIComponent(cut),'id,work_id,user_id,report_date,updated_at,activities'),
     readAll('elite_work_contractors','work_id=eq.'+encodeURIComponent(workId))
    ]);
    if(!live()||state.date!==cut||reports.some(r=>r.user_id!==owner||r.work_id!==workId)||freshAssignments.some(r=>r.user_id!==owner||r.work_id!==workId))throw Error('Vuelve a cargar los partes y contratos de la obra.');
    return {date:cut,workId,owner,reports,assignments:freshAssignments};
   },allowNew:!model.leaves(plan.phases).length,apply:input=>{if(live()&&!state.busy){
    const previous=new Map(state.input.rows.map(row=>[row.id,row.initial]));
    for(const row of input.rows)if(String(previous.get(row.id)??'')!==String(row.initial??''))initialSeed.delete(row.id);
    state.input=input;dirty();render();
   }}})};
   const contracts=find('[data-sheet-contracts]');
   if(contracts&&state.contractCut){
    const withdraw=document.createElement('button');withdraw.type='button';withdraw.className='light';withdraw.dataset.sheetDropContracts='';
    withdraw.textContent='Retirar propuesta de contratos';
    contracts.replaceWith(withdraw);
    withdraw.onclick=()=>{
     if(!live()||state.busy)return;
     for(const row of state.input.rows){
      const prior=state.contractUndo.get(row.id);
      if(prior&&String(row.updated??'')===String(prior.applied??''))row.updated=prior.value;
     }
     state.contractUndo.clear();state.contractCut=null;state.contractBalances=null;dirty();render();
     host.querySelector('[data-sheet-contracts]')?.focus();
    };
   }else if(contracts)contracts.onclick=async()=>{
    if(!live()||state.busy)return;
    const status=find('[data-sheet-status]'),request=state.operation,button=find('[data-sheet-contracts]');
    if(state.date!==date||state.input.actual_mode!=='records'){status.textContent='Usa el corte de hoy y el real de los registros.';return}
    button.disabled=true;
    try{
     const balances=await currentBalances(state.date);
     if(!live()||!form.isConnected||request!==state.operation||state.busy)return;
     if(!balances.length){status.textContent='No hay contratos aplicables a las partidas de este corte.';return}
     contractDialog(balances,state.input,{live,apply:input=>{
      if(live()&&!state.busy&&request===state.operation){
       const previous=new Map(state.input.rows.map(row=>[row.id,row.updated]));
       for(const row of input.rows){
        if(previous.has(row.id)&&String(previous.get(row.id)??'')!==String(row.updated??''))
         state.contractUndo.set(row.id,{value:previous.get(row.id),applied:row.updated});
       }
       state.input=input;state.contractCut=state.date;state.contractBalances=JSON.stringify(balances);dirty();render();
      }
     }});
    }catch(error){if(live()&&form.isConnected)status.textContent=error.message}
    finally{button.disabled=false}
   };
   form.onsubmit=save;syncInitialSeed();syncActual();recalculate();bindHistory(host,records);
   function syncInitialSeed(){
    if(!initialSeedDate||!initialSeed.size)return;
    const eligible=/^\d{4}-\d{2}-\d{2}$/.test(state.date)&&state.date>=initialSeedDate&&state.date<=date;
    for(const field of form.querySelectorAll('[data-sheet-column="initial"]')){
     const row=state.input.rows[+field.dataset.sheetRow];
     if(!initialSeed.has(row.id))continue;
     row.initial=eligible?initialSeed.get(row.id):null;field.value=row.initial??'';
    }
    if(state.input.rows.every(row=>initialSeed.has(row.id)))state.input.includes_indirect.initial=eligible?seededIndirects:null;
   }
   function syncActual(){const el=find('[data-sheet-actual]');el.readOnly=state.input.actual_mode==='records';el.value=state.input.actual_mode==='manual'?(state.input.manual_actual??''):''}
   function recalculate(){
    if(!live())return;
    const warning=find('[data-sheet-cutoff-warning]');
    warning.hidden=true;warning.textContent='';
    try{
     const values=model.calculation(state.input,entries,state.date);
     for(const k of model.columns)find('[data-sheet-total="'+k+'"]').textContent=euro(values.totals[k]);
     find('[data-sheet-sale]').textContent=euro(values.sale_total);
     find('[data-sheet-remaining]').textContent=euro(values.remaining_cost);
     if(state.input.actual_mode==='records')find('[data-sheet-actual]').value=values.actual_cost??'';
     const gap=state.date<=date?model.cutoffVariance(state.input.rows,plan.phases,state.date,values.actual_cost):null;
     if(gap){
      warning.textContent=`Revisa el coste al corte: ${euro(gap.actual)} reales frente a ${euro(gap.planned)} previstos en las partidas ${gap.partial?'con importe y ':''}con fin al corte. Hay ${euro(gap.shortfall)} menos en el real. Comprueba si es un ahorro o falta registrar algún coste.`;
      warning.hidden=false;
     }
     find('[data-sheet-status]').textContent='';return true;
    }catch(e){for(const k of model.columns)find('[data-sheet-total="'+k+'"]').textContent='';find('[data-sheet-remaining]').textContent='';if(state.input.actual_mode==='records'){let actual=null;try{actual=model.registeredActual(entries,state.date)}catch{}find('[data-sheet-actual]').value=actual??'';}find('[data-sheet-status]').textContent=e.message;return false}
   }
   async function save(event){
    event.preventDefault();if(!live()||state.busy)return;
    let input;try{
     if(!/^\d{4}-\d{2}-\d{2}$/.test(state.date)||state.date>date||state.date<'1900-01-01'||!Number.isFinite(Date.parse(state.date+'T00:00:00Z'))||new Date(state.date+'T00:00:00Z').toISOString().slice(0,10)!==state.date)throw Error('Revisa la fecha de corte.');
     if(state.contractCut&&(state.contractCut!==state.date||state.input.actual_mode!=='records'))throw Error('Conserva el corte y el real de los registros de la propuesta de contratos.');
     input=JSON.parse(JSON.stringify(state.input));for(const row of input.rows)for(const k of model.columns)row[k]=model.number(row[k]);input.manual_actual=model.number(input.manual_actual);model.validate(input);model.calculation(input,entries,state.date);
    }catch(e){find('[data-sheet-status]').textContent=e.message;return}
    state.busy=true;onBusy(true);find('fieldset').disabled=true;find('[data-sheet-status]').textContent='Guardando…';
    try{
     const unknown='No se pudo confirmar el guardado. Reintenta para comprobarlo; se conserva el borrador.';
     const readBack=async intent=>{
      let rows;
      try{rows=await readAll('tc_cost_forecast_snapshots','id=eq.'+encodeURIComponent(intent.operation)+'&work_id=eq.'+encodeURIComponent(workId));}
      catch{throw Error(unknown)}
      if(!live()||!rows.length)return null;
      const row=rows[0];
      if(rows.length!==1||row.id!==intent.operation||row.work_id!==workId||row.user_id!==owner||row.as_of!==intent.date||
       row.snapshot_type!=='worksheet'||!sameInput(row.worksheet_meta?.input,intent.input))throw Error('Lo guardado no coincide con el borrador. Actualiza antes de continuar.');
      return row;
     };
     const pending=state.pending;
     if(pending){
      const verified=await readBack(pending);if(!live())return;
      if(pending.date!==state.date||!sameInput(pending.input,input))
       throw Error(verified?'La revisión anterior se guardó. Recarga la planilla antes de enviar este nuevo borrador.':'Se conserva el borrador. Comprueba el guardado anterior antes de enviar cambios distintos.');
      if(verified){state.pending=null;await onSaved(verified);return}
     }
     if(state.contractBalances){
      const fresh=await currentBalances(state.date);if(!live())return;
      if(JSON.stringify(fresh)!==state.contractBalances)throw Error('Cambiaron los partes o los contratos. Revisa la propuesta antes de guardar.');
     }
     const intent=pending||{operation:state.operation,date:state.date,input};
     state.pending=intent;
     // This marker is transport only; immutable saved worksheets keep the canonical context.
     const context=intent.input.actual_mode==='records'?{...state.context,tc_accrual_rule:'cutoff-v3'}:state.context;
     try{await rpc('tc_save_cost_sheet',{operation_id:intent.operation,target_work:workId,cutoff:intent.date,expected_context:context,sheet_input:intent.input});}
     catch(error){
      if(!live())return;
      if(!(error instanceof TypeError)&&error?.status!==408&&!(error?.status>=500)&&error?.message!=='Respuesta no válida del servidor'){
       state.pending=null;
       if(intent.input.actual_mode==='records'&&!state.contractCut&&error.message==='Los datos de la obra cambiaron. Vuelve a cargar antes de guardar.'&&await refreshEntriesOnly()){
        if(live()&&recalculate())find('[data-sheet-status]').textContent='Se actualizaron los costes registrados. Revisa los importes y vuelve a guardar.';
        return;
       }
       throw error;
      }
     }
     if(!live())return;
     const verified=await readBack(intent);if(!live())return;
     if(!verified)throw Error(unknown);
     state.pending=null;await onSaved(verified);
    }catch(e){if(live())find('[data-sheet-status]').textContent=e.message}
    finally{state.busy=false;onBusy(false);if(live())find('fieldset').disabled=false}
   }
  }
 }catch(error){if(live()){host.innerHTML='<p class="status err" role="alert">'+esc(error.message)+'</p><button class="light" type="button">Reintentar</button>';host.querySelector('button').onclick=()=>mount(host,{workId,owner,date,guard,onSaved,onBusy,onDirty})}}
}
function sameInput(a,b){if(!a||!b)return false;const normalize=x=>({rows:x.rows?.map(r=>({id:r.id,activity_id:r.activity_id,name:r.name,offer:r.offer,initial:r.initial,updated:r.updated})),actual_mode:x.actual_mode,manual_actual:x.manual_actual,includes_indirect:model.columns.map(k=>x.includes_indirect?.[k])});return JSON.stringify(normalize(a))===JSON.stringify(normalize(b))}
function historyTable(r){return `<div class="ec-sheet-scroll"><table class="ec-sheet-table"><thead><tr><th><span class="ec-sheet-heading">Partida</span></th>${model.columns.map(k=>'<th><span class="ec-sheet-heading">'+labels[k]+'</span></th>').join('')}</tr></thead><tbody>${r.worksheet_meta.input.rows.map(row=>'<tr><th>'+esc(row.name)+'</th>'+model.columns.map(k=>'<td>'+esc(euro(row[k]))+'</td>').join('')+'</tr>').join('')}</tbody></table></div>${Object.hasOwn(r.worksheet_meta,'sale_total')?'<p class="small" data-sheet-history-sale>Precio de venta guardado: '+esc(euro(r.worksheet_meta.sale_total))+'</p>':''}<p class="small">Real acumulado: ${esc(euro(r.worksheet_meta.actual_cost))} · Pendiente: ${esc(euro(r.worksheet_meta.remaining_cost))}</p>`}
function historyHTML(records,limit=20){const rows=model.history(records);if(!rows.length)return '<p class="small">Sin guardados de la planilla. Los registros anteriores se conservan en el historial económico.</p>';return rows.slice(0,limit).map(r=>`<details data-sheet-history-id="${esc(r.id)}"><summary>${esc(r.as_of)} · ${esc(new Intl.DateTimeFormat('es-ES',{dateStyle:'short',timeStyle:'short',timeZone:'Europe/Madrid'}).format(new Date(r.created_at)))}</summary><div></div></details>`).join('')+(rows.length>limit?'<button type="button" class="light" data-sheet-history-more>Mostrar anteriores</button>':'')}
function bindHistory(host,records,limit=20){const container=host.querySelector('.ec-sheet-history');container.querySelectorAll('[data-sheet-history-id]').forEach(fold=>fold.ontoggle=()=>{if(fold.open){const row=records.find(r=>r.id===fold.dataset.sheetHistoryId);if(row)fold.lastElementChild.innerHTML=historyTable(row);fold.ontoggle=null}});const more=container.querySelector('[data-sheet-history-more]');if(more)more.onclick=()=>{container.innerHTML='<summary>Historial de costes</summary>'+historyHTML(records,limit+20);bindHistory(host,records,limit+20)}}

function contractDialog(balances,input,{live,apply}){
 const dialog=dialogForm(`<form id="tcCostSplitDraft"><div class="top"><h2>Previsión de contratos</h2><button id="closeTask" type="button" class="light">Volver</button></div><div class="ec-contract-draft">${balances.map((row,i)=>`<section><h3>${esc(row.name)}</h3><dl><div><dt>Valorado en contrato</dt><dd>${esc(euro(row.actual))}</dd></div><div><dt>Pendiente de contrato</dt><dd>${row.pending===null?'Por conciliar':esc(euro(row.pending))}</dd></div></dl>${row.pending===null?'':`<label>Otros costes pendientes (€)<input data-contract-extra="${i}" type="text" inputmode="decimal" aria-label="Otros costes pendientes de ${esc(row.name)}"></label>`}</section>`).join('')}</div><p data-contract-error role="status" class="status err"></p><button class="dark" type="submit"${balances.some(r=>r.pending!==null)?'':' disabled'}>Aplicar al borrador</button></form>`);
 const active=()=>live()&&dialog.isConnected&&dialog===document.getElementById('taskDialog');
 dialog.querySelector('#closeTask').onclick=()=>{if(active())closeTaskDialog()};
 dialog.querySelector('form').onsubmit=e=>{
  e.preventDefault();if(!active())return;
  try{
   const extras=Object.fromEntries([...dialog.querySelectorAll('[data-contract-extra]')].filter(el=>el.value.trim()).map(el=>[balances[+el.dataset.contractExtra].id,el.value.trim().replace(',','.')]));
   const next=model.withContractBalances(input,balances,extras);
   closeTaskDialog();apply(next);
  }catch(error){dialog.querySelector('[data-contract-error]').textContent=error.message}
 };
}
function reconcileImport(rows,header,formulas,scope){
 const lib=root.TCEconomicImport, costs=root.TCExecutionCosts,fields={
  company:['empresa','proveedor','contratista'],resource:['recurso','concepto','servicio'],activity:['partida','actividad','descripcion'],
  day:['fecha','dia'],start:['desde','fecha inicio'],end:['hasta','fecha fin'],unit:['unidad','ud'],quantity:['cantidad'],price:['tarifa','precio unitario'],
  actual:['real','coste real','real acumulado','importe real','gasto real'],pending:['pendiente estimado','pendiente'],updated:['plan actualizado','previsto actualizado','prevision actualizada'],
  type:['tipo','tipo de gasto'],ref:['referencia','referencia factura','numero factura']
 };
 if(header<0||!rows[header])throw Error('Selecciona una fila de encabezados.');
 const headers=rows[header].map(lib.key),cols={};
 for(const [key,names] of Object.entries(fields)){
  const matches=headers.flatMap((name,i)=>names.includes(name)?[i]:[]);
  if(matches.length>1)throw Error('Encabezados ambiguos en '+names[0]+'.');
  if(matches.length)cols[key]=matches[0];
 }
 if(cols.actual===undefined)throw Error('Identifica el importe con el encabezado «Coste real».');
 const civil=value=>{
  const normalized=value.replace(/^(\d\d)\/(\d\d)\/(\d{4})$/,'$3-$2-$1');
  return /^\d{4}-\d\d-\d\d$/.test(normalized)&&Number.isFinite(Date.parse(normalized))&&new Date(normalized).toISOString().slice(0,10)===normalized?normalized:'';
 };
 const lines=[],seen=new Map(),index=new Map();
 const keyFor=(company,resource,activity,unit)=>JSON.stringify([company,resource,activity,unit].map(lib.key));
 for(const report of scope.reports){
  if(typeof report.report_date!=='string'||!civil(report.report_date)||report.report_date>scope.date)continue;
  for(const g of costs.groups(report)){
   const k=keyFor(g.company,g.concept,g.name,g.unit);
   if(!index.has(k))index.set(k,[]);
   index.get(k).push({g,report});
  }
 }
 for(let i=header+1;i<rows.length;i++){
  const get=k=>String(rows[i][cols[k]]??'').trim();
  if(!get('actual')&&!formulas[i]?.[cols.actual])continue;
  const name=get('activity'),company=get('company'),resource=get('resource'),unit=get('unit');
  if(lib.summaryRow(name)==='summary')continue;
  const line={label:('Fila '+(i+1)+' · '+[company,resource,name,get('type'),get('ref')].filter(Boolean).join(' · ')).slice(0,200),info:[]};
  lines.push(line);
  if(lines.length>200)throw Error('Divide la conciliación en grupos de hasta 200 filas.');
  if(Object.values(cols).some(col=>formulas[i]?.[col])){line.info.push('Comprueba las fórmulas en origen.');continue}
  const actual=lib.number(get('actual')),pending=lib.number(get('pending')),updated=lib.number(get('updated'));
  const start=civil(get('start')||get('day')),end=civil(get('end')||get('day'));
  const quantity=lib.number(get('quantity')),price=lib.number(get('price')),cleanSource=value=>String(value??'').slice(0,200);
  line.source_values={company:cleanSource(company),resource:cleanSource(resource),activity:cleanSource(name),unit:cleanSource(unit),date_start:start,date_end:end,
   actual:actual===null?cleanSource(get('actual')):actual,pending,updated,quantity,price,type:cleanSource(get('type')),reference:cleanSource(get('ref'))};
  const signature=JSON.stringify(Object.keys(fields).map(get));
  if(seen.has(signature)){
   const warning='Posible duplicado en el archivo.';
   seen.get(signature).info.push(warning);line.info.push(warning);continue;
  }
  seen.set(signature,line);
  if(actual===null||/abono|anticipo|retencion|parcial|extra|pendiente/.test(lib.key(get('type')))){
   line.info.push('Revisar por separado · '+get('actual'));continue;
  }
  line.info.push('Real '+euro(actual));
  if(pending!==null&&updated!==null){
   const diff=Math.round(actual*100)+Math.round(pending*100)-Math.round(updated*100);
   line.info.push(diff?'Real + pendiente menos previsto: '+euro(diff/100):'Real + pendiente coincide con el previsto');
  }
  if(!start||!end||start>end||end>scope.date||![company,resource,name,unit].every(v=>lib.key(v))){
   line.info.push('Revisa empresa, recurso, actividad, unidad y fechas al corte.');continue;
  }
  line.info.push(start===end?start:start+' a '+end);
  const hits=(index.get(keyFor(company,resource,name,unit))||[]).filter(({report})=>report.report_date>=start&&report.report_date<=end);
  if(!hits.length){line.info.push('Sin parte coincidente');continue}
  if(new Set(hits.map(({g})=>JSON.stringify(g.key))).size!==1||hits.some(({g})=>g.quantity===null)){
   line.info.push('Coincidencia ambigua o cantidad incompleta');continue;
  }
  const qty=hits.reduce((sum,{g})=>sum+Math.round(g.quantity*1000),0)/1000;
  const raw=get('quantity').replace(',','.');
  line.info.push('Partes: '+qty.toLocaleString('es-ES')+' '+unit);
  if(/^\d+(?:\.\d{1,3})?$/.test(raw))line.info.push('Diferencia de cantidad: '+(Number(raw)-qty).toLocaleString('es-ES')+' '+unit);
  const options=hits.map(({g,report})=>costs.preview(report,g,scope.assignments.filter(a=>
   (!a.entry_date||a.entry_date.slice(0,10)<=report.report_date)&&(!a.planned_end||a.planned_end.slice(0,10)>=report.report_date))));
  if(options.some(list=>list.length!==1||list[0].term?.mode!=='unit'||!Number.isFinite(list[0].total))){
   line.info.push('Revisar contrato, unidad o tarifa');continue;
  }
  const rates=new Set(options.map(([o])=>o.term.price)),total=options.reduce((sum,[o])=>sum+Math.round(o.total*100),0);
  if(rates.size===1&&price!==null)line.info.push('Diferencia de tarifa: '+euro(price-[...rates][0]));
  line.info.push('Según contrato: '+euro(total/100),'Diferencia de importe: '+euro((Math.round(actual*100)-total)/100));
 }
 return lines;
}
async function reconciliationFingerprint(file,scope,comparison){
 if(!file?.arrayBuffer||file.size>8*1024*1024)throw Error('Selecciona de nuevo un archivo de hasta 8 MB.');
 if(!scope?.workId||!/^\d{4}-\d{2}-\d{2}$/.test(scope.date))throw Error('No se pudo verificar la obra y la fecha de corte.');
 if(!root.crypto?.subtle)throw Error('Este navegador no permite identificar de forma segura el archivo.');
 const digest=async value=>{
  const bytes=typeof value==='string'?new TextEncoder().encode(value):value;
  return [...new Uint8Array(await root.crypto.subtle.digest('SHA-256',bytes))].map(byte=>byte.toString(16).padStart(2,'0')).join('');
 };
 const sourceHash=await digest(await file.arrayBuffer());
 const reports=(scope.reports||[]).slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));
 const assignments=(scope.assignments||[]).slice().sort((a,b)=>String(a.id).localeCompare(String(b.id)));
 return digest(JSON.stringify({version:2,sourceHash,work:scope.workId,date:scope.date,reports,assignments,comparison}));
}
function importDialog(input,{live,allowNew,apply,readScope}){
 const library=root.TCEconomicImport;
 const dialog=dialogForm('<div class="tc-catalog"><div class="top"><h2>Importar Excel/PDF</h2><button id="closeTask" type="button" class="light">Volver</button></div><input type="file" accept=".xlsx,.csv,.tsv,.txt,.pdf" data-sheet-file><button type="button" class="light" data-import-template>Descargar plantilla CSV</button><p class="small">El archivo se procesa en el navegador. Revisa columnas, partidas, moneda, IVA y subtotales antes de aplicar. Los cambios se guardan con Guardar en la planilla.</p><div data-import-options></div><div data-import-preview></div><div data-import-formulas></div><p data-import-status role="status" class="status err"></p><button class="dark" data-import-apply type="button" disabled>Aplicar a la planilla</button></div>');
 const active=()=>live()&&dialog.isConnected&&dialog===document.getElementById('taskDialog');
 const find=s=>dialog.querySelector(s),status=find('[data-import-status]'),preview=find('[data-import-preview]'),options=find('[data-import-options]'),formulaNotice=find('[data-import-formulas]'),button=find('[data-import-apply]');
 let tables=[],source=null,formulaRows=[],mapping=null,header=0,candidates=[],ticket=0,sourceFile=null;
 const fieldLabels={actual:'Coste real',pending:'Pendiente estimado',updated:'Plan actualizado',quantity:'Cantidad',price:'Tarifa'};
 const latestAdjustment=(adjustments,index,field)=>adjustments.filter(row=>row.line_index===index&&row.field_key===field).sort((a,b)=>a.revision-b.revision).at(-1);
 const readAdjustments=async record=>{
  const rows=await readAll('tc_cost_reconciliation_adjustments','reconciliation_id=eq.'+encodeURIComponent(record.id)+'&order=line_index.asc,field_key.asc,revision.asc');
  if(rows.some(row=>row.user_id!==record.user_id||row.work_id!==record.work_id||row.reconciliation_id!==record.id))throw Error('No se pudo verificar el historial de esta conciliación.');
  return rows;
 };
 async function openSaved(record,message=''){
  if(!active())return;
  const adjustments=await readAdjustments(record);if(!active())return;
  const lines=Array.isArray(record.comparison)?record.comparison:[];
  const body=lines.map((line,index)=>{
   const values=line.source_values||{},events=adjustments.filter(row=>row.line_index===index);
   const source=Object.keys(values).map(field=>'<div><b>'+esc(fieldLabels[field]||field)+'</b>: '+esc(values[field]===null?'—':values[field])+'</div>').join('');
   const history=events.map(row=>'<li>'+esc(fieldLabels[row.field_key]||row.field_key)+': '+esc(row.previous_value===null?'—':row.previous_value)+' → '+esc(row.adjusted_value)+' · '+esc(row.justification)+' · Origen: '+esc(row.source_reference)+'</li>').join('');
   const info=(line.info||[]).map(value=>'<div>'+esc(value)+'</div>').join('');
   const keys=Object.keys(fieldLabels).filter(key=>Object.hasOwn(values,key));
   return '<details><summary>'+esc(line.label||('Fila '+(index+1)))+'</summary>'+info+'<div class="tc-reconciliation-source"><b>Datos del archivo</b>'+source+'</div>'+
    (history?'<div><b>Ajustes guardados</b><ol>'+history+'</ol></div>':'')+
    (keys.length?'<button type="button" class="light" data-adjust-line="'+index+'">Registrar ajuste</button>':'')+
    '<div data-adjust-form-host="'+index+'"></div></details>';
  }).join('');
  const timestamp=record.created_at?new Date(record.created_at).toLocaleString('es-ES'):'—';
  const output=find('[data-compare-results]');if(!output)return;
  output.innerHTML='<p><b>Conciliación guardada</b> · Corte '+esc(record.as_of)+' · '+esc(timestamp)+' · Archivo: '+esc(record.source_name)+'. No se crean ni se duplican costes del libro.</p>'+message+body+
   '<button type="button" class="light" data-open-reconciliation-history>Historial de comparaciones</button>';
  output.querySelectorAll('[data-adjust-line]').forEach(button=>button.onclick=()=>{
   const index=Number(button.dataset.adjustLine),line=lines[index],host=output.querySelector('[data-adjust-form-host="'+index+'"]');if(!host||!line)return;
   const keys=Object.keys(fieldLabels).filter(key=>Object.hasOwn(line.source_values||{},key));
   const optionsHTML=keys.map(key=>'<option value="'+key+'">'+esc(fieldLabels[key])+'</option>').join('');
   host.innerHTML='<form data-adjust-form novalidate><label>Dato a ajustar<select data-adjust-field>'+optionsHTML+'</select></label><p data-adjust-before></p><label>Nuevo valor<input data-adjust-value type="text" inputmode="decimal" required></label><label>Motivo del ajuste<textarea data-adjust-reason maxlength="500" required></textarea></label><label>Origen o justificante (referencia de archivo, factura, parte…)<input data-adjust-source maxlength="300" required value="'+esc(record.source_name+' · '+(line.label||('fila '+(index+1))))+'"></label><p class="status err" data-adjust-status role="status"></p><button type="submit" class="dark">Guardar ajuste</button></form>';
   const form=host.querySelector('form'),select=form.querySelector('[data-adjust-field]'),before=form.querySelector('[data-adjust-before]'),value=form.querySelector('[data-adjust-value]');
   const updatePrevious=()=>{const prior=latestAdjustment(adjustments,index,select.value),original=line.source_values[select.value],current=prior?prior.adjusted_value:original;before.textContent='Dato anterior: '+(current===null?'—':current);value.value=current===null?'':String(current)};
   select.onchange=updatePrevious;updatePrevious();form.onsubmit=async event=>{
    event.preventDefault();if(!active())return;
    const field=select.value,prior=latestAdjustment(adjustments,index,field),original=line.source_values[field],previous=prior?prior.adjusted_value:original;
    const adjusted=root.TCEconomicImport.number(value.value),reason=form.querySelector('[data-adjust-reason]').value.trim(),origin=form.querySelector('[data-adjust-source]').value.trim(),error=form.querySelector('[data-adjust-status]'),save=form.querySelector('button[type="submit"]');
    if(adjusted===null){error.textContent='Introduce un importe válido, positivo o cero.';return}
    if(!reason||!origin){error.textContent='Indica el motivo y el origen del ajuste.';return}
    save.disabled=true;error.textContent='Guardando…';
    try{
     await eliteRequest('/rest/v1/tc_cost_reconciliation_adjustments',{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify({work_id:record.work_id,reconciliation_id:record.id,line_index:index,field_key:field,revision:(prior?.revision||0)+1,previous_adjustment_id:prior?.id||null,previous_value:previous,adjusted_value:adjusted,justification:reason,source_reference:origin})});
     if(active())await openSaved(record,'Ajuste guardado en el historial.');
    }catch(failure){if(active()){error.textContent=failure.message||'No se pudo guardar el ajuste.';save.disabled=false}}
   };
  });
  output.querySelector('[data-open-reconciliation-history]')?.addEventListener('click',showHistory);
 }
 async function showHistory(){
  if(!active()||!readScope)return;
  const output=find('[data-compare-results]');output.textContent='Cargando historial…';
  try{
   const scope=await readScope(),records=await readAll('tc_cost_reconciliations','work_id=eq.'+encodeURIComponent(scope.workId)+'&order=created_at.desc');
   if(records.some(row=>row.user_id!==scope.owner||row.work_id!==scope.workId))throw Error('No se pudo verificar el historial de esta obra.');
   if(!active())return;
   output.innerHTML='<p>Comparaciones guardadas · '+records.length+'</p>'+records.map((record,index)=>'<button type="button" class="light" data-history-record="'+index+'">'+esc(record.as_of)+' · '+esc(record.source_name)+' · '+esc(new Date(record.created_at).toLocaleString('es-ES'))+'</button>').join('')+'<button type="button" class="light" data-history-back>Volver a la comparación</button>';
   output.querySelectorAll('[data-history-record]').forEach(button=>button.onclick=()=>openSaved(records[+button.dataset.historyRecord]));
   output.querySelector('[data-history-back]')?.addEventListener('click',()=>{output.innerHTML='<p>Vuelve a pulsar «Comparar costes reales con Partes» para crear o reabrir una comparación.</p>'});
  }catch(error){if(active())output.textContent=error.message}
 }
 find('#closeTask').onclick=()=>{if(active())closeTaskDialog()};
 find('[data-import-template]').onclick=()=>{
  if(!active())return;
  const quote=value=>{const s=String(value);return '"'+(/^[\s\u200b\ufeff]*[=+@-]/.test(s)?"'":'')+s.replace(/"/g,'""')+'"'};
  const rows=[['ID partida','Partida','Oferta','Plan inicial','Plan actualizado'],...input.rows.map(r=>[r.id,r.name,'','',''])];
  const csv='\ufeff'+rows.map(row=>row.map(quote).join(';')).join('\r\n')+'\r\n';
  const a=document.createElement('a');a.download='Costes-directos.csv';
  const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
  a.href=url;try{a.click()}finally{setTimeout(()=>URL.revokeObjectURL(url),1500)}
 };
 find('[data-sheet-file]').onchange=async event=>{
  const request=++ticket,file=event.target.files?.[0];tables=[];source=null;sourceFile=file||null;preview.innerHTML='';formulaNotice.innerHTML='';options.innerHTML='';button.disabled=true;if(!file)return;
  try{
   if(file.name.toLowerCase().endsWith('.pdf')&&!confirm('Se cargará PDF.js desde cdnjs para leer el PDF en este navegador. El archivo no se sube. ¿Continuar?'))return;
   status.textContent='Leyendo archivo…';
   const loaded=await library.readTables(file,true);if(!active()||request!==ticket)return;
   tables=loaded;if(!tables.length)throw Error('No se encontraron tablas.');
   options.innerHTML='<label>Hoja o tabla<select data-import-table>'+tables.map((table,i)=>'<option value="'+i+'">'+esc(table.label)+'</option>').join('')+'</select></label><div data-import-mapping></div>';
   find('[data-import-table]').onchange=()=>selectTable(+find('[data-import-table]').value);selectTable(0);
  }catch(e){if(active()&&request===ticket)status.textContent=e.message}
 };
 function selectTable(index){
  const table=tables[index],fields=find('[data-import-mapping]');
  source=table?.rows??[];formulaRows=table?.formulaRows??[];candidates=[];preview.innerHTML='';formulaNotice.innerHTML='';fields.innerHTML='';button.disabled=true;
  if(!table||table.error){status.textContent=table?.error||'Elige una hoja disponible.';return;}
  header=source.findIndex((row,i)=>i<12&&row.some(cell=>/(partida|descripcion|actividad|concepto)/.test(library.key(cell))));
  fields.innerHTML='<label>Fila de encabezados (0 sin encabezados)<input data-import-header type="number" min="0" max="'+source.length+'" value="'+(header+1)+'"></label><div data-import-columns></div>';
  if(readScope){
   const section=document.createElement('section');section.className='ec-reconcile';
   section.innerHTML='<button type="button" class="light" data-compare-parts>Comparar costes reales con Partes</button><button type="button" class="light" data-open-reconciliation-history>Historial de conciliaciones</button><div role="status" data-compare-results></div>';
   fields.appendChild(section);
   const trigger=section.querySelector('[data-compare-parts]'),output=section.querySelector('[data-compare-results]');
   section.querySelector('[data-open-reconciliation-history]').onclick=showHistory;
   trigger.onclick=async()=>{
    if(!active()||trigger.disabled)return;
    const current=source,at=header,file=sourceFile,request=ticket;
    const samePreview=()=>active()&&section.isConnected&&source===current&&header===at&&sourceFile===file&&request===ticket;
    trigger.disabled=true;output.textContent='Consultando partes…';
    try{
     const scope=await readScope();
     if(!samePreview()||!file)return;
     const lines=reconcileImport(source,header,formulaRows,scope);
     const previewHTML=lines.length?lines.map(line=>'<details><summary>'+esc(line.label)+'</summary>'+line.info.map(v=>'<div>'+esc(v)+'</div>').join('')+'</details>').join(''):'Sin costes reales para comparar.';
     output.innerHTML='<p>Corte '+esc(scope.date)+' · Comparación del archivo con Partes y contratos. Guardar aquí no registra gastos ni modifica costes.</p>'+previewHTML+
      (lines.length?'<button type="button" class="dark" data-save-reconciliation>Guardar comparación</button>':'');
     const save=output.querySelector('[data-save-reconciliation]');if(save)save.onclick=async()=>{
      if(!samePreview()||!save.isConnected||save.disabled)return;
      save.disabled=true;const original=save.textContent;save.textContent='Guardando…';
      try{
       const comparison=lines.map(line=>({label:line.label,info:line.info,source_values:line.source_values}));
       const fingerprint=await reconciliationFingerprint(file,scope,comparison);
       if(!samePreview()||!save.isConnected)return;
       const result=await eliteRequest('/rest/v1/tc_cost_reconciliations?on_conflict=user_id,work_id,as_of,source_fingerprint',{method:'POST',headers:{Prefer:'resolution=ignore-duplicates,return=representation'},body:JSON.stringify({work_id:scope.workId,as_of:scope.date,source_fingerprint:fingerprint,source_name:String(file.name||'Archivo importado').slice(0,200),comparison})});
       let record=Array.isArray(result)?result[0]:result;
       if(!record){
        const found=await readAll('tc_cost_reconciliations','work_id=eq.'+encodeURIComponent(scope.workId)+'&as_of=eq.'+encodeURIComponent(scope.date)+'&source_fingerprint=eq.'+encodeURIComponent(fingerprint)+'&order=created_at.desc');
        record=found[0];
       }
       if(!record||record.user_id!==scope.owner||record.work_id!==scope.workId||record.source_fingerprint!==fingerprint)throw Error('No se pudo verificar el registro guardado.');
       if(samePreview()&&save.isConnected)await openSaved(record,Array.isArray(result)&&result.length?'':'Esta comparación ya estaba guardada; se ha abierto el registro existente.');
      }catch(error){if(samePreview()&&save.isConnected){output.insertAdjacentHTML('beforeend','<p class="status err">'+esc(error.message||'No se pudo guardar la comparación.')+'</p>');save.disabled=false;save.textContent=original}}
     };
    }catch(error){if(active()&&section.isConnected&&header===at)output.textContent=error.message}
    finally{trigger.disabled=false}
   };
  }
  const headerInput=find('[data-import-header]');
  headerInput.onchange=()=>{
   const comparison=find('[data-compare-results]');if(comparison)comparison.textContent='';
   header=String(headerInput.value).trim()===''?NaN:Number(headerInput.value)-1;
   renderMapping();
  };
  renderMapping();
 }
 function renderMapping(){
  const columns=find('[data-import-columns]');
  if(!Number.isInteger(header)||header< -1||header>=source.length){
   columns.innerHTML='';preview.innerHTML='';formulaNotice.innerHTML='';candidates=[];button.disabled=true;status.textContent='Revisa la fila de encabezados.';return;
  }
  const headerCells=header>=0?source[header]:[];
  const cells=Array.from({length:Math.max(...source.map(row=>row.length),0)},(_,i)=>headerCells[i]||'');
  const role=cell=>{
   const name=library.key(cell);
   if(/^(id partida|id actividad|identificador de partida)$/.test(name))return 'code';
   if(/^(partida|descripcion|actividad|concepto)( |$)/.test(name))return 'name';
   // A dated/updated actual is still not a planning or forecast amount.
   if(/\b(real(?:es)?|incurrid[oa]s?|devengad[oa]s?|ejecutad[oa]s?|pagad[oa]s?)\b/.test(name))return null;
   const offer=/(oferta|contractual)/.test(name),updated=/(actualizad|prevision)/.test(name),initial=/(plan inicial|planificacion inicial|planificad)/.test(name);
   if(offer)return updated||initial?null:'offer';
   if(updated)return 'updated';
   if(initial)return 'initial';
   return null;
  };
  const roles=cells.map(role),keys=['name','code',...model.columns];
  if(cells.some(cell=>/^(partida|actividad)$/.test(library.key(cell)))){
   cells.forEach((cell,i)=>{if(library.key(cell)==='concepto')roles[i]=null});
  }
  mapping=Object.fromEntries(keys.map(key=>{
   const first=roles.indexOf(key);
   return [key,first===roles.lastIndexOf(key)?first:-1];
  }));
  columns.innerHTML=keys.map(k=>'<label>'+({name:'Partida',code:'ID de partida (opcional)',...labels})[k]+'<select data-import-col="'+k+'"><option value="-1">Sin columna</option>'+cells.map((c,i)=>'<option value="'+i+'"'+(mapping[k]===i?' selected':'')+'>'+esc(c||'Columna '+(i+1))+'</option>').join('')+'</select></label>').join('');
  columns.querySelectorAll('[data-import-col]').forEach(select=>select.onchange=()=>{mapping[select.dataset.importCol]=+select.value;buildPreview()});
  buildPreview();
 }
 function splitControls(i){
  if(input.rows.length<2)return '';
  return '<button type="button" class="light" data-split-toggle="'+i+'" aria-expanded="false">Repartir</button>'+
   '<div data-split-fields="'+i+'" hidden><label>% para la primera partida<input data-split-share="'+i+'" inputmode="decimal" value="50"></label>'+
   '<label>Segunda partida<select data-split-target="'+i+'"><option value="">Elige una partida</option></select></label>'+
   '<small data-split-total="'+i+'"></small></div>';
 }
 function buildPreview(){
  if(!active())return;button.disabled=true;preview.innerHTML='';formulaNotice.innerHTML='';candidates=[];
  const assigned=model.columns.filter(k=>mapping[k]>=0),indexes=['name',...(mapping.code>=0?['code']:[]),...assigned].map(k=>mapping[k]);
  if(readScope&&!assigned.length&&source[header]?.some(cell=>/^(coste real|real|importe real|real acumulado|gasto real)$/.test(library.key(cell)))){status.textContent='Usa Comparar costes reales con Partes para revisar este archivo.';return}
  if(mapping.name<0||!assigned.length){status.textContent='Elige la columna de partida y al menos una columna de costes.';return}
  if(new Set(indexes).size!==indexes.length){status.textContent='Una columna del archivo no puede representar dos datos diferentes.';return}
  if(!Number.isInteger(header)||header< -1||header>=source.length){status.textContent='Revisa la fila de encabezados.';return}
  const names=new Map();for(const row of input.rows){const key=library.key(row.name);names.set(key,names.has(key)?null:row.id)}
  let invalid=0;
  const sourceNames=new Map(),unnamed=[],unavailable=[];
  for(let i=header+1;i<source.length;i++){
   const row=source[i],formula=formulaRows[i]??{},formulaName=formula[mapping.name];
   const name=formulaName?'':String(row[mapping.name]??'').trim();
   const summary=library.summaryRow(name);
   if(summary==='summary')continue;
   const derived=Object.fromEntries(assigned.filter(k=>formula[mapping[k]]).map(k=>[k,formula[mapping[k]]]));
   for(const cell of Object.values(derived))if(cell.amount===null)unavailable.push(cell.address||'fila '+(i+1));
   if(!name){
    if(assigned.some(k=>derived[k]||String(row[mapping[k]]??'').trim()!==''))unnamed.push(i+1);
    continue;
   }
   const values=Object.fromEntries(model.columns.map(k=>[k,mapping[k]<0?null:library.number(row[mapping[k]])]));
   if(assigned.some(k=>String(row[mapping[k]]??'').trim()&&values[k]===null)){invalid++;continue}
   if(assigned.every(k=>values[k]===null))continue;
   const key=library.key(name);
   sourceNames.set(key,(sourceNames.get(key)||0)+1);
   const code=mapping.code<0?'':String(row[mapping.code]??'').trim();
   candidates.push({name,key,code,invalidCode:!!formula[mapping.code],values,derived,review:summary==='review',target:''});
  }
  if(unavailable.length){
   status.textContent='Excel no guardó un importe válido para las fórmulas de '+unavailable.slice(0,8).join(', ')+(unavailable.length>8?' y '+(unavailable.length-8)+' más':'')+'. Recalcula y guarda el libro, o exporta los valores a CSV.';
   return;
  }
  if(unnamed.length){
   status.textContent='Hay importes sin partida en '+(unnamed.length===1?'la fila ':'las filas ')+unnamed.slice(0,8).join(', ')+(unnamed.length>8?' y '+(unnamed.length-8)+' más':'')+'. Completa los nombres en el archivo antes de aplicar.';
   return;
  }
  if(invalid){status.textContent=(invalid===1?'Hay una fila':'Hay '+invalid+' filas')+' con importes no interpretables. Corrige el archivo o las columnas antes de aplicar.';return}
  if(!candidates.length||candidates.length>200){status.textContent='Se necesitan entre una y 200 partidas interpretables.';return}
  for(const row of candidates){
   // A repeated name does not authorize creating a second accounting line.
   if(row.invalidCode)continue;
   if(row.code){
    const hits=input.rows.filter(item=>item.id===row.code||item.activity_id===row.code);
    if(hits.length===1)row.target=hits[0].id;
    continue;
   }
   row.target=names.has(row.key)?names.get(row.key)||'':allowNew&&!row.review&&sourceNames.get(row.key)===1?'__new__':'';
  }
  const optionsForRows=input.rows.map((row,index)=>({id:row.id,label:row.name+(names.get(library.key(row.name))===null?' · fila '+(index+1):'')}));
  preview.innerHTML='<div class="ec-sheet-scroll"><table class="ec-sheet-table"><thead><tr><th><span class="ec-sheet-heading">Asignar partida</span></th>'+model.columns.map(k=>'<th><span class="ec-sheet-heading">'+labels[k]+'</span></th>').join('')+'</tr></thead><tbody>'+candidates.map((r,i)=>'<tr><th>'+esc(r.name)+(r.code?'<small> · '+esc(r.code)+'</small>':'')+'<select data-import-target="'+i+'"><option value="">Sin asignar</option>'+optionsForRows.map(row=>'<option value="'+esc(row.id)+'"'+(r.target===row.id?' selected':'')+'>'+esc(row.label)+'</option>').join('')+(r.review?'<option value="__skip__">Omitir esta fila</option>':'')+(allowNew?'<option value="__new__"'+(r.target==='__new__'?' selected':'')+'>Crear partida</option>':'')+'</select>'+splitControls(i)+'</th>'+model.columns.map(k=>'<td data-caption="'+esc(labels[k])+'">' +(mapping[k]<0?'—':'<input aria-label="'+esc(labels[k]+' · '+r.name)+'" data-import-edit="'+i+'" data-column="'+k+'" inputmode="decimal" value="'+esc(String(r.values[k]??'').replace('.',','))+'">')+(r.derived[k]?'<small> · Fórmula</small>':'')+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
  preview.insertAdjacentHTML('beforeend','<div data-replace-notice></div>');
  const changed=()=>{
   for(const box of preview.parentNode.querySelectorAll('[data-import-confirm-formulas],[data-replace-check]'))box.checked=false;
   checkTargets();
  };
  preview.querySelectorAll('[data-split-toggle]').forEach(toggle=>{
   const i=+toggle.dataset.splitToggle,row=candidates[i];
   const fields=find('[data-split-fields="'+i+'"]'),share=find('[data-split-share="'+i+'"]'),second=find('[data-split-target="'+i+'"]');
   toggle.onclick=()=>{
    if(!active())return;
    if(!row.split){
     second.innerHTML='<option value="">Elige una partida</option>'+optionsForRows.map(r=>'<option value="'+esc(r.id)+'">'+esc(r.label)+'</option>').join('');
     row.split={second:'',share:share.value,detail:fields.querySelector('small')};
    }else row.split=null;
    toggle.textContent=row.split?'Cancelar reparto':'Repartir';
    toggle.setAttribute('aria-expanded',String(!!row.split));
    fields.hidden=!row.split;changed();
   };
   second.onchange=()=>{if(row.split){row.split.second=second.value;changed()}};
   share.oninput=()=>{if(row.split){row.split.share=share.value;changed()}};
  });
  preview.querySelectorAll('[data-import-edit]').forEach(field=>field.oninput=()=>{
   const candidate=candidates[+field.dataset.importEdit],key=field.dataset.column;
   const value=field.value.trim(),amount=value?library.number(value):null;
   candidate.values[key]=value&&amount===null?NaN:amount;
   field.setAttribute('aria-invalid',String(Number.isNaN(candidate.values[key])));
   changed();
  });
  preview.querySelectorAll('[data-import-target]').forEach(select=>select.onchange=()=>{candidates[+select.dataset.importTarget].target=select.value;changed()});checkTargets();
 }
 function result(changes=[]){
  const draft=JSON.parse(JSON.stringify(input)),used=new Set();
  if(candidates.every(c=>c.target==='__skip__'))throw Error('Conserva al menos una partida para aplicar.');
  draft.rows=draft.rows.filter(row=>!(row.id==='custom:whole-work'&&row.name==='Obra completa'&&model.columns.every(k=>row[k]===null)&&!candidates.some(c=>c.target===row.id||c.split?.second===row.id)));
  function setAmount(row,k,value){
   const key=row.id+'|'+k;
   if(used.has(key))throw Error('Hay importes duplicados para una misma partida y columna.');
   used.add(key);
   if(row[k]!=null&&model.cents(row[k])!==model.cents(value))changes.push('Fila '+(draft.rows.indexOf(row)+1)+' · '+row.name+' · '+labels[k]+': '+euro(row[k])+' → '+euro(value));
   row[k]=value;
  }
  for(const candidate of candidates){
   if(!candidate.target)throw Error('Asigna las partidas u omite las filas que sean resúmenes.');
   if(candidate.target==='__skip__'&&candidate.review)continue;
   if(model.columns.some(k=>Number.isNaN(candidate.values[k])))throw Error('Corrige el importe de '+candidate.name+'.');
   if(model.columns.every(k=>candidate.values[k]===null))throw Error('Introduce algún importe para '+candidate.name+'.');
   let target=draft.rows.find(row=>row.id===candidate.target);
   if(candidate.target==='__new__'&&allowNew){target={id:'custom:'+crypto.randomUUID(),activity_id:null,name:candidate.name,offer:null,initial:null,updated:null};draft.rows.push(target)}
   if(!target)throw Error('Partida no disponible.');
   const split=candidate.split;
   let second,points;
   if(split){
    second=draft.rows.find(row=>row.id===split.second);
    if(!second||second.id===target.id)throw Error('Elige dos partidas diferentes para repartir '+candidate.name+'.');
    const share=split.share.trim().replace(',','.');
    if(!/^\d{1,2}(?:\.\d{1,2})?$/.test(share)||Number(share)===0)throw Error('Indica un porcentaje entre 0,01 y 99,99.');
    points=model.cents(share);
   }
   const detail=[];
   for(const k of model.columns)if(candidate.values[k]!==null){
    if(!split){setAmount(target,k,candidate.values[k]);continue}
    const total=model.cents(candidate.values[k]);
    // Keep intermediate products in the safe integer range, even at the worksheet limit.
    const first=Math.floor(total/10000)*points+Math.round((total%10000)*points/10000);
    setAmount(target,k,first/100);setAmount(second,k,(total-first)/100);
    detail.push(labels[k]+': '+euro(first/100)+' + '+euro((total-first)/100));
   }
   if(split)split.detail.textContent=detail.join(' · ');
  }
  if(draft.rows.length>200)throw Error('La planilla supera las 200 partidas.');return model.validate(draft);
 }
 const needsFormulaCheck=()=>candidates.some(c=>c.target!=='__skip__'&&Object.keys(c.derived).length);
 function checkTargets(){
  for(const c of candidates)if(c.split)c.split.detail.textContent='';
  const previous=find('[data-replace-notice]');
  if(previous)previous.hidden=true;
  if(needsFormulaCheck()&&!find('[data-import-confirm-formulas]')){
   formulaNotice.innerHTML='<p class="small">Los importes marcados «Fórmula» son los últimos que guardó Excel. No se recalculan aquí.</p><label><input type="checkbox" data-import-confirm-formulas> Revisé los importes de las fórmulas</label>';
   find('[data-import-confirm-formulas]').onchange=checkTargets;
  }else if(!needsFormulaCheck())formulaNotice.innerHTML='';
  try{
   const changes=[];
   result(changes);
   const notice=previous;
   notice.hidden=false;
   if(changes.length){
    const signature=JSON.stringify(changes);
    const checked=notice.dataset.review===signature&&!!find('[data-replace-check]')?.checked;
    notice.dataset.review=signature;
    notice.innerHTML='<p><strong>Se sustituirán estos importes</strong></p><ul>'+changes.map(text=>'<li>'+esc(text)+'</li>').join('')+'</ul><label><input type="checkbox" data-replace-check> Confirmo la sustitución en el borrador</label>';
    const check=find('[data-replace-check]');check.checked=checked;
    check.onchange=()=>{button.disabled=!check.checked||(needsFormulaCheck()&&!find('[data-import-confirm-formulas]')?.checked)};
   }else notice.innerHTML='';
   status.textContent='Vista previa: '+candidates.filter(c=>c.target!=='__skip__').length+' partidas. Los espacios vacíos conservan el valor de la planilla.';
   button.disabled=(changes.length>0&&!find('[data-replace-check]')?.checked)||(needsFormulaCheck()&&!find('[data-import-confirm-formulas]')?.checked);
  }catch(e){status.textContent=e.message;button.disabled=true}
 }
 button.onclick=()=>{if(!active()||button.disabled||needsFormulaCheck()&&!find('[data-import-confirm-formulas]')?.checked)return;try{const changes=[],draft=result(changes);if(changes.length&&(!find('[data-replace-check]')?.checked||find('[data-replace-notice]').dataset.review!==JSON.stringify(changes))){checkTargets();return}apply(draft);closeTaskDialog()}catch(e){status.textContent=e.message}};
}
root.TCCostSheetUI={mount,sameInput,historyHTML,importDialog,reconcileImport,reconciliationFingerprint};
})(window);
