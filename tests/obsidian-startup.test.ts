import assert from "node:assert/strict";
import {test} from "node:test";
import {editorStartups} from "../obsidian-plugin/src/startup-queue.ts";

function windowQueue() {
  const frames: (() => void)[] = [];
  const doc = {defaultView:{requestAnimationFrame:(next: () => void) => frames.push(next)}} as unknown as Document;
  const queue = editorStartups(doc);
  assert.equal(editorStartups(doc), queue);
  const started: string[] = [];
  const ready = new Map<string, () => void>();
  const add = (name:string, priority = () => 1) => queue.enqueue(priority, release => {
    started.push(name);
    ready.set(name,release);
  });
  const paint = () => {
    assert.equal(frames.length,1);
    frames.shift()!();
  };
  return {queue,frames,started,ready,add,paint};
}

test("Obsidian checks visibility at dispatch and leaves background tabs asleep between events", () => {
  const {queue,frames,started,ready,add,paint} = windowQueue();
  let visible = true;
  add("background", () => visible ? 2 : 0);
  add("split");
  add("active", () => 2);
  visible = false;
  paint();
  assert.deepEqual(started,["active"]);
  paint();
  assert.deepEqual(started,["active","split"]);
  ready.get("active")!();
  ready.get("split")!();
  paint();
  assert.equal(frames.length,0);
  visible = true;
  queue.wake();
  queue.wake();
  paint();
  assert.deepEqual(started,["active","split","background"]);
  ready.get("background")!();
  assert.equal(frames.length,0);
});

test("closing a queued or loading Obsidian leaf releases only its own startup slot", () => {
  const {frames,started,ready,add,paint} = windowQueue();
  const cancel = add("cancelled");
  const close = add("closing");
  for (const name of ["second","third","fourth"]) add(name);
  cancel();
  paint();
  paint();
  assert.deepEqual(started,["closing","second"]);
  assert.equal(frames.length,0);
  close();
  paint();
  ready.get("closing")!(); // A late callback cannot release another leaf.
  cancel();
  assert.equal(frames.length,0);
  ready.get("second")!();
  paint();
  assert.deepEqual(started,["closing","second","third","fourth"]);
  for (const release of ready.values()) release();
});

test("a stalled Obsidian startup cannot block another window or starve a waiting tab", t => {
  t.mock.timers.enable({apis:["setTimeout"]});
  const a = windowQueue(), b = windowQueue();
  for (const name of ["slow","slower","third","fourth","fifth"]) a.add(name);
  a.paint();
  a.paint();
  b.add("pop-out");
  b.paint();
  assert.deepEqual(b.started,["pop-out"]);
  b.ready.get("pop-out")!();
  t.mock.timers.tick(11999);
  assert.equal(a.frames.length,0);
  t.mock.timers.tick(1);
  a.paint();
  a.paint();
  a.ready.get("slow")!();
  a.ready.get("slower")!();
  assert.equal(a.frames.length,0);
  a.ready.get("third")!();
  a.paint();
  assert.deepEqual(a.started,["slow","slower","third","fourth","fifth"]);
  for (const release of a.ready.values()) release();
});

test("an early Obsidian initialization error does not strand later work", () => {
  const {queue,started,ready,add,paint} = windowQueue();
  queue.enqueue(() => 1, () => { throw new Error("failed startup"); });
  add("next");
  add("other");
  assert.throws(paint,/failed startup/);
  paint();
  paint();
  assert.deepEqual(started,["next","other"]);
  for (const release of ready.values()) release();
});
