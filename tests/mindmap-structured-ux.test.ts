import {test} from "node:test";
import assert from "node:assert/strict";
import type {MindMap,Topic} from "../core/document.ts";
import {boxBounds,boxIntersectsRect,type Box} from "../core/geometry.ts";
import {segmentDistance} from "../core/path-geometry.ts";
import {layoutMap,layoutIndex} from "../features/mindmap-layout.ts";
import {mindBranches} from "../scene/mindmap-branches.ts";

const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
function diagram(layout:MindMap["layout"],children:string[],...topics:Topic[]):MindMap{
  return {id:"map",kind:"mindmap",origin:{x:0,y:0},rootId:"root",layout,
    topics:Object.fromEntries([topic("root",children),...topics].map(t=>[t.id,t]))};
}
const rowGap=(a:Box,b:Box)=>b.at.y-a.at.y-a.height;

test("tree keeps the first child close and separates groups on return to a shallower level",()=>{
  const map=diagram("tree",["a","b"],topic("a",["a1","a2"]),topic("a1"),topic("a2"),topic("b"));
  for(const treeDirection of ["left","right"] as const){
    const rows=layoutMap({...map,structureOptions:{treeDirection}}),[,a,one,two,b]=rows.map(row=>row.box);
    assert(rowGap(a,one)<rowGap(one,two));
    assert(rowGap(one,two)<rowGap(two,b));
    const [,folded,peer]=layoutMap({...map,structureOptions:{treeDirection},
      topics:{...map.topics,a:{...map.topics.a,collapsed:true}}});
    assert.equal(rowGap(folded.box,peer.box),rowGap(one,two));
  }
});

test("short peers reuse the empty space beside a deep branch and keep consistent gaps on a fold",()=>{
  const ids=Array.from({length:9},(_,i)=>"child"+i);
  for(const layout of ["logic","org","bracket"] as const){
    const map=diagram(layout,["a","b","c"],topic("a",ids),topic("b"),topic("c"),...ids.map(id=>topic(id)));
    for(const structureOptions of [undefined,{logicDirection:"left",bracketDirection:"left",orgDirection:"up"}] as const){
      const rows=layoutIndex(layoutMap({...map,structureOptions}));
      const a=rows.get("a")!.box,b=rows.get("b")!.box;
      assert.equal(layout==="org"?b.at.x-a.at.x-a.width:rowGap(a,b),17);
      const folded=layoutIndex(layoutMap({...map,structureOptions,topics:{...map.topics,a:{...map.topics.a,collapsed:true}}}));
      // A badge can widen the folded label. The gap between peers stays constant.
      const head=folded.get("a")!.box,next=folded.get("b")!.box;
      assert.equal(layout==="org"?next.at.x-head.at.x-head.width:rowGap(head,next),17);
    }
  }
});

test("contours protect distant branches across alternating widths and unequal depths in both directions",()=>{
  for(const layout of ["logic","org","bracket"] as const){
    const map=diagram(layout,["a","b","c","d"],topic("a",["a1","a2"],{appearance:{width:52}}),
      topic("a1"),topic("a2",["last","last2"]),topic("last"),topic("last2"),
      topic("b",[],{appearance:{width:154}}),topic("c",["c1","c2","c3"]),
      topic("c1"),topic("c2",[],{text:"多行\n说明\n文字"}),topic("c3",["leaf"]),topic("leaf"),topic("d",[],{appearance:{width:196}}));
    for(const structureOptions of [undefined,{logicDirection:"left",bracketDirection:"left",orgDirection:"up"}] as const){
      const chart={...map,structureOptions,spacing:4,scale:.5},rows=layoutMap(chart);
      for(const [i,{box}] of rows.entries())for(const other of rows.slice(i+1)){
        assert(!boxIntersectsRect(box,boxBounds(other.box)),layout);
      }
      for(const line of mindBranches(chart,rows)){
        const parts=line.segments??line.points.slice(1).map((to,i)=>({from:line.points[i],to}));
        for(const part of parts)for(const {topic,box:{at,width,height}} of rows){
          const inside={min:{x:at.x+.01,y:at.y+.01},max:{x:at.x+width-.01,y:at.y+height-.01}};
          assert(segmentDistance(part,inside,0)>0,layout+" "+topic.id);
        }
      }
    }
  }
});

test("automatic grids adapt to measured card shape while explicit columns and thick rails stay clear",()=>{
  const ids=Array.from({length:7},(_,i)=>"item"+i);
  function grid(text:string,width:number){
    return diagram("grid",ids,...ids.map(id=>topic(id,[],{text,appearance:{width,strokeWidth:8}})));
  }
  const columns=(map:MindMap)=>layoutMap(map).filter(r=>r.gridRow===0).length;
  const wide=grid("宽",196),tall=grid("窄\n长\n卡\n片",88);
  assert.equal(columns(wide),2);
  assert.equal(columns(tall),4);
  for(const map of [wide,tall]){
    const fixed={...map,scale:.5,spacing:4,structureOptions:{gridColumns:3}};
    assert.equal(columns(fixed),3);
    const [root,...cards]=layoutMap(fixed);
    assert(root.gridRail!==undefined);
    const rail=root.box.at.x+root.box.width/2+root.gridRail;
    assert(Math.min(...cards.map(row=>row.box.at.x))-rail>5);
  }
});

test("contour placement handles deep trees without recursion",()=>{
  const ids=Array.from({length:6000},(_,i)=>"n"+i);
  const nodes=ids.map((id,i)=>topic(id,ids.slice(i+1,i+2)));
  for(const layout of ["logic","org","bracket"] as const){
    const rows=layoutMap(diagram(layout,[ids[0]],...nodes));
    assert.equal(rows.at(-1)!.depth,ids.length);
  }
});
