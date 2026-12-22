import {test} from "node:test";
import assert from "node:assert/strict";
import {localToWorld,PORT_IDS,portWorld,worldToScreen,type Point} from "../core/geometry.ts";
import {EditorSession} from "../session/editor.ts";
import {cornerPoint,RESIZE_CORNERS} from "../session/resize.ts";
import {isNodeBox,nodeButton,nodeProbe,nodeRadius} from "../session/node-handles.ts";
import {FlowInput} from "../features/flow-input.ts";
import {newCard} from "../features/card-content.ts";
import {mixed} from "./fixtures/mixed.ts";

const camera={zoom:1,offset:{x:450,y:260}};
const shape=mixed.objects["shape-start"];
const side={north:"n",east:"e",south:"s",west:"w"} as const;
const close=(a:Point,b:Point)=>assert(Math.hypot(a.x-b.x,a.y-b.y)<1e-6);

test("flow node actions stay separate in local axes at all zooms, including tiny nodes",()=>{
  assert(!isNodeBox(newCard("sticky",{x:0,y:0},"便签")));
  assert(!isNodeBox(mixed.objects.picture));
  for(const zoom of [.05,.25,1,2.5,16])for(const rotation of [0,.57,Math.PI/2,-2.4])for(const touch of [false,true]){
    const box={...shape,rotation},cam={...camera,zoom};
    const hit=(point:Point)=>nodeProbe(box,cam,point,touch);
    const center=worldToScreen(localToWorld({x:box.width/2,y:box.height/2},box),cam);
    assert.deepEqual(hit(center),{});
    for(const corner of RESIZE_CORNERS){
      const anchor=worldToScreen(cornerPoint(box,corner),cam);
      assert.equal(hit(anchor).control,corner);
    }
    const button=nodeButton(box,cam,"rotate",touch);
    assert.equal(hit(button).control,"rotate");
    const corner=worldToScreen(cornerPoint(box,"ne"),cam);
    for(let t=0;t<=1;t+=.05)assert(hit({x:corner.x+(button.x-corner.x)*t,y:corner.y+(button.y-corner.y)*t}).turn);
    for(const id of PORT_IDS){
      const mid=worldToScreen(cornerPoint(box,side[id]),cam);
      assert.equal(hit(mid).control,side[id]);
      const outside=nodeButton(box,cam,id,touch);
      assert(Math.abs(Math.hypot(outside.x-mid.x,outside.y-mid.y)-(touch?44:24))<1e-6);
      assert.deepEqual(hit(outside),{port:id,onPort:true});
      for(let t=0;t<=1;t+=.05)assert.equal(hit({x:mid.x+(outside.x-mid.x)*t,y:mid.y+(outside.y-mid.y)*t}).port,id);
    }
  }
});

test("the actual rounded corner is draggable even at high magnification",()=>{
  const box={...shape,cornerRadius:28,rotation:.85},cam={...camera,zoom:16};
  const inset=nodeRadius(box,cam.zoom)*(1-Math.SQRT1_2)/cam.zoom;
  const point=worldToScreen(localToWorld({x:box.width-inset,y:inset},box),cam);
  assert.equal(nodeProbe(box,cam,point).control,"ne");
});

test("low zoom keeps the body movable even inside the normal port tolerance",()=>{
  const cam={...camera,zoom:.05},editor=new EditorSession(mixed,cam);
  const flow=new FlowInput(editor,()=>shape.id);
  editor.select(shape.id);
  const center=worldToScreen(localToWorld({x:60,y:28},shape),cam);
  flow.move(1,center);
  assert.deepEqual(flow.decor().markers,[]);
  assert(!flow.down(1,"mouse",center));
  assert(!flow.down(2,"touch",center));
});

test("moving from a selected edge to the floating button shows one port, then connects at the real anchor",()=>{
  const editor=new EditorSession(mixed,camera),flow=new FlowInput(editor,()=>undefined);
  const before=editor.doc;
  editor.select(shape.id);
  assert.deepEqual(flow.decor().markers,[]);
  const start=worldToScreen(portWorld(shape,shape.shape,"east"),camera);
  const button=nodeButton(shape,camera,"east",false);
  flow.move(1,start,false,true);
  const edge=flow.decor();
  assert.equal(edge.markers.length,1);
  assert.equal(edge.draft,undefined);
  close(worldToScreen(edge.markers[0].point,camera),button);
  flow.move(1,button);
  assert(flow.overButton);
  const dest=mixed.objects["shape-choice"];
  const end=worldToScreen(portWorld(dest,dest.shape,"west"),camera);
  assert(flow.down(1,"mouse",button));
  flow.move(1,end);
  const preview=flow.decor();
  close(worldToScreen(preview.draft![0],camera),start);
  assert.deepEqual(preview.markers.map(m=>m.kind),["origin","input"]);
  assert(flow.up(1,end));
  const wire=editor.doc.objects[editor.selection!];
  assert(wire.kind==="connector");
  assert.deepEqual(wire.from,{kind:"anchor",objectId:shape.id,portId:"east"});
  assert.deepEqual(wire.to,{kind:"anchor",objectId:dest.id,portId:"west"});
  editor.undo();assert.equal(editor.doc,before);
});

test("hover survives the gap, cancels cleanly and does not steal a neighboring node",()=>{
  const editor=new EditorSession(mixed,camera);
  const before=editor.doc;
  const east=worldToScreen(cornerPoint(shape,"e"),camera);
  const button=nodeButton(shape,camera,"east",false);
  let other=false;
  const flow=new FlowInput(editor,p=>other?"shape-choice":p.x<=east.x?shape.id:undefined);
  flow.move(1,{x:east.x-12,y:east.y});
  for(let x=east.x;x<=button.x;x++){
    flow.move(1,{x,y:east.y});
    assert.equal(flow.decor().markers.filter(m=>m.floating).length,1);
  }
  assert(flow.down(1,"mouse",button));
  flow.move(1,{x:button.x+90,y:button.y+130});
  flow.up(1,button);
  assert(!flow.working);assert.equal(editor.doc,before);
  editor.select(shape.id);other=true;
  flow.move(1,button);assert(!flow.overButton);
  assert(!flow.down(1,"mouse",button));
});

test("tap or pen selection exposes four displaced controls, Connect still exposes the real ports",()=>{
  for(const type of ["touch","pen"]){
    const editor=new EditorSession(mixed,camera),flow=new FlowInput(editor,()=>undefined);
    const center=worldToScreen(localToWorld({x:60,y:28},shape),camera);
    assert(!flow.down(1,type,center));
    editor.select(shape.id);
    const buttons=flow.decor().markers;
    assert.equal(buttons.length,4);
    for(const [i,id] of PORT_IDS.entries()){
      const button=nodeButton(shape,camera,id,true);
      close(worldToScreen(buttons[i].point,camera),button);
      assert(flow.down(1,type,button));
      const action=flow.pointer!.action;assert(action.kind==="new");
      assert.deepEqual(action.from,{kind:"anchor",objectId:shape.id,portId:id});
      flow.cancelPointer();
    }
    flow.setMode("connect");
    const marks=flow.decor().markers;
    assert(!marks.some(m=>m.floating));
    assert(marks.some(m=>m.point.x===shape.at.x+shape.width&&m.point.y===shape.at.y+shape.height/2));
  }
});
