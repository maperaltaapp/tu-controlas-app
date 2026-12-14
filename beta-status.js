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
const betaVersion='1';
async function mount(host,{guard=()=>host.isConnected}={}){
 if(guard())host.textContent='Versión Beta '+betaVersion;
}
return {sourceDescription,interfaceReference,report,mount};
});
