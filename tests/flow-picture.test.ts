import {test} from "node:test";
import assert from "node:assert/strict";
import {shapePreset} from "../features/flow.ts";
import {flowPictureLayout,pictureSize,withFlowPicture} from "../features/node-picture.ts";
import {clearFlowImage} from "../features/standalone.ts";
import {buildScene,flowImageBox,hitTest} from "../scene/board.ts";
import {cornerPoint,resizeObject} from "../session/resize.ts";
import {EditorSession} from "../session/editor.ts";
import {shapePorts} from "../features/flow-ports.ts";
import type {BoardDocument,ImageAsset,ShapeObject} from "../core/document.ts";
import {localToWorld} from "../core/geometry.ts";

const wide:ImageAsset={id:"photo",mime:"image/png",pixelWidth:1920,pixelHeight:1080};
const base={...shapePreset("process",{x:215,y:160},"node"),label:"选择封面"};
const doc=(shape:ShapeObject):BoardDocument=>({id:"board",schemaVersion:1,theme:"paper",objects:{node:shape},
  order:["node"],assets:{photo:wide}});
const near=(a:number,b:number)=>assert(Math.abs(a-b)<.00001,a+" != "+b);

test("existing flow nodes keep their frame, long images and icons stay proportional",()=>{
  for(const {pixelWidth,pixelHeight} of [{pixelWidth:1920,pixelHeight:1080},{pixelWidth:800,pixelHeight:4000},
    {pixelWidth:32,pixelHeight:32},{pixelWidth:1080,pixelHeight:1920}]){
    const asset={...wide,pixelWidth,pixelHeight};
    const item=withFlowPicture(base,asset,{});
    const {image,label}=flowPictureLayout(item,asset);
    assert.deepEqual(item,{...base,assetId:wide.id,imageSettings:{}});
    assert(label&&image.x+image.width<=label.x);
    near(image.width/image.height,pixelWidth/pixelHeight);
    assert(image.width<=pixelWidth&&image.height<=pixelHeight);
  }
  const node=withFlowPicture(base,wide,{size:"medium"});
  const enlarged=flowPictureLayout(node,wide).image;
  near(enlarged.width,160);near(enlarged.height,90);
  assert.equal(node.width,176);assert.equal(node.height,132);
  const small={...wide,pixelWidth:32,pixelHeight:32};
  near(pictureSize(small,{width:75}).width,75);
  const portrait={...wide,pixelWidth:100,pixelHeight:800};
  near(pictureSize(portrait,{width:450}).height,1600);
});

test("portrait, polygon, rotation and multiple-line captions preserve the original image, including explicit sizes",()=>{
  for(const shape of ["rect","triangle","diamond"] as const)for(const labelDirection of ["vertical","horizontal"] as const){
    const node=withFlowPicture({...base,shape,labelDirection,rotation:.51,label:"标题\n副标题"},wide,{width:224});
    const {image,label}=flowPictureLayout(node,wide);
    near(image.width,224);near(image.height,126);
    assert(label&&(image.y+image.height<=label.y||image.x+image.width<=label.x));
    const rendered=flowImageBox(node,wide);
    assert.equal(rendered.rotation,node.rotation);
    near(rendered.width/rendered.height,16/9);
  }
});

test("borderless pictures fill a rectangular hit area, keep ports and restore the original frame and text",()=>{
  const shape={...base,shape:"triangle" as const,rotation:.3};
  const plain=withFlowPicture(shape,wide,{only:true,width:197});
  const scene=buildScene(doc(plain));
  assert.deepEqual(scene[0].items.map(i=>i.kind),["image"]);
  assert.equal(hitTest(scene,localToWorld({x:3,y:3},plain),0),shape.id);
  const east=shapePorts(plain).find(p=>p.end.portId==="east")!;
  assert.deepEqual(east.point,localToWorld({x:plain.width,y:plain.height/2},plain));
  const restored=withFlowPicture(plain,wide,{});
  assert.deepEqual(restored,{...shape,assetId:wide.id,imageSettings:{}});
  const editor=new EditorSession(doc(plain),{offset:{x:0,y:0},zoom:1});
  assert(clearFlowImage(editor,shape.id));
  assert.deepEqual(editor.doc.objects.node,shape);
  editor.undo();assert.deepEqual(editor.doc.objects.node,plain);
});

test("resizing a bare image from a corner or an edge keeps the opposite anchor in place",()=>{
  const original=withFlowPicture(base,wide,{only:true,width:160});
  for(const corner of ["e","s","se"] as const){
    const opposite=cornerPoint(original,corner,true),resized=resizeObject(original,corner,{x:80,y:45},false);
    assert(resized?.kind==="shape");
    assert.equal(resized.width,240);assert.equal(resized.height,135);
    const fixed=cornerPoint(resized,corner,true);
    assert(Math.hypot(fixed.x-opposite.x,fixed.y-opposite.y)<.75);
    assert.equal(resized.label,base.label);assert(resized.imageSettings?.only);
  }
});
