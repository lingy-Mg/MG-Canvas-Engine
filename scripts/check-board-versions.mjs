// Run with node scripts/check-board-versions.mjs. Use a disposable Chromium
// profile so this exercises real IDB transactions, blob cloning and Web Crypto.
import {build} from "esbuild";
import {chromium} from "playwright-core";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";

const codec=await build({entryPoints:["platform/project-worker.ts"],bundle:true,platform:"browser",
  format:"iife",minify:true,write:false});
const source=await build({
  define:{__PROJECT_WORKER_SOURCE__:JSON.stringify(codec.outputFiles[0].text)},
  stdin:{contents:`
    export {encodeVersion,verifyVersion,archiveForOpen} from "./app/project-transfer.ts";
    export {createHistory} from "./core/history.ts";
    export {boardVersions} from "./platform/board-versions.ts";
    export {androidLibrary} from "./platform/android-boards.ts";
    export {WorkspaceRecovery} from "./platform/workspace-recovery.ts";
    export {AssetVault} from "./features/image-assets.ts";
    export {readValidatedProjectInput,writeProjectArchive} from "./platform/project-archive.ts";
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
    const {AssetVault,mixed,createHistory,readValidatedProjectInput,writeProjectArchive,encodeVersion,verifyVersion,archiveForOpen}=window.api;
    const meta={id:"a",mime:"application/octet-stream",byteLength:1024*1024+1};
    const bytes=new Uint8Array(meta.byteLength);
    bytes[bytes.length-1]=73;
    const vault=new AssetVault([{meta,bytes}]),names={title:"snapshot"};
    const frame=prefix=>{
      const objects={file:{kind:"attachment",id:"file",name:"file.bin",assetId:"a",at:{x:0,y:0},width:100,height:50,rotation:0}};
      for(let i=0;i<2048;i++)objects[prefix+i]={...mixed.objects.note,id:prefix+i,text:prefix+i};
      return {doc:createHistory({...mixed,objects,order:Object.keys(objects),assets:{a:meta}}).doc,vault,names};
    };
    const a=frame("first"),b=frame("second"),capture=vault.captureSnapshot(a.doc);
    const post=Worker.prototype.postMessage,codecs=new Set(),jobs=[];
    Worker.prototype.postMessage=function(message,...rest){
      if(message.kind==="write-start"||message.kind==="verify"){codecs.add(this);jobs.push(message.encoding??message.kind);}
      return post.call(this,message,...rest);
    };
    try{
      const first=await encodeVersion(a,capture);
      if(!await verifyVersion(first))throw Error("fresh worker version rejected");
      const second=await encodeVersion(b,capture);
      if(codecs.size!==1||jobs.join()!=="version,verify,version")throw Error("expected one warm version worker");
      const saved=await readValidatedProjectInput(second);
      if(saved.document.objects.first0||!saved.document.objects.second0)throw Error("mixed worker batches");
      const original=await second.bytes();
      const direct=await writeProjectArchive(b.doc,capture(),names);
      if(direct.size!==second.size||!(await direct.bytes()).every((byte,i)=>byte===original[i]))throw Error("unstable version");
      const copy=await archiveForOpen(saved,names,new AbortController().signal);
      if(saved.assets[0].bytes.at(-1)!==73||!await verifyVersion(copy))throw Error("original detached");
      const buffer=new DataView(original.buffer);
      let damaged=false;
      for(let i=0;i+40<original.length;i++){
        if(buffer.getUint32(i,true)!==0x04034b50)continue;
        const n=buffer.getUint16(i+26,true);
        if(new TextDecoder().decode(original.subarray(i+30,i+30+n))!=="board.json")continue;
        original[i+30+n+buffer.getUint16(i+28,true)]^=1;
        damaged=true;break;
      }
      if(!damaged||await verifyVersion(new Blob([original])))throw Error("mirror accepted as an intact primary");
    }finally{Worker.prototype.postMessage=post;}
  });
  // Optional timing of a full history with real ZIPs and IDB-backed Blobs.
  // Keep hardware-dependent timings out of the correctness assertions.
  const benchmark=()=>page.evaluate(async()=>{
    const {boardVersions,writeProjectArchive,mixed,AssetVault}=window.api;
    const versions=boardVersions(indexedDB,{enabled:()=>true});
    const originalDigest=SubtleCrypto.prototype.digest,transaction=IDBDatabase.prototype.transaction;
    let calls,hashed,transactions;
    SubtleCrypto.prototype.digest=function(algorithm,bytes){
      calls++;hashed+=bytes.byteLength;
      return originalDigest.call(this,algorithm,bytes);
    };
    IDBDatabase.prototype.transaction=function(...args){
      transactions++;return transaction.apply(this,args);
    };
    try{
      const results=[];
      for(const size of [0,256*1024,4*1024*1024]){
        const source={key:"timing-"+size,title:"timing"};
        const objects={},assets={},bytes=new Map(),vault=new AssetVault();
        if(size){
          objects.file={kind:"attachment",id:"file",name:"file.bin",assetId:"a",at:{x:0,y:0},width:100,height:50,rotation:0};
          assets.a={id:"a",mime:"application/octet-stream",byteLength:size};
          bytes.set("a",new Uint8Array(size));
        }else for(let i=0;i<1024;i++)objects["n"+i]={...mixed.objects.note,id:"n"+i,text:"row "+i};
        const doc={...mixed,assets,objects,order:Object.keys(objects)};
        const samples=[];
        for(let i=0;i<23;i++){
          const names={title:"revision-"+i};
          const input=size?await writeProjectArchive(doc,bytes,names):{doc,names,vault};
          calls=0;hashed=0;transactions=0;
          const start=performance.now();
          await versions.save(source,input);
          if(i>=10)samples.push({ms:performance.now()-start,calls,hashed,transactions});
        }
        const rows=await versions.list(source.key);
        if(rows.length!==10)throw new Error("invalid benchmark history");
        const times=samples.map(t=>t.ms).sort((a,b)=>a-b);
        const {calls:digests,hashed:hashBytes,transactions:tx}=samples.at(-1);
        results.push({size,median:times[6],p90:times[11],digests,hashBytes,tx});
      }
      return results;
    }finally{
      SubtleCrypto.prototype.digest=originalDigest;IDBDatabase.prototype.transaction=transaction;
    }
  });
  await page.evaluate(async()=>{
    const {boardVersions,androidLibrary,WorkspaceRecovery,AssetVault,readValidatedProjectInput,writeProjectArchive,mixed}=window.api;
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
    await versions.save(source,original);
    const repaired=await list();
    check(repaired[0].id!==rows[0].id&&(await load(repaired[0])).title==="v11"&&repaired.some(row=>row.id===rows[0].id),
      "metadata match hid damaged duplicate");
    await versions.save(source,frame("v12"));
    await versions.save(source,frame("v13"));
    const valid=await Promise.allSettled((await list()).map(load));
    check(valid.length===11&&valid.filter(v=>v.status==="fulfilled").length===10,"damaged row displaced good bytes");

    const add=IDBObjectStore.prototype.add;
    const prior=await list();
    IDBObjectStore.prototype.add=function(row,...args){
      if(this.name==="versions"&&row.key===source.key){
        // Same metadata and size, one changed byte in durable storage.
        row={...row,data:new Blob([row.data.slice(0,-1),Uint8Array.of(0xff)])};
      }
      return add.call(this,row,...args);
    };
    try{await rejected(()=>versions.save(source,frame("readback")));}
    finally{IDBObjectStore.prototype.add=add;}
    const failed=await list();
    check(failed.length===prior.length+1&&prior.every(row=>failed.some(item=>item.id===row.id)),
      "unverified write retired an older version");
    await rejected(()=>versions.read(failed[0].id));
    await versions.save(source,frame("v13"));
    check((await load((await list())[0])).title==="v13","unable to resume after a bad durable receipt");

    // The editor can provide worker-backed encode/decode, but must pin the
    // original bytes at prepare time and validate both source and readback.
    const isolated={key:"pinned",title:"pinned"};
    const pinnedMeta={id:"a",mime:"application/octet-stream",byteLength:3};
    const frozen={...frame("pinned"),androidBoardId:isolated.key,
      vault:new AssetVault([{meta:pinnedMeta,bytes:Uint8Array.of(2,4,6)}])};
    frozen.doc={...frozen.doc,assets:{a:pinnedMeta},objects:{attachment:{kind:"attachment",id:"attachment",assetId:"a",
      name:"a.bin",at:{x:0,y:0},width:100,height:50,rotation:0}},order:["attachment"]};
    let encoded=0,savedKey;
    const validated=[];
    const worker=boardVersions(indexedDB,{...options,
      encode:async(input,capture)=>{
        encoded++;
        return writeProjectArchive(input.doc,capture(),input.names);
      },
      decode:async blob=>{
        const project=await readValidatedProjectInput(blob);
        validated.push(blob);
        return project.recoveredVersion===undefined;
      }});
    const ready=worker.prepare(frozen,key=>{savedKey=key;});
    frozen.vault.retain(new Set());
    frozen.doc=frame("other").doc;
    check(!encoded,"worker encoded before a primary receipt");
    ready();
    const pinned=await worker.list(isolated.key);
    check(encoded===1&&validated.length===2&&validated[0]!==validated[1]&&savedKey===isolated.key,
      "each durable snapshot must pass an independent decode");
    check(String((await load(pinned[0])).assets[0].bytes)==="2,4,6","lost pinned bytes");
    await worker.save(isolated,validated[0]);
    check(encoded===1&&(await worker.list(isolated.key)).length===1,"already encoded blob was repacked");
    const retained=await list();
    let reads=0;
    const invalidReceipt=boardVersions(indexedDB,{...options,decode:async()=>++reads===1});
    await rejected(()=>invalidReceipt.save(source,frame("post-commit-validation")));
    const remaining=await list();
    check(reads===2&&retained.every(row=>remaining.some(item=>item.id===row.id)),
      "failed post-commit decode retired older versions");
    await versions.save(source,frame("v13"));
    const switching=boardVersions(indexedDB,{...options,decode:async()=>{enabled=false;return true;}});
    await switching.save({key:"withdrawn",title:"withdrawn"},original);
    check(!(await switching.list("withdrawn")).length,"disabled while encoding still wrote a version");
    enabled=true;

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

    async function checkAndroidAssets(){
      // An eligible nonempty checkpoint rotates only when the content changes.
      // Keep the document and byte length identical while changing a single byte.
      const boards=await androidLibrary(indexedDB),id="assets",bytes=new Uint8Array(4099);
      const meta={id:"a",mime:"application/octet-stream",byteLength:bytes.length};
      const file={kind:"attachment",id:"file",name:"file.bin",assetId:"a",at:{x:0,y:0},width:100,height:50,rotation:0};
      const draft={target:{kind:"text",id:"note"},value:"draft",start:0,end:1};
      const saveBoard=(n,text="one",draft=undefined)=>boards.save({id,title:id,time:n*1_000_000},{
        doc:{...mixed,assets:{a:meta},objects:{file,note:{...mixed.objects.note,text}},order:["file","note"]},
        camera,draft,vault:new AssetVault([{meta,bytes}]),
      });
      await saveBoard(1);
      check(await saveBoard(2)===1_000_000,"equal bytes displaced a checkpoint");
      bytes[1025]=1;
      check(await saveBoard(3)===3_000_000,"changed attachment word lost");
      bytes[4098]=2;
      check(await saveBoard(4)===4_000_000,"last attachment byte lost");
      check(await saveBoard(5,"two")===5_000_000,"document edit missed");
      check(await saveBoard(6,"two",draft)===6_000_000,"draft edit missed");
      check(await saveBoard(7,"two",draft)===6_000_000,"identical draft displaced the previous board");
      const stored=await boards.read(id);
      for(const offset of [1,4]){
        const view=new Uint8Array(bytes.length+offset).subarray(offset);
        view.set(bytes);
        stored.project.assets[0].bytes=view;
        check(!await boards.separate(id,stored),"equal attachment view split the board");
        view[0]++;
        check(await boards.separate(id,stored),"different attachment view was hidden");
      }
      await new Promise((resolve,reject)=>{
        const open=indexedDB.open("mg-canvas-android-boards");
        open.onsuccess=()=>{
          const db=open.result,tx=db.transaction("projects","readwrite"),table=tx.objectStore("projects");
          const row=table.get(id);
          row.onsuccess=()=>{row.result.assets[0].bytes=bytes.slice(1);table.put(row.result,id);};
          tx.oncomplete=()=>{db.close();resolve();};
          tx.onabort=()=>{db.close();reject(tx.error);};
        };
      });
      await rejected(()=>saveBoard(8,"three"));
      const fallback=await boards.read(id);
      check(fallback.recovered&&!fallback.head.draft&&fallback.project.document.objects.note.text==="two"&&
        fallback.project.assets[0].bytes.every((value,i)=>value===bytes[i]),"corruption displaced the previous board");
      boards.close();
    }
    await checkAndroidAssets();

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
  if(process.argv.includes("--bench"))console.log(JSON.stringify(await benchmark()));
  assert.deepEqual(errors,[]);
  console.log("Version storage passed: opt-in, validation, rotation, manual ZIP fallback, quota, Android deletion, workspace receipts and concurrent tabs");
}finally{await browser.close();}
