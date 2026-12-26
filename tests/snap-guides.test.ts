import test from "node:test";
import assert from "node:assert/strict";
import {drawSnapGuides,type MeasurementSpace,type SnapGuide} from "../renderers/canvas2d/snap-guides.ts";
import {canvasThemes} from "../platform/theme.ts";

const camera={zoom:1,offset:{x:0,y:0}};
const space:MeasurementSpace={left:0,top:0,right:520,bottom:400,widthLabel:"Matched width ",heightLabel:"Matched height "};
const gutters=(axis:"x"|"y",length:number):SnapGuide[]=>[100,225].map(from=>({
  kind:"spacing",axis,from,to:from+length,label:String(length),at:300,lane:{min:60,max:320},targetId:String(from),
}));
function paint(guides:SnapGuide[],ui=space,theme:"light"|"dark"="light"){
  const labels:{text:string;x:number;y:number;color:string}[]=[],dashes:number[][]=[];
  const noop=()=>{};
  const pen={
    save:noop,restore:noop,beginPath:noop,moveTo:noop,lineTo:noop,stroke:noop,roundRect:noop,fill:noop,
    setLineDash(values:number[]){dashes.push(values);},
    measureText(text:string){return {width:7*text.length};},
    fillStyle:"",
    fillText(text:string,x:number,y:number){labels.push({text,x,y,color:this.fillStyle});}
  };
  drawSnapGuides(pen as unknown as CanvasRenderingContext2D,guides,camera,theme,520,400,ui);
  return {labels,dashes};
}

test("small gap labels appear once, flip away from panels and follow light and dark themes",()=>{
  for(const axis of ["x","y"] as const)for(const theme of ["light","dark"] as const){
    const cross=axis==="x"?"y":"x";
    for(const length of [1,2,8,12,18]){
      const guides=gutters(axis,length);
      const {labels}=paint(guides,space,theme);
      assert.equal(labels.length,1);
      assert.equal(labels[0].text,String(length));assert.equal(labels[0].color,canvasThemes[theme].bg);
      assert(labels[0][cross]>320);assert.equal(labels[0][axis],100+length/2);
      const panel=axis==="x"?{top:322,left:0,bottom:400,right:520}:{left:322,top:0,right:520,bottom:400};
      const flipped=paint(guides,{...space,occlusions:[panel]},theme).labels;
      assert.equal(flipped.length,1);assert(flipped[0][cross]<60);
    }
    assert.equal(paint(gutters(axis,88)).labels.length,2);
    assert.equal(paint(gutters(axis,12),{...space,occlusions:[space]}).labels.length,0);
  }
});

test("size badges use localized text, fit the usable viewport and fall back to numbers",()=>{
  const box={min:{x:180,y:140},max:{x:340,y:240}},reference={min:{x:350,y:15},max:{x:510,y:115}};
  const guides:SnapGuide[]=(["x","y"] as const).map(axis=>({kind:"size",axis,box,reference,targetId:"r",size:axis==="x"?160:100}));
  const normal=paint(guides).labels;
  assert(normal.some(l=>l.text==="Matched width 160"));
  assert(normal.some(l=>l.text==="Matched height 100"));
  const small=paint(guides,{...space,right:265,left:150}).labels;
  assert(small.some(l=>l.text==="160"));
  assert(small.every(l=>l.x-l.text.length*3.5>=150&&l.x+l.text.length*3.5<=265));
});

test("center and edge marks remain distinct without relying on color",()=>{
  const guides:SnapGuide[]=([0,1,2] as const).map(i=>({kind:"alignment",axis:"x",from:40,to:140,
    at:60+i*100,targetId:"a",source:i,edge:i,count:2,runs:[{min:40,max:140}]}));
  assert.deepEqual(paint(guides).dashes.map(pattern=>pattern.length>0),[false,true,false]);
});
