import {test} from "node:test";
import assert from "node:assert/strict";
import {DesktopAutosave,untitledClose} from "../app/desktop-autosave.ts";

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
