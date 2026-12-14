import assert from "node:assert/strict";
import {test} from "node:test";
import type {BoardDocument,MindMap} from "../core/document.ts";
import {validateDocument} from "../core/document.ts";
import {captureClipboard,captureTopicClipboard,decodeClipboard,encodeClipboard,pasteClipboard,pasteTopicClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {completedTopicIds,topicCompletionAction} from "../features/mindmap-completion.ts";
import {layoutMap,topicBox} from "../features/mindmap-layout.ts";
import {deleteTopic,finishTopicDraft,foldTopic,getMap,moveTopic,setTopicCompletion,topicDraft} from "../features/mindmap.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {buildScene,hitDetail,topicLabelBox} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const {"map-a":mapA,"map-b":mapB,"shape-start":start,"shape-choice":choice}=mixed.objects;
const board:BoardDocument={...mixed,assets:{},order:[start.id,choice.id,mapA.id,mapB.id],
  objects:{[start.id]:start,[choice.id]:choice,[mapA.id]:mapA,[mapB.id]:mapB}};
const camera={offset:{x:0,y:0},zoom:1};
const ref=(topicId:string,mapId:string=mapA.id)=>({mapId,topicId});
const map=(editor:EditorSession,id:string=mapA.id)=>getMap(editor,id)!;
const completed=(editor:EditorSession,id:string=mapA.id)=>[...completedTopicIds(map(editor,id))].sort();
const mark=(editor:EditorSession,id:string,complete=true,mapId:string=mapA.id)=>setTopicCompletion(editor,ref(id,mapId),complete);

function add(editor:EditorSession,parent:string,id:string,mapId:string=mapA.id){
  const draft=topicDraft(editor,ref(parent,mapId),"child",id);
  assert(draft&&finishTopicDraft(editor,draft,id));
}

test("folded branch and whole-map commands aggregate current leaves and each undo as one edit",()=>{
  const editor=new EditorSession(board,camera);
  assert(mark(editor,"child-a"));
  add(editor,"child-a","first");add(editor,"child-a","second");
  assert(mark(editor,"first"));
  assert(foldTopic(editor,ref("child-a")));
  const before=editor.doc,historySize=editor.history.past.length,previous=map(editor);
  assert.deepEqual(completed(editor),["first"]);
  assert.equal(topicCompletionAction(previous,previous.topics["child-a"]).label,"完成整个分支");
  assert(mark(editor,"child-a"));
  const branchDone=editor.doc;
  assert.equal(editor.history.past.length,historySize+1);
  assert.deepEqual(completed(editor),["child-a","first","second"]);
  assert.deepEqual(layoutMap(map(editor)).filter(row=>row.checkLabelWidth!==undefined).map(row=>row.topic.id),["child-a"]);
  assert.deepEqual(map(editor).topics.first,previous.topics.first);
  assert.equal(topicCompletionAction(map(editor),map(editor).topics["child-a"]).label,"重开整个分支");
  assert(!mark(editor,"child-a"));
  editor.undo();assert.strictEqual(editor.doc,before);
  editor.redo();assert.strictEqual(editor.doc,branchDone);

  assert(mark(editor,"root-a"));
  const allDone=editor.doc;
  assert.equal(editor.history.past.length,historySize+2);
  assert.deepEqual(completed(editor),["child-a","child-b","first","root-a","second"]);
  assert.equal(map(editor).topics["root-a"].completed,undefined);
  assert.deepEqual(map(editor).topics.first,previous.topics.first);
  assert.strictEqual(map(editor,mapB.id),before.objects[mapB.id]);
  assert(mark(editor,"root-a",false));
  assert.equal(editor.history.past.length,historySize+3);
  assert.deepEqual(completed(editor),[]);
  assert(Object.values(map(editor).topics).every(topic=>!("completed" in topic)));
  editor.undo();assert.strictEqual(editor.doc,allDone);
  editor.redo();assert.deepEqual(completed(editor),[]);
});

test("adding, deleting and moving topics derive checks from the resulting tree",()=>{
  const editor=new EditorSession(board,camera);
  assert.equal(topicCompletionAction(mapB,mapB.topics["root-b"]).label,"完成整张脑图");
  assert(mark(editor,"root-b",true,mapB.id));
  assert.equal(topicCompletionAction(map(editor,mapB.id),map(editor,mapB.id).topics["root-b"]).label,"重开整张脑图");
  add(editor,"root-b","new",mapB.id);
  assert.deepEqual(completed(editor,mapB.id),[]);
  assert.equal(map(editor,mapB.id).topics.new.completed,undefined);
  assert(deleteTopic(editor,ref("new",mapB.id)));
  assert.deepEqual(completed(editor,mapB.id),["root-b"]);

  add(editor,"child-a","moved");
  assert(mark(editor,"moved"));
  assert.deepEqual(completed(editor),["child-a","moved"]);
  assert(moveTopic(editor,ref("moved"),{target:"child-b",place:"child"}));
  assert.deepEqual(completed(editor),["child-b","moved"]);
  assert.equal(map(editor).topics.moved.completed,true);
  assert(mark(editor,"moved",false));
  assert.deepEqual(completed(editor),[]);
  editor.undo();assert.deepEqual(completed(editor),["child-b","moved"]);
  assert(deleteTopic(editor,ref("moved")));
  assert.deepEqual(completed(editor),[]);
});

test("native clipboard preserves explicit values on single nodes and whole maps",()=>{
  const editor=new EditorSession(board,camera),vault=new AssetVault();
  add(editor,"child-a","leaf");
  assert(mark(editor,"root-a"));
  const copy=(id:string)=>decodeClipboard(encodeClipboard(captureTopicClipboard(editor.doc,ref(id),vault)!))!;
  const target=ref("root-b",mapB.id),source=copy("leaf");
  const pasted=pasteTopicClipboard(editor,source,target)!;
  assert.equal(map(editor,mapB.id).topics[pasted.topicId].completed,true);
  assert.deepEqual(completed(editor,mapB.id),["root-b",pasted.topicId].sort());
  const derived=pasteTopicClipboard(editor,copy("child-a"),target)!;
  assert(!("completed" in map(editor,mapB.id).topics[derived.topicId]));
  assert.deepEqual(completed(editor,mapB.id),[pasted.topicId]);
  editor.undo();assert.deepEqual(completed(editor,mapB.id),["root-b",pasted.topicId].sort());

  const whole=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[mapA.id],vault)!))!;
  assert(pasteClipboard(editor,vault,whole));
  const replica=map(editor,editor.selection!);
  assert.notEqual(replica.rootId,"root-a");
  assert.equal(completedTopicIds(replica).size,4);
  assert.equal(replica.topics[replica.rootId].completed,undefined);
  assert.deepEqual(Object.values(replica.topics).filter(t=>t.completed).map(t=>t.text).sort(),["leaf","门禁"]);
});

test("older v1 and v5 projects default to pending and round-trip explicit completion values",()=>{
  const grouped:BoardDocument={...board,schemaVersion:5,flowGroups:{baseVersion:1,members:{pair:[start.id,choice.id]}}};
  for(const legacy of [board,grouped]){
    const vault=new AssetVault(),plain=JSON.stringify({format:"mg-canvas.project",version:1,document:legacy,assets:{}});
    const editor=new EditorSession(decodeProject(plain).document,camera);
    assert.deepEqual(completed(editor),[]);
    assert(mark(editor,"root-a"));
    const other=map(editor,mapB.id),root=other.topics[other.rootId];
    assert(editor.commitEdit({label:"Set explicit pending",patches:[{op:"putObject",value:{...other,topics:{[root.id]:{...root,completed:false}}}}]},editor.generation));
    const saved=encodeProject(editor.doc,vault),wire=JSON.parse(saved);
    assert.equal(wire.version,1);assert.equal(wire.document.schemaVersion,legacy.schemaVersion);
    assert(!Object.values(wire.document.objects[mapA.id].topics).some(topic=>Object.hasOwn(topic as object,"completed")));
    assert.deepEqual(wire.topicCompletions,{[mapA.id]:{"child-a":true,"child-b":true},[mapB.id]:{"root-b":false}});
    const reopened=decodeProject(saved).document;
    assert.deepEqual(reopened,JSON.parse(JSON.stringify(editor.doc)));
    const restored=new EditorSession(reopened,camera);
    assert.deepEqual(completed(restored),["child-a","child-b","root-a"]);
    assert.deepEqual(completed(restored,mapB.id),[]);
    assert.throws(()=>decodeProject(JSON.stringify({...wire,topicCompletions:{[mapA.id]:{missing:true}}})),/完成记录无效/);
    assert.throws(()=>decodeProject(JSON.stringify({...wire,topicCompletions:{[mapA.id]:{"child-a":"true"}}})),/完成记录无效/);
    wire.document.objects[mapA.id].topics["root-a"].completed=1;
    assert(validateDocument(wire.document).some(issue=>issue.path.endsWith("root-a.completed")));
  }
});

test("locked, hidden and missing targets leave the tree and undo history intact",()=>{
  const editor=new EditorSession(board,camera),initial=editor.history;
  assert(editor.setLayerLocks([mapA.id],true));
  assert(!mark(editor,"root-a"));
  assert(editor.setLayerLocks([mapA.id],false));
  assert(editor.setLayerVisibility([mapA.id],false));
  assert(!mark(editor,"root-a"));
  assert(editor.setLayerVisibility([mapA.id],true));
  assert(!mark(editor,"missing"));
  assert(!mark(editor,"other",true,"unknown"));
  assert.strictEqual(editor.history,initial);
});

test("checks stay beside the label on scaled, narrow topics and keep the standard topic hit",()=>{
  const root={...mapB.topics["root-b"],text:"预约确认",completed:true,appearance:{width:52}};
  const finished:MindMap={...mapB,scale:1.5,topics:{[root.id]:root}};
  const [group]=buildScene({...board,objects:{...board.objects,[mapB.id]:finished}},undefined,[mapB.id]);
  const row=topicBox(finished,root.id)!;
  const label=topicLabelBox(row,finished.scale);
  assert.equal(row.box.width,78);
  assert.equal(row.lines.join(""),root.text);
  assert(label.width>=row.fontSize);
  const check=group.items.find(item=>item.kind==="path"&&!item.curved);
  assert(check?.kind==="path");
  assert(check.points[0].x>row.box.at.x&&check.points[2].x<label.at.x);
  assert.equal(hitDetail([group],check.points[1],0)?.topicId,root.id);
  assert.equal(group.picks.length,1);
});

test("completion checks follow the aligned text in a wide leaf",()=>{
  for(const align of [undefined,"left","center","right"] as const){
    const topic={...mapA.topics["child-a"],text:"完成",completed:true,appearance:{width:196,...(align?{align}:{})}};
    const finished={...mapA,scale:1.5,topics:{...mapA.topics,[topic.id]:topic}};
    const [group]=buildScene({...board,objects:{...board.objects,[mapA.id]:finished}},undefined,[mapA.id]);
    const index=group.items.findIndex(i=>i.kind==="nodeLabel"&&i.topicId===topic.id);
    const label=group.items[index],check=group.items[index+1],row=topicBox(finished,topic.id)!;
    assert(label.kind==="nodeLabel"&&check.kind==="path");
    const gap=label.box.width-row.checkLabelWidth!*finished.scale;
    const start=label.box.at.x+(align==="right"?gap:align==="center"?gap/2:0);
    assert.equal(check.points[2].x,start-6*finished.scale);
  }
});
