import assert from "node:assert/strict";
import {setImmediate as turn} from "node:timers/promises";
import test from "node:test";
import {AndroidDocument,validOrigin,type DocumentAccess} from "../platform/android-document.ts";
import {checkedHead} from "../platform/workspace-store.ts";

const key="a".repeat(64),hash="b".repeat(64),next="c".repeat(64),latest="d".repeat(64);
const origin={key,hash,dirty:false};
const access:DocumentAccess={...origin,writable:true,persisted:true};

test("a fresh Android open, local checkpoint and focus do not rewrite the original",async()=>{
  let writes=0;
  const doc=new AndroidDocument(origin,{probe:async()=>access,write:async()=>{writes++;return next;},notify(){}},access);
  await doc.check();await doc.flush();
  assert.equal(writes,0);
  assert.equal(doc.state,"linked");
  doc.dispose();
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
