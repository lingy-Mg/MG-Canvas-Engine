import assert from "node:assert/strict";
import {test} from "node:test";
import {MIND_LAYOUTS,MIN_TOPIC_WIDTH,type BoardDocument,type MindMap,type Topic} from "../core/document.ts";
import type {Box} from "../core/geometry.ts";
import {center,similarity} from "../core/similarity.ts";
import {taskEdit} from "../core/task-edits.ts";
import {foldPill} from "../features/mindmap-fold.ts";
import {hitTopicFold,layoutIndex,layoutMap,previousTaskLayout,topicAt,topicBox} from "../features/mindmap-layout.ts";
import {foldTopic,getMap} from "../features/mindmap.ts";
import {buildScene,topicLabelBox,type Primitive} from "../scene/board.ts";
import {MindLayoutMotion} from "../scene/mindmap-motion.ts";
import {reflowDuration} from "../scene/motion-timing.ts";
import {EditorSession} from "../session/editor.ts";
import {TopicViewport} from "../renderers/canvas2d/topic-viewport.ts";
import {renderMindMapSvg} from "../renderers/mindmap-svg.ts";
import {drawingThemes} from "../renderers/drawing-theme.ts";
import {paintedItem} from "../renderers/drawing-palette.ts";

const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
function diagram(layout:MindMap["layout"],folded?:Partial<Topic>):MindMap{
  return {kind:"mindmap",layout,id:"map",origin:{x:30,y:79},rootId:"root",topics:{
    root:topic("root",["branch","other"]),other:topic("other"),
    branch:topic("branch",["inner","leaf"],{text:"检查点",collapsed:true,...folded}),
    inner:topic("inner",["deep"],{collapsed:true}),deep:topic("deep",[],{completed:true}),leaf:topic("leaf",[],{completed:true}),
  }};
}
const board=(map:MindMap):BoardDocument=>({id:"board",schemaVersion:1,theme:"paper",order:[map.id],objects:{[map.id]:map},assets:{}});
const badge=(items:readonly Primitive[])=>{
  const mark=items.find(item=>item.kind==="text"&&item.foldWidth);
  assert(mark?.kind==="text"&&mark.foldWidth);
  return {...mark,pill:foldPill(mark.at,mark.size,mark.foldWidth)};
};
const small=(a:number,b:number)=>assert(Math.abs(a-b)<1e-7,a+" ≠ "+b);

test("all layouts show the full hidden count, reserve a separate hit and leave text, dates and checks clear",()=>{
  for(const layout of MIND_LAYOUTS)for(const scale of [.5,1,2])for(const width of [undefined,MIN_TOPIC_WIDTH,170]){
    const map={...diagram(layout,{appearance:{width,align:"left"},date:"2026-10-13",endDate:"2026-10-15"}),scale};
    const {items}=buildScene(board(map))[0],{text,at,size,pill:p}=badge(items),row=topicBox(map,"branch")!;
    assert.equal(text,"+3");assert.equal(size,12*scale);
    assert.equal(topicAt(map,at)?.topicId,"branch");
    assert(hitTopicFold(map,"branch",at));assert(!hitTopicFold(map,"other",at));
    const {box:b}=row;
    if(width&&layout!=="timeline")small(b.width,width*scale);
    assert(b.at.x<=p.x&&b.at.y<=p.y&&p.x+p.width<=b.at.x+b.width&&p.y+p.height<=b.at.y+b.height);
    const avoids=(box:Box)=>p.x+p.width<box.at.x||p.x>box.at.x+box.width||p.y+p.height<box.at.y||p.y>box.at.y+box.height;
    const label=topicLabelBox(row,scale);
    assert(avoids(label));assert(label.width>=row.fontSize);assert(!hitTopicFold(map,"branch",center(label)));
    const check=items[items.findIndex(i=>i.kind==="text"&&i.foldWidth)-1];
    assert(check.kind==="path"&&check.points.length===3);
    for(const pt of check.points)assert(!hitTopicFold(map,"branch",pt));
    if(layout==="timeline"){
      const date=items.find(i=>i.kind==="nodeLabel"&&i.text.startsWith("2026-10-13"));
      assert(date?.kind==="nodeLabel"&&avoids(date.box));assert(!hitTopicFold(map,"branch",center(date.box)));
    }
    if(width===MIN_TOPIC_WIDTH)assert(p.y>label.at.y+label.height);
    else if(row.side==="left")assert(p.x<label.at.x);else assert(p.x>label.at.x+label.width);
  }
});

test("fold hits follow world transforms, including a nested leftward branch",()=>{
  const base=diagram("grid"),topics={...base.topics,root:topic("root",["innerRoot","other"]),
    innerRoot:topic("innerRoot",["branch"],{branchStructure:{layout:"logic",options:{logicDirection:"left"}}})};
  for(const rotation of [0,Math.PI/2,.37]){
    const map={...base,topics,boardTransform:{scale:1.7,rotation},scale:.7},rows=layoutMap(map);
    const {items}=buildScene(board(map))[0],mark=badge(items),row=topicBox(map,"branch")!;
    assert.equal(row.scopeRoot,"innerRoot");assert.equal(row.fold?.count,3);
    const move=similarity(map.origin,rotation,1.7),local=layoutIndex(rows).get("branch")!;
    const label=topicLabelBox(row,1.7*.7),expected=move.box(topicLabelBox(local,.7));
    small(label.at.x,expected.at.x);small(label.at.y,expected.at.y);
    small(mark.size,12*1.7*.7);
    assert(hitTopicFold(map,"branch",mark.at,rows));assert(!hitTopicFold(map,"branch",center(label),rows));
    const outside=move.point({x:local.box.at.x-2,y:center(local.box).y});
    assert(!hitTopicFold(map,"branch",outside,rows));
  }
});

test("a nested timeline keeps its ruler font separate from a folded topic's caption, date and count",()=>{
  const base=diagram("logic",{date:"2026-10-11",appearance:{fontFamily:"georgia"}});
  const map={...base,topics:{...base.topics,root:topic("root",["scope","other"]),
    scope:topic("scope",["branch"],{branchStructure:{layout:"timeline"},appearance:{fontFamily:"arial"}})}};
  const {items}=buildScene(board(map))[0],mark=badge(items);
  const ticks=items.filter(item=>item.kind==="nodeLabel"&&item.topicDepth===undefined);
  assert(ticks.length&&ticks.every(item=>item.kind==="nodeLabel"&&item.fontFamily==="arial"));
  const date=items.find(item=>item.kind==="nodeLabel"&&item.topicDepth===1&&!item.topicId);
  assert(date?.kind==="nodeLabel"&&date.text==="2026-10-11");
  assert.equal(date.fontFamily,"georgia");assert.equal(mark.fontFamily,"georgia");
  assert.equal(mark.text,"+3");assert(hitTopicFold(map,"branch",mark.at));
});

test("fold counts stay current when only a hidden grandchild changes, even with a very deep tree",()=>{
  const base=diagram("right"),topics={...base.topics},before=layoutMap(base);
  topics.deep={...topics.deep,childIds:["n0"]};
  for(let i=0;i<10000;i++)topics["n"+i]=topic("n"+i,i===9999?[]:["n"+(i+1)],{completed:true});
  const large={...base,topics};
  assert.equal(layoutIndex(before).get("branch")!.fold?.count,3);
  assert.equal(badge(buildScene(board(large))[0].items).text,"+10003");
  const narrow={...large,topics:{...topics,branch:{...topics.branch,appearance:{width:MIN_TOPIC_WIDTH}}}};
  const compact=badge(buildScene(board(narrow))[0].items);
  assert.equal(compact.text,"+");assert(hitTopicFold(narrow,"branch",compact.at));
  assert.equal(topicBox(narrow,"branch")?.fold?.count,10003);
  assert.equal(badge(buildScene(board({...base,layout:"org"}))[0].items).text,"+3");
});

test("expanding the badge is one reversible edit and animation hits track only the current live rows",()=>{
  const editor=new EditorSession(board(diagram("balanced")),{offset:{x:0,y:0},zoom:1});
  const ref={mapId:"map",topicId:"branch"},old=getMap(editor,"map")!,point=badge(buildScene(editor.doc)[0].items).at;
  assert(hitTopicFold(old,"branch",point)&&foldTopic(editor,ref));
  const opened=getMap(editor,"map")!;
  assert(!hitTopicFold(opened,"branch",point,layoutMap(old)));
  assert.equal(badge(buildScene(editor.doc)[0].items).text,"+1");
  assert.equal(editor.history.past.length,1);
  editor.undo();assert(hitTopicFold(getMap(editor,"map")!,"branch",point));
  editor.redo();assert.equal(topicBox(getMap(editor,"map")!,"inner")?.fold?.count,1);
  const motion=new MindLayoutMotion();
  motion.transition(opened,old,0);
  assert(!hitTopicFold(old,"branch",point,motion.liveRows(old.id)));
  assert(!motion.liveRows(old.id)!.find(row=>row.topic.id==="branch")!.fold);
  motion.tick(reflowDuration*.85);
  const active=motion.liveRows(old.id)!;
  const items=buildScene(board(old),{objects:new Map(),topicLayouts:motion.layouts})[0].items;
  const mark=badge(items);
  assert.equal(mark.text,"+3");assert(hitTopicFold(old,"branch",mark.at,active));
  assert(!active.some(row=>row.topic.id==="inner"));assert(!hitTopicFold(old,"inner",mark.at,active));
});

test("a check-only edit reuses the directional layout without shifting following labels or losing fold spacing",()=>{
  const map=diagram("right",{appearance:{width:156}}),rows=layoutMap(map),first=buildScene(board(map))[0];
  const updated=taskEdit(map,{...map,topics:{...map.topics,deep:{...map.topics.deep,completed:false}}})!;
  const next=layoutMap(updated),after=buildScene(board(updated))[0];
  assert.equal(previousTaskLayout(next),rows);
  assert.equal(topicBox(updated,"branch")!.checkLabelWidth,undefined);
  assert.equal(badge(after.items).text,"+3");
  const labels=(items:readonly Primitive[])=>items.filter(i=>i.kind==="nodeLabel").map(i=>i.topicId);
  assert.deepEqual(labels(after.items),labels(first.items));
  assert.deepEqual(after.items,buildScene(board({...updated,topics:{...updated.topics}}))[0].items);
});

test("a partial timeline viewport paints the badge, date, check and label in one indexed span",()=>{
  const base=diagram("timeline",{date:"2026-11-10"}),ids=Array.from({length:75},(_,i)=>"s"+i);
  const map={...base,topics:{...base.topics,root:topic("root",["branch","other",...ids]),
    ...Object.fromEntries(ids.map(id=>[id,topic(id)]))}};
  const [group]=buildScene(board(map)),{at}=badge(group.items);
  const ctx={save(){},restore(){},measureText:(s:string)=>({width:s.length*8,actualBoundingBoxLeft:s.length*4,
    actualBoundingBoxRight:s.length*4,actualBoundingBoxAscent:9,actualBoundingBoxDescent:3})};
  const index=new TopicViewport(ctx as unknown as CanvasRenderingContext2D);
  let mode="";
  const items=index.items(group,{min:at,max:{x:at.x+2,y:at.y+2}},work=>{mode=work.mode;});
  assert.equal(mode,"indexed");assert(items.length<group.items.length);
  assert.equal(badge(items).text,"+3");
  const i=items.findIndex(item=>item.kind==="nodeLabel"&&item.topicId==="branch");
  assert(i>0);assert.deepEqual(items.slice(i-1,i+4).map(item=>item.kind),["box","nodeLabel","nodeLabel","path","text"]);
});

test("translucent badges preserve the authored face and match the label ink in styled SVG",t=>{
  const context={save(){},restore(){},measureText:(s:string)=>({width:s.length*8})};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>context})}});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");});
  const base=diagram("left"),map={...base,scale:1.5,topics:{...base.topics,
    root:{...base.topics.root,collapsed:true,appearance:{fontFamily:"arial",fill:"transparent"}}}} as const;
  const [group]=buildScene(board(map)),mark=group.items.find(item=>item.kind==="text")!;
  const label=group.items.find(item=>item.kind==="nodeLabel")!;
  assert(mark.kind==="text"&&label.kind==="nodeLabel");assert.equal(mark.fontFamily,"arial");
  assert.equal(mark.text,"+5");assert.equal(mark.size,18);
  for(const {id,palette} of drawingThemes){
    const paint=(item:Primitive)=>palette?paintedItem(palette,"mindmap",item):item;
    const ink=paint(mark),title=paint(label);
    assert(ink.kind==="text"&&title.kind==="nodeLabel");assert.equal(ink.color,title.color);
    const svg=renderMindMapSvg(group,"折叠",-200,-200,500,500,id);
    assert(svg.includes('height="30" rx="15" fill="'+ink.color+'" fill-opacity=".14"'));
    assert.match(svg,/<text [^>]*font-size="18"[^>]*Arial[^>]*>\+5<\/text>/);
  }
});
