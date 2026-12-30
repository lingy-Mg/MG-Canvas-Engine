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
  let strokes=0;
  const noop=()=>{};
  const pen={
    save:noop,restore:noop,beginPath:noop,moveTo:noop,lineTo:noop,stroke(){strokes++;},roundRect:noop,fill:noop,
    setLineDash(values:number[]){dashes.push(values);},
    measureText(text:string){return {width:7*text.length};},
    fillStyle:"",
    fillText(text:string,x:number,y:number){labels.push({text,x,y,color:this.fillStyle});}
  };
  drawSnapGuides(pen as unknown as CanvasRenderingContext2D,guides,camera,theme,520,400,ui);
  return {labels,dashes,strokes};
}

test("every equal gap has its own number, including short rulers in both themes and directions",()=>{
  for(const axis of ["x","y"] as const)for(const theme of ["light","dark"] as const){
    const cross=axis==="x"?"y":"x";
    for(const length of [1,2,8,12,18]){
      const guides=gutters(axis,length);
      const {labels}=paint(guides,space,theme);
      const centers=[100+length/2,225+length/2];
      assert.deepEqual(labels.map(l=>l[axis]),centers);
      assert(labels.every(l=>l.text===String(length)&&l.color===canvasThemes[theme].bg));
      assert(labels[0][cross]>320);assert.equal(labels[0][cross],labels[1][cross]);
      const panel=axis==="x"?{top:322,left:0,bottom:400,right:520}:{left:322,top:0,right:520,bottom:400};
      const flipped=paint(guides,{...space,occlusions:[panel]},theme).labels;
      assert.deepEqual(flipped.map(l=>l[axis]),centers);
      assert(flipped.every(l=>l[cross]<60));
    }
    assert.equal(paint(gutters(axis,88)).labels.length,2);
    assert.equal(paint(gutters(axis,12),{...space,occlusions:[space]}).labels.length,0);
  }
});

test("when both sides are blocked, short rulers keep their brackets without painting numbers over the objects",()=>{
  for(const axis of ["x","y"] as const){
    const ui=axis==="x"?{...space,top:55,bottom:325}:{...space,left:55,right:325};
    // A two-digit badge is 24 by 18 pixels, with two pixels of clearance at each end.
    const fit=axis==="x"?28:22;
    for(const length of [2,fit-1]){
      const {labels,strokes}=paint(gutters(axis,length),ui);
      assert.deepEqual(labels,[]);
      assert.equal(strokes,2);
    }
    assert.equal(paint(gutters(axis,fit),ui).labels.length,2);
  }
});

test("a repeated value may need a different label position for each gap",()=>{
  const guides=gutters("y",18);
  const right={left:322,top:80,right:520,bottom:130},left={left:0,top:210,right:58,bottom:260};
  const {labels}=paint(guides,{...space,occlusions:[right,left]});
  assert.deepEqual(labels.map(l=>[l.text,l.y]),[["18",109],["18",234]]);
  assert(labels[0].x<60&&labels[1].x>320);
  // One 88 fits between the objects, the other has to move out of the way.
  const mixed=paint(gutters("y",88),{...space,occlusions:[{left:280,top:250,right:320,bottom:290}]}).labels;
  assert.deepEqual(mixed.map(l=>[l.text,l.y]),[["88",144],["88",269]]);
  assert(mixed[0].x===300&&mixed[1].x>320);
});

test("three closely spaced brackets alternate sides to keep all the numbers legible",()=>{
  const guides:SnapGuide[]=[100,112,124].map(from=>({
    kind:"spacing",axis:"y",from,to:from+2,label:"2",at:300,lane:{min:60,max:320},targetId:String(from),
  }));
  const {labels}=paint(guides);
  assert.deepEqual(labels.map(l=>[l.text,l.y]),[["2",101],["2",113],["2",125]]);
  assert(labels[0].x>320&&labels[1].x<60&&labels[2].x===labels[0].x);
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
