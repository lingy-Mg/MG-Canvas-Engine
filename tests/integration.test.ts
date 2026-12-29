import { test } from "node:test";
import assert from "node:assert/strict";
import { worldToScreen } from "../core/geometry.ts";
import { EditorSession } from "../session/editor.ts";
import { cornerPoint,hitResizeHandle,hitResizeSide,resizeAroundOpposite,sideGrips } from "../session/resize.ts";
import {textFrame} from "../features/plain-text.ts";
import {newCard,cardLayout} from "../features/card-content.ts";
import { SceneProjection } from "../scene/projector.ts";
import { mixed } from "./fixtures/mixed.ts";
const p=(x:number,y:number)=>({x,y});
function approx(a:{x:number;y:number},b:{x:number;y:number}){assert(Math.abs(a.x-b.x)+Math.abs(a.y-b.y)<1e-8);}

test("edge grips resize one local axis at a time and leave shape connection ports free",()=>{
  for(const zoom of [.25,1,2.5])for(const rotation of [0,.52,Math.PI/2]){
    const box={...mixed.objects["shape-start"],rotation},camera={offset:p(36,61),zoom};
    const grips=sideGrips(box,camera);
    assert.equal(grips.length,4);
    for(const {side,center,horizontal} of grips){
      const port=worldToScreen(cornerPoint(box,side),camera);
      for(const touch of [false,true]){
        assert.equal(hitResizeSide(box,camera,center,touch),side);
        assert.equal(hitResizeSide(box,camera,port,touch),undefined);
      }
      const fixed=cornerPoint(box,side,true);
      const outward="es".includes(side)?1:-1;
      const dx=(horizontal?31:64)*outward,dy=(horizontal?64:31)*outward,c=Math.cos(rotation),s=Math.sin(rotation);
      const change=resizeAroundOpposite(box,side,p(dx*c-dy*s,dx*s+dy*c),true);
      assert.equal(change.width,box.width+(horizontal?31:0));
      assert.equal(change.height,box.height+(horizontal?0:31));
      const after=cornerPoint(change,side,true);
      assert(Math.abs(after.x-fixed.x)<=.501&&Math.abs(after.y-fixed.y)<=.501);
    }
  }
});

test("card grips occupy the edge centers without reserving room for connection ports",()=>{
  const camera={offset:p(20,36),zoom:1.5};
  for(const kind of ["sticky","markdown"] as const){
    const box={...newCard(kind,p(25,50),"内容"),width:186,height:120,rotation:.4};
    for(const {side,center} of sideGrips(box,camera)){
      const middle=worldToScreen(cornerPoint(box,side),camera);
      approx(center,middle);
      for(const touch of [false,true])assert.equal(hitResizeSide(box,camera,middle,touch),side);
    }
  }
});

test("side drags preview a single edit and keep existing text, shape and image semantics",()=>{
  const e=new EditorSession(mixed,{offset:p(0,0),zoom:2});
  for(const id of ["picture","shape-start","note"] as const){
    const item=mixed.objects[id],box=item.kind==="text"?textFrame(item):item;
    const start=worldToScreen(cornerPoint(box,"n"),e.camera),end=p(start.x+128,start.y-52);
    e.select(id);
    const drag=()=>{e.down(1,"mouse",start,id,false,false,{id,corner:"n",lockRatio:true});e.move(1,end);};
    drag();assert(e.preview);e.pointerCancelled(1);
    assert.deepEqual({...e.doc},mixed);assert.equal(e.history.past.length,0);
    drag();e.up(1,end);
    const result=e.doc.objects[id];
    assert(result.kind==="shape"||result.kind==="image"||result.kind==="text");
    assert.equal(result.width,box.width);assert.equal(result.height,box.height+26);
    assert.equal(result.at.y,box.at.y-26);
    if(result.kind==="text")assert.equal(result.heightMode,"fixed");
    assert.equal(e.history.past.length,1);e.undo();assert.deepEqual(e.doc,mixed);
  }
});

test("narrowing a sticky by a side never clips content or changes its height",()=>{
  const card=newCard("sticky",p(0,0),"多行便签的文字要完整保留。".repeat(4));
  const e=new EditorSession({...mixed,objects:{[card.id]:card},order:[card.id]},{offset:p(0,0),zoom:1});
  e.select(card.id);
  e.down(1,"mouse",p(216,100),card.id,false,false,{id:card.id,corner:"e",lockRatio:false});
  e.up(1,p(85,30));
  const next=e.doc.objects[card.id];
  assert(next.kind==="shape"&&next.content);
  assert.equal(next.height,card.height);
  assert(cardLayout({...next,content:next.content}).height<=card.height);
});

test("locked rotated image resize preserves opposite corner and natural aspect in all directions",()=>{
  const b={at:p(-40,72),width:140,height:70,rotation:.45};
  for(const corner of ["se","sw","ne","nw"] as const){
    const fixed=cornerPoint(b,corner,true),move=cornerPoint(b,corner);
    const d=p((move.x-fixed.x)*.5,(move.y-fixed.y)*.5);
    const next=resizeAroundOpposite(b,corner,d,true);
    const anchor=cornerPoint(next,corner,true),tip=cornerPoint(next,corner);
    assert(Number.isInteger(next.at.x)&&Number.isInteger(next.at.y));
    assert(Math.abs(anchor.x-fixed.x)<=.5&&Math.abs(anchor.y-fixed.y)<=.5);
    approx(p(tip.x-anchor.x,tip.y-anchor.y),p(move.x+d.x-fixed.x,move.y+d.y-fixed.y));
    assert(Math.abs(next.width/next.height-2)<1e-9);
    assert(next.width>b.width);
  }
});
test("unlocked resizing changes independent dimensions; touching near a handle uses CSS spacing",()=>{
  const b={at:p(0,0),width:150,height:90,rotation:0},cam={offset:p(59,-33),zoom:.8};
  const nw=worldToScreen(cornerPoint(b,"nw"),cam);
  assert.equal(hitResizeHandle(b,cam,p(nw.x-20,nw.y),true),"nw");
  assert.equal(hitResizeHandle(b,cam,p(nw.x-20,nw.y),false),undefined);
  const next=resizeAroundOpposite(b,"nw",p(-11,-7),false);
  assert.deepEqual(next,{...b,at:p(-11,-7),width:161,height:97});
  const limit=resizeAroundOpposite(b,"nw",p(1000,1000),false);
  assert.equal(limit.width,8);assert.equal(limit.height,8);
  assert.deepEqual(cornerPoint(limit,"nw",true),cornerPoint(b,"nw",true));
});
test("resize gesture previews connected shape changes, commits once, and undo restores",()=>{
  const e=new EditorSession(mixed,{offset:p(20,80),zoom:2});
  const id="shape-start",idLine="link-main",shape=mixed.objects[id];
  e.select(id);
  const anchor=worldToScreen(cornerPoint(shape,"se"),e.camera);
  const end=p(anchor.x+90,anchor.y+48),before=e.doc;
  e.down(1,"mouse",anchor,id,false,false,{id,corner:"se",lockRatio:false});
  e.move(1,end);assert(e.preview);assert.strictEqual(e.doc,before);
  const proj=new SceneProjection(e.doc), patch=proj.overlay(e.preview);
  assert(patch.has(idLine));
  const link=patch.get(idLine)?.items[0];assert(link?.kind==="path");
  const source=p(shape.at.x+shape.width+45,shape.at.y+(shape.height+24)/2);
  approx(link.points[0],source);
  e.up(1,end);assert.equal(e.history.past.length,1);
  assert.equal((e.doc.objects[id] as typeof shape).width,shape.width+45);
  assert.strictEqual(e.doc.objects[idLine],before.objects[idLine]);
  e.undo();assert.strictEqual(e.doc,before);e.redo();
  assert.equal((e.doc.objects[id] as typeof shape).width,shape.width+45);
});
test("second pointer and cancellation during touch resize never commit or leave ghosts",()=>{
  const e=new EditorSession(mixed,{offset:p(0,0),zoom:1}), id="picture", image=mixed.objects.picture;
  e.select(id);const anchor=cornerPoint(image,"se"),move=p(anchor.x+15,anchor.y+9);
  e.down(1,"touch",anchor,id,false,false,{id,corner:"se",lockRatio:true});e.move(1,move);
  assert(e.preview);
  e.down(2,"touch",p(100,140),undefined,false);assert(!e.preview);
  e.move(2,p(110,140));e.up(2,p(110,140));e.move(1,p(600,600));e.up(1,p(600,600));
  assert.equal(e.history.past.length,0);assert.deepEqual(e.doc,mixed);
  e.down(3,"mouse",anchor,id,false,false,{id,corner:"se",lockRatio:true});e.move(3,move);
  e.pointerCancelled(3);assert(!e.preview);assert.equal(e.history.past.length,0);
});
