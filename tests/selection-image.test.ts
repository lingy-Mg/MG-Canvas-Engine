import assert from "node:assert/strict";
import {test} from "node:test";
import {demo} from "../app/demo.ts";
import {boardPngFrame} from "../app/png-render.ts";
import {clipboardPngFrame,selectionSvg} from "../app/selection-image.ts";
import {newCard} from "../features/card-content.ts";
import {createTable} from "../features/table.ts";
import {buildScene,groupBounds} from "../scene/board.ts";
import {selectionScene} from "../scene/selection.ts";
import type {DrawGroup} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";

test("automatic clipboard bitmaps fit the pixel budget and leave vector and export frames unchanged",()=>{
  const small=boardPngFrame({min:{x:0,y:0},max:{x:800,y:200}},1);
  assert.equal(clipboardPngFrame(small),small);
  for(const [x,y] of [[1e7,1],[1,1e7],[9999,6999],[5000,5000]]){
    const original=boardPngFrame({min:{x:-100,y:-200},max:{x,y}},1);
    const frame=clipboardPngFrame(original);
    assert.ok(frame.width>0&&frame.height>0&&Math.max(frame.width,frame.height)<=4096);
    assert.ok(frame.width*frame.height<=4194304);
    assert.equal(frame.offset.x,original.offset.x*frame.scale);
    assert.equal(frame.offset.y,original.offset.y*frame.scale);
    assert.equal(original.scale,1);
  }
});

test("selection images retain stacking and bound connector geometry without adding the endpoints",()=>{
  const scene=selectionScene(demo,["flow-arrow","mind-heading","flow-source"],new Set(["mind-heading"]),new Map());
  assert.deepEqual(scene.map(g=>g.id),["flow-source","flow-arrow"]);
  const arrow=buildScene(demo).find(g=>g.id==="flow-arrow");
  assert.deepEqual(scene[1],arrow);
  const projection=new SceneProjection(demo);
  const projected=selectionScene(demo,["flow-arrow","mind-heading","flow-source"],new Set(["mind-heading"]),new Map(),projection);
  assert.deepEqual(projected,scene);
  assert.equal(projected[1],projection.group("flow-arrow"));
  assert.deepEqual(selectionScene(demo,["flow-source"],new Set(["flow-source"]),new Map()),[]);
  assert.deepEqual(selectionScene(demo,[],new Set(),new Map()),[]);
});

test("partial topics stay in place with their internal branches and without unrelated neighbors",()=>{
  const id="mind-room";
  const [full]=buildScene(demo,undefined,[id]);
  const subset=(topics:string[])=>selectionScene(demo,[id],new Set(),new Map([[id,new Set(topics)]]));
  const [partial]=subset(["root-a","child-a"]);
  const labels=(group:DrawGroup)=>group.items.filter(item=>item.kind==="nodeLabel");
  assert.deepEqual(labels(partial),labels(full).filter(item=>item.topicId!=="child-b"));
  assert.equal(partial.items.filter(item=>item.kind==="path").length,1);
  const [only]=subset(["child-a"]);
  assert.deepEqual(labels(only),labels(full).filter(item=>item.topicId==="child-a"));
  assert.equal(only.items.some(item=>item.kind==="path"),false);
  assert.ok(only.bounds.min.x>full.bounds.min.x);
  assert.deepEqual(subset(["missing"]),[]);
  assert.deepEqual(subset(["root-a","child-a","child-b"])[0].items,full.items);
});

test("SVG exports actual scene vectors, escaped text, handwriting and only referenced image data",t=>{
  const original=Object.getOwnPropertyDescriptor(globalThis,"document");
  const context={save(){},restore(){},measureText:(s:string)=>({width:s.length*8})};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>context})}});
  t.after(()=>{if(original)Object.defineProperty(globalThis,"document",original);else Reflect.deleteProperty(globalThis,"document");});
  const card=newCard("sticky",{x:40,y:72},"a<&b"),table=createTable({x:0,y:400});
  const doc={...demo,order:[...demo.order,card.id,table.id],objects:{...demo.objects,[card.id]:card,[table.id]:table}};
  const box={at:{x:0,y:0},width:32,height:32,rotation:Math.PI/2};
  const picture={kind:"image",box,assetId:"photo"} as const;
  const extra:DrawGroup={id:"ink",picks:[],bounds:{min:box.at,max:{x:32,y:32}},items:[
    picture,picture,{kind:"ink",points:[{x:0,y:0,radius:1},{x:2,y:8,radius:2}],color:"#123456",highlighter:true},
    {kind:"box",box,shape:"rect",radius:0,fill:"url(https://example.invalid/color)",stroke:"transparent"},
  ]};
  const scene=[...selectionScene(doc,doc.order,new Set(["mind-room"]),new Map()),extra];
  const frame=boardPngFrame(groupBounds(scene),1);
  let reads=0;
  const svg=selectionSvg(scene,"<导出>",frame,id=>{
    reads++;assert.equal(id,"photo");
    return {meta:{id,mime:"image/png",pixelWidth:1,pixelHeight:1},bytes:Uint8Array.of(1,2,3)};
  });
  assert.equal(reads,1);
  assert.ok(svg.includes(`width="${frame.width}" height="${frame.height}"`));
  assert.match(svg,/&lt;导出&gt;/);
  assert.match(svg.replace(/<[^>]+>/g,""),/a&lt;&amp;b/);
  assert.match(svg,/提交预约/);
  assert.doesNotMatch(svg,/门禁控制/);
  assert.doesNotMatch(svg,/example\.invalid/);
  assert.match(svg,/<polyline /);
  assert.equal(svg.match(/<polygon /g)?.length,2);
  assert.match(svg,/data:image\/png;base64,AQID/);
  assert.match(svg,/rotate\(90 /);
  assert.match(svg,/opacity="0.4"/);
  assert.match(svg,/<clipPath /);
  assert.throws(()=>selectionSvg(scene,"",frame,()=>undefined),/原始数据/);
});
