import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DragAlignment} from "../session/drag-alignment.ts";
import {SceneProjection} from "../scene/projector.ts";
import {alignmentBounds,buildScene} from "../scene/board.ts";
import {EditorSession} from "../session/editor.ts";
import {planMove,moveObjects} from "../session/transform.ts";
import {localToWorld} from "../core/geometry.ts";
import type {Camera,Point,Rect} from "../core/geometry.ts";
import type {BoardDocument,BoardObject,Connector,MindMap,ShapeObject} from "../core/document.ts";
import {resolveEndpoint} from "../core/document.ts";
import {decodeProject,encodeProject} from "../platform/project.ts";
import {AssetVault} from "../features/image-assets.ts";
import {createSection} from "../features/sections.ts";
import {largeBoard} from "./fixtures/large-board.ts";
import {verifyLowZoomAccess} from "./fixtures/drag-alignment-access.ts";

const p=(x:number,y:number):Point=>({x,y}),rect=(x:number,y:number,w:number,h:number):Rect=>({min:p(x,y),max:p(x+w,y+h)});
const src=rect(0,0,20,10),view=rect(-1000,-1000,2000,2000),cam={zoom:1,offset:p(0,0)};
const target=(id:string,x:number,y:number,w=20,h=10)=>({id,bounds:rect(x,y,w,h)});
type Reference=ReturnType<typeof target>;
const helper=(items:Reference[],zoom=1,viewport=view)=>new DragAlignment(src,viewport,zoom,()=>items);
const one=decodeProject(readFileSync(new URL("../docs/fixtures/M5V-Drag-Alignment.mgcanvas",import.meta.url),"utf8")).document;
const shape=(id:string,x:number,y:number,w=20,h=10):ShapeObject=>({...one.objects.a as ShapeObject,id,at:p(x,y),width:w,height:h});
const board=(rows:BoardObject[]):BoardDocument=>({...one,objects:Object.fromEntries(rows.map(n=>[n.id,n])),order:rows.map(n=>n.id)});
const encode=(d:BoardDocument)=>encodeProject(d,new AssetVault());
const near=(a:number,b:number)=>assert(Math.abs(a-b)<1e-8,`${a} != ${b}`);
function setup(doc=one,camera:Camera=cam){
  const index=new SceneProjection(doc),e=new EditorSession(doc,camera,(ids,c)=>index.prepareDrag(ids,view,c.zoom),
    (id,c)=>index.prepareResize(id,view,c.zoom));
  e.listen(change=>{if(change)index.update(e.doc,change);});return e;
}
test("grid drag uses an absolute selection origin, keeps offsets and re-evaluates a stationary pointer",()=>{
  const a=shape("a",-8,13,61,40),b=shape("b",83,17,48,45);
  const e=setup(board([a,b]),{zoom:.5,offset:p(109.25,-71.5)}),doc=e.doc;
  const start=p(120,-60),end=p(153.5,-42);
  const pose=()=>[a,b].map(item=>(e.preview!.objects.get(item.id) as ShapeObject).at);
  e.select("b");e.select("a",true);e.down(1,"mouse",start,"a",false);
  e.setSnapping(false,"none");e.move(1,end);
  assert.deepEqual(pose(),[p(59,49),p(150,53)]);
  e.setSnapping(false,"grid");assert.deepEqual(pose(),[p(44,44),p(135,48)]);
  e.setSnapping(false,"lines");assert.deepEqual(pose(),[p(59,44),p(150,48)]);
  e.setSnapping(false,"cross");e.setMoveBypass(true);assert.deepEqual(pose(),[p(59,49),p(150,53)]);
  e.setMoveBypass(false);assert.deepEqual(pose(),[p(44,44),p(135,48)]);
  e.up(1,end);assert.equal(e.history.past.length,1);
  assert.deepEqual((e.doc.objects.a as ShapeObject).at,p(44,44));
  assert.deepEqual((e.doc.objects.b as ShapeObject).at,p(135,48));
  e.undo();assert.equal(e.doc,doc);
  e.down(2,"mouse",start,"a",false);e.up(2,start);assert.equal(e.doc,doc);
});
test("grid takes precedence over off-grid neighbors but preserves coincident guides and unrestricted axes",()=>{
  const a=shape("a",3,5,60,50),b=shape("b",93,132,60,50);
  const e=setup(board([a,b])),end=p(98,146);
  e.setSnapping(true,"dots");e.down(1,"mouse",p(13,15),"a",false);e.move(1,end);
  const pose=()=>(e.preview!.objects.get("a") as ShapeObject).at;
  assert.deepEqual(pose(),p(88,132));
  assert.deepEqual(e.alignmentGuides?.map(g=>g.kind==="alignment"&&[g.axis,g.at,g.paired]),[["y",132,true],["y",182,true]]);
  e.setSnapping(true,"lines");assert.deepEqual(pose(),p(93,132));
  e.setSnapping(false,"lines");assert.deepEqual(pose(),p(88,132));
  e.pointerCancelled(1);assert(!e.preview&&!e.history.past.length);
});
test("grid resize respects the opposite edge, side handles, minimum width, aspect locks and exact size guides",()=>{
  const a=shape("a",0,-200,115,66),b=shape("b",22,22,80,50);
  const e=setup(board([a,b]));
  e.select("b");e.setSnapping(true,"grid");
  const start=p(102,72),end=p(136,90),preview=()=>e.preview!.objects.get("b") as ShapeObject;
  e.down(1,"mouse",start,"b",false,false,{id:"b",corner:"se",lockRatio:false});
  e.move(1,end);assert.deepEqual(preview(),{...b,width:110,height:66});
  assert.deepEqual(e.alignmentGuides?.map(g=>g.axis),["y"]);
  e.setMoveBypass(true);assert.deepEqual(preview(),{...b,width:114,height:68});
  e.setMoveBypass(false);e.up(1,end);assert.deepEqual(e.doc.objects.b,{...b,width:110,height:66});
  e.undo();e.setSnapping(false,"grid");
  e.down(2,"mouse",start,"b",false,false,{id:"b",corner:"e",lockRatio:false});
  e.move(2,p(23,191));assert.deepEqual(preview(),{...b,width:22});
  e.pointerCancelled(2);
  e.down(3,"mouse",start,"b",false,false,{id:"b",corner:"se",lockRatio:true});
  e.move(3,p(142,97));assert.deepEqual(preview(),{...b,width:120,height:75});
  assert.equal(e.gestureGrid,undefined);e.pointerCancelled(3);
});
test("a column highlights every visible left edge and every equal gap, even for equal width nodes",()=>{
  const items=[shape("a",140,10,120,56),shape("b",140,96,120,56),shape("c",140,182,120,56),
    shape("moving",0,0,120,56),shape("hidden",140,380,90,70)];
  const scene=new SceneProjection(board(items));scene.setHidden(new Set(["hidden"]));
  const drag=scene.prepareDrag(["moving"],view,1).alignment!;
  assert.deepEqual(drag.resolve(p(137,270)),p(140,268));
  const guide=drag.guides[0];assert(guide.kind==="alignment");
  assert.deepEqual([guide.source,guide.edge,guide.at,guide.count,guide.from,guide.to],[0,0,140,4,10,324]);
  assert.deepEqual(drag.guides.filter(g=>g.kind==="spacing").map(g=>g.label),["30","30","30"]);
  drag.resolve(p(138,270),false,true);
  assert.deepEqual(drag.guides.map(g=>g.kind==="alignment"&&[g.source,g.edge,g.count]),[[1,1,4]]);
  const uneven=helper([target("first",50,10,50,40),target("second",50,80,40,40),target("off",51,170,60,55)]);
  uneven.resolve(p(50,250));
  const shared=uneven.guides[0];assert(shared.kind==="alignment");
  assert.deepEqual([shared.at,shared.count,shared.from],[50,3,6]);
});

const frame=(id:string,x:number,y:number,w:number,h:number)=>({...createSection({at:p(x,y),width:w,height:h}),id,transparent:true});
const framed=(rows:BoardObject[]):BoardDocument=>({...board(rows),schemaVersion:7});
test("both edges stay visible alongside 88-unit rulers, regardless of an offset first card or a transparent frame",()=>{
  for(const vertical of [true,false])for(const offset of [0,4])for(const zoom of [.66,1,2]){
    const note=(id:string,x:number,y:number)=>vertical?shape(id,x,y,638,154):shape(id,y,x,154,638);
    const row=[note("a",220+offset,0),note("b",220,242),note("c",550,556)];
    const doc=framed([frame("outer",-50,-50,1400,1400),...row]);
    const d=new SceneProjection(doc).prepareDrag(["c"],rect(-100,-100,1600,1600),zoom).alignment!;
    const delta=vertical?p(-330,-72):p(-72,-330);
    assert.deepEqual(d.resolve(delta),delta);
    const lines=d.guides.filter(g=>g.kind==="alignment"),gaps=d.guides.filter(g=>g.kind==="spacing");
    assert.deepEqual(lines.map(g=>[g.axis,g.at,g.source,g.edge,g.count,g.paired]),[0,2].map(i=>
      [vertical?"x":"y",i?858:220,i,i,offset?2:3,true]));
    assert.deepEqual(gaps.map(g=>[g.from,g.to,g.label]),[[154,242,"88"],[396,484,"88"]]);
    for(const line of lines){
      assert(line.runs.some(run=>run.min<440&&run.max>440));
      assert.equal(line.runs.some(run=>run.min<198&&run.max>198),!offset);
      assert(gaps.every(g=>Math.abs(g.at-line.at)*zoom>=12));
    }
    d.resolve(delta,false,true);
    assert.deepEqual(d.guides.map(g=>g.kind==="alignment"&&g.source),[1]);
    d.resolve(delta,true);assert.deepEqual(d.guides,[]);
  }
});
test("the same placement shows the adjacent row and the spacing even when the row latched first",()=>{
  const rows=[shape("a",220,0,638,154),shape("b",220,242,638,154),shape("c",550,556,638,154),shape("d",1010,484,360,154)];
  const scene=new SceneProjection(board(rows));
  const solve=(viaRow:boolean)=>{
    const d=scene.prepareDrag(["c"],rect(-100,-100,2000,1000),.66).alignment!;
    if(viaRow)d.resolve(p(360,-72));
    assert.deepEqual(d.resolve(p(-330,-72)),p(-330,-72));
    return d.guides.map(g=>g.kind==="alignment"?[g.axis,g.at,g.count]:[g.axis,g.label]);
  };
  const expected=[["x",220,3],["x",858,3],["y",484,2],["y",638,2],["y","88"],["y","88"]];
  assert.deepEqual(solve(true),expected);assert.deepEqual(solve(false),expected);
  const unequal=new SceneProjection(board([{...rows[0],width:500},...rows.slice(1,3)]));
  const d=unequal.prepareDrag(["c"],view,1).alignment!;d.resolve(p(-330,-72));
  assert.deepEqual(d.guides.filter(g=>g.kind==="alignment").map(g=>[g.at,g.count,!!g.paired]),[[220,3,false],[858,2,false]]);
});
test("a selection changes region only when fully inside, clears locks across skipped borders, and never pulls itself out",()=>{
  const a=frame("A",0,0,460,500),b=frame("B",500,0,460,500);
  const rows=[a,b,shape("a",30,180,120,80),shape("b",760,194,120,80),shape("c",80,330,120,80)];
  const doc=framed(rows),scene=new SceneProjection(doc);
  const drag=()=>scene.prepareDrag(["c"],view,1).alignment!;
  for(const skip of [false,true]){
    const d=drag(),at=(x:number,y:number,expected:number,id?:string)=>{
      assert.deepEqual(d.resolve(p(x-80,y-330)),p(x-80,expected-330));
      assert.deepEqual([...new Set(d.guides.map(g=>g.targetId))],id?[id]:[]);
    };
    at(260,184,180,"a");
    if(!skip)at(380,190,190);
    at(565,191,194,"b");
    if(!skip)at(455,182,182);
    at(260,183,180,"a");
    at(340,181,180,"a");at(341,181,181);
    at(500,192,194,"b");at(499,192,192);
    at(-160,183,183);
  }
  const multi=scene.prepareDrag(["a","c"],view,1).alignment!;
  assert.deepEqual(multi.resolve(p(370,12)),p(370,12));assert.deepEqual(multi.guides,[]);
  const edge=new SceneProjection(framed([a,shape("edge",424,42,32,40),shape("c",80,330,120,80)]));
  const near=edge.prepareDrag(["c"],view,1).alignment!;
  // Extending the existing 97-unit gap would put the moving card past the right border.
  const chain=new SceneProjection(framed([a,shape("u",3,120,50,80),shape("v",150,120,100,80),rows[4]]));
  const outside=chain.prepareDrag(["c"],view,.5).alignment!;
  assert.deepEqual(outside.resolve(p(260,-207)),p(260,-210));assert(!outside.guides.some(g=>g.kind==="spacing"));
  assert(outside.guides.some(g=>g.axis==="y"));
  assert.equal(near.resolve(p(257,-50)).x,256);
});
test("adjacent indexed sections use the entire grid-snapped selection and release it to the open canvas",()=>{
  const frames=Array.from({length:24},(_,i)=>frame("f"+i,i*440,0,440,528));
  const doc=framed([...frames,shape("a",44,176,132,88),shape("b",704,198,132,88),
    shape("c",88,352,132,88),shape("outside",-352,182,132,88)]);
  const e=setup(doc);
  e.setSnapping(true,"dots");
  e.down(1,"mouse",p(100,364),"c",false);
  const move=(x:number,y:number,expected:Point,id?:string)=>{
    e.move(1,p(x+12,y+12));
    assert.deepEqual((e.preview!.objects.get("c") as ShapeObject).at,expected);
    assert.deepEqual([...new Set(e.alignmentGuides?.map(g=>g.targetId))],id?[id]:[]);
  };
  move(310,179,p(308,176),"a");
  move(395,179,p(396,176));
  move(435,179,p(440,176));
  e.pointerCancelled(1);e.setSnapping(true,"none");
  e.down(2,"mouse",p(100,364),"c",false);e.move(2,p(-125,196));
  assert.deepEqual((e.preview!.objects.get("c") as ShapeObject).at,p(-137,182));
  assert.deepEqual([...new Set(e.alignmentGuides?.map(g=>g.targetId))],["outside"]);
  e.pointerCancelled(2);
});
test("nested, hidden and reprojected sections change the scope of both movable and stationary references",()=>{
  const outer=frame("outer",0,0,900,720),inner=frame("inner",120,80,500,540);
  const c=shape("c",210,200,100,50),local=shape("local",300,110,100,50),other=shape("other",307,650,100,50);
  const doc=framed([outer,inner,c,local,other]),scene=new SceneProjection(doc);
  const x=()=>scene.prepareDrag(["c"],view,1).alignment!.resolve(p(96,150)).x;
  assert.equal(x(),90);
  scene.setHidden(new Set(["inner"]));assert.equal(x(),97);
  scene.setHidden(new Set());assert.equal(x(),90);
  const e=new EditorSession(doc,cam);
  e.listen(change=>{if(change)scene.update(e.doc,change);});
  assert(e.commitEdit({label:"调整边界",patches:[{op:"putObject",value:{...inner,height:630}}]},e.generation));
  assert.equal(x(),97);e.undo();assert.equal(x(),90);e.redo();assert.equal(x(),97);
  const frames=new SceneProjection(framed([inner,frame("peer",-600,90,500,540),c,local,other]));
  const sub=frames.prepareDrag(["inner"],view,1);
  assert.deepEqual(sub.plan.movers.map(item=>item.id).sort(),["c","inner","local"]);
  assert.equal(sub.alignment!.resolve(p(-40,8)).y,10);
  assert(sub.alignment!.guides.every(g=>g.targetId==="peer"));
});
test("only the intersection of the current group and the current frame can affect a drag",()=>{
  const a=shape("a",220,0,300,100),b=shape("b",220,188,300,100),c=shape("c",130,530,300,100);
  const out=shape("out",217,-300,300,100),masked=shape("masked",216,690,300,100);
  const section=frame("frame",0,-70,800,900);
  const doc:BoardDocument={...framed([section,a,b,c,out,masked]),schemaVersion:8,
    flowGroups:{baseVersion:7,members:{outer:["inner","a"],inner:["b","c","out"]}}};
  const e=setup(doc),original=e.doc;
  assert(e.enterGroup("c")&&e.enterGroup("c"));assert.equal(e.editingGroup,"inner");
  const start=p(150,560),end=p(236,403);
  e.down(1,"mouse",start,"c",false);e.move(1,end);
  const preview=()=>(e.preview!.objects.get("c") as ShapeObject).at;
  assert.deepEqual(preview(),p(220,373));
  assert.deepEqual(e.alignmentGuides?.map(g=>g.kind==="alignment"&&[g.targetId,g.count]),[["b",2],["b",2]]);
  e.setMoveCenterSnap(true);assert.deepEqual(e.alignmentGuides?.map(g=>g.targetId),["b"]);
  e.setMoveBypass(true);assert.deepEqual(preview(),p(216,373));assert.deepEqual(e.alignmentGuides?.slice(),[]);
  e.up(1,end);assert.deepEqual((e.doc.objects.c as ShapeObject).at,p(220,373));e.undo();assert.equal(e.doc,original);
  assert(e.leaveGroup());assert.equal(e.editingGroup,"outer");
  e.select("a");e.down(2,"mouse",p(250,30),"a",false);e.move(2,p(246,114));
  assert(e.alignmentGuides!.some(g=>g.targetId==="b"));assert(!e.alignmentGuides!.some(g=>g.targetId==="masked"));
  e.pointerCancelled(2);assert(!e.preview&&!e.alignmentGuides);
});
test("a group outsider cannot cover the ruler, extend the run or exhaust the isolated query budget",()=>{
  const items=[shape("a",100,0,100,60),shape("b",100,100,100,60),shape("c",0,300,100,60),
    shape("extra",100,-100,100,60),...Array.from({length:600},(_,i)=>shape("block"+i,100,165,100,30))];
  const e=setup({...board(items),schemaVersion:5,flowGroups:{baseVersion:1,members:{g:["a","b","c"]}}});
  assert(e.enterGroup("c"));
  e.down(1,"mouse",p(10,310),"c",false);e.move(1,p(108,207));
  assert.deepEqual((e.preview!.objects.get("c") as ShapeObject).at,p(100,200));
  assert.deepEqual(e.alignmentGuides?.filter(g=>g.kind==="spacing").map(g=>[g.from,g.to]),[[60,100],[160,200]]);
  assert(e.alignmentGuides!.every(g=>["a","b"].includes(g.targetId)));
  e.up(1,p(108,207));e.undo();assert.equal(e.history.past.length,0);
});
test("size guides exclude other regions and other groups and release when the resized edge crosses a border",()=>{
  const c=shape("c",440,330,180,100),local=shape("local",440,120,250,154);
  const abroad=shape("abroad",755,330,245,149),outside=shape("outside",100,330,245,149);
  const doc:BoardDocument={...framed([frame("box",0,0,695,600),c,local,abroad,outside]),
    flowGroups:{baseVersion:7,members:{g:["c","local","abroad"]}}};
  const e=setup(doc),original=e.doc;assert(e.enterGroup("c"));
  e.down(1,"mouse",p(620,430),"c",false,false,{id:"c",corner:"se",lockRatio:false});
  const size=()=>{const item=e.preview!.objects.get("c") as ShapeObject;return [item.width,item.height];};
  e.move(1,p(685,479));assert.deepEqual(size(),[250,154]);assert.deepEqual(e.alignmentGuides?.map(g=>g.targetId),["local","local"]);
  e.move(1,p(696,479));assert.deepEqual(size(),[256,149]);assert.deepEqual(e.alignmentGuides,[]);
  e.move(1,p(685,479));assert.deepEqual(size(),[250,154]);e.up(1,p(685,479));e.undo();assert.equal(e.doc,original);
  const narrow=framed([frame("frame",0,0,687,600),c,{...local,at:p(400,120)}]);
  const align=new SceneProjection(narrow).prepareResize("c",view,1);
  const next=align.resolve(c,"e",p(65,0),false);
  assert(next?.kind==="shape");assert.equal(next.width,245);assert.deepEqual(align.guides?.slice(),[]);
  const diagonal=align.resolve(c,"se",p(65,49),false);
  assert(diagonal?.kind==="shape");assert.deepEqual([diagonal.width,diagonal.height],[245,154]);
  assert.deepEqual(align.guides.map(g=>g.axis),["y"]);
});
test("all resize handles show exact sizes back at the starting grid cell without committing a change",()=>{
  const a=shape("a",0,0,132,66),b=shape("b",0,88,132,66),doc=board([a,b]);
  for(const corner of ["n","e","s","w","nw","ne","sw","se"] as const){
    const x=corner.includes("e")?1:corner.includes("w")?-1:0,y=corner.includes("s")?1:corner.includes("n")?-1:0;
    const start=p(66*(1+x),33*(1+y)),point=(d:number)=>p(start.x+d*x,start.y+d*y);
    const e=setup(doc),original=e.doc;e.setSnapping(true,"grid");e.select("a");
    e.down(1,"mouse",start,"a",false,false,{id:"a",corner,lockRatio:false});
    const exact=()=>{
      assert(!e.preview);
      assert.deepEqual(e.alignmentGuides?.map(g=>g.kind==="size"&&[g.axis,g.size,g.targetId]),
        [...(x?[["x",132,"b"]]:[]),...(y?[["y",66,"b"]]:[])]);
    };
    e.move(1,point(22));assert.deepEqual(e.alignmentGuides,[]);
    e.move(1,point(5));exact();
    e.setMoveBypass(true);assert.deepEqual(e.alignmentGuides,[]);assert(e.preview);
    e.setMoveBypass(false);exact();
    e.setSnapping(true,"none");e.move(1,start);exact();
    e.up(1,start);assert.equal(e.doc,original);assert.equal(e.history.past.length,0);assert(!e.alignmentGuides);
  }
});
test("nearby widths and heights switch independently in either direction without midpoint jitter",()=>{
  const a=shape("a",0,0,132,66),b=shape("b",0,96,154,88),c=shape("c",154,0,160,94);
  for(const zoom of [.5,1,2])for(const refs of [[b,c],[c,b]]){
    const snap=new SceneProjection(board([a,...refs])).prepareResize("a",view,zoom);
    const check=(dx:number,dy:number,w:ShapeObject,h:ShapeObject)=>{
      const out=snap.resolve(a,"nw",p(-dx,-dy),false);
      assert(out?.kind==="shape");
      assert.deepEqual([out.at,out.width,out.height],[p(132-w.width,66-h.height),w.width,h.height]);
      assert.deepEqual(snap.guides.map(g=>g.targetId),[w.id,h.id]);
    };
    check(20,30,b,c);
    for(const n of [25.1,24.9,25])check(n,50-n,b,c);
    check(28,22,c,b);
    for(const n of [24.9,25.1,25])check(n,50-n,c,b);
    check(22,28,b,c);
  }
  const close=new SceneProjection(board([a,b,{...c,width:155}])).prepareResize("a",view,2);
  for(const [delta,width] of [[22,154],[22.51,154],[23,155],[22.49,155],[22,154]]){
    const out=close.resolve(a,"e",p(delta,0),false);
    assert(out?.kind==="shape");assert.equal(out.width,width);
  }
});
test("resize matches editable dimensions with the opposite corner fixed, Alt bypass, undo and cancellation",()=>{
  const a=shape("a",80,15,160,90),b=shape("b",100,160,120,70);
  const e=setup(board([{...a,strokeWidth:5},b])),original=e.doc;
  e.select("b");
  const start=p(100,160),end=p(64,144);
  const down=()=>e.down(1,"mouse",start,"b",false,false,{id:"b",corner:"nw",lockRatio:false});
  const preview=()=>e.preview!.objects.get("b") as ShapeObject;
  down();e.move(1,end);
  assert.deepEqual(preview(),{...b,at:p(60,140),width:160,height:90});
  assert.deepEqual(e.alignmentGuides?.map(g=>g.kind==="size"&&[g.axis,g.size,g.targetId]),[["x",160,"a"],["y",90,"a"]]);
  assert.equal(e.doc,original);e.setMoveBypass(true);
  assert.deepEqual(preview(),{...b,at:end,width:156,height:86});assert.deepEqual(e.alignmentGuides,[]);
  e.setMoveBypass(false);assert.equal(preview().width,160);
  e.pointerCancelled(1);assert(!e.preview&&!e.alignmentGuides);assert.equal(e.doc,original);
  down();e.up(1,end);assert.equal(e.history.past.length,1);assert(!e.alignmentGuides);
  assert.deepEqual(e.doc.objects.b,{...b,at:p(60,140),width:160,height:90});
  e.undo();assert.equal(e.doc,original);e.redo();assert.equal((e.doc.objects.b as ShapeObject).height,90);
});
test("resize side matches only its dimension, honors CSS bands, hidden and distant frames and ratio lock",()=>{
  const a=shape("a",60,0,160,90),b=shape("b",80,150,120,85);
  const index=new SceneProjection(board([a,b,shape("hidden",0,150,156,80),shape("far",740,150,156,80)]));
  index.setHidden(new Set(["hidden"]));
  for(const z of [.5,1,2]){
    const snap=index.prepareResize("b",view,z);
    for(const [pixels,locked] of [[10,false],[8,true],[14,true],[16,false]] as const){
      const out=snap.resolve(b,"e",p(40+pixels/z,3),false) as ShapeObject;
      assert.equal(out.width,locked?160:160+pixels/z);assert.equal(out.height,85);
      assert.deepEqual(snap.guides.map(g=>g.axis),locked?["x"]:[]);
    }
  }
  const e=setup(board([a,b]));
  e.select("b");e.down(1,"mouse",p(200,235),"b",false,false,{id:"b",corner:"se",lockRatio:true});
  e.move(1,p(239,264));assert(!e.alignmentGuides);e.cancel();
  const different=index.prepareResize("b",view,1).resolve(b,"e",p(36,0),false) as ShapeObject;
  assert.equal(different.width,160);
});
test("same anchors use wider CSS acquisition and release bands at every zoom",()=>{
  for(const z of [.05,1,16]){
    const t=1024/z,span=64/z,viewport=rect(-100/z,-100/z,2000/z,2000/z);
    const alignment=()=>new DragAlignment(rect(0,0,span,span),viewport,z,
      ()=>[target("fixed",t,640/z,span,span)]);
    const check=(drag:DragAlignment,ideal:number,samples:readonly (readonly [number,boolean])[])=>{
      for(const [css,locked] of samples){
        const raw=ideal-css/z;
        near(drag.resolve(p(raw,0)).x,locked?ideal:raw);
        assert.equal(drag.guides.some(g=>g.axis==="x"),locked);
      }
    };
    check(alignment(),t,[[10.1,false],[10,true],[19.9,true],[20,true],[20.1,false],[11,false],[9.9,true]]);
    check(alignment(),t-span,[[4.1,false],[4,true],[8,true],[8.1,false],[4.1,false],[3.9,true]]);
  }
});
test("close columns switch on deliberate approach, not on jitter around the midpoint",()=>{
  for(const zoom of [.66,1,2]){
    const rows=[shape("a",224,0,638,154),shape("b",220,242,638,154),shape("c",550,556,638,154)];
    const scene=new SceneProjection(board(rows));
    const drag=scene.prepareDrag(["c"],view,zoom).alignment!;
    const at=(x:number)=>550+drag.resolve(p(x-550,-72)).x;
    assert.equal(at(224),224);
    for(const x of [222,221.8,222.2,221.9])assert.equal(at(x),224);
    assert.equal(at(220),220);
    for(const x of [222,222.1,221.9])assert.equal(at(x),220);
    assert.equal(at(224),224);
    for(let step=1;step<=22;step++)at(550-330*step/22);
    assert.equal(at(220),220);
    assert.deepEqual(drag.guides.filter(g=>g.kind==="spacing").map(g=>g.label),["88","88"]);
  }
});
test("a tiny repeated gap and a touching edge can take over from each other without oscillating",()=>{
  const d=new DragAlignment(rect(0,0,100,50),view,1,()=>[target("a",0,0,100,50),target("b",103,0,100,50)]);
  assert.equal(d.resolve(p(203,0)).x,203);
  assert.equal(d.resolve(p(204,0)).x,203);
  assert.equal(d.resolve(p(206,0)).x,206);
  assert.deepEqual(d.guides.filter(g=>g.kind==="spacing").map(g=>g.label),["3","3"]);
  assert.equal(d.resolve(p(205,0)).x,206);
  assert.equal(d.resolve(p(203,0)).x,203);
  assert(!d.guides.some(g=>g.kind==="spacing"));
  assert.equal(d.resolve(p(204,0)).x,203);
});
test("anchor ties are deterministic and the two axes choose independently",()=>{
  const first=target("z",100,45),second=target("a",108,45),raw=p(84,31);
  for(const list of [[first,second],[second,first]]){
    const a=helper(list);assert.deepEqual(a.resolve(raw),p(88,35));
    assert.deepEqual(a.guides.map(g=>[g.axis,g.at,g.targetId]),[["x",108,"a"],["y",45,"z"]]);
    // z is now closer; the previous x latch is still within its release band.
    assert.equal(a.resolve(p(81,31)).x,88);
  }
  const center=helper([target("wide",100,30,60,60)]);
  assert.deepEqual(center.resolve(p(117,54)),p(120,55));assert.deepEqual(center.guides.map(g=>g.at),[130,60]);
  const side=helper([target("wide",100,34,60,60)]);assert.equal(side.resolve(p(97,0)).x,100);
  const stationary=helper([target("other",70,3)]);assert.equal(stationary.resolve(p(48,0)).y,0);
  const tied=helper([target("distant",100,600),target("nearby",100,30)]);
  assert.equal(tied.resolve(p(77,0)).x,80);
  assert.equal(tied.guides[0].targetId,"nearby");
});
test("either edge and the center of a dragged box can meet every anchor of a neighbor on both axes",()=>{
  const fixed=target("fixed",100,100,60,60);
  for(const x of [0,10,20])for(const y of [0,5,10]){
    for(const targetX of [100,130,160])for(const targetY of [100,130,160]){
      const a=helper([fixed]),ideal=p(targetX-x,targetY-y);
      assert.deepEqual(a.resolve(p(ideal.x-1,ideal.y+1)),ideal);
      assert.deepEqual(a.guides.map(g=>[g.kind,g.axis,g.at]),[["alignment","x",targetX],["alignment","y",targetY]]);
    }
  }
});

const oriented=(axis:"x"|"y",along:number,across:number):Point=>axis==="x"?p(along,across):p(across,along);
test("two boxes recover each matching edge or center on return, with or without grid snapping",()=>{
  for(const axis of ["x","y"] as const)for(const anchor of [0,1,2])for(const pattern of ["none","grid"] as const){
    const start=p(66,44),original=shape("a",0,0,132,88);
    const other={...shape("b",0,0,axis==="x"?176:132,axis==="y"?132:88),at:oriented(axis,-anchor*22,264)};
    const e=setup(board([original,other])),doc=e.doc;
    const guides=()=>e.alignmentGuides?.map(g=>g.kind==="alignment"&&[g.axis,g.source,g.edge,g.at]);
    const expected=[[axis,anchor,anchor,anchor*start[axis]]];
    e.setSnapping(true,pattern);
    e.down(1,"mouse",start,"a",false);assert(!e.alignmentGuides);
    e.move(1,{...start,[axis]:start[axis]+44});
    const end={...start,[axis]:start[axis]+(pattern==="grid"?4:0)};
    e.move(1,end);assert.deepEqual(guides(),expected);
    e.setMoveCenterSnap(true);assert.deepEqual(guides(),anchor===1?expected:[]);
    e.setMoveCenterSnap(false);assert.deepEqual(guides(),expected);
    e.setMoveBypass(true);assert.deepEqual(guides(),[]);
    e.setMoveBypass(false);assert.deepEqual(guides(),expected);
    e.up(1,end);assert.equal(e.doc,doc);assert.equal(e.history.past.length,0);assert(!e.alignmentGuides);
  }
});

test("one reference can switch between both edges and the center without a detour",()=>{
  for(const axis of ["x","y"] as const)for(const zoom of [.5,1,2]){
    const fixed={id:"fixed",bounds:{min:oriented(axis,100,300),max:oriented(axis,244,366)}};
    const drag=new DragAlignment({min:p(0,0),max:oriented(axis,132,66)},view,zoom,()=>[fixed]);
    for(const [raw,i] of [[100,0],[103,0],[106,1],[109,1],[112,2],[109,2],[106,1],[103,1],[100,0]] as const){
      assert.deepEqual(drag.resolve(oriented(axis,raw,0)),oriented(axis,100+i*6,0));
      assert.deepEqual(drag.guides.map(g=>g.kind==="alignment"&&[g.source,g.edge,g.at]),[[i,i,100+i*72]]);
    }
  }
});

test("one-pixel steps reach an exact center or size without alternating at the midpoint",()=>{
  const source=shape("a",0,0,132,66),ref=shape("b",100,160,134,66),wide=shape("c",260,0,135,66);
  const scene=new SceneProjection(board([source,ref,wide]));
  const drag=scene.prepareDrag(["a"],view,1).alignment!,resize=scene.prepareResize("a",view,1);
  for(const [offset,expected] of [[0,0],[.51,0],[1,1],[.49,1],[0,0]]){
    assert.equal(drag.resolve(p(100+offset,0)).x,100+expected);
    const sized=resize.resolve(source,"e",p(2+offset,0),false);
    assert(sized?.kind==="shape");assert.equal(sized.width,134+expected);
  }
});

test("a grid drag back to its starting cell shows all three gaps, without moving the flow node or adding history",()=>{
  for(const axis of ["x","y"] as const)for(const zoom of [1,2.46,4])for(const index of [0,1,2,3]){
    const at=(along:number,across:number)=>oriented(axis,along,across);
    const nodes=["a","b","c","d"].map((id,i)=>({...shape(id,0,0,axis==="x"?66:132,axis==="y"?66:132),at:at(i*88,0)}));
    const e=setup(board(nodes),{zoom,offset:p(0,0)}),original=e.doc;
    const pointer=(cross:number)=>at((index*88+33)*zoom,(66+cross)*zoom);
    const gaps=()=>e.alignmentGuides?.filter(g=>g.kind==="spacing").map(g=>[g.axis,g.from,g.to,g.label]);
    e.setSnapping(true,"grid");e.down(1,"mouse",pointer(0),nodes[index].id,false);
    assert(!e.alignmentGuides);
    for(const cross of [22,-22]){
      e.move(1,pointer(cross));
      assert.deepEqual(gaps(),[]);
      e.move(1,pointer(cross/4));
      assert.deepEqual(gaps(),[66,154,242].map(start=>[axis,start,start+22,"22"]));
      assert.equal(e.alignmentGuides!.filter(g=>g.kind==="alignment"&&g.paired&&g.count===4).length,2);
      assert.equal(e.preview!.objects.size,0);
    }
    e.setMoveCenterSnap(true);assert.deepEqual(gaps(),[]);
    e.setMoveCenterSnap(false);assert.equal(gaps()?.length,3);
    e.setMoveBypass(true);assert.deepEqual(gaps(),[]);
    e.setMoveBypass(false);assert.equal(gaps()?.length,3);
    e.up(1,pointer(0));assert(!e.alignmentGuides);assert.equal(e.history.past.length,0);assert.equal(e.doc,original);
  }
});

test("spacing follows the aligned column through the entire perpendicular hold band",()=>{
  const targets=[1,2,3].map(i=>target(String(i),0,i*88,132,66));
  for(const zoom of [.1,1,2.46]){
    const d=new DragAlignment(rect(0,-100,132,66),view,zoom,()=>targets);
    const gaps=()=>d.guides.filter(g=>g.kind==="spacing").map(g=>[g.at,g.from,g.to]);
    assert.deepEqual(d.resolve(p(0,100)),p(0,100));
    const expected=gaps();assert.equal(expected.length,3);
    for(const dx of [8,-14,19]){
      assert.deepEqual(d.resolve(p(dx/zoom,100+1/zoom)),p(0,100));
      assert.deepEqual(gaps(),expected);
    }
    assert.deepEqual(d.resolve(p(0,0)),p(0,0));assert.deepEqual(gaps(),[]);
  }
});

test("offset columns cannot attract, continue or retain a ruler through a shared sliver",()=>{
  for(const axis of ["x","y"] as const){
    const box=(i:number,offset:number,width=132):Rect=>({
      min:oriented(axis,i*88,offset),max:oriented(axis,i*88+66,offset+width)});
    const pair=[{id:"a",bounds:box(1,0)},{id:"b",bounds:box(2,0)}];
    for(const offset of [-131,-22,22,131]){
      const d=new DragAlignment(box(-1,offset),view,1,()=>pair);
      const raw=oriented(axis,86,0);
      assert.deepEqual(d.resolve(raw),raw);assert(!d.guides.some(g=>g.kind==="spacing"));
    }
    const drag=new DragAlignment(box(-1,0),view,1,()=>[...pair,{id:"other",bounds:box(3,22)}]);
    assert.deepEqual(drag.resolve(oriented(axis,86,0)),oriented(axis,88,0));
    assert.deepEqual(drag.guides.filter(g=>g.kind==="spacing").map(g=>g.from),[66,154]);
    assert(!drag.displayedGuides(oriented(axis,0,22),()=>undefined).some(g=>g.kind==="spacing"));
    // A narrower fourth box with the same leading edge still extends the sequence.
    const narrow=new DragAlignment(box(-1,0),view,1,()=>[...pair,{id:"narrow",bounds:box(3,0,40)}]);
    narrow.resolve(oriented(axis,88,0));
    const gauges=narrow.guides.filter(g=>g.kind==="spacing");
    assert.deepEqual(gauges.map(g=>g.from),[66,154,242]);
    assert(gauges.every(g=>g.at>0&&g.at<40));
    // Small deviations on opposite sides must not accumulate along the run.
    const drift=[4,4,-4].map((offset,i)=>({id:String(i),bounds:box(i+1,offset)}));
    const uneven=new DragAlignment(box(-1,0),view,1,()=>drift);
    uneven.resolve(oriented(axis,88,0));
    assert.deepEqual(uneven.guides.filter(g=>g.kind==="spacing").map(g=>g.from),[66,154]);
  }
});

test("extending a gap must leave room for the whole moving box on the opposite side",()=>{
  const items=[target("a",40,0),target("b",82,0),target("c",137,0)];
  for(const direction of [1,-1]){
    const d=helper(items.map(({id,bounds})=>target(id,direction*bounds.min.x,0)));
    const raw=p(direction*122,0);
    assert.deepEqual(d.resolve(raw),raw);assert(!d.guides.some(g=>g.kind==="spacing"));
  }
});

test("unequal-size objects snap before, between and after adjacent neighbors on either axis, with two equal edge gaps",()=>{
  for(const axis of ["x","y"] as const){
    const box=(start:number,length:number):Rect=>({min:oriented(axis,start,0),max:oriented(axis,start+length,24)});
    const first={id:"a",bounds:box(180,40)},second={id:"b",bounds:box(300,60)};
    for(const targets of [[first,second],[second,first]]){
      for(const [ideal,spans] of [[80,[[100,180],[220,300]]],[250,[[220,250],[270,300]]],[440,[[220,300],[360,440]]]] as const){
        const drag=new DragAlignment(box(0,20),view,1,()=>targets);
        assert.deepEqual(drag.resolve(oriented(axis,ideal-3,0)),oriented(axis,ideal,0));
        assert.deepEqual(drag.guides.filter(g=>g.kind==="spacing").map(g=>[g.axis,g.from,g.to,g.at]),
          spans.map(([from,to])=>[axis,from,to,12])); // Split the 24 px lane between the two edge guides.
      }
    }
  }
});
test("spacing uses screen acquisition and release distances, including reversal and a stationary Alt bypass",()=>{
  for(const z of [.05,1,16]){
    const box=(x:number,w:number)=>rect(x/z,0,w/z,40/z);
    const drag=new DragAlignment(box(0,48),rect(-200/z,-100/z,1000/z,400/z),z,
      ()=>[{id:"a",bounds:box(48,64)},{id:"b",bounds:box(160,80)}]);
    const ideal=288/z;
    for(const [css,locked] of [[4.1,false],[4,true],[-8,true],[-8.1,false],[-5,false],[-3,true]] as const){
      const raw=ideal+css/z,resolved=drag.resolve(p(raw,0)).x;
      near(resolved,locked?ideal:raw);
      // At 16x the unlocked pointer can still round to the exact same world unit.
      const gaps=drag.guides.filter(g=>g.kind==="spacing").map(g=>g.to-g.from);
      assert.deepEqual(gaps,Math.round(resolved)===ideal?[48/z,48/z]:[]);
    }
    const raw=p(ideal+3/z,0);assert.deepEqual(drag.resolve(raw,true),raw);assert.equal(drag.guides.length,0);
    near(drag.resolve(raw).x,ideal);assert.deepEqual(drag.resolve(p(0,0)),p(0,0));
    // The old spacing must disappear, but the original touching edges and row still line up.
    assert.deepEqual(drag.guides.map(g=>g.kind==="alignment"&&[g.axis,g.source,g.edge]),
      [["x",2,0],["y",0,0],["y",2,2]]);
  }
});
test("a fourth element continues the existing edge gap at either end of a run",()=>{
  const row=[target("a",100,0,40,10),target("b",160,0,100,10),target("c",280,0,80,10)];
  for(const [pointer,left,gaps] of [[57,60,[[80,100],[140,160],[260,280]]],[378,380,[[140,160],[260,280],[360,380]]]] as const){
    const drag=helper(row);assert.equal(drag.resolve(p(pointer,0)).x,left);
    assert.deepEqual(drag.guides.filter(g=>g.kind==="spacing").map(g=>[g.from,g.to]),gaps);
  }
});
test("spacing requires adjacent neighbors with a shared visible row, and keeps hidden layers and the moving selection out",()=>{
  const rows=[shape("a",180,0,40,30),shape("b",300,0,60,30),shape("obstacle",380,0),shape("s",0,0)];
  const index=new SceneProjection(board(rows));
  const solve=()=>index.prepareDrag(["s"],view,1).alignment!;
  let a=solve();assert.equal(a.resolve(p(438,0)).x,438);assert(!a.guides.some(g=>g.kind==="spacing"));
  index.setHidden(new Set(["obstacle"]));a=solve();assert.equal(a.resolve(p(438,0)).x,440);
  index.setHidden(new Set(["b","obstacle"]));a=solve();assert.equal(a.resolve(p(438,0)).x,438);
  const disjoint=helper([target("left",180,-8,40,10),target("right",300,8,60,10)]);
  assert.equal(disjoint.resolve(p(438,0)).x,438);assert(!disjoint.guides.some(g=>g.kind==="spacing"));
  const selected=new SceneProjection(board(rows.slice(0,2).concat(rows[3]))).prepareDrag(["a","s"],view,1).alignment!;
  selected.resolve(p(438,0));assert(!selected.guides.some(g=>g.kind==="spacing"));
});
test("the actual multi-selection preview, release and undo use the same measured gutters",()=>{
  const rows=[shape("a",0,0,20,20),shape("b",30,0,10,20),shape("left",100,0,140,30),shape("right",390,0,90,30)];
  const e=setup(board(rows)),initial=encode(e.doc);
  e.select("a");e.select("b",true);e.down(1,"mouse",p(10,10),"a",false);
  const end=p(302,10);e.move(1,end);
  const rulers=()=>e.alignmentGuides?.filter(g=>g.kind==="spacing").map(g=>[g.from,g.to]);
  assert.deepEqual(rulers(),[[240,295],[335,390]]);
  assert.deepEqual((e.preview!.objects.get("a") as ShapeObject).at,p(295,0));
  assert.deepEqual((e.preview!.objects.get("b") as ShapeObject).at,p(325,0));
  assert.equal(encode(e.doc),initial);assert.equal(e.history.past.length,0);
  e.setMoveBypass(true);assert.deepEqual(rulers(),[]);assert.deepEqual((e.preview!.objects.get("a") as ShapeObject).at,p(292,0));
  e.setMoveBypass(false);assert.deepEqual(rulers(),[[240,295],[335,390]]);
  e.up(1,end);assert(!e.alignmentGuides?.length);assert.equal(e.history.past.length,1);
  assert.deepEqual((e.doc.objects.a as ShapeObject).at,p(295,0));assert.deepEqual((e.doc.objects.b as ShapeObject).at,p(325,0));
  assert.deepEqual(e.doc.objects.left,rows[2]);assert.deepEqual(e.doc.objects.right,rows[3]);
  const moved=encode(e.doc);e.undo();assert.equal(encode(e.doc),initial);e.redo();assert.equal(encode(e.doc),moved);
});
test("spacing rulers stay in the clear part of a row and cannot cross a covering element",()=>{
  const pair=[target("a",180,0,40,10),target("b",300,0,60,10)];
  const partial=target("block",380,0,20,6),drag=helper([...pair,partial]);
  assert.equal(drag.resolve(p(438,0)).x,440);
  assert.deepEqual(drag.guides.filter(g=>g.kind==="spacing").map(g=>g.at),[8,8]);
  const covered=helper([...pair,target("cover",130,-5,260,25)]);
  assert.equal(covered.resolve(p(438,0)).x,438);assert(!covered.guides.some(g=>g.kind==="spacing"));
});

test("center alignment leaves node interiors clear and both equal gaps readable, in rows and columns",()=>{
  for(const axis of ["x","y"] as const){
    const box=(along:number,across:number,length:number,height:number):Rect=>({
      min:oriented(axis,along,across),max:oriented(axis,along+length,across+height)});
    const neighbors=[{id:"first",bounds:box(70,67,158,150)},{id:"second",bounds:box(298,67,158,150)}];
    const drag=new DragAlignment(box(0,0,144,90),view,1,()=>neighbors);
    assert.deepEqual(drag.resolve(oriented(axis,524,96)),oriented(axis,526,97));
    const alignment=drag.guides.find(g=>g.kind==="alignment")!;
    assert.equal(alignment.at,142);assert.equal(alignment.source,1);assert.equal(alignment.edge,1);
    assert.equal(alignment.count,3);
    assert.deepEqual(alignment.runs,[{min:66,max:68},{min:230,max:296},{min:458,max:524},{min:672,max:674}]);
    const rulers=drag.guides.filter(g=>g.kind==="spacing");
    assert.deepEqual(rulers.map(g=>[g.from,g.to,g.at,g.label]),[[228,298,179,"70"],[456,526,179,"70"]]);
    drag.resolve(oriented(axis,527,99));
    assert.deepEqual(drag.guides.filter(g=>g.kind==="spacing").map(g=>g.at),[179,179]);
  }
});

test("parallel guides yield the measured gaps to the rulers when a row is too thin to separate them",()=>{
  const row=[target("a",100,0,40,10),target("b",160,0,100,10)];
  const drag=helper(row);
  assert.deepEqual(drag.resolve(p(278,0)),p(280,0));
  const align=drag.guides.find(g=>g.kind==="alignment")!,gaps=drag.guides.filter(g=>g.kind==="spacing");
  assert.equal(gaps.length,2);assert.equal(align.at,gaps[0].at);
  for(const ruler of gaps)assert(align.runs.every(run=>run.max<=ruler.from||run.min>=ruler.to));
});
test("one drag can match distinct horizontal and vertical gaps at once",()=>{
  const drag=helper([target("left",40,210,50,20),target("right",170,210,30,20),
    target("above",115,110,35,30),target("below",115,290,35,20)]);
  assert.deepEqual(drag.resolve(p(118,208)),p(120,210));
  assert.deepEqual(drag.guides.map(g=>[g.kind,g.axis,g.to-g.from]),
    [["spacing","x",30],["spacing","x",30],["spacing","y",70],["spacing","y",70]]);
});
test("a gap that cannot be bisected with an integer translation does not advertise equal spacing",()=>{
  const e=setup(board([shape("a",0,0),shape("left",100,0,50,20),shape("right",211,0,50,20)]));
  e.select("a");e.down(1,"mouse",p(10,5),"a",false);e.move(1,p(179,5));
  assert.deepEqual((e.preview!.objects.get("a") as ShapeObject).at,p(169,0));
  assert(!e.alignmentGuides?.some(g=>g.kind==="spacing"));
});
test("visible distant objects snap on both axes, and long guides stay clear of intervening objects",()=>{
  for(const zoom of [.005,.01,.05,1,16]){
    const scaled=(id:string,x:number,y:number,w:number,h:number)=>shape(id,x/zoom,y/zoom,w/zoom,h/zoom);
    const rows=[scaled("moving",48,64,64,32),scaled("below",208,944,48,32),scaled("right",1728,192,64,32),
      scaled("between",96,496,320,64)];
    const index=new SceneProjection(board(rows)),viewport=rect(0,0,1920/zoom,1080/zoom);
    const drag=index.prepareDrag(["moving"],viewport,zoom).alignment!;
    const delta=drag.resolve(p(93/zoom,93/zoom));
    near(delta.x,96/zoom);near(delta.y,96/zoom);
    assert.deepEqual(drag.guides.map(g=>[g.kind,g.axis,g.targetId]),[["alignment","x","below"],["alignment","y","right"]]);
    const vertical=drag.guides[0];assert(vertical.kind==="alignment");
    assert(vertical.runs.every(run=>run.max<=496/zoom||run.min>=560/zoom));
    assert([250,700].every(y=>vertical.runs.some(run=>run.min<y/zoom&&run.max>y/zoom)));
  }
});
test("a distant edge stays locked as the selection slides along it past the entry band",()=>{
  const index=new SceneProjection(board([shape("moving",0,0,60,20),shape("fixed",180,740,6,20)]));
  const drag=index.prepareDrag(["moving"],rect(0,0,1000,1000),1).alignment!;
  assert.deepEqual(drag.resolve(p(172,0)),p(180,0));
  assert.deepEqual(drag.resolve(p(199,330)),p(180,330));
  assert.deepEqual(drag.guides.map(g=>[g.axis,g.targetId]),[["x","fixed"]]);
  assert.deepEqual(drag.resolve(p(201,400)),p(201,400));
  assert.deepEqual(drag.guides,[]);
});
test("Shift switches a moving selection to center lines in place, preserves Alt bypass, and commits the locked position",()=>{
  const e=setup(board([shape("a",0,0,20,20),shape("b",40,0,20,20),
    shape("below",400,650,76,20),shape("right",760,8,44,20)]));
  const original=encode(e.doc),start=p(10,10),edge=p(410,10),along=p(435,342);
  e.select("a");e.select("b",true);e.down(1,"mouse",start,"a",false);e.move(1,edge);
  const preview=()=>["a","b"].map(id=>(e.preview!.objects.get(id) as ShapeObject).at);
  assert.deepEqual(preview(),[p(400,0),p(440,0)]);
  e.setMoveCenterSnap(true);
  assert(e.alignmentCentersOnly);
  assert.deepEqual(preview(),[p(408,8),p(448,8)]);
  assert.deepEqual(e.alignmentGuides?.map(g=>g.kind==="alignment"&&[g.axis,g.source,g.edge,g.targetId]),
    [["x",1,1,"below"],["y",1,1,"right"]]);
  e.setMoveBypass(true);assert.deepEqual(preview(),[p(400,0),p(440,0)]);assert.deepEqual(e.alignmentGuides,[]);
  e.setMoveBypass(false);assert.deepEqual(preview(),[p(408,8),p(448,8)]);
  e.move(1,along,true);assert.deepEqual(preview(),[p(408,332),p(448,332)]);
  e.setMoveCenterSnap(false);assert(!e.alignmentCentersOnly);
  assert.deepEqual(preview(),[p(408,332),p(448,332)]);
  assert.equal(encode(e.doc),original);
  e.up(1,along);assert.equal(e.history.past.length,1);
  assert.deepEqual((e.doc.objects.a as ShapeObject).at,p(408,332));
  e.undo();assert.equal(encode(e.doc),original);
});
test("per-axis visibility, clipped guides and bypass all release stale targets",()=>{
  const t=target("fixed",100,100),a=helper([t],1,rect(0,0,160,112));
  assert.equal(a.resolve(p(77,18)).x,80);
  assert.equal(a.guides[0].from,14);assert.equal(a.guides[0].to,112);
  assert.equal(a.resolve(p(75,5)).x,80);assert.equal(a.resolve(p(71,5)).x,71);
  a.resolve(p(77,18));assert.deepEqual(a.resolve(p(77,18),true),p(77,18));assert.deepEqual(a.guides,[]);
  assert.equal(a.resolve(p(75,18)).x,75);assert.equal(a.resolve(p(78,18)).x,80);
  assert.deepEqual(a.resolve(p(0,0)),p(0,0));assert.deepEqual(a.guides,[]);
  a.resolve(p(400,400));assert.deepEqual(a.guides,[]);
  const clipped=helper([target("partial",150,44,80,20)],1,rect(0,0,160,160));
  clipped.resolve(p(178,42));assert(!clipped.guides.some(g=>g.at===190),"offscreen target center is not a guide");
});
test("ordinary snapped group move uses one preview and one history frame for nodes, internal manual bends and crossing bound endpoints",()=>{
  const e=setup(),old=encode(e.doc),beforeCross=e.doc.objects.cross,from=p(60,85),end=p(107,107);
  e.select("a");e.select("b",true);e.down(9,"mouse",from,"a",false);e.move(9,end);
  assert.equal(e.history.past.length,0);assert.equal(encode(e.doc),old);assert.equal(e.alignmentGuides!.length,2);
  const expect=moveObjects(planMove(e.doc,["a","b"]),p(50,24));assert.deepEqual(e.preview!.objects,expect);
  const projected=buildScene(e.doc,e.preview),cross=projected.find(g=>g.id==="cross")!;
  const route=cross.items[0];assert(route.kind==="path");
  assert.deepEqual(route.points[0],p(220,109));
  e.up(9,end);assert.equal(e.history.past.length,1);assert(!e.alignmentGuides?.length);
  const after=e.doc;assert.deepEqual((after.objects.a as ShapeObject).at,p(90,94));assert.deepEqual((after.objects.b as ShapeObject).at,p(180,94));
  const internal=after.objects.internal as Connector,external=after.objects.cross as Connector;
  assert.deepEqual(internal.waypoints,[p(146,79),p(164,79)]);assert.equal(external,beforeCross);
  assert.deepEqual(resolveEndpoint(after,external.from),p(220,109));assert.deepEqual(resolveEndpoint(after,external.to),p(400,243));
  const saved=encode(after);assert.equal(encode(decodeProject(saved).document),saved);e.undo();assert.equal(encode(e.doc),old);e.redo();assert.equal(encode(e.doc),saved);
});
test("a snapped mixed selection translates every origin together while preserving curve handles, pressure, image assets and topic structure",()=>{
  const sample=decodeProject(readFileSync(new URL("../docs/fixtures/M5S-Cubic-Paths.mgcanvas",import.meta.url),"utf8"));
  const base=sample.document,ids=base.order.filter(id=>base.objects[id].kind!=="connector");
  const bounds=buildScene(base,undefined,ids).map(group=>alignmentBounds(base.objects[group.id],group.bounds));
  const right=Math.max(...bounds.map(b=>b.max.x)),wall=shape("alignment-target",right+45,0,60,60);
  const doc={...base,order:[...base.order,wall.id],objects:{...base.objects,[wall.id]:wall}};
  const e=setup(doc),vault=new AssetVault(sample.assets),original=encodeProject(e.doc,vault);
  ids.forEach((id,i)=>e.select(id,i>0));
  const grab=p(-175,-100),end=p(-132,-100),expected=moveObjects(planMove(e.doc,ids),p(45,0));
  e.down(3,"mouse",grab,"flow-submit",false);e.move(3,end);
  assert.deepEqual(e.preview!.objects,expected);assert.equal(e.alignmentGuides?.find(g=>g.axis==="x")?.targetId,wall.id);
  assert.equal(encodeProject(e.doc,vault),original);assert.equal(e.history.past.length,0);e.up(3,end);
  for(const id of ids){assert(expected.has(id),id);assert.deepEqual(e.doc.objects[id],expected.get(id),id);}
  assert.deepEqual(e.doc.objects[wall.id],wall);assert.equal(e.history.past.length,1);
  const encoded=encodeProject(e.doc,vault),reopened=decodeProject(encoded);
  assert.equal(encodeProject(reopened.document,new AssetVault(reopened.assets)),encoded);
  e.undo();assert.equal(encodeProject(e.doc,vault),original);
});
test("pointer-up samples, stationary Alt toggles, zero-net moves and programmatic exact moves use the requested delta",()=>{
  const e=setup();e.select("a");const start=p(60,85),end=p(107,85);
  e.down(1,"mouse",start,"a",false);e.move(1,end);assert.equal((e.preview!.objects.get("a") as ShapeObject).at.x,90);
  e.setMoveBypass(true);assert.equal((e.preview!.objects.get("a") as ShapeObject).at.x,87);assert.deepEqual(e.alignmentGuides,[]);
  e.setMoveBypass(false);assert.equal((e.preview!.objects.get("a") as ShapeObject).at.x,90);e.up(1,end,undefined,false,true);
  assert.deepEqual((e.doc.objects.a as ShapeObject).at,p(87,70));e.undo();
  e.down(1,"mouse",start,"a",false);e.up(1,end);assert.deepEqual((e.doc.objects.a as ShapeObject).at,p(90,70));e.undo();
  e.down(1,"mouse",start,"a",false);e.move(1,end);e.up(1,start);assert.equal(e.history.past.length,0);
  assert(e.moveSelection(p(47,0)));assert.deepEqual((e.doc.objects.a as ShapeObject).at,p(87,70));
  e.undo();assert(e.transformSelection({x:87,y:70}));assert.deepEqual((e.doc.objects.a as ShapeObject).at,p(87,70));
});
test("cancel, capture loss, second contact, tool/camera/selection and board changes discard guides and late releases",()=>{
  for(const reason of ["cancel","capture","pinch","tool","camera","selection","open"]){
    const e=setup(),old=encode(e.doc);e.select("a");
    e.down(1,"touch",p(60,85),"a",false);e.move(1,p(107,85));assert(e.alignmentGuides!.length);
    if(reason==="cancel")e.cancel();if(reason==="capture")e.pointerCancelled(1);
    if(reason==="pinch"){e.down(2,"touch",p(205,180),undefined,false);e.move(2,p(225,213));assert(e.camera.zoom>1);e.up(2,p(225,213));}
    if(reason==="tool")e.setTool("hand");if(reason==="camera")e.setCamera({...cam,zoom:2});
    if(reason==="selection")e.select("target");if(reason==="open")e.open(one,true);
    assert(!e.alignmentGuides?.length);assert.equal(e.preview,undefined);e.up(1,p(110,85));
    assert.equal(encode(e.doc),old);assert.equal(e.history.past.length,0);
  }
});
test("targets are visible committed objects, excluding the drag set, connectors, preview-only IDs and collapsed topics",()=>{
  const a=shape("a",0,0),off=shape("off",100,106),edge:Connector={...one.objects.internal as Connector,id:"line",
    from:{kind:"free",point:p(100,40)},to:{kind:"free",point:p(160,80)},waypoints:[]};
  const doc=board([a,off,edge]),index=new SceneProjection(doc),viewport=rect(-10,-10,200,110);
  const phantom=shape("draft",100,45);
  assert(index.overlay({objects:new Map([[phantom.id,phantom]])}).has("draft"));
  const search=index.prepareDrag(["a","line"],viewport,1).alignment!;
  assert.deepEqual(search.resolve(p(78,48)),p(78,48));assert.deepEqual(search.guides,[]);
  assert.equal(index.prepareDrag(["line"],viewport,1).alignment,undefined);
  const selected=index.prepareDrag(["a","off"],view,1).alignment!;
  selected.resolve(p(1,1));assert.deepEqual(selected.guides,[]);
  const map=largeBoard(10).document.objects["m-9"] as MindMap;
  const collapsed={...map,topics:{...map.topics,[map.rootId]:{...map.topics[map.rootId],collapsed:true}}};
  const visible=buildScene(board([map]))[0].bounds,hidden=buildScene(board([collapsed]))[0].bounds;
  assert(visible.max.x-hidden.max.x>10);const offset=p(visible.max.x-20-2,(hidden.max.y+hidden.min.y)/2);
  const expanded=new SceneProjection(board([a,map])).prepareDrag(["a"],view,1).alignment!;
  assert.equal(expanded.resolve(offset).x,visible.max.x-20);assert.equal(expanded.guides.find(g=>g.axis==="x")!.targetId,map.id);
  const folded=new SceneProjection(board([a,collapsed])).prepareDrag(["a"],view,1).alignment!;
  assert.equal(folded.resolve(offset).x,offset.x);assert(!folded.guides.some(g=>g.axis==="x"));
});
test("rotated outline edges match explicit alignment geometry and the indexed motion plan matches the original scan",()=>{
  const tri:ShapeObject={...shape("tri",60,60,100,50),shape:"triangle",rotation:-Math.PI/4};
  const doc=board([tri,shape("a",-80,60)]),group=buildScene(doc)[0],bounds=alignmentBounds(tri,group.bounds);
  const xs=[p(50,0),p(100,50),p(0,50)].map(pt=>localToWorld(pt,tri).x);
  near(bounds.min.x,Math.min(...xs));assert(bounds.min.x>group.bounds.min.x+.1);
  const aligned=new SceneProjection(doc).prepareDrag(["a"],view,1).alignment!;
  near(aligned.resolve(p(bounds.min.x+60-2,0)).x,bounds.min.x+60);
  const extra:Connector={...one.objects.internal as Connector,id:"free",from:{kind:"free",point:p(3,4)},to:{kind:"free",point:p(100,75)}};
  const many=board([...Object.values(one.objects),extra]),idx=new SceneProjection(many);
  for(const selected of [["a"],["a","b"],["a","b","cross","free"],["internal","free"],many.order]){
    const indexed=moveObjects(idx.prepareDrag(selected,view,1).plan,p(7,-13)),baseline=moveObjects(planMove(many,selected),p(7,-13));
    assert.deepEqual(indexed,baseline);
  }
});
test("1920 × 1080 at 5%: 20,000 distant ordinary shapes change neither per-sample visits nor snapped positions and guides",()=>{
  const result=verifyLowZoomAccess();
  assert.equal(result.extended.objects-result.baseline.objects,20000);assert.equal(result.extended.farLookups,0);
});
test("dense or overwide regions fall back to raw movement and regular local samples never enumerate a large document",()=>{
  const dense=board(Array.from({length:600},(_,i)=>shape("n"+i,50+i%10,50)));
  const busy=new SceneProjection(dense).prepareDrag(["n0"],view,1).alignment!;
  assert.deepEqual(busy.resolve(p(3,5)),p(3,5));assert.deepEqual(busy.guides,[]);
  const width=2_200_000;
  const broad=new SceneProjection(board([shape("wide",0,0,width,5000),shape("n",width+24,60)]));
  const full=broad.prepareDrag(["wide"],rect(-100,-100,width+1000,6000),1).alignment!;
  assert.deepEqual(full.resolve(p(22,10)),p(22,10));assert.deepEqual(full.guides,[]);
  const source=largeBoard(6000).document;let reads=0,watch=false;
  const guarded={...source,objects:new Proxy(source.objects,{
    get(target,key){if(watch)reads++;return Reflect.get(target,key);},
    ownKeys(target){assert(!watch,"enumerated the full board during drag");return Reflect.ownKeys(target);}
  })};
  const idx=new SceneProjection(guarded);watch=true;
  const drag=idx.prepareDrag(["s-0","s-1"],rect(0,0,800,550),1);
  for(let i=0;i<50;i++)drag.alignment!.resolve(p(36+i%6,12+i%8));
  assert(reads>0&&reads<50*100);assert.equal(drag.plan.movers.length,2);
});
