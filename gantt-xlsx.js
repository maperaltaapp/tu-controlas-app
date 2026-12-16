/* Export the selected Gantt view as a local Excel workbook. */
(function(root){
'use strict';
const formatDay=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)?value.split('-').reverse().join('/'):'';
const day=value=>Date.parse(value+'T00:00:00Z')/86400000;
function workbookRows(phases,kind,getProgress,getDuration=p=>day(p.end)-day(p.start)+1){
 const hasProgress=kind==='updated';
 const header=['Actividad','Inicio','Fin','Días',...(hasProgress?['Avance (%)']:[])];
 return [header,...phases.map(p=>{
  const n=getDuration(p);
  const row=[String(p.name??''),formatDay(p.start),formatDay(p.end),Number.isSafeInteger(n)&&n>=1?n:null];
  if(hasProgress){
   const value=getProgress(p);
   row.push(Number.isFinite(value)&&value>=0&&value<=100?Math.round(value*100)/100:null);
  }
  return row;
 })];
}
if(typeof module!=='undefined')module.exports={workbookRows};
if(typeof document==='undefined')return;
const render=gRender;
gRender=function(){
 render();
 const tools=document.querySelector('.g-tools'),board=document.getElementById('gBoard');
 if(!tools||tools.hidden||!board||mode!=='gantts')return;
 const owns=()=>tools.isConnected&&board.isConnected&&mode==='gantts'&&!!session?.user?.id&&!G2.busy&&!G2.draft;
 const button=document.createElement('button');
 button.type='button';button.className='light';button.id='gXlsxButton';button.textContent='Exportar Excel';
 const visibleIds=()=>new Set(Array.from(board.querySelectorAll('.g-grid-row[data-row]:not([hidden])'),el=>el.dataset.row));
 button.disabled=!owns()||!visibleIds().size;
 button.onclick=()=>{
  if(!owns())return;
  try{
   const work=NATIVE_WORKS.find(w=>w.id===G2.work),selected=root.tcGanttPrintContext?.();
   const ids=visibleIds(),rows=selected?.phases?.filter(p=>ids.has(p.id))||[];
   if(!work||!rows.length)return;
   const version=selected.version?.version;
   const plan=selected.kind==='planned'?(version===0?'Planificación inicial':'Planificación V'+(version??'')):
    selected.kind==='contractual'?'Planificación contractual'+(version==null?'':' V'+version):'Planificación actualizada';
   root.TCJournalHistoryExport.download({format:'xlsx',title:'Gantt · '+plan,filename:'Gantt-'+work.name+'-'+plan,rows:workbookRows(rows,selected.kind,gProgress,p=>{const calendar=root.tcCalendarForWork?.(G2.work);return calendar?(root.TCGantt.isGroup(selected.phases,p)?TCWorkCalendar.count(p.start,p.end,calendar):TCWorkCalendar.duration(p,calendar)):gDay(p.end)-gDay(p.start)+1})});
  }catch(error){gMessage(error?.message||'No se pudo exportar a Excel.',true);}
 };
 tools.append(button);
};
})(typeof window==='undefined'?globalThis:window);
