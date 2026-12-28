// Run with node scripts/check-board-versions.mjs. Use a disposable Chromium
// profile so this exercises real IDB transactions, blob cloning and Web Crypto.
import {build} from "esbuild";
import {chromium} from "playwright-core";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const source=await build({
  stdin:{contents:`
    export {boardVersions} from "./platform/board-versions.ts";
    export {androidLibrary} from "./platform/android-boards.ts";
    export {WorkspaceRecovery} from "./platform/workspace-recovery.ts";
    export {AssetVault} from "./features/image-assets.ts";
    export {readValidatedProjectInput} from "./platform/project-archive.ts";
    export {mixed} from "./tests/fixtures/mixed.ts";
  `,resolveDir:fileURLToPath(new URL("../",import.meta.url))},
  bundle:true,platform:"browser",format:"iife",globalName:"api",write:false,
});
const browser=await chromium.launch({channel:"chrome",headless:true});
try{
  const context=await browser.newContext();
  const page=await context.newPage();
  const errors=[];
  page.on("pageerror",error=>errors.push(String(error)));
  await context.route("https://localhost/**",route=>route.fulfill({contentType:"text/html",body:"<!doctype html>"}));
  await page.goto("https://localhost/");
  await page.addScriptTag({content:source.outputFiles[0].text});
  await page.evaluate(async()=>{
    const {boardVersions,androidLibrary,WorkspaceRecovery,AssetVault,readValidatedProjectInput,mixed}=window.api;
    function check(value,message){if(!value)throw new Error(message);}
    async function rejected(action,name){
      try{await action();}catch(error){if(!name||error.name===name)return;throw error;}
      throw new Error("Expected rejection");
    }
    const camera={offset:{x:0,y:0},zoom:1},vault=new AssetVault();
    const frame=title=>({doc:{...mixed,assets:{},objects:{note:mixed.objects.note},order:["note"]},vault,camera,names:{title}});
    const source={key:"A",title:"A"};
    let enabled=true,warning;
    const options={enabled:()=>enabled,failed:e=>{warning=e;},identify:f=>f.names.title==="excluded"?undefined:
      {key:f.androidBoardId??"workspace",title:f.names.title}};
    const versions=boardVersions(indexedDB,options);
    const disabled=boardVersions(indexedDB);
    const dbName="mg-canvas-board-versions";
    await disabled.save(source,frame("off"));
    check(!disabled.prepare(frame("off"))&&!versions.prepare(frame("excluded")),"unexpected capture");
    let committed;
    const late=versions.prepare(frame("late"),key=>{committed=key;});
    enabled=false;
    late();
    await new Promise(resolve=>setTimeout(resolve,0));
    check(!committed&&!(await indexedDB.databases()).some(db=>db.name===dbName),"created history without consent");
    enabled=true;
    await rejected(()=>versions.save(source,new Blob(["bad"])));
    await rejected(()=>versions.save(source,new Blob([Uint8Array.of(0x89,0x4d,0x47,0x43,0x45,13,10,26)])));
    const second=boardVersions(indexedDB,options);
    await Promise.all(Array.from({length:12},(_,i)=>(i%2?versions:second).save(source,frame("v"+i))));
    await versions.save({key:"B",title:"B"},frame("vB"));
    const load=async row=>readValidatedProjectInput(await versions.read(row.id));
    const list=()=>versions.list(source.key);
    const rows=await list();
    check(rows.length===10&&(await versions.list()).length===11,"per-board bound");
    check((await load(rows[0])).title==="v11"&&(await load(rows.at(-1))).title==="v2","wrong rotation order");
    await versions.save(source,frame("v11"));
    check((await list())[0].id===rows[0].id,"duplicate caused rotation");
    const original=await versions.read(rows[0].id);
    const torn=new Uint8Array(await original.arrayBuffer());
    const header=new DataView(torn.buffer);
    let found=false;
    for(let i=0;i+40<torn.length;i++){
      if(header.getUint32(i,true)!==0x04034b50)continue;
      const n=header.getUint16(i+26,true),extra=header.getUint16(i+28,true);
      if(new TextDecoder().decode(torn.subarray(i+30,i+30+n))==="board.json"){
        torn[i+30+n+extra]^=1;
        found=true;
        break;
      }
    }
    check(found&&(await readValidatedProjectInput(torn)).recoveredVersion!==undefined,"fallback fixture");
    const damaged=new Blob([torn]);
    await rejected(()=>versions.save(source,damaged));
    await new Promise((resolve,reject)=>{
      const req=indexedDB.open(dbName);
      req.onsuccess=()=>{
        const db=req.result,tx=db.transaction("versions","readwrite");
        tx.objectStore("versions").put({...rows[0],data:damaged});
        tx.oncomplete=()=>{db.close();resolve();};
        tx.onabort=()=>reject(tx.error);
      };
    });
    await rejected(()=>versions.read(rows[0].id));
    check((await readValidatedProjectInput(await versions.read(rows[0].id,true))).title==="v11","manual fallback");
    await versions.save(source,frame("v12"));
    await versions.save(source,frame("v13"));
    const valid=await Promise.allSettled((await list()).map(load));
    check(valid.length===11&&valid.filter(v=>v.status==="fulfilled").length===10,"damaged row displaced good bytes");

    const add=IDBObjectStore.prototype.add;
    IDBObjectStore.prototype.add=function(...args){
      if(this.name==="versions")throw new DOMException("full","QuotaExceededError");
      return add.apply(this,args);
    };
    await rejected(()=>versions.save(source,frame("v14")),"QuotaExceededError");
    versions.prepare(frame("no-room"),key=>{committed=key;})();
    await versions.list();
    check(!committed,"failed version moved the recovery locator");
    check((await load((await list())[0])).title==="v13","quota evicted a useful copy");
    const library=await androidLibrary(indexedDB,versions);
    const item={id:"local",title:"local",time:Date.now()};
    await library.save(item,frame("first"));
    await versions.list();
    check(warning?.name==="QuotaExceededError"&&(await library.read(item.id)).head.names.title==="first","primary receipt");
    IDBObjectStore.prototype.add=add;
    await library.save(item,frame("second"));
    await library.restore(item.id,item.time,{id:"recovered",title:"restored",time:Date.now()});
    await rejected(()=>library.restore(item.id,item.time+1,{id:"stale",title:"stale",time:Date.now()}));
    await library.remove(item.id);
    library.close();
    const local=await versions.list(item.id);
    check(local.length===1&&(await load(local[0])).title==="second","independent local recovery");
    const restored=await versions.list("recovered");
    check(restored.length===1&&(await load(restored[0])).title==="restored"&&!(await versions.list("stale")).length,
      "only successful independent restore is recorded");

    for(const matched of [false,true]){
      const recovery=new WorkspaceRecovery("a",localStorage,()=>frame("edit"),()=>{},()=>false,versions);
      await recovery.prepare(Promise.resolve({read:async()=>undefined,write:async()=>matched}));
      recovery.activate(false);
      recovery.changed();
      recovery.flush();
      await new Promise(resolve=>setTimeout(resolve,0));
      const saved=await versions.list("workspace");
      check(saved.length===Number(matched),"unconfirmed workspace entered history");
      check(localStorage.getItem("mg-canvas:workspace-version:a")===(matched?"workspace":null),"wrong recovery locator");
      if(matched)check((await load(saved[0])).title==="edit","workspace reopen");
      recovery.dispose();
    }
  });
  // Independent renderer contexts do not share the in-memory save queue.
  const peer=await context.newPage();
  peer.on("pageerror",error=>errors.push(String(error)));
  await peer.goto("https://localhost/");
  await peer.addScriptTag({content:source.outputFiles[0].text});
  await Promise.all([page,peer].map((tab,i)=>tab.evaluate(async writer=>{
    const {boardVersions,AssetVault,mixed}=window.api;
    const versions=boardVersions(indexedDB,{enabled:()=>true});
    const doc={...mixed,assets:{},objects:{},order:[]},vault=new AssetVault();
    for(let j=0;j<7;j++)await versions.save({key:"parallel",title:"same path"},{doc,vault,names:{title:writer+"-"+j}});
  },i)));
  assert(await peer.evaluate(async()=>{
    const versions=window.api.boardVersions(indexedDB);
    const rows=await versions.list("parallel");
    for(const row of rows)await versions.read(row.id);
    return rows.length===10&&rows.every((row,i)=>!i||row.time<rows[i-1].time)&&new Set(rows.map(row=>row.hash)).size===10;
  }));
  assert.deepEqual(errors,[]);
  console.log("Version storage passed: opt-in, validation, rotation, manual ZIP fallback, quota, Android deletion, workspace receipts and concurrent tabs");
}finally{await browser.close();}
