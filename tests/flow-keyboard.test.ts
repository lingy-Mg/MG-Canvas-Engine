import { test } from "node:test";
import assert from "node:assert/strict";
import { demo } from "../app/demo.ts";
import { EditorSession } from "../session/editor.ts";
import { addDownstream, downstreamCenter,planDownstream } from "../features/flow-keyboard.ts";
import {FlowInput} from "../features/flow-input.ts";
import {addWaypoint,setConnectorEnd,shapePreset} from "../features/flow.ts";
import { boxBounds,portWorld } from "../core/geometry.ts";
import {DEFAULT_SHAPE_STROKE,resolveEndpoint} from "../core/document.ts";
import {buildScene} from "../scene/board.ts";
import { SceneProjection } from "../scene/projector.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {AssetVault} from "../features/image-assets.ts";
import type {BoardDocument,Connector,ShapeObject} from "../core/document.ts";

const camera={zoom:1,offset:{x:0,y:0}};
function tabPair(decision=false){
  const parent=shapePreset(decision?"decision":"process",{x:0,y:0},"parent");
  const editor=new EditorSession({...demo,order:[parent.id],objects:{parent}},camera);
  const line=addDownstream(editor,parent,()=>false)!;
  const child=editor.doc.objects[editor.selection!];assert(child.kind==="shape");
  return {editor,parent,child,line};
}
const rotate=(e:EditorSession,id:string,rotation:number)=>{
  e.select(id);
  const node=e.doc.objects[id];assert(node.kind==="shape");
  assert(e.transformSelection({...node.at,shapeStyle:{rotation,strokeWidth:node.strokeWidth??DEFAULT_SHAPE_STROKE}}));
};
const edge=(e:EditorSession,id:string)=>e.doc.objects[id] as Connector;

test("turning the middle step previews and commits both nearest ports in one edit, cancel leaves no trace",()=>{
  const {editor:e,child,line}=tabPair(),out=addDownstream(e,child,()=>false)!;
  e.select(child.id);
  const before=e.history,scene=new SceneProjection(e.doc);
  const x=child.at.x+child.width/2,y=child.at.y+child.height/2,start={x,y:y-70},end={x:x+70,y};
  const turn=()=>{e.down(1,"mouse",start,child.id,false,false,{id:child.id,rotate:true});e.move(1,end);};
  turn();const shown=scene.all(scene.overlay(e.preview));assert.equal(e.history,before);
  e.pointerCancelled(1);assert(!e.preview);assert.equal(e.history,before);
  turn();e.up(1,end);assert.deepEqual(e.selectedIds,[child.id]);
  assert.deepEqual(edge(e,line.id),{...line,to:{kind:"anchor",objectId:child.id,portId:"south"}});
  assert.deepEqual(edge(e,out.id),{...out,from:{kind:"anchor",objectId:child.id,portId:"north"}});
  assert.deepEqual(buildScene(e.doc),shown);
  const after=e.doc;e.undo();assert.equal(e.doc,before.doc);e.redo();assert.equal(e.doc,after);
});

test("dragging either end fixes only that local port, including on a decision and after reopening",()=>{
  for(const decision of [false,true])for(const field of ["from","to"] as const){
    const {editor:e,parent,child,line}=tabPair(decision);
    assert.equal(line.autoPorts,"both");
    const node=field==="from"?parent:child,other=field==="from"?child:parent;
    const flow=new FlowInput(e,()=>undefined),target=portWorld(node,node.shape,"north");
    e.select(line.id);assert(flow.down(1,"mouse",resolveEndpoint(e.doc,line[field])!));
    flow.move(1,target);assert(flow.up(1,target));
    const fixed=edge(e,line.id),opposite=field==="from"?"to":"from";
    assert.deepEqual(fixed[field],{kind:"anchor",objectId:node.id,portId:"north"});
    assert.equal(fixed.autoPorts,opposite);
    const reopened=new EditorSession(decodeProject(encodeProject(e.doc,new AssetVault())).document,camera);
    rotate(reopened,node.id,Math.PI);rotate(reopened,other.id,Math.PI);
    assert.deepEqual(edge(reopened,line.id)[field],fixed[field]);
    assert.deepEqual(edge(reopened,line.id)[opposite],{kind:"anchor",objectId:other.id,portId:field==="from"?"east":"west"});
    assert.equal(edge(reopened,line.id).autoPorts,opposite);
  }
});

test("rotation uses the adjacent bend, keeps its coordinates and respects protected or explicit bindings",()=>{
  const {editor:e,child,line}=tabPair();
  const pin={x:child.at.x+child.width/2,y:200};
  assert(addWaypoint(e,line.id,pin));rotate(e,child.id,Math.PI/2);
  assert.deepEqual(edge(e,line.id).to,{kind:"anchor",objectId:child.id,portId:"east"});
  assert.deepEqual(edge(e,line.id).waypoints,[pin]);
  const locked=edge(e,line.id);e.setLayerLocks([line.id],true);
  rotate(e,child.id,Math.PI);assert.strictEqual(edge(e,line.id),locked);
  const old=new EditorSession(demo,camera);rotate(old,"flow-source",Math.PI);
  assert.deepEqual(old.doc.objects["flow-arrow"],demo.objects["flow-arrow"]);
});

test("each end can be fixed at its current port and undo restores just the last automatic end",()=>{
  const {editor:e,parent,child,line}=tabPair();
  assert(setConnectorEnd(e,line.id,"from",line.from));
  assert.equal(edge(e,line.id).autoPorts,"to");
  assert(setConnectorEnd(e,line.id,"to",line.to));
  const fixed=edge(e,line.id);assert.equal(fixed.autoPorts,undefined);
  e.undo();assert.equal(edge(e,line.id).autoPorts,"to");e.redo();
  rotate(e,parent.id,Math.PI/2);rotate(e,child.id,-Math.PI/2);
  assert.deepEqual(edge(e,line.id),fixed);
});

test("group rotation keeps the internal ports and previews the external connection without selecting it",()=>{
  const {editor:e,parent,child,line}=tabPair(),outside=addDownstream(e,child,()=>false)!;
  e.select(parent.id);e.select(child.id,true);assert(e.groupSelection());
  const id=e.transformableGroup!,scene=new SceneProjection(e.doc),before=e.doc;
  const frame=e.groupFrame(id,()=>scene.selectedBounds(e.selectedIds))!;
  const x=frame.at.x+frame.width/2,y=frame.at.y+frame.height/2,end={x:x+90,y};
  e.down(1,"mouse",{x,y:y-90},id,false,false,{id,groupBox:frame,rotate:true});
  e.move(1,end);const shown=scene.all(scene.overlay(e.preview));
  e.up(1,end);assert.deepEqual(edge(e,line.id),line);
  assert.deepEqual(edge(e,outside.id).from,{kind:"anchor",objectId:child.id,portId:"north"});
  assert(!e.selectedIds.includes(outside.id));assert.deepEqual(buildScene(e.doc),shown);
  e.undo();assert.deepEqual(e.doc,before);
});

test("diamond Tab creates opposite labelled branches, fills either missing answer and preserves incoming and custom edges",()=>{
  const source=demo.objects["flow-decision"];assert(source.kind==="shape");
  const fixture=demo.objects["flow-arrow"] as Connector;
  const custom:Connector={...fixture,id:"manual",label:"稍后重试",from:{kind:"anchor",objectId:source.id,portId:"south"},to:{kind:"free",point:{x:80,y:190}}};
  const doc:BoardDocument={...demo,order:[...demo.order,custom.id],objects:{...demo.objects,[custom.id]:custom}};
  const editor=new EditorSession(doc,camera),before=editor.doc,vault=new AssetVault();
  const create=()=>addDownstream(editor,source,()=>false);
  const yes=create()!;assert.equal(yes.routing,"curve");assert.equal(yes.portCurve,true);assert.equal(yes.label,"Yes");assert.deepEqual(yes.from,{kind:"anchor",objectId:source.id,portId:"east"});
  const yn=editor.doc.objects[editor.selection!];assert(yn.kind==="shape"&&yn.at.x>source.at.x+source.width);
  const one=editor.doc,no=create()!;assert.equal(no.routing,"curve");assert.equal(no.portCurve,true);assert.equal(no.label,"No");assert.deepEqual(no.from,{kind:"anchor",objectId:source.id,portId:"west"});
  const nn=editor.doc.objects[editor.selection!];assert(nn.kind==="shape"&&nn.at.x+nn.width<source.at.x);
  assert.deepEqual(editor.doc.objects[custom.id],custom);assert.deepEqual(editor.doc.objects[fixture.id],fixture);
  assert.equal(create(),undefined);const both=editor.doc;
  assert.deepEqual(decodeProject(encodeProject(both,vault)).document,JSON.parse(JSON.stringify(both)));
  editor.undo();assert.strictEqual(editor.doc,one);editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();editor.redo();assert.strictEqual(editor.doc,both);
  const reverse:Connector={...custom,id:"reject",from:{kind:"anchor",objectId:source.id,portId:"north"},label:" no "};
  const seeded=new EditorSession({...doc,objects:{...doc.objects,reject:reverse},order:[...doc.order,"reject"]},camera);
  const added=addDownstream(seeded,source,()=>false)!;assert.equal(added.label,"Yes");assert.deepEqual(added.from,{kind:"anchor",objectId:source.id,portId:"south"});
  const target=seeded.doc.objects[seeded.selection!];assert(target.kind==="shape"&&target.at.y>source.at.y+source.height);
});

test("Tab downstream fills nearby empty space, selects the new node, and fully undoes in one step",()=>{
  const before=new EditorSession(demo,camera).doc;
  const editor=new EditorSession(before,camera);
  const source=editor.doc.objects["flow-source"];assert(source.kind==="shape");
  editor.select(source.id);
  const scene=new SceneProjection(editor.doc);
  const occupied=(area:ReturnType<typeof boxBounds>)=>scene.query(area).some(g=>editor.doc.objects[g.id].kind!=="connector");
  const line=addDownstream(editor,source,occupied);assert(line);
  assert.equal(editor.history.past.length,1);
  const node=editor.doc.objects[editor.selection!];assert(node.kind==="shape");
  assert.notEqual(node.id,source.id);
  assert.equal(occupied(boxBounds(node)),false);
  assert.deepEqual(line.from,{kind:"anchor",objectId:source.id,portId:"east"});
  assert.equal(line.to.kind==="anchor"&&line.to.objectId,node.id);
  editor.undo();
  assert.equal(editor.doc.objects[node.id],undefined);
  assert.equal(editor.doc.objects[line.id],undefined);
  editor.redo();
  assert(editor.doc.objects[node.id]&&editor.doc.objects[line.id]);
});

test("downstream placement is rightward and aligned if unblocked, scans bounded alternatives",()=>{
  const source=demo.objects["flow-source"];assert(source.kind==="shape");
  const box=boxBounds(source),size={width:136,height:62};
  const first=downstreamCenter(source,size,()=>false)!;
  assert(first.x-size.width/2>box.max.x);
  assert.equal(first.y,(box.max.y+box.min.y)/2);
  let attempts=0;
  const next=downstreamCenter(source,size,()=>++attempts===1)!;
  assert.notDeepEqual(next,first);
  assert.equal(downstreamCenter(source,size,()=>true),undefined);
});

test("pointer-directed Tab uses local ports on straight and rotated nodes and places each child outwards",()=>{
  const seed=demo.objects["flow-source"];assert(seed.kind==="shape");
  for(const rotation of [0,.57,Math.PI/2]){
    const shape:ShapeObject={...seed,rotation};
    const doc:BoardDocument={...demo,objects:{[shape.id]:shape},order:[shape.id]};
    const center={x:shape.at.x+shape.width/2,y:shape.at.y+shape.height/2};
    for(const side of ["west","north","east","south"] as const){
      const aim=portWorld(shape,shape.shape,side);
      const plan=planDownstream(doc,shape,()=>false,"child","link",aim)!;
      assert.equal(plan.line.routing,"curve");assert.equal(plan.line.portCurve,true);
      assert.equal(plan.line.from.kind==="anchor"&&plan.line.from.portId,side);
      const delta={x:plan.node.at.x+plan.node.width/2-aim.x,y:plan.node.at.y+plan.node.height/2-aim.y};
      assert(delta.x*(aim.x-center.x)+delta.y*(aim.y-center.y)>0);
      assert(Math.abs(delta.x*(aim.y-center.y)-delta.y*(aim.x-center.x))<Math.max(shape.width,shape.height));
    }
    for(const aim of [undefined,center])assert.equal((planDownstream(doc,shape,()=>false,"child","link",aim)!.line.from as {portId:string}).portId,"east");
  }
});

test("first Yes follows the chosen exit and the missing No always takes its opposite",()=>{
  const shape=demo.objects["flow-decision"];assert(shape.kind==="shape");
  const editor=new EditorSession(demo,camera),aim=portWorld(shape,"diamond","north");
  const yes=addDownstream(editor,shape,()=>false,aim)!,no=addDownstream(editor,shape,()=>false,aim)!;
  assert.deepEqual([yes.label,yes.from.kind==="anchor"&&yes.from.portId,no.label,no.from.kind==="anchor"&&no.from.portId],["Yes","north","No","south"]);
});
