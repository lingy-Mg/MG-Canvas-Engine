import assert from "node:assert/strict";
import {test} from "node:test";
import {MIND_LAYOUTS,type BoardDocument,type MindMap,type Topic} from "../core/document.ts";
import {AssetVault} from "../features/image-assets.ts";
import {layoutMap} from "../features/mindmap-layout.ts";
import {MindNavigation} from "../features/mindmap-navigation.ts";
import {finishTopicDraft,foldTopic,getMap,moveTopic,setMindStyle,topicDraft,withBranchLayout} from "../features/mindmap.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {buildScene} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";

const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
const sample:MindMap={id:"map",kind:"mindmap",layout:"right",rootId:"root",origin:{x:30,y:70},theme:"mint",topics:{
  root:topic("root",["a","b"],{structureData:{columns:[{id:"owner",title:"负责人"}]}}),
  a:topic("a",["detail"],{date:"2026-03-01",endDate:"2026-03-05",
    structureData:{cells:{owner:"王明"},columns:[{id:"status",title:"进度"}]}}),
  detail:topic("detail",[],{structureData:{cells:{status:"复核"}}}),
  b:topic("b",[],{date:"2026-03-09"}),
}};
const camera={zoom:1,offset:{x:0,y:0}},assets=new AssetVault();
const arrows=["arrowleft","arrowright","arrowup","arrowdown"];

for(const [index,layout] of MIND_LAYOUTS.entries())test(`${layout} supports edits, undo and both project formats with every branch layout`,()=>{
  for(const nested of MIND_LAYOUTS){
    const initial=withBranchLayout({...sample,layout},"a",nested)!;
    const doc:BoardDocument={schemaVersion:1,id:"board",theme:"paper",order:["map"],objects:{map:initial},assets:{}};
    const editor=new EditorSession(doc,camera),read=()=>getMap(editor,"map")!;
    const branch={mapId:"map",topicId:"a"},label=layout+" / "+nested;
    const step=(name:string,edit:()=>boolean)=>{
      const before=read(),message=label+" / "+name;
      assert.ok(edit(),message);
      const after=read(),[scene]=buildScene(editor.doc);
      for(const point of [scene.bounds.min,scene.bounds.max,...scene.items.flatMap(item=>item.kind==="path"?item.points:[])]){
        assert.ok(Number.isFinite(point.x)&&Number.isFinite(point.y),message);
      }
      editor.undo();assert.deepEqual(read(),before,message+" undo");
      editor.redo();assert.deepEqual(read(),after,message+" redo");
    };
    const rows=layoutMap(initial);
    assert.ok(arrows.some(key=>new MindNavigation().next(initial,rows,"a",key)==="root"),label+" return to parent");
    step("add",()=>finishTopicDraft(editor,topicDraft(editor,branch,"child","added")!,"新增事项"));
    assert.deepEqual(read().topics.a.childIds,["detail","added"],label);
    step("fold",()=>foldTopic(editor,branch));
    assert.equal(layoutMap(read()).some(row=>row.topic.id==="added"),false,label);
    step("expand",()=>foldTopic(editor,branch));
    assert.ok(layoutMap(read()).some(row=>row.topic.id==="added"),label);
    step("move",()=>moveTopic(editor,{mapId:"map",topicId:"added"},{target:"b",place:"child"}));
    const moved=read();
    assert.deepEqual(moved.topics.a.childIds,["detail"],label);
    assert.deepEqual(moved.topics.b.childIds,["added"],label);
    assert.equal(moved.topics.added.text,"新增事项",label);
    assert.equal(moved.topics.added.side,undefined,label);
    const alternate=MIND_LAYOUTS[(index+1)%MIND_LAYOUTS.length];
    step("change layout",()=>setMindStyle(editor,"map",alternate,initial.theme));
    step("restore layout",()=>setMindStyle(editor,"map",layout,initial.theme));
    assert.deepEqual(read(),moved,label);
    assert.deepEqual(moved.topics.a.structureData,initial.topics.a.structureData,label);
    assert.deepEqual(moved.topics.detail.structureData,initial.topics.detail.structureData,label);
    assert.deepEqual(moved.topics.a.branchStructure,initial.topics.a.branchStructure,label);
    assert.equal(moved.topics.a.date,initial.topics.a.date,label);
    assert.equal(moved.topics.a.endDate,initial.topics.a.endDate,label);
    for(const format of ["editable","legacy"] as const){
      const saved=encodeProject(editor.doc,assets,undefined,format);
      assert.deepEqual(decodeProject(saved).document.objects.map,moved,label+" "+format);
    }
  }
});

test("legacy files keep ordinary sides inline and restore nested preferences only under their own branch roots",async()=>{
  const primary:MindMap={...sample,layout:"balanced",topics:{
    root:topic("root",["a"]),a:topic("a",["detail"],{side:"left"}),detail:topic("detail"),
  }};
  const doc:BoardDocument={schemaVersion:1,id:"board",theme:"paper",order:["map"],objects:{map:primary},assets:{}};
  const simple=encodeProject(doc,assets,undefined,"legacy"),old=JSON.parse(simple);
  assert.deepEqual(old.document,doc);
  assert.equal("topicBranchSides" in old,false);
  assert.equal(encodeProject(decodeProject(simple).document,assets,undefined,"legacy"),simple);
  const mixed:MindMap={...primary,topics:{...primary.topics,
    a:{...primary.topics.a,branchStructure:{layout:"balanced"}},
    detail:{...primary.topics.detail,side:"right"},
  }};
  const source={...doc,objects:{map:mixed}},encoded=encodeProject(source,assets,undefined,"legacy");
  const packed=JSON.parse(encoded);
  assert.deepEqual(packed.document,doc);
  assert.deepEqual(packed.topicBranchSides,{map:{detail:"right"}});
  assert.deepEqual(decodeProject(encoded).document,source);
  assert.deepEqual((await readProjectArchive(await encodeProjectArchive(source,assets))).document,source);
  for(const topicBranchSides of [null,[],{other:{detail:"left"}},{map:{missing:"right"}},{map:{detail:"up"}},
    {map:{a:"left"}},{map:{root:"right"}}]){
    assert.throws(()=>decodeProject(JSON.stringify({...packed,topicBranchSides})),/子分支方向/);
  }
  assert.throws(()=>decodeProject(JSON.stringify({...old,topicBranchSides:packed.topicBranchSides})),/side applies/);
});
