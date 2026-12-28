import assert from "node:assert/strict";
import {test} from "node:test";
import type {MindMap,Topic} from "../core/document.ts";
import {isMindStructureOptions} from "../core/mind-structure.ts";
import {boxBounds,boxIntersectsRect,type Box,type Point} from "../core/geometry.ts";
import {mapSegment,segmentDistance,type PathSegment} from "../core/path-geometry.ts";
import {layoutGroups,layoutIndex,layoutMap} from "../features/mindmap-layout.ts";
import {planTopicAddition} from "../features/mindmap.ts";
import {mindBranches} from "../scene/mindmap-branches.ts";
import {MindLayoutMotion} from "../scene/mindmap-motion.ts";
import {reflowDuration} from "../scene/motion-timing.ts";

const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
function diagram(layout:MindMap["layout"],children:string[],...topics:Topic[]):MindMap{
  return {id:"map",kind:"mindmap",origin:{x:0,y:0},rootId:"root",layout,
    topics:Object.fromEntries([topic("root",children),...topics].map(row=>[row.id,row]))};
}
const cx=(box:Box)=>box.at.x+box.width/2;
const cy=(box:Box)=>box.at.y+box.height/2;
const near=(a:number,b:number)=>assert(Math.abs(a-b)<1e-7,a+" ≠ "+b);

/** Check actual line segments, including mixed-scope offsets and curved braces. */
function clearGeometry(map:MindMap){
  const rows=layoutMap(map),index=layoutIndex(rows);
  for(const [i,row] of rows.entries())for(const peer of rows.slice(i+1)){
    assert(!boxIntersectsRect(row.box,boxBounds(peer.box)),map.layout+" "+row.topic.id+"/"+peer.topic.id);
  }
  for(const {view,rows:local,offset,attachments} of layoutGroups(map,rows)){
    const world=({x,y}:Point)=>({x:x+offset.x,y:y+offset.y});
    for(const line of mindBranches(view,local,attachments)){
      const [from,c1,c2,to]=line.points;
      const segments:readonly PathSegment[]=line.segments??(line.curved?[{from,to,controls:{c1,c2}}]:
        line.points.slice(1).map((point,i)=>({from:line.points[i],to:point})));
      for(const part of segments){
        const segment=mapSegment(part,world);
        for(const {topic,box:{at,width,height}} of rows){
          // The stem meets its own rounded parent just inside the bounding box.
          if(view.layout==="tree"&&line.target&&index.get(line.target)?.parent===topic.id)continue;
          const inside={min:{x:at.x+.01,y:at.y+.01},max:{x:at.x+width-.01,y:at.y+height-.01}};
          assert(segmentDistance(segment,inside,0)>0,view.layout+" → "+line.target+" crosses "+topic.id);
        }
      }
    }
  }
}

test("fishbone reserves both sides of diagonal ribs for tall categories, long causes and mixed sub-causes",()=>{
  const ids=Array.from({length:16},(_,i)=>"cause-"+i);
  const base=diagram("fishbone",["people","process","parts","machines","climate"],
    topic("people",ids),...ids.map(id=>topic(id)),topic("process",["slow","repeat"]),
    topic("slow",["inspect","check"]),topic("inspect"),topic("check"),topic("repeat"),
    topic("parts",[],{text:"超长分类\n".repeat(25),appearance:{width:78}}),
    topic("machines",["tools"]),topic("tools",["gear","belt"],{branchStructure:{layout:"tree"}}),
    topic("gear"),topic("belt"),topic("climate"));
  for(const fishboneDirection of ["left","right"] as const)for(const scale of [.5,.7,1,2]){
    const map={...base,fishboneDirection,scale,spacing:4},rows=layoutIndex(layoutMap(map));
    clearGeometry(map);
    assert(cy(rows.get("cause-0")!.box)<cy(rows.get("cause-15")!.box));
    assert(cy(rows.get("slow")!.box)>cy(rows.get("repeat")!.box));
    const first=rows.get("people")!;
    const folded={...map,topics:{...map.topics,people:{...first.topic,collapsed:true}}};
    const compact=layoutIndex(layoutMap(folded));
    assert(!compact.has("cause-0"));
    assert(Math.abs(cy(compact.get("people")!.box))<Math.abs(cy(first.box)));
    clearGeometry(folded);
  }
});

test("single-sided fishbones give each category a separate tap and keep the opposite side clear",()=>{
  assert(!isMindStructureOptions({matrixBorders:"all"}));
  assert(!isMindStructureOptions({fishboneFlow:"left"}));
  const map=diagram("fishbone",["a","b","c","d"],topic("a",["a1","a2"]),topic("a1"),topic("a2"),
    topic("b",[],{text:"采购\n人员\n变更\n".repeat(5)}),topic("c",["c1"]),topic("c1"),topic("d"));
  assert.deepEqual(layoutMap(map),layoutMap({...map,structureOptions:{fishboneFlow:"paired"}}));
  for(const fishboneFlow of ["above","below"] as const)for(const fishboneDirection of ["left","right"] as const){
    const single={...map,fishboneDirection,structureOptions:{fishboneFlow}};
    assert(isMindStructureOptions(single.structureOptions));
    const rows=layoutMap(single),side=fishboneFlow==="above"?-1:1;
    clearGeometry(single);
    for(const {box} of rows.slice(1))assert(side*cy(box)>box.height/2);
    const ribs=Array.from(mindBranches(single,rows)).filter(l=>l.target&&map.topics.root.childIds.includes(l.target));
    assert.equal(ribs.length,4);
    for(const [i,rib] of ribs.entries()){
      if(i)assert(Math.abs(rib.points[0].x)>Math.abs(ribs[i-1].points[0].x));
      near(rib.points[0].y,0);
    }
  }
});

test("a cause stays connected to the displayed sloping rib throughout insertion and removal",()=>{
  const before=diagram("fishbone",["category"],topic("category",["first"]),topic("first"));
  const after=planTopicAddition(before,"category","child","second")!.map;
  const motion=new MindLayoutMotion();
  for(const [start,goal] of [[before,after],[after,before]]){
    motion.transition(start,goal,0);
    for(const time of [1,80,reflowDuration-1]){
      motion.tick(time);
      const lines=[...mindBranches(goal,motion.layouts.get(goal.id)!)];
      const [join,tip]=lines.find(line=>line.target==="category")!.points;
      for(const id of ["first","second"]){
        const [tap,port]=lines.find(line=>line.target===id)!.points;
        near(tap.y,port.y);
        const fraction=(tap.y-join.y)/(tip.y-join.y);
        assert(fraction>=0&&fraction<=1);
        near(tap.x,join.x+fraction*(tip.x-join.x));
      }
    }
    motion.tick(reflowDuration);assert(!motion.active);
  }
});

test("organization and logic parents align to the actual mixed child roots, including mirrored levels",()=>{
  for(const orgDirection of ["down","up"] as const)for(const logicDirection of ["left","right"] as const){
    const base=diagram("org",["wide","tall","plain"],
      topic("wide",["wide-child"],{branchStructure:{layout:"right"}}),
      topic("wide-child",[],{text:"很宽的文字用来模拟向右展开的不对称分支"}),
      topic("tall",["t1","t2","t3"],{branchStructure:{layout:"tree"}}),
      topic("t1"),topic("t2"),topic("t3"),topic("plain"));
    const org={...base,structureOptions:{orgDirection}},logic={...base,layout:"logic" as const,structureOptions:{logicDirection}};
    const boxes=(map:MindMap)=>{const index=layoutIndex(layoutMap(map));return (id:string)=>index.get(id)!.box;};
    const chart=boxes(org),columns=boxes(logic);
    near(cx(chart("root")),(cx(chart("wide"))+cx(chart("plain")))/2);
    near(cy(columns("root")),cy(columns("tall")));
    clearGeometry(org);clearGeometry(logic);
  }
});

test("grid alignment follows the visible card edge even with asymmetric mixed roots and large subtrees",()=>{
  const base=diagram("grid",["a","b","c","d","e"],
    topic("a",["a1","a2"]),topic("a1",[],{text:"比父主题更宽的文字"}),topic("a2"),
    topic("b"),topic("c",["child"],{branchStructure:{layout:"left"}}),
    topic("child",[],{text:"嵌套结构"}),topic("d"),topic("e",[],{appearance:{width:185}}));
  for(const gridAlignment of ["left","center","right"] as const){
    const map={...base,structureOptions:{gridColumns:2,gridAlignment}},index=layoutIndex(layoutMap(map));
    const position=({at,width}:Box)=>at.x+width*(gridAlignment==="center"?.5:gridAlignment==="right"?1:0);
    for(const id of ["c","e"])near(position(index.get(id)!.box),position(index.get("a")!.box));
    clearGeometry(map);
  }
});

test("a nested grid reserves its whole return rail even after several wraps",()=>{
  for(const layout of ["left","right","balanced","tree","bracket"] as const){
    const base=diagram(layout,["a","b"],topic("a",["a1","a2"],{branchStructure:{layout:"grid",options:{gridColumns:1}}}),
      topic("a1",["b1","b2"]),topic("a2"),topic("b1",["c1","c2"]),topic("b2"),topic("c1"),topic("c2"),topic("b"));
    const map={...base,scale:2,spacing:80};
    const [parent,child]=layoutGroups(map,layoutMap(map)),frame=parent.attachments!.get("a")!.frame;
    for(const {box,gridRail} of child.rows)if(gridRail!==undefined){
      assert(child.offset.x+cx(box)+gridRail>frame.at.x);
    }
    clearGeometry(map);
  }
});

test("a tree stem touches the capsule and a reversed nested subtree enters via its nearer edge",()=>{
  for(const treeDirection of ["left","right"] as const){
    const childDirection=treeDirection==="left"?"right":"left";
    const base=diagram("tree",["child"],topic("child",["a","b"],{branchStructure:{layout:"tree",options:{treeDirection:childDirection}}}),
      topic("a"),topic("b",[],{text:"长标题\n".repeat(10)}));
    const map={...base,skin:"capsule" as const,structureOptions:{treeDirection}};
    const [outer]=layoutGroups(map,layoutMap(map)),root=outer.rows[0].box;
    const [stem,around]=[...mindBranches(outer.view,outer.rows,outer.attachments)];
    const p=stem.points[0],r=root.height/2;
    const x=treeDirection==="left"?root.at.x+root.width-r:root.at.x+r;
    near(Math.hypot(p.x-x,p.y-cy(root)),r);
    const {frame}=outer.attachments!.get("child")!;
    assert(around.points.some(p=>p.y===frame.at.y));
    assert(around.points.every(p=>p.y<frame.at.y+frame.height));
    clearGeometry(map);
  }
});

test("singleton braces span multiline labels and small maps keep heavy strokes separate",()=>{
  const singleton=diagram("bracket",["a"],topic("a",[],{text:"多行主题\n".repeat(6)}));
  const rows=layoutMap(singleton),[brace]=mindBranches(singleton,rows);
  assert(brace.points.at(-1)!.y-brace.points[0].y>rows[1].box.height*.8);
  for(const layout of ["tree","logic","bracket","org"] as const){
    const heavy={appearance:{strokeWidth:8}};
    const map={...diagram(layout,["a","b"],topic("a",[],heavy),topic("b",[],heavy)),scale:.5,spacing:4};
    const [,{box:a},{box:b}]=layoutMap(map);
    assert((layout==="org"?b.at.x-a.at.x-a.width:b.at.y-a.at.y-a.height)>8);
  }
});
