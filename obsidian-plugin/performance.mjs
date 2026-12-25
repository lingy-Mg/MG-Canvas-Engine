import {randomBytes} from "node:crypto";
import {writeFile} from "node:fs/promises";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import {EditorSession} from "../session/editor.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitCanvasFiles} from "../features/attachments.ts";
import {writeProjectArchive} from "../platform/project-archive.ts";

// Only imported by smoke.mjs --perf. Use a real archive with incompressible
// attachment data so both Vault I/O and the index worker are exercised.
export async function fixtures(vault) {
  const assets = new AssetVault();
  const session = new EditorSession(demo,{offset:{x:0,y:0},zoom:1});
  const file = {name:"Data.bin",bytes:new Uint8Array(randomBytes(2*1024*1024))};
  assert(commitCanvasFiles(session,assets,[file],{x:0,y:0},session.generation));
  const archive = await writeProjectArchive(session.doc,assets.capture(session.doc));
  const bytes = await archive.bytes();
  for (let i=0;i<16;i++) await writeFile(join(vault,"Large"+i+".mgcanvas"),bytes);
}

export async function measure({page,open,frame,example,community}) {
  console.log(await page.title(),community ? "community" : "split");
  await page.waitForFunction(()=>window.app.loadLocalStorage("map-it-out:board-links")?.rows?.length===18);
  await page.evaluate(()=>{
    const {vault} = window.app;
    const read = vault.readBinary, write = vault.modifyBinary;
    const m = window.metrics = {reads:0,writes:0,imports:[],frames:[]};
    vault.readBinary = function(file,...args) {
      if (file.extension==="mgcanvas") m.reads++;
      return read.call(this,file,...args);
    };
    vault.modifyBinary = function(file,...args) {
      if (file.extension==="mgcanvas") m.writes++;
      return write.call(this,file,...args);
    };
    const elapsed = () => Math.round(performance.now()-m.start);
    window.addEventListener("message",event=>{
      if (event.data?.type==="mg-resource") m.imports.push(event.data.name);
      if (event.data?.type!=="mg-connect") return;
      const item = {connect:elapsed()};
      m.frames.push(item);
      event.ports[0].addEventListener("message",e=>{
        if (["ready","rendering","loaded"].includes(e.data.type)) item[e.data.type] = elapsed();
      });
    },true);
  });
  for (let sample=0;sample<3;sample++) {
    const ms = await page.evaluate(async ()=>{
      const {plugins} = window.app;
      await plugins.disablePlugin("map-it-out");
      const start = performance.now();
      await plugins.enablePlugin("map-it-out");
      return Math.round(performance.now()-start);
    });
    await delay(450);
    console.log("Enable (ms)",ms);
  }
  assert.equal(await page.evaluate(()=>window.metrics.reads),0,"warm index reread unchanged boards");

  for (const name of ["Plan.mgcanvas",example,"Large0.mgcanvas"]) {
    await page.evaluate(()=>Object.assign(window.metrics,{reads:0,frames:[],imports:[],start:performance.now()}));
    await open(name);
    await page.waitForFunction(()=>window.metrics.frames[0]?.loaded,null,{timeout:45000});
    const {frames,reads,imports} = await page.evaluate(()=>window.metrics);
    console.log(name,"ms",frames[0],"reads",reads,"imports",imports);
    assert.equal(reads,1);
    if (name==="Plan.mgcanvas") assert.deepEqual(imports,[],"blank board eagerly imported optional modules");
    await delay(350);
  }
  await page.evaluate(()=>{window.metrics.reads=window.metrics.writes=0;});
  await frame.locator("#tool-shapes").click();
  await frame.locator("#shape-decision").click();
  await frame.locator("#canvas").click({position:{x:135,y:160}});
  await frame.locator("textarea:visible").first().press("Enter");
  await page.waitForFunction(()=>window.metrics.writes>0);
  await delay(2200); // include the debounced index pass
  const {reads,writes} = await page.evaluate(()=>window.metrics);
  console.log("Autosave including index",{reads,writes});
  assert.equal(writes,1);
  assert(reads>=1,"missing pre-write conflict check");

  // Simulate restoring a stack of tabs in the same event loop turn.
  await page.evaluate(async ()=>{
    const {workspace,vault} = window.app;
    window.metrics.frames=[];
    await Promise.all([1,2,3,4].map(i=>workspace.getLeaf("tab").openFile(vault.getFileByPath("Large"+i+".mgcanvas"))));
  });
  await page.waitForFunction(()=>window.metrics.frames.some(f=>f.loaded));
  await delay(800);
  const starts = await page.evaluate(()=>window.metrics.frames.length);
  console.log("New editors initialized for four stacked tabs",starts);
  assert(starts<4,"all hidden tabs started");
}
