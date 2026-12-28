import assert from "node:assert/strict";
import {test} from "node:test";
import {dragDamage} from "../app/drag-damage.ts";
import type {BoardDocument,BoardObject,ImageObject} from "../core/document.ts";
import type {SnapGuide} from "../renderers/canvas2d/snap-guides.ts";
import {SceneProjection} from "../scene/projector.ts";
import {box} from "./fixtures/viewport-access.ts";

const camera={offset:{x:0,y:0},zoom:1};
const photo=(x:number,y:number):ImageObject=>({
  kind:"image",id:"photo",assetId:"img",at:{x,y},width:76,height:43,rotation:0
});
function setup(...items:BoardObject[]){
  const doc:BoardDocument={id:"drag",theme:"paper",schemaVersion:2,order:items.map(o=>o.id),
    objects:Object.fromEntries(items.map(o=>[o.id,o])),
    assets:{img:{id:"img",mime:"image/png",pixelWidth:76,pixelHeight:43}}};
  const projector=new SceneProjection(doc);
  const pose=(...objects:BoardObject[])=>projector.overlay({objects:new Map(objects.map(o=>[o.id,o]))});
  return {projector,pose};
}

test("damage at the lower-right corner includes complete backing pixels at fractional DPR",()=>{
  const {projector,pose}=setup(photo(1840,1000));
  const offset={x:.3,y:-.1},width=1921,height=1081;
  for(const ratio of [1.25,1.5,2.625]){
    const area=dragDamage(projector,pose(),pose(photo(1870,1030)),{zoom:1,offset},width,height,ratio,"light");
    assert(area);
    assert.equal(area.max.x,Math.ceil(width*ratio)/ratio);
    assert.equal(area.max.y,Math.ceil(height*ratio)/ratio);
    for(const v of [area.min.x,area.min.y,area.max.x,area.max.y]){
      assert(Math.abs(v*ratio-Math.round(v*ratio))<1e-8);
    }
  }
});

test("entering and leaving the viewport repaint only the visible image pose, including its margins",()=>{
  const {projector,pose}=setup(photo(-3000,-1500)),inside=pose(photo(1260,770));
  const expected={min:{x:1208,y:718},max:{x:1388,y:865}};
  for(const outside of [pose(),pose(photo(3000,1900)),pose(photo(1260,-1100))]){
    assert.deepEqual(dragDamage(projector,outside,inside,camera,1920,1080,1,"light"),expected);
    assert.deepEqual(dragDamage(projector,inside,outside,camera,1920,1080,1,"light"),expected);
  }
  const edge=dragDamage(projector,pose(photo(-100,100)),pose(photo(150,100)),camera,1920,1080,1,"light");
  assert.equal(edge?.min.x,0);
});

test("an offscreen pair still repaints its selection frame across the viewport",()=>{
  const {projector,pose}=setup(box("a",-500,100),box("b",2500,100));
  const moved=pose(box("a",-500,130),box("b",2500,130));
  const area=dragDamage(projector,pose(),moved,camera,1920,1080,1,"light");
  assert.deepEqual(area,{min:{x:0,y:48},max:{x:1920,y:225}});
});

test("offscreen alignment runs do not enlarge the clip or bridge disjoint runs across the screen",()=>{
  const {projector,pose}=setup(photo(960,520));
  const damage=(before:SnapGuide[],after:SnapGuide[])=>dragDamage(projector,pose(),pose(photo(980,540)),
    camera,1920,1080,1,"light",before,after);
  const split={kind:"alignment",axis:"y",source:1,edge:1,count:2,targetId:"b",at:600,from:-800,to:2400,
    runs:[{min:-800,max:-50},{min:1970,max:2400}]} as const;
  const outside:SnapGuide={...split,axis:"x",at:-20,runs:[{min:0,max:1080}]};
  const plain=damage([],[]);
  assert(plain);
  assert.deepEqual(damage([split],[outside]),plain);
  const visible={...split,runs:[split.runs[0],{min:680,max:710},split.runs[1]]};
  assert.deepEqual(damage([visible],[]),{min:{x:676,y:plain.min.y},max:plain.max});
  assert.deepEqual(damage([],[visible]),damage([visible],[]));
});

test("transparent expansions use the full last device pixel and retain the area limit",()=>{
  const edge=setup(photo(1620,930),box("glass",1720,910,350,400,"transparent"));
  const area=dragDamage(edge.projector,edge.pose(),edge.pose(photo(1640,940)),camera,1921,1081,1.25,"dark");
  assert.deepEqual(area?.max,{x:1921.6,y:1081.6});
  const large=setup(photo(1250,800),box("glass",300,90,1600,920,"transparent"));
  assert.equal(dragDamage(large.projector,large.pose(),large.pose(photo(1270,820)),camera,1921,1081,1.25,"light"),undefined);
});
