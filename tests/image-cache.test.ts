import test from "node:test";
import type {TestContext} from "node:test";
import assert from "node:assert/strict";
import {setImmediate as tick} from "node:timers/promises";
import {ImageCache,decodeBrowserImage,releaseBitmap} from "../app/image-cache.ts";
import {AnimatedImage} from "../app/animated-image.ts";
import {CanvasAnimations} from "../app/canvas-animations.ts";
import {LargeAssetImports,PictureImports} from "../app/picture-imports.ts";
import type {Bitmap} from "../app/image-cache.ts";
import {AssetCapacityError,AssetVault,inspectImage} from "../features/image-assets.ts";
import {buildScene} from "../scene/board.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {PhotoPass,PhotoPreviews} from "../renderers/canvas2d/photo-preview.ts";
import {decodeBase64} from "../platform/project.ts";
import {cacheFixture,cacheId,cachePNG} from "./fixtures/cache-images.ts";
import {animatedGif,png} from "./fixtures/images.ts";

test("copies of one GIF share a poster, start in bounded batches and stop when panned away",t=>{
  const oldDecoder=globalThis.ImageDecoder,oldDocument=globalThis.document;
  let started=0,closed=0,requests=0;
  class Decoder{
    tracks={ready:new Promise<void>(()=>{})};
    constructor(){started++;}
    close(){closed++;}
  }
  globalThis.ImageDecoder=Decoder as unknown as typeof ImageDecoder;
  globalThis.document={createElement:()=>({remove(){}})} as unknown as Document;
  t.after(()=>{globalThis.ImageDecoder=oldDecoder;globalThis.document=oldDocument;});
  const vault=new AssetVault(),cache=new ImageCache(()=>{});
  const gif=vault.add({meta:{id:"gif",mime:"image/gif",pixelWidth:80,pixelHeight:64},bytes:decodeBase64(animatedGif,4096)});
  const items=Array.from({length:6},(_,index)=>({kind:"image" as const,id:"copy"+index,assetId:gif.id,
    at:{x:index*100,y:0},width:80,height:64,rotation:0}));
  const scene=buildScene({id:"gifs",schemaVersion:1,theme:"paper",assets:{gif},
    objects:Object.fromEntries(items.map(item=>[item.id,item])),order:items.map(item=>item.id)});
  const animations=new CanvasAnimations({append(){}} as unknown as HTMLElement,()=>requests++);
  const paint=(x=0)=>animations.place(scene,{offset:{x,y:0},zoom:1},500,200,vault,cache,true);
  paint();assert.equal(started,0);
  cache.add("gif",handle(80,64).bitmap);
  paint();assert.equal(started,2);
  paint();assert.equal(started,4);
  paint();assert.equal(started,5);assert.equal(requests,2);
  paint(501);assert.equal(closed,5);
  animations.dispose();cache.reset();
});

test("an animation waits for paint, cancels pending frames and releases stale decoder results",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const original=globalThis.ImageDecoder,previous=globalThis.document;
  let closed=0,drawn=0,ended=0,released=0;
  const calls:number[]=[],held=Promise.withResolvers<void>();
  class Decoder {
    tracks={ready:Promise.resolve(),selectedTrack:{frameCount:2,repetitionCount:0}};
    close(){closed++;}
    async decode({frameIndex}:{frameIndex:number}){
      calls.push(frameIndex);
      if(calls.length===1)await held.promise;
      return {image:{duration:200_000,close(){released++;}}};
    }
  }
  globalThis.ImageDecoder=Decoder as unknown as typeof ImageDecoder;
  globalThis.document={createElement:()=>({getContext:()=>({drawImage(){drawn++;}})})} as unknown as Document;
  t.after(()=>{globalThis.ImageDecoder=original;globalThis.document=previous;});
  const image=new AnimatedImage(()=>{},()=>{ended++;});
  const start=()=>image.start(new Uint8Array(),"image/gif",80,64);
  const stale=start();await tick();image.suspend();
  await start();held.resolve();await stale;
  assert.equal(drawn,1);assert.equal(released,2);assert.equal(closed,1);
  t.mock.timers.tick(1000);await tick();
  assert.deepEqual(calls,[0,0]); // No presentation, no advance.
  image.present();image.pause();t.mock.timers.tick(1000);await tick();
  assert.deepEqual(calls,[0,0]);assert(!image.playing);
  image.play(true);await start();
  const canvas=image.present()!;
  t.mock.timers.tick(210);await tick();
  assert.deepEqual(calls,[0,0,0,1]);assert.equal(image.present(),canvas);
  t.mock.timers.tick(210);await tick();
  assert.equal(ended,1);assert(!image.playing);assert.equal(closed,3);
  image.release();assert.equal(canvas.width,0);assert.equal(released,4);
});

test("reduced motion suppresses only autoplay and preserves explicit playback per copy",t=>{
  const oldDecoder=globalThis.ImageDecoder,oldDocument=globalThis.document;
  let starts=0,closed=0;
  class Decoder{
    tracks={ready:new Promise<void>(()=>{})};
    constructor(){starts++;}
    close(){closed++;}
  }
  const controls:HTMLButtonElement[]=[];
  const createElement=()=>({
    dataset:{},style:{setProperty(){}},setAttribute(){},remove(){},
    append(button:HTMLButtonElement){controls.push(button);},
  });
  globalThis.ImageDecoder=Decoder as unknown as typeof ImageDecoder;
  globalThis.document={createElement} as unknown as Document;
  t.after(()=>{globalThis.ImageDecoder=oldDecoder;globalThis.document=oldDocument;});
  const vault=new AssetVault(),cache=new ImageCache(()=>{});
  const gif=vault.add({meta:{id:"gif",mime:"image/gif",pixelWidth:80,pixelHeight:64},bytes:decodeBase64(animatedGif,4096)});
  const items=["left","right"].map((id,i)=>({kind:"image" as const,id,assetId:gif.id,
    at:{x:100*i,y:0},width:80,height:64,rotation:0}));
  const scene=buildScene({id:"gifs",schemaVersion:1,theme:"paper",assets:{gif},
    objects:Object.fromEntries(items.map(item=>[item.id,item])),order:items.map(item=>item.id)});
  cache.add("gif",handle(80,64).bitmap);
  const animations=new CanvasAnimations({append(){}} as unknown as HTMLElement,()=>{},false);
  const paint=()=>animations.place(scene,{offset:{x:0,y:0},zoom:1},500,200,vault,cache,true,p=>p.x<100?"left":"right");
  paint();paint();
  assert.equal(starts,0);assert.equal(controls.length,2);
  assert.equal(animations.status("left","gif").state,"paused");
  controls[0].onclick!(new Event("click") as PointerEvent);paint();
  assert.equal(starts,1);
  animations.setAutoplay(true);paint();
  assert.equal(starts,2);
  animations.setAutoplay(false);paint();
  assert.equal(closed,1);
  assert.equal(animations.status("left","gif").state,"loading");
  assert.equal(animations.status("right","gif").state,"paused");
  controls[0].onclick!(new Event("click") as PointerEvent);
  animations.setAutoplay(true);
  assert.equal(animations.status("left","gif").state,"paused");
  assert.notEqual(animations.status("right","gif").state,"paused");
  animations.dispose();cache.reset();
});

function handle(width=1500,height=1000){
  let closed=0;return {bitmap:{width,height,close:()=>{closed++;}} as unknown as Bitmap,closes:()=>closed};
}
function photoTiles(t:TestContext){
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas"),tiles:Tile[]=[];
  class Tile{
    width:number;height:number;source?:Bitmap;
    constructor(w:number,h:number){this.width=w;this.height=h;tiles.push(this);}
    getContext(){return {drawImage:(source:Bitmap)=>{this.source=source;}};}
    transferred?:ReturnType<typeof handle>;
    transferToImageBitmap(){
      this.transferred=handle(this.width,this.height);
      return this.transferred.bitmap;
    }
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{value:Tile,configurable:true});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  return tiles;
}
test("idle photo previews transfer once, release on upgrade and close with the source",t=>{
  const tiles=photoTiles(t),pool=new PhotoPreviews(),pass=new PhotoPass(),source=handle().bitmap;
  pool.track(source);pass.begin(3);
  assert(pass.warm(source,100,80));assert(!pass.warm(source,100,80));
  const first=tiles[0].transferred!;
  assert.equal(tiles[0].width,0);assert.equal(pass.get(source,100,80),first.bitmap);
  assert(pass.warm(source,240,160));assert.equal(first.closes(),1);
  const second=tiles[1].transferred!;
  assert.equal(pool.pixels,375*250);assert.equal(pass.get(source,180,100),second.bitmap);
  pool.release(source);pool.release(source);
  assert.equal(second.closes(),1);assert.equal(pool.pixels,0);
});
test("motion downsamples only static residents and keeps the original for sharp paints and exports",t=>{
  const tiles=photoTiles(t),cache=new ImageCache(()=>{}),image=handle();
  cache.add("photo",image.bitmap);
  const draws:CanvasImageSource[]=[];
  const context=new Proxy({drawImage:(source:CanvasImageSource)=>draws.push(source)},
    {get:(target,key)=>Reflect.get(target,key)??(()=>{})});
  const render=(motionPreview:boolean,ratio:number,rotation=0,overviewDetail=true)=>{
    const view=new CanvasView({getContext:()=>context} as unknown as HTMLCanvasElement,
      {background:"none",motionPreview,overviewDetail});
    const box={at:{x:50,y:50},width:150,height:100,rotation};
    const item={kind:"image" as const,assetId:"photo",box};
    view.size(800,480,ratio);
    view.draw([{id:"photo",items:[item],picks:[],bounds:{min:box.at,max:{x:200,y:150}}}],
      {zoom:1,offset:{x:0,y:0}},[],undefined,id=>cache.get(id));
    return draws.at(-1);
  };
  assert.equal(render(false,1),image.bitmap);assert.equal(tiles.length,0);
  assert.equal(render(true,1),tiles[0]);assert.equal(tiles[0].width,187);
  assert.equal(render(true,1,.2),tiles[0]);assert.equal(tiles.length,1);
  assert.equal(render(true,2,.2),tiles[1]);assert.equal(tiles[1].width,375);
  assert.equal(tiles[0].width,0);assert.equal(tiles[1].source,image.bitmap);
  assert.equal(render(true,1),tiles[1]);assert.equal(render(true,3),image.bitmap);
  assert.equal(render(false,1),image.bitmap);assert.equal(render(false,1,0,false),image.bitmap);
  cache.reset();assert.equal(tiles[1].width,0);assert.equal(image.closes(),1);
});

test("photo previews bound cold allocations and pixels and never freeze live animation canvases",t=>{
  const tiles=photoTiles(t),pool=new PhotoPreviews(),pass=new PhotoPass();
  const canvas=()=>({width:1500,height:1000,getContext(){}} as unknown as HTMLCanvasElement);
  const live=canvas(),photos=Array.from({length:22},canvas);
  pass.begin();assert.equal(pass.get(live,80,60),live);
  for(const source of photos)pool.track(source);
  const draw=()=>photos.map(source=>pass.get(source,300,200));
  assert.equal(draw()[1],photos[1]);assert.equal(tiles.length,1);
  for(let i=0;i<7;i++){pass.begin(3);draw();}
  assert.equal(tiles.length,21);assert.equal(pool.pixels,21*375*250);
  assert.equal(draw()[21],photos[21]);
  assert.equal(pool.quarter(1500,1000),undefined);
  const late=handle(375,250),extra=canvas();
  pool.track(extra,late.bitmap as ImageBitmap);
  assert.equal(late.closes(),1);assert.equal(pool.pixels,21*375*250);
  pool.release(extra);
  pool.release(photos[0]);assert.equal(tiles[0].width,0);
  pass.begin();assert.equal(draw()[21],tiles[21]);
  for(const source of photos)pool.release(source);
  assert.equal(pool.pixels,0);assert(tiles.every(tile=>tile.width===0));
});

type Gate={tag:number;resolve:(bitmap:Bitmap)=>void;reject:()=>void};
function setup(t:TestContext){
  const original=globalThis.createImageBitmap,requests:Gate[]=[];let invalidations=0,active=0,peak=0;
  globalThis.createImageBitmap=(async(blob:Blob)=>{
    active++;peak=Math.max(peak,active);
    const bytes=new Uint8Array(await blob.arrayBuffer());
    try{return await new Promise<Bitmap>((resolve,reject)=>requests.push({tag:bytes[41]-48,resolve,reject:()=>reject(new Error("decode failed"))}));}
    finally{active--;}
  }) as typeof createImageBitmap;
  t.after(()=>{for(const request of requests)request.reject();globalThis.createImageBitmap=original;});
  const cache=new ImageCache(()=>{invalidations++;}),{vault}=cacheFixture(),ids=Array.from({length:22},(_,i)=>cacheId(i));
  const paint=(wanted:readonly string[])=>cache.updateVisible(new Set(wanted),vault);
  const fill=(n:number)=>ids.slice(0,n).map(id=>{const image=handle();cache.add(id,image.bitmap);return image;});
  return {cache,vault,ids,paint,fill,requests,frames:()=>invalidations,peak:()=>peak};
}

function largePoster(id:string,width=2000,height=2800){
  const bytes=Buffer.from(cachePNG(1));
  // The decoder is mocked. Only the header matters for eligibility.
  bytes.writeUInt32BE(width,16);bytes.writeUInt32BE(height,20);
  return {meta:{id,mime:"image/png" as const,pixelWidth:width,pixelHeight:height},bytes};
}

test("large static posters are opt-in and the complete set must fit the ordinary resident pool",()=>{
  const full=Array.from({length:5},(_,i)=>largePoster(String(i),3000,2000));
  const gif={meta:{id:"animated",mime:"image/gif" as const,pixelWidth:80,pixelHeight:64},bytes:decodeBase64(animatedGif,4096)};
  const normal=new ImageCache(()=>{}),wide=new ImageCache(()=>{},undefined,undefined,()=>true);
  normal.prepareProject(full);assert.equal(normal.pixelLimit,1_500_000);
  wide.prepareProject(full);assert.equal(wide.pixelLimit,6_000_000);
  wide.prepareProject([...full,largePoster("extra",1,1)]);assert.equal(wide.pixelLimit,1_500_000);
  wide.prepareProject([full[0],gif]);assert.equal(wide.pixelLimit,1_500_000);
  wide.prepareProject([full[0],{...gif,bytes:new Uint8Array()}]);assert.equal(wide.pixelLimit,1_500_000);
  wide.prepareProject(full);
  const oversized=handle(3001,2000);wide.add("too big",oversized.bitmap);
  assert.equal(oversized.closes(),1);
  const posters=full.map(({meta})=>{const p=handle(3000,2000);wide.add(meta.id,p.bitmap);return p;});
  assert(posters.every(p=>p.closes()===0));
  wide.reset();assert.equal(wide.pixelLimit,1_500_000);
  assert(posters.every(p=>p.closes()===1));
});

test("fullscreen upgrades wait for visible misses, keep the old poster through cancellation and release it after swap",async t=>{
  const {requests}=setup(t);
  let wide=false;
  const vault=new AssetVault([largePoster("table"),largePoster("small",1500,1000)]);
  const cache=new ImageCache(()=>{},undefined,undefined,()=>wide);
  const old=handle(1035,1449),small=handle();
  cache.add("table",old.bitmap);
  const paint=()=>cache.updateVisible(new Set(["table","small"]),vault);
  wide=true;paint();await tick();
  requests[0].resolve(small.bitmap);await tick();
  assert.equal(cache.get("small"),small.bitmap);assert.equal(cache.get("table"),old.bitmap);
  paint();await tick();assert.equal(cache.pixelLimit,6_000_000);
  assert.equal(old.closes(),0);
  wide=false;paint();
  const cancelled=handle(2000,2800);
  requests[1].resolve(cancelled.bitmap);await tick();
  assert.equal(cancelled.closes(),1);assert.equal(cache.get("table"),old.bitmap);
  wide=true;paint();await tick();
  const sharp=handle(2000,2800);
  requests[2].resolve(sharp.bitmap);await tick();
  assert.equal(cache.get("table"),sharp.bitmap);assert.equal(old.closes(),1);
  paint();await tick();assert.equal(requests.length,3);
  vault.add({meta:{id:"gif",mime:"image/gif",pixelWidth:80,pixelHeight:64},bytes:decodeBase64(animatedGif,4096)});
  paint();assert.equal(cache.pixelLimit,1_500_000);assert.equal(cache.get("table"),sharp.bitmap);
  cache.updateVisible(new Set(),vault);assert.equal(sharp.closes(),1);
  vault.retain(new Set(["small","table"]));
  paint();await tick();assert.equal(cache.pixelLimit,6_000_000);
  const next=handle(2000,2800);requests[3].resolve(next.bitmap);await tick();
  assert.equal(cache.get("table"),next.bitmap);
  cache.reset();assert.equal(next.closes(),1);assert.equal(small.closes(),1);
});

test("first-frame viewport decode reserves the same 6 MP dimensions as the project-open path",async t=>{
  const poster=largePoster("scan",6000,4000),vault=new AssetVault([poster]);
  const original=globalThis.createImageBitmap;
  const calls:(ImageBitmapOptions|undefined)[]=[];
  globalThis.createImageBitmap=(async(_blob:Blob,opts?:ImageBitmapOptions)=>{
    calls.push(opts);
    return handle(opts?.resizeWidth,opts?.resizeHeight).bitmap;
  }) as typeof createImageBitmap;
  t.after(()=>{globalThis.createImageBitmap=original;});
  const cache=new ImageCache(()=>{},undefined,undefined,()=>true);
  cache.updateVisible(new Set(["scan"]),vault);await tick();
  assert.equal(cache.get("scan")?.width,3000);assert.equal(cache.get("scan")?.height,2000);
  cache.reset();
  cache.prepareProject([poster]);
  const decoded=await decodeBrowserImage(poster.bytes,inspectImage(poster.bytes),{pixelLimit:cache.pixelLimit});
  cache.add("scan",decoded.handle);
  assert.equal(cache.get("scan"),decoded.handle);
  const dimensions={resizeWidth:3000,resizeHeight:2000,resizeQuality:"high"};
  assert.deepEqual(calls,[dimensions,dimensions]);
  cache.reset();
});

test("a failed optional upgrade keeps usable pixels and never loops or reports a broken asset",async t=>{
  const {requests}=setup(t);
  const vault=new AssetVault([largePoster("poster")]);
  const cache=new ImageCache(()=>{},()=>assert.fail("usable poster"),undefined,()=>true);
  const prior=handle(1035,1449);
  cache.add("poster",prior.bitmap);
  const paint=()=>cache.updateVisible(new Set(["poster"]),vault);
  paint();await tick();requests[0].reject();await tick();
  paint();await tick();assert.equal(requests.length,1);assert.equal(cache.get("poster"),prior.bitmap);
  cache.reset();assert.equal(prior.closes(),1);
});

test("growing the board beyond 30 MP makes space for a new visible poster without dropping the others",async t=>{
  const {requests}=setup(t);
  const full=Array.from({length:5},(_,i)=>largePoster(String(i),3000,2000));
  const vault=new AssetVault(full),cache=new ImageCache(()=>{},undefined,undefined,()=>true);
  const oldDocument=globalThis.document;
  const source:Bitmap[]=[];
  globalThis.document={createElement:()=>({width:0,height:0,getContext:()=>({drawImage:(img:Bitmap)=>source.push(img)})})} as unknown as Document;
  t.after(()=>{globalThis.document=oldDocument;});
  cache.prepareProject(full);
  const posters=full.map(({meta})=>{const p=handle(3000,2000);cache.add(meta.id,p.bitmap);return p;});
  const paint=()=>cache.updateVisible(new Set(vault.assetIds()),vault);
  paint();await tick();assert.equal(requests.length,0);
  vault.add(largePoster("new",1500,1000));
  paint();await tick();assert.equal(cache.pixelLimit,1_500_000);
  assert.equal(source.length,1);assert.equal(posters[0].closes(),1);
  const next=handle();requests[0].resolve(next.bitmap);await tick();
  assert.equal(cache.get("new"),next.bitmap);
  assert(full.every(({meta})=>cache.get(meta.id)));
  cache.reset();assert.equal(next.closes(),1);assert(posters.every(p=>p.closes()===1));
});

test("a stationary batch can decode ahead of the next paint but stops on a new viewport or cancellation",async t=>{
  const {cache,ids,vault,requests,frames,peak}=setup(t);
  const visible=new Set(ids.slice(0,6));
  cache.updateVisible(visible,vault,2);await tick();
  requests[0].resolve(handle().bitmap);await tick();
  assert.equal(requests[1].tag,1);
  requests[1].resolve(handle().bitmap);await tick();
  assert.equal(requests.length,2);
  cache.updateVisible(visible,vault,4);await tick();
  cache.updateVisible(new Set([ids[2]]),vault);
  requests[2].resolve(handle().bitmap);await tick();
  assert.equal(requests.length,3);
  cache.updateVisible(visible,vault,4);await tick();
  cache.cancelPending();
  const stale=handle();requests[3].resolve(stale.bitmap);await tick();
  assert.equal(stale.closes(),1);assert.equal(frames(),3);
  assert.equal(requests.length,4);assert.equal(peak(),1);cache.reset();
});

test("a full cache releases only the oldest offscreen pixels for a new visible image",async t=>{
  const {cache,ids,paint,fill,requests}=setup(t),resident=fill(20);
  const tiles=photoTiles(t),pass=new PhotoPass();pass.begin(3);
  for(const image of resident.slice(0,2))pass.get(image.bitmap,100,70);
  cache.retain(new Set(ids));paint([ids[0],ids[20],ids[20]]);await tick();
  assert.equal(resident[0].closes(),0);assert.equal(resident[1].closes(),1);assert.equal(requests.length,1);
  assert(tiles[0].width>0);assert.equal(tiles[1].width,0);
  const image=handle();requests[0].resolve(image.bitmap);await tick();
  assert.equal(cache.get(ids[20]),image.bitmap);assert.equal(cache.get(ids[0]),resident[0].bitmap);
  assert.equal(pass.get(image.bitmap,100,70),tiles[2]);
  assert.equal(ids.filter(id=>cache.get(id)).length,20);assert.equal(resident.slice(2).reduce((n,i)=>n+i.closes(),0),0);
  cache.reset();assert(resident.every(i=>i.closes()===1));assert.equal(image.closes(),1);
  assert(tiles.every(tile=>tile.width===0));
});

test("a dense stationary view keeps its residents and skips oversized misses to serve smaller ones",async t=>{
  const {cache,vault,ids,paint,fill,requests,frames}=setup(t),resident=fill(19);
  const warm=handle(1000,1000);cache.add(ids[19],warm.bitmap);
  const small="small",bytes=Buffer.from(png,"base64");
  vault.add({meta:{id:small,mime:"image/png",pixelWidth:8,pixelHeight:5},bytes});
  const dense=[...ids,small];paint(dense);await tick();assert.equal(requests.length,1);
  const tiny=handle(8,5);requests[0].resolve(tiny.bitmap);await tick();assert.equal(cache.get(small),tiny.bitmap);
  const quiet=frames();for(let i=0;i<100;i++)paint(dense);await tick();
  assert.equal(requests.length,1);assert.equal(frames(),quiet);assert.equal(warm.closes(),0);
  assert(resident.every(i=>i.closes()===0));assert(!cache.get(ids[20]));cache.reset();
});

test("an import respects the active reservation and cannot evict visible residents",async t=>{
  const {cache,ids,paint,fill,requests}=setup(t);const resident=fill(19);
  paint(ids.slice(0,20));await tick();const competing=handle();cache.add(ids[21],competing.bitmap);
  assert.equal(competing.closes(),1);assert(resident.every(i=>i.closes()===0));
  const final=handle();requests[0].resolve(final.bitmap);await tick();
  assert.equal(ids.filter(id=>cache.get(id)).length,20);assert.equal(cache.get(ids[19]),final.bitmap);
  const duplicate=handle();cache.add(ids[19],duplicate.bitmap);assert.equal(duplicate.closes(),1);assert.equal(final.closes(),0);
  cache.reset();
});

test("a decode cancelled by camera motion releases late pixels without waking the renderer",async t=>{
  const {cache,ids,paint,requests,frames}=setup(t),id=ids[2];
  paint([id]);await tick();
  cache.cancelPending();cache.cancelPending();
  const stale=handle();requests[0].resolve(stale.bitmap);await tick();
  assert.equal(stale.closes(),1);assert(!cache.get(id));assert.equal(frames(),0);
  paint([id]);cache.cancelPending();paint([]);await tick();
  assert.equal(requests.length,1);assert.equal(frames(),0);
  paint([id]);await tick();
  const live=handle();requests[1].resolve(live.bitmap);await tick();
  assert.equal(cache.get(id),live.bitmap);assert.equal(frames(),1);cache.reset();
});

test("a settled viewport wakes once if it requests images before cancellation finishes",async t=>{
  const {cache,ids,paint,requests,frames,peak}=setup(t);
  paint([ids[2]]);await tick();cache.cancelPending();
  paint([ids[3]]);paint([ids[3]]);await tick();
  assert.equal(requests.length,1);assert.equal(frames(),0);
  requests[0].reject();await tick();assert.equal(frames(),1);
  paint([ids[3]]);await tick();assert.equal(requests[1].tag,3);
  const live=handle();requests[1].resolve(live.bitmap);await tick();
  assert.equal(cache.get(ids[3]),live.bitmap);assert.equal(frames(),2);
  assert.equal(peak(),1);cache.reset();
});

test("late successes and rejections cannot populate or blacklist a replacement with the same asset ID",async t=>{
  const {cache,vault,ids,paint,requests,peak}=setup(t),id=ids[20],other=cacheFixture(true);
  paint([id]);await tick();cache.reset();cache.updateVisible(new Set([id]),other.vault);await tick();assert.equal(requests.length,1);
  const stale=handle();requests[0].resolve(stale.bitmap);await tick();assert.equal(stale.closes(),1);assert(!cache.get(id));
  cache.updateVisible(new Set([id]),other.vault);await tick();assert.equal(requests[1].tag,42);
  cache.retain(new Set());cache.updateVisible(new Set([id]),vault);requests[1].reject();await tick();
  paint([id]);await tick();assert.equal(requests[2].tag,20);const live=handle();requests[2].resolve(live.bitmap);await tick();
  assert.equal(cache.get(id),live.bitmap);assert.equal(peak(),1);cache.reset();
});

test("a failed resident request sleeps across pans but removal and reopening allow retries",async t=>{
  const {cache,ids,paint,requests,frames}=setup(t);paint([ids[0]]);await tick();requests[0].reject();await tick();
  const count=frames();for(let i=0;i<20;i++){paint([]);paint([ids[0]]);}await tick();
  assert.equal(requests.length,1);assert.equal(frames(),count);cache.retain(new Set());
  paint([ids[0]]);await tick();const mismatch=handle(100,100);requests[1].resolve(mismatch.bitmap);await tick();
  assert.equal(mismatch.closes(),1);paint([ids[0]]);await tick();assert.equal(requests.length,2);
  cache.reset();paint([ids[0]]);await tick();const good=handle();requests[2].resolve(good.bitmap);await tick();
  assert.equal(cache.get(ids[0]),good.bitmap);cache.reset();
});

test("an offscreen failure is discarded and an in-progress file decode shares the background decoder",async t=>{
  const {cache,ids,paint,requests,peak}=setup(t);paint([ids[3]]);await tick();
  const bytes=cachePNG(42),file=decodeBrowserImage(bytes,inspectImage(bytes));paint([ids[4]]);
  await tick();assert.equal(requests.length,1);requests[0].reject();await tick();
  assert.equal(requests[1].tag,42);paint([ids[3]]);await tick();assert.equal(requests.length,2);
  const verified=handle();requests[1].resolve(verified.bitmap);assert.equal((await file).handle,verified.bitmap);
  await tick();assert.equal(requests[2].tag,3);const wanted=handle();requests[2].resolve(wanted.bitmap);await tick();
  assert.equal(cache.get(ids[3]),wanted.bitmap);assert.equal(peak(),1);cache.reset();
});

test("one large import decision covers concurrent warnings, but never a replacement board",async()=>{
  const pending=Promise.withResolvers<boolean>(),vault=new AssetVault(),warnings:string[]=[];
  const imports=new LargeAssetImports(vault,reason=>{warnings.push(reason);return pending.promise;});
  const run=(reason:AssetCapacityError["reason"])=>imports.run(()=>true,()=>{
    if(!vault.largeAssets)throw new AssetCapacityError(reason);
    return reason;
  });
  const first=run("pixels"),second=run("total");
  assert.deepEqual(warnings,["pixels"]);
  pending.resolve(true);
  assert.deepEqual(await Promise.all([first,second,run("bytes")]),["pixels","total","bytes"]);
  assert.deepEqual(warnings,["pixels"]);
  assert(vault.forkForPlan().largeAssets);

  const fresh=new AssetVault(),answer=Promise.withResolvers<boolean>();
  let asked=0,imported=0;
  const next=new LargeAssetImports(fresh,async()=>++asked===1?false:answer.promise);
  const add=()=>next.run(()=>true,()=>imported++,"bytes");
  await add();
  assert(!fresh.largeAssets);
  const switching=add();
  next.cancel();answer.resolve(true);await switching;
  assert.equal(asked,2);
  assert.equal(imported,0);
  assert(!fresh.largeAssets);
});

test("picture imports bound waiting bytes and read only the first file before a switch or close",async()=>{
  const active=Promise.withResolvers<void>(),started:number[]=[];
  let signal:AbortSignal|undefined,held=false;
  const imports=new PictureImports(()=>held,()=>{});
  const input=(id:number)=>(s:AbortSignal)=>{
    started.push(id);
    if(id===0){signal=s;return active.promise;}
    return Promise.resolve();
  };
  const size=5_072_913;
  for(let id=0;id<12;id++)assert.equal(imports.enqueue(size,input(id)),id<3);
  assert(imports.busy);assert.deepEqual(started,[0]);
  imports.cancel();assert(signal?.aborted);assert(!imports.busy);
  held=true;
  for(let i=20;i<25;i++)assert.equal(imports.enqueue(1,input(i)),i<24);
  active.resolve();await tick();assert.deepEqual(started,[0]);
  held=false;imports.resume();await tick();
  assert.deepEqual(started,[0,20,21,22,23]);assert(!imports.busy);
});

test("an aborted file queued behind another decode never reaches the native decoder",async t=>{
  const {requests}=setup(t),bytes=cachePNG(42),header=inspectImage(bytes);
  const live=decodeBrowserImage(bytes,header),stop=new AbortController();
  const skipped=decodeBrowserImage(bytes,header,{signal:stop.signal});
  const rejection=assert.rejects(skipped,{name:"AbortError"});
  stop.abort();await tick();
  assert.equal(requests.length,1);
  const picture=handle();
  requests[0].resolve(picture.bitmap);
  assert.equal((await live).handle,picture.bitmap);
  await rejection;
  assert.equal(requests.length,1);assert.equal(picture.closes(),0);
});

test("an extremely thin source stays within the per-preview pixel allowance after integer rounding",async t=>{
  const oldBitmap=globalThis.createImageBitmap,oldDoc=globalThis.document,raw=handle(24_000_000,1);
  const reduced={width:0,height:0,getContext:()=>({drawImage(){}})};
  globalThis.createImageBitmap=(async()=>raw.bitmap) as typeof createImageBitmap;
  globalThis.document={createElement:()=>reduced} as unknown as Document;
  t.after(()=>{globalThis.createImageBitmap=oldBitmap;globalThis.document=oldDoc;});
  const bytes=cachePNG(1),result=await decodeBrowserImage(bytes,{mime:"image/png",width:24_000_000,height:1});
  assert.equal(raw.closes(),1);assert.deepEqual([result.handle.width,result.handle.height],[1_500_000,1]);
});

test("a large PNG preview uses a sized bitmap, and raster export and EXIF use native dimensions",async t=>{
  const oldBitmap=globalThis.createImageBitmap,oldDoc=globalThis.document;
  const bytes=Buffer.from(cachePNG(1));
  bytes.writeUInt32BE(2000,16);bytes.writeUInt32BE(2000,20);
  const calls:({options?:ImageBitmapOptions;picture:ReturnType<typeof handle>})[]=[];
  const makeCanvas=()=>({width:0,height:0,getContext:()=>({drawImage(){}})});
  globalThis.createImageBitmap=(async(_blob:Blob,options?:ImageBitmapOptions)=>{
    const picture=handle(options?.resizeWidth??2000,options?.resizeHeight??2000);
    calls.push({options,picture});
    return picture.bitmap;
  }) as typeof createImageBitmap;
  globalThis.document={createElement:makeCanvas} as unknown as Document;
  t.after(()=>{globalThis.createImageBitmap=oldBitmap;globalThis.document=oldDoc;});
  const header=inspectImage(bytes),preview=await decodeBrowserImage(bytes,header);
  assert.deepEqual(calls[0].options,{resizeWidth:1224,resizeHeight:1224,resizeQuality:"high"});
  assert.equal(preview.handle,calls[0].picture.bitmap);
  assert.deepEqual([preview.width,preview.height],[2000,2000]);
  releaseBitmap(preview.handle);assert.equal(calls[0].picture.closes(),1);
  const raster=await decodeBrowserImage(bytes,header,{exportRaster:true});
  assert.equal(calls[1].options,undefined);assert.equal(calls[1].picture.closes(),1);
  assert.deepEqual([raster.handle.width,raster.handle.height],[1224,1224]);
  releaseBitmap(raster.handle);assert.deepEqual([raster.handle.width,raster.handle.height],[0,0]);
  const exif=Buffer.from([0,0,0,0,101,88,73,102,0,0,0,0]);
  const oriented=Buffer.concat([bytes.subarray(0,33),exif,bytes.subarray(33)]);
  assert.equal(inspectImage(oriented).exif,true);
  const prior=await decodeBrowserImage(oriented,header);
  assert.equal(calls[2].options,undefined);releaseBitmap(prior.handle);
});

test("viewport PNG scaling cancels stale workers, reuses a live worker and falls back when unavailable",async t=>{
  const {cache,vault,ids,paint,requests}=setup(t);
  const previous=globalThis.Worker,workers:Scaler[]=[];
  class Scaler{
    closed=false;
    requests:{resize?:ImageBitmapOptions;thumbnail?:{width:number;height:number}}[]=[];
    onmessage?:(event:{data:Bitmap|{bitmap:Bitmap;preview:Bitmap}|undefined})=>void;
    constructor(){workers.push(this);}
    postMessage({resize,thumbnail}:Scaler["requests"][number]){this.requests.push({resize,thumbnail});}
    terminate(){this.closed=true;}
  }
  globalThis.Worker=Scaler as unknown as typeof Worker;
  t.after(()=>{cache.reset();globalThis.Worker=previous;});
  for(const id of ["a","b"]){
    const bytes=Buffer.from(cachePNG(1));
    bytes.writeUInt32BE(2000,16);bytes.writeUInt32BE(2000,20);
    vault.add({meta:{id,mime:"image/png",pixelWidth:2000,pixelHeight:2000},bytes});
  }
  paint(["a"]);await tick();
  assert.deepEqual(workers[0].requests,[{resize:{resizeWidth:1224,resizeHeight:1224,resizeQuality:"high"},thumbnail:{width:306,height:306}}]);
  paint([]);await tick();assert(workers[0].closed);assert(!cache.get("a"));
  const stale=handle(1224,1224),late=handle(306,306);
  workers[0].onmessage!({data:{bitmap:stale.bitmap,preview:late.bitmap}});
  assert.equal(stale.closes(),1);assert.equal(late.closes(),1);
  paint(["b"]);await tick();
  // A worker without thumbnail support can still deliver the decoded image.
  const image=handle(1224,1224);
  workers[1].onmessage!({data:image.bitmap});await tick();
  assert.equal(cache.get("b"),image.bitmap);assert.equal(requests.length,0);
  paint([ids[0]]);await tick();
  assert.deepEqual(workers[1].requests[1],{resize:undefined,thumbnail:{width:375,height:250}});
  const full=handle(),preview=handle(375,250);
  workers[1].onmessage!({data:{bitmap:full.bitmap,preview:preview.bitmap}});await tick();
  assert.equal(cache.get(ids[0]),full.bitmap);
  const pass=new PhotoPass();
  assert.equal(pass.get(full.bitmap,300,200),preview.bitmap);
  pass.begin();assert(!pass.warm(full.bitmap,100,80));assert.equal(requests.length,0);
  cache.retain(new Set(["b"]));
  assert.equal(full.closes(),1);assert.equal(preview.closes(),1);
  paint(["a","b"]);await tick();
  assert.equal(workers[1].requests.length,3);
  workers[1].onmessage!({data:undefined});await tick();
  assert(workers[1].closed);assert.equal(requests.length,1);
  const fallback=handle(1224,1224);
  requests[0].resolve(fallback.bitmap);await tick();
  assert.equal(cache.get("a"),fallback.bitmap);
  cache.reset();assert.equal(image.closes(),1);assert.equal(fallback.closes(),1);
});
