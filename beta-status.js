/* Beta support information. No account data, requests or automatic transmission. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.TCBetaStatus=api})(typeof window==='undefined'?globalThis:window,function(){
'use strict';
const app=typeof window==='undefined'?globalThis:window;
function sourceDescription(doc){
 return JSON.stringify([...doc.querySelectorAll('script,link[rel="stylesheet"],style')].map(el=>{
  const tag=el.tagName.toLowerCase(),url=el.getAttribute(tag==='link'?'href':'src');
  return [tag,url||'',url?'':el.textContent];
 }));
}
async function interfaceReference(doc,cryptoApi=app.crypto){
 const bytes=new TextEncoder().encode(sourceDescription(doc));
 const digest=await cryptoApi.subtle.digest('SHA-256',bytes);
 return [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('').slice(0,12);
}
function report({reference,agent,width,height,installed}){
 return ['TU CONTROLAS · Beta','Referencia de interfaz: '+reference,'Navegador: '+(agent||'No disponible'),'Ventana: '+width+' × '+height,'Modo: '+(installed?'Aplicación instalada':'Navegador')].join('\n');
}
async function mount(host,{doc=app.document,nav=app.navigator,guard=()=>host.isConnected,cryptoApi=app.crypto}={}){
 if(!guard())return;
 host.innerHTML='<h3>Versión beta</h3><p class="small">Prueba gratuita · Versión en pruebas</p><p id="tcBetaReference" class="small">Preparando referencia de interfaz…</p><button type="button" class="light" id="tcCopyBeta" disabled>Copiar datos de versión</button><p class="small">Incluye la referencia de interfaz, navegador y tamaño de pantalla.</p><textarea id="tcBetaDetails" readonly hidden aria-label="Datos técnicos de la beta"></textarea><p id="tcBetaStatus" class="small" role="status" aria-live="polite"></p>';
 const label=host.querySelector('#tcBetaReference'),button=host.querySelector('#tcCopyBeta'),details=host.querySelector('#tcBetaDetails'),status=host.querySelector('#tcBetaStatus');
 let reference;
 try{reference=await interfaceReference(doc,cryptoApi)}catch{reference='No disponible'}
 if(!guard())return;
 label.textContent='Referencia de interfaz · '+reference;button.disabled=false;
 button.onclick=async()=>{
  if(!guard())return;
  const text=report({reference,agent:nav?.userAgent,width:app.innerWidth||0,height:app.innerHeight||0,installed:Boolean(app.matchMedia?.('(display-mode: standalone)').matches||nav?.standalone)});
  try{
   if(typeof nav?.clipboard?.writeText!=='function')throw Error('Clipboard unavailable');
   await nav.clipboard.writeText(text);
   if(guard()){details.hidden=true;status.textContent='Datos de versión copiados.'}
  }catch{
   if(!guard())return;
   details.value=text;details.hidden=false;details.focus();details.select?.();status.textContent='Copia el texto seleccionado.';
  }
 };
}
return {sourceDescription,interfaceReference,report,mount};
});
