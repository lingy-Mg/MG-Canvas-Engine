import {test} from "node:test";
import assert from "node:assert/strict";
import {contentVersion,resolveEndpoint,validateDocument} from "../core/document.ts";
import type {BoardDocument,BoardObject,Endpoint,MindMap,ShapeObject} from "../core/document.ts";
import {gridPoint,localToWorld,PORT_IDS,screenToWorld,worldToScreen} from "../core/geometry.ts";
import type {Point,PortId} from "../core/geometry.ts";
import {newCard} from "../features/card-content.ts";
import {FlowInput} from "../features/flow-input.ts";
import {directionalTarget,endpointTarget} from "../features/flow-target.ts";
import {addWaypoint,connectFlow,deleteBoardSelection,free,newConnector,shapePorts,shapePreset} from "../features/flow.ts";
import {pickPort,resolveFlowEndpoint} from "../features/flow-ports.ts";
import {captureClipboard,decodeClipboard,encodeClipboard,pasteClipboard,prepareClipboardCut} from "../features/clipboard.ts";
import {createTable} from "../features/table.ts";
import {createSection} from "../features/sections.ts";
import {createText} from "../features/standalone.ts";
import {objectTarget} from "../features/object-snap.ts";
import {deleteTopic,foldTopic,setTopicAppearance} from "../features/mindmap.ts";
import {layoutMap,topicBox} from "../features/mindmap-layout.ts";
import {AssetVault} from "../features/image-assets.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {encodeProjectArchive,readProjectInput} from "../platform/project-archive.ts";
import {encodeBoardMarkdown} from "../platform/board-markdown.ts";
import {buildScene,hitTest} from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {EditorSession} from "../session/editor.ts";
import {mindViewportBoard} from "./fixtures/mind-viewport.ts";

const p=(x:number,y:number)=>({x,y});
const anchor=(objectId:string,portId:PortId)=>({kind:"anchor",objectId,portId} as const);
const topicAnchor=(topicId:string,portId:"east"|"west")=>({...anchor("map",portId),topicId});
function box(id:string,x:number,y:number,width=100,height=64):ShapeObject{
  return {...shapePreset("process",p(0,0),id),at:p(x,y),width,height,cornerRadius:0};
}
function setup(items:readonly BoardObject[],zoom=1,assets:BoardDocument["assets"]={}){
  const doc:BoardDocument={schemaVersion:contentVersion(items),id:"nearby",theme:"paper",order:items.map(n=>n.id),
    objects:Object.fromEntries(items.map(n=>[n.id,n])),assets};
  const editor=new EditorSession(doc,{offset:p(11,27),zoom}),scene=new SceneProjection(editor.doc);
  const flow=new FlowInput(editor,screen=>hitTest(buildScene(editor.doc),screenToWorld(screen,editor.camera),3/zoom),
    rect=>{scene.update(editor.doc);return scene.query(rect).map(g=>g.id);});
  const pos=(point:Point)=>worldToScreen(point,editor.camera);
  const point=(end:Endpoint)=>resolveFlowEndpoint(editor.doc,end)!;
  const line=(id=editor.selection!)=>{const obj=editor.doc.objects[id];assert(obj?.kind==="connector");return obj;};
  return {editor,flow,pos,point,line};
}
function active(flow:FlowInput){return flow.decor().markers.filter(mark=>mark.kind==="input"&&mark.active).map(mark=>mark.point);}
const relative=(objectId:string,x:number,y:number)=>({kind:"anchor",objectId,relative:p(x,y)} as const);
const along=(objectId:string,fraction:number)=>({kind:"anchor",objectId,along:fraction} as const);
const close=(a:Point,b:Point)=>assert(Math.hypot(a.x-b.x,a.y-b.y)<1e-7,JSON.stringify({a,b}));

test("hovering, selecting and pressing card edge centers never exposes or activates a port",()=>{
  for(const kind of ["sticky","markdown"] as const)for(const type of ["mouse","touch"]){
    const card={...newCard(kind,p(30,50),"记录"),width:200,height:140};
    const {editor,flow,pos,point,line}=setup([card]);
    for(const portId of PORT_IDS){
      const world=point(anchor(card.id,portId)),screen=pos(world);
      assert.equal(pickPort(editor.doc,world,17),undefined);
      flow.move(1,screen,type==="touch");
      assert.deepEqual(flow.decor().markers,[]);
      assert(!flow.down(1,type,screen));
      editor.select(card.id);
      assert.deepEqual(flow.decor().markers,[]);
      assert(!flow.down(1,type,screen));
      editor.select();
    }
    const start=pos(point(anchor(card.id,"east")));
    flow.setMode("connect");flow.move(2,start);
    assert.deepEqual(flow.decor().markers,[]);
    assert(flow.down(2,type,start));assert(flow.up(2,pos(p(380,120))));
    assert.deepEqual(line().from,relative(card.id,1,.5));
  }
});

test("arrows bind both arbitrary card interiors and off-center borders through drag preview, undo, paste and reopen",async()=>{
  const note={...newCard("sticky",p(0,0),"便签"),width:160,height:120};
  const doc={...newCard("markdown",p(300,0),"# 说明"),width:240,height:160};
  const {editor,flow,pos,point,line}=setup([note,doc],2);
  flow.setMode("arrow");
  const a=pos(p(60,80)),b=pos(p(298,36));
  flow.move(1,a);assert.deepEqual(flow.decor().markers,[]);
  assert(flow.down(1,"mouse",a));flow.move(1,b);
  assert.deepEqual(flow.decor().draft,[p(60,80),p(300,36)]);
  assert.deepEqual(flow.decor().markers,[]);
  assert(flow.up(1,b));assert(!flow.drop);
  const edge=line(),connected=editor.doc;
  assert.deepEqual(edge.from,relative(note.id,60/160,80/120));
  assert.deepEqual(edge.to,relative(doc.id,0,36/160));
  assert.equal(edge.autoPorts,undefined);assert.equal(edge.routing,"straight");
  const projection=new SceneProjection(editor.doc);
  editor.listen(change=>projection.update(editor.doc,change));
  flow.setMode();editor.select(doc.id);
  editor.down(2,"mouse",pos(p(400,100)),doc.id,false);editor.move(2,pos(p(356,197)));
  const preview=projection.overlay(editor.preview).get(edge.id)?.items[0];assert(preview?.kind==="path");
  assert.deepEqual(preview.points,[p(60,80),p(256,133)]);assert.equal(editor.doc,connected);
  editor.up(2,pos(p(356,197)));
  assert.deepEqual(projection.group(edge.id)?.items[0],preview);
  assert.equal(line(edge.id),edge);assert.deepEqual(point(edge.to),p(256,133));
  assert.equal(editor.history.past.length,2);editor.undo();assert.equal(editor.doc,connected);editor.redo();
  const vault=new AssetVault();
  for(const file of [encodeProject(editor.doc,vault,{},"legacy"),encodeProject(editor.doc,vault,{},"editable"),await encodeProjectArchive(editor.doc,vault)]){
    const reopened=(await readProjectInput(file)).document;
    assert.deepEqual(reopened.objects[edge.id],edge);assert.deepEqual(resolveFlowEndpoint(reopened,edge.to),p(256,133));
  }
  const clip=decodeClipboard(encodeClipboard(captureClipboard(editor.doc,[doc.id,edge.id],vault)!))!;
  assert(pasteClipboard(editor,vault,clip,{delta:p(10,22)}));
  const copied=line(editor.selectedIds.find(id=>editor.doc.objects[id].kind==="connector"));
  assert.deepEqual(copied.from,free(p(70,102)));assert.deepEqual(point(copied.to),p(266,155));
  assert(copied.to.kind==="anchor"&&copied.to.objectId!==doc.id);
  editor.select(note.id);assert(deleteBoardSelection(editor));
  assert(!editor.doc.objects[edge.id]);assert.deepEqual(line(copied.id),copied);
  editor.undo();assert.deepEqual(line(edge.id),edge);
  editor.deleteConnectedLines=false;
  editor.select(note.id);assert(deleteBoardSelection(editor));assert.deepEqual(line(edge.id).from,free(p(60,80)));
  assert.deepEqual(line(edge.id).to,edge.to);
  editor.undo();assert.deepEqual(line(edge.id),edge);
});

test("image, attachment, table and text follow their rotated local coordinates and visibility",()=>{
  const image={kind:"image",id:"photo",at:p(80,90),rotation:Math.PI/4,width:240,height:128,assetId:"png"} as const;
  const file={kind:"attachment",id:"file",name:"文件",at:p(0,0),rotation:0,width:260,height:80,assetId:"bin"} as const;
  const assets={png:{id:"png",mime:"image/png",pixelWidth:8,pixelHeight:5},bin:{id:"bin",mime:"application/octet-stream",byteLength:12}} as const;
  const text={...createText(p(42,9)),text:"文字",heightMode:"fixed",height:100,rotation:-.7} as const;
  for(const item of [image,file,text,createTable(p(0,0))]){
    const {editor,pos,point,flow,line}=setup([item],1.5,assets);
    const at=(x:number,y:number)=>localToWorld(p(x,y),item),start=p(-320,50),edge=at(item.width,25);
    flow.setMode("connect");assert(flow.down(1,"mouse",pos(start)));assert(flow.up(1,pos(at(item.width-4,25))));
    const wire=line();assert(wire.to.kind==="anchor"&&wire.to.objectId===item.id);
    close(point(wire.to),edge);
    editor.select(item.id);assert(editor.moveSelection(p(-43,12)));close(point(wire.to),p(edge.x-43,edge.y+12));
    assert.doesNotThrow(()=>encodeBoardMarkdown(editor.doc,"画板"));
    editor.setLayerVisibility([item.id],false);assert(editor.isHidden(wire.id));
    flow.move(1,pos(point(wire.to)));assert(!flow.decor().markers.some(m=>m.active));
    editor.setLayerVisibility([wire.id],true);assert(!editor.isHidden(item.id));
  }
});

test("edge capture is in screen pixels, respects round corners and z order, and can be switched off",()=>{
  for(const zoom of [.05,1,16])for(const type of ["mouse","touch"]){
    const back={...newCard("sticky",p(0,0)),width:160/zoom,height:128/zoom,cornerRadius:32/zoom},front={...back,id:"front"};
    const {editor,pos,flow,line,point}=setup([back,front],zoom);
    const at=(x:number,y:number)=>pos(p(x/zoom,y/zoom));
    flow.setMode("arrow");
    const r=type==="mouse"?20:30;
    assert(flow.down(1,type,at(-r+.1,40)));assert(flow.up(1,at(160+r+.1,88)));
    const wire=line();assert.deepEqual(wire.from,relative(front.id,0,40/128));assert.equal(wire.to.kind,"free");
    editor.undo();
    const corner=objectTarget(editor.doc,editor.doc.order,p(0,0),r/zoom,9/zoom)!;
    const c=(32-32/Math.SQRT2)/zoom;close(point(corner.end),p(c,c));
    flow.configure({snap:false});assert(flow.down(2,type,at(0,50)));assert(flow.up(2,at(120,80)));
    assert.equal(line().from.kind,"free");assert.equal(line().to.kind,"free");
  }
});

test("two taps on one object, rebinding and free drops preserve pins without creating a flow step",()=>{
  const table=createTable(p(0,0)),{flow,editor,pos,line}=setup([table]);
  flow.setMode("connect");flow.configure({routing:"orthogonal",arrow:"none"});
  const tap=(id:number,at:Point)=>{assert(flow.down(id,"touch",pos(at)));assert(flow.up(id,pos(at)));};
  tap(1,p(34,34));assert(flow.pending);tap(2,p(151,table.height-5));
  const wire=line();assert.deepEqual(wire.from,relative(table.id,34/table.width,34/table.height));assert.deepEqual(wire.to,relative(table.id,151/table.width,1));
  assert(addWaypoint(editor,wire.id,p(320,166)));assert(flow.beginRebind(wire.id,"to"));
  tap(3,p(8,42));assert.deepEqual(line(wire.id).to,relative(table.id,0,42/table.height));
  assert.deepEqual(line(wire.id).waypoints,[p(320,166)]);
  flow.setMode();assert(flow.down(4,"mouse",pos(p(0,42))));assert(flow.up(4,pos(p(-70,42))));
  assert.deepEqual(line(wire.id).to,free(p(-70,42)));editor.undo();
  flow.setMode("arrow");tap(5,p(105,1));tap(6,p(105,-144));
  assert(!flow.drop);assert.equal(line().to.kind,"free");assert.equal(editor.doc.order.length,3);
});

test("paths, ink and section borders use the visible contour and keep offsets when translated",()=>{
  const ink={kind:"ink",id:"ink",at:p(24,100),color:"#000000",baseWidth:2,brushVersion:1,samples:[[0,0,.5],[120,60,.5]]} as const;
  const path={kind:"path",id:"path",at:p(24,100),stroke:"#000000",strokeWidth:2,closed:false,vertices:[p(0,0),p(120,0)],
    curves:{"0":{out:p(0,80),in:p(0,80)}}} as const;
  const section=createSection({at:p(24,100),width:350,height:220});
  for(const [item,aim,expected] of [[ink,p(82,134),p(84,130)],[path,p(84,164),p(84,160)],[section,p(29,211),p(24,211)]] as const){
    const {editor,flow,line,pos,point}=setup([item]);
    flow.setMode("connect");assert(flow.down(1,"mouse",pos(p(-50,-55))));assert(flow.up(1,pos(aim)));
    const wire=line();assert(wire.to.kind==="anchor");close(point(wire.to),expected);
    editor.select(item.id);assert(editor.moveSelection(p(31,47)));close(point(wire.to),p(expected.x+31,expected.y+47));
    assert.equal(objectTarget(editor.doc,[item.id],p(94,240),10,8),undefined);
  }
});

test("connections to lines follow routed length through nested updates and reject cycles",()=>{
  const a=newConnector(free(p(0,0)),free(p(300,0)),"straight","a");
  const {editor,flow,pos,point,line}=setup([a]);
  flow.setMode("arrow");assert(flow.down(1,"mouse",pos(p(150,5))));assert(flow.up(1,pos(p(150,240))));
  const b=line();assert.deepEqual(b.from,along(a.id,.5));
  assert(flow.down(2,"mouse",pos(p(154,120))));assert(flow.up(2,pos(p(400,120))));
  const c=line();assert.deepEqual(c.from,along(b.id,.5));
  const project=new SceneProjection(editor.doc);editor.listen(change=>project.update(editor.doc,change));
  editor.select(a.id);assert(editor.moveSelection(p(0,-60)));
  assert.deepEqual(point(b.from),p(150,-60));assert.deepEqual(point(c.from),p(150,90));
  assert.deepEqual(project.group(c.id),buildScene(editor.doc,undefined,[c.id])[0]);
  editor.setLayerVisibility([a.id],false);assert(editor.isHidden(c.id));
  editor.setLayerVisibility([c.id],true);assert(!editor.isHidden(a.id));
  for(const from of [along(c.id,.25),along(a.id,0),along(b.id,2),relative(b.id,0,0),relative("missing",1,0)]){
    assert(validateDocument({...editor.doc,objects:{...editor.doc.objects,a:{...a,from}}}).length);
  }
  assert(flow.beginRebind(a.id,"from"));assert(flow.down(3,"mouse",pos(p(400,120))));assert(flow.up(3,pos(p(400,120))));
  assert.deepEqual(line(a.id).from,free(p(400,120)));editor.undo();
  editor.select(a.id);assert(deleteBoardSelection(editor));assert.deepEqual(line(b.id).from,free(p(150,-60)));
  editor.undo();assert.deepEqual(line(b.id).from,b.from);
});
function checkShallowCurve(path:readonly Point[]|undefined,from:Point,to:Point){
  assert(path);assert.deepEqual(path[0],from);assert.deepEqual(path.at(-1),to);
  for(let i=1;i<path.length;i++)assert(path[i].x>path[i-1].x&&Math.abs(path[i].y-path[i-1].y)<(path[i].x-path[i-1].x)/12);
}

test("the south port suggests only nodes, while a drag can still snap anywhere on a nearer card",()=>{
  const source=box("a",459,68,266,168),left=box("left",82,68,268,168);
  const sticky={...newCard("sticky",p(349,431),"待确认"),width:180,height:180};
  const farther=box("farther",526,506,132,90);
  const {editor,flow,pos,point,line}=setup([left,source,sticky,farther]);
  const origin=anchor(source.id,"south"),end=anchor(farther.id,"north"),start=pos(point(origin)),baseline=editor.doc;
  editor.select(source.id);flow.move(1,start);
  const preview=flow.decor();assert.deepEqual(active(flow),[point(end)]);
  assert.equal(preview.arrow,"end");assert.deepEqual(preview.draft?.[0],point(origin));
  assert.deepEqual(preview.draft?.at(-1),point(end));assert.equal(editor.history.past.length,0);
  assert(flow.down(1,"mouse",start));assert.deepEqual(flow.decor().draft,preview.draft);
  assert(flow.up(1,start));const edge=line();assert.deepEqual(edge.from,origin);assert.deepEqual(edge.to,end);
  const painted=buildScene(editor.doc).find(g=>g.id===edge.id)!.items.find(item=>item.kind==="path");
  assert.deepEqual(painted?.points,preview.draft);
  assert.equal(editor.history.past.length,1);editor.undo();assert.strictEqual(editor.doc,baseline);
  editor.select(source.id);
  const finish=pos(p(484,428));
  assert(flow.down(2,"mouse",start));flow.move(2,finish);
  assert.deepEqual(flow.decor().draft?.at(-1),p(484,431));
  assert.deepEqual(active(flow),[]);assert(flow.up(2,finish));
  const snapped=line();assert.deepEqual(snapped.to,relative(sticky.id,.75,0));
  editor.select(sticky.id);assert(editor.moveSelection(p(34,-18)));assert.deepEqual(point(snapped.to),p(518,413));
  assert.equal(line(snapped.id),snapped);
  const saved=decodeProject(encodeProject(editor.doc,new AssetVault())).document;
  assert.equal((saved.objects[sticky.id] as ShapeObject).content?.kind,"sticky");
  assert.deepEqual(resolveEndpoint(saved,snapped.to),p(518,413));
  assert.equal(editor.history.past.length,2);
});

test("dragging between two close outlines changes the receiving side, and release uses the final sample",()=>{
  const {editor,flow,pos,point,line}=setup([box("source",0,200),box("first",188,50,100,84),box("second",312,50,100,84)]);
  const start=pos(point(anchor("source","east"))),a=anchor("first","east"),b=anchor("second","west");
  editor.select("source");assert(flow.down(1,"mouse",start));
  flow.move(1,pos(p(298,68)));assert.deepEqual(active(flow),[point(a)]);
  flow.move(1,pos(p(303,68)));assert.deepEqual(active(flow),[point(b)]);
  flow.move(1,pos(p(298,68)));assert(flow.up(1,pos(p(303,68))));assert.deepEqual(line().to,b);
  const id=line().id;assert.equal(line().autoPorts,"to");
  assert(flow.down(2,"mouse",pos(point(b))));flow.move(2,pos(p(298,68)));
  assert.deepEqual(flow.decor().draft?.at(-1),point(a));assert(flow.up(2,pos(p(298,68))));
  assert.deepEqual(line(id).to,a);assert.equal(line(id).autoPorts,undefined);
  assert(flow.down(3,"mouse",pos(point(a))));const outside=p(480,39);
  flow.move(3,pos(outside));assert.deepEqual(active(flow),[]);assert.deepEqual(flow.decor().draft?.at(-1),outside);
  assert(flow.up(3,pos(outside)));assert.deepEqual(line(id).to,free(outside));
  editor.undo();assert.deepEqual(line(id).to,a);editor.undo();assert.deepEqual(line(id).to,b);
});

test("a tiny port offset has the same route during creation, node drag, undo and reopen at every zoom",()=>{
  for(const zoom of [.05,1,4.3,16]){
    const source=box("source",-330,-34,132,56);
    const decision={...box("decision",-84,-65,136,122),shape:"diamond" as const};
    const {editor,flow,pos,point,line}=setup([source,decision],zoom);
    const from=anchor(source.id,"east"),to=anchor(decision.id,"west"),ends=[point(from),point(to)];
    const original=editor.doc;
    editor.select(source.id);assert(flow.down(1,"mouse",pos(ends[0])));flow.move(1,pos(ends[1]));
    const wirePreview=flow.decor().draft;checkShallowCurve(wirePreview,ends[0],ends[1]);assert(flow.up(1,pos(ends[1])));
    const edge=line(),connected=editor.doc;
    const path=(doc:BoardDocument)=>buildScene(doc,undefined,[edge.id])[0].items.find(q=>q.kind==="path")?.points;
    assert.deepEqual(edge.from,from);assert.deepEqual(edge.to,to);assert.deepEqual(path(connected),wirePreview);
    const projection=new SceneProjection(connected),grab=p(-16,-4),release=p(64,-8);
    editor.down(2,"mouse",pos(grab),decision.id,false);editor.move(2,pos(release));
    const draft=projection.overlay(editor.preview).get(edge.id)?.items.find(q=>q.kind==="path");
    assert(draft);checkShallowCurve(draft.points,ends[0],p(-4,-8));assert.strictEqual(editor.doc,connected);
    editor.up(2,pos(release));const moved=editor.doc;
    assert.deepEqual(path(moved),draft.points);assert.strictEqual(moved.objects[edge.id],edge);
    assert.equal(editor.history.past.length,2);editor.undo();assert.strictEqual(editor.doc,connected);
    editor.undo();assert.strictEqual(editor.doc,original);editor.redo();editor.redo();assert.strictEqual(editor.doc,moved);
    const reopened=decodeProject(encodeProject(moved,new AssetVault())).document;
    assert.deepEqual(reopened.objects[edge.id],edge);assert.deepEqual(path(reopened),draft.points);
  }
});

test("a two-tap new node uses the same nearly horizontal port segment in the ghost and the saved connection",()=>{
  const {editor,flow,pos,point,line}=setup([box("a",0,0)],2.7),before=editor.doc;
  const from=anchor("a","east"),start=pos(point(from)),center=pos(p(312,34));
  flow.setMode("connect");assert(flow.down(1,"mouse",start));assert(flow.up(1,start));
  flow.move(1,center);const draft=flow.decor().draft;
  checkShallowCurve(draft,point(from),p(246,34));
  assert(flow.down(2,"mouse",center));assert(flow.up(2,center));
  const edge=line(editor.doc.order.at(-1));assert.deepEqual(point(edge.to),p(246,34));
  assert.deepEqual(buildScene(editor.doc,undefined,[edge.id])[0].items.find(q=>q.kind==="path")?.points,draft);
  assert.equal(editor.history.past.length,1);editor.undo();assert.equal(editor.doc,before);
});

test("hover and single-click use the same 280 world unit reach at every zoom",()=>{
  for(const zoom of [.05,.1,1,4,16])for(const gap of [280,281,800]){
    const {editor,flow,pos,point,line}=setup([box("a",0,0),box("b",100+gap,0)],zoom);
    const from=anchor("a","east"),to=anchor("b","west"),start=pos(point(from));
    flow.move(1,start);
    const preview=flow.decor();
    assert(flow.down(1,"mouse",start));
    assert.deepEqual(flow.decor().draft,preview.draft);
    assert(flow.up(1,start));
    if(gap>280){
      assert.equal(preview.draft,undefined);
      assert.equal(editor.history.past.length,0);
      assert(flow.pending);
      const finish=pos(point(to));
      assert(flow.down(2,"mouse",finish));
      assert(flow.up(2,finish));
    }else{
      assert(preview.suggestion);
      assert.deepEqual(preview.draft?.at(-1),point(to));
    }
    assert.deepEqual(line().from,from);
    assert.deepEqual(line().to,to);
    assert.equal(editor.history.past.length,1);
  }
});

test("the drag snap radius is measured in screen pixels for mouse and touch throughout the zoom range",()=>{
  for(const zoom of [.05,1,16])for(const type of ["mouse","touch"] as const){
    const {editor,flow,pos,point,line}=setup([box("a",0,0,64/zoom,64/zoom),box("b",192/zoom,0,96/zoom,96/zoom)],zoom);
    editor.select("a");const start=pos(point(anchor("a","east"))),end=anchor("b","west");
    const edge=pos(p(192/zoom,24/zoom)),radius=type==="touch"?30:20;
    const near=p(edge.x-radius+.25,edge.y),outside=p(edge.x-radius-.25,edge.y);
    assert(flow.down(1,type,start));flow.move(1,outside,type==="touch");assert.deepEqual(active(flow),[]);
    assert.deepEqual(flow.decor().draft?.at(-1),gridPoint(screenToWorld(outside,editor.camera)));
    flow.move(1,near,type==="touch");assert.deepEqual(active(flow),[point(end)]);
    assert(flow.up(1,near));assert.deepEqual(line().to,end);
  }
});

test("direction, visibility and rotated outlines govern target rank; overlap ties follow drawing order",()=>{
  const source={...box("origin",0,0,64,64),rotation:Math.PI/2},north=box("up",12,-55,40,30);
  const near=box("near",98,96,60,70),upper={...near,id:"upper"},far=box("far",7,164,50,40);
  const {editor,flow,pos,point}=setup([source,north,near,upper,far]);
  const out=shapePorts(source).find(q=>q.end.portId==="east")!;
  assert.deepEqual(directionalTarget(editor.doc,editor.doc.order,out,280)?.end,anchor(upper.id,"west"));
  editor.select(source.id);editor.setLayerVisibility([upper.id],false);
  flow.move(1,pos(out.point));assert.deepEqual(active(flow),[point(anchor(near.id,"west"))]);
  const triangle={...box("tri",300,80,140,120),shape:"triangle" as const,rotation:Math.PI/4};
  const square={...box("round",500,100,100,100),cornerRadius:50};
  const board=setup([source,triangle,square]).editor.doc;
  const target=(cursor:Point,r:number)=>endpointTarget(board,board.order,cursor,r,5,out.end,out.point);
  assert.equal(target(localToWorld(p(0,0),triangle),10),undefined);
  assert.equal(target(p(500,100),15),undefined);
  const west=shapePorts(triangle).find(q=>q.end.portId==="west")!;
  assert.deepEqual(target(west.point,10)?.end,west.end);
});

test("manual pins determine the facing side of an interior flow node drop on either endpoint and survive undo",()=>{
  const node=box("node",320,120,300,180),start=box("a",0,0);
  const {editor,flow,pos,point,line}=setup([start,node]);
  const a=anchor(start.id,"south"),b=free(p(190,30)),edge=connectFlow(editor,a,b,"curve")!;
  const pins=[p(90,80),p(530,490)];
  assert(editor.commitEdit({label:"手动拐点",patches:[{op:"putObject",value:{...edge,waypoints:pins}}]},editor.generation));
  const center=p(node.at.x+node.width/2,node.at.y+node.height/2);
  for(const [field,side] of [["to","south"],["from","west"]] as const){
    const before=line(edge.id),end=anchor(node.id,side);
    assert(flow.beginRebind(edge.id,field));assert(flow.down(1,"mouse",pos(center)));
    const draft=flow.decor().draft!;
    assert.deepEqual(active(flow),[point(end)]);assert.deepEqual(field==="to"?draft.at(-1):draft[0],point(end));
    assert(flow.up(1,pos(center)));assert.deepEqual(line(edge.id)[field],end);assert.deepEqual(line(edge.id).waypoints,pins);
    editor.undo();assert.deepEqual(line(edge.id),before);
  }
});

test("returning to the starting port cancels even when other ports are in reach or the anchor is fractional",()=>{
  for(const zoom of [.05,.1,1])for(const type of ["mouse","touch"])for(const height of [66,65]){
    const {editor,flow,pos,point,line}=setup([box("a",0,0,132,height)],zoom);
    const from=anchor("a","east"),to=anchor("a","north"),start=pos(point(from)),end=pos(point(to));
    flow.setMode("connect");
    const drag=(id:number)=>{
      assert(flow.down(id,type,start));
      flow.move(id,p(start.x+44,start.y),type==="touch");
    };
    drag(1);flow.move(1,start,type==="touch");
    assert.deepEqual(active(flow),[]);assert.equal(flow.decor().draft,undefined);
    assert(flow.up(1,start));assert(!flow.working);assert.equal(editor.history.past.length,0);
    drag(2);flow.move(2,end,type==="touch");
    assert.deepEqual(active(flow),[point(to)]);
    assert(flow.up(2,end));assert.deepEqual(line().from,from);assert.deepEqual(line().to,to);
    editor.undo();assert.equal(editor.history.past.length,0);
  }
});

test("nearby destination ports and manual loops remain reachable at overview zoom",()=>{
  const {editor,flow,pos,point,line}=setup([box("a",0,0),box("b",150,0)],.1);
  const from=anchor("a","east"),to=anchor("b","west"),start=pos(point(from)),end=pos(point(to));
  flow.setMode("connect");
  assert(flow.down(1,"mouse",start));flow.move(1,end);
  assert.deepEqual(active(flow),[point(to)]);assert(flow.up(1,end));
  const wire=line();assert.deepEqual(wire.to,to);
  const pin=p(125,100);
  assert(addWaypoint(editor,wire.id,pin));assert(flow.beginRebind(wire.id,"to"));
  assert(flow.down(2,"mouse",start));assert.deepEqual(active(flow),[point(from)]);
  assert(flow.up(2,start));assert.deepEqual(line(wire.id).to,from);
  assert.deepEqual(line(wire.id).waypoints,[pin]);editor.undo();assert.deepEqual(line(wire.id).to,to);
});

test("the source port does not mask a closer card border inside the same capture radius",()=>{
  const card={...newCard("sticky",p(150,0),"便签"),width:160,height:120};
  const {flow,pos,point,line}=setup([box("a",0,0),card],.1);
  const start=pos(point(anchor("a","east"))),end=pos(p(150,32));
  flow.setMode("connect");assert(flow.down(1,"mouse",start));flow.move(1,end);
  const draft=flow.decor().draft;assert(draft);close(draft.at(-1)!,p(150,32));assert(flow.up(1,end));
  const {to}=line();assert(to.kind==="anchor"&&to.objectId===card.id);close(point(to),p(150,32));
});

test("a returned drag, cancellation, and an ordinary press near the edge never trigger a suggested link",()=>{
  const {editor,flow,pos,point}=setup([box("a",0,0),box("b",141,-4)]);
  editor.select("a");const start=pos(point(anchor("a","east")));
  flow.move(1,start);assert(flow.decor().draft);assert(flow.down(1,"mouse",start));
  flow.move(1,pos(p(130,65)));flow.move(1,start);assert.deepEqual(active(flow),[]);assert(flow.up(1,start));
  assert(!flow.pending);assert.equal(editor.history.past.length,0);
  flow.move(2,start);assert(flow.down(2,"mouse",start));flow.move(2,pos(p(136,12)));flow.cancel();
  assert(!flow.up(2,pos(p(136,12))));assert.equal(editor.history.past.length,0);
  const grab=pos(p(90,32));flow.move(3,grab);assert(!flow.down(3,"mouse",grab));
});

test("all four source ports can create either node at the release point with a facing anchor and a single undo",()=>{
  const landings=[["north","south",p(50,-150)],["east","west",p(290,32)],
    ["south","north",p(50,224)],["west","east",p(-160,32)]] as const;
  for(const [side,incoming,at] of landings)for(const preset of ["process","decision"] as const){
    const {editor,flow,pos,point,line}=setup([box("a",0,0)],1.7);
    const before=editor.doc,from=anchor("a",side),start=pos(point(from)),end=pos(at);
    editor.select("a");const type=preset==="process"?"mouse":"touch";
    if(type==="touch")flow.setMode("connect");
    assert(flow.down(1,type,start));flow.move(1,end,type==="touch");
    const preview=flow.decor().draft;assert(flow.up(1,end));const drop=flow.drop;assert(drop);
    assert(flow.working);flow.clearHover();flow.move(1,p(0,0));editor.pan(p(-35,72));
    assert.deepEqual(flow.decor().draft,preview);assert.strictEqual(editor.doc,before);
    assert(flow.finishDrop(drop,preset));assert(!flow.finishDrop(drop));assert(!flow.working);
    const created=editor.doc.objects[editor.selection!];assert(created.kind==="shape");
    assert.equal(created.shape,preset==="process"?"rect":"diamond");
    assert.deepEqual(p(created.at.x+created.width/2,created.at.y+created.height/2),at);
    const edge=line(editor.doc.order.at(-1));assert.deepEqual(edge.from,from);
    assert.deepEqual(edge.to,anchor(created.id,incoming));assert.equal(edge.arrow,"end");assert.equal(edge.routing,"curve");assert.equal(edge.portCurve,true);
    assert.equal(editor.history.past.length,1);const after=editor.doc;editor.undo();assert.strictEqual(editor.doc,before);
    editor.redo();assert.strictEqual(editor.doc,after);
    const reopened=decodeProject(encodeProject(after,new AssetVault())).document;
    assert.deepEqual(resolveEndpoint(reopened,edge.to),point(edge.to));
  }
});

test("short high-zoom drops keep the connected side at the drop instead of covering the starting port",()=>{
  for(const [preset,dx] of [["decision",6],["process",66]] as const){
    const {editor,flow,pos,point,line}=setup([box("a",0,0)],16);
    const from=anchor("a","east"),at=p(100+dx,32);editor.select("a");
    assert(flow.down(1,"pen",pos(point(from))));assert(flow.up(1,pos(at)));
    const drop=flow.drop;assert(drop);assert(flow.finishDrop(drop,preset));
    const edge=line(editor.doc.order.at(-1));assert.deepEqual(edge.from,from);
    assert.deepEqual(edge.to,anchor(editor.selection!,"west"));assert.deepEqual(point(edge.to),at);
  }
});

test("occupied or snapped drops bypass the menu and stale menu choices cannot edit a new board or gesture",()=>{
  const a=box("a",0,0),b=box("b",240,0);
  const text={id:"text",kind:"text",at:p(210,150),width:120,height:40,rotation:0,fontSize:16,
    heightMode:"fixed",align:"left",text:"说明",color:"#112233"} as const;
  const {editor,flow,pos,point,line}=setup([a,b,text]);
  const original=editor.doc,from=anchor("a","east"),start=pos(point(from)),blank=p(520,190);
  const drag=(at:Point)=>{editor.select("a");assert(flow.down(1,"mouse",start));assert(flow.up(1,pos(at)));};
  drag(p(230,18));assert(!flow.drop);assert.deepEqual(line().to,anchor("b","west"));editor.undo();
  drag(p(217,161));assert(!flow.drop);assert.deepEqual(point(line().to),p(210,161));
  assert.equal(line().to.kind,"anchor");editor.undo();
  drag(blank);const previous=flow.drop;assert(previous);flow.cancel();
  drag(blank);const next=flow.drop;assert(next);assert(!flow.finishDrop(previous,"decision"));assert.strictEqual(flow.drop,next);
  editor.open(original,true);assert(!flow.finishDrop(next,"process"));assert(!flow.working);assert.equal(editor.history.past.length,0);
  drag(blank);const hidden=flow.drop;assert(hidden);editor.setLayerVisibility(["a"],false);
  assert(!flow.finishDrop(hidden));assert.equal(editor.history.past.length,0);
});

test("Connect exposes visible topic ports and binds a flow shape in either direction",()=>{
  const map=mindViewportBoard(5).objects.map as MindMap;
  const {editor,flow,pos,point,line}=setup([map,box("step",800,30)],1.4);
  const from=topicAnchor("t3","east"),to=anchor("step","west"),leaf=topicBox(map,"t3")!.box;
  const tip=p(leaf.at.x+leaf.width,leaf.at.y+leaf.height);
  assert.deepEqual(point(from),tip);
  flow.move(1,pos(tip));
  assert.deepEqual(flow.decor().markers,[]);
  assert(!flow.down(1,"mouse",pos(tip)));
  flow.setMode("connect");
  assert.equal(flow.decor().markers.length,14);
  assert(flow.decor().markers.some(mark=>mark.kind==="output"&&mark.point.x===tip.x&&mark.point.y===tip.y));
  assert(flow.down(1,"mouse",pos(tip)));
  flow.move(1,pos(point(to)));
  const draft=flow.decor().draft;
  assert.deepEqual(draft?.[0],tip);
  assert.deepEqual(draft?.at(-1),point(to));
  assert.deepEqual(active(flow),[point(to)]);
  assert(flow.up(1,pos(point(to))));
  const wire=line();
  assert.deepEqual([wire.from,wire.to],[from,to]);
  const painted=buildScene(editor.doc).find(group=>group.id===wire.id)?.items[0];
  assert(painted?.kind==="path");
  assert.deepEqual(painted.points,draft);

  const target=topicAnchor("t1","west"),body=topicBox(map,"t1")!.box;
  const center=pos(p(body.at.x+body.width/2,body.at.y+body.height/2));
  assert(flow.down(2,"touch",pos(point(to))));
  assert(flow.up(2,pos(point(to))));
  assert(flow.down(3,"touch",center));
  assert.deepEqual(active(flow),[point(topicAnchor("t1","east"))]);
  assert(flow.up(3,center));
  const reverse=line();
  assert.deepEqual([reverse.from,reverse.to],[to,topicAnchor("t1","east")]);
  assert(flow.beginRebind(reverse.id,"to"));
  assert(flow.down(4,"mouse",pos(point(target))));
  assert(flow.up(4,pos(point(target))));
  assert.deepEqual(line(reverse.id).to,target);
  editor.undo();
  assert.deepEqual(line(reverse.id).to,topicAnchor("t1","east"));
});

test("mixed connectors follow topic reflow, drag previews, folding and saved projects",()=>{
  const map=mindViewportBoard(4).objects.map as MindMap;
  const {editor,flow,point,line}=setup([map,box("step",800,35)]);
  const projection=new SceneProjection(editor.doc);
  editor.listen(change=>projection.update(editor.doc,change));
  const from=topicAnchor("t3","east"),to=anchor("step","west");
  const wire=connectFlow(editor,from,to)!;
  assert(addWaypoint(editor,wire.id,p(655,115)));
  const stored=line(wire.id);
  const path=(group=projection.group(wire.id))=>{
    const item=group?.items[0];assert(item?.kind==="path");return item.points;
  };
  const original=point(from);
  assert.deepEqual(path()[0],original);
  const live=layoutMap(map).map(row=>row.topic.id==="t3"?{...row,box:{...row.box,width:row.box.width+24}}:row);
  const overlay=projection.overlay({objects:new Map(),topicLayouts:new Map([[map.id,live]])});
  assert.deepEqual(path(overlay.get(wire.id))[0],p(original.x+24,original.y));
  assert(setTopicAppearance(editor,{mapId:map.id,topicId:"t3"},{width:153}));
  assert.notDeepEqual(point(from),original);
  assert.deepEqual(path()[0],point(from));
  editor.select(map.id);
  assert(editor.moveSelection(p(-30,25)));
  assert.deepEqual(path()[0],point(from));
  assert.deepEqual(path().at(-1),point(to));
  assert.strictEqual(line(wire.id),stored);
  assert.deepEqual(stored.waypoints,[p(655,115)]);

  assert(foldTopic(editor,{mapId:map.id,topicId:"t2"}));
  const folded=point(topicAnchor("t2","east"));
  assert.deepEqual(path()[0],folded);
  flow.setMode("connect");
  assert.equal(flow.decor().markers.filter(mark=>mark.kind==="output").length,10);
  const saved=decodeProject(encodeProject(editor.doc,new AssetVault())).document;
  const reopened=saved.objects[wire.id];assert(reopened.kind==="connector");
  assert.deepEqual(reopened.from,from);
  assert.deepEqual(resolveFlowEndpoint(saved,reopened.from),folded);
  editor.undo();
  assert.notDeepEqual(path()[0],folded);
  editor.redo();
  assert.deepEqual(path()[0],folded);
  assert(editor.setLayerVisibility([map.id],false));
  assert(editor.isHidden(wire.id));
  assert.equal(flow.decor().markers.length,4);
});

test("a mixed deletion affects only the removed topics and objects, even for branches attached to a line",()=>{
  const map=mindViewportBoard(5,"tree").objects.map as MindMap;
  const {editor,line}=setup([map,box("step",800,35),box("other",800,300)]);
  const primary=connectFlow(editor,topicAnchor("t1","east"),anchor("step","west"))!;
  const branch=connectFlow(editor,topicAnchor("t2","east"),along(primary.id,.5))!;
  const keep=connectFlow(editor,topicAnchor("t2","east"),anchor("other","west"))!;
  const before=editor.doc;
  editor.select("step");editor.toggleTopic(map.id,"t1");
  assert(deleteBoardSelection(editor));
  assert(!editor.doc.objects.step&&!editor.doc.objects[primary.id]&&!editor.doc.objects[branch.id]);
  assert.deepEqual(line(keep.id),keep);
  editor.undo();assert.strictEqual(editor.doc,before);
  // A cut keeps unselected lines even with follow-delete enabled.
  for(const cut of [true,false]){
    editor.deleteConnectedLines=cut;
    editor.select("step");editor.toggleTopic(map.id,"t1");
    assert(cut?prepareClipboardCut(editor,new AssetVault())?.remove():deleteBoardSelection(editor));
    const rest=editor.doc.objects[map.id];
    assert(rest.kind==="mindmap"&&!rest.topics.t1&&rest.topics.t2&&!editor.doc.objects.step);
    assert.equal(line(primary.id).from.kind,"free");assert.equal(line(primary.id).to.kind,"free");
    assert.deepEqual(line(branch.id),branch);assert.deepEqual(line(keep.id),keep);
    editor.undo();assert.strictEqual(editor.doc,before);
  }
});

test("copying, cutting and deleting topics keep surviving connector ends valid",()=>{
  const map=mindViewportBoard(5,"tree").objects.map as MindMap;
  const {editor,line,point}=setup([map,box("step",800,35)]);
  const from=topicAnchor("t2","west"),to=anchor("step","west");
  const wire=connectFlow(editor,from,to)!;
  const end=point(from),vault=new AssetVault();
  const parts=captureClipboard(editor.doc,[map.id,"step",wire.id],vault,undefined,new Map([[map.id,new Set(["t1","t2"])]]))!;
  assert(pasteClipboard(editor,vault,parts));
  const copy=line(editor.selectedIds.find(id=>editor.doc.objects[id].kind==="connector")!);
  assert(copy.from.kind==="anchor"&&copy.from.topicId&&copy.from.objectId!==map.id&&copy.from.topicId!==from.topicId);
  const owner=editor.doc.objects[copy.from.objectId];
  assert(owner.kind==="mindmap"&&owner.topics[copy.from.topicId].text===map.topics.t2.text);
  assert(copy.to.kind==="anchor"&&copy.to.objectId!=="step");
  const isolated=captureClipboard(editor.doc,[wire.id],vault)!;
  const detached=isolated.document.objects[wire.id];assert(detached.kind==="connector");
  assert.deepEqual(detached.from,free(end));

  for(const invalid of [{...from,topicId:"absent"},{...from,portId:"north"},{...from,objectId:"step"}]){
    const doc={...editor.doc,objects:{...editor.doc.objects,[wire.id]:{...wire,from:invalid}}};
    assert(validateDocument(doc).some(issue=>issue.path==="objects."+wire.id+".from"));
  }
  const ref={mapId:map.id,topicId:"t2"};
  editor.select(map.id);
  const cut=prepareClipboardCut(editor,vault,()=>ref);
  assert(cut?.remove());
  assert.deepEqual(line(wire.id).from,free(end));assert.deepEqual(line(wire.id).to,to);
  editor.undo();
  assert.deepEqual(line(wire.id).from,from);
  assert.equal(deleteTopic(editor,ref),map.rootId);
  assert(!editor.doc.objects[wire.id]);assert.deepEqual(line(copy.id),copy);
  editor.undo();assert.deepEqual(line(wire.id),wire);
  editor.deleteConnectedLines=false;
  assert.equal(deleteTopic(editor,ref),map.rootId);
  assert.deepEqual(line(wire.id).from,free(end));
  editor.undo();
  assert.deepEqual(line(wire.id).from,from);
});
