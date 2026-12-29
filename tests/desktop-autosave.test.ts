import {test} from "node:test";
import assert from "node:assert/strict";
import {DESKTOP_IDLE_SAVE_MS,saveInterval,needsClearConfirmation,noteName,DesktopAutosave,desktopFileStem,desktopNamingNode,untitledClose} from "../app/desktop-autosave.ts";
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
  assert.equal(untitledClose(undefined),"local");assert.equal(untitledClose("choose"),"choose");
  saves.dispose();
});

test("the recovery deadline stays fixed while each edit postpones writing the project",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  const calls:string[]=[];
  const saves=new DesktopAutosave(async()=>{calls.push("checkpoint");return null;},()=>false,()=>{},
    async()=>{calls.push("publish");});
  saves.changed();t.mock.timers.tick(200);saves.changed();
  t.mock.timers.tick(100);await saves.waitForWrite();
  assert.deepEqual(calls,["checkpoint"]);
  t.mock.timers.tick(DESKTOP_IDLE_SAVE_MS-400);
  saves.changed();t.mock.timers.tick(300);await saves.waitForWrite();
  assert(await saves.flush()); // Hiding the window must not cancel the idle save.
  t.mock.timers.tick(DESKTOP_IDLE_SAVE_MS-301);
  assert.deepEqual(calls,["checkpoint","checkpoint"]);
  t.mock.timers.tick(1);await saves.waitForWrite();
  t.mock.timers.tick(60000);
  assert.deepEqual(calls,["checkpoint","checkpoint","publish"]);
  saves.dispose();
});

test("a slow checkpoint and idle publication serialize with a flush of newer edits",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  const first=Promise.withResolvers<null>(),publishing=Promise.withResolvers<void>();
  const calls:string[]=[];
  let revision=1;
  const saves=new DesktopAutosave(async()=>{
    calls.push("checkpoint "+revision);return first.promise;
  },()=>false,()=>{},()=>{calls.push("publish "+revision);return publishing.promise;});
  saves.changed();t.mock.timers.tick(300);await Promise.resolve();
  t.mock.timers.tick(DESKTOP_IDLE_SAVE_MS);
  assert.deepEqual(calls,["checkpoint 1"]);
  first.resolve(null);await saves.waitForWrite();t.mock.timers.tick(1);
  assert(saves.writing&&!saves.pending);
  revision++;saves.changed();
  const flushing=saves.flush();
  assert.deepEqual(calls,["checkpoint 1","publish 1"]);
  publishing.resolve();assert(await flushing);
  assert.deepEqual(calls,["checkpoint 1","publish 1","checkpoint 2"]);
  t.mock.timers.tick(DESKTOP_IDLE_SAVE_MS);await saves.waitForWrite();
  assert.deepEqual(calls,["checkpoint 1","publish 1","checkpoint 2","publish 2"]);
  saves.dispose();
});

test("a held or busy editor defers publication and a failed write retries the durable checkpoint",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  let held=false,busy=true,checkpoints=0,writes=0;
  const saves=new DesktopAutosave(async()=>{checkpoints++;return null;},()=>held,()=>{},()=>{
    if(busy)return "busy";
    return ++writes===1?Promise.reject(new Error("disk busy")):Promise.resolve();
  });
  saves.changed();assert(await saves.flush());
  held=true;t.mock.timers.tick(DESKTOP_IDLE_SAVE_MS);
  assert.equal(writes,0);
  held=false;saves.schedule();t.mock.timers.tick(1);
  assert.equal(writes,0);assert(!saves.writing);
  busy=false;t.mock.timers.tick(5000);assert(await saves.flush());
  assert.equal(writes,1);assert(!saves.pending);assert.match(saves.fallback!,/disk busy/);
  t.mock.timers.tick(5000);await saves.waitForWrite();
  assert.equal(writes,2);assert.equal(checkpoints,1);assert.equal(saves.fallback,undefined);
  saves.dispose();
});

test("fallback drafts, manual save, switching and disposal leave no idle write behind",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  let fallback:string|null="separate draft",writes=0;
  const saves=new DesktopAutosave(async()=>fallback,()=>false,()=>{},async()=>{writes++;});
  saves.changed();assert(await saves.flush());t.mock.timers.tick(60000);
  fallback=null;
  saves.changed();assert(await saves.flush());saves.reset();t.mock.timers.tick(60000);
  saves.changed();assert(await saves.flush());saves.dispose();t.mock.timers.tick(60000);
  assert.equal(writes,0);
});

test("local notes are the default and first-line titles never become filesystem paths",()=>{
  assert.equal(untitledClose("local"),"local");
  assert.equal(untitledClose("desktop"),"desktop");
  assert.equal(untitledClose("unknown"),"local");
  const node={...shapePreset("process",{x:0,y:0},"a"),label:"  草稿 / A\n下一行"};
  const doc:BoardDocument={schemaVersion:1,id:"b",theme:"paper",assets:{},order:["a"],objects:{a:node}};
  assert.equal(noteName(doc),"草稿 / A");
  assert.equal(desktopFileStem(noteName(doc)),undefined);
  assert.equal(noteName({...doc,order:[]},"正在输入\n后文"),"正在输入");
  assert.equal(needsClearConfirmation(9,0),true);
  assert.equal(needsClearConfirmation(0,0),false);
  assert.equal(needsClearConfirmation(9,1),false);
});

test("continuous editing cannot postpone the next write beyond a minute",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  let writes=0;
  const saves=new DesktopAutosave(async()=>null,()=>false,()=>{},async()=>{writes++});
  for(let n=0;n<60;n++){
    saves.changed();t.mock.timers.tick(300);await saves.waitForWrite();
    assert.equal(writes,0);t.mock.timers.tick(700);
  }
  await saves.waitForWrite();assert.equal(writes,1);
  saves.dispose();
});

test("manual file mode keeps recovery active, enabling file saves publishes the pending revision",async t=>{
  t.mock.timers.enable({apis:["setTimeout","Date"]});
  let writes=0,checks=0;
  const saves=new DesktopAutosave(async()=>{checks++;return null;},()=>false,()=>{},async()=>{writes++});
  assert.equal(saveInterval(null),5000);
  saves.setInterval(saveInterval("0"));saves.changed();t.mock.timers.tick(300);await saves.waitForWrite();
  t.mock.timers.tick(120000);assert.equal(checks,1);assert.equal(writes,0);
  saves.setInterval(saveInterval("10"));t.mock.timers.tick(1);await saves.waitForWrite();assert.equal(writes,1);
  saves.changed();t.mock.timers.tick(300);await saves.waitForWrite();
  t.mock.timers.tick(9699);assert.equal(writes,1);
  t.mock.timers.tick(1);await saves.waitForWrite();assert.equal(writes,2);
  saves.dispose();
});
