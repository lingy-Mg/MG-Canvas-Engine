import {test} from "node:test";
import assert from "node:assert/strict";
import {DesktopAutosave,desktopFileStem,desktopNamingNode,untitledClose} from "../app/desktop-autosave.ts";
import type {BoardDocument} from "../core/document.ts";
import {shapePreset} from "../features/flow.ts";

test("manual desktop file names accept a pasted extension without silently replacing invalid names",()=>{
  assert.equal(desktopFileStem("  项目 1.2.MGCanvas  "),"项目 1.2");
  assert.equal(desktopFileStem("📝".repeat(110)),"📝".repeat(110));
  for(const invalid of [" ",".mgcanvas","..","a.","../board","c:\\board","NUL.txt","com1","lpt²","a?","a\0b","a".repeat(111)])
    assert.equal(desktopFileStem(invalid),undefined);
});

test("the first flow node names the desktop file after confirmation and across layer reordering",()=>{
  const first=shapePreset("process",{x:0,y:0},"first");
  const second={...shapePreset("process",{x:200,y:0},"second"),label:"审核"};
  const doc:BoardDocument={schemaVersion:1,id:"board",theme:"paper",assets:{},order:[first.id,second.id],
    objects:{first,second}};
  assert.deepEqual(desktopNamingNode(doc),{id:first.id,name:undefined});
  assert.deepEqual(desktopNamingNode(doc,first.id,first.id),{id:first.id,name:first.label});
  const renamed={...doc,order:[second.id,first.id],objects:{...doc.objects,first:{...first,label:" 提交预约 "}}};
  assert.deepEqual(desktopNamingNode(renamed,first.id),{id:first.id,name:"提交预约"});
});

test("a flush waits for the newest edit, sharing an in-flight checkpoint",async()=>{
  const first=Promise.withResolvers<string|null>(),second=Promise.withResolvers<string|null>(),started=Promise.withResolvers<void>();
  const calls:number[]=[];
  let revision=1;
  const saves=new DesktopAutosave(()=>{
    calls.push(revision);
    if(calls.length===1){started.resolve();return first.promise;}
    return second.promise;
  },()=>true,()=>{});
  saves.changed();
  const flushing=saves.flush();await started.promise;
  revision=2;saves.changed();
  const other=saves.flush();
  assert(saves.pending&&saves.writing);
  first.resolve(null);second.resolve(null);
  assert(await flushing);assert(await other);
  assert.deepEqual(calls,[1,2]);assert(!saves.pending&&!saves.writing);
  saves.dispose();
});

test("a failed checkpoint remains pending and a durable fallback can be reported and cleared",async()=>{
  let fail=true;
  const saves=new DesktopAutosave(async()=>{if(fail)throw new Error("disk busy");return "saved as a separate draft";},()=>true,()=>{});
  saves.changed();assert(!await saves.flush());assert(saves.pending);assert.equal(saves.error,"disk busy");
  fail=false;assert(await saves.flush());assert(!saves.pending);assert.equal(saves.error,undefined);
  assert.equal(saves.fallback,"saved as a separate draft");saves.reset();assert.equal(saves.fallback,undefined);
  assert.equal(untitledClose(undefined),"desktop");assert.equal(untitledClose("choose"),"choose");
  saves.dispose();
});
