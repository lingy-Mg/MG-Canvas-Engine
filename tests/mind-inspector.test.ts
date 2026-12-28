import test from "node:test";
import assert from "node:assert/strict";
import {layoutOverrides,resetLayoutOptions,mindDepthState} from "../app/mind-inspector-state.ts";
import type {MindMap,Topic} from "../core/document.ts";
import {withVisibleDepth} from "../features/mindmap-levels.ts";

const node=(id:string,...childIds:string[]):Topic=>({id,text:id,collapsed:false,childIds});
const tree:MindMap={id:"map",kind:"mindmap",layout:"right",origin:{x:0,y:0},rootId:"root",topics:{
  root:node("root","a","b","c"),a:node("a","first"),b:node("b","second"),c:node("c"),
  first:node("first","item"),item:node("item","step"),step:node("step","task"),task:node("task"),
  second:node("second","leaf"),leaf:node("leaf"),
}};

test("the inspector counts the whole branch but infers levels from visible topics only",()=>{
  for(const [level,visible] of [1,4,6,8,9].entries()){
    const folded=withVisibleDepth(tree,"root",level);
    assert.deepEqual(mindDepthState(folded,"root"),{choice:String(level),visible,total:10,deepest:5});
    assert.equal(mindDepthState(withVisibleDepth(folded,"root"),"root").choice,"all");
  }
  const once=withVisibleDepth(tree,"a",0);
  assert.deepEqual(mindDepthState(once,"root"),{choice:"",visible:6,total:10,deepest:5});
  assert.deepEqual(mindDepthState(once,"a"),{choice:"0",visible:1,total:5,deepest:4});
  const twice=withVisibleDepth(once,"b",0);
  assert.equal(mindDepthState(twice,"root").choice,"1");
  assert.equal(mindDepthState(withVisibleDepth(twice,"root",0),"root").choice,"0");
  assert.equal(mindDepthState(withVisibleDepth(twice,"a",2),"root").choice,"");
});

test("deep levels remain selectable after an ancestor is folded without recursive traversal",()=>{
  const topics:Record<string,Topic>={};
  for(let i=0;i<=10000;i++)topics[i]=node(String(i),...(i===10000?[]:[String(i+1)]));
  const map={...tree,topics,rootId:"0"};
  const cut=withVisibleDepth(map,"0",7999);
  assert.deepEqual(mindDepthState(cut,"0"),{choice:"7999",visible:8000,total:10001,deepest:10000});
  assert.deepEqual(mindDepthState(withVisibleDepth(cut,"0",1),"0"),{choice:"1",visible:2,total:10001,deepest:10000});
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
  const singleSide:MindMap={...fish,structureOptions:{orgDirection:"up",fishboneFlow:"above"}};
  assert.deepEqual(layoutOverrides(singleSide,"root"),["fishboneDirection","fishboneFlow"]);
  assert.deepEqual(resetLayoutOptions(singleSide,"root").structureOptions,{orgDirection:"up"});
  const nested:MindMap={...tree,topics:{...tree.topics,b:{...tree.topics.b,branchStructure:{
    layout:"fishbone",options:{fishboneFlow:"below",timelineTicks:"day"},
  }}}};
  assert.deepEqual(resetLayoutOptions(nested,"b").topics.b.branchStructure,{layout:"fishbone",options:{timelineTicks:"day"}});
  const reset=resetLayoutOptions(fish,"root");
  assert.equal(reset.fishboneDirection,undefined);
  assert.equal(reset.structureOptions,fish.structureOptions);
  assert.deepEqual(layoutOverrides({...tree,layout:"tree",structureOptions:{treeDirection:"right"}},"root"),[]);
  const inactive:MindMap={...tree,structureOptions:{gridColumns:4}};
  assert.equal(resetLayoutOptions(inactive,"root"),inactive);
});
