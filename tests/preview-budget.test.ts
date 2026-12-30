import {test,type TestContext} from "node:test";
import assert from "node:assert/strict";
import {CanvasView,CardTiles} from "../renderers/canvas2d/canvas.ts";
import type {DrawGroup} from "../scene/board.ts";
import {CardPages,cardPreviewBudget} from "../renderers/canvas2d/card-pages.ts";
import {PhotoPass,PhotoPreviews} from "../renderers/canvas2d/photo-preview.ts";
import {PreviewBudget} from "../renderers/canvas2d/preview-budget.ts";
import {cardLayout,newCard} from "../features/card-content.ts";
import {ImageCache} from "../app/image-cache.ts";

function bitmap(side:number){
  let closed=0;
  return {image:{width:side,height:side,close(){closed++;}} as ImageBitmap,closed:()=>closed};
}
function surfaces(t:TestContext){
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas"),created:Surface[]=[];
  class Surface{
    width:number;height:number;
    constructor(w:number,h:number){this.width=w;this.height=h;created.push(this);}
    getContext(){return new Proxy({},{get:()=>()=>{}});}
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Surface});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  return created;
}

test("a long document becomes reusable only when every adjacent band is ready",t=>{
  const created=surfaces(t),cards=new CardTiles(),{pages,budget}=cards;
  const doc={},intervals:number[][]=[];
  const warm=()=>pages.warm(doc,"#111",688,7500,"hand",.34,(_,start,end)=>intervals.push([start,end]));
  const read=()=>pages.find(doc,"#111",688,7500,"hand",.34);
  assert.equal(warm(),"continue");
  const charged=budget.pixels;
  assert(charged>0&&charged<650_000);
  while(!read()){
    assert(warm());assert(intervals.length<16);
  }
  const page=read()!;
  assert.equal(intervals[0][0],0);
  for(let i=1;i<intervals.length;i++)assert.equal(intervals[i][0],intervals[i-1][1]);
  assert(intervals.at(-1)![1]>=7500);
  assert.equal(warm(),false);
  assert.equal(budget.pixels,charged);
  assert.equal(pages.find(doc,"#111",688,7500,"hand",.5),undefined);
  assert.equal(pages.find(doc,"#111",688,7500,"sans",.34),undefined);
  assert.equal(pages.find(doc,"#fff",688,7500,"hand",.34),undefined);
  assert.equal(pages.find({},"#111",688,7500,"hand",.34),undefined);
  assert.equal(page.canvas,created[0]);assert.equal(created.length,1);
  cards.clear();assert.equal(page.canvas.width,0);assert.equal(budget.pixels,0);
  assert.equal(warm(),"continue");
  cards.clear();assert.equal(read(),undefined);assert.equal(budget.pixels,0);
});

test("tall pages never claim memory when the scale or remaining space is insufficient",t=>{
  const created=surfaces(t),cards=new CardTiles(new PreviewBudget(650_000));
  const warm=(scale:number)=>cards.pages.warm({},"#222",688,7500,undefined,scale,()=>{});
  assert(!warm(.5));assert.equal(created.length,0);
  assert.equal(warm(.34),"continue");
  assert(!warm(.34));assert.equal(created.length,1);
  cards.pages.begin();assert(!warm(.34)); // Still in the previous visible set.
  cards.pages.begin();assert.equal(warm(.34),"continue");
  assert.equal(created[0].width,0);
  cards.clear();assert.equal(cards.budget.pixels,0);
});

test("5K zoom reuses separate reading and overview textures for a medium document",t=>{
  const created=surfaces(t),camera=9_000_000,tiles=new CardTiles(new PreviewBudget(cardPreviewBudget(camera)));
  tiles.pages.setCameraPixels(camera);
  const base=newCard("markdown",{x:0,y:0},"中文内容 ".repeat(170));
  const box={...base,width:462,height:1836,content:{...base.content,fontSize:16}},layout=cardLayout(box);
  const group:DrawGroup={id:box.id,items:[{kind:"cardText",box,layout}],picks:[],
    bounds:{min:box.at,max:{x:box.width,y:box.height}}};
  const copies:unknown[]=[];
  const ctx=new Proxy({drawImage:(source:unknown)=>copies.push(source),fillText:()=>assert.fail("uncached glyph")},
    {get:(obj,key)=>Reflect.get(obj,key)??(()=>{})});
  const view=new CanvasView({getContext:()=>ctx} as unknown as HTMLCanvasElement,
    {interactive:true,overviewDetail:true,motionPreview:true,cardTiles:tiles,background:"none"});
  view.size(5120,2834,.61);
  const warm=()=>view.warmCard(group,tiles,.76);
  assert.equal(warm(),"continue");
  const page=created[0];
  assert(page.width>box.width*1.5);
  for(let row=384;row<page.height;row+=384)assert.equal(warm(),"continue");
  assert.equal(created.length,1);
  assert.equal(tiles.has(layout),false);
  assert.equal(warm(),true);
  const small=created[1];
  assert.equal(small.width,Math.ceil(box.width*.75));
  const pixels=page.width*page.height+small.width*small.height;
  for(const zoom of [1.25,.24,2.4,.24,1.25]){
    view.draw([group],{zoom,offset:{x:0,y:0}});
    assert.equal(copies.length,1);
    assert.equal(copies.pop(),zoom===.24?small:page);
    assert.equal(warm(),false);
    assert.equal(tiles.budget.pixels,pixels);
  }
  assert.equal(created.length,2);
  tiles.clear();assert.equal(tiles.budget.pixels,0);
  assert.equal(page.width,0);assert.equal(small.width,0);
});

test("each zoom quality tier can warm eight 5K documents without exhausting the other previews",t=>{
  const created=surfaces(t);
  for(const mp of [4,6,8,9,12]){
    const camera=mp*1_000_000,budget=new PreviewBudget(cardPreviewBudget(camera));
    assert.equal(budget.limit,8_000_000+(mp-4)*1_300_000);
    const pages=new CardPages(budget,camera),layouts=Array.from({length:8},()=>({}));
    const resolution=.9*Math.sqrt(camera/(5120*2880*1.36*1.36));
    assert(budget.reserve(2_800_000));
    for(const doc of layouts){
      let bands=0;
      while(!pages.find(doc,"#222",688,7500,"hand",resolution)){
        assert(pages.warm(doc,"#222",688,7500,"hand",resolution,()=>bands++));
        assert(bands<=12);
      }
      assert(bands>=7);
    }
    for(const doc of layouts)assert(pages.find(doc,"#222",688,7500,"hand",resolution));
    assert(!pages.warm({},"#222",688,7500,"hand",resolution,()=>assert.fail()));
    assert(budget.pixels<=budget.limit);
    pages.clear();assert.equal(budget.pixels,2_800_000);
  }
  assert.equal(created.length,40);
  assert.equal(cardPreviewBudget(80_000_000),cardPreviewBudget(12_000_000));
});

test("page resolution follows demand and upgrades in place without exposing unfinished bands",t=>{
  const created=surfaces(t),budget=new PreviewBudget(cardPreviewBudget(12_000_000));
  const pages=new CardPages(budget,12_000_000),doc={};
  const warm=(scale:number,paint=(_c:CanvasRenderingContext2D,_top:number,_bottom:number)=>{})=>
    pages.warm(doc,"#222",688,7500,undefined,scale,paint);
  const read=(scale:number)=>pages.find(doc,"#222",688,7500,undefined,scale);
  while(!read(.34))assert(warm(.34));
  assert(budget.pixels<650_000);
  const bands:number[][]=[];
  const paint=(_:CanvasRenderingContext2D,a:number,b:number)=>bands.push([a,b]);
  assert.equal(warm(.59,paint),"continue");
  assert.equal(created[0].width,0);assert.equal(read(.34),undefined);
  assert.equal(budget.pixels,created[1].width*created[1].height);
  while(!read(.59))assert(warm(.4,paint));
  for(let i=1;i<bands.length;i++)assert.equal(bands[i][0],bands[i-1][1]);
  assert(bands.at(-1)![1]>=7500&&bands.at(-1)![1]<7502);
  assert.equal(read(.34),read(.59));assert.equal(warm(.34),false);
  pages.setCameraPixels(12_000_000);assert(read(.59));
  pages.setCameraPixels(4_000_000);
  assert.equal(budget.pixels,0);assert.equal(created[1].width,0);
  assert(!warm(.59));assert.equal(created.length,2);
  assert.equal(warm(.34),"continue");
  pages.setCameraPixels(8_000_000);
  assert.equal(warm(.48),"continue");
  assert.equal(created[2].width,0);
  pages.clear();assert.equal(budget.pixels,0);
});

test("appended motion batches share one cold photo allocation until the next frame",t=>{
  const created=surfaces(t),pool=new PhotoPreviews(),first=bitmap(800).image,second=bitmap(800).image;
  pool.track(first);pool.track(second);
  const copies:CanvasImageSource[]=[];
  const context=new Proxy({drawImage:(source:CanvasImageSource)=>copies.push(source)},
    {get:(target,key)=>Reflect.get(target,key)??(()=>{})});
  const view=new CanvasView({getContext:()=>context} as unknown as HTMLCanvasElement,{motionPreview:true,background:"none"});
  view.size(800,480,2);
  function batch(source:ImageBitmap,append:boolean){
    const box={at:{x:10,y:20},width:80,height:80,rotation:0};
    const group:DrawGroup={id:"photo",items:[{kind:"image",assetId:"photo",box}],picks:[],bounds:{min:box.at,max:{x:90,y:100}}};
    view.draw([group],{offset:{x:0,y:0},zoom:.5},[],undefined,()=>source,
      undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,{append});
    return copies.pop();
  }
  const initial=batch(first,false);
  assert.equal(created.length,1);assert.equal(initial,created[0]);
  assert.equal(batch(second,true),second);assert.equal(created.length,1);
  const next=batch(second,false);
  assert.equal(created.length,2);assert.equal(next,created[1]);
  assert.equal(batch(first,true),initial);
  assert.equal(pool.pixels,2*100*100);
  pool.release(first);pool.release(second);assert.equal(pool.pixels,0);
});

test("photo upgrades and text compete for resident pixels without flushing usable tiles",t=>{
  const created=surfaces(t),cards=new CardTiles(new PreviewBudget(40_000)),{budget}=cards;
  const pool=new PhotoPreviews(budget),pass=new PhotoPass(budget),source=bitmap(800).image;
  const layout=cardLayout(newCard("markdown",{x:0,y:0},"测试"));
  const tile=()=>cards.get(layout,"#222",200,200,()=>{});
  pool.track(source);pass.begin(5);
  const small=pass.get(source,80,80);
  assert.notEqual(small,source);
  const text=tile();assert(text);
  assert.equal(budget.pixels,10_000+150*150);
  assert.equal(pass.get(source,180,180),source);
  assert.equal(pass.get(source,80,80),small);
  assert.equal(tile(),text);
  assert.equal(created.length,2);
  cards.clear();
  assert.equal(budget.pixels,10_000);
  assert.notEqual(pass.get(source,180,180),source);
  assert.equal(budget.pixels,40_000);
  assert.equal(created[0].width,0);
  assert.equal(tile(),undefined);
  pool.release(source);pool.release(source);
  assert.equal(budget.pixels,0);
  assert(tile());cards.clear();cards.clear();
  assert.equal(budget.pixels,0);
});

test("dropping a resident poster returns only its preview pixels, even across cache resets",t=>{
  surfaces(t);
  const cards=new CardTiles(),cache=new ImageCache(()=>{},undefined,cards.budget);
  const pass=new PhotoPass(cards.budget),photo=bitmap(800);
  const layout=cardLayout(newCard("markdown",{x:0,y:0},"画板"));
  assert(cards.get(layout,"#000",200,200,()=>{}));
  cache.add("poster",photo.image);
  pass.begin();
  assert.notEqual(pass.get(cache.get("poster")!,180,180),photo.image);
  assert.equal(cards.budget.pixels,40_000+150*150);
  cache.retain(new Set());cache.reset();
  assert.equal(photo.closed(),1);
  assert.equal(cards.budget.pixels,150*150);
  cards.clear();assert.equal(cards.budget.pixels,0);
});

test("late worker results recheck space and only the owning editor can spend or return it",t=>{
  surfaces(t);
  const budget=new PreviewBudget(40_000),pool=new PhotoPreviews(budget),other=new PhotoPreviews();
  const cards=new CardTiles(budget),source=bitmap(800).image,late=bitmap(200),ready=bitmap(200);
  assert.deepEqual(pool.quarter(800,800),{width:200,height:200});
  assert.equal(budget.pixels,0);
  const ctx={drawImage(){}} as unknown as CanvasRenderingContext2D;
  assert(cards.thumbnails.draw(ctx,{},"ink",100,100,10,()=>{}));
  pool.track(source,late.image);assert.equal(late.closed(),1);
  assert.equal(budget.pixels,10_000);
  cards.clear(true);assert.equal(budget.pixels,10_000);
  cards.clear();pool.release(source);
  pool.track(source,ready.image);pool.track(source,ready.image);
  assert.equal(budget.pixels,40_000);
  assert(!cards.thumbnails.draw(ctx,{},"ink",100,100,10,()=>assert.fail()));
  other.release(source);
  assert.equal(new PhotoPass(other.budget).get(source,100,100),source);
  assert.equal(other.budget.pixels,0);
  assert.equal(new PhotoPass(budget).get(source,100,100),ready.image);
  pool.release(source);pool.release(source);
  assert.equal(ready.closed(),1);assert.equal(budget.pixels,0);
});

test("zoom label sheets and individual glyph tiles use the same budget and fall back to native ink",t=>{
  const created=surfaces(t),cards=new CardTiles(new PreviewBudget(512*512)),{budget,labels}=cards;
  t.mock.method(performance,"now",()=>0);
  const box={at:{x:0,y:0},width:120,height:40,rotation:0};
  const item={kind:"nodeLabel",box,text:"画板",rows:["画板"],fontSize:16,weight:500,color:"#222",maxLines:1} as const;
  const native:string[]=[];
  const ctx={drawImage(){},fillText:(s:string)=>native.push(s),measureText:()=>({width:32,
    actualBoundingBoxLeft:16,actualBoundingBoxRight:16,actualBoundingBoxAscent:12,actualBoundingBoxDescent:4})} as unknown as CanvasRenderingContext2D;
  labels.beginZoomFrame();labels.overview(ctx,item);labels.overview(ctx,item);
  assert.equal(budget.pixels,512*512);assert.equal(created.length,1);
  labels.draw(ctx,item,item.color,true);assert.deepEqual(native,["画板"]);
  cards.clear(true);assert.equal(budget.pixels,512*512);
  cards.clear();assert.equal(budget.pixels,0);
  labels.beginZoomFrame();labels.draw(ctx,item,item.color,true);labels.draw(ctx,item,item.color,true);
  assert.equal(created.length,2);assert.equal(budget.pixels,created[1].width*created[1].height);
  labels.overview(ctx,item);assert.deepEqual(native,["画板","画板"]);
  cards.clear();cards.clear();
  assert.equal(budget.pixels,0);assert(created.every(tile=>!tile.width));
});
