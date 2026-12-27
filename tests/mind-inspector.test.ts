import test from "node:test";
import assert from "node:assert/strict";
import {layoutOverrides,resetLayoutOptions,visibleDepthChoice} from "../app/mind-inspector-state.ts";
import type {MindMap,Topic} from "../core/document.ts";
import {withVisibleDepth} from "../features/mindmap-levels.ts";

const node=(id:string,...childIds:string[]):Topic=>({id,text:id,collapsed:false,childIds});
const tree:MindMap={id:"map",kind:"mindmap",layout:"right",origin:{x:0,y:0},rootId:"root",topics:{
  root:node("root","a","b","c"),a:node("a","first"),b:node("b","second"),c:node("c"),
  first:node("first","item"),item:node("item","step"),step:node("step","task"),task:node("task"),
  second:node("second","leaf"),leaf:node("leaf"),
}};

test("the depth preset reflects visible branches, ignoring hidden descendants and shorter leaves",()=>{
  for(const level of [0,1,2,3]){
    const folded=withVisibleDepth(tree,"root",level);
    assert.equal(visibleDepthChoice(folded,"root"),String(level));
    assert.equal(visibleDepthChoice(withVisibleDepth(folded,"root"),"root"),"all");
  }
  const once=withVisibleDepth(tree,"a",0);
  assert.equal(visibleDepthChoice(once,"root"),"");
  assert.equal(visibleDepthChoice(once,"a"),"0");
  const twice=withVisibleDepth(once,"b",0);
  assert.equal(visibleDepthChoice(twice,"root"),"1");
  assert.equal(visibleDepthChoice(withVisibleDepth(twice,"root",0),"root"),"0");
  assert.equal(visibleDepthChoice(withVisibleDepth(tree,"root",4),"root"),"");
});

test("resetting timeline options preserves dates, other layout preferences, the parent and sibling branches",()=>{
  const nested:MindMap={...tree,layout:"grid",structureOptions:{gridColumns:4,timelineFlow:"horizontal"},
    topics:{...tree.topics,a:{...tree.topics.a,branchStructure:{layout:"timeline",options:{
      gridColumns:3,timelineFlow:"vertical",timelineScale:"equal",timelineTicks:"month",
    }}},b:{...tree.topics.b,branchStructure:{layout:"fishbone",options:{fishboneDirection:"right"}}},
    first:{...tree.topics.first,date:"2026-12-28",endDate:"2027-01-05"}}};
  assert.deepEqual(layoutOverrides(nested,"a"),["timelineFlow","timelineScale","timelineTicks"]);
  const next=resetLayoutOptions(nested,"a");
  assert.deepEqual(next.topics.a.branchStructure,{layout:"timeline",options:{gridColumns:3}});
  assert.equal(next.topics.first,nested.topics.first);
  assert.equal(next.topics.b,nested.topics.b);
  assert.equal(next.structureOptions,nested.structureOptions);
  assert.equal(resetLayoutOptions(next,"a"),next);
  assert.equal(resetLayoutOptions(next,"first"),next);
  assert.equal(resetLayoutOptions(next,"unknown"),next);
  const whole=resetLayoutOptions(nested,"root");
  assert.deepEqual(whole.structureOptions,{timelineFlow:"horizontal"});
  assert.equal(whole.topics,nested.topics);
  assert.deepEqual(resetLayoutOptions(nested,"b").topics.b.branchStructure,{layout:"fishbone"});
});

test("only active non-default layout options can be reset, including whole-map fishbone direction",()=>{
  const fish:MindMap={...tree,layout:"fishbone",fishboneDirection:"right",structureOptions:{orgDirection:"up"}};
  assert.deepEqual(layoutOverrides(fish,"root"),["fishboneDirection"]);
  const reset=resetLayoutOptions(fish,"root");
  assert.equal(reset.fishboneDirection,undefined);
  assert.equal(reset.structureOptions,fish.structureOptions);
  assert.deepEqual(layoutOverrides({...tree,layout:"tree",structureOptions:{treeDirection:"right"}},"root"),[]);
  const old:MindMap={...tree,layout:"matrix",structureOptions:{matrixBorders:"headers"}};
  assert.equal(resetLayoutOptions(old,"root"),old);
});
