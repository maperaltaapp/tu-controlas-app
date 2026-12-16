'use strict';
// Run with a local qa-gantt-server against the candidate checkout. No hosted writes.
// NODE_PATH=<checkout>/node_modules CHROME_BIN=<binary> RF12_URL=http://127.0.0.1:4197 node <this-file>
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const {execFileSync}=require('node:child_process');
const site=process.env.RF12_URL||'http://127.0.0.1:4197';
async function toolbar(page, search) {
 const filter=page.getByRole('button',{name:'Filtrar',exact:true});
 const exportBtn=page.getByRole('button',{name:/^Exportar(?: historial)?$/i});
 const locations=await Promise.all([search,filter,exportBtn].map(l=>l.boundingBox()));
 assert(locations.every(Boolean),'Buscar, Filtrar y Exportar están visibles');
 const centers=locations.map(x=>x.y+x.height/2);
 assert(Math.max(...centers)-Math.min(...centers)<10,'Los tres controles comparten una fila');
 const width=page.viewportSize().width;
 assert(locations.every(x=>x.x>=0&&x.x+x.width<=width+1),'La barra cabe en el ancho disponible');
 const decoration=()=>filter.evaluate(el=>({
  fill:getComputedStyle(el).backgroundColor,ink:getComputedStyle(el).color,
  chevron:getComputedStyle(el,'::after').transform,outline:getComputedStyle(el).outlineStyle,
  radius:getComputedStyle(el).borderRadius,font:getComputedStyle(el).fontSize
 }));
 const geometry=await search.evaluate(input=>{
  const bounds=input.getBoundingClientRect(),icon=input.parentElement.querySelector('svg').getBoundingClientRect();
  return {centerDelta:Math.abs((bounds.top+bounds.height/2)-(icon.top+icon.height/2)),
   startsBeforeText:icon.left>=bounds.left&&icon.right<=bounds.left+parseFloat(getComputedStyle(input).paddingInlineStart),
   radius:getComputedStyle(input).borderRadius,font:getComputedStyle(input).fontSize,
   controls:[...input.closest('.tc-journal-toolbar').querySelectorAll('button[aria-controls]')].map(button=>({
    height:button.getBoundingClientRect().height,radius:getComputedStyle(button).borderRadius,font:getComputedStyle(button).fontSize
   })),height:bounds.height};
 });
 assert(geometry.centerDelta<1&&geometry.startsBeforeText,'Lupa centrada y antes del texto');
 assert(geometry.controls.every(x=>x.height===geometry.height&&x.radius===geometry.radius&&x.font===geometry.font),'Formato común en los tres controles: '+JSON.stringify(geometry));
 assert.notEqual(await filter.getAttribute('aria-expanded'),'true');
 const closed=await decoration();
 await search.focus();await page.keyboard.press('Tab');
 assert(await filter.evaluate(el=>el===document.activeElement));
 assert.equal((await decoration()).outline,'solid');
 await page.keyboard.press('Enter');
 assert.equal(await filter.getAttribute('aria-expanded'),'true');
 const opened=await decoration();
 assert.equal(opened.fill,'rgb(24, 54, 82)');assert.equal(opened.ink,'rgb(255, 255, 255)');
 assert.notEqual(opened.chevron,'none');assert.notEqual(opened.chevron,closed.chevron);
 await page.keyboard.press('Space');
 assert.notEqual(await filter.getAttribute('aria-expanded'),'true');
 assert.equal((await decoration()).chevron,closed.chevron);
 return exportBtn;
}
async function download(page,btn,option,ext,magic,{include,exclude,rows}) {
 await btn.click();
 const action=page.getByRole('button',{name:option}).or(page.getByRole('menuitem',{name:option})).first();
 await action.waitFor();
 const [item]=await Promise.all([page.waitForEvent('download'),action.click()]);
 assert(item.suggestedFilename().endsWith(ext),item.suggestedFilename());
 const path=await item.path();
 const bytes=await fs.readFile(path);
 assert(bytes.subarray(0,magic.length).equals(magic),'Extensión y formato real deben coincidir');
 const args=ext==='.pdf'?['-layout',path,'-']:['-p',path,'xl/worksheets/sheet1.xml'];
 const extract=execFileSync(ext==='.pdf'?'pdftotext':'unzip',args,{encoding:'utf8'}).replace(/\s+/g,' ');
 assert(extract.includes(include),'El resultado filtrado debe aparecer en '+ext);
 assert(!extract.includes(exclude),'El resultado excluido no debe aparecer en '+ext);
 assert.equal(extract.split(include).length-1,rows,'Número inesperado de líneas del resultado en '+ext);
}
(async()=>{
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN,args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 for(const width of [320,390,1366]){
 const page=await browser.newPage({viewport:{width,height:850},acceptDownloads:true});
 page.setDefaultTimeout(7500);
 await page.goto(site); await page.waitForFunction(()=>window.qaState&&nativeReady);
 const fixture=await page.evaluate(async(w)=>{
  const post=async(table,data)=>(await eliteRequest('/rest/v1/'+table,{method:'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(data)}))[0];
  const work=await post('elite_works',{name:'Obra RF12 '+w});
  const company=await post('elite_contractors',{name:'Contrata RF12 '+w,kind:'subcontractor',capacity:1});
  const otherCompany=await post('elite_contractors',{name:'Auxiliar RF12 '+w,kind:'subcontractor',capacity:1});
  const report=await post('elite_daily_reports',{work_id:work.id,report_date:planningToday(),notes:'Parte objetivo RF12 '+w});
  const otherReport=await post('elite_daily_reports',{work_id:work.id,report_date:new Date(Date.parse(planningToday())-86400000).toISOString().slice(0,10),notes:'Parte fuera de filtro RF12 '+w});
  const incidence=await post('elite_incidents',{work_id:work.id,contractor_id:company.id,incident_date:planningToday(),severity:'warning',status:'open',description:'Incidencia objetivo RF12 '+w});
  const otherIncidence=await post('elite_incidents',{work_id:work.id,incident_date:planningToday(),severity:'warning',status:'open',description:'Incidencia fuera de filtro RF12 '+w});
  NATIVE_WORKS=await readAll('elite_works');CONTRACTORS=await readAll('elite_contractors');
  return {company,otherCompany,report,otherReport,incidence,otherIncidence};
 },width);
 await page.route('**/rest/v1/elite_daily_reports*',async(route)=>{
  if(route.request().method()!=='GET')return route.continue();
  const response=await route.fetch();
  if(!response.ok())return route.fulfill({response});
  const rows=await response.json();
  if(!Array.isArray(rows))return route.fulfill({response});
  const activities=['Montaje','Acabados'].map((activity_name,i)=>({activity_name,contractor_name:fixture.company.name,contractor_id:fixture.company.id,concept_name:i?'Grua':'Mano de obra',concept_unit:i?'h':'jornales',actual_quantity:2+i}));
  activities.push({activity_name:'Apoyo',contractor_name:fixture.otherCompany.name,contractor_id:fixture.otherCompany.id,concept_name:'Ayuda',concept_unit:'h',actual_quantity:1});
  for(const row of rows)if(row.id===fixture.report.id)row.activities=activities;
  return route.fulfill({response,json:rows});
 });
 const navigation=()=>page.locator('#tcNav button[data-section]').evaluateAll(els=>els.map(e=>[e.dataset.section,e.getAttribute('aria-label')]));
 const originalNav=await navigation();
 const create=page.locator('#tcCreateActions button[data-create]');
 const originalCreate=await create.allTextContents();
 await page.locator('#tcNav button[data-section=followup]').click();
 const pane=page.getByRole('navigation',{name:/Partes e incidencias/i});
 await pane.getByRole('button',{name:'Partes',exact:true}).waitFor();
 const reportSearch=page.locator('#reportSearch');
 await reportSearch.fill('Parte objetivo RF12 '+width);
 const reportRow=page.locator('[data-report-id="'+fixture.report.id+'"]');
 await reportRow.waitFor();
 assert.equal(await page.locator('[data-report-id="'+fixture.otherReport.id+'"]').count(),0);
 const reportExport=await toolbar(page,reportSearch);
 assert.equal((await reportRow.innerText()).split(fixture.company.name).length-1,1,'Empresa única junto con recursos');
 assert.match(await reportRow.innerText(),/2 jornales/);
 assert.match(await reportRow.innerText(),/3 h/);
 let fixtureNotes={include:"Parte objetivo RF12 "+width,exclude:"Parte fuera de filtro RF12 "+width,rows:3};
 await download(page,reportExport,/Excel/i,'.xlsx',Buffer.from([0x50,0x4b,0x03,0x04]),fixtureNotes);
 await download(page,reportExport,/PDF/i,'.pdf',Buffer.from('%PDF-'),fixtureNotes);
 await reportRow.click();await page.locator('#taskDialog').waitFor();
 await page.keyboard.press('Escape');
 if(await page.locator('#taskDialog').count())await page.evaluate(()=>closeTaskDialog());
 await pane.getByRole('button',{name:'Incidencias',exact:true}).click();
 const incSearch=page.locator('#incSearch');
 await incSearch.fill('Incidencia objetivo RF12 '+width);
 const incRow=page.locator('[data-incident="'+fixture.incidence.id+'"]');
 await incRow.waitFor();
 assert.equal(await page.locator('[data-incident="'+fixture.otherIncidence.id+'"]').count(),0);
 assert.equal(await page.locator('#content').getByRole('button',{name:/^\+ Incidencia$/}).count(),0);
 assert.deepEqual(await create.allTextContents(),originalCreate);
 assert.deepEqual(await navigation(),originalNav);
 const incExport=await toolbar(page,incSearch);
 const cells=incRow.locator('td'); assert.match(await cells.last().innerText(),/Abierta/i);
 fixtureNotes={include:"Incidencia objetivo RF12 "+width,exclude:"Incidencia fuera de filtro RF12 "+width,rows:1};
 await download(page,incExport,/Excel/i,'.xlsx',Buffer.from([0x50,0x4b,0x03,0x04]),fixtureNotes);
 await download(page,incExport,/PDF/i,'.pdf',Buffer.from('%PDF-'),fixtureNotes);
 await incRow.click();await page.locator('#taskDialog').waitFor();
 await page.close();
 console.log('PASS RF-12:',width);
 }
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
