import {test} from "node:test";
import assert from "node:assert/strict";
import {createHistory,isValidatedHistoryDocument,diffDocuments,dispatch,redo,undo} from "../core/history.ts";
import type {History,HistoryResult,Patch} from "../core/history.ts";
import {assertDocument,DocumentValidationError,resolveEndpoint,prepareGeometryCopy,discardGeometryCopy} from "../core/document.ts";
import {prepareConnections,incident} from "../core/connection-index.ts";
import type {BoardObject,Connector,MindMap,ShapeObject} from "../core/document.ts";
import {rectBetween} from "../core/geometry.ts";
import {hitTest,marqueeHit} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {withTopicCompletion} from "../features/mindmap-completion.ts";
import {withTopicDate} from "../features/mindmap.ts";
import {largeBoard} from "./fixtures/large-board.ts";
import {mixed} from "./fixtures/mixed.ts";
import {viewportBoard} from "./fixtures/viewport-access.ts";

const p=(x:number,y:number)=>({x,y});
test("a complete projection can certify an empty edge index without masking later links",()=>{
  const sample=viewportBoard(10010);
  const items=Object.values(sample.objects).filter(o=>o.kind!=="connector");
  assert(items.length>=10000);
  const h=createHistory({...sample,order:items.map(o=>o.id),objects:Object.fromEntries(items.map(o=>[o.id,o]))});
  const idx=new SceneProjection(h.doc);
  assert(prepareConnections(h.doc).next().done);
  assert.equal(incident(h.doc).size,0);
  const edge=sample.objects.edge;
  assert(edge.kind==="connector");
  const result=dispatch(h,{label:"link",patches:[{op:"putObject",value:edge}]});
  idx.update(result.state.doc,result.changeSet);
  assert.deepEqual(incident(result.state.doc).get("glass"),["edge"]);
  assert.equal(incident(h.doc).size,0);
});
test("large geometry batches use a single immutable snapshot even on interrupted preparation",()=>{
  const sample=largeBoard(2200).document;
  const h=createHistory({...sample,order:[...sample.order].reverse()});
  const patches=Object.values(h.doc.objects).filter(o=>o.kind==="shape").slice(0,513)
    .map(value=>({op:"putObject" as const,value:{...value,at:p(value.at.x+18,value.at.y)}}));
  const ref=dispatch(h,{label:"full",patches:[...patches,{op:"setOrder",ids:h.doc.order}]});
  const edges=prepareConnections(h.doc);edges.next();
  const links=incident(h.doc);
  for(const _ of edges){}
  assert.equal(links,incident(h.doc));
  for(const mode of ["ready","interrupted","discard"]){
    assert(isValidatedHistoryDocument(h.doc));
    const draft=prepareGeometryCopy(h.doc);
    assert(!draft.next().done);
    if(mode==="ready")for(const _ of draft){}
    if(mode==="discard")discardGeometryCopy(h.doc);
    const result=dispatch(h,{label:"move",patches});
    assert(draft.next().done);
    assert.equal(result.state.past.at(-1)?.kind,"geometry");
    assert.deepEqual(result.state.doc,ref.state.doc);
    assert.deepEqual(Object.keys(result.state.doc.objects),Object.keys(h.doc.objects));
    assert(Object.isFrozen(result.state.doc.objects));
    const back=undo(result.state);
    assert.equal(back.state.doc,h.doc);
    assert.deepEqual(redo(back.state).state.doc,result.state.doc);
  }
  const last=patches.at(-1)!.value;
  assert.throws(()=>dispatch(h,{label:"bad",patches:[...patches.slice(0,-1),
    {op:"putObject",value:{...last,width:-1}}]}),DocumentValidationError);
});
const apply=(h:History,...patches:Patch[])=>dispatch(h,{label:"test",patches});
const shape=(o:BoardObject):ShapeObject=>{assert(o.kind==="shape");return o;};
const line=(o:BoardObject):Connector=>{assert(o.kind==="connector");return o;};
const map=(o:BoardObject):MindMap=>{assert(o.kind==="mindmap");return o;};
function equivalent(index:SceneProjection,next:HistoryResult){
  const rebuilt=new SceneProjection(next.state.doc);
  assert.deepEqual(index.all(),rebuilt.all());
  for(const limits of [rectBetween(p(-300,-100),p(145,170)),rectBetween(p(-20000,-20000),p(20000,20000)),rectBetween(p(2400,-450),p(4000,260))]){
    assert.deepEqual(index.query(limits),rebuilt.query(limits));
    assert.deepEqual(marqueeHit(index.query(limits),limits),marqueeHit(rebuilt.query(limits),limits));
  }
}
test("incremental shape resize/move updates attached line, not its stored pins; undo/redo match rebuild",()=>{
  const initial=createHistory(largeBoard(1500).document),s=shape(initial.doc.objects["s-0"]);
  const index=new SceneProjection(initial.doc),unrelated=index.all().find(g=>g.id==="s-1")!;
  const moved=apply(initial,{op:"putObject",value:{...s,at:p(2600,-350),height:s.height+12}});
  assert.deepEqual(index.update(moved.state.doc,moved.changeSet),{mode:"incremental",projected:2});
  equivalent(index,moved);
  assert.strictEqual(index.all().find(g=>g.id==="s-1"),unrelated);
  assert.strictEqual(moved.state.doc.objects["l-6"],initial.doc.objects["l-6"]);
  assert(!index.query(rectBetween(p(-4,-4),p(112,54))).some(g=>g.id==="s-0"));
  assert(index.query(rectBetween(p(2590,-370),p(2760,-240))).some(g=>g.id==="s-0"));
  const before=undo(moved.state);
  assert.deepEqual(index.update(before.state.doc,before.changeSet),{mode:"incremental",projected:2});equivalent(index,before);
  const after=redo(before.state);index.update(after.state.doc,after.changeSet);equivalent(index,after);
});
test("the last 100 geometry steps undo and redo after their object tables are collected",t=>{
  const original=createHistory(largeBoard(1500).document),id="s-0";
  const initial=apply(original,{op:"setOrder",ids:[...original.doc.order].reverse()}).state;
  const objectKeys=Object.keys(initial.doc.objects);
  assert.notDeepEqual(objectKeys,initial.doc.order);
  const before=shape(initial.doc.objects[id]);
  let state=initial;
  for(let step=1;step<=125;step++){
    const current=shape(state.doc.objects[id]);
    state=apply(state,{op:"putObject",value:{...current,at:p(before.at.x-step,before.at.y)}}).state;
  }
  assert.equal(state.past.length,100);
  assert(state.past.every(frame=>frame.kind==="geometry"&&frame.objects.length===1));
  // Force the reconstruction path independently of the test runner's GC schedule.
  t.mock.method(WeakRef.prototype,"deref",()=>undefined);
  for(let step=124;step>=25;step--){
    const result=undo(state);
    assert.deepEqual(result.changeSet.updated,[id]);
    assert(result.changeSet.invalidatedConnectors.includes("l-6"));
    state=result.state;
    assert.equal(shape(state.doc.objects[id]).at.x,before.at.x-step);
    assert.equal(state.doc.objects["l-6"],initial.doc.objects["l-6"]);
    assert.equal(state.doc.order,initial.doc.order);
  }
  assert.equal(undo(state).state,state);
  assert.deepEqual(Object.keys(state.doc.objects),objectKeys);
  for(let step=26;step<=125;step++){
    state=redo(state).state;
    assert.equal(shape(state.doc.objects[id]).at.x,before.at.x-step);
  }
  assert.equal(redo(state).state,state);
  assert.strictEqual(state.doc.order,initial.doc.order);
  assert.deepEqual(Object.keys(state.doc.objects),objectKeys);
  assertDocument(state.doc);
});
test("insert, order change, rewire, and removal update spatial memberships and z without rebuilding",()=>{
  const state=createHistory(mixed),idx=new SceneProjection(state.doc);
  const s=shape(state.doc.objects["shape-start"]),copy={...s,id:"inserted"};
  let r=apply(state,{op:"putObject",value:copy});
  assert.deepEqual(idx.update(r.state.doc,r.changeSet),{mode:"incremental",projected:1});equivalent(idx,r);
  const area=rectBetween(p(-160,-36),p(-130,-15)),probe=p(-145,-24);
  assert.equal(hitTest(idx.query(area),probe,1),"inserted");
  const order=r.state.doc.order,inserted=idx.all().find(g=>g.id===copy.id);
  r=apply(r.state,{op:"setOrder",ids:[copy.id,...order.filter(id=>id!==copy.id)]});
  assert.deepEqual(idx.update(r.state.doc,r.changeSet),{mode:"incremental",projected:0});
  assert.equal(hitTest(idx.query(area),probe,1),"shape-start");
  assert.strictEqual(idx.all().find(g=>g.id===copy.id),inserted);
  let original=line(r.state.doc.objects["link-main"]);
  r=apply(r.state,{op:"putObject",value:{...original,from:{kind:"anchor",objectId:copy.id,portId:"south"}}});
  idx.update(r.state.doc,r.changeSet);equivalent(idx,r);
  const moved=(id:string)=>{
    const item=shape(r.state.doc.objects[id]);
    return idx.overlay({objects:new Map([[id,{...item,at:p(12,16)}]])});
  };
  assert(!moved(s.id).has("link-main"));assert(moved(copy.id).has("link-main"));
  original=line(r.state.doc.objects["link-main"]);
  const anchor=resolveEndpoint(r.state.doc,original.from)!;
  r=apply(r.state,{op:"putObject",value:{...original,from:{kind:"free",point:anchor}}},{op:"removeObject",id:copy.id});
  idx.update(r.state.doc,r.changeSet);equivalent(idx,r);
  assert(!idx.query(area).some(g=>g.id===copy.id));
  const back=undo(r.state);idx.update(back.state.doc,back.changeSet);equivalent(idx,back);
  assert(idx.overlay({objects:new Map([[copy.id,{...copy,at:p(88,88)}]])}).has("link-main"));
});
test("local vs spanning membership is replaced on update and delete, including far-away probes",()=>{
  const state=createHistory(mixed),idx=new SceneProjection(state.doc),free=line(state.doc.objects["free-line"]);
  const long={...free,from:{kind:"free" as const,point:p(-2e5,500)},to:{kind:"free" as const,point:p(2e5,500)}};
  let r=apply(state,{op:"putObject",value:long});idx.update(r.state.doc,r.changeSet);equivalent(idx,r);
  const at=rectBetween(p(99990,499),p(100002,503));
  assert(idx.query(at).some(g=>g.id===long.id));
  r=apply(r.state,{op:"putObject",value:free});idx.update(r.state.doc,r.changeSet);equivalent(idx,r);
  assert(!idx.query(at).some(g=>g.id===free.id));
  r=apply(r.state,{op:"removeObject",id:free.id});idx.update(r.state.doc,r.changeSet);equivalent(idx,r);
  assert(!idx.all().some(g=>g.id===free.id));
});
test("map origin keeps local layout cache; local edit reprojects same map only",()=>{
  const state=createHistory(mixed),idx=new SceneProjection(state.doc),m=map(state.doc.objects["map-a"]);
  const oldLayout=layoutMap(m),neighbor=idx.all().find(g=>g.id==="map-b"),flow=idx.all().find(g=>g.id==="link-main");
  let r=apply(state,{op:"putObject",value:{...m,origin:p(84,-307)}});
  assert.deepEqual(r.changeSet.updated,[m.id]);
  assert.deepEqual(r.changeSet.invalidatedMaps,[]);
  assert.deepEqual(idx.update(r.state.doc,r.changeSet),{mode:"incremental",projected:1});
  assert.strictEqual(layoutMap(map(r.state.doc.objects[m.id])),oldLayout);
  equivalent(idx,r);
  const moved=map(r.state.doc.objects[m.id]),root=moved.topics[moved.rootId];
  r=apply(r.state,{op:"putObject",value:{...moved,topics:{...moved.topics,[root.id]:{...root,collapsed:true}}}});
  assert.deepEqual(r.changeSet.invalidatedMaps,[m.id]);
  assert.deepEqual(r.changeSet.invalidatedConnectors,[]);
  assert.deepEqual(idx.update(r.state.doc,r.changeSet),{mode:"incremental",projected:1});
  assert.strictEqual(idx.all().find(g=>g.id==="map-b"),neighbor);assert.strictEqual(idx.all().find(g=>g.id==="link-main"),flow);
  assert.equal(layoutMap(map(r.state.doc.objects[m.id])).length,1);equivalent(idx,r);
});
test("a drawing theme reuses geometry, missing deltas, new boards and broad edits rebuild",()=>{
  const state=createHistory(largeBoard(1500).document),idx=new SceneProjection(state.doc);
  const original=idx.all(),theme=apply(state,{op:"setTheme",theme:"sketch"});
  assert.strictEqual(state.doc.objects,theme.state.doc.objects);
  assert.deepEqual(idx.update(theme.state.doc,theme.changeSet),{mode:"none",projected:0});
  assert.strictEqual(idx.all(),original);
  assert.equal(idx.update(theme.state.doc).mode,"none");
  const wide=apply(theme.state,...Object.values(theme.state.doc.objects).filter(o=>o.kind==="shape").slice(0,600).map(o=>({op:"putObject" as const,value:{...o,label:"更新"}})));
  assert.equal(idx.update(wide.state.doc,wide.changeSet).mode,"full");equivalent(idx,wide);
  assert.equal(idx.update(state.doc).mode,"full");
  assert.equal(idx.update({...state.doc,id:"separate"},wide.changeSet).mode,"full");
});
test("fast finite geometry result equals authoritative full path and preserves externally immutable input",()=>{
  const state=createHistory(mixed),s=shape(state.doc.objects["shape-start"]),at=p(1700,-320);
  const edit={op:"putObject",value:{...s,rotation:.15,at,width:113,height:50}} as const;
  const quick=apply(state,edit),checked=apply(state,edit,{op:"setOrder",ids:state.doc.order});
  assert.deepEqual(quick.state.doc,checked.state.doc);assert.deepEqual(quick.changeSet,checked.changeSet);
  assertDocument(quick.state.doc);
  at.x=0;assert.equal(shape(quick.state.doc.objects[s.id]).at.x,1700);
  assert.strictEqual(quick.state.doc.order,state.doc.order);
  const wrong={...s,at:{x:NaN,y:0}};
  assert.throws(()=>apply(state,{op:"putObject",value:wrong}),DocumentValidationError);
  const invalid={...s,width:0};
  assert.throws(()=>apply(state,{op:"putObject",value:invalid}),DocumentValidationError);
});
test("fast transform cannot bypass zero-length bound line validation; undo change sets reverse inserts",()=>{
  const state=createHistory(mixed),s=shape(state.doc.objects["shape-start"]),from={kind:"anchor" as const,objectId:s.id,portId:"east" as const};
  const target=resolveEndpoint(state.doc,from)!;
  const guarded:Connector={...line(state.doc.objects["free-line"]),id:"guarded",routing:"straight",from,to:{kind:"free",point:p(target.x+20,target.y)}};
  const made=apply(state,{op:"putObject",value:guarded});
  const prior=made.state.doc;
  assert.throws(()=>apply(made.state,{op:"putObject",value:{...s,at:p(s.at.x+20,s.at.y)}}),/zero-length connector/);
  assert.strictEqual(made.state.doc,prior);
  const back=undo(made.state);
  assert.deepEqual(back.changeSet.removed,["guarded"]);
  assert.deepEqual(back.changeSet.invalidatedConnectors,diffDocuments(made.state.doc,back.state.doc).invalidatedConnectors);
  const forward=redo(back.state);assert.deepEqual(forward.changeSet,made.changeSet);
});

test("a broad delete can swap its previous index on undo and redo without stale visibility or adjacency",()=>{
  const ungrouped=createHistory(largeBoard(800).document);
  const start=apply(ungrouped,{op:"setFlowGroups",members:{qa:["s-0","s-1"]}}).state;
  assert.equal(start.doc.schemaVersion,5);
  const idx=new SceneProjection(start.doc);
  const selected=idx.group("s-0"),area=rectBetween(p(-10,-10),p(420,240));
  const near=idx.query(area);
  const deleted=apply(start,...start.doc.order.map(id=>({op:"removeObject" as const,id})));
  assert.equal(deleted.state.doc.schemaVersion,1);
  assert.deepEqual(idx.update(deleted.state.doc,deleted.changeSet),{mode:"full",projected:0});
  assert.deepEqual(idx.query(area),[]);
  const original=undo(deleted.state);
  assert.deepEqual(idx.update(original.state.doc,original.changeSet),{mode:"reuse",projected:0});
  assert.strictEqual(idx.group("s-0"),selected);
  assert.deepEqual(idx.query(area),near);
  const shape=original.state.doc.objects["s-0"];
  assert(shape.kind==="shape");
  assert(idx.overlay({objects:new Map([[shape.id,{...shape,at:p(30,40)}]])}).has("l-6"));
  const again=redo(original.state);
  assert.deepEqual(idx.update(again.state.doc,again.changeSet),{mode:"reuse",projected:0});
  idx.setHidden(new Set(["s-0"]));
  assert.equal(idx.update(original.state.doc,original.changeSet).mode,"full");
  assert(!idx.group("s-0"));
  idx.setHidden(new Set());
  assert.deepEqual(idx.query(area),near);
});

test("task-only history reuses immutable branches and matches fresh layouts, connectors, picks and undo",()=>{
  const fixture=largeBoard(20).document;
  for(const layout of ["left","right","balanced","timeline","grid"] as const){
    const tree=map(fixture.objects["m-9"]);
    const wire={...line(fixture.objects["l-6"]),from:{kind:"anchor" as const,objectId:tree.id,topicId:"d-9",portId:"east" as const}};
    let history=createHistory({...fixture,objects:{...fixture.objects,[wire.id]:wire,[tree.id]:{...tree,layout}}});
    const scene=new SceneProjection(history.doc);
    for(const [i,id] of ["d-9","b-9","r-9","c-9","d-9","d-9"].entries()){
      const before=map(history.doc.objects[tree.id]);
      const value=i===3?withTopicDate(before,id,"2026-03-01","2026-03-02")!:withTopicCompletion(before,before.topics[id],i!==2&&i!==5);
      const edited=dispatch(history,{label:"任务",patches:[{op:"putObject",value}]});
      const after=map(edited.state.doc.objects[tree.id]);
      if(i===0)assert.strictEqual(before.topics["b-9"],after.topics["b-9"]);
      assert.deepEqual(edited.changeSet,diffDocuments(history.doc,edited.state.doc));
      scene.update(edited.state.doc,edited.changeSet);
      assert.deepEqual(scene.all(),new SceneProjection(structuredClone(edited.state.doc)).all());
      assert.deepEqual(layoutMap(after),layoutMap(structuredClone(after)));
      assert.strictEqual(undo(edited.state).state.doc,history.doc);
      history=edited.state;
    }
    const before=map(history.doc.objects[tree.id]),id="d-9";
    for(const fields of [{completed:42},{date:"2026-02-30"},{endDate:"2026-04-01"},{unexpected:true},{childIds:[id]}]){
      const value={...before,topics:{...before.topics,[id]:{...before.topics[id],...fields}}} as MindMap;
      assert.throws(()=>dispatch(history,{label:"bad",patches:[{op:"putObject",value}]}),DocumentValidationError);
    }
  }
});

test("sliced projection preserves connector label placement and cancels before adoption",async()=>{
  const {doc}=createHistory(largeBoard(900).document),live=new SceneProjection(createHistory(mixed).doc);
  let yielded=0;
  const pending=await SceneProjection.prepare(doc,async()=>{yielded++;});
  assert(yielded>=4);
  live.usePrepared(pending,doc);
  assert.deepEqual(live.all(),new SceneProjection(doc).all());
  const existing=live.all();
  const stop=new Error("changed board");
  await assert.rejects(SceneProjection.prepare(doc,async()=>{throw stop;}),error=>error===stop);
  assert.strictEqual(live.all(),existing);
});
