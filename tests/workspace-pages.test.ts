import assert from "node:assert/strict";
import test from "node:test";
import {WorkspaceProject} from "../app/workspace-project.ts";
import type {PageSelector} from "../app/workspace-project.ts";
import type {BoardDocument,ShapeObject} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createLiveCommands} from "../platform/live-commands.ts";
import type {LiveReceipt} from "../platform/live-commands.ts";
import {decodeProject} from "../platform/project.ts";
import type {ProjectPage} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";
import {jpeg,png} from "./fixtures/images.ts";

const camera={zoom:1,offset:{x:0,y:0}};
const viewport={width:850,height:600};
function makePage(index:number):ProjectPage{
  const meta={id:"raster",mime:index===1?"image/png":"image/jpeg",pixelWidth:8,pixelHeight:5} as const;
  const shape:ShapeObject={id:"node",kind:"shape",shape:"rect",at:{x:0,y:0},width:140,height:70,rotation:0,cornerRadius:0,fill:"#ffffff",stroke:"#000000",label:"节点 "+index};
  const document:BoardDocument={id:"shared-board",schemaVersion:1,theme:"paper",order:["node","image"],assets:{raster:meta},
    objects:{node:shape,image:{id:"image",kind:"image",at:{x:150,y:0},width:80,height:50,rotation:0,assetId:"raster"}}};
  return {id:"page-"+index,title:index===5?"05 现场恢复":"页面 "+index,document,
    assets:[{meta,bytes:Buffer.from(index===1?png:jpeg,"base64")}]};
}
function workbench(){
  const pages=Array.from({length:7},(_,index)=>makePage(index+1));
  const initial={...pages[0],title:"工程",pages,activePageId:"page-1"};
  const project=new WorkspaceProject(initial,true),editor=new EditorSession(initial.document,camera);
  let vault=new AssetVault(initial.assets),lastDoc=editor.doc,lastGeneration=editor.generation;
  editor.open(initial.document,true);
  lastGeneration=editor.generation;
  editor.listen(()=>{
    if(lastGeneration===editor.generation&&lastDoc!==editor.doc)project.noteEdit();
    lastDoc=editor.doc;lastGeneration=editor.generation;
  });
  function switchPage(selector:PageSelector){
    const next=project.activate(selector,{vault,session:editor.capturePage(),viewport});
    if(!next)return;
    vault=next.vault;
    if(next.prior)editor.restorePage(next.prior.session);
    else editor.open(next.page.document,true,camera);
  }
  function label(){return (editor.doc.objects.node as ShapeObject).label;}
  function edit(value:string){
    assert.ok(editor.commitEdit({label:"改名",patches:[{op:"putObject",value:{...(editor.doc.objects.node as ShapeObject),label:value}}]},editor.generation));
  }
  return {project,editor,switchPage,label,edit,vault:()=>vault};
}

test("each page keeps its own camera, layer state, assets and undo history with identical object IDs",()=>{
  const {project,editor,switchPage,label,edit,vault}=workbench();
  assert.deepEqual(project.listPages().pages[4],{id:"page-5",title:"05 现场恢复",index:5});
  const firstCamera={zoom:2,offset:{x:150,y:20}};
  editor.setCamera(firstCamera);
  edit("第一页已经提交");
  editor.select("node");
  editor.setLayerLocks(["image"],true);
  editor.setLayerVisibility(["image"],false);
  const beforeSwitch=editor.generation;
  switchPage({index:5});
  assert.notEqual(editor.generation,beforeSwitch);
  assert.equal(label(),"节点 5");
  assert.equal(editor.camera,camera);
  assert.equal(editor.canUndo,false);
  assert.deepEqual(editor.selectedIds,[]);
  assert.equal(editor.isHidden("image"),false);
  assert.equal(editor.isLocked("image"),false);
  assert.equal(vault().get("raster")?.meta.mime,"image/jpeg");
  edit("第五页已经提交");
  switchPage({id:"page-1"});
  assert.equal(editor.camera,firstCamera);
  assert.ok(editor.isLocked("image")&&editor.isHidden("image"));
  assert.deepEqual(editor.selectedIds,[]);
  assert.equal(vault().get("raster")?.meta.mime,"image/png");
  editor.undo();
  assert.equal(label(),"节点 1");
  assert.ok(editor.canRedo);
  switchPage({id:"page-5"});
  assert.equal(label(),"第五页已经提交");
  assert.equal(editor.canRedo,false);
  const saved=decodeProject(project.encode(editor.doc,vault()));
  assert.equal(saved.activePageId,"page-5");
  assert.equal(saved.pages?.length,7);
  assert.equal((saved.pages?.[0].document.objects.node as ShapeObject).label,"节点 1");
  assert.equal(saved.pages?.[0].assets[0].meta.mime,"image/png");
  assert.equal(saved.assets[0].meta.mime,"image/jpeg");
  assert.equal(project.capture(editor.doc,vault()),project.capture(editor.doc,vault()));
});

test("a page switch rotates revisions, keeps receipts and never marks later work saved",async()=>{
  const {project,editor,switchPage,label,edit,vault}=workbench();
  const receipts=new Map<string,LiveReceipt>();
  const projectCommands={encode:()=>project.encode(editor.doc,vault()),dirty:()=>project.dirty,captureSave:()=>{
    const stamp=project.stamp;
    return ()=>project.markSaved(stamp);
  }};
  const write=Promise.withResolvers<{diskRevision:string}>();
  let written="";
  const first=createLiveCommands({editor,vault:vault(),epoch:"project.page1",busy:()=>[],receipts,project:projectCommands,
    save:encoded=>{written=encoded;return write.promise;}});
  const appliedArgs={operationId:"rename-node",baseRevision:first.status().revision,
    operations:[{op:"update",id:"node",fields:{label:"提交一"}}]};
  const applied=await first.request("apply",appliedArgs);
  const saving=first.request("save",{baseRevision:first.status().revision});
  edit("保存排队时有新编辑");
  write.resolve({diskRevision:"disk"});
  assert.equal((await saving).dirty,true);
  assert.equal((decodeProject(written).document.objects.node as ShapeObject).label,"提交一");
  const beforeSwitch=project.stamp;
  const pending=first.request("apply",{...appliedArgs,operationId:"in-flight",baseRevision:first.status().revision});
  switchPage({index:5});
  await assert.rejects(pending,{code:"STALE"});
  project.markSaved(beforeSwitch);
  const fifth=createLiveCommands({editor,vault:vault(),epoch:"project.page5",busy:()=>[],receipts,project:projectCommands});
  assert.equal(fifth.status().dirty,true);
  await assert.rejects(fifth.request("apply",{...appliedArgs,operationId:"stale",baseRevision:applied.revision}),{code:"STALE"});
  const replayed=await fifth.request("apply",appliedArgs);
  assert.equal(replayed.replayed,true);
  assert.equal(replayed.appliedRevision,applied.revision);
  assert.equal(replayed.revision,fifth.status().revision);
  assert.equal(label(),"节点 5");
  const snapshot=decodeProject(fifth.snapshot().project);
  assert.equal((snapshot.pages?.[0].document.objects.node as ShapeObject).label,"保存排队时有新编辑");
  assert.equal(snapshot.activePageId,"page-5");
});

test("a legacy single page keeps its format and a same-page selection changes no revision",()=>{
  const {document,assets}=makePage(1);
  const project=new WorkspaceProject({document,assets},true);
  const vault=new AssetVault(assets),editor=new EditorSession(document,camera),before=project.stamp;
  const state={vault,session:editor.capturePage(),viewport};
  assert.equal(project.activate({index:1},state),undefined);
  assert.throws(()=>project.activate({index:5},state),{code:"NOT_FOUND"});
  assert.deepEqual(project.stamp,before);
  assert.deepEqual(project.listPages().pages,[{id:document.id,title:document.id,index:1}]);
  assert.equal(JSON.parse(project.encode(document,vault)).version,1);
});
