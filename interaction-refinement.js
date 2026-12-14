function tcShortName(name){return String(name).split(/\s+/).filter(w=>!['de','del','la','las','el','los','con','y','en','para','a','al'].includes(w.toLocaleLowerCase('es'))).slice(0,2).join(' ')}
// Move a complete subtree without changing dates, dependencies or parentage.
function tcReorder(rows,id,targetId,after){
 const item=rows.find(r=>r.id===id),target=rows.find(r=>r.id===targetId);
 if(!item||!target||id===targetId)return rows;
 const ids=root=>{const result=new Set([root]);let change=true;while(change){change=false;for(const r of rows)if(result.has(r.parent_id)&&!result.has(r.id)){result.add(r.id);change=true}}return result};
 const moving=ids(id);if(moving.has(targetId))return rows;
 // A nested row stays in its phase; roots may move across sections.
 if((item.parent_id||null)!==(target.parent_id||null))return rows;
 const rest=rows.filter(r=>!moving.has(r.id)),block=rows.filter(r=>moving.has(r.id)),targetTree=ids(targetId);
 let at=rest.findIndex(r=>r.id===targetId);if(after)at=Math.max(...rest.map((r,i)=>targetTree.has(r.id)?i:-1))+1;
 rest.splice(at,0,...block);return rest;
}
const tcSelectRow=selectHeldForDelete;
selectHeldForDelete=function(host,kind,id){tcSelectRow(host,kind,id);document.querySelectorAll('.tc-task-edit').forEach(n=>n.remove());if(kind==='task'&&host){const b=document.createElement('button');b.type='button';b.className='tc-edit-row tc-task-edit';b.textContent='Editar';b.onclick=e=>{e.stopPropagation();showInlineTaskEditor(id)};host.append(b)}};
// Only a single horizontal swipe changes the period. Vertical and two-finger gestures stay native.
function tcBindPeriodSwipe(root, selector, navigate) {
 let swipe = null, pinch = null;
 const distance=t=>Math.hypot(t[1].clientX-t[0].clientX,t[1].clientY-t[0].clientY);
 root.addEventListener('touchmove',event=>{
  if(!pinch||event.touches.length!==2)return;
  if(event.cancelable)event.preventDefault();
  const scale=Math.min(3,Math.max(.7,pinch.scale*distance(event.touches)/pinch.start));
  const host=pinch.host;
  host.style.setProperty('--day-scale',String(scale));
  host.style.setProperty('--grid-width',Math.max(100,scale*100)+'%');
  host.scrollLeft=pinch.center*Math.max(1,scale)/Math.max(1,pinch.scale)-pinch.x;
 },{passive:false});
 root.addEventListener('touchstart', event => {
  const host = event.target.closest(selector);
  swipe = null;
  pinch=null;
  if(host&&selector==='.tc-calendar-grid'&&event.touches.length===2&&distance(event.touches)>0){
   const x=(event.touches[0].clientX+event.touches[1].clientX)/2-host.getBoundingClientRect().left;
   pinch={host,x,center:x+host.scrollLeft,start:distance(event.touches),scale:Number(host.style.getPropertyValue('--day-scale'))||1};
  }
  if (!host || event.touches.length !== 1) return;
  const finger = event.touches[0];
  swipe = {host, x:finger.clientX, y:finger.clientY, left:host.scrollLeft, time:Date.now()};
 }, {passive:true});
 root.addEventListener('touchcancel', () => { swipe = pinch = null });
 root.addEventListener('touchend', event => {
  pinch=null;
  const start = swipe;
  swipe = null;
  if (!start || event.touches.length || !event.changedTouches.length) return;
  const finger = event.changedTouches[0], dx = finger.clientX - start.x, dy = finger.clientY - start.y;
  if (Math.abs(dx) < 55 || Math.abs(dx) <= Math.abs(dy) * 1.6 || Date.now() - start.time > 950) return;
  if (Math.abs(start.host.scrollLeft - start.left) > 3) return;
  if (event.cancelable) event.preventDefault();
  navigate(dx < 0 ? 1 : -1);
 }, {passive:false});
}
(() => {
 const root = document.getElementById('content');
 tcBindPeriodSwipe(root, '.tc-calendar-grid', calNav);
 root.addEventListener('keydown', event => {
  if (event.target !== event.target.closest('.tc-calendar-grid')) return;
  if (!['ArrowRight','ArrowLeft'].includes(event.key)) return;
  event.preventDefault();
  calNav(event.key === 'ArrowRight' ? 1 : -1);
 });
 root.addEventListener('click', event => {
  const field = event.target.closest('[data-inline-task]');
  if (field?.closest('.is-delete-selected') && !field.querySelector('input,select')) {
   event.preventDefault();
   event.stopPropagation();
   editHeldField(field,'task',field.dataset.inlineTask);
  }
 }, true);
})();

/* The on-screen keyboard may resize the visual viewport without changing vh. */
(()=>{
 const viewport=window.visualViewport;
 const sync=()=>{
  const height=viewport?.height||window.innerHeight,root=document.documentElement,style=root?.style;
  if(!style||!Number.isFinite(height)||height<=0)return;
  style.setProperty('--tc-dialog-height',Math.floor(height)+'px');
  // Resizing the dialog alone leaves it centered behind an overlay keyboard.
  const overlay=viewport?.scale===1&&window.innerHeight-height>32;
  root.toggleAttribute('data-tc-dialog-inset',overlay);
  if(overlay){
   style.setProperty('--tc-dialog-top',Math.max(0,Math.ceil(viewport.offsetTop||0))+12+'px');
  }else style.removeProperty('--tc-dialog-top');
 };
 viewport?.addEventListener?.('resize',sync,{passive:true});
 viewport?.addEventListener?.('scroll',sync,{passive:true});
 window.addEventListener?.('resize',sync,{passive:true});
 sync();
})();
