import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateDocument} from "../core/document.ts";
import type {MindMap,Topic} from "../core/document.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectArchive} from "../platform/project-archive.ts";
import {AssetVault} from "../features/image-assets.ts";
import {finishTopicDraft,topicDraft,withTopicAppearance,withTopicAppearances,parentIndex,revealTopicPath,setTopicAppearance} from "../features/mindmap.ts";
import {layoutMap,topicAt,topicBox,topicTier} from "../features/mindmap-layout.ts";
import {MindMapInput} from "../features/mindmap-input.ts";
import {EditorSession} from "../session/editor.ts";
import {buildScene} from "../scene/board.ts";

const raw=readFileSync(new URL("../docs/fixtures/M5AI-Topic-Tree.mgcanvas",import.meta.url),"utf8");
const doc=decodeProject(raw).document,map=doc.objects["booking-map"] as MindMap,ref={mapId:map.id,topicId:"dup-a"};
test("all topics default to centered text, including underlined topics and parents changing to leaves",()=>{
  const e=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}});
  function labels(id=map.id){
    const [group]=buildScene(e.doc,undefined,[id]);
    return Object.fromEntries(group.items.filter(i=>i.kind==="nodeLabel").map(i=>[i.topicId,i.align]));
  }
  assert.deepEqual(labels(),{root:"center",booking:"center",archive:"center","closed-other":"center",desk:"center",
    calendar:"center","dup-b":"center",cafe:"center"});
  assert.deepEqual(labels("archive-map"),{root:"center",booking:"center","dup-a":"center"});
  const target={mapId:map.id,topicId:"calendar"};
  const add=()=>finishTopicDraft(e,topicDraft(e,target,"child","new")!,"新主题");
  assert(add());assert.equal(labels().calendar,"center");assert.equal(labels().new,"center");
  e.undo();assert.equal(labels().calendar,"center");
  assert(setTopicAppearance(e,target,{align:"right"}));
  assert(!setTopicAppearance(e,target,{align:"right"}));
  assert(add());assert.equal(labels().calendar,"right");
  assert(setTopicAppearance(e,target));assert.equal(labels().calendar,"center");
  e.undo();assert.equal(labels().calendar,"right");
  e.redo();assert.equal(labels().calendar,"center");
});
test("explicit alignments round-trip without changing legacy topic fields, box sizes or connections",async()=>{
  const vault=new AssetVault(),base=revealTopicPath(map,ref.topicId);
  const changed=withTopicAppearances(base,[ref.topicId,"booking","root"],style=>({...style,align:style?"right":"left"}))!;
  const next=withTopicAppearance(changed,"calendar",{align:"center"})!;
  const edited={...doc,objects:{...doc.objects,[map.id]:next}};
  assert.deepEqual(layoutMap(next).map(t=>t.box),layoutMap(base).map(t=>t.box));
  const paths=(m:MindMap)=>buildScene({...doc,objects:{...doc.objects,[m.id]:m}},undefined,[m.id])[0].items.filter(i=>i.kind==="path");
  assert.deepEqual(paths(next),paths(base));
  const legacy=encodeProject(edited,vault),wire=JSON.parse(legacy);
  assert.deepEqual(wire.topicAlignments,{[map.id]:{"dup-a":"right",booking:"left",root:"left",calendar:"center"}});
  assert.deepEqual(wire.document.objects[map.id].topics,base.topics);
  for(const project of [decodeProject(legacy),decodeProject(encodeProject(edited,vault,{encoding:"editable"})),
    await readProjectArchive(await encodeProjectArchive(edited,vault))]){
    assert.deepEqual(project.document.objects[map.id],next);
  }
  for(const invalid of [{calendar:"auto"},{calendar:1},{missing:"left"}]){
    assert.throws(()=>decodeProject(JSON.stringify({...wire,topicAlignments:{[map.id]:invalid}})),/文字对齐/);
  }
  wire.document.objects[map.id].topics.calendar.appearance={align:"right"};
  assert.throws(()=>decodeProject(JSON.stringify(wire)),/文字对齐/);
  assert.equal(withTopicAppearance(map,"calendar",{align:"auto" as never}),undefined);
});
test("topic style planning validates nullable overrides, changes only the stable target and shares the immutable parent index",()=>{
  const parents=parentIndex(map),topic=map.topics[ref.topicId],style={...topic.appearance,width:52,strokeWidth:0,textColor:"#000000"};
  assert.equal(withTopicAppearance(map,"missing",style),undefined);assert.equal(withTopicAppearance(map,"toString",style),undefined);
  for(const invalid of [{width:NaN},{width:51.99},{width:196.01},{strokeWidth:-1},{strokeWidth:8.01},{stroke:"black"}])assert.equal(withTopicAppearance(map,ref.topicId,invalid),undefined);
  assert.equal(withTopicAppearance(map,ref.topicId,topic.appearance),map);
  assert.equal(withTopicAppearance(map,"root",{}),map);
  const next=withTopicAppearance(map,ref.topicId,style)!;assert.equal(parentIndex(next),parents);
  assert.deepEqual(next.topics[topic.id],{...topic,appearance:style});
  for(const id of Object.keys(map.topics))if(id!==topic.id)assert.equal(next.topics[id],map.topics[id]);
  assert.equal(next.topics[topic.id].childIds,topic.childIds);
  const e=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}});assert(setTopicAppearance(e,ref,style));assert(!setTopicAppearance(e,ref,style));
  assert.equal(e.history.past.length,1);assert.equal((e.doc.objects[map.id] as MindMap).topics.desk.collapsed,true);
  const edited=e.doc,reopened=decodeProject(encodeProject(edited,new AssetVault())).document.objects[map.id];
  assert(reopened.kind==="mindmap");assert.deepEqual(reopened.topics[topic.id].appearance,style);
  assert(setTopicAppearance(e,ref));e.undo();assert.equal(e.doc,edited);
  e.undo();assert.equal(encodeProject(e.doc,new AssetVault()),raw);
  const invalid={...map,topics:{...map.topics,[topic.id]:{...topic,appearance:{width:-1}}}};
  assert(validateDocument({...doc,objects:{...doc.objects,[map.id]:invalid}}).some(issue=>issue.path.includes("appearance")));
});
test("batch appearance preserves per-node overrides, validates all targets and shares topology",()=>{
  const base=withTopicAppearance(map,ref.topicId,{width:90})!,ids=[ref.topicId,"root"],parents=parentIndex(base);
  const update=(style?:Topic["appearance"])=>({...style,textColor:"#fff2d0"});
  const next=withTopicAppearances(base,ids,update)!;
  assert.equal(parentIndex(next),parents);
  assert.deepEqual(next.topics[ref.topicId].appearance,{width:90,textColor:"#fff2d0"});
  assert.deepEqual(next.topics.root.appearance,{textColor:"#fff2d0"});
  assert.strictEqual(next.topics.desk,base.topics.desk);
  assert.strictEqual(withTopicAppearances(next,ids,update),next);
  assert.equal(withTopicAppearances(base,[ref.topicId,"missing"],update),undefined);
  assert.equal(withTopicAppearances(base,ids,style=>style?.width?update(style):{width:Infinity}),undefined);
});
test("revealed topic preview supplies the exact picked and selected box while pointer movement keeps the committed map",()=>{
  const e=new EditorSession(doc,{zoom:1,offset:{x:0,y:0}}),committed=e.doc,source=committed.objects[map.id] as MindMap;let shown:MindMap|undefined;
  const mind=new MindMapInput(e,()=>map.id,()=>{},()=>shown);assert(mind.focus(map.id,ref.topicId,true));
  const canonical=mind.displayMap(source),next=withTopicAppearance(source,ref.topicId,{width:196})!;
  shown=mind.displayMap(next);const row=topicBox(shown,ref.topicId)!,b=row.box,p={x:b.at.x+(row.side==="right"?b.width-7:7),y:b.at.y+b.height/2};
  assert.equal(topicAt(canonical,p),undefined);assert.deepEqual(mind.decor().selected,b);
  assert.deepEqual(mind.at(p),ref);assert(mind.down(9,"pen",p));assert.equal(mind.pointer?.map,source);
  shown=undefined;mind.cancelPointer();assert.equal(mind.at(p),undefined);assert.deepEqual(mind.decor().selected,topicBox(canonical,ref.topicId)!.box);
  assert.equal(next.topics.desk.collapsed,true);assert.equal(revealTopicPath(next,ref.topicId).topics.desk.collapsed,false);
  assert.equal(e.doc,committed);assert.equal(e.history.past.length,0);
});
test("cached topic measurements follow root type, metric surface, text and width without remeasuring unchanged branches",()=>{
  const saved=Object.getOwnPropertyDescriptor(globalThis,"document");
  const surface=(width:number)=>{
    let count=0;
    const ctx={font:"",measureText(t:string){count++;return {width:[...t].length*width};}};
    Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>ctx})}});
    return ()=>count;
  };
  try{
    const measure=surface(12);const topics:Record<string,Topic>={root:{id:"root",text:"Root",childIds:[],collapsed:false}};
    const kids=Array.from({length:500},(_,i)=>"t"+i);topics.root={...topics.root,childIds:kids};
    for(const id of kids)topics[id]={id,text:"会议 "+id,childIds:[],collapsed:false};
    const wide={...map,topics,rootId:"root"};assert.equal(layoutMap(wide).length,501);
    assert(measure()>500);const original=measure(),changed=withTopicAppearance(wide,"t0",{width:52})!;
    const row=topicBox(changed,"t0")!;assert.equal(row.box.width,52);assert(row.lines.length>1);assert(measure()-original<24);
    const warm=measure();assert.equal(layoutMap(changed),layoutMap(changed));assert.equal(measure(),warm);
    const promoted=topicBox({...wide,topics:{t0:topics.t0},rootId:"t0"},"t0")!;
    assert.equal(promoted.fontSize,topicTier(0).fontSize);assert(promoted.fontSize>row.fontSize);
    assert(measure()>warm);const other=surface(27),remeasured=topicBox(wide,"t1")!;
    assert(other()>500);assert(remeasured.box.width>84);const before=other();
    const rename={...wide,topics:{...topics,t1:{...topics.t1,text:"新"}}};assert.equal(topicBox(rename,"t1")!.box.width,88);assert(other()-before<10);
  }finally{if(saved)Object.defineProperty(globalThis,"document",saved);else Reflect.deleteProperty(globalThis,"document");}
});
