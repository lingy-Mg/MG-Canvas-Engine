import assert from "node:assert/strict";
import {test} from "node:test";
import {assertDocument,contentVersion,organization,readDocument,type BoardDocument,type MindMap,type MindSummary,type Topic} from "../core/document.ts";
import {timerDefaults,type TimerObject} from "../core/timer.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard,pasteTopicClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {commitMindTableChange,deleteTopic,getMap,planTopicAddition,planTopicMove,withoutSelectedTopics} from "../features/mindmap.ts";
import {putMindSummary,removeMindSummary} from "../features/mindmap-summary.ts";
import {copyVersion} from "../platform/local-board-copies.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {layoutMindSummaries,summaryAnchor} from "../scene/mindmap-summary.ts";
import {EditorSession} from "../session/editor.ts";

const node=(id:string,...childIds:string[]):Topic=>({id,text:id,childIds,collapsed:false});
const map:MindMap={kind:"mindmap",id:"chem",rootId:"r",origin:{x:288,y:-176},layout:"right",scale:1.5,topics:{
  r:node("r","a","b"),a:node("a","a1","a2"),a1:node("a1"),a2:node("a2"),
  b:node("b","b1","b2","b3"),b1:node("b1"),b2:node("b2"),b3:node("b3")
}};
const summary:MindSummary={id:"review",text:"考前\n易错点",topicIds:["a2","b2"],offsetY:-13};
const marked=putMindSummary(map,summary);
const vault=new AssetVault(),camera={offset:{x:0,y:0},zoom:1};
function board(source:MindMap):BoardDocument{
  return {id:"board",schemaVersion:contentVersion([source]),theme:"paper",assets:{},objects:{chem:source},order:["chem"]};
}
const commit=(editor:EditorSession,value:MindMap)=>editor.commitEdit({label:"修改概要",patches:[{op:"putObject",value}]},editor.generation);

test("summary edits preserve tree identity, avoid no-ops and participate in one-step history",()=>{
  const e=new EditorSession(board(map),camera),start=e.doc;
  const current=()=>getMap(e,map.id)!;
  assert.equal(start.schemaVersion,1);
  assert(commit(e,marked));
  const saved=e.doc;
  assert.equal(saved.schemaVersion,15);
  assert.strictEqual(current().topics,(start.objects.chem as MindMap).topics);
  assert.deepEqual(current().summaries,[summary]);
  assert.strictEqual(putMindSummary(current(),{...summary,topicIds:["b2","a2"]}),current());
  assert.strictEqual(putMindSummary(current(),{...summary,topicIds:["b2"]}),current());
  assert.strictEqual(removeMindSummary(current(),"unknown"),current());
  assert.equal(planTopicAddition(current(),"b","child","review"),undefined);
  e.undo();assert.strictEqual(e.doc,start);
  e.redo();assert.strictEqual(e.doc,saved);
  const moved=planTopicMove(current(),"a2",{target:"b1",place:"child"})!;
  assert.deepEqual(moved.summaries,[summary]);
  assert(commit(e,removeMindSummary(current(),summary.id)));
  assert.equal(e.doc.schemaVersion,1);
  assert.deepEqual(current(),map);
  e.undo();assert.strictEqual(e.doc,saved);
});

test("summary validation rejects invalid references, coordinates, stale versions and partial changes",()=>{
  const e=new EditorSession(board(marked),camera),before=e.doc;
  for(const data of [{id:"a1"},{id:"__proto__"},{text:"  "},{text:"字".repeat(801)},{topicIds:["r","a2"]},
    {topicIds:["b2","b2"]},{topicIds:["a1","missing"]},{topicIds:["review"]},{topicIds:[]},
    {offsetY:NaN},{anchor:{x:2,y:0}},{topicIds:[],anchor:{x:NaN,y:7}},{paths:[]}]){
    const invalid={...summary,...data};
    assert.throws(()=>assertDocument(board({...marked,summaries:[invalid]})));
  }
  for(const summaries of [[],[summary,summary]]){
    assert.throws(()=>assertDocument(board({...marked,summaries})));
  }
  assert.throws(()=>readDocument({...board(marked),schemaVersion:1}));
  assert.throws(()=>readDocument({...board(map),schemaVersion:15}));
  assert(!commit(e,{...marked,summaries:[{...summary,topicIds:["a2","missing"]}]}));
  assert.strictEqual(e.doc,before);assert.equal(e.history.past.length,0);
});

test("removing a table row cleans summary sources and keeps the text in the same undo step",()=>{
  const editor=new EditorSession(board(marked),camera),start=editor.doc;
  const before=getMap(editor,map.id)!;
  const {a2,b2,...topics}=before.topics;
  topics.a=node("a","a1");topics.b=node("b","b1","b3");
  assert(commitMindTableChange(editor,{...before,topics},"删除行"));
  const saved=getMap(editor,map.id)!.summaries![0];
  assert.deepEqual(saved,{id:summary.id,text:summary.text,topicIds:[],anchor:summaryAnchor(before,summary.id)});
  editor.undo();assert.strictEqual(editor.doc,start);
});

test("deleting branches or individual sources keeps an editable title and its last local position",()=>{
  const e=new EditorSession(board(marked),camera),start=e.doc;
  const current=()=>getMap(e,map.id)!;
  assert.equal(deleteTopic(e,{mapId:map.id,topicId:"a"}),"r");
  const single=current();
  assert.deepEqual(single.summaries,[{...summary,topicIds:["b2"]}]);
  assert.equal(putMindSummary(single,{...single.summaries![0],text:"改名"}).summaries![0].text,"改名");
  const last=summaryAnchor(single,summary.id);
  assert(last);
  assert.equal(deleteTopic(e,{mapId:map.id,topicId:"b2"}),"b");
  const orphan=current().summaries![0];
  assert.deepEqual(orphan,{id:"review",text:summary.text,topicIds:[],anchor:last});
  assert.deepEqual(summaryAnchor(current(),summary.id),last);
  const repaired=putMindSummary(current(),{...orphan,topicIds:["b1","b3"]});
  assert.equal(repaired.summaries![0].anchor,undefined);
  assertDocument(board(repaired));
  e.undo();assert.strictEqual(current(),single);
  e.undo();assert.strictEqual(e.doc,start);
  const remaining=withoutSelectedTopics(marked,new Set(["a2","b2"]))!;
  assert.deepEqual(remaining.summaries![0].anchor,summaryAnchor(marked,summary.id));
  assertDocument(board(remaining));
});

test("native, editable and legacy projects reopen summaries with timers, groups, locks and missing sources",async()=>{
  const timer:TimerObject={...timerDefaults,id:"clock",kind:"timer",at:{x:16,y:24}};
  const orphan=withoutSelectedTopics(marked,new Set(["a2","b2"]))!;
  for(const source of [marked,orphan]){
    const objects={clock:timer,chem:source},base=contentVersion(Object.values(objects));
    assert.equal(base,15);assert.equal(contentVersion([source,timer]),15);
    const doc=readDocument(structuredClone({...board(source),objects,order:Object.keys(objects),...organization(base,objects,{pair:["chem","clock"]},["chem","clock"])}));
    for(const encoding of ["legacy","editable"] as const)
      assert.deepEqual(decodeProject(encodeProject(doc,vault,{},encoding)).document,doc);
    assert.deepEqual((await readProjectArchive(await encodeProjectArchive(doc,vault))).document,doc);
    assert.equal(contentVersion([timer,removeMindSummary(source,"review")]),14);
  }
  assert.equal(copyVersion("summaries"),15);
  assert.equal(checkedHead({version:1,token:"token",camera,lineage:15}).lineage,15);
});

test("whole maps and partial trees remap summaries without retaining references to the original",()=>{
  const two=putMindSummary(marked,{id:"section",topicIds:["b1","b2"],text:"同级"});
  const source=board(two);
  const roundTrip=(range?:string[])=>decodeClipboard(encodeClipboard(captureClipboard(source,["chem"],vault,undefined,
    range?new Map([["chem",new Set(range)]]):undefined)!))!;
  const whole=roundTrip(),e=new EditorSession(board(map),camera);
  assert(pasteClipboard(e,vault,whole));
  const copy=getMap(e,e.selection!)!;
  assert.equal(copy.summaries!.length,2);
  for(const [i,s] of copy.summaries!.entries()){
    const prior=two.summaries![i];
    assert.notEqual(s.id,prior.id);
    assert.deepEqual(s.topicIds.map(id=>copy.topics[id].text),prior.topicIds);
    assert(s.topicIds.every(id=>!Object.hasOwn(map.topics,id)));
  }
  const subtree=roundTrip(["b","b1","b2"]);
  assert.deepEqual((subtree.document.objects.chem as MindMap).summaries,[two.summaries![1]]);
  const incomplete=roundTrip(["b1","a2"]);
  assert.equal(incomplete.document.schemaVersion,1);
  assert.equal(incomplete.splitSummaries,undefined);
  const across=roundTrip(["a2","b2"]);
  assert.equal(across.document.order.length,2);
  assert.deepEqual(across.splitSummaries!.map(row=>row.summary),[summary]);
  const before=e.doc;
  assert(pasteTopicClipboard(e,across,{mapId:"chem",topicId:"b"}));
  const pasted=getMap(e,"chem")!,s=pasted.summaries![0];
  assert.notEqual(s.id,summary.id);
  assert.deepEqual(s.topicIds,pasted.topics.b.childIds.slice(-2));
  assert.deepEqual(s.topicIds.map(id=>pasted.topics[id].text),["a2","b2"]);
  e.undo();assert.strictEqual(e.doc,before);
  const invalid={...across,splitSummaries:[{summary,owners:["chem","unknown"]}]};
  assert.throws(()=>encodeClipboard(invalid));
  assert.equal(pasteTopicClipboard(e,invalid,{mapId:"chem",topicId:"b"}),undefined);
  assert.strictEqual(e.doc,before);
});

test("balanced root paste keeps linked branches visible without changing unrelated sides",()=>{
  const linked=putMindSummary(marked,{id:"overlap",text:"另一条概要",topicIds:["b2","b1"]});
  const paste=(range:string[],target:MindMap)=>{
    const fragment=decodeClipboard(encodeClipboard(captureClipboard(board(linked),["chem"],vault,undefined,
      new Map([["chem",new Set(range)]]))!))!;
    const e=new EditorSession(board(target),camera),before=e.doc;
    assert(pasteTopicClipboard(e,fragment,{mapId:"chem",topicId:"r"}));
    const pasted=getMap(e,"chem")!,ids=pasted.topics.r.childIds.slice(target.topics.r.childIds.length);
    assert.deepEqual(ids.map(id=>pasted.topics[id].text),range);
    assert.equal(layoutMindSummaries(pasted).length,fragment.splitSummaries?.length??0);
    e.undo();assert.strictEqual(e.doc,before);
    return ids.map(id=>pasted.topics[id].side);
  };
  const empty:MindMap={...map,layout:"balanced",topics:{r:node("r")}};
  assert.deepEqual(paste(["a2","b2"],empty),["right","right"]);
  const odd={...empty,topics:{r:node("r","old"),old:node("old")}};
  assert.deepEqual(paste(["a2","b2"],odd),["left","left"]);
  assert.deepEqual(paste(["a1","a2","b1","b2","b3"],empty),["right","left","left","left","right"]);
  assert.deepEqual(paste(["a1","b1","b3"],empty),["right","left","right"]);
  assert.deepEqual(paste(["a2","b2"],{...empty,layout:"left"}),["left","left"]);
});
