import assert from "node:assert/strict";
import {test} from "node:test";
import {setImmediate as tick} from "node:timers/promises";
import {ImageCache} from "../app/image-cache.ts";
import {ImageDamage} from "../app/image-damage.ts";
import {SceneProjection} from "../scene/projector.ts";
import type {BoardObject} from "../core/document.ts";
import {cacheFixture,cacheId,cacheHeight,cacheWidth} from "./fixtures/cache-images.ts";
import {box} from "./fixtures/viewport-access.ts";

const camera={zoom:1,offset:{x:0,y:0}};
const projection=(...items:BoardObject[])=>new SceneProjection({id:"images",schemaVersion:2,theme:"paper",
  objects:Object.fromEntries(items.map(o=>[o.id,o])),order:items.map(o=>o.id),
  assets:{asset:{id:"asset",mime:"application/octet-stream",byteLength:32}}});

test("image damage coalesces all visible references, including rotated placements and fractional edge pixels",()=>{
  const damage=new ImageDamage({zoom:.5,offset:{x:10,y:20}},1921,1081,1.25);
  damage.missing("photo",{...box("rotated",100,100,80,40),rotation:Math.PI/2});
  damage.missing("photo",box("copy",400,450,100,80));
  damage.missing("photo",box("outside",8000,6600));
  assert(!damage.loaded("not-visible"));
  assert(damage.loaded("photo"));
  assert(!damage.loaded("photo"));
  const area=damage.take()!;
  assert.deepEqual(area,{min:{x:37.6,y:28},max:{x:292,y:317.6}});
  assert.deepEqual(damage.resolve(area,projection(),"light"),area);
  assert.equal(damage.take(),undefined);
  damage.missing("right",box("first",3760,2070));
  damage.missing("bottom",box("second",3500,2100));
  assert(damage.loaded("right")&&damage.loaded("bottom"));
  assert.deepEqual(damage.take(),{min:{x:1728,y:1022.4},max:{x:1921.6,y:1081.6}});
});

test("a transparent card expands the repair before reading its backdrop; nested, large and file regions use full paint",()=>{
  const damage=new ImageDamage(camera,1920,1080,1);
  damage.missing("photo",box("image",180,100));
  damage.loaded("photo");
  const area=damage.take()!;
  const front=box("front",220,80,430,250,"transparent");
  const behind=box("behind",620,250,180,90,"transparent");
  assert.deepEqual(damage.resolve(area,projection(front),"light")?.max,{x:652,y:332});
  assert.equal(damage.resolve(area,projection(front,behind),"dark"),undefined);
  assert.equal(damage.resolve(area,projection(box("big",100,90,1500,900,"transparent")),"light"),undefined);
  const file={kind:"attachment",name:"table.csv",assetId:"asset",id:"file",at:{x:150,y:110},
    width:320,height:190,rotation:0} as const;
  assert.equal(damage.resolve(area,projection(file),"light"),undefined);
});

test("success notifications keep advancing a complete visible set after each local repair and recover after a failure",async t=>{
  const {vault}=cacheFixture(),ids=new Set(Array.from({length:12},(_,i)=>cacheId(i)));
  const original=globalThis.createImageBitmap;
  let calls=0,failures=0;
  globalThis.createImageBitmap=(async()=>{
    if(++calls===5)throw Error("broken");
    return {width:cacheWidth,height:cacheHeight,close(){}} as ImageBitmap;
  }) as typeof createImageBitmap;
  const events:(string|undefined)[]=[];
  const cache=new ImageCache(id=>events.push(id),()=>{failures++;});
  t.after(()=>{cache.reset();globalThis.createImageBitmap=original;});
  const damage=new ImageDamage(camera,1920,1080,1);
  for(const [i,id] of Array.from(ids).entries())damage.missing(id,box(id,100+i*90,200));
  for(const id of ids){
    cache.updateVisible(new Set(ids),vault);
    await tick();
    if(id===cacheId(4)){
      assert.deepEqual(events.splice(0),[undefined]);
      assert(!cache.get(id));
    }else{
      assert.deepEqual(events.splice(0),[id]);
      assert(cache.get(id)&&damage.loaded(id));
      assert(damage.resolve(damage.take()!,projection(),"light"));
    }
  }
  cache.updateVisible(ids,vault);await tick();
  assert.equal(calls,ids.size);assert.equal(failures,1);assert.deepEqual(events,[]);
});
