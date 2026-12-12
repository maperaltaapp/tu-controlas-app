const assert=require('node:assert/strict');
if(!globalThis.crypto)globalThis.crypto=require('node:crypto').webcrypto;
const V5=require('../certification-backup-v5-draft.js');
const Preview=require('../client-backup-preview.js');
const owner='11111111-1111-4111-8111-111111111111',work='22222222-2222-4222-8222-222222222222',id='33333333-3333-4333-8333-333333333333';
const keys=V5.sources.map(([key])=>key),table='tc_certification_checkpoints';
const data={format:'tu-controlas-structured-export',version:5,owner_id:owner,exported_at:'2026-12-09T08:00:00Z',tables:Object.fromEntries(keys.map(k=>[k,[]])),counts:Object.fromEntries(keys.map(k=>[k,0]))};
data.tables.elite_works=[{id:work,user_id:owner,name:'Obra ficticia'}];data.counts.elite_works=1;
data.tables[table]=[{id,user_id:owner,work_id:work,cutoff:'2026-11-24',recorded_at:'2026-11-25T10:00:00Z',revision:1,amount:'42000.00'}];data.counts[table]=1;
(async()=>{
 assert.equal(V5.check(data,owner),2);
 const built=await V5.build({userId:owner,read:async()=>structuredClone(data)});
 assert.equal(built.records,2);assert.equal(await V5.verify(JSON.parse(built.json),owner),true);
 const otherWork='44444444-4444-4444-8444-444444444444';
 const twoWorks=structuredClone(data);
 twoWorks.tables.elite_works.push({id:otherWork,user_id:owner,name:'Otra obra ficticia'});twoWorks.counts.elite_works++;
 twoWorks.tables[table].push({...data.tables[table][0],id:'55555555-5555-4555-8555-555555555555',work_id:otherWork});twoWorks.counts[table]++;
 const both=await V5.build({userId:owner,read:async()=>twoWorks});
 const file={text:async()=>both.json};
 const preview=await Preview.inspect({file,userId:owner,exportApi:V5});
 assert.deepEqual(preview.works.map(w=>w.sections),[[['Certificaciones de cierre',1]],[['Certificaciones de cierre',1]]]);
 const params={file,userId:owner,exportApi:V5,workId:work,expectedHash:preview.sha256};
 const one=JSON.parse((await Preview.buildWorkCopy(params)).json);
 assert.equal(one.restoration_supported,false);assert.equal(one.source_version,5);
 assert.deepEqual(one.tables.elite_works,data.tables.elite_works);
 assert.deepEqual(one.tables[table],data.tables[table]);assert.equal(one.counts[table],1);
 await assert.rejects(Preview.buildWorkCopy({...params,expectedHash:built.snapshot.integrity.sha256}),/Vuelve a verificar/);
 await assert.rejects(Preview.buildWorkCopy({...params,userId:otherWork}),/otra cuenta/);
 const altered=structuredClone(built.snapshot);altered.tables[table][0].amount='61000';
 await assert.rejects(V5.verify(altered,owner),/integridad/);
 for(const fields of [{amount:'-1'},{amount:null},{amount:10000000001},{cutoff:'2026-11-31'},{revision:0},{work_id:owner},{user_id:work},{token:'no permitido'}]){
  const broken=structuredClone(data);Object.assign(broken.tables[table][0],fields);
  assert.throws(()=>V5.check(broken,owner));
 }
 const duplicate=structuredClone(data);duplicate.tables[table].push({...data.tables[table][0],id:owner});duplicate.counts[table]++;
 assert.throws(()=>V5.check(duplicate,owner),/duplicada/);
 const missing=structuredClone(data);delete missing.tables[table];assert.throws(()=>V5.check(missing,owner),/Recuento/);
 console.log('PASS PROTOTIPO: la huella V5 cubre certificados y conserva el rechazo de importes, fechas, referencias y revisiones incoherentes.');
})().catch(error=>{console.error(error);process.exitCode=1});
