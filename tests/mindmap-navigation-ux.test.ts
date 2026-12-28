import assert from "node:assert/strict";
import {test} from "node:test";
import {mindExample} from "../app/mind-examples.ts";
import {MIND_LAYOUTS,type MindMap,type Topic} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {layoutIndex,layoutMap} from "../features/mindmap-layout.ts";
import {canvasSiblings,finishTopicDraft,getMap,initialMindMap,planPrimaryDrop,planTopicAddition,planTopicPaste,
  reorderTopic,topicDraft,withBranchLayout,withMindLayout,withTopicRows} from "../features/mindmap.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {EditorSession} from "../session/editor.ts";

const blank=initialMindMap({x:80,y:65},"map","root");
const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
const mapOf=(layout:MindMap["layout"],...topics:Topic[]):MindMap=>({
  ...blank,layout,topics:Object.fromEntries(topics.map(t=>[t.id,t])),
});
const ref=(topicId:string)=>({topicId,mapId:"map"});
function setup(map:MindMap){
  const editor=new EditorSession({id:"board",schemaVersion:1,theme:"paper",objects:{map},order:["map"],assets:{}},
    {zoom:1,offset:{x:0,y:0}});
  const mind=new MindMapInput(editor,()=>map.id,()=>assert.fail("Unexpected draft"));
  const step=(key:string,id:string)=>{
    assert.ok(mind.navigate("arrow"+key),key+" to "+id);
    assert.equal(mind.selected?.topicId,id,key);
  };
  return {editor,mind,step,current:()=>getMap(editor,map.id)!};
}
function sides(map:MindMap){
  const rows=layoutIndex(layoutMap(map));
  return map.topics[map.rootId].childIds.map(id=>rows.get(id)?.side);
}

for(const layout of ["left","right"] as const)test(layout+" authoring keeps both sides available for a later switch to balanced",()=>{
  const source={...blank,layout};
  const first=planTopicAddition(source,"root","child","a")!.map;
  const after=planTopicAddition(first,"a","sibling","b")!.map;
  const before=planTopicAddition(after,"a","sibling-before","c")!.map;
  const imported=withTopicRows(source,[{text:"A"},{text:"B"},{text:"C"}])!;
  const sample=mindExample(source,false,"2027-03-01");
  const pasted=planTopicPaste(source,"root",[blank,blank,blank])!.map;
  for(const map of [before,imported,sample,pasted]){
    assert.deepEqual(sides(map),[layout,layout,layout]);
    for(const id of map.topics.root.childIds)assert.equal(map.topics[id].side,undefined);
    const {editor}=setup(map);
    const saved=decodeProject(encodeProject(editor.doc,new AssetVault())).document.objects.map as MindMap;
    assert.deepEqual(sides(withMindLayout(saved,"balanced")!),["right","left","right"]);
  }
  const directed=mapOf(layout,topic("root",["a","b","c"]),topic("a",[],{side:"right"}),
    topic("b",[],{side:"left"}),topic("c"));
  const moved=planPrimaryDrop(directed,["b"],{target:"c",place:"after",side:layout})!;
  assert.deepEqual(moved.topics.root.childIds,["a","c","b"]);
  assert.equal(moved.topics.b.side,"left");
  const {editor,current}=setup(directed);
  assert(reorderTopic(editor,ref("a"),1));
  assert.equal(current().topics.a.side,"right");
  editor.undo();
  assert.deepEqual(current(),directed);
});

test("balanced insertion fills the sparse side across Tab, bulk paste and nested layouts while explicit choices win",()=>{
  const source=mapOf("balanced",topic("root",["a","b"]),topic("a"),topic("b",[],{side:"right"}));
  const {editor,current}=setup(source);
  const draft=topicDraft(editor,ref("root"),"child","c")!;
  assert(finishTopicDraft(editor,draft,"未分配"));
  assert.deepEqual(sides(current()),["right","right","left"]);
  editor.undo();assert.deepEqual(current(),source);
  const direct=topicDraft(editor,ref("root"),"child","forced","right")!;
  assert(finishTopicDraft(editor,direct,"指定右侧"));
  assert.deepEqual(sides(current()),["right","right","right"]);
  const sibling=planTopicAddition(source,"a","sibling","s")!.map;
  assert.equal(sibling.topics.s.side,"right");
  const rows=withTopicRows(source,[{text:"C"},{text:"D"},{text:"E"}],"root")!;
  const paste=planTopicPaste(source,"root",[blank,blank,blank])!.map;
  for(const map of [rows,paste])assert.deepEqual(sides(map),["right","right","left","left","right"]);
  const nested=withBranchLayout(mapOf("org",topic("root",["branch"]),topic("branch",["a","b"]),
    topic("a",[],{side:"left"}),topic("b",[],{side:"left"})),"branch","balanced")!;
  assert.equal(planTopicAddition(nested,"branch","child","c")!.map.topics.c.side,"right");
});

test("arrow navigation retraces nested branches and survives a blocked lateral arrow",()=>{
  for(const layout of MIND_LAYOUTS){
    const left=layout==="left"||layout==="fishbone";
    const map=mapOf(layout,topic("root",["branch"]),
      topic("branch",["top","mid","bottom"],{branchStructure:{layout:left?"left":"right"}}),topic("top"),topic("mid"),topic("bottom"));
    const {mind,step,editor}=setup(map);
    assert(mind.focus("map","bottom"));
    step(left?"right":"left","branch");
    const vertical=layout==="org"||layout==="timeline"||layout==="grid";
    step(vertical?"up":left?"right":"left","root");
    step(vertical?"down":left?"left":"right","branch");
    step(left?"left":"right","bottom");
    assert.equal(editor.history.past.length,0);
  }
  const {mind,step}=setup(mapOf("left",topic("root",["branch"]),topic("branch",["a","b","c"]),topic("a"),topic("b"),topic("c")));
  assert(mind.focus("map","c"));
  step("right","branch");assert.equal(mind.navigate("arrowup"),undefined);step("left","c");
});

test("grid arrows follow columns, retrace a short last row and continue below a card's expanded children",()=>{
  const map={...mapOf("grid",topic("root",["a","b","c","d","e"]),topic("a",["child"]),topic("child"),
    topic("b"),topic("c",[],{text:"非常宽的卡片标题"}),topic("d"),topic("e")),
    structureOptions:{gridColumns:3}};
  const {mind,step,editor}=setup(map);
  assert(mind.focus("map","a"));step("down","child");step("down","d");step("up","child");step("up","a");
  step("right","b");step("down","e");step("up","b");
  step("right","c");step("down","e");step("up","c");
  step("right","d");step("up","a");step("up","root");
  assert.equal(editor.history.past.length,0);
  const narrow=setup({...map,structureOptions:{gridColumns:1},
    topics:{...map.topics,a:{...map.topics.a,collapsed:true}}});
  assert(narrow.mind.focus("map","root"));
  for(const id of ["a","b","c","d","e"])narrow.step("down",id);
  assert.equal(narrow.mind.navigate("arrowdown"),undefined);
  for(const id of ["d","c","b","a","root"])narrow.step("up",id);
});

test("fishbone navigation and reorder use each actual rib lane in both single-sided modes",()=>{
  for(const fishboneFlow of ["above","below"] as const){
    const base=mapOf("fishbone",topic("root",["first","second"]),topic("first",["a","b"]),topic("second",["c","d"]),
      topic("a"),topic("b"),topic("c"),topic("d"));
    const map={...base,structureOptions:{fishboneFlow}};
    const {mind,step,editor,current}=setup(map);
    for(const pair of [["a","b"],["c","d"]]){
      const [above,below]=fishboneFlow==="above"?pair:[...pair].reverse();
      assert.deepEqual(canvasSiblings(map,below),[above,below]);
      const rows=layoutIndex(layoutMap(map));
      assert.ok(rows.get(above)!.box.at.y<rows.get(below)!.box.at.y);
      assert(mind.focus("map",below));step("up",above);step("down",below);
      assert(reorderTopic(editor,ref(below),-1));
      assert.deepEqual(canvasSiblings(current(),below),[below,above]);
      editor.undo();assert.deepEqual(current(),map);
    }
  }
});
