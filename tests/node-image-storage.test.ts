import assert from "node:assert/strict";
import {test} from "node:test";
import {assertDocument,objectAssetIds,type BoardDocument,type MindMap,type TopicImage} from "../core/document.ts";
import {diffDocuments} from "../core/history.ts";
import {applyRevision,revisionBetween} from "../core/revision.ts";
import {captureClipboard,captureTopicClipboard,decodeClipboard,encodeClipboard,pasteClipboard,pasteTopicClipboard,prepareClipboardCut} from "../features/clipboard.ts";
import {deleteTopic,getMap} from "../features/mindmap.ts";
import {AssetVault} from "../features/image-assets.ts";
import {portableComponent,stageComponent} from "../features/portable-component.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {checkedProject,imageRows} from "../platform/workspace-store.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";
import {png,jpeg} from "./fixtures/images.ts";

const camera={offset:{x:0,y:0},zoom:1};
const image:TopicImage={assetId:"photo",pixelWidth:8,pixelHeight:5,width:123.5,only:true};
const photo={id:"photo",mime:"image/png",pixelWidth:8,pixelHeight:5} as const;
const bytes=(s:string)=>new Uint8Array(Buffer.from(s,"base64"));
const vault=()=>new AssetVault([{meta:photo,bytes:bytes(png)}]);
const a=mixed.objects["map-a"],b=mixed.objects["map-b"];
const map:MindMap={...a,topics:{...a.topics,
  "child-a":{...a.topics["child-a"],image},
  "child-b":{...a.topics["child-b"],image:{assetId:"photo",pixelWidth:8,pixelHeight:5,size:"large"}}}};
const shape={...mixed.objects["shape-choice"],assetId:"photo",imageSettings:{only:true,size:"small"},imageFrame:{width:127,height:63}} as const;
const doc:BoardDocument={...mixed,assets:{photo},objects:{[map.id]:map},order:[map.id]};
const both:BoardDocument={...doc,objects:{...doc.objects,[shape.id]:shape},order:[map.id,shape.id]};
const blank:BoardDocument={...doc,assets:{},objects:{[b.id]:b},order:[b.id]};
const target={mapId:b.id,topicId:b.rootId};
const child={mapId:a.id,topicId:"child-a"},other={mapId:a.id,topicId:"child-b"};
const copied=()=>decodeClipboard(encodeClipboard(captureTopicClipboard(doc,child,vault())!))!;

test("shape and topic settings round-trip through JSON, editable and ZIP without duplicating the original",async()=>{
  assert.deepEqual(objectAssetIds(map),[photo.id]);
  const old=encodeProject(both,vault());
  const packed=JSON.parse(old);
  assert.equal(packed.document.objects[map.id].topics[child.topicId].image,undefined);
  assert.equal(packed.document.objects[shape.id].imageSettings,undefined);
  assert.equal(packed.document.objects[shape.id].assetId,photo.id);
  for(const result of [decodeProject(old),decodeProject(encodeProject(both,vault(),{},"editable")),
      await readProjectInput(await encodeProjectArchive(both,vault()))]){
    assert.deepEqual(result.document.objects,both.objects);
    assert.equal(result.assets.length,1);
    assert.deepEqual(result.assets[0].bytes,bytes(png));
  }
  packed.topicImages[map.id][child.topicId].pixelWidth++;
  assert.throws(()=>decodeProject(JSON.stringify(packed)));
  packed.topicImages[map.id][child.topicId].pixelWidth--;
  packed.flowImages[shape.id].imageFrame.height=-1;
  assert.throws(()=>decodeProject(JSON.stringify(packed)));
});

test("a node picture needs an image asset, its exact dimensions, and one valid size option",()=>{
  const topic=map.topics[child.topicId];
  for(const patch of [{width:0},{width:1601},{width:NaN},{size:"large"},{only:false},{size:"other"},{pixelWidth:5},
      {assetId:"unknown"},{src:"remote"}]){
    const edited={...map,topics:{...map.topics,[topic.id]:{...topic,image:{...image,...patch}}}};
    assert.throws(()=>assertDocument({...doc,objects:{[map.id]:edited}}));
  }
  for(const settings of [{only:true,width:0},{only:false},{only:true,size:"tiny"},{width:10,only:true,size:"medium"},{size:"small"}]){
    assert.throws(()=>assertDocument({...both,objects:{...both.objects,[shape.id]:{...shape,imageSettings:settings}}}));
  }
  assert.throws(()=>assertDocument({...both,assets:{}}));
  assert.throws(()=>assertDocument({...both,objects:{...both.objects,[shape.id]:{...mixed.objects["shape-choice"],imageSettings:{}}}}));
});

test("board Markdown shares one embedded image among flow nodes and topics",()=>{
  const full=encodeBoardMarkdown(both,"示例",{images:vault().capture(both)});
  assert.match(full,/预约 · !\[主题图片（8 × 5）\]/);
  assert.equal(full.match(/data:image\/png;base64,/g)?.length,1);
  assert.equal(full.match(/!\[.*?\]\[mgcanvas-fixture-mixed-topic-1\]/g)?.length,3);
  const plain=encodeBoardMarkdown(both,"示例");
  assert(plain.includes("门禁 · 主题图片（8 × 5）"));
  assert(!plain.includes("base64,"));
});

test("pasted child and full map remap colliding asset IDs and reuse equal bytes",()=>{
  const fragment=copied();
  assert.equal(fragment.assets.length,1);
  const existing={...photo,mime:"image/jpeg"} as const;
  const editor=new EditorSession({...blank,assets:{photo:existing}},camera);
  const dest=new AssetVault([{meta:existing,bytes:bytes(jpeg)}]),before=editor.doc;
  assert.equal(pasteTopicClipboard(editor,fragment,target),undefined);
  const ref=pasteTopicClipboard(editor,fragment,target,dest)!;
  const added=getMap(editor,b.id)!.topics[ref.topicId];
  assert.equal(added.text,"预约");
  const key=added.image!.assetId;
  assert.notEqual(key,photo.id);
  assert.deepEqual(added.image,{...image,assetId:key});
  assert.deepEqual(dest.get(key)?.bytes,bytes(png));
  assert.deepEqual(dest.get(photo.id)?.bytes,bytes(jpeg));
  editor.undo();assert.equal(editor.doc,before);editor.redo();
  const whole=captureClipboard(doc,[map.id],vault())!;
  assert(pasteClipboard(editor,dest,whole));
  assert.deepEqual(objectAssetIds(editor.doc.objects[editor.selectedIds[0]]),[key]);
  assert.equal(dest.assetIds().length,2);
  assert.equal(Object.keys(editor.doc.assets).length,2);
});

test("invalid or cancelled branch paste never retains staged image bytes",()=>{
  const fragment=copied(),editor=new EditorSession(blank,camera),dest=new AssetVault();
  assert.equal(pasteTopicClipboard(editor,fragment,{...target,topicId:"missing"},dest),undefined);
  assert.deepEqual(dest.assetIds(),[]);
  assert.throws(()=>pasteTopicClipboard(editor,{...fragment,assets:[{meta:photo,bytes:bytes(jpeg)}]},target,dest));
  assert.equal(editor.history.past.length,0);
  assert.deepEqual(dest.assetIds(),[]);
});

test("workspace recovery and revision replay restore topic bytes and drop obsolete references",()=>{
  const dest=new AssetVault(),editor=new EditorSession(blank,camera);
  const ref=pasteTopicClipboard(editor,copied(),target,dest)!;
  const after=editor.doc;
  const patch=revisionBetween(blank,after,diffDocuments(blank,after));
  assert.equal(patch.assets.length,1);
  const restored=applyRevision(blank,structuredClone(patch));
  const saved=checkedProject(structuredClone(restored),imageRows({doc:restored,vault:dest,camera}));
  assert.deepEqual(saved.document.objects[b.id],after.objects[b.id]);
  assert.deepEqual(saved.assets[0].bytes,bytes(png));
  assert(deleteTopic(editor,ref));
  const removed=revisionBetween(after,editor.doc,diffDocuments(after,editor.doc));
  assert.deepEqual(removed.drop,[patch.assets[0].id]);
  const replay=applyRevision(restored,structuredClone(removed));
  assert.deepEqual(Object.keys(replay.assets),[]);
  assert.deepEqual(imageRows({doc:replay,vault:dest,camera}),[]);
});

test("a shared topic image remains until the last branch is cut, including across undo and redo",()=>{
  const editor=new EditorSession(doc,camera),source=vault();
  assert(deleteTopic(editor,child));
  assert(editor.doc.assets.photo);
  editor.select(map.id);
  const cut=prepareClipboardCut(editor,source,()=>other)!;
  assert(cut.remove());
  assert.deepEqual(Object.keys(editor.doc.assets),[]);
  editor.undo();assert(editor.doc.assets.photo);editor.redo();assert.equal(editor.doc.assets.photo,undefined);
  assert(pasteTopicClipboard(editor,decodeClipboard(cut.payload)!,{mapId:map.id,topicId:map.rootId},source));
  assert(editor.doc.assets.photo);
  assert.equal(source.assetIds().length,1);
});

test("staged catalogue components remap topic images and retain them without any placed copy",()=>{
  const source=portableComponent(doc,{kind:"fragment",owner:map.id,members:doc},vault());
  const editor=new EditorSession(blank,camera),dest=new AssetVault();
  assert(stageComponent(editor.doc,"图例",source,dest,(definition,resources)=>editor.commitEdit({
    label:"保存图例",patches:[...resources,{op:"setComponentDefinition",name:"图例",value:definition}]},editor.generation),()=>editor.doc));
  const members=editor.doc.componentDefinitions!.图例.members;
  const [id]=objectAssetIds(members.objects[map.id]);
  assert.notEqual(id,photo.id);
  assert.deepEqual(dest.get(id)?.bytes,bytes(png));
  assert.equal(members.assets[id].id,id);
  assert(pasteTopicClipboard(editor,copied(),target,dest));
  const [added]=getMap(editor,b.id)!.topics[b.rootId].childIds;
  assert(deleteTopic(editor,{mapId:b.id,topicId:added}));
  assert(editor.doc.assets[id]);
});
