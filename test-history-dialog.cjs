'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/index.html','utf8');
const body=html.slice(html.indexOf('async function showHistory('),html.indexOf('\nfunction showNotificationSettings('));
(async()=>{
 let listener,removals=0,opened=0,settle;
 const d={getBoundingClientRect:()=>({left:10,right:100,top:15,bottom:120}),
  addEventListener:(type,fn)=>{assert.equal(type,'click');listener=fn},remove:()=>{removals++}};
 const ctx=vm.createContext({sessionEpoch:1,eliteRequest:async()=>[],dialogForm:html=>{
  assert.match(html,/aria-label="Cerrar"/);opened++;return d;
 },statusMessage:msg=>{throw Error(msg)}});
 vm.runInContext(body,ctx);
 await ctx.showHistory('fixture');
 listener({target:{},clientX:0,clientY:0});
 listener({target:d,clientX:50,clientY:80});
 assert.equal(removals,0);
 listener({target:d,clientX:0,clientY:80});
 assert.equal(removals,1);
 ctx.eliteRequest=()=>new Promise(resolve=>{settle=resolve});
 const late=ctx.showHistory('fixture');ctx.sessionEpoch++;settle([]);await late;
 assert.equal(opened,1);
 console.log('PASS history: real handler verifies outside click, accessible close and stale-session result suppression.');
})().catch(err=>{console.error(err);process.exitCode=1});
