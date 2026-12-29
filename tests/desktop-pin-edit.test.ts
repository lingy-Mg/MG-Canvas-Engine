import {test} from "node:test";
import assert from "node:assert/strict";
import {pinBounds,pinDraft,pinDraw,pinMove,pinPoint,pinSize,pinTap,samePinScene} from "../app/desktop-pin-edit.ts";
import type {PinRequest,PinSample} from "../app/desktop-pin-types.ts";
import {assertDocument,isCard,type BoardDocument} from "../core/document.ts";
import {localToWorld,type Point} from "../core/geometry.ts";
import {newCard} from "../features/card-content.ts";
import {setFlowNodeLabel} from "../features/flow.ts";
import {AssetVault} from "../features/image-assets.ts";
import {MAX_INK_SAMPLES} from "../features/ink.ts";
import {parseTodos} from "../features/todo.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {buildScene} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {mixed} from "./fixtures/mixed.ts";

const point=(x:number,y:number)=>({x,y});
const region={x:-200,y:-100,width:800,height:600};
const camera={offset:point(123,-320),zoom:3.5};
const blank=():BoardDocument=>({schemaVersion:1,id:"desktop-pin",theme:"paper",assets:{},objects:{},order:[]});
const session=(doc=blank())=>new EditorSession(doc,camera);
const draft=(editor:EditorSession,at:Point)=>pinDraft(editor,new AssetVault(),buildScene(editor.doc),region,at,.75);
const sample=(x:number,y:number,pressure=.5,time=10):PinSample=>({x,y,pressure,time});
const draw=(editor:EditorSession,tool:Extract<PinRequest,{action:"draw"}>["tool"],samples:PinSample[])=>
  pinDraw(editor,buildScene(editor.doc),region,.75,{color:"#aa3344",baseWidth:4},{action:"draw",sequence:1,tool,samples,device:"pen"});

test("pin coordinates stay in the selected world rectangle and cap both device dimensions and total pixels",()=>{
  const r={x:-99.5,y:-200,width:20,height:400};
  assert.deepEqual(pinBounds(r),{min:point(-99.5,-200),max:point(-79.5,200)});
  assert.deepEqual(pinPoint(r,point(0,0)),pinBounds(r).min);
  assert.deepEqual(pinPoint(r,point(1,1)),pinBounds(r).max);
  assert.deepEqual(pinPoint(r,point(.25,.5)),point(-94.5,0));
  for(const p of [point(-.1,1),point(0,1.01),point(NaN,0),point(0,Infinity)])assert.throws(()=>pinPoint(r,p));
  assert.deepEqual(pinSize(region,400,500,4),{zoom:.5,scale:1,width:800,height:600});
  for(const [width,height] of [[1,1],[100000,1],[1,100000],[10000,5000]]){
    const size=pinSize({...region,width,height},8000,8000,3);
    assert(size.width>=1&&size.height>=1&&Math.max(size.width,size.height)<=2560);
    assert(size.width*size.height<=1_500_000);
  }
});

test("the owner's projection reuses off-region changes and reflects pin edits, undo and redo",()=>{
  const editor=session(mixed),index=new SceneProjection(editor.doc);
  editor.listen(change=>{if(change)index.update(editor.doc,change);});
  const area=pinBounds({x:-180,y:-40,width:100,height:40});
  const scene=()=>index.query(area);
  const before=scene();
  assert.deepEqual(before.map(g=>g.id),["shape-start"]);
  assert(!samePinScene(undefined,before));
  assert(setFlowNodeLabel(editor,"shape-choice","远处改动"));
  assert(samePinScene(before,scene()));
  assert(setFlowNodeLabel(editor,"shape-start","主窗口输入"));
  assert(!samePinScene(before,scene()));
  const edit=()=>pinDraft(editor,new AssetVault(),scene(),region,point(-140,-20),1);
  assert.equal(edit().text,"主窗口输入");
  const revision=editor.history.revision;
  edit().save("桌面输入");
  assert.equal(editor.history.revision,revision+1);
  assert.equal(edit().text,"桌面输入");
  editor.undo();assert.equal(edit().text,"主窗口输入");
  editor.redo();assert.equal(edit().text,"桌面输入");
  assert.deepEqual(editor.camera,camera);
});

test("new sticky notes, plain text and topic input edit native objects without replacing the board",()=>{
  const editor=session(),at=point(10,15);
  draft(editor,at).save("   ");
  assert.equal(editor.history.past.length,0);
  draft(editor,at).save("今日安排");
  const id=editor.doc.order[0],note=editor.doc.objects[id];
  assert(isCard(note)&&note.content.kind==="sticky");
  assert.deepEqual(note.at,at);
  draft(editor,point(28,31)).save("今日安排\n14:30 开会");
  const reopened=decodeProject(encodeProject(editor.doc,new AssetVault())).document.objects[id];
  assert(isCard(reopened));
  assert.equal(reopened.label,"今日安排\n14:30 开会");
  editor.undo();assert.deepEqual(editor.doc.objects[id],note);
  editor.undo();assert.equal(editor.doc.order.length,0);
  editor.open(mixed,true);
  const text=draft(editor,point(-160,170));
  assert.equal(text.text,"独立文字");
  text.save("第一行\r\n第二行");
  const plain=editor.doc.objects.note;
  assert(plain.kind==="text"&&plain.text==="第一行\n第二行"&&plain.height>=40);
  const topic=draft(editor,point(400,0));
  assert.equal(topic.text,"会议室系统");
  topic.save("预约系统");
  const map=editor.doc.objects["map-a"];
  assert(map.kind==="mindmap"&&map.topics["root-a"].text==="预约系统");
  assertDocument(editor.doc);
});

test("a pending edit cannot overwrite changes, a switched board, or a newly locked or hidden object",()=>{
  const editor=session(mixed),at=point(-140,-20),id="shape-start";
  const first=draft(editor,at);
  assert(setFlowNodeLabel(editor,id,"原板先提交"));
  assert.throws(()=>first.save("迟到的修改"));
  assert.equal(draft(editor,at).text,"原板先提交");
  const locked=draft(editor,at);
  assert(editor.setLayerLocks([id],true));
  assert.throws(()=>locked.save("锁定后"));
  assert.throws(()=>pinMove(editor,buildScene(editor.doc),at,point(-70,-10),1));
  assert(editor.setLayerLocks([id],false));
  const hidden=draft(editor,at);
  assert(editor.setLayerVisibility([id],false));
  assert.throws(()=>hidden.save("隐藏后"));
  assert(editor.setLayerVisibility([id],true));
  const switched=draft(editor,at),empty=draft(editor,point(50,500));
  editor.open(mixed,true);
  assert.throws(()=>switched.save("切换后"));
  assert.throws(()=>empty.save("切换后新建"));
  const pending=draft(editor,at);
  editor.down(1,"mouse",point(10,10),id,false);
  editor.move(1,point(40,40));
  assert(editor.busy);
  assert.throws(()=>pending.save("正在移动"));
  assert.throws(()=>draw(editor,"ink",[sample(.4,.8)]));
  editor.pointerCancelled(1);
  editor.setReadOnly(true);
  assert.throws(()=>draft(editor,at));
  assert.throws(()=>draw(editor,"ink",[sample(.5,.5)]));
  assert.equal(editor.history.past.length,0);
  assert.deepEqual(editor.doc,mixed);
});

test("rotated to-do checkboxes use projected rows, with protected and unrelated taps left unchanged",()=>{
  const editor=session();
  const card={...newCard("todo",point(5,10),"重复\n重复\n第三项"),rotation:.42};
  assert(editor.commitEdit({label:"创建清单",patches:[{op:"putObject",value:card}]},editor.generation));
  const scene=()=>buildScene(editor.doc);
  const checks=scene()[0].items.flatMap(p=>p.kind==="box"&&p.decoration?[p.box]:[]);
  assert.equal(checks.length,3);
  const second=checks[1],at=localToWorld(point(second.width/2,second.height/2),second);
  const label=()=>{
    const current=editor.doc.objects[card.id];
    assert(isCard(current));return current.label;
  };
  pinTap(editor,scene(),at,.5);
  assert.deepEqual(parseTodos(label()).map(row=>row.done),[false,true,false]);
  editor.undo();assert.equal(label(),card.label);
  const before=editor.history;
  pinTap(editor,scene(),localToWorld(point(80,20),card),2);
  assert.equal(editor.history,before);
  assert(editor.setLayerLocks([card.id],true));
  assert.throws(()=>pinTap(editor,scene(),at,1));
  assert(editor.setLayerLocks([card.id],false));
  assert(editor.commitEdit({label:"只读清单",patches:[{op:"putObject",value:{...card,
    content:{...card.content,readOnly:true}}}]},editor.generation));
  const locked=editor.history;
  pinTap(editor,scene(),at,1);
  assert.throws(()=>draft(editor,at));
  assert.equal(editor.history,locked);
});

test("moving a pinned group translates its internal route once, and refuses a locked member",()=>{
  const editor=session(mixed),from=point(-130,-20),to=point(-110,-10);
  editor.select("shape-start");editor.select("shape-choice",true);
  assert(editor.groupSelection());
  const before=editor.history,scene=buildScene(editor.doc);
  pinMove(editor,scene,from,from,1);
  assert.equal(editor.history,before);
  assert(editor.setLayerLocks(["shape-choice"],true));
  assert.throws(()=>pinMove(editor,scene,from,to,1));
  assert.equal(editor.history,before);
  assert(editor.setLayerLocks(["shape-choice"],false));
  pinMove(editor,scene,from,to,1);
  const a=editor.doc.objects["shape-start"],b=editor.doc.objects["shape-choice"],line=editor.doc.objects["link-main"];
  assert(a.kind==="shape"&&b.kind==="shape"&&line.kind==="connector");
  assert.deepEqual(a.at,point(-160,-30));
  assert.deepEqual(b.at,point(120,30));
  assert.deepEqual(line.waypoints,[point(20,-2),point(20,75)]);
  editor.undo();assert.deepEqual(editor.doc,before.doc);
});

test("pinned pressure ink commits once per stroke, and a single eraser gesture skips protected strokes",()=>{
  const editor=session(),stroke=(y:number)=>[sample(.1,y,.2),sample(.6,y,.9,30)];
  draw(editor,"ink",stroke(.2));
  draw(editor,"ink",stroke(.3));
  draw(editor,"ink",stroke(.4));
  const before=editor.history,[id]=editor.doc.order,ink=editor.doc.objects[id];
  assert.equal(before.past.length,3);
  assert(ink.kind==="ink");
  assert.deepEqual(ink.at,point(-120,20));
  assert.equal(ink.samples[0][2],.2);
  assert.equal(ink.samples.at(-1)![2],.9);
  assert(editor.setLayerLocks([id],true));
  draw(editor,"erase",[sample(.4,.1),sample(.4,.5)]);
  assert.deepEqual(editor.doc.order,[id]);
  editor.undo();assert.deepEqual(editor.doc,before.doc);
  editor.redo();assert.deepEqual(editor.doc.order,[id]);
  const history=editor.history;
  assert.throws(()=>draw(editor,"ink",[sample(.1,.1),sample(1.01,.3)]));
  assert.throws(()=>draw(editor,"ink",[]));
  assert.throws(()=>draw(editor,"ink",Array(MAX_INK_SAMPLES+1).fill(sample(.1,.2))));
  assert.equal(editor.history,history);
});

test("dragging in reverse creates a native rectangle or free line, while zero-length gestures do nothing",()=>{
  const editor=session(),a=sample(.8,.75),b=sample(.2,.25);
  for(const tool of ["rect","line"] as const){
    draw(editor,tool,[a,a]);
    assert.equal(editor.history.past.length,0);
    draw(editor,tool,[a,b]);
    const item=editor.doc.objects[editor.doc.order[0]];
    if(tool==="rect"){
      assert(item.kind==="shape"&&item.shape==="rect");
      assert.deepEqual(item.at,point(-40,50));
      assert.equal(item.width,480);assert.equal(item.height,300);
    }else{
      assert(item.kind==="connector"&&item.routing==="straight");
      assert.deepEqual(item.from,{kind:"free",point:point(440,350)});
      assert.deepEqual(item.to,{kind:"free",point:point(-40,50)});
    }
    assertDocument(editor.doc);editor.undo();
  }
});
