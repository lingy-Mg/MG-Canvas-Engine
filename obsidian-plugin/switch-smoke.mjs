import assert from "node:assert/strict";
import {setTimeout as delay} from "node:timers/promises";

export async function checkSwitches({page,open,frame,example,shape,count,waitFor}) {
  const board="Plan.mgcanvas";
  const ready=async()=>{
    await frame.locator("#canvas").waitFor({timeout:7000});
    await page.waitForFunction(()=>window.app.workspace.activeLeaf.view.session?.frame.loaded,null,{timeout:6000});
  };
  await page.evaluate(()=>{
    const m=window.switchMetrics={boots:0,connects:0,loaded:0,reads:0};
    const {vault}=window.app;
    const read=vault.readBinary;
    vault.readBinary=function(file,...args){
      if(file.extension==="mgcanvas")m.reads++;
      return read.call(this,file,...args);
    };
    window.addEventListener("message",e=>{
      if(e.data?.type==="mg-boot")m.boots++;
      if(e.data?.type==="mg-connect"){
        m.connects++;
        e.ports[0].addEventListener("message",event=>{if(event.data.type==="loaded")m.loaded++;});
      }
    },true);
  });
  const metrics=()=>page.evaluate(()=>({...window.switchMetrics,editors:window.app.workspace.getLeavesOfType("mgcanvas-board").length}));
  const activate=path=>page.evaluate(path=>{
    const {workspace}=window.app;
    const leaf=workspace.getLeavesOfType(path.endsWith(".md")?"markdown":"mgcanvas-board").find(l=>l.view.file?.path===path);
    workspace.setActiveLeaf(leaf,{focus:true});
  },path);
  await open(board);
  await ready();
  const initialCount=await count(board);
  await open(example);
  await ready();
  const before=await metrics();
  for(let i=0;i<12;i++){await activate(i%2?example:board);await delay(40);}
  await ready();
  const after=await metrics();
  console.log("Twelve existing-tab switches",before,after);
  assert.equal(after.boots,before.boots);
  assert.equal(after.reads,before.reads);
  await open("Note.md");
  await page.frameLocator(".mg-board-preview:visible iframe").locator(".board-surface").waitFor();
  const withPreview=await metrics();
  for(let i=0;i<3;i++){
    if(i===1)await delay(1300);
    if(i)await activate("Note.md");
    await page.locator(".mg-board-open:visible").click();
    await ready();
  }
  const repeats=await metrics();
  console.log("After three preview clicks",repeats);
  assert.equal(repeats.editors,before.editors);
  assert.equal(repeats.boots,withPreview.boots);
  const reopen=async path=>page.evaluate(async path=>{
    const {workspace,vault}=window.app;
    await workspace.activeLeaf.openFile(vault.getFileByPath(path));
  },path);
  for(let i=0;i<6;i++){await reopen(board);await delay(40);}
  await ready();
  console.log("Repeated same-file requests",await metrics());
  const start=await metrics();
  assert.equal(start.boots,repeats.boots);
  assert.equal(start.reads,repeats.reads);
  for(let i=0;i<10;i++){await reopen(i%2?board:example);await delay(40);}
  await ready();
  console.log("Ten rapid file changes",start,await metrics());
  assert((await metrics()).reads-start.reads<=3,"transient boards should not be loaded during rapid switching");
  assert((await metrics()).boots-start.boots<=3,"transient editors should not start during rapid switching");
  const move=()=>page.evaluate(()=>{
    const panel=window.app.workspace.activeLeaf.view.contentEl.querySelector(".mgc-panel");
    const parent=panel.parentElement,after=panel.nextSibling;
    panel.remove();
    parent.insertBefore(panel,after);
  });
  const restored=async prior=>{
    await page.waitForFunction(n=>window.switchMetrics.loaded>n,prior.loaded,{timeout:7000});
    await ready();
    const current=await metrics();
    assert.equal(current.loaded,prior.loaded+1);
    assert.equal(current.editors,before.editors);
    assert.equal(await page.evaluate(()=>window.app.workspace.getActiveFile().path),board);
  };
  const prior=await metrics();
  await move();
  await restored(prior);
  await shape(144,154);
  await page.keyboard.press("Control+s");
  await waitFor(async()=>await count(board)===initialCount+1);
  console.log("Reattached board remains editable and saved to the correct file");

  // Move a tab before autosave, and again while the vault is already writing.
  await page.evaluate(()=>{window.app.workspace.activeLeaf.view.plugin.settings.autosave=3000;});
  for(const blocked of [false,true]){
    const prior=await metrics();
    await shape(blocked?370:250,202);
    await page.waitForFunction(()=>{
      const snapshots=window.app.workspace.activeLeaf.view.session.snapshots;
      return snapshots.dirty&&!!snapshots.currentBackup;
    });
    if(blocked){
      await page.evaluate(()=>{
        const {vault,workspace}=window.app;
        const modify=vault.modifyBinary;
        vault.modifyBinary=async function(...args){
          vault.modifyBinary=modify;
          await new Promise(resolve=>window.resumeWrite=resolve);
          return modify.apply(this,args);
        };
        void workspace.activeLeaf.view.save();
      });
      await page.waitForFunction(()=>!!window.resumeWrite);
    }
    await move();
    if(blocked){
      await page.waitForFunction(()=>window.app.workspace.activeLeaf.view.session?.frame.disposed);
      assert.equal((await metrics()).loaded,prior.loaded);
      await page.evaluate(()=>window.resumeWrite());
    }
    await restored(prior);
    assert.equal(await count(board),initialCount+(blocked?3:2));
  }
  console.log("Reattaching before autosave and during a blocked write preserved each edit");
}
