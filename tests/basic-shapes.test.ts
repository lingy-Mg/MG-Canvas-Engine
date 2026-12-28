import {test} from "node:test";
import assert from "node:assert/strict";
import {EditorSession} from "../session/editor.ts";
import {resizeObject} from "../session/resize.ts";
import {FlowInput,type FlowMode} from "../features/flow-input.ts";
import {createFlowNode} from "../features/flow.ts";
import {captureStyle,readStyles} from "../features/creation-styles.ts";
import {commonOutline,planOutline} from "../features/selection-appearance.ts";
import {insertWireframe,wireframes} from "../features/wireframes.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {buildScene,hitTest,marqueeHit} from "../scene/board.ts";
import {renderSceneSvg} from "../renderers/mindmap-svg.ts";

function fixture(){
  const editor=new EditorSession({id:"basic",schemaVersion:1,theme:"paper",objects:{},assets:{},order:[]},
    {zoom:1,offset:{x:0,y:0}});
  const flow=new FlowInput(editor,point=>hitTest(buildScene(editor.doc),point,0));
  function draw(mode:FlowMode,start={x:200,y:200},end={x:80,y:140}){
    const before=editor.doc;
    flow.setMode(mode);
    assert(flow.down(1,"touch",start));flow.move(1,end,true);
    assert.equal(editor.doc,before);
    assert(flow.up(1,end));assert.equal(flow.mode,undefined);
    return editor.doc.objects[editor.selection!];
  }
  return {editor,flow,draw};
}

test("blank shapes size from either corner, retain round ends and leave empty corners selectable",()=>{
  const {editor,flow,draw}=fixture();
  const base=draw("rectangle",{x:40,y:40},{x:240,y:240});
  assert(base.kind==="shape"&&base.cornerRadius===0&&base.label===""&&base.fill==="transparent");
  const circle=draw("circle");
  assert(circle.kind==="shape");
  assert.deepEqual([circle.at,circle.width,circle.height,circle.cornerRadius],[{x:80,y:80},120,120,60]);
  const scene=buildScene(editor.doc);
  assert.equal(hitTest(scene,{x:82,y:82},0),base.id);
  assert.equal(hitTest(scene,{x:140,y:140},0),circle.id);
  assert.deepEqual(marqueeHit(scene,{min:{x:81,y:81},max:{x:89,y:89}}),[base.id]);
  assert.deepEqual(marqueeHit(scene,{min:{x:138,y:138},max:{x:142,y:142}}),[base.id,circle.id]);
  const larger=resizeObject(circle,"se",{x:80,y:80},true);
  assert(larger?.kind==="shape"&&larger.cornerRadius===100);
  flow.togglePattern();
  const pill=draw("capsule",{x:100,y:80},{x:150,y:280});
  assert(pill.kind==="shape"&&pill.cornerRadius===25&&pill.linePattern==="dashed");
  const triangle=draw("triangle");
  assert(triangle.kind==="shape"&&triangle.shape==="triangle"&&triangle.fill==="transparent"&&!triangle.label);
  assert(flow.paletteOpen);editor.undo();assert(!editor.doc.objects[triangle.id]);editor.redo();
  assert.deepEqual(editor.doc.objects[triangle.id],triangle);
  assert.equal(readStyles(JSON.parse(JSON.stringify(captureStyle(pill)))).rect?.linePattern,"dashed");
});

test("direct line tools ignore snapping and saved arrows, including two taps and cancel",()=>{
  const {editor,flow,draw}=fixture(),start={x:0,y:0},end={x:240,y:0};
  editor.creationStyles={connector:{stroke:"#123456",strokeWidth:3,routing:"curve",arrow:"both",linePattern:"dotted"}};
  createFlowNode(editor,"process",start);createFlowNode(editor,"process",end);
  const line=draw("solid",start,end);
  assert(line.kind==="connector"&&line.routing==="straight"&&line.arrow==="none"&&!line.linePattern);
  assert.equal(line.stroke,"#123456");assert.equal(line.from.kind,"free");assert.equal(line.to.kind,"free");
  flow.setMode("dashed");const before=editor.doc;
  const tap=(at:typeof start)=>{assert(flow.down(2,"touch",at));assert(flow.up(2,at));};
  tap(start);flow.cancel();assert.equal(editor.doc,before);
  tap(start);tap(end);
  const dashed=editor.doc.objects[editor.selection!];
  assert(dashed.kind==="connector"&&dashed.linePattern==="dashed"&&dashed.routing==="straight"&&dashed.arrow==="none");
  assert(dashed.from.kind==="free"&&dashed.to.kind==="free");
  flow.setMode("connect");assert.equal(flow.options.arrow,"both");assert.equal(flow.options.linePattern,"dotted");
});

test("batch outlines survive undo, SVG, both JSON encodings and native archives",async t=>{
  const ctx={save(){},restore(){},measureText:(text:string)=>({width:text.length*8})};
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>ctx})}});
  t.after(()=>{Reflect.deleteProperty(globalThis,"document");});
  const {editor,draw}=fixture(),vault=new AssetVault();
  draw("circle");draw("triangle");draw("decision");draw("solid");
  assert(insertWireframe(editor,wireframes[0],{x:400,y:20},"frame"));
  const before=editor.doc,ids=before.order;
  assert.equal(commonOutline(before,ids),"solid");
  const edits=planOutline(before,ids,"dashed")!;
  const outlines=ids.filter(id=>before.objects[id].kind!=="text");
  assert.deepEqual([...edits.keys()],outlines);
  assert(editor.commitEdit({label:"修改线型",patches:Array.from(edits.values(),value=>({op:"putObject" as const,value}))},editor.generation));
  const doc=editor.doc;
  assert.equal(commonOutline(doc,ids),"dashed");
  const svg=renderSceneSvg(buildScene(doc),"basic",0,0,1500,1000);
  assert.equal(svg.match(/stroke-dasharray=/g)?.length,outlines.length);
  for(const encoding of ["legacy","editable"] as const){
    const json=encodeProject(doc,vault,{},encoding);
    assert.deepEqual({...decodeProject(json).document.objects},{...doc.objects});
    if(encoding==="legacy"){
      const data=JSON.parse(json);
      assert(!("linePattern" in data.document.objects[ids[0]]));
      data.outlinePatterns[ids[0]]="dotted";
      assert.throws(()=>decodeProject(JSON.stringify(data)));
    }
  }
  const opened=await readProjectInput(await encodeProjectArchive(doc,vault));
  assert.deepEqual({...opened.document.objects},{...doc.objects});
  const solid=planOutline(doc,ids,"solid")!;
  assert.deepEqual([...solid.keys()],outlines);
  for(const item of solid.values())assert(!("linePattern" in item));
  editor.undo();assert.deepEqual(editor.doc,before);
});
