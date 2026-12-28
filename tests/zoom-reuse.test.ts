import {test} from "node:test";
import assert from "node:assert/strict";
import {CameraRaster} from "../renderers/canvas2d/camera-raster.ts";
import type {Scene} from "../scene/board.ts";

test("wheel reversals reuse the closest covered zoom level without losing readable text",t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  class Surface{
    width=1;height=1;hasText=false;
    getContext(){
      return new Proxy({fillText:()=>{this.hasText=true;}},
        {get:(target,key)=>Reflect.get(target,key)??(()=>{})});
    }
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Surface});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  const raster=new CameraRaster();
  raster.setBackground("none");
  const at={x:0,y:0};
  const scene:Scene=[{id:"label",picks:[],bounds:{min:at,max:{x:168,y:84}},
    items:[{kind:"text",text:"标签",size:84,at,color:"#111",weight:400,align:"left"}]}];
  let queries=0;
  const render=(zoom:number,x=400)=>{
    const paint=raster.paint({zoom,offset:{x,y:300}},800,600,1,"light",()=>{queries++;return scene;},()=>undefined);
    assert(paint);
    let source:Surface|undefined;
    paint({drawImage:(canvas:Surface)=>{source=canvas;}} as unknown as CanvasRenderingContext2D);
    assert(source);
    return source;
  };
  // At the zoom floor the label is below the five-pixel readability cutoff.
  const detail=render(.075),overview=render(.05);
  assert(detail.hasText);assert(!overview.hasText);
  assert.equal(render(.075),detail);
  assert.equal(render(.056),overview);
  assert.equal(render(.061),detail);
  // The exact level cannot cover this offset, but the overview still can.
  assert.equal(render(.075,600),overview);
  assert.equal(queries,2);
  raster.clear();
});
