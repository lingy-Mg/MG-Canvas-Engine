import assert from "node:assert/strict";
import test from "node:test";
import type {MindMap} from "../core/document.ts";
import {deleteTopic,planTopicAddition,withTopicInput} from "../features/mindmap.ts";
import {layoutMap,topicAt,topicBox} from "../features/mindmap-layout.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {center} from "../core/similarity.ts";
import {worldToScreen} from "../core/geometry.ts";
import {branchDragLayers} from "../scene/selection.ts";
import {topicPlacement} from "../scene/topic-placement.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import {buildScene} from "../scene/board.ts";
import {MindLayoutMotion,mindReflowDuration as reflowDuration} from "../scene/mindmap-motion.ts";
import {SelectionPainter} from "../renderers/canvas2d/selection-painter.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const basis:MindMap={...mixed.objects["map-a"],origin:{x:0,y:0}};
const add=(map:MindMap,parent:string,id:string)=>planTopicAddition(map,parent,"child",id)!.map;
const row=(rows:readonly LocalTopic[],id:string)=>rows.find(r=>r.topic.id===id)!;
const port=(r:LocalTopic,left:boolean)=>({x:r.box.at.x+(left?0:r.box.width),y:r.box.at.y+r.box.height*(r.depth>=3?1:.5)});
function branch(count:number,collapsed=false,first=0,map=basis,id="child-a"):MindMap{
  const childIds=Array.from({length:count},(_,i)=>id+"-leaf"+(first+i));
  return {...map,topics:{...map.topics,[id]:{...map.topics[id],childIds,collapsed},
    ...Object.fromEntries(childIds.map(id=>[id,{id,text:id,childIds:[],collapsed:false}]))}};
}

test("a repeated display sample reuses its layout and typing never extends an insertion",()=>{
  const motion=new MindLayoutMotion(),after=add(basis,"child-a","draft");
  const typed=withTopicInput(after,"draft","拼音输入",true);
  motion.transition(basis,after,0);
  const first=motion.liveRows(after.id);
  motion.tick(0);assert.equal(motion.liveRows(after.id),first);
  motion.transition(after,typed,60);assert(motion.active);
  motion.tick(140);assert(!motion.active);
  motion.transition(typed,after,150);assert(!motion.active);
  // A delayed frame can leave a finished track in memory before the next input.
  motion.transition(basis,after,200);
  motion.transition(after,typed,350);assert(!motion.active);assert(!motion.liveRows(after.id));
});

test("bulk expansion, collapse and edits on large visible maps land without a frame loop",()=>{
  const motion=new MindLayoutMotion(),one=branch(1),open=branch(48),closed=branch(48,true);
  motion.transition(basis,one,0);assert(motion.active);
  motion.transition(one,open,30);assert(!motion.active);assert(!motion.liveRows(open.id));
  motion.transition(open,closed,60);assert(!motion.active);
  motion.transition(closed,open,90);assert(!motion.active);
  motion.transition(branch(550),branch(551),120);assert(!motion.active);
  const hidden=branch(550,true);
  motion.transition(hidden,add(hidden,"child-b","new"),150);
  assert(motion.active);motion.clear();assert(!motion.active);assert.equal(motion.layouts.size,0);
});

test("switching equally sized branches counts both arrivals and departures",()=>{
  for(const count of [17,480]){
    const before=branch(count,false,0,branch(count,true),"child-b");
    const after=branch(count,true,0,branch(count),"child-b");
    assert.equal(layoutMap(before).length,layoutMap(after).length);
    const motion=new MindLayoutMotion();
    motion.transition(before,after,0);
    assert(!motion.active);assert(!motion.layouts.size);assert(!motion.liveRows(before.id));
  }
});

test("an interrupted edit counts all sampled rows against both per-frame limits",()=>{
  for(const [before,between,after] of [
    [branch(48),branch(28),branch(8)], // 20 still leaving and another 20 removed.
    [branch(8),branch(28),branch(48)], // 20 still appearing and another 20 inserted.
    [branch(500),branch(490),branch(500,false,-10)], // Only 20 fade, but 513 would be painted.
  ]){
    const motion=new MindLayoutMotion();
    motion.transition(before,between,0);motion.tick(40);
    assert(motion.active);assert.equal(motion.liveRows(before.id)?.length,layoutMap(between).length);
    motion.transition(between,after,40);
    assert(!motion.active);assert(!motion.layouts.size);assert(!motion.liveRows(before.id));
  }
});

test("the drop label stays anchored while its emphasis settles or reduced motion takes over",()=>{
  const camera={zoom:1,offset:{x:20,y:200}},editor=new EditorSession(mixed,camera);
  const map=mixed.objects["map-a"],motion=new MindLayoutMotion(),mind=new MindMapInput(editor,()=>map.id,()=>{});
  const at=(id:string)=>worldToScreen(center(topicBox(map,id)!.box),camera);
  mind.down(1,"mouse",at("child-a"));mind.move(1,at("child-b"));
  const hint=mind.decor();assert(hint.drop?.valid);
  const painter=new SelectionPainter();
  function paint(now:number,allow:boolean){
    const state=motion.decorate(hint,now,allow)!;
    let label:number[]=[];
    const c=new Proxy({measureText:()=>({width:40}),translate:(...xy:number[])=>{label=xy;}},
      {get:(target,key)=>Reflect.get(target,key)??(()=>{})}) as unknown as CanvasRenderingContext2D;
    painter.draw({c,camera,r:1,w:800,h:500,theme:"light",scene:[],selected:[],mind:state});
    assert(label.length);return label;
  }
  const start=paint(0,true);assert(motion.animatingHint);
  assert.deepEqual(paint(90,true),start);assert(!motion.animatingHint);
  motion.clear();paint(100,true);assert(motion.animatingHint);
  assert.deepEqual(paint(120,false),start);assert(!motion.animatingHint);
  assert.deepEqual(paint(125,true),start);assert(!motion.animatingHint);
});

test("the grabbed branch follows the pointer in transformed maps and the final sample hands off to reflow only once",()=>{
  const map:MindMap={...add(basis,"child-a","leaf"),layout:"org",structureOptions:{orgDirection:"up"},
    origin:{x:30,y:55},boardTransform:{scale:1.5,rotation:Math.PI/2}};
  const e=new EditorSession({...mixed,objects:{...mixed.objects,[map.id]:map}},{zoom:2,offset:{x:75,y:98}});
  const motion=new MindLayoutMotion(),mind=new MindMapInput(e,()=>map.id,()=>{});
  const at=(id:string)=>worldToScreen(center(topicBox(map,id)!.box),e.camera);
  const start=at("child-a"),over=at("child-b"),blank={x:start.x+400,y:start.y+330};
  const before=e.doc;
  assert(mind.down(1,"touch",start));
  mind.move(1,{...start,x:start.x+8});assert(!mind.decor().drag);
  mind.move(1,blank);
  const drag=mind.decor().drag!;
  assert(!mind.decor().drop);
  assert.deepEqual(drag.source.ids,new Set(["child-a","leaf"]));
  const {base,branch}=branchDragLayers(drag);
  assert(branch&&base);
  assert.equal(branch.items.filter(item=>item.kind==="path").length,1);
  const faded=base.items.filter(item=>item.kind==="nodeLabel"&&item.topicAlpha!==undefined);
  assert.equal(faded.length,2);
  for(const id of drag.source.ids){
    const item=branch.items.find(item=>item.kind==="box"&&item.topicId===id);
    assert(item?.kind==="box");
    const p=worldToScreen(center(item.box),e.camera);
    assert.equal(p.x-at(id).x,400);assert.equal(p.y-at(id).y,330);
  }
  mind.move(1,{...over,x:over.x-5});
  const preview=mind.decor();
  assert(preview.drop?.valid&&preview.drag);assert.equal(preview.drag.source,drag.source);
  const again=branchDragLayers(preview.drag);
  assert.equal(again.base,base);assert.equal(topicPlacement(again.branch!)?.local,topicPlacement(branch)?.local);
  assert.equal(e.doc,before);
  e.listen(change=>{
    if(change&&mind.releasing)motion.transition(map,e.doc.objects[map.id] as MindMap,0,mind.releasing);
  });
  mind.up(1,over);
  assert(!mind.releasing&&!mind.drag);assert.equal(e.history.past.length,1);
  const initial=motion.liveRows(map.id)!;
  assert.deepEqual(worldToScreen(center(topicBox(map,"child-a",initial)!.box),e.camera),over);
  assert.deepEqual(row(initial,"child-b").box,row(layoutMap(map),"child-b").box);
  motion.tick(70);assert.notDeepEqual(row(motion.liveRows(map.id)!,"leaf").box,row(initial,"leaf").box);
  motion.tick(reflowDuration);assert(!motion.active);e.undo();assert.equal(e.doc,before);assert(!motion.active);
});

test("target emphasis reverses without lagging the grab, cancellation glides home and never writes history",()=>{
  const e=new EditorSession(mixed,{zoom:1,offset:{x:0,y:0}}),map=mixed.objects["map-a"];
  const mind=new MindMapInput(e,()=>map.id,()=>{}),motion=new MindLayoutMotion();
  const start=center(topicBox(map,"child-a")!.box),over=center(topicBox(map,"child-b")!.box);
  mind.onReturn=drag=>motion.transition(map,map,100,drag);
  assert(mind.down(1,"mouse",start));mind.move(1,over);
  const hint=mind.decor();
  assert(hint.drop?.valid);assert.equal(motion.decorate(hint,0,true)?.dropFocus,0);
  const mid=motion.decorate(hint,35,true)!.dropFocus!;
  assert(mid>0&&mid<1&&motion.animatingHint);
  const away={x:1000,y:700};
  mind.move(1,away);
  const moving=mind.decor();
  assert.equal(motion.decorate(moving,40,true)?.dropFocus,mid);
  assert(motion.decorate(moving,70,true)!.dropFocus!<mid);
  assert.equal(motion.decorate(hint,80,false)?.dropFocus,1);assert(!motion.animatingHint);
  mind.up(1,away);assert(!mind.drag);
  assert.deepEqual(center(topicBox(map,"child-a",motion.liveRows(map.id))!.box),away);
  motion.tick(100+reflowDuration);assert(!motion.active);assert.equal(e.history.past.length,0);
  assert(mind.down(2,"mouse",start));mind.move(2,over);mind.cancelPointer(true);
  assert(!mind.up(2,over));assert(!mind.decor().drag);assert(motion.active);assert.equal(e.history.past.length,0);
});

test("new themes unfold from the parent's port on either side while siblings and all curve endpoints share the displayed layout",()=>{
  for(const [side,branch] of [["right","child-a"],["left","child-b"]] as const){
    const before=add(basis,branch,"sibling"),after=add(before,branch,"fresh"),motion=new MindLayoutMotion();
    const goal=layoutMap(after),initial=layoutMap(before);
    motion.transition(before,after,0);
    const added=motion.liveRows(after.id)!.find(r=>r.topic.id==="fresh")!;
    assert.equal(added.alpha,0);assert.equal(added.box.width,0);assert.deepEqual(added.box.at,port(row(initial,branch),side==="left"));
    motion.tick(70);const rows=motion.liveRows(after.id)!,child=rows.find(r=>r.topic.id==="fresh")!;
    assert(child.alpha!>0&&child.alpha!<1);assert(child.box.width>0&&child.box.width<row(goal,"fresh").box.width);
    assert.notDeepEqual(row(rows,"sibling").box,row(initial,"sibling").box);
    assert.notDeepEqual(row(rows,"sibling").box,row(goal,"sibling").box);
    const items=buildScene(mixed,{objects:new Map([[after.id,after]]),topicLayouts:motion.layouts},[after.id])[0].items;
    const curve=items.find(p=>p.kind==="path"&&p.topicAlpha===child.alpha);
    assert(curve?.kind==="path");assert.deepEqual(curve.points[0],port(row(rows,branch),side==="left"));
    assert.deepEqual(curve.points.at(-1),port(child,side!=="left"));
    const continued=add(after,"fresh","deep");motion.transition(after,continued,70);
    assert.deepEqual(row(motion.liveRows(after.id)!,"fresh").box,child.box);
    const renamed=withTopicInput(continued,"deep","现场输入的中文和 123456",true);
    motion.transition(continued,renamed,100);
    assert.equal(row(motion.liveRows(after.id)!,"deep").topic.text,"现场输入的中文和 123456");
    motion.tick(70+reflowDuration);assert(!motion.active);
    motion.transition(renamed,renamed,330);assert(!motion.active);
  }
});

test("a removed subtree and its curves recede together, leave hit testing immediately, and undo smoothly reverses the sampled poses",()=>{
  const before=add(add(add(basis,"child-b","keep"),"child-b","branch"),"branch","tip");
  const doc={...mixed,objects:{...mixed.objects,[before.id]:before}};
  const e=new EditorSession(doc,{offset:{x:0,y:0},zoom:1}),start=e.doc;
  assert.equal(deleteTopic(e,{mapId:before.id,topicId:"branch"}),"child-b");
  const after=e.doc.objects[before.id] as MindMap,motion=new MindLayoutMotion();
  motion.transition(before,after,0);motion.tick(65);
  const rows=motion.layouts.get(before.id)!,leaving=rows.filter(r=>r.retiring),live=motion.liveRows(before.id)!;
  assert.deepEqual(leaving.map(r=>r.topic.id),["branch","tip"]);
  assert.deepEqual(live.map(r=>r.topic.id),layoutMap(after).map(r=>r.topic.id));
  const group=buildScene(e.doc,{objects:new Map(),topicLayouts:motion.layouts},[before.id])[0];
  assert.equal(group.picks.length,live.length);assert.deepEqual(group.topicIds,live.map(r=>r.topic.id));
  assert.equal(group.items.filter(i=>i.kind==="path"&&i.topicAlpha!==undefined).length,2);
  for(const v of leaving){
    assert(v.box.width>0&&v.box.width<row(layoutMap(before),v.topic.id).box.width);
    assert.notEqual(topicAt(after,v.box.at,0,live)?.topicId,v.topic.id);
  }
  e.undo();assert.equal(e.doc,start);motion.transition(after,before,65);
  const reversed=motion.liveRows(before.id)!;
  for(const v of leaving){
    const revived=reversed.find(r=>r.topic.id===v.topic.id)!;
    assert.deepEqual(revived.box,v.box);assert.equal(revived.alpha,v.alpha);assert(!revived.retiring);
  }
  motion.tick(90);assert(row(motion.liveRows(before.id)!,"tip").box.width>row(rows,"tip").box.width);
  motion.tick(65+reflowDuration);assert(!motion.active);assert.equal(e.history.past.length,0);
});
