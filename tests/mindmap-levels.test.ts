import assert from "node:assert/strict";
import {test} from "node:test";
import {MIND_LAYOUTS,type MindMap,type Topic} from "../core/document.ts";
import {layoutMap,parentIndex} from "../features/mindmap-layout.ts";
import {changeTopicLevel,levelDrop,withBalancedSides,withVisibleDepth} from "../features/mindmap-levels.ts";
import {canvasSiblings,finishTopicDraft,getMap,revealTopicPath,topicDraft} from "../features/mindmap.ts";
import {EditorSession} from "../session/editor.ts";

const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
const diagram=(layout:MindMap["layout"],...topics:Topic[]):MindMap=>({
  kind:"mindmap",id:"map",rootId:"root",layout,origin:{x:0,y:0},topics:Object.fromEntries(topics.map(t=>[t.id,t])),
});
const ref=(topicId:string)=>({topicId,mapId:"map"});
function setup(map:MindMap){
  const editor=new EditorSession({id:"board",schemaVersion:1,theme:"paper",objects:{map},order:["map"],assets:{}},
    {zoom:1,offset:{x:0,y:0}});
  return {editor,read:()=>getMap(editor,map.id)!};
}

for(const layout of MIND_LAYOUTS)test(`${layout} indents and promotes the whole branch in canvas order, with one undo per step`,()=>{
  const map=diagram(layout,topic("root",["a","b"]),topic("a"),topic("b",["c","d","e"]),
    topic("c",["cc"],{collapsed:true}),topic("cc"),topic("d",["detail"]),topic("detail"),
    topic("e",["ee"],{collapsed:true}),topic("ee"));
  const {editor,read}=setup(map),before=editor.doc;
  const previous=layout==="fishbone"?"e":"c";
  assert(!changeTopicLevel(editor,ref("root"),true));
  assert(!changeTopicLevel(editor,ref("b"),false));
  assert(!changeTopicLevel(editor,ref(previous),true));
  assert.equal(editor.history.past.length,0);
  assert(changeTopicLevel(editor,ref("d"),true));
  const indented=editor.doc;
  assert.equal(parentIndex(read()).get("d"),previous);
  assert.equal(read().topics[previous].collapsed,false);
  assert.deepEqual(read().topics[previous].childIds,[previous+previous,"d"]);
  assert.equal(parentIndex(read()).get("detail"),"d");
  assert(layoutMap(read()).some(row=>row.topic.id==="detail"));
  assert(changeTopicLevel(editor,ref("d"),false));
  const promoted=editor.doc;
  assert.deepEqual(read().topics.b.childIds,["c","d","e"]);
  assert.deepEqual(canvasSiblings(read(),"d"),canvasSiblings(map,"d"));
  assert.equal(editor.history.past.length,2);
  editor.undo();assert.equal(editor.doc,indented);
  editor.undo();assert.equal(editor.doc,before);
  editor.redo();editor.redo();assert.equal(editor.doc,promoted);
});

test("nested fishbone promotion follows a lower rib in both directions",()=>{
  for(const fishboneDirection of ["left","right"] as const){
    const map=diagram("org",topic("root",["fish"]),topic("fish",["a","b"],{branchStructure:{layout:"fishbone",options:{fishboneDirection}}}),
      topic("a"),topic("b",["c","d","e"]),topic("c"),topic("d"),topic("e"));
    const {editor,read}=setup(map);
    assert(changeTopicLevel(editor,ref("d"),true));
    assert.equal(parentIndex(read()).get("d"),"e");
    assert(changeTopicLevel(editor,ref("d"),false));
    assert.deepEqual(canvasSiblings(read(),"d"),["e","d","c"]);
  }
});

test("indent skips the opposite side and other days, respecting locked and hidden maps",()=>{
  const map=diagram("balanced",topic("root",["a","b","c"]),topic("a"),topic("b"),topic("c"));
  const {editor,read}=setup(map);
  assert.equal(levelDrop(map,"b",true),undefined);
  assert.equal(levelDrop(map,"c",true)?.target,"a");
  assert(editor.setLayerLocks(["map"],true));
  assert(!changeTopicLevel(editor,ref("c"),true));
  assert(editor.setLayerLocks(["map"],false));
  assert(editor.setLayerVisibility(["map"],false));
  assert(!changeTopicLevel(editor,ref("c"),true));
  assert.equal(editor.history.past.length,0);
  assert(editor.showAllLayers());
  assert(changeTopicLevel(editor,ref("c"),true));
  assert(changeTopicLevel(editor,ref("c"),false));
  assert.deepEqual(canvasSiblings(read(),"c"),["a","c"]);
  assert.deepEqual(canvasSiblings(read(),"b"),["b"]);
  const timeline=diagram("timeline",topic("root",["a","b","c"]),topic("a",[],{date:"2026-01-01"}),
    topic("b",[],{date:"2026-01-07"}),topic("c",[],{date:"2026-01-01"}));
  assert.equal(levelDrop(timeline,"b",true),undefined);
  assert.equal(levelDrop(timeline,"c",true)?.target,"a");
});

test("depth is relative to the chosen topic and preserves hidden detail and neighboring folds",()=>{
  for(const layout of MIND_LAYOUTS){
    const map=diagram(layout,topic("root",["a","b"]),topic("a",["aa"],{collapsed:true}),topic("aa"),
      topic("b",["c","leaf"],{collapsed:true,branchStructure:{layout:"org"}}),topic("leaf"),
      topic("c",["d"]),topic("d",["e"],{collapsed:true}),topic("e"));
    const visible=(m:MindMap)=>layoutMap(m).map(row=>row.topic.id).sort();
    assert.equal(withVisibleDepth(map,"b",0),map);
    const one=withVisibleDepth(map,"b",1);
    assert.deepEqual(visible(one),["a","b","c","leaf","root"],layout);
    assert.equal(one.topics.d,map.topics.d);
    assert.equal(one.topics.leaf,map.topics.leaf);
    assert.equal(withVisibleDepth(one,"b",1),one);
    const two=withVisibleDepth(one,"b",2);
    assert.deepEqual(visible(two),["a","b","c","d","leaf","root"],layout);
    const all=withVisibleDepth(two,"b");
    assert.deepEqual(visible(all),["a","b","c","d","e","leaf","root"],layout);
    assert.equal(all.topics.a,map.topics.a);
    assert.equal(withVisibleDepth(all,"b"),all);
    assert.equal(withVisibleDepth(all,"missing",1),all);
    for(const invalid of [-1,1.5,Infinity])assert.equal(withVisibleDepth(all,"b",invalid),all);
    assert.deepEqual(visible(withVisibleDepth(all,"b",0)),visible(map));
  }
});

const lines=(count:number)=>Array(count).fill("A").join("\n");
test("balancing never makes a better existing split worse or creates a pointless edit",()=>{
  const leaves=[9,8,6,5,4].map((n,i)=>topic("t"+i,[],{text:lines(n),side:i<2?"left":"right"}));
  const map=diagram("balanced",topic("root",leaves.map(t=>t.id)),...leaves);
  assert.equal(withBalancedSides(map),map);
  for(const layout of ["left","right"] as const){
    const single={...map,layout,branchColors:[4,2,3,0,1]},balanced=withBalancedSides(single);
    assert.equal(balanced.layout,"balanced");
    assert.equal(new Set(layoutMap(balanced).filter(r=>r.depth===1).map(r=>r.side)).size,2);
    assert.deepEqual(balanced.topics.root.childIds,map.topics.root.childIds);
    assert.deepEqual(balanced.branchColors,single.branchColors);
    assert.equal(withBalancedSides(balanced),balanced);
  }
});

test("balancing a temporarily revealed layout measures actual heights without opening folded ancestors",()=>{
  const leaves=[20,5,4,3].map((n,i)=>topic("t"+i,[],{text:lines(n),side:"right"}));
  const map=diagram("tree",topic("root",["b"],{collapsed:true}),
    topic("b",leaves.map(t=>t.id),{branchStructure:{layout:"balanced"}}),...leaves);
  const next=withBalancedSides(map,"b"),visible=withBalancedSides(revealTopicPath(map,"b"),"b");
  const sides=(m:MindMap)=>leaves.map(t=>m.topics[t.id].side);
  assert.deepEqual(sides(next),["right","left","left","left"]);
  assert.deepEqual(sides(next),sides(visible));
  assert.equal(next.topics.root,map.topics.root);
  assert.equal(next.layout,"tree");
  assert.equal(withBalancedSides(map),map);
});

test("insert before and after preserve outline order across wrapping, alternating and dated layouts",()=>{
  for(const layout of MIND_LAYOUTS){
    const leaf=(id:string,date:string)=>topic(id,[],layout==="timeline"?{date}:undefined);
    const map=diagram(layout,topic("root",["a","b","c"]),leaf("a","2026-01-01"),leaf("b","2026-01-07"),leaf("c","2026-01-14"));
    const {editor,read}=setup(map),before=editor.doc;
    for(const relation of ["sibling-before","sibling"] as const){
      const draft=topicDraft(editor,ref("b"),relation,"added")!;
      assert(finishTopicDraft(editor,draft,"新增"),layout);
      assert.deepEqual(read().topics.root.childIds,relation==="sibling-before"?["a","added","b","c"]:["a","b","added","c"],layout);
      if(layout==="balanced")assert.deepEqual(canvasSiblings(read(),"added"),relation==="sibling-before"?["added","b"]:["b","added"]);
      if(layout==="timeline"){
        assert.equal(read().topics.added.date,undefined);
        assert.deepEqual(canvasSiblings(read(),"added"),["added"]);
        assert.equal(read().topics.b.date,"2026-01-07");
      }
      editor.undo();assert.equal(editor.doc,before);
    }
  }
});
