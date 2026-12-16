import { test } from "node:test";
import assert from "node:assert/strict";
import { worldToScreen } from "../core/geometry.ts";
import { EditorSession } from "../session/editor.ts";
import { cornerPoint,hitResizeHandle,resizeAroundOpposite } from "../session/resize.ts";
import { SceneProjection } from "../scene/projector.ts";
import { mixed } from "./fixtures/mixed.ts";
const p=(x:number,y:number)=>({x,y});
function approx(a:{x:number;y:number},b:{x:number;y:number}){assert(Math.abs(a.x-b.x)+Math.abs(a.y-b.y)<1e-8);}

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
