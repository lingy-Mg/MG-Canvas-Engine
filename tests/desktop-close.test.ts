import assert from "node:assert/strict";
import {test} from "node:test";
import {DESKTOP_CLOSE_WAIT_MS,prepareDesktopClose} from "../app/desktop-close.ts";

test("finished saves and immediate errors never show a slow-save prompt",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const slow=t.mock.fn(async()=>"force");
  for(const result of ["ready","choose","failed","cancel"] as const){
    assert.equal(await prepareDesktopClose(async()=>result,slow),result);
  }
  await assert.rejects(prepareDesktopClose(async()=>{throw Error("disk busy");},slow),/disk busy/);
  t.mock.timers.tick(DESKTOP_CLOSE_WAIT_MS);
  assert.equal(slow.mock.callCount(),0);
});

test("a late write settles the close once and dismisses the wait dialog",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const write=Promise.withResolvers<"ready">();
  const prompt=Promise.withResolvers<string>();
  const slow=t.mock.fn((signal:AbortSignal)=>{
    signal.addEventListener("abort",()=>prompt.resolve("cancel"),{once:true});
    return prompt.promise;
  });
  const closing=prepareDesktopClose(()=>write.promise,slow);
  t.mock.timers.tick(DESKTOP_CLOSE_WAIT_MS-1);
  assert.equal(slow.mock.callCount(),0);
  t.mock.timers.tick(1);
  assert.equal(slow.mock.callCount(),1);
  write.resolve("ready");
  assert.equal(await closing,"ready");
  assert.equal(await prompt.promise,"cancel");
});

test("a stalled write can be left running or explicitly abandoned, and Escape never forces exit",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  for(const choice of ["cancel","","force"]){
    const write=Promise.withResolvers<"ready">();
    const prepare=t.mock.fn((_signal:AbortSignal)=>write.promise);
    const closing=prepareDesktopClose(prepare,async()=>choice);
    t.mock.timers.tick(DESKTOP_CLOSE_WAIT_MS);
    assert.equal(await closing,choice==="force"?"force":"cancel");
    assert.ok(prepare.mock.calls[0].arguments[0].aborted);
    write.resolve("ready");
    assert.equal(await prepareDesktopClose(async()=>"ready",async()=>"force"),"ready");
  }
});

test("a confirmation dialog delays the slow-save prompt without disabling it",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const slow=t.mock.fn(async()=>"cancel");
  let choosing=true;
  const closing=prepareDesktopClose(()=>new Promise<"ready">(()=>{}),slow,()=>choosing);
  t.mock.timers.tick(DESKTOP_CLOSE_WAIT_MS);
  assert.equal(slow.mock.callCount(),0);
  choosing=false;
  t.mock.timers.tick(DESKTOP_CLOSE_WAIT_MS);
  assert.equal(await closing,"cancel");
  assert.equal(slow.mock.callCount(),1);
});
