import assert from "node:assert/strict";
import {setImmediate} from "node:timers/promises";
import {test} from "node:test";
import {watchDesktopProject} from "../app/desktop-project-watch.ts";

test("untitled boards have no disk timer and a native wait wakes just one fresh probe",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const timer=t.mock.method(globalThis,"setTimeout");
  const controller=new AbortController(),change=Promise.withResolvers<void>();
  const calls:string[]=[];
  const bind=watchDesktopProject(controller.signal,async id=>{
    calls.push("probe "+id);
    return calls.length===1;
  },async id=>{calls.push("wait "+id);await change.promise;});
  bind(undefined);
  t.mock.timers.tick(60000);
  assert.equal(timer.mock.callCount(),0);
  bind("one");
  t.mock.timers.tick(0);
  await setImmediate();
  assert.deepEqual(calls,["probe one","wait one"]);
  bind("one");
  t.mock.timers.tick(60000);
  assert.deepEqual(calls,["probe one","wait one"]);
  assert.equal(timer.mock.callCount(),1);
  change.resolve();
  await setImmediate();
  assert.deepEqual(calls,["probe one","wait one","probe one"]);
  // A blocked editor or a filesystem without trusted stamps keeps retrying.
  t.mock.timers.tick(749);
  assert.equal(calls.length,3);
  t.mock.timers.tick(1);
  await setImmediate();
  assert.equal(calls.length,4);
  bind(undefined);
  t.mock.timers.tick(60000);
  assert.equal(calls.length,4);
});

test("disabling cancels retries and invalidates pending work even when the same file is re-enabled",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const controller=new AbortController(),first=Promise.withResolvers<void>();
  let probes=0,waits=0;
  const bind=watchDesktopProject(controller.signal,async (_,active)=>{
    if(++probes===1){
      await first.promise;
      assert.equal(active(),false);
      return true;
    }
    return false;
  },async ()=>{waits++;});
  bind("same");
  t.mock.timers.tick(0);
  bind(undefined);
  bind("same");
  t.mock.timers.tick(0);
  first.resolve();
  await setImmediate();
  assert.equal(probes,2);
  assert.equal(waits,0);
  bind(undefined);
  t.mock.timers.tick(60000);
  assert.equal(probes,2);
});

test("switch, wait failure and unmount do not revive a stale project or overlap checks",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const controller=new AbortController(),first=Promise.withResolvers<void>(),last=Promise.withResolvers<void>();
  const calls:string[]=[];
  const bind=watchDesktopProject(controller.signal,async id=>{calls.push(id);return true;},async id=>{
    if(id==="one")return first.promise;
    if(calls.length===2)throw new Error("unavailable");
    return last.promise;
  });
  bind("one");
  t.mock.timers.tick(750);
  await setImmediate();
  bind("two");
  first.resolve();
  await setImmediate();
  t.mock.timers.tick(750);
  await setImmediate();
  assert.deepEqual(calls,["one","two"]);
  t.mock.timers.tick(750);
  await setImmediate();
  controller.abort();
  last.resolve();
  await setImmediate();
  t.mock.timers.tick(60000);
  assert.deepEqual(calls,["one","two","two"]);
});
