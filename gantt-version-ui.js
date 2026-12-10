/* One Gantt, three planning families. Reference saves never use the operational RPC. */
(function(root){
'use strict';
const M=TCGanttVersions,$=id=>document.getElementById(id),uid=()=>session?.user?.id,copy=x=>structuredClone(x);
let state=null,loading=0,barGesture=null;
document.addEventListener('touchstart',event=>{if(event.touches.length<2||!barGesture)return;barGesture.cancelled=true;barGesture.element.style.transform='';barGesture.element.style.width=barGesture.width;barGesture.element.onpointermove=null;barGesture.element.onpointerup=null;barGesture.element.onpointercancel=null;barGesture=null},true);
function context(){const key=uid()+':'+G2.work;if(state?.key!==key||state?.epoch!==sessionEpoch){let pref={};try{pref=JSON.parse(localStorage.getItem('tc_gantt_compare_'+key))||{}}catch{}state={key,epoch:sessionEpoch,kind:'updated',selected:null,legacy:[],proposals:[],costs:[],loaded:false,contractual:true,planned:true,contractId:null,planId:null,undo:[],redo:[],revision:null};for(const k of ['contractual','planned'])if(typeof pref[k]==='boolean')state[k]=pref[k];for(const k of ['contractId','planId'])if(typeof pref[k]==='string')state[k]=pref[k];}return state}
function remember(){const s=context();try{localStorage.setItem('tc_gantt_compare_'+s.key,JSON.stringify({contractual:s.contractual,planned:s.planned,contractId:s.contractId,planId:s.planId}))}catch{}}
function versions(){const s=context(),plan=planOf(G2.work);if(s.cachedPlan!==plan||s.cachedLegacy!==s.legacy||s.cachedProposals!==s.proposals){s.cachedPlan=plan;s.cachedLegacy=s.legacy;s.cachedProposals=s.proposals;s.versions=[...M.refs(plan,s.legacy),...s.proposals]}return s.versions}
function current(){const s=context();return versions().find(v=>v.id===s.selected&&v.kind===s.kind)||null}
function reference(kind){const s=context(),id=kind==='planned'?s.planId:s.contractId;return versions().find(v=>v.id===id&&v.kind===kind)||M.latest(versions(),kind)}
const isUpdated=()=>context().kind==='updated',editable=()=>isUpdated()||current()?.status==='draft';root.tcGanttEditable=editable;
root.tcGanttViewIdentity=()=>context().kind+':'+context().selected;
const baseRows=gRows;gRows=function(){if(isUpdated())return baseRows();return G2.draft||current()?.phases||[]};
root.tcGanttReferenceRows=()=>isUpdated()?['planned','contractual'].flatMap(kind=>context()[kind]?reference(kind)?.phases||[]:[]):[];
function updatedCost(s){
 const sheet=root.TCCostSheet?.history(s.costs,planningToday())[0];
 if(sheet)return sheet.worksheet_meta.totals?.updated==null?null:sheet;
 return s.costs.filter(c=>c.snapshot_type==='forecast'&&c.as_of<=planningToday()).sort((a,b)=>String(b.as_of).localeCompare(String(a.as_of)))[0];
}
function updatedCostLabel(s){if(s.economicFailed)return 'Corte económico no verificado';const cost=updatedCost(s);return cost?'Coste previsto actualizado · '+String(cost.as_of).slice(0,10):'Sin costes actualizados'}
root.tcGanttPrintContext=()=>{const s=context(),v=current(),cost=isUpdated()?updatedCost(s):s.costs.find(c=>c.id===v?.economic_id);return {kind:s.kind,version:v,economicDate:cost?.as_of||null,references:isUpdated()?['contractual','planned'].filter(k=>s[k]).map(k=>reference(k)).filter(Boolean):[],phases:gRows()}};
function loadReferences(){const s=context();if(s.loading)return s.loading;const epoch=sessionEpoch,work=G2.work,request=++loading;const live=()=>state===s&&sessionEpoch===epoch&&request===loading&&G2.work===work;s.loading=(async()=>{try{const [contracts,costs,proposals]=await Promise.all([readAll('elite_contract_plan_versions','work_id=eq.'+work+'&order=revision.desc'),readAll('tc_cost_forecast_snapshots','work_id=eq.'+work+'&order=created_at.desc'),readAll('elite_contract_plan_drafts','work_id=eq.'+work)]);if(!live())return;s.legacy=contracts;s.proposals=proposals.map(proposal=>({id:'proposal-'+proposal.work_id,kind:'contractual',status:'legacy-draft',legacy:true,title:proposal.title,phases:M.durationWeights(proposal.items.map((p,i)=>({...p,id:p.source_activity_id||(p.activity_ids?.length===1?p.activity_ids[0]:crypto.randomUUID()),level:1,parent_id:null,weight:1,depends_on:[]})),TCWorkCalendar,tcCalendarForWork(work))}));s.costs=costs.map(c=>({...c,as_of:String(c.as_of).slice(0,10)}));s.loaded=true;s.loadFailed=false;if(mode==='gantts')gRender()}catch(e){if(live()){s.loaded=true;s.loadFailed=true;if(mode==='gantts')gMessage('No se pudieron cargar las referencias. '+e.message,true)}}finally{if(live())s.loading=null}})();return s.loading}
function refreshEconomicCosts(){
 const s=context(),work=G2.work,epoch=sessionEpoch;
 if(s.economicRequest)return s.economicRequest;
 const live=()=>state===s&&sessionEpoch===epoch&&G2.work===work;
 const show=(pending=false)=>{
  if(!live()||mode!=='gantts')return;
  const notice=pending?'Comprobando corte económico…':s.economicFailed?'Corte económico no verificado':null;
  const date=document.querySelector('.gv-cost-date'),linked=document.querySelector('.gv-linked-cost');
  if(date)date.textContent=notice||updatedCostLabel(s);
  if(linked)linked.textContent=notice||costLabel(current());
 };
 show(true);
 s.economicRequest=(async()=>{try{
  const costs=await readAll('tc_cost_forecast_snapshots','work_id=eq.'+work+'&order=created_at.desc');
  if(!live())return;
  s.costs=costs.map(c=>({...c,as_of:String(c.as_of).slice(0,10)}));s.economicFailed=false;show();
 }catch(e){if(live()){s.economicFailed=true;show()}}finally{if(live())s.economicRequest=null}})();
 return s.economicRequest;
}
root.tcGanttAwaitReferences=async({forPrint=false}={})=>{
 const s=context();
 if(forPrint&&!s.loading&&!s.economicRequest){
  if(!s.loaded||s.loadFailed)await loadReferences();
  else await refreshEconomicCosts();
 }else await Promise.all([s.loading,s.economicRequest]);
 return s===state&&!s.loadFailed&&!s.economicFailed;
};
const baseOpen=openPlanning;openPlanning=function(id){if(G2.busy)return;const previous=G2.work,returning=mode!=='gantts';if(previous!==id&&state?.key===uid()+':'+previous&&state.epoch===sessionEpoch&&(state.progressEdit?.failed||state.progressEdit?.refreshing)){gMessage('Comprueba o descarta el avance antes de cambiar de obra.',true);if(mode==='gantts')gRender();return}if(previous!==id&&G2.draft&&!confirm('Hay cambios sin guardar. ¿Descartarlos y cambiar de obra?'))return;if(previous!==id){G2.draft=null;state=null}baseOpen(id);const s=context();if(!s.loaded||s.loadFailed)loadReferences();else if(returning)refreshEconomicCosts()};
function setView(kind,id=null){if(G2.busy)return;if(G2.draft&&!confirm('Hay cambios sin guardar. ¿Descartarlos y cambiar de planificación?'))return;const s=context();G2.draft=null;G2.selected=null;s.kind=kind;s.selected=id||(kind==='updated'?null:M.latest(versions(),kind)?.id||versions().filter(v=>v.kind===kind).at(-1)?.id||null);s.undo=[];s.redo=[];gRender()}
function versionLabel(v){if(v.status==='legacy-draft')return 'Propuesta anterior · '+v.title;return (v.kind==='contractual'?'Contractual':v.version===0?'Planificación inicial':'Planificación')+' V'+v.version+' · '+(v.status==='approved'?'Aprobada':'Borrador')+(v.approved_date?' · '+v.approved_date:'')}
function costLabel(v){const s=context();if(s.economicFailed)return 'Corte económico no verificado';const c=s.costs.find(c=>c.id===v?.economic_id);return c?(v.kind==='contractual'?'Coste de oferta':'Coste planificado')+' · '+String(c.as_of).slice(0,10):'Sin costes vinculados'}
const orderedJSON=value=>JSON.stringify(value,(_,part)=>part&&typeof part==='object'&&!Array.isArray(part)?Object.fromEntries(Object.keys(part).sort().map(key=>[key,part[key]])):part);
function sameApproval(saved,pending){
 return saved?.id===pending.id&&saved.kind===pending.kind&&saved.status==='approved'&&
  Object.keys(pending.meta).every(key=>(saved[key]??null)===(pending.meta[key]??null))&&
  orderedJSON(saved.phases)===pending.phases;
}
function draftPhase(p){
 return {id:p.id,name:p.name.trim(),start:p.start,end:p.end,level:p.level??1,parent_id:p.parent_id??null,
  is_group:p.is_group??false,milestone:p.milestone??false,weight:p.weight,
  weight_source:['manual','duration','cost'].includes(p.weight_source)?p.weight_source:null,
  depends_on:p.depends_on??[],lag_days:p.lag_days??0,duration_days:p.duration_days??null,calendar_anchor:p.calendar_anchor??false,
  ...(Object.hasOwn(p,'dependency_links')?{dependency_links:p.dependency_links}:{})};
}
function confirmedDraft(plan,intent){
 if(!Array.isArray(plan?.reference_versions)||plan.revision!==intent.revision+1)return null;
 const originals=plan.reference_versions.filter(v=>intent.ids.includes(v.id));
 if(orderedJSON(originals)!==intent.originals)return null;
 const added=plan.reference_versions.filter(v=>!intent.ids.includes(v.id));
 if(added.length!==1)return null;
 const [draft]=added;
 return draft.id&&(!intent.id||(draft.id===intent.id&&draft.version===intent.version))&&draft.kind===intent.kind&&draft.status==='draft'&&draft.approved_date==null&&
  Object.keys(intent.meta).every(k=>(draft[k]??null)===(intent.meta[k]??null))&&Array.isArray(draft.phases)&&
  orderedJSON(draft.phases.map(draftPhase))===intent.phases?draft:null;
}
async function persistReference(rows,meta=null,approve=false,create=false){const s=context(),v=current(),work=G2.work,epoch=sessionEpoch,plan=planOf(work);if(G2.busy||!isUpdated()&&!create&&v?.status!=='draft')throw Error('Crea una nueva revisión para editar la referencia protegida.');if(!s.loaded)throw Error('Espera a que se carguen las referencias.');const kind=s.kind;if(!['planned','contractual'].includes(kind))throw Error('Selecciona el tipo de planificación.');
 if(approve&&meta?.economic_id){
  const cost=s.costs.find(record=>record.id===meta.economic_id);
  if(!cost||!/^\d{4}-\d{2}-\d{2}$/.test(cost.as_of))throw Error('No se pudo verificar la fecha del coste vinculado.');
  if(cost.as_of>meta.approved_date)throw Error('El coste vinculado es posterior a la fecha de aprobación. Cambia la fecha o el coste seleccionado.');
 }
 const active=()=>sessionEpoch===epoch&&state===s&&G2.work===work&&mode==='gantts';
 const checkPending=async pending=>{
  const found=await readAll('elite_work_plans','work_id=eq.'+encodeURIComponent(work));
  if(!active())return null;
  const status=found[0],stored=status?.reference_versions?.find(r=>r.id===pending.id);
  if(found.length===1&&status.work_id===work&&status.user_id===uid()){
   if(status.revision===pending.revision&&stored?.status==='draft')return null;
   if(status.revision===pending.revision+1&&sameApproval(stored,pending))return status;
  }
  throw Error('La planificación cambió. Actualiza antes de volver a aprobar.');
 };
 const intent=approve?{id:v.id,kind,revision:plan.revision,meta,phases:orderedJSON(rows)}:null;
 const submittedMeta=meta||{title:v.title,scope:v.scope,reason:v.reason,economic_id:v.economic_id};
 const requestedDraft=!approve?orderedJSON({rows:rows.map(draftPhase),meta:submittedMeta}):null;
 const draftKey=create?'create:'+kind:'edit:'+v?.id;
 const pendingDrafts=s.pendingDrafts||(s.pendingDrafts=Object.create(null));
 const readDraft=async pending=>{
  const found=await readAll('elite_work_plans','work_id=eq.'+encodeURIComponent(work)+'&user_id=eq.'+encodeURIComponent(uid()));
  if(!active())return null;
  const [stored]=found;
  if(found.length===1&&stored.work_id===work&&stored.user_id===uid()){
   if(stored.revision===pending.revision&&orderedJSON(stored.reference_versions||[])===pending.before)return null;
   if(confirmedDraft(stored,pending))return stored;
  }
  throw Error('La planificación cambió. Actualiza antes de volver a guardar el borrador.');
 };
 G2.busy=true;try{
 if(create){const identifiers=new Map(rows.map(p=>[p.id,/^[0-9a-f]{8}-[0-9a-f-]{27}$/i.test(p.id)?p.id:crypto.randomUUID()]));rows=rows.map(p=>({...p,id:identifiers.get(p.id),parent_id:p.parent_id?identifiers.get(p.parent_id)||null:null,depends_on:(p.depends_on||[]).map(id=>identifiers.get(id)),...(p.dependency_links?{dependency_links:p.dependency_links.map(e=>({...e,id:identifiers.get(e.id)}))}:{})}));if(rows.reduce((n,p)=>n+Number(p.weight||0),0)===0)rows=M.durationWeights(rows,TCWorkCalendar,tcCalendarForWork(work));}
 const previous=plan.reference_versions||[];
 const untouched=create?previous:previous.filter(r=>r.id!==v?.id);
 const draftIntent=!approve?{kind,id:create?null:v.id,version:create?null:v.version,revision:plan.revision,request:requestedDraft,
  ids:untouched.map(x=>x.id),originals:orderedJSON(untouched),before:orderedJSON(previous),
  meta:{title:submittedMeta.title,scope:submittedMeta.scope||'',reason:submittedMeta.reason||'',economic_id:submittedMeta.economic_id||null,time_impact:submittedMeta.time_impact??null,cost_impact:submittedMeta.cost_impact??null},
  phases:orderedJSON(rows.map(draftPhase))}:null;
 let raw=null;
 if(intent&&s.pendingApproval?.id===intent.id){
  raw=await checkPending(s.pendingApproval);if(!active())return false;
  if(raw&&!sameApproval(raw.reference_versions.find(r=>r.id===intent.id),intent))throw Error('La aprobación anterior ya existe con datos distintos. Revisa la versión aprobada.');
  s.pendingApproval=null;
 }
 if(draftIntent&&pendingDrafts[draftKey]){
  const pending=pendingDrafts[draftKey];
  try{raw=await readDraft(pending)}catch(error){
   if(error instanceof TypeError||error.status>=500)throw Error('Borrador sin confirmar. Vuelve a pulsar Guardar para comprobarlo.');
   throw error;
  }
  if(!active())return false;
  if(raw&&requestedDraft!==pending.request)throw Error('El borrador anterior ya existe con datos distintos. Restituye los datos para confirmar lo guardado.');
  if(raw){draftIntent.phases=pending.phases;draftIntent.meta=pending.meta;}
  delete pendingDrafts[draftKey];
 }
 if(!raw)try{
  raw=await eliteRequest('/rest/v1/rpc/tc_save_gantt_reference',{method:'POST',body:JSON.stringify({target_work:work,expected_revision:plan.revision,reference_kind:kind,reference_id:create?null:v?.id,new_phases:rows,reference_meta:submittedMeta,approve})});
 }catch(error){
  if(!active())return false;
  if(draftIntent&&(error instanceof TypeError||error.status>=500)){
   pendingDrafts[draftKey]=draftIntent;
   try{raw=await readDraft(draftIntent)}catch(verification){if(!(verification instanceof TypeError)&&!(verification.status>=500))throw verification;}
   if(!active())return false;
   if(!raw)throw Error('Borrador sin confirmar. Vuelve a pulsar Guardar para comprobarlo.');
   delete pendingDrafts[draftKey];
  }else{
  if(!intent||!(error instanceof TypeError))throw error;
  s.pendingApproval=intent;
  try{raw=await checkPending(intent)}catch(verification){if(!(verification instanceof TypeError))throw verification;}
  if(!active())return false;
  if(!raw)throw Error('Aprobación sin confirmar. Vuelve a pulsar Aprobar para comprobarla.');
  s.pendingApproval=null;
  }
 }
 if(!active())return false;
 const result=Array.isArray(raw)?raw[0]:raw;if(result?.work_id!==work||result.user_id!==uid()||result.revision!==plan.revision+1)throw Error('No se pudo verificar la versión guardada.');
 const savedDraft=draftIntent?confirmedDraft(result,draftIntent):null;if(draftIntent&&!savedDraft)throw Error('No se pudo verificar el borrador guardado.');
 WORK_PLANS=WORK_PLANS.filter(p=>p.work_id!==work).concat(result);s.selected=savedDraft?.id??v.id;G2.draft=null;s.revision=result.revision;if(approve||create){s.undo=[];s.redo=[]}gMessage(approve?'Versión aprobada y protegida.':'Versión guardada.');return true;
 }finally{if(sessionEpoch===epoch&&state===s){G2.busy=false;gRender()}}}
const baseCommit=gCommit;gCommit=async function(rows,options={}){if(isUpdated())return baseCommit(rows,options);const s=context(),before=copy(current()?.phases||gRows());try{rows=ElitePlanning.derive(rows);ElitePlanning.validate(rows);if(options.reschedule!==false)rows=TCWorkCalendar.schedule(rows,tcCalendarForWork(G2.work),ElitePlanning);const ok=await persistReference(rows);if(ok&&options.remember!==false){s.undo.push(before);s.redo=[];s.toastUntil=Date.now()+6000;gRender()}return ok}catch(e){gMessage(e.message,true);return false}};
function revisionForm(approve=false){const s=context(),v=current(),work=G2.work,epoch=sessionEpoch;if(!s.loaded)return;const own=versions();const sources=[{id:'updated',label:'Planificación actualizada',phases:planOf(work).phases},...own.map(x=>({...x,label:versionLabel(x)}))];if(!approve&&v?.status==='draft'){gMessage('Termina el borrador actual antes de crear otra revisión.',true);return}
 const rows=copy(v?.phases||planOf(work).phases||[]);dialogForm(`<form id="gvRevision"><div class="top"><h2>${approve?'Aprobar versión':'Nueva revisión'}</h2><button id="closeTask" type="button" class="light">✕</button></div>${approve?'':`<label>Copiar como borrador<select id="gvSource">${sources.map(x=>`<option value="${esc(x.id)}" ${x.id===v?.id?'selected':''}>${esc(x.label)}</option>`).join('')}</select></label>`}<label>Título<input id="gvTitle" maxlength="160" required value="${esc(v?.title|| (s.kind==='planned'?'Planificación':'Planificación contractual'))}"></label><label>Alcance<input id="gvScope" maxlength="160" required value="${esc(v?.scope||'')}"></label><label>Referencia de costes<select id="gvCost"><option value="">Sin costes vinculados</option>${s.costs.filter(c=>s.kind==='contractual'?c.snapshot_type==='offer':['baseline','pm_initial'].includes(c.snapshot_type)).map(c=>`<option value="${c.id}" ${v?.economic_id===c.id?'selected':''}>${esc(c.snapshot_type==='offer'?'Coste de oferta':'Coste planificado')} · ${esc(c.as_of)}</option>`).join('')}</select></label><label>Motivo<textarea id="gvReason" maxlength="2000" ${approve?'required':''}>${esc(v?.reason||'')}</textarea></label>${approve?`<label>Impacto en plazo<textarea id="gvTimeImpact" maxlength="1000" required>${esc(v?.time_impact||'')}</textarea></label><label>Impacto en costes<textarea id="gvCostImpact" maxlength="1000" required>${esc(v?.cost_impact||'')}</textarea></label><label>Fecha de aprobación<input type="date" id="gvDate" max="${planningToday()}" value="${planningToday()}" required></label><p class="small">Esta versión quedará protegida. Las actividades operativas y otras versiones se conservan.</p>`:''}<div id="gvError" class="status err"></div><button class="dark">${approve?'Aprobar y proteger':'Crear borrador'}</button></form>`);
 const form=$('gvRevision');form.onsubmit=async e=>{e.preventDefault();if(state!==s||G2.work!==work||sessionEpoch!==epoch)return;try{const selected=approve?rows:sources.find(x=>x.id===$('gvSource').value)?.phases;const meta={title:$('gvTitle').value.trim(),scope:$('gvScope').value.trim(),reason:$('gvReason').value.trim(),economic_id:$('gvCost').value||null,approved_date:approve?$('gvDate').value:null,time_impact:approve?$('gvTimeImpact').value.trim():v?.time_impact||'',cost_impact:approve?$('gvCostImpact').value.trim():v?.cost_impact||''};if(await persistReference(selected,meta,approve,!approve))closeTaskDialog()}catch(error){if(form.isConnected)$('gvError').textContent=error.message}}}
function compareControls(){const s=context();return ['contractual','planned'].map(kind=>`<div class="gv-compare"><button type="button" data-gv-toggle="${kind}" aria-pressed="${Boolean(s[kind])}">${kind==='contractual'?'Contractual':'Planificada'}</button><select data-gv-reference="${kind}" aria-label="Referencia ${kind}"><option value="">Última vigente</option>${versions().filter(v=>v.kind===kind).map(v=>`<option value="${v.id}" ${(kind==='contractual'?s.contractId:s.planId)===v.id?'selected':''}>${esc(versionLabel(v))}</option>`).join('')}</select></div>`).join('')}
const baseRender=gRender;gRender=function(){const s=context();baseRender();const tools=document.querySelector('.g-tools'),workbench=document.querySelector('.g-clean');if(!tools||!workbench)return;
 workbench.dataset.planningKind=s.kind;workbench.querySelector('[onclick="gRefresh()"]')?.remove();$('gContract')?.remove();workbench.querySelector('.g-footer button')?.remove();
 const footer=workbench.querySelector('.g-footer span');if(footer)footer.textContent=isUpdated()?'Azul: actualizada · Rojo: contractual · Naranja: planificada':s.kind==='contractual'?'Planificación contractual':'Planificación inicial y revisiones';
 const controls=document.createElement('div');controls.className='gv-controls';controls.innerHTML=`<select id="gvKind" aria-label="Planificación">${[['updated','Planificación actualizada'],['contractual','Planificación contractual'],['planned','Planificación inicial / revisiones']].map(([key,title])=>`<option value="${key}" ${s.kind===key?'selected':''}>${title}</option>`).join('')}</select>${!isUpdated()?`<select id="gvVersion" aria-label="Versión">${versions().filter(v=>v.kind===s.kind).map(v=>`<option value="${v.id}" ${v.id===s.selected?'selected':''}>${esc(versionLabel(v))}</option>`).join('')}</select><button id="gvNew" class="light">Nueva revisión</button>${current()?.status==='draft'?'<button id="gvApprove" class="light">Aprobar versión</button>':''}<span class="gv-linked-cost">${esc(costLabel(current()))}</span>` :'<details class="gv-reference-menu"'+(s.menuOpen?' open':'')+'><summary>Comparar</summary>'+compareControls()+'<button type="button" class="light gv-close-compare" id="gvCloseCompare">Volver a la vista anterior</button></details>'}`;
 const save=$('gSaveState');if(save&&!G2.error&&(!G2.message||G2.message==='Sin cambios pendientes'))save.textContent='';tools.before(controls);const menu=controls.querySelector('.gv-reference-menu');const captureComparison=()=>{
  if(!menu?.open)return;
  s.menuOpen=true;
  if(!s.compareBefore)s.compareBefore={contractual:s.contractual,planned:s.planned,contractId:s.contractId,planId:s.planId};
 };
 if(menu){
 const closeComparison=()=>{if(s.compareBefore){Object.assign(s,s.compareBefore);s.compareBefore=null;remember()}s.menuOpen=false;gRender();document.querySelector('.gv-reference-menu summary')?.focus({preventScroll:true})};
 menu.ontoggle=()=>{if(!menu.isConnected)return;if(menu.open){captureComparison();menu.querySelector('summary').textContent='Comparación abierta'}else if(s.menuOpen)closeComparison()};
 $('gvCloseCompare').onclick=closeComparison;
}$('gvKind').onchange=e=>setView(e.target.value);if($('gvVersion'))$('gvVersion').onchange=e=>setView(s.kind,e.target.value);if($('gvNew'))$('gvNew').onclick=()=>revisionForm();if($('gvApprove'))$('gvApprove').onclick=()=>revisionForm(true);
 controls.querySelectorAll('[data-gv-toggle]').forEach(el=>el.onclick=()=>{captureComparison();const kind=el.dataset.gvToggle;s[kind]=!s[kind];remember();gRender();document.querySelector(`[data-gv-toggle="${kind}"]`)?.focus({preventScroll:true})});controls.querySelectorAll('[data-gv-reference]').forEach(el=>el.onchange=()=>{captureComparison();s[el.dataset.gvReference==='planned'?'planId':'contractId']=el.value||null;remember();gRender()});
 if(isUpdated()){const cost=document.createElement('span');cost.className='gv-cost-date';cost.textContent=updatedCostLabel(s);(menu||controls).append(cost);const row=TCGantt.leaves(gRows()).find(p=>!p.milestone),hint=document.createElement('span');hint.className='gv-weight-source';hint.textContent='Ponderación: '+(row?.weight_source==='manual'?'Manual':row?.weight_source==='duration'?'Duración':row?.weight_source==='cost'?({forecast:'Coste previsto actualizado',planned:'Coste planificado',offer:'Coste de oferta'}[row.weight_reference?.kind]||'Costes')+(row.weight_reference?.date?' · '+row.weight_reference.date:'')+(row.weight_reference?.pending?' · Fuente nueva incompleta':''):'Guardada');(menu||controls).append(hint)}
 if(!isUpdated()){
  const fieldset=workbench.querySelector('fieldset.g-editable');if(fieldset){fieldset.disabled=false;if(!editable())fieldset.querySelectorAll('input,select,.g-bar,.g-drag-handle').forEach(el=>el.disabled=true)}
  const newButton=workbench.querySelector('[onclick="gNew()"]');if(newButton)newButton.disabled=!editable();
  workbench.querySelectorAll('.tc-row-progress input,.g-progress-control input').forEach(el=>el.disabled=true);
  if(!current()){workbench.querySelector('.g-editable').innerHTML='<p class="small">No hay versiones de esta planificación. Crea una revisión desde las actividades existentes.</p>'}
 }
 if(!s.loaded&&G2.work)loadReferences();
};
const baseTimeline=gTimeline;gTimeline=function(rows,critical){let html=baseTimeline(rows,critical);const number=M.numbers(rows);for(const row of rows){html=html.replace(`data-inline-edit="${row.id}"`, `data-inline-edit="${row.id}" data-wbs="${number.get(row.id)}"`)}return html};
// Add the two read-only comparison lines with the same timeline coordinates.
const renderWithControls=gRender;gRender=function(){renderWithControls();if(mode!=='gantts')return;const s=context(),sheet=document.querySelector('.g-sheet');if(!sheet)return;const lo=Number(sheet.dataset.startDay),px=Number(sheet.dataset.px);document.querySelectorAll('.g-original').forEach(el=>el.remove());
 for(const row of gRows()){const host=document.querySelector('.g-grid-row[data-row="'+row.id+'"]');if(!host)continue;const progress=host.querySelector('.tc-row-progress');if(progress?.querySelector('input[type=range]'))for(const attribute of ['role','aria-valuemin','aria-valuemax','aria-valuenow','aria-label'])progress.removeAttribute(attribute);const name=host.querySelector('.g-name');if(name){const number=document.createElement('span');number.className='gv-number';number.textContent=name.dataset.wbs;name.prepend(number)}
  if(isUpdated())for(const kind of ['contractual','planned']){if(!s[kind])continue;const version=reference(kind),match=M.match(row,version);if(!match)continue;const line=document.createElement('span');line.className='gv-reference gv-'+kind;line.style.left=(gDay(match.start)-lo)*px+'px';line.style.width=(gDay(match.end)-gDay(match.start)+1)*px+'px';line.title=versionLabel(version)+' · '+match.start+' → '+match.end;host.querySelector('.g-track')?.append(line)}
 }
};
function registryInGanttEditor(){
 const field=$('gaContractor'),dialog=$('taskDialog'),form=$('gActivityForm'),owner=uid(),work=G2.work,epoch=sessionEpoch,s=context(),revision=planOf(work).revision;
 if(!field||!form||!dialog||!owner||typeof editContractor!=='function'||!NATIVE_WORKS.some(row=>row.id===work&&row.user_id===owner&&!row.archived_at))return;
 const marker='__company_registry__';
 const item=()=>new Option('Dar de alta en el Registro…',marker);
 field.add(item());
 let chosen=field.value;
 const live=()=>mode==='gantts'&&G2.work===work&&uid()===owner&&sessionEpoch===epoch&&state===s&&isUpdated()&&planOf(work).revision===revision&&!G2.busy;
 field.addEventListener('change',event=>{
  if(field.value!==marker){chosen=field.value;return}
  event.stopImmediatePropagation();
  field.value=chosen;
  if(!live()||$('gActivityForm')!==form||field.disabled)return;
  let directory=null;
  const y=dialog.scrollTop;
  const restore=company=>{
   const open=$('taskDialog');
   if(open&&open!==directory)return;
   if(open&&open===directory)closeTaskDialog();
   if(!live())return;
   if(company?.user_id===owner&&!company.archived_at)chosen=company.id;
   field.innerHTML=tcGanttCompanyOptions(work,chosen);
   field.add(item());field.value=chosen;
   document.body.appendChild(dialog);dialog.showModal();
   // The existing incident review receives the real selection, never the menu command.
   field.dispatchEvent(new Event('change'));
   field.focus({preventScroll:true});dialog.scrollTop=y;
  };
  editContractor(null,{onSaved:restore,onCancel:()=>restore(null)});
  directory=$('taskDialog');
 },true);
}
const baseEdit=gEdit;gEdit=function(id,options){
 if(!editable()){gMessage('Versión protegida. Crea una nueva revisión para editar.',true);return}
 baseEdit(id,options);
 if(isUpdated())registryInGanttEditor();
 else for(const key of ['gaStatus','gaProgress','gaContractor','gaReason']){
  const label=$(key)?.closest('label');if(label)label.hidden=true;
 }
};
root.tcGanttVersionDetail=function(id){const row=gRows().find(p=>p.id===id);if(!row)return;dialogForm(`<div class="top"><h2>${esc(row.name)}</h2><button id="closeTask" class="light" type="button">✕</button></div><p>${esc(row.start)} → ${esc(row.end)}</p>${['contractual','planned'].map(kind=>{const version=reference(kind),d=M.deviation(row,version,tcCalendarForWork(G2.work),TCWorkCalendar);return `<p><b>${kind==='contractual'?'Contractual':'Planificada'}</b>: ${d?esc(versionLabel(version))+'<br>'+d.reference.start+' → '+d.reference.end+'<br>Inicio: '+d.start+' · Fin: '+d.end+' días laborables (positivo: retraso)':'Sin referencia'}</p>`}).join('')}`)};
// A single saved operation creates one undo step, including insert/remove and propagated dates.
function applyWeights(rows){
 if(!editable())return rows;
 const original=isUpdated()?planOf(G2.work).phases:current()?.phases;const legacy=TCGantt.leaves(original||[]).some(p=>!p.milestone&&!p.weight_source);if(legacy||rows.some(p=>p.weight_source==='manual'))return rows;
 const records=isUpdated()?context().costs:context().costs.filter(c=>c.id===current()?.economic_id);const source=M.weightSource(rows,records,[],planningToday(),M.activePlan(planOf(G2.work),planningToday()).reference_scope??null);
 let next=source?copy(rows):M.durationWeights(rows,TCWorkCalendar,tcCalendarForWork(G2.work));
 if(source){const weights=TCWeights.allocate(source.amounts),map=new Map(source.rows.map((p,i)=>[p.id,weights[i]]));for(const row of next)if(map.has(row.id))row.weight=map.get(row.id)}
 for(const row of next)if(!next.some(child=>child.parent_id===row.id)&&!row.milestone){row.weight_source=source?'cost':'duration';row.weight_reference=source?{kind:source.kind,id:source.id||null,date:source.date||null,pending:source.pending}:null}
 return ElitePlanning.derive(next);
}
const committing=gCommit;gCommit=async function(rows,options={}){rows=applyWeights(rows);const s=context(),work=G2.work,epoch=sessionEpoch,wasUpdated=isUpdated(),before=planOf(work).revision,kind=s.kind,selected=s.selected;const ok=await committing(rows,options);if(ok&&state===s&&sessionEpoch===epoch&&G2.work===work&&kind===s.kind&&selected===s.selected&&wasUpdated&&options.remember!==false){s.undo.push(before);s.redo=[];s.revision=planOf(work).revision;s.toastUntil=Date.now()+6000;gRender()}return ok};
async function travel(redo=false){const s=context(),stack=redo?s.redo:s.undo,opposite=redo?s.undo:s.redo;if(!stack.length||G2.busy)return;const target=stack.at(-1),revision=planOf(G2.work).revision,epoch=sessionEpoch,work=G2.work;if(s.revision!==null&&s.revision!==revision){s.undo=[];s.redo=[];gMessage('El Gantt cambió fuera de este historial. Se conservan esos cambios.',true);gRender();return}
 if(!isUpdated()){const before=copy(gRows());if(await gCommit(target,{remember:false,reschedule:false})){stack.pop();opposite.push(before);s.revision=planOf(work).revision;gRender()}return}
 G2.busy=true;try{const raw=await eliteRequest('/rest/v1/rpc/tc_restore_gantt_revision',{method:'POST',body:JSON.stringify({target_work:work,expected_revision:revision,source_revision:target})});if(state!==s||sessionEpoch!==epoch||G2.work!==work)return;const result=Array.isArray(raw)?raw[0]:raw;const tasks=await readAll('elite_tasks','work_id=eq.'+work),works=await readAll('elite_works','id=eq.'+work);if(state!==s||sessionEpoch!==epoch||G2.work!==work)return;if(result?.work_id!==work||result.user_id!==uid()||result.revision!==revision+1)throw Error('No se pudo verificar la reversión.');WORK_PLANS=WORK_PLANS.filter(p=>p.work_id!==work).concat(result);OWN_TASKS=OWN_TASKS.filter(t=>t.work_id!==work).concat(tasks);NATIVE_WORKS=NATIVE_WORKS.filter(w=>w.id!==work).concat(works);DATA=nativeBoards();stack.pop();opposite.push(revision);s.revision=result.revision;G2.draft=null;gMessage(redo?'Cambio rehecho.':'Cambio deshecho.')}catch(e){if(state===s&&sessionEpoch===epoch)gMessage(e.message,true)}finally{if(state===s&&sessionEpoch===epoch){G2.busy=false;gRender()}}}
gUndo=()=>travel(false);root.gRedo=()=>travel(true);
document.addEventListener('keydown',e=>{if(mode!=='gantts'||!(e.ctrlKey||e.metaKey)||e.altKey||e.target.closest?.('input,textarea,select,[contenteditable="true"],dialog,.task-dialog'))return;const key=e.key.toLowerCase();if(key==='z'||key==='y'){e.preventDefault();travel(key==='y'||e.shiftKey)}});
const renderHistory=gRender;gRender=function(){renderHistory();const s=context(),tools=document.querySelector('.g-tools');if(!tools)return;for(const [redo,label,symbol] of [[false,'Deshacer','↶'],[true,'Rehacer','↷']]){const button=document.createElement('button');button.className='light gv-history';button.type='button';button.textContent=symbol;button.setAttribute('aria-label',label);button.title=label+' modificación del Gantt';button.disabled=G2.busy||!(redo?s.redo:s.undo).length;button.onclick=()=>travel(redo);tools.append(button)}if(s.toastUntil>Date.now()&&s.undo.length){const action=document.createElement('button');action.className='light gv-toast';action.textContent='Deshacer';action.onclick=()=>travel(false);$('gSaveState')?.append(action);setTimeout(()=>{if(state===s&&Date.now()>=s.toastUntil)document.querySelector('.gv-toast')?.remove()},6100)}};
// The fast editor distinguishes visual order, hierarchy and the chosen predecessor.
gNew=function(){if(!editable())return;const s=context(),work=G2.work,epoch=sessionEpoch,revision=planOf(work).revision,kind=s.kind,selectedVersion=s.selected,rows=copy(gRows()),chosen=rows.find(p=>p.id===G2.selected),calendar=tcCalendarForWork(work),nums=M.numbers(rows),eligible=rows.filter(p=>!TCGantt.isGroup(rows,p));
 dialogForm(`<form id="gvNewActivity"><div class="top"><h2>Nueva actividad</h2><button id="closeTask" type="button" class="light">✕</button></div><label>Nombre<input id="gvName" maxlength="160" required></label><div class="form-pair"><label>Duración laborable<input type="number" id="gvDuration" min="1" max="3660" value="1" required></label><label>Desfase laborable<input type="number" id="gvLag" min="-3660" max="3660" value="0" step="1" required></label></div><label>Predecesora<select id="gvPre"><option value="">Sin predecesora</option>${eligible.map(p=>`<option value="${p.id}" ${(chosen?.id||eligible.at(-1)?.id)===p.id?'selected':''}>${nums.get(p.id)} · ${esc(p.name)}</option>`).join('')}</select></label><label>Sucesora de la cadena<select id="gvNext"></select></label><details><summary>Posición, nivel y opciones</summary><label>Insertar después de<select id="gvPosition"><option value="">Al final</option>${rows.map(p=>`<option value="${p.id}" ${chosen?.id===p.id?'selected':''}>${nums.get(p.id)} · ${esc(p.name)}</option>`).join('')}</select></label><label>Incluir en<select id="gvParent"><option value="">Nivel principal</option>${rows.filter(p=>TCGantt.isGroup(rows,p)&&Number(p.level||1)<3).map(p=>`<option value="${p.id}" ${chosen?.parent_id===p.id?'selected':''}>${nums.get(p.id)} · ${esc(p.name)}</option>`).join('')}</select></label><label>Relación<select id="gvLinkType"><option value="FS">Fin–Inicio</option><option value="SS">Inicio–Inicio</option></select></label><label><input id="gvMilestone" type="checkbox">Hito</label></details><label id="gvCapacityRow" hidden>Motivo de excepción de disponibilidad<textarea id="gvCapacityReason" maxlength="2000"></textarea></label><div id="gvNewError" class="status err"></div><button class="dark">Crear y guardar</button></form>`);
 const form=$('gvNewActivity'),updateNext=()=>{const id=$('gvPre').value; $('gvLag').disabled=!id;const next=rows.filter(p=>(p.depends_on||[]).includes(id));$('gvNext').innerHTML=`<option value="">Conservar ramificaciones</option>${next.map(p=>`<option value="${p.id}">${nums.get(p.id)} · ${esc(p.name)}</option>`).join('')}`;if(next.length===1){const edge=(next[0].dependency_links||[]).find(e=>e.id===id);if(!edge||edge.type==='FS')$('gvNext').value=next[0].id}if(!chosen){$('gvPosition').value=id;$('gvParent').value=rows.find(p=>p.id===id)?.parent_id||''}};$('gvPre').onchange=updateNext;updateNext();$('gvMilestone').onchange=()=>$('gvDuration').disabled=$('gvMilestone').checked;
 form.onsubmit=async e=>{e.preventDefault();if(state!==s||sessionEpoch!==epoch||G2.work!==work||s.kind!==kind||s.selected!==selectedVersion)return;try{if(planOf(work).revision!==revision)throw Error('La planificación cambió. Vuelve a abrir la actividad.');const milestone=$('gvMilestone').checked,duration=milestone?0:Number($('gvDuration').value),start=TCWorkCalendar.next(calendar.anchor,calendar);if(!Number.isInteger(duration)||duration<(milestone?0:1)||duration>3660)throw Error('Duración no válida.');if(milestone&&!eligible.some(p=>!p.milestone))throw Error('Añade primero una actividad.');const created={id:crypto.randomUUID(),name:$('gvName').value.trim(),start,end:TCWorkCalendar.add(start,Math.max(0,duration-1),calendar),milestone,duration_days:duration,calendar_anchor:!$('gvPre').value,weight:0,observations:[],economic_observations:[],budget:null,activity_status:'pending',request_status:'pending'};let next=M.insert(rows,created,{predecessor:$('gvPre').value||null,successor:$('gvNext').value||null,position:$('gvPosition').value||null,parent:$('gvParent').value||null,lag:Number($('gvLag').value),type:$('gvLinkType').value});next=M.durationWeights(next,TCWorkCalendar,calendar);next=TCWorkCalendar.schedule(ElitePlanning.derive(next),calendar,ElitePlanning);if(rows.some(p=>p.weight_source==='manual')||TCGantt.leaves(rows).some(p=>!p.milestone&&!p.weight_source)){const leaves=TCGantt.leaves(next).filter(p=>!p.milestone);if(milestone){const oldWeights=new Map(rows.map(p=>[p.id,p.weight]));for(const p of leaves)if(oldWeights.has(p.id))p.weight=oldWeights.get(p.id)}else{const old=leaves.filter(p=>p.id!==created.id),sum=old.reduce((n,p)=>n+Number(rows.find(r=>r.id===p.id)?.weight||0),0),share=leaves.length===1?100:100/leaves.length;for(const p of leaves){p.weight=p.id===created.id?share:sum?Number(rows.find(r=>r.id===p.id)?.weight||0)/sum*(100-share):(100-share)/old.length;p.weight_source='manual'}}}else next=M.durationWeights(next,TCWorkCalendar,calendar);next=ElitePlanning.derive(next);if(await gCommit(next,{reschedule:false,reason:$('gvCapacityReason').value.trim()}))closeTaskDialog();else{$('gvNewError').textContent=G2.message;if(/capacidad|disponibilidad|CAPACITY_CONFLICT/i.test(G2.message))$('gvCapacityRow').hidden=false}}catch(error){if(form.isConnected)$('gvNewError').textContent=error.message}};
};
// Dragging is explicit: select a bar first. Unselected touch gestures keep scrolling.
function barPlacement(row,edge,delta,calendar){
 if(!delta)return null;
 const C=TCWorkCalendar,step=Math.sign(delta);
 let day=gDay(edge==='end'?row.end:row.start)+delta,target=gDate(day);
 for(let i=0;!C.working(target,calendar);i++){
  if(i>=3660)throw Error('No hay días laborables disponibles.');
  target=gDate(day+=step);
 }
 const start=edge==='end'?row.start:target;
 const end=edge==='start'?row.end:edge==='end'?target:C.add(start,Math.max(0,C.duration(row,calendar)-1),calendar);
 if(start>end)throw Error('El inicio no puede ser posterior al fin.');
 return target===(edge==='end'?row.end:row.start)?null:{start,end};
}
gDrag=function(e,element){
 if(G2.busy||!editable()||G2.selected!==element.dataset.bar||e.button!==0||barGesture)return;
 const work=G2.work,epoch=sessionEpoch,s=context(),kind=s.kind,version=s.selected,revision=planOf(work).revision,id=element.dataset.bar,original=gRows().find(p=>p.id===id);
 if(!original||TCGantt.isGroup(gRows(),original))return;
 if(isUpdated()&&(original.actual_end||original.activity_status==='done')){gMessage('Reabre la actividad antes de cambiar sus fechas.',true);return}
 // Touch targeting may snap to a nearby handle even when the finger is on the center.
 const hit=e.pointerType==='touch'?document.elementFromPoint(e.clientX,e.clientY):e.target;
 const edge=element.contains(hit)?hit.closest('[data-edge]')?.dataset.edge:null;
 const rows=copy(gRows()),calendar=tcCalendarForWork(work),x=e.clientX,px=Number(document.querySelector('.g-sheet').dataset.px);
 const gesture={element,width:element.style.width,cancelled:false};
 let delta=null,placement=null,placementError=null;
 const update=event=>{
  const days=Math.round((event.clientX-x)/px);
  if(days===delta)return;
  delta=days;placement=null;placementError=null;
  try{placement=barPlacement(original,edge,days,calendar)}catch(error){placementError=error}
  element.style.transform=placement?'translateX('+((gDay(placement.start)-gDay(original.start))*px)+'px)':'';
  element.style.width=placement&&!original.milestone?Math.max(8,(gDay(placement.end)-gDay(placement.start)+1)*px)+'px':gesture.width;
 };
 barGesture=gesture;element.setPointerCapture(e.pointerId);e.preventDefault();
 const finish=()=>{barGesture=null;element.onpointermove=null;element.onpointerup=null;element.onpointercancel=null};
 element.onpointermove=event=>{if(event.pointerId===e.pointerId&&!gesture.cancelled)update(event)};
 element.onpointercancel=event=>{if(event.pointerId!==e.pointerId)return;finish();gesture.cancelled=true;gRender()};
 element.onpointerup=async event=>{
  if(event.pointerId!==e.pointerId)return;
  finish();if(gesture.cancelled)return;
  if(state!==s||G2.work!==work||sessionEpoch!==epoch||s.kind!==kind||s.selected!==version||planOf(work).revision!==revision||G2.busy||mode!=='gantts'){if(mode==='gantts')gRender();return}
  update(event);
  if(!placement){if(placementError)gMessage(placementError.message,true);gRender();return}
  try{
   const row=rows.find(p=>p.id===id);
   if(edge!=='end')TCWorkCalendar.moveStart(rows,row,placement.start,calendar);
   row.end=placement.end;
   row.duration_days=original.milestone?0:TCWorkCalendar.count(placement.start,placement.end,calendar);
   await gCommit(rows,{reviewActivity:id});
  }catch(error){gMessage(error.message,true);gRender()}
 };
};

const renderFold=gRender;gRender=function(){renderFold();if(mode!=='gantts')return;const s=context();s.folded??=new Set();const rows=gRows(),hidden=new Set();for(const id of s.folded)for(const child of TCGantt.subtree(rows,id))if(child!==id)hidden.add(child);for(const row of rows){const host=document.querySelector('.g-grid-row[data-row="'+row.id+'"]');if(!host)continue;host.hidden=hidden.has(row.id);if(TCGantt.isGroup(rows,row)){const fold=document.createElement('span');fold.className='gv-fold';fold.setAttribute('role','button');fold.tabIndex=0;fold.dataset.gvCollapse=row.id;fold.setAttribute('aria-label',(s.folded.has(row.id)?'Desplegar ':'Plegar ')+row.name);fold.setAttribute('aria-expanded',String(!s.folded.has(row.id)));fold.textContent=s.folded.has(row.id)?'▸':'▾';host.querySelector('.g-title-line')?.prepend(fold);const title=host.querySelector('.g-name b');if(title)title.textContent=title.textContent.replace(/^▾ /,'')}}gConnect()};
function collapse(event){const button=event.target.closest?.('[data-gv-collapse]');if(!button)return;event.preventDefault();event.stopImmediatePropagation();const s=context(),id=button.dataset.gvCollapse;s.folded??=new Set();if(s.folded.has(id))s.folded.delete(id);else s.folded.add(id);gRender()}
document.addEventListener('click',collapse,true);document.addEventListener('keydown',e=>{if(['Enter',' '].includes(e.key))collapse(e)},true);
function editWeights(){if(!editable())return;const s=context(),work=G2.work,epoch=sessionEpoch,revision=planOf(work).revision,kind=s.kind,version=s.selected,rows=copy(gRows()),leaves=TCGantt.leaves(rows).filter(p=>!p.milestone),nums=M.numbers(rows);if(!leaves.length)return;let values=leaves.map(p=>Number(p.weight||0)),automatic=false;const records=isUpdated()?s.costs:s.costs.filter(c=>c.id===current()?.economic_id),source=M.weightSource(rows,records,[],planningToday(),M.activePlan(planOf(G2.work),planningToday()).reference_scope??null),duration=M.durationWeights(rows,TCWorkCalendar,tcCalendarForWork(work));
 dialogForm(`<form id="gvWeights"><div class="top"><h2>Ponderación de partidas</h2><button id="closeTask" type="button" class="light">✕</button></div><div class="ec-table-scroll"><table class="ec-entry-table"><thead><tr><th>Partida</th><th>Ponderación (%)</th></tr></thead><tbody>${leaves.map((p,i)=>`<tr><td>${nums.get(p.id)} · ${esc(p.name)}</td><td><input data-gv-weight="${i}" type="number" min="0" max="100" step="0.01" value="${p.weight}" aria-label="Ponderación de ${esc(p.name)}"></td></tr>`).join('')}</tbody></table></div><p>Total: <b id="gvWeightTotal">100 %</b></p><button id="gvWeightsAuto" type="button" class="light">Recalcular por ${source?({forecast:'coste previsto actualizado',planned:'coste planificado',offer:'coste de oferta'}[source.kind]):'duración laborable'}</button><label id="gvWeightsCapacity" hidden>Motivo de excepción de disponibilidad<textarea id="gvWeightsReason" maxlength="2000"></textarea></label><div id="gvWeightError" class="status err"></div><button class="dark">Guardar</button></form>`);
 const form=$('gvWeights'),alive=()=>form.isConnected&&state===s&&sessionEpoch===epoch&&G2.work===work&&s.kind===kind&&s.selected===version;
 function display(){form.querySelectorAll('[data-gv-weight]').forEach((el,i)=>el.value=values[i].toFixed(2));$('gvWeightTotal').textContent=values.reduce((n,x)=>n+x,0).toFixed(2)+' %'}
 form.querySelectorAll('[data-gv-weight]').forEach(el=>el.onchange=()=>{try{values=TCWeights.proportionalAdjust(values,Number(el.dataset.gvWeight),(()=>{if(!el.value.trim())throw Error('Indica el porcentaje.');return Number(el.value)})());automatic=false;display();$('gvWeightError').textContent=''}catch(e){$('gvWeightError').textContent=e.message;display()}});
 $('gvWeightsAuto').onclick=()=>{if((rows.some(p=>p.weight_source==='manual')||TCGantt.leaves(rows).some(p=>!p.milestone&&!p.weight_source))&&!confirm('Se sustituirá la ponderación manual por el reparto automático. ¿Continuar?'))return;values=source?TCWeights.allocate(source.amounts):leaves.map(p=>duration.find(q=>q.id===p.id).weight);automatic=true;display()};
 form.onsubmit=async e=>{e.preventDefault();if(!alive())return;try{if(planOf(work).revision!==revision)throw Error('La planificación cambió. Vuelve a abrir la ponderación.');const next=copy(rows);for(const [i,p] of leaves.entries()){const row=next.find(q=>q.id===p.id);row.weight=values[i];row.weight_source=automatic?(source?'cost':'duration'):'manual';row.weight_reference=automatic&&source?{kind:source.kind,id:source.id||null,date:source.date||null,pending:source.pending}:null}if(await gCommit(next,{reschedule:false,reason:$('gvWeightsReason').value.trim()}))closeTaskDialog();else{$('gvWeightError').textContent=G2.message;if(/capacidad|disponibilidad|CAPACITY_CONFLICT/i.test(G2.message))$('gvWeightsCapacity').hidden=false}}catch(error){if(alive())$('gvWeightError').textContent=error.message}};
}
const renderWeights=gRender;gRender=function(){renderWeights();const button=$('gWeights');if(button){button.disabled=G2.busy||!editable();button.onclick=editWeights}for(const control of document.querySelectorAll('.g-tools button'))if(control.textContent==='Calendario laboral'){control.disabled=G2.busy||!isUpdated();control.title=isUpdated()?'Calendario laboral de la obra':'El calendario laboral se modifica desde Planificación actualizada'}};

const weightingBusy=new Set();
root.tcReweightGantt=async function(work,records,entries=[]){
 if(weightingBusy.has(work))return {pending:true};const plan=planOf(work),account=uid(),epoch=sessionEpoch;if(!account||!plan.phases?.length)return {updated:false};
 if(plan.phases.some(p=>p.weight_source==='manual')||TCGantt.leaves(plan.phases).some(p=>!p.milestone&&!p.weight_source))return {manual:true};
 const source=M.weightSource(plan.phases,records,entries,planningToday(),M.activePlan(plan,planningToday()).reference_scope??null);if(!source)return {pending:true};
 const next=copy(plan.phases),allocated=TCWeights.allocate(source.amounts),map=new Map(source.rows.map((p,i)=>[p.id,allocated[i]]));
 for(const row of next)if(map.has(row.id)){row.weight=map.get(row.id);row.weight_source='cost';row.weight_reference={kind:source.kind,id:source.id||null,date:source.date||null,pending:source.pending}}
 if(next.every((p,i)=>p.weight===plan.phases[i].weight&&JSON.stringify(p.weight_reference)===JSON.stringify(plan.phases[i].weight_reference)))return {updated:false};
 weightingBusy.add(work);try{
  const hydrated=gHydrate(next);await eliteRequest('/rest/v1/rpc/elite_save_gantt',{method:'POST',body:JSON.stringify({target_work:work,new_phases:hydrated,expected_revision:plan.revision,freeze_baseline:false,confirm_work:!!plan.confirmed_at,exception_reason:''})});
  const [plans,tasks,works]=await Promise.all([readAll('elite_work_plans','work_id=eq.'+work),readAll('elite_tasks','work_id=eq.'+work),readAll('elite_works','id=eq.'+work)]);
  if(epoch!==sessionEpoch||uid()!==account)return {updated:false};
  if(plans.length!==1||plans[0].user_id!==account||plans[0].revision!==plan.revision+1)throw Error('No se pudo verificar la ponderación guardada.');
  if(planOf(work).revision!==plan.revision)return {pending:true};
  WORK_PLANS=WORK_PLANS.filter(p=>p.work_id!==work).concat(plans);OWN_TASKS=OWN_TASKS.filter(t=>t.work_id!==work).concat(tasks);NATIVE_WORKS=NATIVE_WORKS.filter(w=>w.id!==work).concat(works);DATA=nativeBoards();
  if(state?.key===account+':'+work){state.costs=copy(records);state.loaded=true;state.undo=[];state.redo=[];state.revision=plans[0].revision}
  return {updated:true};
 }catch(error){return {error:error.message,pending:true}}finally{weightingBusy.delete(work)}
};


/* Execution is separate from the planning board and always uses operational rows. */
function progressCompanies(row,assignments){
 const names=new Set();
 for(const assignment of assignments||[]){
  const name=CONTRACTORS.find(c=>c.id===assignment.contractor_id)?.name||assignment.name;
  if(name)names.add(name);
 }
 // Keep older activity assignments visible, without listing the company twice.
 const legacy=CONTRACTORS.find(c=>c.id===row.contractor_id);
 if(legacy?.name)names.add(legacy.name);
 return [...names].join(' · ');
}
function progressAlive(s,epoch,work){return state===s&&sessionEpoch===epoch&&G2.work===work&&mode==='gantts'&&s.progressMode&&isUpdated();}
function progressAssignmentIndex(records,work){
 const result=new Map();
 for(const record of records)if(record.work_id===work&&record.activity_id&&!record.unlinked_at){
  if(!result.has(record.activity_id))result.set(record.activity_id,[]);
  result.get(record.activity_id).push(record);
 }
 return result;
}
function showProgressAssignmentStatus(s){
 const notice=$('gvAssignmentStatus');if(!notice)return;
 notice.replaceChildren();
 if(s.assignmentReading)notice.textContent='Comprobando asignaciones…';
 else if(s.assignmentReadFailed){
  notice.append('No se pudieron comprobar las asignaciones. ');
  const retry=document.createElement('button');retry.type='button';retry.className='light';retry.textContent='Reintentar asignaciones';
  retry.onclick=()=>void refreshProgressAssignments(s);notice.append(retry);
 }
}
async function refreshProgressAssignments(s){
 const work=G2.work,epoch=sessionEpoch,owner=uid();
 if(!owner||!progressAlive(s,epoch,work))return;
 const request={};s.assignmentReading=request;s.assignmentReadFailed=false;showProgressAssignmentStatus(s);
 const previous=WORK_CONTRACTORS.filter(row=>row.work_id===work);
 const current=()=>progressAlive(s,epoch,work)&&uid()===owner&&s.assignmentReading===request;
 try{
  const rows=await readActiveAssignments('work_id=eq.'+encodeURIComponent(work)+'&order=created_at.asc,id.asc');
  if(!current())return;
  if(rows.some(row=>row.work_id!==work||row.user_id!==owner||row.unlinked_at))throw Error('Asignaciones no verificadas.');
  const cached=WORK_CONTRACTORS.filter(row=>row.work_id===work);
  if(cached.length!==previous.length||cached.some((row,i)=>row!==previous[i]))return;
  WORK_CONTRACTORS=WORK_CONTRACTORS.filter(row=>row.work_id!==work).concat(rows);
  const assigned=progressAssignmentIndex(rows,work),phases=new Map(planOf(work).phases.map(row=>[row.id,row]));
  // Update only company cells so a delayed result cannot interrupt a progress edit.
  $('gvProgressList')?.querySelectorAll('[data-gv-resources]').forEach(button=>{
   const row=phases.get(button.dataset.gvResources);if(!row)return;
   const names=progressCompanies(row,assigned.get(row.id));
   button.textContent=names||'Sin subcontrata';
   button.setAttribute('aria-label','Recursos de '+row.name+(names?': '+names:''));
  });
 }catch{if(current())s.assignmentReadFailed=true;}
 finally{if(current()){s.assignmentReading=null;showProgressAssignmentStatus(s);}}
}
async function saveProgressEdit(retry=false){
 const s=context(),edit=s.progressEdit,work=G2.work,epoch=sessionEpoch;
 if(!edit||G2.busy||edit.saving||edit.refreshing||edit.failed&&!retry||!progressAlive(s,epoch,work))return false;
 if(edit.value===edit.initial){s.progressEdit=null;gRender();return true}
 if(planOf(work).revision!==edit.revision){
  edit.failed=true;gMessage('La planificación cambió. Descarta la edición y revisa el avance guardado.',true);gRender();return false;
 }
 let ok=false;
 edit.saving=true;
 try{
  // Preserve the original phases (including the measurement date) for exact readback.
  edit.phases??=gProgressDraft(gHydrate(planOf(work).phases),edit.id,edit.value);
  ok=await gCommit(edit.phases,{reschedule:false});
 }catch(error){if(progressAlive(s,epoch,work))gMessage(error.message,true);}
 finally{
  edit.saving=false;
  if(state===s&&sessionEpoch===epoch&&G2.work===work){
   if(ok)s.progressEdit=null;
   else{edit.failed=true;G2.draft=null;}
   if(progressAlive(s,epoch,work))gRender();
  }
 }
 return ok;
}
async function discardProgressEdit(s,epoch,work){
 const edit=s.progressEdit;
 if(!progressAlive(s,epoch,work)||G2.busy||!edit?.failed||edit.saving||edit.refreshing)return;
 if(G2.unconfirmed.has(work)){
  // A discarded draft might already be recorded. Reload; never send a compensating write.
  edit.refreshing=true;gRender();
  try{await gRefresh()}finally{edit.refreshing=false}
  if(!progressAlive(s,epoch,work))return;
  if(G2.unconfirmed.has(work)){gMessage('No se pudo cargar el avance guardado. Vuelve a intentarlo.',true);gRender();return}
 }else gMessage('Edición descartada.');
 s.progressEdit=null;gRender();
}
async function toggleProgress(){
 const s=context();if(G2.busy)return;
 if(s.progressMode){
  if(s.progressEdit&&!await saveProgressEdit())return;
  s.progressMode=false;s.assignmentReading=null;s.assignmentReadFailed=false;
  const previous=s.progressReturn;s.progressReturn=null;
  if(previous){s.kind=previous.kind;s.selected=previous.selected;G2.selected=previous.activity;if(previous.kind!=='updated'){s.undo=previous.undo;s.redo=previous.redo;s.revision=previous.revision;}}
  gRender();
  const board=$('gBoard');if(board&&previous){board.scrollLeft=previous.left;board.scrollTop=previous.top;}
  return;
 }
 if(G2.draft||G2.unconfirmed.has(G2.work)){gMessage('Guarda o descarta los cambios pendientes antes de abrir Avances y Subcontratas.',true);return}
 const board=$('gBoard');
 s.progressReturn={kind:s.kind,selected:s.selected,activity:G2.selected,left:board?.scrollLeft||0,top:board?.scrollTop||0,undo:s.undo,redo:s.redo,revision:s.revision};
 if(s.kind!=='updated'){s.undo=[];s.redo=[];s.revision=planOf(G2.work).revision;}
 s.kind='updated';s.selected=null;s.progressMode=true;G2.selected=null;gRender();
 void refreshProgressAssignments(s);
}
const renderPlanningAndExecution=gRender;
gRender=function(){
 const s=context(),oldScroll=$('gvProgressList')?.scrollTop||0;
 renderPlanningAndExecution();if(mode!=='gantts')return;
 document.querySelectorAll('.gv-weight-source').forEach(el=>el.remove());
 const controls=document.querySelector('.gv-controls');if(!controls)return;
 const button=document.createElement('button');button.type='button';button.className='light gv-progress-switch';button.id='gvProgressSwitch';
 button.textContent=s.progressMode?'Volver al Gantt':'Avances y Subcontratas';button.disabled=G2.busy;button.onclick=toggleProgress;controls.append(button);
 if(!s.progressMode)return;
 for(const el of controls.querySelectorAll('#gvKind,#gvVersion,#gvNew,#gvApprove,.gv-reference-menu'))el.hidden=true;
 const edit=s.progressEdit,locked=edit?.failed||edit?.saving;
 document.querySelectorAll('.g-tools .gv-history').forEach(el=>{el.disabled=el.disabled||!!locked;controls.append(el)});
 document.querySelector('.g-tools')?.setAttribute('hidden','');
 document.querySelector('.g-top-actions')?.setAttribute('hidden','');
 document.querySelector('.g-footer')?.setAttribute('hidden','');
 $('gSelection')?.setAttribute('hidden','');
 const fieldset=document.querySelector('.g-editable');if(!fieldset)return;
 const work=G2.work,epoch=sessionEpoch,rows=planOf(work).phases||[],nums=M.numbers(rows),assigned=progressAssignmentIndex(WORK_CONTRACTORS,work);
 const notice=document.createElement('div');notice.className='small';notice.id='gvAssignmentStatus';notice.setAttribute('role','status');fieldset.before(notice);showProgressAssignmentStatus(s);
 if(edit?.failed){
  const actions=document.createElement('div'),label=document.createElement('span'),notice=document.createElement('span'),retry=document.createElement('button'),discard=document.createElement('button');
  label.textContent='Avance sin confirmar: '+edit.value+' %';
  retry.type=discard.type='button';retry.className=discard.className='light';
  retry.textContent='Comprobar avance';discard.textContent='Descartar edición';
  retry.disabled=!!(G2.busy||edit.saving||edit.refreshing||planOf(work).revision!==edit.revision);
  discard.disabled=!!(G2.busy||edit.saving||edit.refreshing);
  retry.onclick=()=>saveProgressEdit(true);discard.onclick=()=>discardProgressEdit(s,epoch,work);
  notice.setAttribute('role','status');notice.className='small';notice.textContent=edit.refreshing?'Cargando avance guardado…':G2.error?G2.message:'';
  actions.append(label,' ',retry,' ',discard,' ',notice);fieldset.before(actions);
 }
 fieldset.innerHTML='<div id="gvProgressList" class="gv-progress-list"><table><thead><tr><th>Actividad · Avance</th><th>Subcontrata</th></tr></thead><tbody>'+rows.map(row=>{
  const progress=gProgress(row),group=TCGantt.isGroup(rows,row),active=s.progressEdit?.id===row.id,value=active?s.progressEdit.value:progress;
  const control=active?'<input type="range" min="0" max="100" step="1" value="'+(value??0)+'" aria-label="'+esc('Avance de '+row.name)+'" data-gv-progress="'+row.id+'"'+(locked?' disabled':'')+'>':'';
  const companyNames=progressCompanies(row,assigned.get(row.id));
  const companies=group||row.milestone?esc(companyNames||'—'):
   '<button type="button" class="gv-progress-companies" data-gv-resources="'+esc(row.id)+'" aria-label="'+esc('Recursos de '+row.name)+(companyNames?': '+esc(companyNames):'')+'">'+esc(companyNames||'Sin subcontrata')+'</button>';
  return '<tr><td><span class="gv-progress-name" title="'+esc(row.name)+'">'+nums.get(row.id)+' · '+esc(row.name)+'</span><div class="gv-progress-bar '+(active?'is-editing':'')+'" '+(!group&&!row.milestone?'data-gv-activate="'+row.id+'" tabindex="0" role="button" aria-label="'+esc('Editar avance de '+row.name)+'"':'role="progressbar" aria-label="'+esc('Avance de '+row.name)+'" aria-valuemin="0" aria-valuemax="100"'+(progress==null?'':' aria-valuenow="'+progress+'"'))+'><i style="width:'+(value??0)+'%"></i>'+control+'<span>'+(value==null?'Sin medición':Math.round(value)+'%')+'</span></div></td><td>'+companies+'</td></tr>';
 }).join('')+'</tbody></table></div>';
 $('gvProgressList').scrollTop=oldScroll;
 fieldset.querySelectorAll('[data-gv-resources]').forEach(button=>button.onclick=async()=>{
  if(!progressAlive(s,epoch,work)||G2.busy)return;
  if(s.progressEdit&&!await saveProgressEdit())return;
  if(progressAlive(s,epoch,work)&&!G2.busy)root.tcGanttActivityResources?.(button.dataset.gvResources);
 });
 fieldset.querySelectorAll('[data-gv-activate]').forEach(bar=>{
  const activate=()=>{if(!progressAlive(s,epoch,work)||G2.busy||s.progressEdit?.id===bar.dataset.gvActivate)return;
   if(s.progressEdit){saveProgressEdit();return}
   const row=planOf(work).phases.find(p=>p.id===bar.dataset.gvActivate);if(!row)return;
   const value=gProgress(row);s.progressEdit={id:row.id,initial:value,value,revision:planOf(work).revision};gRender();$('gvProgressList')?.querySelector('[data-gv-progress]')?.focus({preventScroll:true});
  };
  bar.onclick=activate;bar.onkeydown=e=>{if((e.key==='Enter'||e.key===' ')&&!e.target.matches('input')){e.preventDefault();activate()}};
 });
 fieldset.querySelectorAll('[data-gv-progress]').forEach(input=>{
  input.oninput=()=>{if(!progressAlive(s,epoch,work)||G2.busy||locked||s.progressEdit?.id!==input.dataset.gvProgress)return;
   s.progressEdit.value=Number(input.value);input.parentElement.querySelector('i').style.width=input.value+'%';input.parentElement.querySelector('span').textContent=input.value+'%';
  };
  const activeInput=()=>input.isConnected&&progressAlive(s,epoch,work)&&!G2.busy&&!s.progressEdit?.failed&&!s.progressEdit?.saving&&s.progressEdit?.id===input.dataset.gvProgress;
  input.onkeydown=event=>{
   if(!activeInput())return;
   if(['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End','PageUp','PageDown'].includes(event.key))s.progressEdit.keyboard=true;
   else if(event.key==='Enter'||event.key==='Escape'){
    event.preventDefault();event.stopPropagation();
    if(event.key==='Enter')saveProgressEdit();
    else{s.progressEdit=null;gRender();}
   }
  };
  input.onpointerdown=()=>{if(activeInput())s.progressEdit.keyboard=false;};
  input.onchange=()=>{if(activeInput()&&!s.progressEdit.keyboard)saveProgressEdit();};
  input.onblur=()=>{if(activeInput()&&s.progressEdit.keyboard)saveProgressEdit();};
  input.onpointercancel=()=>{if(activeInput()){s.progressEdit=null;gRender();}};
 });
};
document.addEventListener('pointerdown',event=>{
 if(!state?.progressMode||!state.progressEdit||state.progressEdit.failed||event.target.closest?.('.gv-progress-bar,[data-gv-resources]'))return;
 saveProgressEdit();
},true);

})(window);
