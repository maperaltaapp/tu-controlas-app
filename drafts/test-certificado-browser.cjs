/* Real browser + local PostgreSQL only. No account credentials or customer data. */
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),{spawn,spawnSync}=require('node:child_process'),{chromium}=require('playwright');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'tc-certification-')),port=Number(process.env.TC_GANTT_QA_PORT)||4273;
 const root=path.join(__dirname,'..');
 const prepared=spawnSync(process.execPath,['qa-gantt-prepare.cjs'],{cwd:root,encoding:'utf8'});assert.equal(prepared.status,0,prepared.stderr);
 const executablePath=process.env.CHROME_BIN||['google-chrome','chromium','chromium-browser'].find(cmd=>spawnSync(cmd,['--version'],{encoding:'utf8'}).status===0);assert(executablePath,'Chromium is required');
 const server=spawn(process.execPath,['qa-gantt-server.cjs'],{cwd:root,env:{...process.env,PORT:String(port),TC_GANTT_QA_DATA:path.join(dir,'data')}});let serverError='';server.stderr.on('data',d=>serverError+=d);
 let browser;
 try{
  await new Promise((resolve,reject)=>{const timeout=setTimeout(()=>reject(Error('QA server timeout: '+serverError)),30000);server.stdout.on('data',d=>{if(d.toString().includes('QA database ready')){clearTimeout(timeout);resolve()}});server.on('exit',code=>{clearTimeout(timeout);reject(Error('QA server '+code+': '+serverError))})});
  browser=await chromium.launch({executablePath,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu',...(process.env.CI?[]:['--no-zygote','--single-process'])],headless:true});
  const certPage=await browser.newPage({viewport:{width:390,height:900},locale:'es-ES',timezoneId:'Europe/Madrid'});
  const errors=[];certPage.on('pageerror',e=>errors.push(e.message));
  try{
   await certPage.goto('http://127.0.0.1:'+port);
   assert.equal(await certPage.evaluate(()=>window.TC_CERTIFICATION_DRAFT),true,'The release bundle must activate certification without test injection');
   await certPage.waitForFunction(()=>window.qaState&&qaState().plans>0);
   const fixture=await certPage.evaluate(()=>({work:NATIVE_WORKS.find(row=>!row.archived_at).id,owner:session.user.id}));
   const oldCut='2026-11-24',newCut='2026-12-01',rows=[],lookups=[],writes=[];
   let available=true,backupFixtures=null,restoredDraft=0;
   certPage.on('dialog',dialog=>dialog.type()==='prompt'?dialog.accept('RESTAURAR'):dialog.accept());
   const sheet={id:'certification-cut-prototype',as_of:oldCut,created_at:'2026-11-24T14:00:00Z',snapshot_type:'worksheet',worksheet_meta:{
    total:null,actual_cost:null,remaining_cost:null,totals:{offer:null,initial:null,updated:null},
    input:{actual_mode:'manual',manual_actual:null,includes_indirect:{offer:false,initial:false,updated:false},rows:[]}
   }};
   await certPage.route(url=>url.pathname.startsWith('/rest/v1/'),async route=>{
    const req=route.request(),url=new URL(req.url()),name=url.pathname.split('/').at(-1);
    if(name==='tc_cost_forecast_snapshots'&&url.searchParams.get('work_id')==='eq.'+fixture.work)return route.fulfill({json:[sheet]});
    if(name==='tc_certification_features')return route.fulfill({json:available?{certification_checkpoint:1,backup_version:5,certification_write:true}:{}});
    if(name==='tc_export_owner_v5')return route.fulfill({json:backupFixtures});
    if(name==='tc_restore_empty_owner_v5'){
     const archive=req.postDataJSON().archive;assert.equal(archive.version,5);
     assert.deepEqual(archive.tables.tc_certification_checkpoints,rows);restoredDraft++;
     return route.fulfill({json:{restored:true,records:2,tables:24,owner_id:fixture.owner}});
    }
    if(url.searchParams.get('select')==='user_id'&&url.searchParams.get('limit')==='1'&&url.searchParams.get('user_id')==='eq.'+fixture.owner)return route.fulfill({json:[]});

    if(name==='tc_certified_at_cut'){
     const p=req.postDataJSON();assert.equal(p.target_work,fixture.work);lookups.push(p.target_cutoff);
     const known=rows.filter(r=>r.cutoff<=p.target_cutoff).sort((a,b)=>b.cutoff.localeCompare(a.cutoff)||b.revision-a.revision);
     return route.fulfill({json:known[0]?.amount??42000});
    }
    if(name==='tc_certification_checkpoints')return route.fulfill({json:rows.slice(-1)});
    if(name==='tc_record_certification_checkpoint'){
     const p=req.postDataJSON();writes.push(p);
     const saved={work_id:fixture.work,user_id:fixture.owner,id:p.request_id,cutoff:p.target_cutoff,amount:p.total,revision:p.expected_revision+1,recorded_at:'2026-12-09T08:00:00Z'};
     rows.push(saved);return route.fulfill({json:saved});
    }
    return route.continue();
   });
   const open=()=>certPage.evaluate(work=>tcOpenEconomy(work),fixture.work);
   const summaryAmount=certPage.locator('.ec-metric').filter({hasText:'Certificado acumulado'}).locator('strong');
   const editor=async()=>{await certPage.locator('#ecEntryToggle').click();await certPage.locator('#ecContractValues').click();};
   await open();await summaryAmount.filter({hasText:/42\.000/}).waitFor();assert.equal(lookups.at(-1),oldCut);
   await editor();
   const cut=certPage.locator('[data-cert-date]'),amount=certPage.locator('[data-cert-amount]'),save=certPage.locator('[data-cert-save]'),status=certPage.locator('[data-cert-status]');
   assert.equal(await certPage.locator('[data-cost-kind="certified"]').count(),0,'The old editor is not offered under the draft flag');
   await certPage.waitForFunction(()=>!document.querySelector('[data-cert-save]').disabled);
   assert.equal(await cut.inputValue(),oldCut);assert.equal(await amount.inputValue(),'42000');
   await cut.fill(newCut);await cut.dispatchEvent('change');
   await certPage.waitForFunction(()=>!document.querySelector('[data-cert-save]').disabled);
   await amount.fill('61000');await save.click();
   await status.filter({hasText:'Certificación guardada.'}).waitFor();
   assert.equal(writes.length,1);assert.equal(writes[0].target_cutoff,newCut);
   await certPage.locator('#ecEntryToggle').click();
   await summaryAmount.filter({hasText:/42\.000/}).waitFor();
   assert.equal(lookups.at(-1),oldCut,'The summary follows the worksheet cut, not the most recently edited date');
   await editor();await cut.fill(newCut);await cut.dispatchEvent('change');
   await certPage.waitForFunction(()=>!document.querySelector('[data-cert-save]').disabled);
   assert.equal(await amount.inputValue(),'61000');
   available=false;await open();await certPage.getByText('No se pudo consultar la certificación.',{exact:true}).waitFor();
   assert.equal(await summaryAmount.innerText(),'Sin datos');
   await editor();await status.filter({hasText:'No se pudo consultar la certificación.'}).waitFor();assert(await save.isDisabled());
   assert.equal(writes.length,1,'Without the V5 capability, editing is unavailable.');
   available=true;
   const sources=require('../certification-backup-v5-draft.js').sources.map(([name])=>name);
   const tables=Object.fromEntries(sources.map(name=>[name,[]]));
   tables.elite_works=[{id:fixture.work,user_id:fixture.owner,name:'Copia certificación QA'}];
   tables.tc_certification_checkpoints=rows;
   backupFixtures={format:'tu-controlas-structured-export',version:5,owner_id:fixture.owner,exported_at:'2026-12-09T08:00:00Z',tables,counts:Object.fromEntries(sources.map(n=>[n,tables[n].length]))};
   await certPage.evaluate(()=>{localStorage.setItem(TCAuth.storageKey,JSON.stringify(session));openSettings();});
   const downloaded=certPage.waitForEvent('download');
   await certPage.getByRole('button',{name:'Guardar copia',exact:true}).click();
   const download=await downloaded,copy=path.join(dir,download.suggestedFilename());
   await download.saveAs(copy);const bytes=JSON.parse(fs.readFileSync(copy,'utf8'));
   assert.equal(bytes.version,5);assert.deepEqual(bytes.tables.tc_certification_checkpoints,rows);
   const selectFile=async(name,message)=>{
    const chooser=certPage.waitForEvent('filechooser');
    await certPage.getByRole('button',{name,exact:true}).click();
    await (await chooser).setFiles(copy);
    await certPage.waitForFunction(value=>document.querySelector('#sync')?.textContent.includes(value),message);
   };
   await selectFile('Recuperar copia','Huella SHA-256 correcta');
   await certPage.getByRole('combobox',{name:'Ver obra en la copia',exact:true}).selectOption({label:'Copia certificación QA'});
   await certPage.getByText('Certificaciones por fecha: 1. No se ha restaurado ningún dato.',{exact:true}).waitFor();
   const workDownload=certPage.waitForEvent('download');
   await certPage.getByRole('button',{name:'Descargar datos de esta obra',exact:true}).click();
   const workFile=await workDownload;
   const workFilePath=path.join(dir,workFile.suggestedFilename());
   await workFile.saveAs(workFilePath);
   const one=JSON.parse(fs.readFileSync(workFilePath,'utf8'));
   assert.equal(one.restoration_supported,false);assert.equal(one.source_version,5);
   assert.deepEqual(one.tables.tc_certification_checkpoints,rows);
   assert.equal(restoredDraft,0);
   await certPage.getByRole('button',{name:'Recuperar todos mis datos',exact:true}).click();
   await certPage.waitForFunction(()=>document.querySelector('#sync')?.textContent.includes('Recuperación confirmada: 2 registros de 24 tablas'));
   assert.equal(restoredDraft,1);

   assert.deepEqual(errors,[]);
   console.log('PASS certification draft in browser: explicit date, no old editor, correct summary cutoff, and fail closed without V5.');
  }finally{await certPage.close()}

 }finally{if(browser)await browser.close();server.kill()}
})().catch(error=>{console.error(error);process.exit(1)});
