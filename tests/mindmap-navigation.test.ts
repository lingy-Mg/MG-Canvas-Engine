import assert from "node:assert/strict";
import {test} from "node:test";
import {MIND_LAYOUTS,type MindBranchStructure,type MindMap,type Topic} from "../core/document.ts";
import {center} from "../core/similarity.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {layoutMap,topicBox} from "../features/mindmap-layout.ts";
import {allowsTimelineDrop,canvasOrder,MindNavigation} from "../features/mindmap-navigation.ts";
import {canvasSiblings,getMap,reorderTopic} from "../features/mindmap.ts";
import {EditorSession} from "../session/editor.ts";

const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
const diagram=(layout:MindMap["layout"],...topics:Topic[]):MindMap=>({
  kind:"mindmap",id:"map",origin:{x:35,y:79},layout,rootId:"root",topics:Object.fromEntries(topics.map(t=>[t.id,t])),
});
const ref=(topicId:string)=>({topicId,mapId:"map"});
function setup(map:MindMap){
  const editor=new EditorSession({id:"board",schemaVersion:1,theme:"paper",objects:{map},order:["map"],assets:{}},
    {zoom:1,offset:{x:0,y:0}});
  const mind=new MindMapInput(editor,()=>map.id,()=>assert.fail("Unexpected draft"));
  const current=()=>getMap(editor,map.id)!;
  const position=(id:string)=>center(topicBox(current(),id)!.box);
  return {editor,mind,current,position};
}

const variants:MindBranchStructure[]=[
  ...MIND_LAYOUTS.map(layout=>({layout})),
  {layout:"org",options:{orgDirection:"up"}},{layout:"tree",options:{treeDirection:"left"}},
  {layout:"logic",options:{logicDirection:"left"}},{layout:"bracket",options:{bracketDirection:"left"}},
  {layout:"timeline",options:{timelineFlow:"vertical"}},{layout:"timeline",options:{timelineFlow:"horizontal"}},
  {layout:"fishbone",options:{fishboneDirection:"right"}},
];
const keys=["arrowleft","arrowright","arrowup","arrowdown"];

test("opposing nested layouts retain an arrow to both the child and the outer parent across all directions",()=>{
  for(const outer of variants)for(const inner of variants){
    const map={...diagram(outer.layout,topic("root",["branch"]),topic("branch",["child"],{branchStructure:inner}),topic("child")),
      structureOptions:outer.options,fishboneDirection:outer.options?.fishboneDirection};
    const rows=layoutMap(map);
    for(const [from,to] of [["root","branch"],["branch","child"],["child","branch"],["branch","root"]]){
      assert(keys.some(key=>new MindNavigation().next(map,rows,from,key)===to),JSON.stringify({outer,inner,from,to}));
    }
  }
});

test("mixed roots between two peers keep all visible topics reachable by keyboard",()=>{
  for(const outer of variants)for(const inner of variants){
    const map={...diagram(outer.layout,topic("root",["x","a","b"]),topic("x"),topic("b"),
      topic("a",["q","w"],{branchStructure:inner}),topic("q"),topic("w")),
      structureOptions:outer.options,fishboneDirection:outer.options?.fishboneDirection};
    const rows=layoutMap(map);
    const neighbors=(from:string)=>keys.map(key=>new MindNavigation().next(map,rows,from,key));
    const seen=new Set([map.rootId]);
    for(const id of seen)for(const peer of neighbors(id))if(peer)seen.add(peer);
    const label=JSON.stringify({outer,inner});
    assert.equal(seen.size,rows.length,label);
    const routes=neighbors("a");
    if(inner.layout!=="balanced")assert(routes.includes("root"),label);
    if(outer.layout==="tree")assert.deepEqual(routes.slice(2),["x","b"],label);
    if(outer.layout==="org")assert.deepEqual(routes.slice(0,2),["x","b"],label);
  }
});

test("a leading nested calendar can enter the earliest day, visit its outer neighbor and return to the root",()=>{
  const map=diagram("logic",topic("root",["a","b"]),topic("b"),
    topic("a",["later","earlier"],{branchStructure:{layout:"timeline",options:{timelineFlow:"vertical"}}}),
    topic("later",[],{date:"2026-06-20"}),topic("earlier",[],{date:"2026-06-01"}));
  const {mind}=setup(map);
  assert(mind.focus(map.id,"a"));
  for(const [key,id] of [["arrowdown","earlier"],["arrowleft","a"],["arrowright","b"],["arrowup","a"],["arrowleft","root"]]){
    assert(mind.navigate(key));assert.equal(mind.selected?.topicId,id);
  }
});

test("mixed roots keep their existing sibling and child arrows, using only a free arrow to leave",()=>{
  const map=diagram("right",topic("root",["above","branch","below"]),topic("above"),topic("below"),
    topic("branch",["child"],{branchStructure:{layout:"left"}}),topic("child"));
  const {mind}=setup(map);
  assert(mind.focus(map.id,"branch"));
  for(const [key,id] of [["arrowup","above"],["arrowdown","branch"],["arrowdown","below"],["arrowup","branch"],
    ["arrowleft","child"],["arrowright","branch"],["arrowright","root"],["arrowright","branch"]]){
    assert(mind.navigate(key));assert.equal(mind.selected?.topicId,id);
  }
  const offset={...map,topics:{...map.topics,root:topic("root",["branch","above","below"])}};
  const atEdge=setup(offset).mind;
  assert(atEdge.focus(offset.id,"branch"));
  assert(atEdge.navigate("arrowright"));assert.equal(atEdge.selected?.topicId,"root");
  assert(atEdge.navigate("arrowright"));assert.equal(atEdge.selected?.topicId,"branch");
  const full=diagram("right",topic("root",["above","branch","below"]),topic("above"),topic("below"),
    topic("branch",["l","r"],{branchStructure:{layout:"balanced"}}),topic("l",[],{side:"left"}),topic("r",[],{side:"right"}));
  const rows=layoutMap(full);
  for(const [key,id] of [["arrowleft","l"],["arrowright","r"],["arrowup","above"],["arrowdown","below"]]){
    assert.equal(new MindNavigation().next(full,rows,"branch",key),id);
  }
});

test("moving causes follows the displayed fishbone direction, including nested ribs and local roots",()=>{
  for(const fishboneDirection of ["left","right"] as const)for(const nested of [false,true]){
    const parent=nested?"fish":"root",branchStructure={layout:"fishbone",options:{fishboneDirection}} as const;
    const map={...diagram(nested?"logic":"fishbone",...(nested?[topic("root",[parent])]:[]),
      topic(parent,["above","below"],nested?{branchStructure}:undefined),topic("above",["a","b"]),topic("a"),topic("b"),
      topic("below",["c","d","e"]),topic("c"),topic("e"),topic("d",["detail"],{branchStructure:{layout:"org"}}),topic("detail")),
      fishboneDirection};
    const {editor,mind,current,position}=setup(map),before=editor.doc;
    assert.deepEqual(canvasSiblings(map,"a"),["a","b"]);
    assert.deepEqual(canvasSiblings(map,"d"),["e","d","c"]);
    assert.deepEqual(canvasOrder(map,"d"),{axis:"y",reverse:true});
    assert.deepEqual(canvasOrder(map,"detail"),{axis:"x",reverse:false});
    assert(mind.focus(map.id,"d"));assert(mind.navigate("arrowup"));assert.equal(mind.selected?.topicId,"e");
    assert(!reorderTopic(editor,ref("e"),-1));assert(!reorderTopic(editor,ref("c"),1));
    const start=position("d").y;
    assert(reorderTopic(editor,ref("d"),-1));assert(position("d").y<start);
    assert.deepEqual(current().topics.below.childIds,["c","e","d"]);
    assert.equal(editor.history.past.length,1);editor.undo();assert.equal(editor.doc,before);
    assert(reorderTopic(editor,ref("d"),-1,true));assert(position("d").y>start);
    assert.deepEqual(current().topics.below.childIds,["d","c","e"]);
  }
});

const first="2026-03-05",second="2026-04-06";
test("timeline moves follow inherited start days while the outline still edits stored order",()=>{
  const map=diagram("grid",topic("root",["schedule"]),
    topic("schedule",["a","b","c","u","v"],{branchStructure:{layout:"timeline",options:{timelineFlow:"vertical"}},date:first}),
    topic("a",["follow","explicit","other"],{date:first}),topic("follow"),topic("explicit",[],{date:first}),topic("other",[],{date:second}),
    topic("b",[],{date:second}),topic("c",["detail"],{date:first,endDate:second,branchStructure:{layout:"org"}}),
    topic("detail"),topic("u"),topic("v"));
  const {editor,current,position}=setup(map);
  assert.deepEqual(canvasSiblings(map,"a"),["a","c"]);
  assert.deepEqual(canvasSiblings(map,"follow"),["follow","explicit"]);
  assert.deepEqual(canvasSiblings(map,"u"),["u","v"]);
  assert.deepEqual(canvasSiblings(map,"other"),["other"]);
  assert.deepEqual(canvasOrder(map,"c"),{axis:"y",reverse:false});
  assert(!reorderTopic(editor,ref("b"),-1));assert(!reorderTopic(editor,ref("b"),1));
  assert.equal(editor.history.past.length,0);
  assert(reorderTopic(editor,ref("c"),-1));assert(position("c").y<position("a").y);
  assert.equal(current().topics.c.date,first);assert.equal(current().topics.c.endDate,second);
  assert(reorderTopic(editor,ref("follow"),1));assert.equal(current().topics.follow.date,undefined);
  assert(position("follow").y>position("explicit").y);
  editor.undo();editor.undo();
  assert(reorderTopic(editor,ref("b"),-1,true));assert.equal(current().topics.schedule.childIds[0],"b");
  assert.equal(current().topics.b.date,second);
});

test("timeline drops reject cross-date and invisible reorders while preserving reparenting and real same-day moves",()=>{
  for(const timelineFlow of ["vertical","horizontal","off-axis"] as const){
    const map={...diagram("timeline",topic("root",["a","b","c","u","v"]),
      topic("a",[],{date:first}),topic("b",[],{date:second}),topic("c",[],{date:first}),topic("u"),topic("v")),
      structureOptions:{timelineFlow}};
    const {editor,mind,current,position}=setup(map);
    function drop(from:string,to:string,edge:boolean,valid:boolean){
      const before=editor.doc,history=editor.history.past.length;
      const target=topicBox(current(),to)!.box,p=position(to),{axis}=canvasOrder(map,to);
      const point=edge?{...p,[axis]:target.at[axis]+1}:p;
      assert(mind.down(1,"mouse",position(from)));assert(mind.move(1,point));
      assert.equal(mind.decor().drop?.valid,valid);
      assert(mind.up(1,point));assert.equal(editor.history.past.length,history+Number(valid));
      if(valid)editor.undo();
      assert.equal(editor.doc,before);
    }
    drop("b","a",true,false);
    drop("a","c",true,false);
    drop("c","a",true,true);
    drop("v","u",true,true);
    drop("b","a",false,true);
    assert(!allowsTimelineDrop(map,["a","b"],{target:"c",place:"after"}));
    assert(!allowsTimelineDrop(map,["a","c"],{target:"root",place:"child"}));
    assert(allowsTimelineDrop(map,["a","c"],{target:"b",place:"child"}));
  }
});
