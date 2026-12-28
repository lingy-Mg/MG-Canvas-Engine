import {test} from "node:test";
import assert from "node:assert/strict";
import {EditorSession} from "../session/editor.ts";
import {wireframes,insertWireframe,wireframeHeader,wireframeText,saveWireframeField,wireframeFieldAt} from "../features/wireframes.ts";
import {duplicateClipboardSelection} from "../features/clipboard.ts";
import {SelectionProperties} from "../features/selection-appearance.ts";
import {GroupGeometry} from "../session/group-transform.ts";
import {center,similarity} from "../core/similarity.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createFlowNode} from "../features/flow.ts";
import {buildScene,hitTest} from "../scene/board.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";

for(const frame of wireframes)test(frame.label+" is one editable vector group with a clear center",()=>{
  const editor=new EditorSession({id:"wireframes",schemaVersion:1,theme:"paper",objects:{},assets:{},order:[]},
    {zoom:1,offset:{x:0,y:0}});
  const at={x:-frame.width/2,y:-frame.height/2};
  const node=createFlowNode(editor,"process",{x:0,y:0})!;
  const before=editor.doc;
  assert(insertWireframe(editor,frame,at,frame.label));
  const id=editor.selectedGroup!;
  const members=editor.doc.flowGroups!.members[id];
  assert(members.length>1);
  const bar=wireframeHeader(editor.doc,id);
  if(frame.variant==="phone")assert.equal(bar,undefined);
  else{
    assert.equal(bar?.variant,frame.variant);
    assert.equal(bar?.text?.text,"");
    assert.equal(bar?.text?.heightMode,"fixed");
    const y=frame.variant==="browser"?27:20;
    assert.equal(hitTest(buildScene(editor.doc),{x:0,y:at.y+y},0),bar!.text!.id);
  }
  assert(members.filter(key=>key!==bar?.text?.id).every(key=>{
    const obj=editor.doc.objects[key];
    return obj.kind==="path"&&!obj.fill&&!obj.interaction;
  }));
  const scene=buildScene(editor.doc);
  assert.equal(hitTest(scene,{x:at.x,y:0},0),members[0]);
  assert.equal(hitTest(scene,{x:0,y:0},0),node.id);
  assert.equal(hitTest(scene,{x:0,y:100},0),undefined);
  const saved=encodeProject(editor.doc,new AssetVault());
  assert.equal(encodeProject(decodeProject(saved).document,new AssetVault()),saved);
  editor.undo();assert.deepEqual(editor.doc,before);
  editor.redo();assert.equal(encodeProject(editor.doc,new AssetVault()),saved);
  assert(insertWireframe(editor,frame,{x:500,y:500},frame.label));
  assert.notEqual(editor.selectedGroup,id);
  assert.deepEqual(editor.doc.flowGroups!.members[id],members);
});

for(const frame of [wireframes[0],wireframes[2]]){
  test(frame.label+" keeps its single line editable through styling, transforms, copy, reopen and undo",()=>{
    const e=new EditorSession({id:"headers",schemaVersion:1,theme:"paper",objects:{},assets:{},order:[]},
      {zoom:1,offset:{x:0,y:0}});
    assert(insertWireframe(e,frame,{x:40,y:80},frame.label));
    const group=e.selectedGroup!,bar=wireframeHeader(e.doc,group)!,item=bar.text!;
    const before=e.doc;
    assert(!saveWireframeField(e,bar,item,"",e.generation));
    assert.equal(e.doc,before);
    const value=frame.variant==="browser"?"https://example.org/"+("产品/".repeat(90)):"文档 — "+("项目计划".repeat(30));
    assert(saveWireframeField(e,bar,item,value,e.generation));
    assert(!saveWireframeField(e,bar,item,"过期输入",e.generation));
    assert.equal(e.selectedGroup,group);
    const draw=buildScene(e.doc).find(g=>g.id===item.id)!.items[0];
    assert(draw.kind==="textBlock"&&draw.clip&&draw.lines.length===1&&draw.lines[0].endsWith("…"));
    assert.equal(wireframeText(e.doc,item.id)?.text.text,value);
    e.undo();assert.deepEqual(e.doc,before);e.redo();
    const style=new SelectionProperties(e);
    assert(style.apply(new Map([["lineColor","#164973"]])));
    for(const key of bar.ids){
      const o=e.doc.objects[key];
      if(o.kind==="path")assert.equal(o.stroke,"#164973");
      else assert(o.kind==="text"&&o.color===item.color);
    }
    const m=similarity({x:30,y:60},Math.PI/2,1.5);
    const changed=new GroupGeometry(e.doc,e.selectedIds).apply(m)!;
    assert(e.commitEdit({label:"transform",patches:[...changed.values()].map(value=>({op:"putObject",value}))},e.generation));
    const moved=wireframeText(e.doc,item.id)!.text;
    assert.equal(moved.fontSize,item.fontSize*1.5);
    assert.equal(hitTest(buildScene(e.doc),m.point(center(item)),0),item.id);
    const vault=new AssetVault();
    assert(duplicateClipboardSelection(e,vault));
    const copy=e.selectedGroup!;
    assert.notEqual(copy,group);
    const next=wireframeHeader(e.doc,copy)!;
    assert.equal(next.text?.text,value);
    assert(saveWireframeField(e,next,next.text!,"",e.generation));
    for(const format of ["legacy","editable"] as const){
      const doc=decodeProject(encodeProject(e.doc,vault,{},format)).document;
      assert.equal(wireframeHeader(doc,group)?.text?.text,value);
      assert.equal(wireframeHeader(doc,copy)?.text?.text,"");
    }
  });

  test(frame.label+" accepts the first edit on an old path-only frame as one transaction",()=>{
    const e=new EditorSession({id:"legacy",schemaVersion:1,theme:"paper",objects:{},assets:{},order:[]},
      {zoom:1,offset:{x:0,y:0}});
    assert(insertWireframe(e,frame,{x:40,y:80},frame.label));
    const group=e.selectedGroup!,original=wireframeHeader(e.doc,group)!.text!;
    assert(e.commitEdit({label:"old",patches:[{op:"removeObject",id:original.id}]},e.generation));
    const before=e.doc,bar=wireframeHeader(e.doc,group)!;
    assert.equal(bar.text,undefined);
    assert.equal(wireframeFieldAt(bar,{x:400,y:320}),undefined);
    const field=wireframeFieldAt(bar,center(original))!;
    assert.deepEqual({...field,id:original.id},original);
    assert(e.setBoardLocks([bar.outline.id],true));
    assert(!saveWireframeField(e,bar,field,"不可修改",e.generation));
    e.undo();
    assert(saveWireframeField(e,bar,field,"欢迎\r\n使用",e.generation));
    assert.equal(wireframeHeader(e.doc,group)?.text?.text,"欢迎 使用");
    e.undo();assert.deepEqual(e.doc,before);
  });
}
