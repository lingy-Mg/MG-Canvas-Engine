import {test} from "node:test";
import assert from "node:assert/strict";
import type {BoardObject} from "../core/document.ts";
import {newCard} from "../features/card-content.ts";
import {captureStyle,readStyles,styleKey,styleKeys} from "../features/creation-styles.ts";
import {connectDroppedNode,createFlowNode,free,shapePreset} from "../features/flow.ts";
import {FlowInput} from "../features/flow-input.ts";
import {addDownstream} from "../features/flow-keyboard.ts";
import {createCalendar} from "../features/calendar.ts";
import {createGantt} from "../features/gantt-chart.ts";
import {createTable} from "../features/table.ts";
import {createSection} from "../features/sections.ts";
import {finishPath} from "../features/vector-path.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const origin={x:0,y:0},camera={offset:origin,zoom:1};
const saved=(...items:BoardObject[])=>readStyles(JSON.parse(JSON.stringify(Object.assign({},...items.map(item=>captureStyle(item))))));

test("a calendar or standalone chart does not become a creation style",()=>{
  for(const item of [createCalendar(origin),createGantt(origin)]){
    assert.equal(styleKey(item),undefined);
    assert.deepEqual(captureStyle(item),{});
  }
});

test("local creation styles separate cards, flow shapes and brushes without copying user data",()=>{
  const sticky=newCard("sticky",origin,"机密便签","#cde5fd"),plain=newCard("sticky",origin,"机密文字","transparent");
  const path={kind:"path",at:origin,id:"path",closed:false,vertices:[origin,{x:10,y:22}],stroke:"#123456",strokeWidth:2} as const;
  const pen={kind:"ink",id:"pen",at:origin,brushVersion:1,color:"#654321",baseWidth:12,samples:[[0,0,.5]]} as const;
  const styles=saved(sticky,{...plain,content:{...plain.content,fontWeight:700}},newCard("markdown",origin,"# 源文"),
    mixed.objects["shape-start"],mixed.objects["shape-choice"],shapePreset("triangle",origin),
    mixed.objects["link-main"],{...mixed.objects.picture,shadow:false},{...mixed.objects["map-a"],skin:"square",spacing:22},
    createSection({at:origin,width:400,height:300}),createTable(origin),path,{...path,closed:true,fill:"#654321"},
    pen,{...pen,brushVersion:2,baseWidth:24},...([4,5,6,7] as const).map(brushVersion=>({...pen,brushVersion,baseWidth:brushVersion})));
  assert.deepEqual(Object.keys(styles).sort(),[...styleKeys].sort());
  assert.equal(styles.sticky?.fill,"#cde5fd");
  assert.equal(styles.text?.content.fontWeight,700);
  assert.equal(styles.rect?.fill,mixed.objects["shape-start"].fill);
  assert.equal(styles.diamond?.fill,mixed.objects["shape-choice"].fill);
  assert.deepEqual(styles.image,{shadow:false});
  assert.deepEqual(styles.mindmap,{skin:"square",spacing:22});
  assert.equal(styles.pen?.baseWidth,12);assert.equal(styles.highlighter?.baseWidth,24);
  assert.deepEqual([styles.pencil,styles.fountain,styles.brush,styles.marker].map(style=>style?.baseWidth),[4,5,6,7]);
  assert.doesNotMatch(JSON.stringify(styles),/机密|源文|提交预约|objectId|childIds|assetId|samples|vertices|"at"|"width"|"height"|"id"|waypoints/);
  assert.equal(styleKey(mixed.objects.note),"text");
  assert.deepEqual(captureStyle({...createTable(origin),style:{align:"center"},cells:[[{text:"正文",style:{fontSize:32}}]]},{row:0,col:0}),
    {table:{align:"center",fontSize:32}});
});

test("invalid or foreign fields in one local style cannot override identity or poison another tool",()=>{
  const source=saved(mixed.objects["shape-start"],mixed.objects["link-main"],newCard("sticky",origin));
  assert.deepEqual(readStyles({rect:{...source.rect,id:"reused"},triangle:{...source.rect,nodeStyle:{label:"oops"}},
    sticky:{...source.sticky,content:{kind:"sticky",fontSize:-2}},text:source.sticky,table:{fontSize:500},
    connector:{...source.connector,from:free(origin)},section:{color:"violet"},mindmap:{scale:0},unknown:1}),
  {section:{color:"violet"}});
  assert.deepEqual(readStyles(null),{});
  assert.deepEqual(readStyles([]),{});
});

test("new tool objects in another board use saved paint while explicit tools, undo and originals are preserved",()=>{
  const e=new EditorSession(mixed,camera);
  const paint={...mixed.objects["shape-start"],fill:"#112233",strokeWidth:7,nodeStyle:{align:"left" as const}};
  const line={...mixed.objects["link-main"],arrow:"start" as const,linePattern:"dashed" as const,labelFontSize:24,strokeWidth:4};
  e.creationStyles=saved(paint,line,{kind:"path",at:origin,id:"wire",closed:false,vertices:[origin,{x:10,y:22}],stroke:"#123456",strokeWidth:3});
  e.open({...mixed,id:"other"},true);
  const before=e.doc,node=createFlowNode(e,"process",origin)!;
  assert.equal(node.fill,paint.fill);assert.equal(node.strokeWidth,7);assert.equal(node.nodeStyle?.align,"left");
  assert.notEqual(node.label,paint.label);assert.notEqual(node.width,paint.width);
  assert.deepEqual(e.doc.objects["shape-start"],mixed.objects["shape-start"]);
  e.undo();assert.deepEqual(e.doc,before);
  const linked=connectDroppedNode(e,free({x:600,y:0}),{x:900,y:0},"process")!;
  assert.equal(linked.linePattern,"dashed");assert.equal(linked.arrow,"start");
  assert(linked.to.kind==="anchor");
  const target=e.doc.objects[linked.to.objectId];
  assert(target.kind==="shape"&&target.fill===paint.fill);
  e.undo();assert.deepEqual(e.doc,before);
  const child=addDownstream(e,mixed.objects["shape-start"],()=>false)!;
  assert.equal(child.arrow,"end");assert.equal(child.strokeWidth,4);assert.equal(child.linePattern,"dashed");
  assert.equal(child.routing,line.routing);assert.equal(child.label,"");
  e.undo();assert.deepEqual(e.doc,before);
  const flow=new FlowInput(e,()=>undefined);
  flow.setMode("line");
  flow.down(1,"mouse",{x:700,y:600});flow.up(1,{x:900,y:600});
  const wire=e.doc.objects[e.selection!];
  assert(wire.kind==="connector");
  assert.equal(wire.arrow,"none");assert.equal(wire.linePattern,"dashed");
  assert.equal(wire.labelFontSize,24);assert.equal(wire.strokeWidth,4);
  assert.deepEqual(wire.waypoints,[]);
  assert(finishPath(e,e.generation,[origin,{x:20,y:30}],false));
  const path=e.doc.objects[e.selection!];
  assert(path.kind==="path"&&path.stroke==="#123456"&&path.strokeWidth===3);
});
