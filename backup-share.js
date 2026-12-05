/* Sharing is offered only after a verified download and an explicit user click. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCBackupShare=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const app=typeof window==='undefined'?globalThis:window;
function mount(host,{blob,filename},{guard,nav=app.navigator,FileType=app.File}={}){
 const valid=()=>{try{guard();return true}catch{return false}};
 if(!host||!valid())return false;
 host.replaceChildren();
 if(!blob||typeof FileType!=='function'||typeof nav?.share!=='function'||typeof nav?.canShare!=='function')return false;
 let file;
 try{file=new FileType([blob],filename,{type:'application/json'});if(!nav.canShare({files:[file]}))return false}catch{return false}
 const doc=host.ownerDocument,button=doc.createElement('button'),status=doc.createElement('p');
 button.type='button';button.className='light';button.textContent='Guardar o compartir esta copia';
 status.className='small';status.setAttribute('role','status');status.setAttribute('aria-live','polite');
 host.append(button,status);
 const current=()=>host.isConnected&&button.isConnected&&valid();
 let busy=false;
 button.onclick=async()=>{
  if(!current()||busy)return;
  busy=true;button.disabled=true;status.textContent='Abriendo selector del dispositivo…';
  try{
   await nav.share({files:[file]});
   if(current())status.textContent='Se abrió el selector del dispositivo.';
  }catch(error){
   if(current())status.textContent=error?.name==='AbortError'?'Compartir cancelado.':'No se pudo compartir. La descarga sigue disponible.';
  }finally{busy=false;if(current())button.disabled=false}
 };
 return true;
}
return {mount};
});
