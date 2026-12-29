import {test} from "node:test";
import assert from "node:assert/strict";
import type {BoardDocument,MindMap,Topic} from "../core/document.ts";
import {boxBounds,screenToWorld,worldToScreen} from "../core/geometry.ts";
import type {Point,Rect} from "../core/geometry.ts";
import {EditorSession} from "../session/editor.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {finishTopicDraft,getMap,topicDraft,setMindStyle,setTopicAppearance,setTopicCompletion} from "../features/mindmap.ts";
import {topicBox} from "../features/mindmap-layout.ts";
import {deleteBoardSelection} from "../features/flow.ts";
import {captureClipboard,captureTopicClipboard,decodeClipboard,encodeClipboard,pasteClipboard,pasteTopicClipboard,prepareClipboardCut} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";
import {buildScene,hitTest,marqueeHit,topicPaint} from "../scene/board.ts";
import {mindPalette} from "../scene/mindmap-palette.ts";
import {mixed} from "./fixtures/mixed.ts";

const point=(x:number,y:number)=>({x,y});
function setup(){
  const map={...mixed.objects["map-a"],layout:"right",theme:"spectrum"} as const;
  const ids=["shape-start",map.id,"map-b"] as const;
  const doc:BoardDocument={...mixed,assets:{},order:ids,objects:Object.fromEntries(ids.map(id=>[id,id===map.id?map:mixed.objects[id]]))};
  const e=new EditorSession(doc,{offset:point(60,55),zoom:1.4}),vault=new AssetVault();
  const mind=new MindMapInput(e,p=>hitTest(buildScene(e.doc),screenToWorld(p,e.camera),0),()=>{});
  e.listen(()=>mind.sync());
  const current=()=>getMap(e,map.id)!;
  const screen=(p:Point)=>worldToScreen(p,e.camera);
  function marquee(rect:Rect,shift=false){
    const a=screen(rect.min),b=screen(rect.max);
    e.down(1,"mouse",a,undefined,false,shift);e.move(1,b);
    e.up(1,b,(bounds,ranges,rule)=>{mind.reset();return marqueeHit(buildScene(e.doc),bounds,ranges,rule);});
  }
  return {e,mind,vault,current,screen,marquee};
}
function center(map:MindMap,id:string){
  const b=topicBox(map,id)!.box;return point(b.at.x+b.width/2,b.at.y+b.height/2);
}
function paint(map:MindMap,id:string,theme:WorkspaceTheme="light"){const row=topicBox(map,id)!;return topicPaint(map,row.topic,row,theme);}

test("marquee tests individual topic bounds until the entire visible map is enclosed",()=>{
  const {e,current,marquee}=setup(),map=current(),at=center(map,"child-a");
  const probe={min:point(at.x-5,at.y-5),max:point(at.x+5,at.y+5)};
  e.marqueeMode=()=>"contain";
  marquee(probe);assert.deepEqual(e.selectedIds,[]);
  marquee(boxBounds(topicBox(map,"child-a")!.box));
  assert.deepEqual([...e.selectedTopics.get(map.id)!],["child-a"]);
  e.marqueeMode=()=>"center";
  marquee(probe);assert.deepEqual([...e.selectedTopics.get(map.id)!],["child-a"]);
  marquee(buildScene(e.doc).find(item=>item.id===map.id)!.bounds,true);
  assert.deepEqual(e.selectedIds,[map.id]);assert.equal(e.selectedTopics.size,0);
});

test("marquee intersects node frames just like flow shapes and a drag from a selected branch never translates its map",()=>{
  const {e,mind,current,screen,marquee}=setup(),map=current();
  const a=topicBox(map,"child-a")!.box,b=topicBox(map,"child-b")!.box;
  marquee({min:point(a.at.x-8,a.at.y-8),max:point(a.at.x+2,a.at.y+2)});
  assert.deepEqual(e.selectedIds,[map.id]);assert.deepEqual([...e.selectedTopics.get(map.id)!],["child-a"]);
  assert.deepEqual(mind.decor().range,[a]);
  const source=center(map,"child-a"),dest=point(source.x+35,source.y+18);
  assert(mind.down(2,"mouse",screen(source)));mind.move(2,screen(dest));mind.up(2,screen(dest));
  assert.strictEqual(current(),map);assert.equal(e.history.past.length,0);assert.deepEqual(mind.decor().range,[a]);
  marquee({min:b.at,max:point(b.at.x+8,b.at.y+8)},true);
  assert.deepEqual(new Set(e.selectedTopics.get(map.id)),new Set(["child-a","child-b"]));
  assert.deepEqual(mind.decor().range,[a,b]);
  const shape=mixed.objects["shape-start"];
  marquee({min:point(shape.at.x-5,shape.at.y-5),max:point(shape.at.x+1,shape.at.y+1)});
  assert.deepEqual(e.selectedIds,[shape.id]);assert.equal(e.selectedTopics.size,0);
});

test("a marquee enclosing a map selects the object in preview and on release, including over a prior topic selection",()=>{
  const {e,mind,current,marquee,screen}=setup(),map=current();
  const scene=buildScene(e.doc),bounds=scene.find(g=>g.id===map.id)!.bounds;
  const hit=(box:Rect,ranges:Map<string,Set<string>>)=>marqueeHit(scene,box,ranges);
  marquee(boxBounds(topicBox(map,"child-a")!.box));
  e.down(4,"mouse",screen(bounds.max),undefined,false,true);
  e.move(4,screen(bounds.min));
  const preview=e.marqueeSelection(hit)!;
  assert.deepEqual(preview.ids,[map.id]);assert.equal(preview.count,1);
  assert.equal(preview.topics.size,0);
  assert.deepEqual([...e.selectedTopics.get(map.id)!],["child-a"]);
  e.up(4,screen(bounds.min),hit);
  assert.deepEqual(e.selectedIds,[map.id]);assert.equal(e.selectedTopics.size,0);
  assert.equal(mind.decor().range?.length??0,0);
  marquee(bounds);assert.equal(e.selectedElementCount,1);assert.equal(e.selectedTopics.size,0);
  assert.equal(e.history.past.length,0);
});

test("each enclosed map counts once, while a clipped map keeps its topic range",()=>{
  const {e,current,marquee}=setup(),map=current(),scene=buildScene(e.doc);
  const first=scene.find(g=>g.id===map.id)!.bounds,second=scene.find(g=>g.id==="map-b")!.bounds;
  const min=point(Math.min(first.min.x,second.min.x)-5,first.min.y-5);
  marquee({min,max:point(first.max.x+5,second.max.y+5)});
  assert.deepEqual(e.selectedIds,[map.id,"map-b"]);assert.equal(e.selectedTopics.size,0);
  assert.equal(e.selectedElementCount,2);assert(e.canGroup);
  marquee({min,max:point(first.max.x+5,second.min.y+8)});
  assert.deepEqual(e.selectedIds,[map.id,"map-b"]);assert(!e.selectedTopics.has(map.id));
  assert.deepEqual([...e.selectedTopics.get("map-b")!],["root-b"]);
  marquee({min,max:point(first.max.x-5,first.max.y+5)});
  assert.equal(e.selectedTopics.get(map.id)?.size,3);
});

test("selection count treats a whole map as one and partial maps as distinct selected topics",()=>{
  const {e,mind,current,marquee,screen}=setup(),map=current();
  const a=topicBox(map,"child-a")!.box,b=topicBox(map,"child-b")!.box,bounds=boxBounds(b);
  marquee(boxBounds(a));assert.equal(e.selectedElementCount,1);
  e.select("shape-start",true);assert.equal(e.selectedElementCount,2);
  const hit=(box:Rect,ranges:Map<string,Set<string>>)=>marqueeHit(buildScene(e.doc),box,ranges);
  e.down(4,"mouse",screen(bounds.min),undefined,false,true);e.move(4,screen(bounds.max));
  const preview=e.marqueeSelection(hit)!;
  assert.equal(preview.count,3);assert.equal(e.selectedElementCount,2);
  assert.deepEqual(mind.decor(preview.topics).range,[a,b]);assert.deepEqual(mind.decor().range,[a]);
  e.up(4,screen(bounds.max),hit);assert.equal(e.selectedElementCount,3);
  assert.deepEqual(mind.decor().range,[a,b]);
  marquee(boxBounds(a),true);assert.equal(e.selectedElementCount,3);
  e.select("shape-start",true);assert.equal(e.selectedElementCount,2);
  e.select(map.id);assert.equal(e.selectedElementCount,1);
  marquee(bounds,true);assert.equal(e.selectedElementCount,1);assert.equal(e.selectedTopics.size,0);
});

test("primary branch cross-root drops carry its descendants and color in both directions with one undo per drop",()=>{
  const {e,mind,current,screen,marquee}=setup();
  const draft=topicDraft(e,{mapId:current().id,topicId:"child-a"},"child")!;
  assert(finishTopicDraft(e,draft,"审核记录"));const original=current();
  const other=topicBox(original,"child-b")!.side,accent=paint(original,"child-a").branch;
  marquee(boxBounds(topicBox(original,"child-a")!.box));
  function drop(left:boolean){
    const before=current(),pos=center(before,"child-a"),root=before.origin,to=screen(point(root.x+(left?-100:100),root.y-55));
    const n=e.history.past.length;
    assert(mind.down(2,"mouse",screen(pos)));mind.move(2,to);assert(mind.decor().drop?.valid);
    assert.strictEqual(current(),before);mind.up(2,to);const map=current(),side=left?"left":"right";
    assert.equal(e.history.past.length,n+1);assert.deepEqual(map.origin,root);
    assert.equal(topicBox(map,"child-a")!.side,side);assert.equal(topicBox(map,draft.topicId)!.side,side);
    assert.equal(topicBox(map,"child-b")!.side,other);
    assert.deepEqual(map.topics[map.rootId].childIds,before.topics[map.rootId].childIds);
    assert.equal(paint(map,"child-a").branch,accent);assert.equal(paint(map,draft.topicId).branch,accent);
    const edge=buildScene(e.doc,undefined,[map.id])[0].items.filter(i=>i.kind==="path"&&i.color===accent);
    assert.equal(edge.length,2);assert(edge.every(i=>i.kind==="path"&&i.points.every(p=>left?p.x<root.x:p.x>root.x)));
  }
  drop(true);const left=current();drop(false);e.undo();assert.strictEqual(current(),left);e.undo();assert.strictEqual(current(),original);
});

test("primary insertion on either side retains palette slots; a marquee drag on a grandchild moves only its subtree",()=>{
  const {e,mind,current,screen,marquee,vault}=setup(),root=current().rootId;
  function add(parent:string,text:string){const d=topicDraft(e,{mapId:current().id,topicId:parent},"child")!;assert(finishTopicDraft(e,d,text));return d.topicId;}
  const c=add(root,"第三分支"),d=add(root,"第四分支"),k=add("child-a","孙一"),j=add("child-a","孙二"),leaf=add(k,"末级");
  const initial=current(),colors=Object.fromEntries(initial.topics[root].childIds.map(id=>[id,paint(initial,id).branch]));
  function drag(id:string,to:Point){
    const from=screen(center(current(),id)),at=screen(to),old=current();
    assert(mind.down(42,"mouse",from));assert(mind.move(42,at));assert.strictEqual(current(),old);
    mind.up(42,at);assert.deepEqual(current().origin,initial.origin);
  }
  const near=(id:string,fraction:number)=>{const b=topicBox(current(),id)!.box;return point(b.at.x+b.width/2,b.at.y+b.height*fraction);};
  const order=(side:string)=>current().topics[root].childIds.filter(id=>topicBox(current(),id)!.side===side);
  drag(c,near("child-a",.1));assert.deepEqual(order("right"),[c,"child-a","child-b",d]);
  drag("child-b",point(initial.origin.x-120,initial.origin.y));
  drag(d,near("child-b",.9));assert.deepEqual(order("left"),["child-b",d]);
  drag("child-a",near(d,.1));assert.deepEqual(order("left"),["child-b","child-a",d]);
  for(const id of initial.topics[root].childIds)assert.equal(paint(current(),id).branch,colors[id]);
  const saved=decodeProject(encodeProject(e.doc,vault)).document.objects[initial.id];assert.deepEqual(saved,current());
  marquee(boxBounds(topicBox(current(),j)!.box));drag(j,near(k,.04));assert.deepEqual(current().topics["child-a"].childIds,[j,k]);
  assert.deepEqual([...e.selectedTopics.get(initial.id)!],[j]);
  const reordered=current();drag(k,near(leaf,.5));assert.strictEqual(current(),reordered);
  drag(k,near(c,.5));assert.deepEqual(current().topics[c].childIds,[k]);assert.deepEqual(current().topics[k].childIds,[leaf]);
  assert.deepEqual(current().topics["child-a"].childIds,[j]);e.undo();assert.strictEqual(current(),reordered);
});

test("each map's five style settings reflow and paint, keep node overrides, undo and reopen",()=>{
  const {e,current,vault}=setup(),map=current(),other=e.doc.objects["map-b"];
  const first=topicDraft(e,{mapId:map.id,topicId:"child-a"},"child")!;assert(finishTopicDraft(e,first,"孙节点"));
  const deep=topicDraft(e,{mapId:map.id,topicId:first.topicId},"child")!;assert(finishTopicDraft(e,deep,"下一层"));
  assert(setTopicAppearance(e,{mapId:map.id,topicId:"child-b"},{fill:"#abcdab",textColor:"#102030"}));
  const before=current(),size=topicBox(before,before.rootId)!.box;
  assert(setMindStyle(e,map.id,"left","warm",{spacing:48,scale:1.3,skin:"capsule"}));
  const styled=current(),root=topicBox(styled,styled.rootId)!,a=topicBox(styled,"child-a")!,b=topicBox(styled,"child-b")!;
  assert.equal(root.box.width,size.width*1.3);assert.equal(a.side,"left");assert(a.box.at.x<root.box.at.x);
  assert(Math.abs(b.box.at.y-a.box.at.y-a.box.height-48*1.3*1.5)<.001);
  const boxes=buildScene(e.doc,undefined,[map.id])[0].items.filter(p=>p.kind==="box");
  assert(boxes.every(p=>p.kind==="box"&&p.radius===p.box.height/2));
  assert.equal(paint(styled,"child-a").fill,mindPalette("warm").branches[0].primary.fill);
  assert.notEqual(paint(styled,"child-b").branch,paint(styled,"child-a").branch);
  assert.equal(paint(styled,"child-b").fill,"#abcdab");assert.equal(paint(styled,"child-b").textColor,"#102030");
  assert.notEqual(paint(styled,first.topicId).fill,paint(styled,deep.topicId).fill);
  for(const mode of ["light","dark"] as const){
    const p=paint(styled,deep.topicId,mode);
    assert(p.underline);assert.equal(p.fill,"transparent");
    assert.equal(p.textColor,mindPalette("warm",mode).branches[0].detailInk);
  }
  assert.strictEqual(e.doc.objects["map-b"],other);e.undo();assert.strictEqual(current(),before);e.redo();
  const bytes=encodeProject(e.doc,vault),archive=JSON.parse(bytes).document.objects[map.id];
  assert(!Object.hasOwn(archive,"scale")&&!Object.hasOwn(archive,"spacing")&&!Object.hasOwn(archive,"skin"));
  const reopenedDoc=decodeProject(bytes).document,reopened=reopenedDoc.objects[map.id];
  assert.equal(encodeProject(reopenedDoc,vault),bytes);
  assert.deepEqual(reopened,styled);assert(reopened.kind==="mindmap");assert.deepEqual(paint(reopened,deep.topicId),paint(styled,deep.topicId));
});

test("single-node clipboard keeps its own appearance, preserves descendants on cut and pastes only that node into a map",()=>{
  const {e,mind,vault,current}=setup(),map=current(),source={mapId:map.id,topicId:"child-a"};
  const draft=topicDraft(e,source,"child")!;assert(finishTopicDraft(e,draft,"应保留的子节点"));
  const style={width:130,textColor:"#102030",align:"right"} as const;assert(setTopicAppearance(e,source,style));
  assert(mind.focus(map.id,source.topicId));const selected=()=>mind.selected;
  const fragment=decodeClipboard(encodeClipboard(captureTopicClipboard(e.doc,source,vault)!))!;
  assert(fragment.topic);assert.deepEqual(Object.keys((fragment.document.objects[map.id] as MindMap).topics),[source.topicId]);
  const stale=prepareClipboardCut(e,vault,selected)!;
  assert(mind.focus(map.id,"child-b"));assert(!stale.remove());assert(current().topics[source.topicId]);
  assert(mind.focus(map.id,map.rootId));assert.equal(prepareClipboardCut(e,vault,selected),undefined);
  assert(mind.focus(map.id,source.topicId));const before=current(),cut=prepareClipboardCut(e,vault,selected)!;
  assert(cut.remove());assert(!current().topics[source.topicId]);
  assert.deepEqual(current().topics[map.rootId].childIds,[draft.topicId,"child-b"]);
  const dest={mapId:"map-b",topicId:"root-b"},existing=e.doc.objects[dest.mapId] as MindMap;
  const pasted=pasteTopicClipboard(e,decodeClipboard(cut.payload)!,dest)!;
  const inserted=e.doc.objects[dest.mapId] as MindMap;
  assert.notEqual(pasted.topicId,source.topicId);
  assert.deepEqual(inserted.topics[dest.topicId].childIds,[...existing.topics[dest.topicId].childIds,pasted.topicId]);
  assert.equal(inserted.topics[pasted.topicId].text,before.topics[source.topicId].text);
  assert.deepEqual(inserted.topics[pasted.topicId].appearance,style);assert.deepEqual(inserted.topics[pasted.topicId].childIds,[]);
  e.undo();assert.strictEqual(e.doc.objects[dest.mapId],existing);e.undo();assert.strictEqual(current(),before);
  assert(e.setLayerLocks([dest.mapId],true));assert.equal(pasteTopicClipboard(e,fragment,dest),undefined);
});

test("partial selection copies and removes only the intersecting topics and invalidates a stale cut",()=>{
  const {e,current,vault,marquee}=setup(),map=current();
  const next=topicDraft(e,{mapId:map.id,topicId:"child-a"},"child")!;assert(finishTopicDraft(e,next,"保留"));
  marquee(boxBounds(topicBox(current(),"child-a")!.box));
  const copied=captureClipboard(e.doc,e.selectedIds,vault,undefined,e.selectedTopics)!.document.objects[map.id];
  assert(copied.kind==="mindmap");assert.deepEqual(Object.keys(copied.topics),["child-a"]);
  const stale=prepareClipboardCut(e,vault)!;marquee(boxBounds(topicBox(current(),"child-b")!.box));assert(!stale.remove());
  marquee(boxBounds(topicBox(current(),"child-a")!.box));const before=current();
  assert(deleteBoardSelection(e));assert(current().topics[next.topicId]);
  assert.deepEqual(current().topics[map.rootId].childIds,[next.topicId,"child-b"]);
  e.undo();assert.strictEqual(current(),before);
  marquee(boxBounds(topicBox(current(),"child-a")!.box));assert(prepareClipboardCut(e,vault)!.remove());
  assert(current().topics[next.topicId]);assert(!current().topics["child-a"]);
});

test("cutting siblings produces two clipboard trees but edits only the original map",()=>{
  const {e,current,vault}=setup(),map=current(),before=e.doc;
  e.toggleTopic(map.id,"child-a");e.toggleTopic(map.id,"child-b");
  const cut=prepareClipboardCut(e,vault)!;
  assert.equal(cut.fragment.document.order.length,2);
  assert(cut.remove());
  assert.deepEqual(Object.keys(current().topics),[map.rootId]);
  assert.deepEqual(e.doc.order,before.order);
  e.undo();assert.strictEqual(e.doc,before);
});

test("deleting a root selected on its own removes the map in one undoable edit",()=>{
  const {e,current,marquee,vault}=setup(),map=current();
  const root=boxBounds(topicBox(map,map.rootId)!.box);
  marquee(root);
  assert.deepEqual([...e.selectedTopics.get(map.id)!],[map.rootId]);
  assert.equal(prepareClipboardCut(e,vault),undefined);
  assert(e.setLayerLocks([map.id],true));
  assert(!deleteBoardSelection(e));
  assert(e.setLayerLocks([map.id],false));
  assert(deleteBoardSelection(e));
  assert(!e.doc.objects[map.id]);
  assert.deepEqual(e.doc.order,["shape-start","map-b"]);
  e.undo();assert.strictEqual(current(),map);

  marquee(root);
  e.select("shape-start",true);
  assert(deleteBoardSelection(e));
  assert.strictEqual(current(),map);
  assert(!e.doc.objects["shape-start"]);
});

test("marquee clipboard appends multiple trees as children, preserving selected descendants and undoing together",()=>{
  const {e,current,vault,marquee}=setup(),mapId=current().id;
  const draft=topicDraft(e,{mapId,topicId:"child-a"},"child")!;
  assert(finishTopicDraft(e,draft,"审批记录"));
  const omitted=topicDraft(e,{mapId,topicId:"child-a"},"child")!;
  assert(finishTopicDraft(e,omitted,"未框选"));
  const leaf={mapId,topicId:draft.topicId},appearance={fill:"#abcdab",width:123};
  assert(setTopicAppearance(e,leaf,appearance));assert(setTopicCompletion(e,leaf,true));
  const dest={mapId:"map-b",topicId:"root-b"};
  const existing=topicDraft(e,dest,"child")!;assert(finishTopicDraft(e,existing,"原有节点"));
  const target=getMap(e,dest.mapId)!;
  const folded={...target,topics:{...target.topics,[dest.topicId]:{...target.topics[dest.topicId],collapsed:true}}};
  assert(e.commitEdit({label:"折叠目标",patches:[{op:"putObject",value:folded}]},e.generation));

  const source=current();
  for(const [index,id] of ["child-a",draft.topicId,"child-b"].entries())marquee(boxBounds(topicBox(source,id)!.box),index>0);
  const capture=()=>captureClipboard(e.doc,e.selectedIds,vault,e.hiddenIds,e.selectedTopics)!;
  const fragment=decodeClipboard(encodeClipboard(capture()))!;
  assert(fragment.topic);assert.equal(fragment.document.order.length,2);
  e.select("shape-start",true);
  assert.equal(decodeClipboard(encodeClipboard(capture()))?.topic,undefined);
  e.select(mapId);
  assert.equal(decodeClipboard(encodeClipboard(capture()))?.topic,undefined);

  const before=e.doc,steps=e.history.past.length;
  const pasted=pasteTopicClipboard(e,fragment,dest)!;
  const next=getMap(e,dest.mapId)!,root=next.topics[dest.topicId];
  const [original,a,b]=root.childIds,[detail]=next.topics[a].childIds;
  assert.equal(pasted.topicId,a);assert.equal(original,existing.topicId);
  assert.equal(root.collapsed,false);assert.equal(root.childIds.length,3);
  assert.deepEqual([a,detail,b].map(id=>next.topics[id].text),[source.topics["child-a"].text,"审批记录",source.topics["child-b"].text]);
  assert.deepEqual(next.topics[detail],{id:detail,text:"审批记录",childIds:[],collapsed:false,appearance,completed:true});
  assert([a,b,detail].every(id=>!Object.hasOwn(source.topics,id)));
  assert.strictEqual(current(),source);assert.deepEqual(e.doc.order,before.order);
  assert.equal(e.history.past.length,steps+1);
  assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document.objects[dest.mapId],next);
  e.undo();assert.strictEqual(e.doc,before);e.redo();assert.strictEqual(getMap(e,dest.mapId),next);
  e.undo();assert(e.setLayerVisibility([dest.mapId],false));
  assert.equal(pasteTopicClipboard(e,fragment,dest),undefined);assert.strictEqual(e.doc,before);
  assert(pasteClipboard(e,vault,fragment));assert.equal(e.doc.order.length,before.order.length+2);
});

test("five underlined children stay close to their own parent with level tangents and matching widths on either side",()=>{
  const original=setup().current(),ids=["u","v","w","x","y"];
  const t=(id:string,childIds:string[]=[]):Topic=>({id,text:id,childIds,collapsed:false});
  const topics:Record<string,Topic>={r:t("r",["a"]),a:t("a",["b"]),b:t("b",ids),u:t("u",["g"]),g:t("g")};
  for(const id of ids.slice(1))topics[id]=t(id);
  topics.v={...topics.v,text:"宽节点预约管理123".repeat(7)};
  for(const side of ["left","right"] as const)for(const spacing of [4,17,80])for(const scale of [.5,1,2]){
    const map:MindMap={...original,rootId:"r",topics,layout:side,spacing,scale};
    const get=(id:string)=>topicBox(map,id)!.box,near=(n:number,m:number)=>assert(Math.abs(n-m)<1e-6);
    const inner=(id:string)=>get(id).at.x+(side==="right"?0:get(id).width);
    const outer=(id:string)=>get(id).at.x+(side==="left"?0:get(id).width);
    const halfGrid=(n:number)=>Math.round(n*scale/11)*11;
    const gap=halfGrid(30+spacing*.65),scene=buildScene({...mixed,order:[map.id],objects:{[map.id]:map}})[0];
    for(const id of [...ids,"g"]){
      const parent=id==="g"?"u":"b",b=get(id),p=get(parent);near(Math.abs(inner(id)-outer(parent)),gap);
      const edge=scene.items.find(i=>i.kind==="path"&&Math.abs(i.points[3].x-inner(id))<1e-7&&Math.abs(i.points[3].y-b.at.y-b.height)<1e-7);
      assert(edge?.kind==="path"&&edge.junction);near(edge.points[2].y,edge.points[3].y);near(edge.points[0].y,edge.points[1].y);
      near(edge.points[0].x,outer(parent));near(edge.points[0].y,p.at.y+p.height*(parent==="u"?1:.5));
      const rule=scene.items.find(i=>i.kind==="box"&&i.underline&&Math.abs(i.box.at.x-b.at.x)<1e-7&&i.box.at.y===b.at.y);
      assert(rule?.kind==="box");assert.equal(rule.underline,id==="u"?"joined":side);near(edge.junction.end,rule.strokeWidth!);
      near(edge.width,1.8*scale);if(parent==="u")near(edge.junction.start!,edge.width);
    }
    for(let i=1;i<ids.length;i++){const prev=get(ids[i-1]);near(get(ids[i]).at.y-prev.at.y-prev.height,spacing*.65*scale*.55);}
    near(Math.abs(inner("a")-outer("r")),halfGrid(94+spacing));
    near(Math.abs(inner("b")-outer("a")),halfGrid(32+spacing*.8));
  }
});
