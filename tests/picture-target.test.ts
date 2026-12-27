import {test} from "node:test";
import assert from "node:assert/strict";
import {editablePictureTarget,picturePaste,pictureTarget,watchPictureTarget} from "../app/picture-target.ts";
import {newCard} from "../features/card-content.ts";
import {captureClipboard,captureTopicClipboard,decodeClipboard,encodeClipboard} from "../features/clipboard.ts";
import {AssetVault} from "../features/image-assets.ts";
import {importFlowImage,importTopicImage} from "../features/standalone.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";
import {jpeg,png} from "./fixtures/images.ts";

const at={x:0,y:0},raw=Uint8Array.from(Buffer.from(png,"base64"));
const file=new File([raw],"clip.png",{type:"image/png"});
const isPicture=(source:File)=>source.type.startsWith("image/");
const root={mapId:"map-a",topicId:"root-a"},child={mapId:"map-a",topicId:"child-a"};
const shape={kind:"node",id:"shape-start"} as const;
const topic={kind:"topic",id:"map-a",topicId:"child-a"} as const;
function fixture(){
  const asset={...mixed.assets["asset-1"],pixelWidth:8,pixelHeight:5};
  const editor=new EditorSession({...mixed,assets:{[asset.id]:asset}},{offset:at,zoom:1});
  const vault=new AssetVault([{meta:asset,bytes:raw}]);
  return {editor,vault};
}

test("one image targets a selected shape or specific topic, never a whole map, range or explicit paste point",()=>{
  const {editor}=fixture();
  const paste=(files=[file])=>picturePaste(editor,undefined,files,undefined,undefined,isPicture);
  assert.equal(paste(),undefined);
  editor.select(shape.id);
  assert.deepEqual(paste(),{target:shape,source:file});
  assert.equal(paste([file,file]),undefined);
  assert.equal(paste([new File([],"note.txt",{type:"text/plain"})]),undefined);
  assert.equal(picturePaste(editor,undefined,[file],undefined,at,isPicture),undefined);
  editor.select("shape-choice",true);assert.equal(paste(),undefined);
  editor.select(root.mapId);assert.equal(paste(),undefined);
  assert.deepEqual(picturePaste(editor,root,[file],undefined,undefined,isPicture)?.target,
    {kind:"topic",id:root.mapId,topicId:root.topicId});
  assert.deepEqual(picturePaste(editor,child,[file],undefined,undefined,isPicture)?.target,topic);
  editor.toggleTopic(root.mapId,root.topicId,child);
  assert.equal(picturePaste(editor,child,[file],undefined,undefined,isPicture),undefined);
  assert.equal(pictureTarget(newCard("sticky",at,"memo")),undefined);
  assert.equal(pictureTarget(mixed.objects["link-main"]),undefined);
  assert.equal(pictureTarget(mixed.objects["map-a"],"unknown"),undefined);
});

test("a pending or portable standalone image uses the original bytes while object previews stay editable",()=>{
  const {editor,vault}=fixture();
  editor.select(child.mapId);
  const single=captureClipboard(editor.doc,["picture"],vault)!;
  for(const fragment of [single,decodeClipboard(encodeClipboard(single))!]){
    const result=picturePaste(editor,child,[file],fragment,undefined,isPicture);
    assert.deepEqual(result?.target,topic);
    assert.equal(result?.source,fragment.assets[0].bytes);
    assert.equal(picturePaste(editor,child,[],fragment,at,isPicture),undefined);
  }
  for(const fragment of [
    captureClipboard(editor.doc,["picture","shape-start"],vault),
    captureClipboard(editor.doc,["shape-start"],vault),
    captureTopicClipboard(editor.doc,root,vault),
  ]){
    assert(fragment);
    assert.equal(picturePaste(editor,child,[file],fragment,undefined,isPicture),undefined);
  }
});

test("embedding a clipboard image preserves topic selection and shared bytes, replacing it undoes in one step",async()=>{
  const {editor,vault}=fixture();
  editor.toggleTopic(child.mapId,child.topicId);
  const fragment=captureClipboard(editor.doc,["picture"],vault)!;
  const paste=picturePaste(editor,child,[],fragment,undefined,isPicture);
  assert(paste&&paste.source instanceof Uint8Array&&paste.target.kind==="topic");
  const {source,target}=paste,selection=editor.selectedTopics,before=editor.doc;
  const apply=(bytes:Uint8Array)=>importTopicImage({editor,vault,expected:editor.generation,at,
    isCurrent:watchPictureTarget(editor,target,()=>undefined),read:async()=>bytes,
    decode:async()=>({width:8,height:5,handle:1}),dispose:()=>{}},target.id,target.topicId);
  const first=await apply(source);
  assert.equal(first?.asset.id,"asset-1");
  assert.equal(first?.image.topics[target.topicId].image?.assetId,first?.asset.id);
  assert.equal(editor.selectedTopics,selection);
  assert.deepEqual(editor.doc.order,before.order);
  const installed=editor.doc;
  const second=await apply(Uint8Array.from(Buffer.from(jpeg,"base64")));
  assert(second&&second.asset.id!==first?.asset.id);
  assert(editor.doc.assets["asset-1"]);
  assert.equal(second.image.topics[target.topicId].text,"预约");
  assert.equal(editor.selectedTopics,selection);
  editor.undo();assert.equal(editor.doc,installed);
  editor.undo();assert.equal(editor.doc,before);
});

test("locking or changing a selection invalidates an in-flight picture import without creating a canvas image",async()=>{
  const {editor,vault}=fixture();
  editor.select(shape.id);
  const current=watchPictureTarget(editor,shape,()=>undefined);
  assert(current());
  editor.setLayerLocks([shape.id],true);
  assert(!current());
  const locked=picturePaste(editor,undefined,[file],undefined,undefined,isPicture);
  assert(locked&&!editablePictureTarget(editor,locked.target));
  editor.setLayerLocks([shape.id],false);
  assert(!current());
  const before=editor.history;
  const selected=watchPictureTarget(editor,shape,()=>undefined);
  const result=await importFlowImage({editor,vault,expected:editor.generation,at,isCurrent:selected,
    read:async()=>{editor.select("note");return raw;},decode:async()=>assert.fail("stale target decoded"),dispose:()=>{}},shape.id);
  assert.equal(result,undefined);
  assert.equal(editor.history,before);
});

test("switching topics on the same map during decode disposes the image and leaves both topics unchanged",async()=>{
  const {editor,vault}=fixture();
  editor.select(child.mapId);
  let focus=child,disposed=false;
  const before=editor.history,current=watchPictureTarget(editor,topic,()=>focus);
  const result=await importTopicImage({editor,vault,expected:editor.generation,at,isCurrent:current,
    read:async()=>raw,decode:async()=>{focus=root;return {width:8,height:5,handle:42};},
    dispose:handle=>{assert.equal(handle,42);disposed=true;}},child.mapId,child.topicId);
  assert.equal(result,undefined);
  assert(disposed);
  assert.equal(editor.history,before);
});
