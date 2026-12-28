import {test} from "node:test";
import assert from "node:assert/strict";
import {EditorSession} from "../session/editor.ts";
import {resizeObject} from "../session/resize.ts";
import {FlowInput,type FlowMode} from "../features/flow-input.ts";
import {prototypeShapes} from "../features/prototype-catalog.ts";
import {insertPrototype,prototypeObject} from "../features/prototype-shapes.ts";
import {PathInput} from "../features/path-input.ts";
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
  assert(!flow.paletteOpen);editor.undo();assert(!editor.doc.objects[triangle.id]);editor.redo();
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

test("prototype tiles create native objects with independent paints and survive a project round trip",async()=>{
  const {editor}=fixture(),vault=new AssetVault();
  const presets=new Map(prototypeShapes.map(entry=>[entry.label,entry]));
  assert.equal(presets.size,48);
  const byName=(name:string)=>prototypeObject(presets.get(name)!,{at:{x:0,y:0},width:120,height:60},editor.creationStyles);
  editor.creationStyles={rect:{stroke:"#14785a",fill:"#ff6600",cornerRadius:32,strokeWidth:3,linePattern:"dashed"},
    connector:{stroke:"#123456",arrow:"both",routing:"curve",linePattern:"dotted"}};
  const normal=byName("实线矩形"),solid=byName("实心矩形"),empty=byName("空心矩形"),dashed=byName("虚线矩形");
  if(normal.kind!=="shape"||solid.kind!=="shape"||empty.kind!=="shape"||dashed.kind!=="shape")throw new Error("Expected rectangle shapes");
  assert.equal(empty.fill,"transparent");assert.equal(empty.cornerRadius,0);assert.equal(empty.linePattern,undefined);
  assert.equal(solid.fill,"#14785a");assert(solid.nodeStyle?.keepFill);
  assert(!normal.linePattern&&normal.fill!==solid.fill&&normal.fill!==empty.fill);
  assert.equal(dashed.linePattern,"dashed");assert.equal(dashed.strokeWidth,3);
  for(const entry of presets.values()){
    if(entry.mode==="polygon")continue;
    const before=editor.doc;
    assert(insertPrototype(editor,entry,{at:{x:12,y:-84},width:entry.width,height:entry.height}),entry.label);
    const item=editor.doc.objects[editor.selection!];
    if(item.kind==="connector"){
      assert.equal(item.routing,"straight");assert.equal(item.arrow,entry.arrow??"none");
      assert.equal(item.linePattern,entry.pattern);assert.equal(item.stroke,"#123456");
      assert(item.from.kind==="free"&&item.to.kind==="free");
    }else if(item.kind==="path"){
      assert(item.closed);assert.equal(item.vertices.length,entry.ellipse?4:entry.points!.length);
    }else{
      if(item.kind!=="shape")throw new Error(entry.label);
      assert.equal(item.label,"");
      assert.equal(item.linePattern,entry.paint==="dash"?"dashed":undefined);
    }
    editor.undo();assert.equal(editor.doc.order.length,before.order.length);
    editor.redo();assert.deepEqual(editor.doc.objects[item.id],item);
  }
  const opened=await readProjectInput(await encodeProjectArchive(editor.doc,vault));
  assert.deepEqual({...opened.document.objects},{...editor.doc.objects});
});

test("click-to-draw prototypes use the same geometry as a drop and do not reopen flow tools",()=>{
  const {editor,flow}=fixture();
  for(const entry of prototypeShapes){
    if(entry.mode==="polygon")continue;
    flow.setMode(entry.mode,entry);
    assert(!flow.paletteOpen);
    const start={x:200,y:200},end={x:80,y:130},before=editor.doc;
    assert(flow.down(1,"mouse",start));flow.move(1,end);assert.equal(editor.doc,before);
    assert(flow.up(1,end));assert(!flow.mode&&!flow.paletteOpen&&!flow.prototypeShape);
    const item=editor.doc.objects[editor.selection!];
    if(item.kind==="connector"){
      assert.equal(item.linePattern,entry.pattern);assert.equal(item.arrow,entry.arrow??"none");
      assert.deepEqual(item.from,{kind:"free",point:start});assert.deepEqual(item.to,{kind:"free",point:end});
    }else{
      const equal=entry.mode==="circle"||entry.square;
      const expected=prototypeObject(entry,{at:{x:80,y:equal?80:130},width:120,height:equal?120:70},editor.creationStyles);
      assert.deepEqual(item,{...expected,id:item.id},entry.label);
    }
  }
  flow.setMode("process");assert(flow.paletteOpen);
  assert(flow.down(1,"mouse",{x:60,y:60}));flow.up(1,{x:60,y:60});
  const step=editor.doc.objects[editor.selection!];
  assert(step.kind==="shape"&&step.label==="流程步骤"&&!step.linePattern);
});

test("free polygon requires three points, closes on Enter or first vertex and cancels without writing",()=>{
  const {editor}=fixture(),paths=new PathInput(editor);
  const tap=(x:number,y:number)=>{assert(paths.down(1,"touch",{x,y}));paths.up(1,{x,y});};
  const before=editor.doc;
  paths.startPolygon();tap(20,30);tap(80,50);assert(!paths.finish(false));assert.equal(editor.doc,before);
  paths.cancel();assert(!paths.polygon);assert.equal(editor.doc,before);
  paths.startPolygon({x:20,y:30});tap(80,50);tap(60,110);tap(35,55);
  paths.undoPolygonPoint();assert.equal(paths.points.length,3);tap(30,100);
  assert(paths.finish(false));assert(!paths.polygon);
  const first=editor.doc.objects[editor.selection!];
  assert(first.kind==="path"&&first.closed&&first.vertices.length===4);
  editor.undo();assert.deepEqual(editor.doc,before);
  paths.startPolygon();tap(20,30);tap(80,50);tap(60,110);tap(20,30);
  const second=editor.doc.objects[editor.selection!];
  assert(second.kind==="path"&&second.closed&&second.vertices.length===3&&!paths.mode);
  paths.start();tap(20,30);tap(80,50);assert(paths.finish(false));
  const open=editor.doc.objects[editor.selection!];
  assert(open.kind==="path"&&!open.closed);
});
