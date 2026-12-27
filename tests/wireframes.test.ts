import {test} from "node:test";
import assert from "node:assert/strict";
import {EditorSession} from "../session/editor.ts";
import {wireframes,insertWireframe} from "../features/wireframes.ts";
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
  assert(members.every(key=>{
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
