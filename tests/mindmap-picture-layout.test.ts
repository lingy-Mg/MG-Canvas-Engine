import assert from "node:assert/strict";
import {test} from "node:test";
import {renderMindMapExport} from "../app/mindmap-export.ts";
import {MIND_LAYOUTS,type BoardDocument,type MindMap,type Topic,type TopicImage} from "../core/document.ts";
import {localToWorld,worldToLocal} from "../core/geometry.ts";
import {center} from "../core/similarity.ts";
import {taskEdit} from "../core/task-edits.ts";
import {pickPort,portSurfaces,surfacePorts} from "../features/flow-ports.ts";
import {layoutMap,previousTaskLayout,topicAt,topicBox} from "../features/mindmap-layout.ts";
import {TopicViewport} from "../renderers/canvas2d/topic-viewport.ts";
import {buildScene,topicContentBoxes,topicLabelBox} from "../scene/board.ts";
import {MindLayoutMotion} from "../scene/mindmap-motion.ts";
import {reflowDuration} from "../scene/motion-timing.ts";
import {selectionScene} from "../scene/selection.ts";

const photo:TopicImage={assetId:"photo",pixelWidth:1920,pixelHeight:1080};
const topic=(id:string,childIds:string[]=[],extra?:Partial<Topic>):Topic=>({id,text:id,childIds,collapsed:false,...extra});
const diagram=(extra?:Partial<Topic>,layout:MindMap["layout"]="right"):MindMap=>({
  kind:"mindmap",id:"map",origin:{x:725,y:-184},rootId:"root",layout,topics:{
    root:topic("root",["branch","other"]),other:topic("other"),
    branch:topic("branch",["child"],extra),child:topic("child",["deep"]),deep:topic("deep"),
  },
});
const board=(map:MindMap):BoardDocument=>({id:"board",schemaVersion:15,theme:"paper",order:[map.id],objects:{[map.id]:map},
  assets:{photo:{id:"photo",mime:"image/png",pixelWidth:1920,pixelHeight:1080}}});
const images=(map:MindMap)=>buildScene(board(map))[0].items.filter(item=>item.kind==="image");
const near=(a:number,b:number)=>assert(Math.abs(a-b)<1e-6,a+" != "+b);

test("pictures use actual aspect and height, never upsample by default, and reflow siblings about the map origin",()=>{
  const base=diagram(),before=topicBox(base,"branch")!.box;
  for(const [image,width,height] of [
    [photo,160,90],[{...photo,pixelWidth:1080,pixelHeight:1920},56.25,100],
    [{...photo,pixelWidth:800,pixelHeight:4000},20,100],[{...photo,pixelWidth:32,pixelHeight:32},32,32],
    [{...photo,size:"small"},96,54],[{...photo,size:"large"},224,126],[{...photo,width:600},600,337.5],
  ] as const){
    const map=diagram({image}),{box}=images(map)[0],branch=topicBox(map,"branch")!;
    near(box.width,width);near(box.height,height);
    near(center(box).x,center(branch.box).x);near(branch.box.height,before.height+height+6);
    near(topicLabelBox(branch).at.y,box.at.y+height+6);
    assert.deepEqual(center(topicBox(map,"root")!.box),map.origin);
    assert(topicBox(map,"other")!.box.at.y>=branch.box.at.y+branch.box.height);
  }
});

test("manual width, checks, folds and dates constrain pictures before uniform map and group scaling",()=>{
  for(const layout of MIND_LAYOUTS){
    const base=diagram({image:photo,collapsed:true,appearance:{width:90},date:"2026-12-26"},layout);
    const map={...base,scale:1.5,topics:{...base.topics,deep:{...base.topics.deep,completed:true}}};
    const branch=topicBox(map,"branch")!,label=topicLabelBox(branch,map.scale),picture=images(map)[0].box;
    assert(branch.topic.collapsed&&branch.checkLabelWidth!==undefined);
    if(layout!=="timeline")near(branch.box.width,90*map.scale);
    else assert(label.height>=branch.lines.length*branch.fontSize);
    assert(picture.width<=label.width+1e-7);near(picture.width/picture.height,16/9);
    near(picture.at.y+picture.height+6*map.scale,label.at.y);
    assert(label.at.y+label.height<=branch.box.at.y+branch.box.height-(branch.timelineDateHeight??0));
    const turned={...map,boardTransform:{scale:2,rotation:Math.PI/2}};
    const rotated=images(turned)[0].box;
    near(rotated.height,picture.height*2);near(rotated.width,picture.width*2);near(rotated.rotation,Math.PI/2);
    const caption=buildScene(board(turned))[0].items.find(i=>i.kind==="nodeLabel"&&i.topicId==="branch");
    assert(caption?.kind==="nodeLabel");
    const positioned=topicLabelBox(topicBox(turned,"branch")!,3);
    near(positioned.at.x,caption.box.at.x);near(positioned.at.y,caption.box.at.y);
  }
});

test("compact captions retain their height and capsule corners never cover the image",()=>{
  const base=diagram(),density={mode:"compact"} as const;
  const before={...base,density,skin:"capsule"} as const;
  const map={...before,topics:{...base.topics,child:{...base.topics.child,image:photo}}};
  const child=topicBox(map,"child")!,frame=child.box,image=images(map)[0].box;
  near(frame.height,topicBox(before,"child")!.box.height+image.height+6);
  const outline=buildScene(board(map))[0].items.find(i=>i.kind==="box"&&i.topicId==="child");
  assert(outline?.kind==="box");
  const radius=outline.radius;
  assert(Math.hypot(Math.max(0,frame.at.x+radius-image.at.x),Math.max(0,frame.at.y+radius-image.at.y))<=radius+1e-6);
});

test("image-only topics have no paint, padding, title or underline and keep hit and connector geometry",()=>{
  const original=diagram(),deep={...original.topics.deep,text:"不可见的标题",appearance:{width:52},completed:true,
    image:{...photo,only:true,width:360}} as const;
  const map={...original,topics:{...original.topics,deep}};
  const frame=topicBox(map,"deep")!.box;
  near(frame.width,360);near(frame.height,202.5);
  const [group]=selectionScene(board(map),[map.id],new Set(),new Map([[map.id,new Set(["deep"])]]));
  assert.deepEqual(group.items.map(item=>item.kind),["image"]);
  assert.deepEqual(group.picks,[{shape:"rect",box:frame}]);
  assert.deepEqual(images(map)[0].box,frame);
  const port=[...portSurfaces(map)].find(p=>p.topicId==="deep")!;
  assert.equal(port.cornerRadius,0);assert(!port.underlined);
  for(const {point} of surfacePorts(port))near(point.y,center(frame).y);
  const paths=buildScene(board(map))[0].items.filter(item=>item.kind==="path");
  assert(paths.some(p=>p.points.at(-1)?.x===frame.at.x&&p.points.at(-1)?.y===center(frame).y));
});

test("oversized image-only roots stay centred, with rotated ports and corners matching the displayed bitmap",()=>{
  for(const layout of MIND_LAYOUTS){
    const base=diagram({image:photo},layout);
    const root={...base.topics.root,appearance:{width:52},image:{...photo,only:true as const,width:1600}};
    const pose={scale:1.2,rotation:Math.PI/4},map={...base,scale:1.5,boardTransform:pose,topics:{...base.topics,root}};
    const [image]=images(map),picture=topicContentBoxes(topicBox(map,"root")!,map.scale*pose.scale).picture!;
    near(picture.width,1600*map.scale*pose.scale);near(picture.width/picture.height,16/9);
    near(center(picture).x,map.origin.x);near(center(picture).y,map.origin.y);
    const edge=localToWorld({x:image.box.width,y:image.box.height/2},image.box);
    const port=pickPort(board(map),edge,1);
    assert.equal(port?.end.topicId,"root");assert.equal(port?.end.portId,"east");
    for(const x of [0,image.box.width])for(const y of [0,image.box.height]){
      const point=worldToLocal(localToWorld({x,y},image.box),picture);
      near(point.x,x);near(point.y,y);
    }
    const folded={...map,topics:{...map.topics,root:{...root,collapsed:true}}};
    assert.equal(images(folded).length,1);assert.equal(topicBox(folded,"branch"),undefined);
    assert.deepEqual(images(folded)[0].box,image.box);
  }
});

test("live picture hits follow rotating, scaled maps through expansion and ignore retiring rows",()=>{
  const base=diagram(),pose={rotation:.64,scale:1.37},map:MindMap & {scale:number}={...base,scale:1.4,boardTransform:pose,
    topics:{...base.topics,deep:{...base.topics.deep,image:photo}}};
  const closed={...map,topics:{...map.topics,branch:{...map.topics.branch,collapsed:true}}};
  const motion=new MindLayoutMotion();
  motion.transition(closed,map,0);
  motion.tick(.61*reflowDuration);
  const rows=motion.liveRows(map.id);
  assert(rows);
  const row=topicBox(map,"deep",rows)!,box=topicContentBoxes(row,map.scale*pose.scale).picture!;
  const [group]=buildScene(board(map),{objects:new Map(),topicLayouts:motion.layouts});
  const image=group.items.find(i=>i.kind==="image");
  assert(image?.kind==="image"&&box.width>0);
  near(image.box.at.x,box.at.x);near(image.box.at.y,box.at.y);
  near(image.box.width,box.width);near(image.box.height,box.height);near(image.box.rotation,box.rotation);
  assert.equal(topicAt(map,center(image.box),0,rows)?.topicId,"deep");
  motion.tick(reflowDuration);
  motion.transition(map,closed,reflowDuration);
  assert(!topicBox(closed,"deep",motion.liveRows(map.id)));
});

test("large map viewport and incremental task paints keep picture and caption spans in order",()=>{
  const base=diagram({image:photo}),ids=Array.from({length:75},(_,i)=>"s"+i);
  const map:MindMap={...base,topics:{...base.topics,root:{...base.topics.root,image:{...photo,only:true},childIds:["branch","other",...ids]},
    ...Object.fromEntries(ids.map(id=>[id,topic(id)]))}};
  const rows=layoutMap(map),[group]=buildScene(board(map));
  const ctx={save(){},restore(){},measureText:(s:string)=>({width:s.length*8,actualBoundingBoxLeft:s.length*4,
    actualBoundingBoxRight:s.length*4,actualBoundingBoxAscent:9,actualBoundingBoxDescent:3})};
  const view=new TopicViewport(ctx as unknown as CanvasRenderingContext2D),at=center(images(map)[1].box);
  let mode="";
  const visible=view.items(group,{min:at,max:{x:at.x+1,y:at.y+1}},work=>{mode=work.mode;});
  assert.equal(mode,"indexed");assert(visible.length<group.items.length);
  assert(visible.some(item=>item.kind==="image"));assert(visible.some(item=>item.kind==="nodeLabel"&&item.topicId==="branch"));
  const update=taskEdit(map,{...map,topics:{...map.topics,other:{...map.topics.other,completed:true}}})!;
  assert.equal(previousTaskLayout(layoutMap(update)),rows);
  assert.deepEqual(buildScene(board(update))[0].items,buildScene(board({...update,topics:{...update.topics}}))[0].items);
});

test("mind map SVG embeds each visible original once and rejects missing resources",async t=>{
  const ctx={save(){},restore(){},measureText:(s:string)=>({width:s.length*8})};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{fonts:{ready:Promise.resolve()},createElement:()=>({getContext:()=>ctx})}});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");});
  const base=diagram({image:photo,collapsed:true});
  const map={...base,topics:{...base.topics,other:{...base.topics.other,image:{...photo,only:true as const}},
    deep:{...base.topics.deep,image:{...photo,assetId:"hidden"}}}};
  const doc=board(map);
  const {bytes}=await renderMindMapExport(doc,map.id,"svg",id=>{
    assert.equal(id,photo.assetId);
    return {meta:doc.assets[id],bytes:Uint8Array.of(1,2,3)};
  });
  const svg=new TextDecoder().decode(bytes);
  assert.equal(svg.match(/data:image\/png;base64,AQID/g)?.length,1);
  assert.equal(svg.match(/<use href="#image-0"/g)?.length,2);
  assert(!svg.includes(">other</tspan>"));
  await assert.rejects(renderMindMapExport(doc,map.id,"svg",()=>undefined),/图片/);
});
