import {test} from "node:test";
import assert from "node:assert/strict";
import {newCard,type CardLayout,type CardGlyphs} from "../features/card-content.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import {cardWindow,minimumCardSize} from "../renderers/canvas2d/card-window.ts";

function row(i:number):CardGlyphs{
  return {at:i,text:"row"+i,x:8,baseline:i*20+.6,width:40,size:16,font:"400 16px sans-serif"};
}
function documentLayout(glyphs:readonly CardGlyphs[]):CardLayout{
  return {glyphs,height:glyphs.length*20,blocks:[],bands:[]};
}

test("long card windows reuse the minimum size and skip distant runs without assuming ordered baselines",()=>{
  const runs=Array.from({length:8193},(_,i)=>row(i));
  runs[122]={...runs[122],size:9};
  const center=4096;
  [runs[center-3],runs[center+3]]=[runs[center+3],runs[center-3]];
  let reads=0;
  const layout=documentLayout(new Proxy(runs,{get(obj,key){
    if(key!=="length")reads++;
    return Reflect.get(obj,key);
  }}));
  assert.equal(minimumCardSize(layout),9);
  assert.equal(reads,runs.length);
  reads=0;
  for(const top of [-80,0,100,center*20-100,center*20+24,layout.height-32,layout.height+100]){
    const bottom=top+82;
    const range=cardWindow(layout,top,bottom)!;
    assert(range.end>=range.start&&range.end-range.start<=192);
    const visible=(g:CardGlyphs)=>Math.round(g.baseline)+2*g.size>=top&&Math.round(g.baseline)-2*g.size<=bottom;
    assert.deepEqual(runs.slice(range.start,range.end).filter(visible),runs.filter(visible));
    assert.equal(minimumCardSize(layout),9);
  }
  assert.equal(reads,0);
  assert.equal(cardWindow(layout,-Infinity,Infinity),undefined);
  assert.equal(cardWindow(documentLayout([row(0)]),10,20),undefined);
  assert.equal(minimumCardSize(documentLayout([row(0)])),16);
});

test("native and uncached miniature cards clip formula ink, bands and decorated code to the viewport",()=>{
  const glyphs=Array.from({length:512},(_,i)=>row(i));
  const formula=(i:number,top:number,text:string):CardGlyphs=>({...row(i),
    formula:{width:80,height:100,top,shapes:[{x:0,y:top,sx:1,sy:1,size:16,text}]}});
  // The first formula's baseline is in view but its ink is above. The
  // second extends into the viewport from an otherwise invisible block.
  glyphs[54]=formula(54,-600,"above");
  glyphs[144]=formula(144,-3670,"visible");
  glyphs[52]={...glyphs[52],font:"400 16px monospace",underline:true,color:"#20569e"};
  const layout:CardLayout={...documentLayout(glyphs),hasMath:true,hasJson:true,bands:[
    {kind:"rule",x:22,y:10,width:170,height:2},
    {kind:"rule",x:22,y:1030,width:170,height:2}
  ]};
  const base=newCard("markdown",{x:0,y:0},"原文");
  const render=(zoom:number,rotation=0)=>{
    const box={...base,at:{x:10,y:-1000},height:layout.height,width:400,rotation};
    const texts:string[]=[],fills:number[]=[],fonts=new Map<string,string>();
    const ctx=new Proxy({font:"",fillText(text:string){texts.push(text);fonts.set(text,this.font);},
      fillRect(x:number,y:number){if(x===8||x===22)fills.push(y);}},
      {get:(obj,key)=>Reflect.get(obj,key)??(()=>{})});
    const view=new CanvasView({getContext:()=>ctx} as unknown as HTMLCanvasElement,
      {overviewDetail:true,interactive:true,background:"none"});
    view.size(600,100,1);
    view.draw([{id:box.id,items:[{kind:"cardText",box,layout}],picks:[],
      bounds:{min:box.at,max:{x:410,y:box.at.y+box.height}}}],{zoom,offset:{x:0,y:0}});
    return {texts,fills,fonts};
  };
  for(const zoom of [1,.25]){
    const {texts,fills,fonts}=render(zoom);
    assert.deepEqual(texts,[...glyphs.filter(g=>!g.formula&&Math.round(g.baseline)+32>=1000&&
      Math.round(g.baseline)-32<=1000+100/zoom).map(g=>g.text),"visible"]);
    assert.equal(fonts.get("row52"),"400 16px monospace");
    assert.deepEqual(fills,[1030,1042]);
  }
  assert.equal(render(.25,.2).texts.length,glyphs.length);
});
