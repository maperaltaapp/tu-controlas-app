const assert=require('node:assert/strict'),fs=require('node:fs');
(async()=>{
 const {catalogFor}=await import('./connector/catalog.mjs');
 const {registerReportTools}=await import('./connector/report-tools.mjs');
 const handlers=new Map();
 const server={registerTool:(name,options,execute)=>handlers.set(name,execute)};
 assert.equal(catalogFor(server,'private'),server);
 assert.throws(()=>catalogFor(server,'other'));
 const catalog=catalogFor(server,'client');
 for(const name of ['elite_send_mail','elite_memory','elite_admin','unlisted']){
  assert.throws(()=>catalog.registerTool(name,{},()=>{}));
  assert.equal(handlers.has(name),false);
 }
 const source=fs.readFileSync('connector/index.ts','utf8');
 // Run the entry point with a local transport and a schema stub, without Deno or credentials.
 const schema=new Proxy(()=>schema,{get:()=>schema});
 const start=async profile=>{
  const registered=new Map();
  class Server{registerTool(name,options,execute){registered.set(name,execute)}}
  const attach=name=>server=>server.registerTool(name,{},()=>{});
  const env={Deno:{env:{get:()=>profile},serve:fn=>fn},z:schema,catalogFor,registerReportTools,
   registerMailTools:attach('private_mail'),registerMemoryTools:attach('private_memory'),registerCorrectionTools:attach('private_correction'),
   McpServer:Server,createMcpHandler:init=>({fetch:()=>init()}),pipeline:(_,fn)=>fn,withOAuthProtectedResource:()=>{},withSupabase:()=>{},
   EliteTools:class{listTasks(args){return {tasks:[],limit:args.limit}}}};
  const serve=require('node:vm').runInNewContext(source.replace(/^import .*$/gm,'').replace('] as const;','];'),env);
  await serve({headers:{get:()=>null}},{supabase:{}});
  return registered;
 };
 const publicTools=await start('client');
 assert.equal(publicTools.size,18);
 assert(publicTools.has('elite_create_daily_report')&&publicTools.has('elite_update_incident'));
 assert.equal((await publicTools.get('elite_list_tasks')({limit:5})).structuredContent.limit,5);
 const privateTools=await start(undefined);
 for(const name of ['private_mail','private_memory','private_correction']){
  assert(privateTools.has(name));assert(!publicTools.has(name));
 }
 await assert.rejects(start('unknown'),/desconocido/);
 console.log('PASS client catalog: 18 allowed tools, private profile unchanged, unknown profile and extra tools rejected');
})().catch(err=>{console.error(err);process.exitCode=1});
