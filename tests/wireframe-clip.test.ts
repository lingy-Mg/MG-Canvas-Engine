import {test} from "node:test";
import assert from "node:assert/strict";
import type {BoardDocument,BoardObject} from "../core/document.ts";
import {diffDocuments} from "../core/history.ts";
import {EditorSession} from "../session/editor.ts";
import {createFlowNode} from "../features/flow.ts";
import {insertWireframe,resizeWireframe,wireframeInfo,wireframes} from "../features/wireframes.ts";
import {buildScene,groupBounds,hitTest,marqueeHit} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {selectionScene} from "../scene/selection.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {renderSceneSvg} from "../renderers/mindmap-svg.ts";
import {widgetClip} from "../app/wireframe-clip.ts";
import {renderBoardHtml} from "../app/html-export.ts";

const p=(x:number,y:number)=>({x,y});
function sample(){
  const editor=new EditorSession({id:"clip",schemaVersion:1,theme:"paper",objects:{},assets:{},order:[]},
    {zoom:1,offset:p(0,0)});
  const node=createFlowNode(editor,"process",p(680,80),{at:p(600,20),width:160,height:120,rotation:0})!;
  assert(insertWireframe(editor,wireframes[0],p(0,0),"浏览器"));
  const before=editor.doc,frame=wireframeInfo(before,editor.selectedGroup)!;
  const outline={...frame.outline,wireframe:{contents:[node.id],clip:true as const}};
  const doc:BoardDocument={...before,objects:{...before.objects,[outline.id]:outline}};
  return {before,doc,node,frame:wireframeInfo(doc,frame.group)!};
}

test("wireframes clip paint and hits below the header without changing original geometry",()=>{
  const {before,doc,node,frame}=sample(),scene=buildScene(doc,undefined,[node.id]);
  assert.deepEqual(scene[0].bounds,buildScene(before,undefined,[node.id])[0].bounds);
  assert.deepEqual(scene[0].clip,frame.content);
  assert.equal(hitTest(scene,p(660,90),1),node.id);
  assert.equal(hitTest(scene,p(660,40),1),undefined);
  assert.equal(hitTest(scene,p(730,90),20),undefined);
  assert.deepEqual(marqueeHit(scene,{min:p(724,65),max:p(740,95)}),[]);
  const visible=groupBounds(scene)!;
  assert.equal(visible.min.y,54);
  assert.equal(visible.max.x,720);
  assert.deepEqual(marqueeHit(scene,visible,undefined,"contain"),[node.id]);
  const selected=selectionScene(doc,frame.ids,new Set(),new Map());
  assert.deepEqual(selected.find(g=>g.id===node.id)?.clip,frame.content);
  assert(!selectionScene(doc,frame.ids,new Set([node.id]),new Map()).some(g=>g.id===node.id));
});

test("frame changes, preview resizing and a separate drag invalidate only the temporary mask",()=>{
  const {before,doc,node,frame}=sample(),index=new SceneProjection(before);
  index.update(doc,diffDocuments(before,doc));
  assert.deepEqual(index.group(node.id)?.clip,frame.content);
  const drag=index.overlay({objects:new Map([[node.id,{...node,at:p(710,20)}]])});
  assert.equal(index.group(node.id,drag)?.clip,undefined);
  const moved=new Map<string,BoardObject>();
  for(const part of [...frame.parts,node]){
    if(!("at" in part))throw new Error(part.kind);
    moved.set(part.id,{...part,at:p(part.at.x+120,part.at.y-20)});
  }
  const together=index.overlay({objects:moved});
  assert.deepEqual(index.group(node.id,together)?.clip?.at,p(120,34));
  assert.equal(groupBounds([index.group(node.id,together)!])?.max.x,840);
  const objects=resizeWireframe(frame,480,400)!;
  const patch=index.overlay({objects});
  assert.equal(index.group(node.id,patch)?.clip?.width,480);
  assert.equal(groupBounds([index.group(node.id,patch)!]),undefined);
  assert.equal(index.group(node.id)?.clip?.width,720);
  const resized={...doc,objects:{...doc.objects,...Object.fromEntries(objects)}};
  index.update(resized,diffDocuments(doc,resized));
  assert.equal(index.group(node.id)?.clip?.width,480);
  index.update(before,diffDocuments(resized,before));
  assert.equal(index.group(node.id)?.clip,undefined);
  assert.equal(hitTest([index.group(node.id)!],p(730,90),1),node.id);
});

test("canvas, SVG, read-only HTML and DOM use the same world-space clip, including rotation",async t=>{
  const {doc,node,frame}=sample(),scene=buildScene(doc,undefined,[node.id]);
  const rects:number[][]=[];
  let depth=0,masked=false;
  const methods={save(){depth++;},restore(){depth--;},rect(...args:number[]){rects.push(args);},
    measureText:(text:string)=>({width:text.length*8}),
    clip(){masked=depth>0&&rects.length>0;}};
  const ctx=new Proxy(methods,{get:(target,key)=>Reflect.get(target,key)??(()=>{})});
  const view=new CanvasView({getContext:()=>ctx} as unknown as HTMLCanvasElement,{background:"none"});
  view.size(800,550,1);view.draw(scene,{zoom:1,offset:p(0,0)},[]);
  assert(masked);assert.equal(depth,0);
  assert.deepEqual(rects[0],[0,54,720,426]);
  assert.equal(widgetClip(frame.content,p(600,20)),"polygon(-600px 34px,120px 34px,120px 460px,-600px 460px)");
  const clip={at:p(620,60),width:100,height:40,rotation:Math.PI/2};
  const rotated=[{...scene[0],clip}];
  assert.equal(hitTest(rotated,p(630,80),1),undefined);
  assert.equal(hitTest(rotated,p(670,40),1),node.id);
  globalThis.document={createElement:()=>({getContext:()=>ctx})} as unknown as Document;
  Reflect.set(globalThis,"__BOARD_HTML_TEMPLATE__","<!-- mgcanvas-viewer-data -->");
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");Reflect.deleteProperty(globalThis,"__BOARD_HTML_TEMPLATE__");});
  const svg=renderSceneSvg(rotated,"Frame",0,0,800,550);
  assert.match(svg,/<clipPath id="frame-clip-\d+"><rect [^>]*transform="rotate\(90 670 80\)"/);
  assert.match(svg,/<g clip-path="url\(#frame-clip-\d+\)">/);
  const html=renderBoardHtml(rotated,()=>undefined,"Frame","light");
  assert.deepEqual(JSON.parse(await html.text()).scene[0].clip,clip);
});
