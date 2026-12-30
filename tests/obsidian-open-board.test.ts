import assert from "node:assert/strict";
import {test} from "node:test";
import type {App,TFile} from "obsidian";
import {BOARD_VIEW,openBoard} from "../obsidian-plugin/src/open-board.ts";

function board(path="A.mgcanvas"){ return {path,extension:"mgcanvas"} as TFile; }

function fixture() {
  const file=board();
  const vault=new Map([[file.path,file]]);
  const opened:{file:TFile;subpath?:string}[]=[];
  const deferred={open:Promise.resolve(),reveal:Promise.resolve()};
  function makeLeaf(target?:TFile,usable=true,restored?:string) {
    const leaf={
      view:{file:target,canReveal:()=>usable},
      isDeferred:!!restored,
      getViewState:()=>({state:{file:restored}}),
      targets:[] as string[],
      setEphemeralState({subpath}:{subpath:string}):void{leaf.targets.push(subpath);},
      async openFile(file:TFile,state?:{eState:{subpath:string}}):Promise<void> {
        opened.push({file,subpath:state?.eState.subpath});
        await deferred.open;
        leaf.view.file=file;
        workspace.activeLeaf=leaf;
      },
    };
    return leaf;
  }
  type Leaf=ReturnType<typeof makeLeaf>;
  const leaves:Leaf[]=[],revealed:Leaf[]=[];
  function tab(...args:Parameters<typeof makeLeaf>) {
    const leaf=makeLeaf(...args);
    leaves.push(leaf);
    return leaf;
  }
  const workspace={
    activeLeaf:null as Leaf|null,
    getLeavesOfType(type:string){assert.equal(type,BOARD_VIEW); return leaves;},
    getLeaf(kind:string){assert.equal(kind,"tab");return tab();},
    setActiveLeaf(leaf:Leaf,{focus}:{focus:boolean}){assert.equal(focus,true);workspace.activeLeaf=leaf;},
    async revealLeaf(leaf:Leaf){
      revealed.push(leaf);
      await deferred.reveal;
      if (leaf.isDeferred) {
        leaf.isDeferred=false;
        leaf.view.file=vault.get(leaf.getViewState().state.file!);
      }
    },
  };
  const app={vault:{getFileByPath:(path:string)=>vault.get(path)},workspace} as unknown as App;
  return {app,file,vault,workspace,tab,opened,revealed,deferred};
}

test("prefer the active editor, otherwise reveal a matching editor without reopening or resetting its view",async()=>{
  const {app,file,workspace,tab,opened,revealed}=fixture();
  tab(undefined,true,file.path);
  const loading=tab(file),active=workspace.activeLeaf=tab(file);
  await openBoard(app,file,"#^focus");
  assert.deepEqual(active.targets,["#^focus"]);
  assert.equal(revealed.length,0);
  workspace.activeLeaf=null;
  await openBoard(app,file);
  assert.equal(workspace.activeLeaf,loading);
  assert.deepEqual(revealed,[loading]);
  assert.deepEqual(loading.targets,[]);
  assert.equal(opened.length,0);
});

test("a deferred tab is matched by path, then checked by live file identity before object navigation",async()=>{
  const {app,file,tab,workspace,opened,revealed}=fixture();
  tab(undefined,true,"other.mgcanvas");
  const restored=tab(undefined,true,file.path);
  const first=openBoard(app,file,"#^a");
  await Promise.resolve();
  const next=openBoard(app,file,"#^b");
  await Promise.all([first,next]);
  assert.deepEqual(revealed,[restored]);
  assert.equal(workspace.activeLeaf,restored);
  assert.deepEqual(restored.targets,["#^b"]);
  assert.equal(opened.length,0);
});

test("same-path stale files and sessions redirected to another copy do not mask the real board",async()=>{
  const {app,file,workspace,tab,opened,revealed}=fixture();
  workspace.activeLeaf=tab(file,false);
  tab(board(file.path));
  await openBoard(app,file,"#^obj");
  assert.deepEqual(opened,[{file,subpath:"#^obj"}]);
  assert.equal(revealed.length,0);
});

test("concurrent requests share one file open and retain the last explicit object even across rename",async()=>{
  const {app,file,vault,workspace,opened,deferred}=fixture();
  const gate=Promise.withResolvers<void>();
  deferred.open=gate.promise;
  const first=openBoard(app,file,"#^a");
  await Promise.resolve();
  assert.equal(opened.length,1);
  vault.delete(file.path);
  file.path="renamed.mgcanvas";
  vault.set(file.path,file);
  const latest=openBoard(app,file,"#^b"),plain=openBoard(app,file);
  gate.resolve();
  await Promise.all([first,latest,plain]);
  assert.deepEqual(opened,[{file,subpath:"#^a"}]);
  assert.deepEqual(workspace.activeLeaf?.targets,["#^b"]);
});

test("an explicit new tab bypasses reuse and deduplication",async()=>{
  const {app,file,tab,opened}=fixture();
  const existing=tab(file);
  await Promise.all([openBoard(app,file,"#^a",true),openBoard(app,file,"#^b",true)]);
  assert.deepEqual(opened,[{file,subpath:"#^a"},{file,subpath:"#^b"}]);
  assert.deepEqual(existing.targets,[]);
});

test("an open failure releases the shared request so the next click can retry",async()=>{
  const {app,file,deferred,opened}=fixture();
  deferred.open=Promise.reject(new Error("open failed"));
  const first=openBoard(app,file);
  assert.equal(first,openBoard(app,file,"#^latest"));
  await assert.rejects(first,/open failed/);
  deferred.open=Promise.resolve();
  await openBoard(app,file);
  assert.deepEqual(opened,[{file,subpath:"#^latest"},{file,subpath:undefined}]);
});

test("stale jumps never focus a replacement and a failed reveal can be retried",async()=>{
  const {app,file,tab,vault,workspace,deferred,opened}=fixture();
  const leaf=tab(file);
  const gate=Promise.withResolvers<void>();
  deferred.reveal=gate.promise;
  const pending=openBoard(app,file,"#^a");
  await Promise.resolve();
  vault.set(file.path,board(file.path));
  gate.resolve();
  await assert.rejects(pending,/删除或替换/);
  await assert.rejects(openBoard(app,file),/删除或替换/);
  vault.set(file.path,file);
  const retry=openBoard(app,file,"#^b");
  await Promise.resolve();
  leaf.view.file=board("B.mgcanvas");
  await assert.rejects(retry,/标签已变化/);
  assert.deepEqual(leaf.targets,[]);
  assert.equal(workspace.activeLeaf,null);
  await openBoard(app,file);
  assert.equal(opened.length,1);
});
