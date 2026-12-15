const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const listeners=new Map(),shown=[],navigation=[];
const home='https://maperaltaapp.github.io/tu-controlas-app/';
let clients=[];
const self={
  registration:{
    scope:home,
    showNotification:async(title,options)=>{shown.push({title,options});}
  },
  clients:{
    claim:async()=>{},
    matchAll:async()=>clients,
    openWindow:async url=>{navigation.push({type:'open',url});return{url}}
  },
  skipWaiting(){},
  addEventListener:(name,callback)=>listeners.set(name,callback)
};
vm.runInNewContext(fs.readFileSync(__dirname+'/sw.js','utf8'),{self,URL});
assert.ok(listeners.has('push')&&listeners.has('notificationclick'),'Worker must handle push and notification click');

async function push(payload){
 let pending;
 listeners.get('push')({
  data:{json:()=>payload},
  waitUntil:value=>{pending=Promise.resolve(value)}
 });
 await pending;
 return shown.at(-1);
}
(async()=>{
 const confidential={title:'Cliente A: obra confidencial',body:'Tarea privada de A',url:'https://malicious.invalid/steal?token=secret-fixture',tag:'task-123'};
 const notification=await push(confidential);
 assert.equal(notification.title,'TU CONTROLAS');
 assert.match(notification.options.body,/aviso pendiente/);
 assert.ok(!JSON.stringify(notification).includes('confidencial'));
 assert.ok(!JSON.stringify(notification).includes('Tarea privada'));
 assert.ok(!JSON.stringify(notification).includes('malicious.invalid'));
 assert.equal(notification.options.data.url,home);
 assert.equal(notification.options.tag,'task-123','Safe internal tag is kept so reminders do not collapse');

 const malformed=await push({title:{unexpected:true},body:'PRIVADO',tag:'<img onerror=alert(1)>'});
 assert.equal(malformed.title,'TU CONTROLAS');
 assert.equal(malformed.options.tag,'tc-reminder');
 assert.equal(malformed.options.data.url,home);
 assert.ok(!JSON.stringify(malformed).includes('PRIVADO'));

 let closed=false,pending;
 clients=[];
 listeners.get('notificationclick')({
  notification:{data:{url:'https://malicious.invalid/steal'},close:()=>closed=true},
  waitUntil:value=>{pending=Promise.resolve(value)}
 });
 await pending;
 assert.equal(closed,true);
 assert.deepEqual(navigation.at(-1),{type:'open',url:home});

 let focused=false;
 clients=[{url:home+'?task=private-task-id',navigate:async url=>{navigation.push({type:'navigate',url})},focus:async()=>{focused=true}}];
 listeners.get('notificationclick')({
  notification:{data:{url:home+'?task=someone-elses-task'},close(){}},
  waitUntil:value=>{pending=Promise.resolve(value)}
 });
 await pending;
 assert.equal(focused,true);
 assert.deepEqual(navigation.at(-1),{type:'navigate',url:home},'A push must not deep-link a possibly different customer session');
 const html=fs.readFileSync(__dirname+'/index.html','utf8');
 const start=html.indexOf('function vapidBytes('),end=html.indexOf('async function testPush()',start);
 const controls={enablePush:{},pushStatus:{},testLocalPush:{}};
 let remoteWrites=0,localNotices=0;
 const registration={
  scope:home,active:{},
  pushManager:{
   getSubscription:async()=>null,
   subscribe:async()=>{throw Error('Registration failed - push service error')}
  },
  showNotification:async()=>{localNotices++}
 };
 const publicKey=Buffer.concat([Buffer.from([4]),Buffer.alloc(64)]).toString('base64url');
 const page=vm.createContext({
  $:id=>controls[id],sessionEpoch:1,pushSupport:()=>true,atob,
  setTimeout:fn=>setTimeout(fn,5),clearTimeout,
  Notification:{permission:'granted',requestPermission:async()=>'granted'},
  navigator:{serviceWorker:{register:async()=>registration,ready:Promise.resolve(registration)}},
  eliteRequest:async(_url,options)=>{if(options)remoteWrites++;return {ready:true,publicKey}},
  pushMessage:message=>{controls.pushStatus.textContent=message}
 });
 vm.runInContext(html.slice(start,end),page);
 await page.enablePush();
 assert.match(controls.pushStatus.textContent,/servicio push del navegador rechazó/);
 assert.equal(remoteWrites,0);
 assert.equal(controls.enablePush.disabled,false);
 await page.testLocalPush();
 assert.equal(localNotices,1);
 assert.equal(remoteWrites,0);
 assert.match(controls.pushStatus.textContent,/Aviso local mostrado/);
 page.navigator.serviceWorker.ready=new Promise(()=>{});
 await page.enablePush();
 assert.match(controls.pushStatus.textContent,/componente de avisos/);
 assert.equal(controls.enablePush.disabled,false);
 await page.testLocalPush();
 assert.match(controls.pushStatus.textContent,/tardó demasiado/);
 assert.equal(controls.testLocalPush.disabled,false);
 const beginDisable=html.indexOf('async function unsubscribeOwn(');
 const endDisable=html.indexOf('async function logoutElite()',beginDisable);
 const stop=vm.createContext({$:key=>controls[key],sessionEpoch:1,pushSupport:()=>true});
 let resolveSub,resolveDelete,deletes=0,stops=0,refreshes=0;
 const sub={endpoint:'https://example.invalid/synthetic-device',unsubscribe:async()=>{stops++}};
 stop.currentSubscription=()=>new Promise(resolve=>{resolveSub=resolve});
 stop.eliteRequest=()=>{deletes++;return Promise.resolve()};
 stop.refreshPushStatus=async()=>{refreshes++};
 stop.pushMessage=msg=>{throw Error(msg)};
 vm.runInContext(html.slice(beginDisable,endDisable),stop);
 const stale=stop.disablePush();stop.sessionEpoch++;resolveSub(sub);await stale;
 assert.deepEqual([deletes,stops,refreshes],[0,0,0]);
 stop.currentSubscription=async()=>sub;
 await stop.disablePush();
 assert.deepEqual([deletes,stops,refreshes],[1,1,1]);
 let started;const began=new Promise(resolve=>{started=resolve});
 stop.eliteRequest=()=>{deletes++;return new Promise(resolve=>{resolveDelete=resolve;started()})};
 const inFlight=stop.disablePush();await began;stop.sessionEpoch++;resolveDelete();await inFlight;
 assert.deepEqual([deletes,stops,refreshes],[2,1,1]);
 console.log('PASS: private lock-screen content, unsafe tag and URL rejection, neutral same-origin navigation, shared-device safety.');
})().catch(e=>{console.error(e);process.exitCode=1});
