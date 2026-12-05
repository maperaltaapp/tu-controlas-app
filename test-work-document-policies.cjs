/* Local fixtures only. No Supabase connection or real files. */
const assert=require('node:assert/strict'),fs=require('node:fs'),{PGlite}=require('@electric-sql/pglite');
(async()=>{
 const db=new PGlite();
 try{
  await db.exec("create role authenticated;create role anon;create schema storage;create table storage.objects(id text primary key,bucket_id text not null,owner_id text not null);alter table storage.objects enable row level security;grant usage on schema storage to authenticated,anon;grant select,insert,update,delete on storage.objects to authenticated,anon;");
  await db.exec("create policy owner_objects on storage.objects to authenticated using(owner_id=current_setting('fixture.uid',true)) with check(owner_id=current_setting('fixture.uid',true));");
  await db.exec("insert into storage.objects values('legacy-A','elite-work-files','A'),('legacy-B','elite-work-files','B'),('other-A','other-bucket','A');");
  const sql=fs.readFileSync('supabase/migrations/20261205172347_work_document_references.sql','utf8');
  await db.exec(sql);await db.exec(sql);
  await db.exec("set role authenticated;set fixture.uid='A';");
  const own=await db.query("select id from storage.objects where bucket_id='elite-work-files'");
  assert.deepEqual(own.rows,[{id:'legacy-A'}],'Legacy reads retain the ownership policy');
  await assert.rejects(db.exec("insert into storage.objects values('new-A','elite-work-files','A')"),/row-level security/i);
  assert.equal((await db.query("update storage.objects set id='changed-A' where id='legacy-A' returning id")).rows.length,0,'Legacy overwrites are denied');
  await db.exec("insert into storage.objects values('new-other','other-bucket','A')");
  await assert.rejects(db.exec("update storage.objects set bucket_id='elite-work-files' where id='other-A'"),/row-level security/i);

  await db.exec("update storage.objects set id='updated-other' where id='new-other'");
  await db.exec("set fixture.uid='B';");
  assert.deepEqual((await db.query("select id from storage.objects where bucket_id='elite-work-files'")).rows,[{id:'legacy-B'}]);
  await assert.rejects(db.exec("insert into storage.objects values('new-B','elite-work-files','B')"),/row-level security/i);
  await db.exec("reset role;set role anon;");
  assert.equal((await db.query("select id from storage.objects")).rows.length,0);
  await assert.rejects(db.exec("insert into storage.objects values('anonymous','elite-work-files','A')"),/row-level security/i);
  await db.exec("reset role;");
  assert.equal((await db.query("select count(*)::int n from storage.objects where bucket_id='elite-work-files'")).rows[0].n,2,'Existing files remain unchanged');
  console.log('PASS: work uploads and replacements denied, legacy owner reads retained, other buckets unchanged, anonymous access denied.');
 }finally{await db.close()}
})().catch(error=>{console.error(error);process.exitCode=1});
