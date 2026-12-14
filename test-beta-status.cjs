const assert=require('node:assert/strict'),{parseHTML}=require('linkedom'),{webcrypto}=require('node:crypto'),B=require('./beta-status.js');
(async()=>{
 const {document}=parseHTML('<html><head><style>body{color:black}</style><script src="app.js?v=1"></script></head><body><p>Datos privados de una obra</p><input value="password"><section id="host"></section></body></html>');
 const before=await B.interfaceReference(document,webcrypto);
 document.querySelector('p').textContent='Otra cuenta y otra obra';
 assert.equal(await B.interfaceReference(document,webcrypto),before,'Work content and typed input do not change the report reference');
 document.querySelector('script').setAttribute('src','app.js?v=2');
 assert.notEqual(await B.interfaceReference(document,webcrypto),before,'A loaded code reference change is visible');
 const host=document.getElementById('host');let copied='';
 await B.mount(host,{doc:document,cryptoApi:webcrypto,nav:{userAgent:'Test Browser',clipboard:{writeText:async text=>copied=text}},guard:()=>true});
 assert.equal(host.textContent,'Versión Beta 1');
 assert.equal(copied,'');
 assert.equal(host.querySelector('button'),null);
 host.textContent='Otra vista';
 await B.mount(host,{guard:()=>false});
 assert.equal(host.textContent,'Otra vista');
 console.log('PASS beta label, no technical identifiers or clipboard, stale view guard');
})().catch(error=>{console.error(error);process.exitCode=1});
