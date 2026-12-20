import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {TopicOutline,TOPIC_PAGE_SIZE} from "../app/topic-outline.ts";
import {branchSelection,branchKeyDrop,branchMove,prepareBranchDeletion} from "../features/mindmap-branches.ts";
import {topicProgress,withBranchesCompleted} from "../features/mindmap-completion.ts";
import {parseTopicOutline} from "../features/mindmap.ts";
import {decodeClipboard,pasteTopicClipboard} from "../features/clipboard.ts";
import {layerQuery} from "../app/layer-search.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {deleteTopic,finishTopicDraft,foldTopic,getMap,moveTopic,parentIndex,revealTopicPath,topicDraft} from "../features/mindmap.ts";
import {topicBoxes} from "../features/mindmap-layout.ts";
import {EditorSession} from "../session/editor.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {AssetVault} from "../features/image-assets.ts";
import {captureClipboard,encodeClipboard} from "../features/clipboard.ts";
import type {Connector,MindMap,Topic} from "../core/document.ts";
const bytes=readFileSync(new URL("../docs/fixtures/M5AI-Topic-Tree.mgcanvas",import.meta.url),"utf8"),doc=decodeProject(bytes).document;
const map=doc.objects["booking-map"] as MindMap,vault=new AssetVault(),ref=(topicId:string)=>({mapId:map.id,topicId});
function init(){
  const e=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}}),mind=new MindMapInput(e,()=>map.id,()=>{});
  e.listen(()=>mind.sync());e.markSaved(e.generation,0);
  return {e,mind,source:()=>getMap(e,map.id)!};
}
test("branch actions include folded descendants once in preorder and reject stale or protected roots",()=>{
  const group=branchSelection(map,new Set(["dup-b","dup-same","desk","dup-a"]))!;
  assert.deepEqual(group.roots,["desk","dup-b"]);
  assert.deepEqual([...group.all],["desk","dup-a","dup-same","dup-b"]);
  assert.equal(branchSelection(map,new Set(["desk","missing"])),undefined);
  assert.equal(branchSelection(map,new Set()),undefined);
  assert.deepEqual(branchSelection(map,new Set(["desk","root"]))!.roots,["root"]);
  assert.equal(branchMove(map,group.roots,{target:"dup-a",place:"after"}),undefined);
  const {e,source}=init(),before=e.history,original=source();
  e.select(map.id);
  assert.equal(prepareBranchDeletion(e,original,new Set(["root","desk"])),undefined);
  assert.equal(prepareBranchDeletion(e,original,new Set(["desk","gone"])),undefined);
  assert.equal(e.history,before);
  const clip=captureClipboard(e.doc,[map.id],vault,e.hiddenIds,new Map([[map.id,group.all]]))!;
  const copy=decodeClipboard(encodeClipboard(clip))!;
  assert.equal(copy.document.order.length,2);
  assert(prepareBranchDeletion(e,original,group.all)?.commit());
  assert.deepEqual(source().topics.booking.childIds,["calendar"]);
  assert.deepEqual(source().topics.archive.childIds,["cafe"]);
  assert.equal(e.history.past.length,1);
  assert.equal(prepareBranchDeletion(e,original,new Set(["cafe"])),undefined);
  e.undo();assert.deepEqual(source(),map);
  e.redo();assert(!source().topics["dup-a"]);
  const pasted=pasteTopicClipboard(e,copy,ref("archive"))!;
  const items=source().topics;
  assert.deepEqual(items.archive.childIds.map(id=>items[id].text),[map.topics.cafe.text,"现场","复核"]);
  assert.equal(items[pasted.topicId].childIds.length,2);
  assert(items[pasted.topicId].collapsed);
  assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document,structuredClone(e.doc));
});
test("a pending branch cut cannot remove anything after locking, a concurrent edit or opening a new board",()=>{
  const {e,source}=init(),ids=new Set(["desk","dup-b"]);
  e.select(map.id);
  const prepare=()=>prepareBranchDeletion(e,source(),ids);
  const initial=prepare()!;
  e.setLayerLocks([map.id],true);
  assert.equal(prepare(),undefined);
  e.setLayerLocks([map.id],false);
  assert.equal(initial.commit(),false);
  const stale=prepare()!;
  assert(foldTopic(e,ref("archive")));
  assert.equal(stale.commit(),false);
  assert.equal(e.history.past.length,1);
  const replaced=prepare()!;
  e.open(doc,true);e.select(map.id);
  assert.equal(replaced.commit(),false);
  assert.deepEqual(source(),map);
  assert.equal(e.history.past.length,0);
});
test("a moved branch keeps its endpoints and topic details, deletion detaches only removed ends and undo restores them",()=>{
  const wire:Connector={id:"wire",kind:"connector",routing:"orthogonal",waypoints:[],label:"关联",arrow:"end",stroke:"#357fb3",
    from:{kind:"anchor",objectId:map.id,topicId:"dup-a",portId:"east"},
    to:{kind:"anchor",objectId:map.id,topicId:"cafe",portId:"west"}};
  const detail={...map.topics["dup-a"],note:"审核",date:"2026-12-01",endDate:"2026-12-04",appearance:{fill:"#fafafa"}};
  const original={...map,topics:{...map.topics,"dup-a":detail}};
  const e=new EditorSession({...doc,objects:{...doc.objects,[map.id]:original,wire},order:[...doc.order,wire.id]},{zoom:1,offset:{x:0,y:0}});
  const source=()=>getMap(e,map.id)!,connector=()=>e.doc.objects.wire as Connector;
  e.select(map.id);
  const moved=branchMove(source(),["desk","dup-b"],{target:"closed-other",place:"child"})!;
  assert(e.commitEdit({label:"移动",patches:[{op:"putObject",value:moved}]},e.generation,[map.id]));
  assert.deepEqual(source().topics["dup-a"],detail);
  assert.deepEqual(connector(),wire);
  assert.deepEqual(decodeProject(encodeProject(e.doc,vault)).document,structuredClone(e.doc));
  assert(prepareBranchDeletion(e,source(),new Set(["desk","dup-b"]))?.commit());
  assert.equal(connector().from.kind,"free");assert.deepEqual(connector().to,wire.to);
  e.undo();assert.deepEqual(connector(),wire);assert.deepEqual(source(),moved);
  e.undo();assert.deepEqual(source(),original);
  e.redo();assert.deepEqual(source(),moved);assert.deepEqual(connector(),wire);
});
test("keyboard indent and outdent move complete branches in one step without changing unrelated sides",()=>{
  const source:MindMap={...map,layout:"balanced"};
  for(const [ids,action] of [[["root"],"indent"],[["booking"],"indent"],[["booking"],"outdent"],
      [["desk","archive"],"outdent"],[["dup-a"],"up"],[["cafe"],"down"]] as const)
    assert.equal(branchKeyDrop(source,ids,action),undefined);
  const pair=["dup-b","cafe"];
  const lifted=branchMove(source,pair,branchKeyDrop(source,pair,"outdent")!)!;
  assert.deepEqual(lifted.topics.root.childIds,["booking","archive",...pair,"closed-other"]);
  assert.equal(lifted.topics["dup-b"].side,"left");
  const nested=branchMove(lifted,pair,branchKeyDrop(lifted,pair,"indent")!)!;
  assert.deepEqual(nested.topics.archive.childIds,pair);
  assert.equal(nested.topics["dup-b"].side,undefined);
  const moved=branchMove(source,["archive","closed-other"],{target:"booking",place:"before"})!;
  assert.deepEqual(moved.topics.root.childIds,["archive","closed-other","booking"]);
  assert.deepEqual(moved.topics.root.childIds.map(id=>moved.topics[id].side),["left","right","right"]);
  assert.equal(branchMove(source,["cafe"],{target:"archive",place:"child"}),undefined);
});
test("partial progress counts leaves, including hidden ones, and batch changes preserve scheduling and notes",()=>{
  const topics={...map.topics,"dup-a":{...map.topics["dup-a"],completed:true as const,note:"审核",date:"2026-12-01",endDate:"2026-12-04"}};
  const partial={...map,topics};
  assert.deepEqual(topicProgress(partial).get("desk"),{done:1,total:2});
  const changed=withBranchesCompleted(partial,["desk","archive"],true);
  assert.deepEqual(topicProgress(changed).get("desk"),{done:2,total:2});
  assert.deepEqual(topicProgress(changed).get("booking"),{done:2,total:3});
  assert.equal(changed.topics["dup-a"],topics["dup-a"]);
  assert.equal(withBranchesCompleted(changed,["desk"],true),changed);
  assert.deepEqual(topicProgress(withBranchesCompleted(changed,["desk"],false)).get("desk"),{done:0,total:2});
  const rows=parseTopicOutline("计划\n  - 交付\n    - 复核\n  - 完成");
  assert.deepEqual(rows.map(r=>r.parent),[undefined,0,1,0]);
});
test("sidebar preorder, local branch state, full-depth normalized search and same-name identities are independent of saved folds",()=>{
  const outline=new TopicOutline(map),folds=new Map<string,boolean>();
  const ids=(query="")=>outline.list(layerQuery(query),folds).map(r=>r.topic.id);
  assert.deepEqual(ids(),["root","booking","desk","calendar","archive","dup-b","cafe","closed-other"]);
  assert.deepEqual(ids("复核"),["dup-a","dup-same","dup-b"]);assert.deepEqual(ids("deskflow"),["calendar"]);
  assert.deepEqual(ids(" CAFÉ "),["cafe"]);assert.deepEqual(ids("无结果"),[]);
  const contexts=outline.list("复核",folds).map(r=>outline.context(r,true));assert.equal(new Set(contexts).size,3);assert(contexts[0].includes("现场"));assert(contexts[2].includes("归档"));
  folds.set("desk",true);assert(ids().includes("dup-same"));folds.set("booking",false);assert(!ids().includes("calendar"));
  assert.deepEqual(ids("复核"),["dup-a","dup-same","dup-b"]);assert(map.topics.desk.collapsed&&!map.topics.booking.collapsed);
});
test("outline searches notes and folded titles in tree order, and limits depth relative to a branch",()=>{
  const topics={...map.topics,calendar:{...map.topics.calendar,note:"周一复核，CAFÉ"}};
  const tree=new TopicOutline({...map,topics});
  assert.deepEqual(tree.find(" 复核 ").map(r=>r.topic.id),["dup-a","dup-same","calendar","dup-b"]);
  assert.deepEqual(tree.find("Cafe\u0301").map(r=>r.topic.id),["calendar","cafe"]);
  assert.deepEqual(tree.find("  "),[]);
  const branch=tree.byId.get("booking")!;
  const ids=(level:number|undefined,overrides=new Map<string,boolean>())=>
    tree.visible(branch,overrides,level).map(r=>r.topic.id);
  assert.deepEqual(ids(1),["booking"]);
  assert.deepEqual(ids(2),["booking","desk","calendar"]);
  assert.deepEqual(ids(undefined),ids(2));
  assert.deepEqual(ids(2,new Map([["desk",true]])),["booking","desk","dup-a","dup-same","calendar"]);
  assert.deepEqual(ids(Infinity),ids(3));
  assert.deepEqual(tree.path("dup-a").map(r=>r.topic.id),["root","booking","desk","dup-a"]);
  assert.equal(topics.desk.collapsed,true);
});
test("exact sidebar selection reveals only its ancestors, remains pickable on canvas and preserves clipboard, document and history",()=>{
  const {e,mind}=init();e.select(map.id);const old=e.history,copy=()=>encodeClipboard(captureClipboard(e.doc,e.selectedIds,vault)!);
  const original=copy();assert(mind.focus(map.id,"dup-a",true));assert.equal(mind.selected?.topicId,"dup-a");
  const shown=mind.displayMap(map);assert.equal(mind.displayMap(map),shown);assert.notEqual(shown,map);
  assert.equal(shown.topics.desk.collapsed,false);assert.equal(shown.topics["closed-other"],map.topics["closed-other"]);assert.equal(shown.topics["dup-a"],map.topics["dup-a"]);
  const box=topicBoxes(shown).find(row=>row.topic.id==="dup-a")!.box;
  assert.deepEqual(mind.decor().selected,box);assert.deepEqual(mind.at({x:box.at.x+8,y:box.at.y+8}),ref("dup-a"));
  assert(!topicBoxes(map).some(row=>row.topic.id==="dup-a"));assert.equal(e.history,old);assert(!e.dirty);assert.equal(encodeProject(e.doc,vault),bytes);assert.equal(copy(),original);
  assert(!mind.focus(map.id,"missing",true));assert.deepEqual(mind.selected,ref("dup-a"));mind.reset();assert.equal(mind.displayMap(map),map);
  assert(mind.focus(map.id,"dup-a"));assert.deepEqual(mind.selected,ref("desk"));
});
test("canonical rename, add, reparent, delete and undo retain branch ownership and synchronize a surviving selected ID",()=>{
  const {e,mind,source}=init();mind.focus(map.id,"dup-a",true);
  const edit=topicDraft(e,ref("dup-a"))!;assert.equal(edit.map,source());assert(finishTopicDraft(e,edit,"复核甲"));
  assert(source().topics.desk.collapsed);assert.deepEqual(mind.selected,ref("dup-a"));assert.equal(e.history.past.length,1);
  const add=topicDraft(e,ref("dup-a"),"child")!;assert(finishTopicDraft(e,add,"新子项"));mind.focus(map.id,add.topicId,true);
  assert(source().topics.desk.collapsed);e.undo();assert.deepEqual(mind.selected,ref("dup-a"));assert(!source().topics[add.topicId]);
  assert(moveTopic(e,ref("dup-a"),{target:"archive",place:"child"}));assert(source().topics.desk.collapsed&&source().topics.archive.childIds.includes("dup-a"));
  assert.equal(mind.displayMap(source()),source());e.undo();assert.deepEqual(mind.selected,ref("dup-a"));assert(!mind.displayMap(source()).topics.desk.collapsed);
  assert.equal(deleteTopic(e,ref("desk")),"booking");assert.equal(mind.selected?.topicId,"booking");e.undo();e.undo();assert.equal(encodeProject(e.doc,vault),bytes);
});
test("explicit document folds, independent maps sharing topic IDs, locks, hiding and board replacement stay scoped",()=>{
  const {e,mind,source}=init();mind.focus(map.id,"booking",true);assert(foldTopic(e,ref("booking")));assert(mind.displayMap(source()).topics.booking.collapsed);
  assert(mind.focus(map.id,"dup-same",true));assert(!mind.displayMap(source()).topics.booking.collapsed);assert(source().topics.booking.collapsed);e.undo();
  assert(mind.focus("archive-map","dup-a",true));assert.deepEqual(mind.selected,{mapId:"archive-map",topicId:"dup-a"});assert.equal(mind.displayMap(source()),source());
  e.setLayerLocks(["archive-map"],true);assert(!mind.active&&!mind.focus("archive-map","dup-a",true));
  e.setLayerLocks(["archive-map"],false);mind.focus(map.id,"dup-a",true);e.setLayerVisibility([map.id],false);
  assert(!mind.active&&!mind.focus(map.id,"dup-a",true));e.open(doc,true);assert(!mind.active&&!e.selectedIds.length);assert.equal(encodeProject(e.doc,vault),bytes);
});
test("a 16000-level chain is indexed, searched and revealed iteratively; each page and path caption remain bounded",()=>{
  const n=16000,topics:Record<string,Topic>=Object.create(null);
  for(let i=0;i<n;i++)topics["t"+i]={id:"t"+i,text:i===n-1?"深处目标":"层",childIds:i+1<n?["t"+(i+1)]:[],collapsed:i%7===0};
  const chain={...map,rootId:"t0",topics},outline=new TopicOutline(chain),last="t"+(n-1);
  assert.equal(outline.rows.length,n);assert.equal(outline.list("",new Map()).length,1);
  const [hit]=outline.list("深处目标",new Map());assert.equal(hit.depth,n-1);assert(outline.context(hit,true).length<35);
  const revealed=revealTopicPath(chain,last);assert.equal(topics.t0.collapsed,true);assert.equal(revealed.topics.t0.collapsed,false);
  assert.equal(parentIndex(chain),parentIndex(chain));assert.equal(revealTopicPath(revealed,last),revealed);
  const all=new TopicOutline(revealed).list("",new Map());assert.equal(all.length,n);assert.equal(all.slice(TOPIC_PAGE_SIZE,TOPIC_PAGE_SIZE*2).length,64);
});
