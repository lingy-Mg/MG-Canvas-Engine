import assert from "node:assert/strict";
import {setImmediate as turn} from "node:timers/promises";
import test from "node:test";
import {AndroidDocument,validOrigin,type DocumentAccess} from "../platform/android-document.ts";
import {checkedHead} from "../platform/workspace-store.ts";

const key="a".repeat(64),hash="b".repeat(64),next="c".repeat(64),latest="d".repeat(64);
const origin={key,hash,dirty:false};
const access:DocumentAccess={...origin,writable:true,persisted:true};

test("unsafe Android overwrites keep the original baseline and require explicit recheck",async()=>{
  let writes=0;
  const doc=new AndroidDocument(origin,{
    probe:async()=>({...access,hash:next}),write:async()=>{writes++;return "copy";},notify(){},
  },access);
  doc.changed();await doc.flush();
  assert.equal(doc.state,"copy");assert(doc.blocked);
  doc.changed();await doc.check();await doc.flush();
  assert.equal(writes,1);
  assert.deepEqual(doc.origin,{...origin,dirty:true});
  await doc.check(true);await doc.flush();
  assert.equal(doc.state,"conflict");assert.equal(writes,1);
  doc.dispose();
});

test("a fresh Android open, local checkpoint and focus do not rewrite the original",async()=>{
  let writes=0;
  const doc=new AndroidDocument(origin,{probe:async()=>access,write:async()=>{writes++;return next;},notify(){}},access);
  await doc.check();await doc.flush();
  assert.equal(writes,0);
  assert.equal(doc.state,"linked");
  doc.dispose();
});

test("a previous Android version remains recoverable without blocking normal writes",async()=>{
  let receipt=hash;
  const doc=new AndroidDocument(origin,{
    probe:async()=>({...access,hash:receipt,previous:true}),write:async()=>receipt,notify(){},
  },access);
  doc.changed();await doc.flush();
  assert.equal(doc.previous,false);
  receipt=next;
  doc.changed();await doc.flush();
  assert.equal(doc.previous,true);
  assert.equal(doc.state,"saved");
  await doc.check();
  assert.equal(doc.previous,true);
  assert.equal(doc.blocked,false);
  doc.dispose();
  const reopened=new AndroidDocument({...origin,hash:next},{
    probe:async()=>({...access,hash:next,previous:true}),write:async()=>latest,notify(){},
  });
  await reopened.check();
  assert.equal(reopened.previous,true);
  assert.equal(reopened.state,"linked");
  reopened.changed();await reopened.flush();
  assert.equal(reopened.origin.hash,latest);
  reopened.dispose();
});

test("idle Android checks use metadata only and never authorize writes or clear a conflict",async()=>{
  let hints=0,reads=0,writes=0,modified=false;
  const doc=new AndroidDocument(origin,{
    changed:async id=>{assert.equal(id,key);hints++;return modified;},
    probe:async()=>{reads++;return {...access,hash:next};},
    write:async()=>{writes++;return latest;},notify(){},
  },access);
  await doc.poll();await doc.poll();
  assert.deepEqual([hints,reads,writes],[2,0,0]);
  modified=true;
  await doc.poll();
  assert.equal(doc.state,"conflict");
  assert.deepEqual(doc.origin,origin);
  doc.changed();await doc.poll();await doc.flush();
  assert.deepEqual([hints,reads,writes],[3,1,0]);
  doc.dispose();
});

test("a stale Android metadata hint cannot suppress focus checks, delay saves or change another session",async()=>{
  for(const mode of ["focus","edit","close"]){
    const pending=Promise.withResolvers<boolean>();
    let hints=0,reads=0,writes=0;
    const doc=new AndroidDocument(origin,{
      changed:()=>{hints++;return pending.promise;},
      probe:async()=>{reads++;return {...access,hash:next};},
      write:async target=>{assert.equal(target.hash,hash);writes++;return "conflict";},notify(){},
    },access);
    const poll=doc.poll();
    await doc.poll();
    if(mode==="focus")await doc.check();
    if(mode==="edit"){doc.changed();await doc.flush();}
    if(mode==="close")doc.dispose();
    pending.resolve(true);await poll;
    assert.deepEqual([hints,reads,writes],[1,mode==="focus"?1:0,mode==="edit"?1:0]);
    assert.equal(doc.state,mode==="close"?"linked":"conflict");
    doc.dispose();
  }
});

test("Android checks an interrupted dirty session before retrying, including same-length replacements",async()=>{
  for(const kind of ["changed","missing","readonly","backup","same"]){
    let writes=0;
    const doc=new AndroidDocument({...origin,dirty:true},{
      async probe(){
        if(kind==="missing")throw new Error();
        return {...access,hash:kind==="changed"?next:hash,writable:kind!=="readonly",backup:kind==="backup"};
      },
      async write(){writes++;return next;},notify(){},
    });
    await doc.flush();assert.equal(writes,0);
    await doc.check();await doc.flush();
    assert.equal(doc.state,kind==="changed"?"conflict":kind==="missing"?"unavailable":kind==="same"?"saved":kind);
    assert.equal(writes,kind==="same"?1:0);
    assert.equal(doc.origin.dirty,kind!=="same");
    doc.dispose();
  }
});

test("a delayed receipt advances only its own baseline and leaves a newer edit pending",async()=>{
  const submitted:string[]=[],committed:string[]=[];
  const first=Promise.withResolvers<string>();
  const doc=new AndroidDocument(origin,{
    probe:async()=>access,write:async target=>{
      submitted.push(target.hash);
      return submitted.length===1?first.promise:latest;
    },
    notify(checkpoint){if(checkpoint)committed.push(doc.origin.hash);},
  },access);
  doc.changed();const saving=doc.flush();await turn();
  doc.changed();first.resolve(next);await saving;
  assert.deepEqual(doc.origin,{key,hash:next,dirty:true});
  await doc.flush();
  assert.deepEqual(submitted,[hash,next]);assert.deepEqual(committed,[next,latest]);
  assert.deepEqual(doc.origin,{key,hash:latest,dirty:false});
  doc.dispose();
});

test("conflict, readonly, unverified or failed writes never mark or overwrite the next board",async()=>{
  for(const result of ["conflict","readonly","backup","failed","",null]){
    let writes=0;
    const doc=new AndroidDocument(origin,{
      probe:async()=>access,async write(){writes++;if(result===null)throw new Error();return result;},
      notify(checkpoint){assert.ok(!checkpoint);},
    },access);
    doc.changed();await doc.flush();doc.changed();await doc.flush();
    assert.equal(writes,1);
    assert.equal(doc.state,result||"failed");
    assert.deepEqual(doc.origin,{...origin,dirty:true});
    doc.dispose();
  }
});

test("closing a document discards an in-flight success and cancels its transfer",async()=>{
  const receipt=Promise.withResolvers<string>();
  let transfer:AbortSignal|undefined;
  const doc=new AndroidDocument(origin,{
    probe:async()=>access,async write(_,signal){transfer=signal;return receipt.promise;},
    notify(checkpoint){assert.ok(!checkpoint);},
  },access);
  doc.changed();const task=doc.flush();await turn();doc.dispose();receipt.resolve(next);await task;
  assert.ok(transfer?.aborted);assert.equal(doc.origin.hash,hash);
});

test("recovery accepts only opaque identifiers and exact baselines, with backwards compatibility",()=>{
  const head={version:1,token:"saved",camera:{zoom:1,offset:{x:0,y:0}}};
  assert.equal(checkedHead(head).androidOrigin,undefined);
  assert.deepEqual(checkedHead({...head,androidOrigin:origin}).androidOrigin,origin);
  for(const bad of [null,{...origin,key:"content://test"}, {...origin,hash:"xyz"},{...origin,dirty:1}]){
    assert.equal(validOrigin(bad),false);
    assert.throws(()=>checkedHead({...head,androidOrigin:bad}));
  }
});
