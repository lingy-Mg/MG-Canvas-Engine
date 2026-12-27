import assert from "node:assert/strict";
import {test} from "node:test";
import {mindExample} from "../app/mind-examples.ts";
import {overlapsArea,topicQuickAddAreas} from "../app/topic-quick-add.ts";
import {MIND_LAYOUTS,validateDocument,type BoardDocument,type MindMap,type SelectableMindLayout} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {layoutMap,parentIndex} from "../features/mindmap-layout.ts";
import {finishTopicDraft,getMap,importTopicOutline,initialMindMap,planTopicPaste,selectedTopicTrees,
  topicDraft,withBranchLayout,withoutSelectedTopics} from "../features/mindmap.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {checkedHead} from "../platform/workspace-store.ts";
import {EditorSession} from "../session/editor.ts";

const camera={zoom:1,offset:{x:0,y:0}},assets=new AssetVault();
const blank={...initialMindMap({x:50,y:-80},"map","root"),scale:1.25,skin:"capsule" as const,theme:"mint"};
const doc=(map?:MindMap):BoardDocument=>({schemaVersion:1,id:"board",theme:"paper",assets:{},
  objects:map?{[map.id]:map}:{},order:map?[map.id]:[]});
const head=(target:unknown)=>checkedHead({version:1,token:"local",camera,draft:{target,value:"草稿",start:0,end:2}});
const seed=(layout:SelectableMindLayout,english=false)=>mindExample({...blank,layout},english,"2028-02-26");

for(const layout of MIND_LAYOUTS)test(layout+" creates editable localized examples and imports outlines in the chosen layout",()=>{
  for(const english of [false,true]){
    const map=seed(layout,english),root=map.topics[map.rootId],topics=Object.values(map.topics);
    assert.deepEqual(validateDocument(doc(map)),[]);
    assert.equal(map.rootId,blank.rootId);
    assert.equal(map.layout,layout);
    assert.deepEqual(map.origin,blank.origin);
    assert.deepEqual([map.scale,map.skin,map.theme],[blank.scale,blank.skin,blank.theme]);
    assert.ok(root.childIds.length>=2&&topics.length>=6);
    const rows=layoutMap(map);
    assert.equal(rows.length,topics.length);
    for(const [index,{box,topic}] of rows.entries()){
      assert.equal(/[\u4e00-\u9fff]/u.test(topic.text),!english,topic.text);
      assert.ok(box.height>0&&box.width>0&&Number.isFinite(box.at.x+box.at.y));
      for(const {box:b,topic:other} of rows.slice(0,index)){
        assert.ok(box.at.x+box.width<=b.at.x+.001||b.at.x+b.width<=box.at.x+.001||
          box.at.y+box.height<=b.at.y+.001||b.at.y+b.height<=box.at.y+.001,topic.text+" overlaps "+other.text);
      }
    }
    if(layout==="tree-table"){
      const columns=root.structureData?.columns;
      assert.deepEqual(columns?.map(c=>c.id),["owner","state"]);
      for(const t of topics)if(t!==root)for(const c of columns!)assert.ok(t.structureData?.cells?.[c.id]);
    }
    if(layout==="timeline"){
      assert.equal(map.topics[root.childIds[0]].date,"2028-02-26");
      assert.equal(map.topics[root.childIds[1]].endDate,"2028-03-02");
      assert.ok(root.childIds.some(id=>!map.topics[id].date));
    }
    const editor=new EditorSession(doc(map),camera),target=root.childIds[0],before=editor.doc;
    const draft=topicDraft(editor,{mapId:map.id,topicId:target},"child","extra")!;
    assert.ok(finishTopicDraft(editor,draft,"新任务"));
    const edited=getMap(editor,map.id)!;
    assert.equal(parentIndex(edited).get("extra"),target);
    for(const format of ["legacy","editable"] as const){
      const opened=decodeProject(encodeProject(editor.doc,assets,undefined,format));
      assert.deepEqual(opened.document.objects.map,JSON.parse(JSON.stringify(edited)));
    }
    editor.undo();
    assert.deepEqual(editor.doc,before);
  }
  const editor=new EditorSession(doc(),camera);
  const added=importTopicOutline(editor,"起点\n  计划\n    列清单\n  实施",blank.origin,undefined,layout)!;
  const map=getMap(editor,added.mapId)!;
  assert.equal(map.layout,layout);
  assert.equal(map.topics[added.topicId].text,"起点");
  assert.equal(map.topics[added.topicId].childIds.length,2);
  assert.deepEqual(validateDocument(editor.doc),[]);
  editor.undo();
  assert.deepEqual(editor.doc.order,[]);
  assert.equal(head({kind:"map",id:"r",mapId:"m",at:blank.origin,layout}).draft?.target.kind,"map");
});

test("new maps and outlines open to the right, while old editable files with no direction still open balanced",()=>{
  assert.equal(blank.layout,"right");
  const editor=new EditorSession(doc(),camera);
  const ref=importTopicOutline(editor,"项目\n  设计\n  测试",blank.origin)!;
  const map=getMap(editor,ref.mapId)!;
  assert.equal(map.layout,"right");
  const [root,...branches]=layoutMap(map);
  assert.equal(branches.length,2);
  for(const row of branches)assert.ok(row.box.at.x>root.box.at.x+root.box.width);
  for(const layout of ["right","balanced"] as const){
    const saved=encodeProject(doc({...blank,layout}),assets,undefined,"editable");
    assert.equal(saved.includes('"layout"'),layout==="right");
    assert.equal((decodeProject(saved).document.objects.map as MindMap).layout,layout);
  }
});

test("creation and recovery reject invalid layouts and sides, while older drafts still load",()=>{
  const editor=new EditorSession(doc(),camera);
  assert.equal(importTopicOutline(editor,"x",blank.origin,undefined,"matrix" as SelectableMindLayout),undefined);
  assert.deepEqual(editor.doc.order,[]);
  const map={kind:"map",id:"r",mapId:"m",at:blank.origin};
  assert.deepEqual(head(map).draft?.target,map);
  assert.throws(()=>head({...map,layout:"matrix"}),/草稿/);
  const child={kind:"child",id:"new",mapId:"map",relativeTo:"root"};
  for(const side of [undefined,"left","right"])assert.deepEqual(head({...child,side}).draft?.target,{...child,side});
  assert.throws(()=>head({...child,side:"diagonal"}),/草稿/);
  const old={kind:"matrix-cell",id:"topic",mapId:"map",rootId:"root",columnId:"col",rowSlot:0};
  assert.deepEqual(head(old).draft?.target,old);
});

test("both add buttons pin the intended side, respect rotation, screen edges and obstacles",()=>{
  const map=seed("balanced"),root=layoutMap(map)[0],view={left:0,top:0,right:800,bottom:500};
  const box={left:300,top:200,right:480,bottom:260};
  const areas=topicQuickAddAreas(map,root,box,view,false,()=>false);
  assert.ok(areas.directed&&areas.child&&areas["child-left"]);
  assert.ok(areas["child-left"].right<box.left&&areas.child.left>box.right);
  const rotated=topicQuickAddAreas(map,{...root,box:{...root.box,rotation:Math.PI/2}},box,view,false,()=>false);
  assert.ok(rotated["child-left"]!.bottom<box.top&&rotated.child!.top>box.bottom);
  const occluded=topicQuickAddAreas(map,root,box,view,false,a=>overlapsArea(a,areas.child!));
  assert.ok(occluded.directed&&!occluded.child&&occluded["child-left"]);
  const clipped=topicQuickAddAreas(map,root,box,{...view,left:box.left},false,()=>false);
  assert.ok(clipped.directed&&clipped.child&&!clipped["child-left"]);
  for(const side of ["left","right"] as const){
    const editor=new EditorSession(doc(map),camera),before=editor.doc;
    const draft=topicDraft(editor,{mapId:map.id,topicId:map.rootId},"child","new",side)!;
    assert.equal(draft.addition?.side,side);
    assert.ok(finishTopicDraft(editor,draft,"出行"));
    assert.equal(getMap(editor,map.id)?.topics.new.side,side);
    editor.undo();
    assert.deepEqual(editor.doc,before);
    editor.redo();
    assert.equal(getMap(editor,map.id)?.topics.new.side,side);
  }
});

test("quick-add names outline order when fishbone, grid or timeline can change visual placement",()=>{
  for(const layout of MIND_LAYOUTS){
    const map=seed(layout),row=layoutMap(map).find(r=>r.depth===1)!;
    const areas=topicQuickAddAreas(map,row,{left:80,top:80,right:180,bottom:130},
      {left:0,top:0,right:300,bottom:250},true,()=>false);
    assert.equal(areas.orderLabel,layout==="timeline"?"undated":layout==="grid"||layout==="fishbone"?"outline":undefined);
    assert.ok(areas.sibling&&areas["sibling-before"]);
  }
});

test("an independent balanced branch keeps sides on copy, removing its layout drops only its own side data",()=>{
  const original=seed("tree"),branch=original.topics.root.childIds[0];
  const editor=new EditorSession(doc(withBranchLayout(original,branch,"balanced")),camera);
  const draft=topicDraft(editor,{mapId:"map",topicId:branch},"child","extra","left")!;
  assert.ok(finishTopicDraft(editor,draft,"新资料"));
  const map=getMap(editor,"map")!;
  const [copy]=selectedTopicTrees(map,id=>id===branch||map.topics[branch].childIds.includes(id));
  assert.equal(copy.layout,"balanced");
  assert.equal(copy.topics.extra.side,"left");
  assert.deepEqual(validateDocument(doc(copy)),[]);
  const pasted=planTopicPaste(original,branch,[copy])!;
  assert.deepEqual(validateDocument(doc(pasted.map)),[]);
  const inherited=withBranchLayout(map,branch,undefined)!;
  for(const id of map.topics[branch].childIds)assert.equal(inherited.topics[id].side,undefined);
  assert.deepEqual(validateDocument(doc(inherited)),[]);
  assert.deepEqual(validateDocument(doc(withoutSelectedTopics(map,new Set([branch])))),[]);
});
