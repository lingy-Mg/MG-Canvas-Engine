import {test} from "node:test";
import assert from "node:assert/strict";
import {bindSurface,defaultSurface,hexColor,parseSurface,resolveSurface,type SurfaceState} from "../app/canvas-surface.ts";
import {canvasThemes,contrastRatio} from "../platform/theme.ts";
import {BackgroundPainter} from "../renderers/canvas2d/background.ts";
import {surfaceGrid,surfaceTone,textureKinds,texturePixels} from "../renderers/canvas2d/texture.ts";

test("automatic paper preserves old drawings, theme follows chrome and fixed colors select their own ink",()=>{
  for(const theme of ["light","dark"] as const){
    assert.deepEqual(resolveSurface({settings:defaultSurface},theme,"#123456"),
      {theme,color:"#123456",surface:undefined});
    const follow=resolveSurface({settings:{...defaultSurface,color:"theme"}},theme,"#abcdef");
    assert.equal(follow.surface?.color,canvasThemes[theme].bg);
    assert.equal(follow.theme,theme);
    for(const [color,ink] of [["#fff6e2","light"],["#153b35","dark"]] as const){
      const preset=resolveSurface({settings:{...defaultSurface,color}},theme);
      const custom=resolveSurface({settings:{...defaultSurface,color:"custom",custom:color}},theme);
      assert.deepEqual(custom,preset);
      assert.equal(custom.theme,ink);
      assert.ok(contrastRatio(surfaceGrid(color),color)!>1.2);
    }
  }
});

test("texture brightness accounts for alpha, intensity and the color underneath",()=>{
  const image={id:"local",tile:{} as HTMLCanvasElement,average:"#000000",alpha:.8};
  const settings={...defaultSurface,color:"#ffffff",texture:"image",strength:100,size:175} as const;
  const {surface,theme}=resolveSurface({settings,image},"light");
  assert.equal(surface?.texture?.scale,1.75);
  assert.equal(surfaceTone("#ffffff",surface?.texture),"#333333");
  assert.equal(theme,"dark");
  assert.equal(resolveSurface({settings:{...settings,strength:20},image},"dark").theme,"light");
  assert.equal(resolveSurface({settings:{...settings,strength:0},image},"dark").surface?.texture,undefined);
  assert.equal(resolveSurface({settings},"dark").surface?.texture,undefined);
});

test("local settings accept complete hex colors and discard malformed values independently",()=>{
  for(const input of [null,"{","[]","true","bad"])assert.deepEqual(parseSurface(input),defaultSurface);
  assert.equal(hexColor("00AcE9"),"#00ace9");
  assert.equal(hexColor("#00AcE9"),"#00ace9");
  for(const input of ["#FFF","transparent","12345678",{},null])assert.equal(hexColor(input),undefined);
  assert.deepEqual(parseSurface(JSON.stringify({color:"#Fa4567",custom:42,texture:"toString",strength:101,size:0})),
    {...defaultSurface,color:"#fa4567"});
  for(const texture of textureKinds){
    const settings={...defaultSurface,color:"custom",texture,size:400,strength:100};
    assert.deepEqual(parseSurface(JSON.stringify(settings)),settings);
  }
});

test("surface changes sync across windows without echo and survive blocked storage for the session",t=>{
  const key="mg-canvas:workspace-surface",writes:string[]=[];
  const localStorage={getItem:()=>null,setItem(k:string,value:string){
    assert.equal(k,key);writes.push(value);throw Error("quota");
  }};
  const host=Object.assign(new EventTarget(),{localStorage});
  Object.defineProperty(globalThis,"window",{configurable:true,value:host});
  t.after(()=>Reflect.deleteProperty(globalThis,"window"));
  const signal=new AbortController();
  let state!:SurfaceState;
  bindSurface(signal.signal,s=>{state=s;});
  assert.equal(writes.length,0);
  state.change({color:"theme",texture:"paper"});
  assert.equal(state.settings.texture,"paper");
  assert.ok(state.temporary);
  assert.deepEqual(parseSurface(writes[0]),state.settings);
  const broadcast=(k:string|null,val:string|null)=>host.dispatchEvent(Object.assign(new Event("storage"),{key:k,newValue:val,storageArea:localStorage}));
  broadcast(key,'{"color":"#171717","texture":"linen"}');
  assert.equal(state.settings.texture,"linen");
  assert.ok(!state.temporary);
  broadcast(null,null);
  assert.deepEqual(state.settings,defaultSurface);
  signal.abort();
  broadcast(key,writes[0]);
  assert.deepEqual(state.settings,defaultSurface);
  assert.equal(writes.length,1);
});

test("seeded textures are distinct, reproducible and have both light and dark grain",()=>{
  const samples=new Set<string>();
  for(const kind of textureKinds){
    const pixels=texturePixels(kind);
    assert.deepEqual(texturePixels(kind),pixels);
    assert.equal(pixels.length,256*256*4);
    let lights=0,shadows=0;
    for(let i=0;i<pixels.length;i+=4)if(pixels[i+3]>10){
      if(pixels[i]===255)lights++;else shadows++;
    }
    assert.ok(lights>5000&&shadows>5000,kind);
    samples.add(pixels.slice(0,80).join());
  }
  assert.equal(samples.size,textureKinds.length);
});

test("one cached pattern covers negative pans, zoom and offset export cuts without a phase shift",()=>{
  const matrices:DOMMatrix2DInit[]=[],repeats:string[]=[],fills:number[][]=[];
  const ctx={
    createPattern:(_:unknown,repeat:string)=>{
      repeats.push(repeat);
      return {setTransform:(m:DOMMatrix2DInit)=>matrices.push(m)};
    },save(){},restore(){},fillRect:(...args:number[])=>fills.push(args),
  } as unknown as CanvasRenderingContext2D;
  const texture={tile:{width:19,height:13} as HTMLCanvasElement,id:"local",scale:1.25,opacity:.5};
  const painter=new BackgroundPainter();
  for(const zoom of [1,.25,1.5,4])for(const cut of [0,4096,8192]){
    const offset={x:32.5-cut,y:-10009.125+cut};
    painter.textureFill(ctx,510,260,zoom,offset,texture);
    const {a,d,e,f}=matrices.at(-1)!;
    assert.equal(a,zoom*texture.scale);assert.equal(d,a);
    assert.ok(Number.isInteger((offset.x-e!)/(a*19)));
    assert.ok(Number.isInteger((offset.y-f!)/(d*13)));
    assert.deepEqual(fills.at(-1),[0,0,510,260]);
  }
  assert.deepEqual(repeats,["repeat"]);
  painter.textureFill(ctx,510,260,1,{x:0,y:0},undefined);
  assert.equal(fills.length,12);
  painter.textureFill(ctx,510,260,1,{x:0,y:0},texture);
  assert.equal(repeats.length,2);
});
