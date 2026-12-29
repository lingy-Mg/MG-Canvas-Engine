import {test} from "node:test";
import assert from "node:assert/strict";
import {demo} from "../app/demo.ts";
import type {Connector,BoardDocument,ShapeObject} from "../core/document.ts";
import {DEFAULT_SHAPE_STROKE,resolveEndpoint} from "../core/document.ts";
import {boxBounds,panBy,PORT_IDS,worldToScreen} from "../core/geometry.ts";
import type {Point} from "../core/geometry.ts";
import {buildScene,fitScene,hitTest,marqueeHit} from "../scene/board.ts";
import {mindPalette} from "../scene/mindmap-palette.ts";
import {connectorArrows} from "../scene/connector-arrows.ts";
import {canvasStroke,canvasThemes,contrastRatio} from "../platform/theme.ts";
import type {Scene} from "../scene/board.ts";
import {CanvasView,CardTiles} from "../renderers/canvas2d/canvas.ts";
import {paintConnector} from "../renderers/canvas2d/connector.ts";
import {revealPrimitive} from "../renderers/canvas2d/reveal.ts";
import {cardDisplayLayout,cardLayout,cardOffsetAt,cardPlaceholders,newCard,stickyRowTop} from "../features/card-content.ts";
import {cardEditPan} from "../app/card-editor.ts";
import {shapePreset} from "../features/flow.ts";
import {createSection} from "../features/sections.ts";
import {placementBox} from "../app/text-placement.ts";
import {canvasGrid} from "../scene/canvas-grid.ts";
import {createTable} from "../features/table.ts";
import {createCalendar} from "../features/calendar.ts";
import {initialTextBox} from "../features/standalone.ts";
import {newComponent} from "../features/components.ts";
import {topicBox,topicTier} from "../features/mindmap-layout.ts";

function recorded(scene:Scene,editing?:{objectId:string;topicId?:string},theme:"light"|"dark"="light",cardPlaceholders=false,overviewZoom?:number){
  const texts=new Set<string>(),textColors=new Map<string,string>(),fills=new Set<string>(),triangles:Point[][]=[];
  const captions:{text:string;x:number;y:number;font:string;align:string}[]=[];
  const strokes:{color:string;cap:string;join:string;points:Point[];width:number}[]=[];
  const paints:{color:string;path?:Path2D}[]=[];
  const samples:Point[]=[];
  let path:Point[]=[];
  const arcs=new Map<string,number>();
  const methods={beginPath:()=>{path=[];},moveTo:(x:number,y:number)=>path.push({x,y}),lineTo:(x:number,y:number)=>path.push({x,y}),
    strokeStyle:"",lineCap:"",lineJoin:"miter",lineWidth:0,
    stroke(){strokes.push({color:this.strokeStyle,cap:this.lineCap,join:this.lineJoin,points:path,width:this.lineWidth});},
    fillStyle:"",fill(outline?:Path2D){fills.add(this.fillStyle);paints.push({color:this.fillStyle,path:outline});if(path.length===3)triangles.push(path);},
    arc(){arcs.set(this.fillStyle,(arcs.get(this.fillStyle)??0)+1);},
    getImageData(x:number,y:number){samples.push({x,y});return {data:[0,0,0,255]};},
    font:"",textAlign:"",fillText(text:string,x:number,y:number){
      texts.add(text);textColors.set(text,this.fillStyle);captions.push({text,x,y,font:this.font,align:this.textAlign});
    },measureText:(text:string)=>({width:Array.from(text).length*8})};
  const context=new Proxy(methods,{get:(target,key)=>Reflect.get(target,key)??(()=>{})});
  const view=new CanvasView({getContext:()=>context} as unknown as HTMLCanvasElement,{cardPlaceholders,overviewDetail:overviewZoom!==undefined});
  const camera=overviewZoom===undefined?fitScene(scene,800,550):{zoom:overviewZoom,offset:{x:40,y:40}};
  view.setTheme(theme);view.size(800,550,1);view.draw(scene,camera,[],undefined,undefined,editing);
  return {texts,textColors,fills,triangles,strokes,arcs,paints,captions,samples,cardCharacters:view.paintedCardCharacters};
}
test("transparent cards in the gap between objects avoid pixel readback but retain contrast over artwork",()=>{
  const left=shapePreset("process",{x:90,y:80}),right=shapePreset("process",{x:630,y:400});
  const card={...newCard("markdown",{x:0,y:0},"说明","transparent"),at:{x:260,y:140},width:200,height:160};
  const under={...shapePreset("process",{x:360,y:220}),fill:"#000000"};
  const render=(zoom:number,...items:ShapeObject[])=>recorded(buildScene({...demo,
    order:items.map(i=>i.id),objects:Object.fromEntries(items.map(i=>[i.id,i]))}),undefined,"light",false,zoom);
  for(const zoom of [.35,.75,1]){
    const gap=render(zoom,left,right,card,under);
    assert.deepEqual(gap.samples,[]);
    assert.equal(gap.textColors.get("说明"),render(zoom,card).textColors.get("说明"));
    const overlap=render(zoom,left,right,under,card);
    assert.deepEqual(overlap.samples,[{x:Math.floor(360*zoom+40),y:Math.floor(220*zoom+40)}]);
    assert(contrastRatio(overlap.textColors.get("说明")!,"#000000")!>=4.5);
  }
});
test("a tall card submits only nearby rows, keeping visible lines, decorations and rotated text",()=>{
  const card={...newCard("markdown",{x:0,y:0},Array.from({length:100},(_,i)=>"row"+i+" words").join("\n")),
    at:{x:30,y:-950}};
  const render=(item:typeof card)=>recorded(buildScene({...demo,order:[item.id],objects:{[item.id]:item}}),undefined,"light",false,1);
  const {texts,cardCharacters,captions}=render(card);
  assert.equal(cardCharacters,captions.reduce((sum,line)=>sum+line.text.length,0));
  assert(cardCharacters>0&&cardCharacters<card.label.length/2);
  const rows=cardLayout(card).glyphs.filter(g=>g.text.startsWith("row"));
  assert(!texts.has("row0")&&!texts.has("row99")&&!texts.has(" "));
  const visible=rows.filter(g=>g.baseline+card.at.y+40>=0&&g.baseline+card.at.y+40<=550);
  assert(visible.length>10&&visible.every(g=>texts.has(g.text)));
  assert(render({...card,rotation:Math.PI/2}).texts.has("row0"));
  assert(render({...card,content:{...card.content,underline:true}}).texts.has(" "));
});
test("tiny document and sticky text retain real lines, reuse their pixels and return to native type",t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const glyphs:string[]=[],native:string[]=[],tiles:Tile[]=[],copies:Tile[]=[];
  const context=(output:string[])=>new Proxy({
    fillText:(text:string)=>output.push(text),drawImage:(source:Tile)=>copies.push(source),
    measureText:(text:string)=>({width:8*text.length})
  },{get:(obj,key)=>Reflect.get(obj,key)??(()=>{})});
  class Tile{
    width:number;height:number;
    constructor(w:number,h:number){this.width=w;this.height=h;tiles.push(this);}
    getContext(){return context(glyphs);}
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Tile});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  const a=newCard("markdown",{x:250,y:200},"长文\n甲乙"),b=newCard("sticky",{x:620,y:200},"便签");
  const scene=buildScene({...demo,order:[a.id,b.id],objects:{[a.id]:a,[b.id]:b}});
  const cardTiles=new CardTiles();
  const view=new CanvasView({getContext:()=>context(native)} as unknown as HTMLCanvasElement,
    {interactive:true,overviewDetail:true,cardTiles,background:"none"});
  view.size(1100,700,1);
  const render=(zoom:number)=>view.draw(scene,{zoom,offset:{x:20,y:20}});
  render(.05);
  assert.match(glyphs.join(""),/长文甲乙便签/);
  assert.equal(tiles.length,2);assert.equal(copies.length,2);
  const before=glyphs.length;
  cardTiles.clear(true);
  render(.24);
  assert.equal(glyphs.length,before);assert.equal(copies.length,4);
  assert.equal(copies[0],copies[2]);assert.equal(copies[1],copies[3]);
  assert.equal(native.length,0);
  render(1);
  assert.match(native.join(""),/长文甲乙便签/);
  assert.equal(copies.length,4);
  cardTiles.clear();
  assert(tiles.every(tile=>!tile.width));
  Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  native.length=0;render(.05);
  assert.match(native.join(""),/长文甲乙便签/);
});
test("dense Markdown reuses bounded motion pixels across zoom levels while sharp paints retain native glyphs",t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const allocations:Tile[]=[];
  let glyphs=0,copies=0,transferred=0,closed=0;
  const context=new Proxy({fillText:()=>glyphs++,drawImage:()=>copies++},{get:(obj,key)=>Reflect.get(obj,key)??(()=>{})});
  class Tile{
    width:number;height:number;
    constructor(w:number,h:number){this.width=w;this.height=h;allocations.push(this);}
    getContext(){return context;}
    transferToImageBitmap(){
      transferred=this.width;
      return {width:this.width,height:this.height,close(){closed++;}};
    }
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Tile});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  const card={...newCard("markdown",{x:0,y:0},"图文资料 ".repeat(180)),at:{x:20,y:10},width:420,height:1200};
  const scene=buildScene({...demo,order:[card.id],objects:{[card.id]:card}});
  const cardTiles=new CardTiles(),canvas={getContext:()=>context} as unknown as HTMLCanvasElement;
  const render=(motionPreview:boolean,zoom:number)=>{
    const view=new CanvasView(canvas,{overviewDetail:true,cardTiles,motionPreview,background:"none"});
    view.size(1280,850,motionPreview?.5:1);
    view.draw(scene,{zoom,offset:{x:0,y:0}});
    return view;
  };
  render(false,.6);assert(glyphs>0);assert.equal(copies,0);
  render(true,.65);
  const count=glyphs;
  assert.equal(allocations.length,1);assert.equal(allocations[0].width,252);
  render(true,.7);assert.equal(glyphs,count);assert.equal(copies,2);
  render(true,.1);assert.equal(copies,2);
  render(false,.7);assert(glyphs>count);assert.equal(copies,2);
  const layout=cardLayout(card);
  const fail=()=>assert.fail("changed colour or geometry must not reuse the same pixels");
  assert.equal(cardTiles.get(layout,"#ffaa00",420,1200,fail),undefined);
  assert.equal(cardTiles.get({...layout},"#000",4000,4000,fail),undefined);
  cardTiles.clear();assert.equal(allocations[0].width,0);
  const sharp=render(false,1.25),characters=sharp.paintedCardCharacters;
  assert(sharp.warmCard(scene[0],cardTiles));
  assert(!sharp.warmCard(scene[0],cardTiles));
  assert.equal(sharp.paintedCardCharacters,characters);
  assert.equal(transferred,315);assert.equal(allocations[1].width,0);
  const warmed=glyphs;
  render(true,.7);assert.equal(glyphs,warmed);assert.equal(copies,3);
  cardTiles.clear();cardTiles.clear();assert.equal(closed,1);
});
test("sketch Markdown keeps its lettering and fitted advances in cold, warmed and miniature previews",t=>{
  type Sample={text:string;font:string;limit?:number};
  let painted=0;
  class Surface{
    samples:Sample[]=[];
    copies:Surface[]=[];
    width:number;height:number;
    constructor(w:number,h:number){this.width=w;this.height=h;}
    getContext(){
      const {samples,copies}=this;
      return new Proxy({font:"",createPattern:false,
        fillText(text:string,_x:number,_y:number,limit?:number){
          painted++;
          if(text==="Saturated"||text==="Hydrocarbon"||text==="正文")samples.push({text,font:this.font,limit});
        },
        drawImage(source:Surface){copies.push(source);samples.push(...source.samples);}
      },{get:(obj,key)=>Reflect.get(obj,key)??(()=>{})});
    }
  }
  class Path{closePath(){} moveTo(){} lineTo(){} bezierCurveTo(){}}
  for(const [key,value] of Object.entries({OffscreenCanvas:Surface,Path2D:Path})){
    const prior=Object.getOwnPropertyDescriptor(globalThis,key);
    Object.defineProperty(globalThis,key,{configurable:true,value});
    t.after(()=>{if(prior)Object.defineProperty(globalThis,key,prior);else Reflect.deleteProperty(globalThis,key);});
  }
  const source="# Saturated Hydrocarbon\n正文 "+"数据记录 ".repeat(120);
  const base=newCard("markdown",{x:0,y:0},source);
  for(const fontFamily of [undefined,"simhei"] as const){
    const card={...base,at:{x:20,y:10},width:462,height:1200,content:{...base.content,fontFamily,fontSize:16}};
    const widths=new Map(cardLayout(card).glyphs.map(g=>[g.text,g.width]));
    const scene=buildScene({...demo,order:[card.id],objects:{[card.id]:card}});
    const cardTiles=new CardTiles();
    const render=(motionPreview:boolean,zoom:number,theme="sketch")=>{
      const surface=new Surface(1280,850);
      const view=new CanvasView(surface as unknown as HTMLCanvasElement,
        {interactive:true,overviewDetail:true,cardTiles,motionPreview,background:"none"});
      view.setDrawingTheme(theme);view.size(1280,850,motionPreview?.5:1);
      view.draw(scene,{zoom,offset:{x:0,y:0}});
      return {view,...surface};
    };
    const sharp=render(false,1.25),plain=render(false,1.25,"paper");
    for(const {samples} of [sharp,plain])assert.deepEqual(samples.map(s=>s.text),["Saturated","Hydrocarbon","正文"]);
    for(const run of sharp.samples){
      assert.match(run.font,fontFamily?/SimHei/:/Segoe Print/);
      assert.equal(run.limit,fontFamily?undefined:widths.get(run.text));
    }
    assert(plain.samples.every(s=>!s.font.includes("Segoe Print")&&s.limit===undefined));
    const cold=render(true,.7);
    assert.equal(cold.copies.length,1);
    assert.deepEqual(cold.samples,sharp.samples);
    cardTiles.clear();
    assert(sharp.view.warmCard(scene[0],cardTiles));
    const warmed=painted;
    const warm=render(true,.7);
    assert.equal(warm.copies.length,1);
    assert.deepEqual(warm.samples,sharp.samples);
    assert.equal(render(true,.24).copies[0],warm.copies[0]);
    assert.equal(painted,warmed);
    for(const zoom of [.7,.24])assert.deepEqual(render(true,zoom,"paper").samples,plain.samples);
    cardTiles.clear();
    const tiny=render(true,.24);
    assert.equal(tiny.copies.length,1);
    assert.deepEqual(tiny.samples,sharp.samples);
  }
});
test("diamonds without an explicit stroke width retain round corners on a fresh canvas",()=>{
  const original=demo.objects["flow-decision"];assert(original.kind==="shape");
  const shape={...original,shape:"diamond" as const,strokeWidth:undefined};
  const scene=buildScene({...demo,order:[shape.id],objects:{[shape.id]:shape}});
  assert.equal(recorded(scene).strokes[0].join,"round");
});
test("zoomed-out section names stay centered and visible over contents in both themes",()=>{
  const region={...createSection({at:{x:0,y:0},width:540,height:330}),title:"审批流程",description:"用途说明"};
  const shape={...shapePreset("process",{x:270,y:165}),label:"确认"};
  const scene=buildScene({...demo,schemaVersion:7,order:[region.id,shape.id],objects:{[region.id]:region,[shape.id]:shape}});
  for(const theme of ["light","dark"] as const){
    const detail=recorded(scene,undefined,theme,false,1);
    assert(detail.texts.has(region.description));
    assert.equal(detail.captions.find(row=>row.text===region.title)?.align,"left");
    for(const zoom of [.35,.05]){
      const overview=recorded(scene,undefined,theme,false,zoom);
      const label=overview.captions.at(-1)!;
      assert.equal(label.text,region.title);assert.equal(label.align,"center");
      assert.equal(label.x,40+270*zoom);assert.equal(label.y,40+165*zoom);
      assert(parseFloat(label.font.split(" ")[1])>17*zoom);
      assert.equal(overview.captions.filter(row=>row.text===region.title).length,1);
      assert(!overview.texts.has(region.description));
      assert.equal(overview.textColors.get(region.title),detail.textColors.get(region.title));
    }
  }
});
test("overview rendering drops unreadable labels while keeping their shape, selection and full-detail rendering",()=>{
  const original=demo.objects["flow-source"];assert(original.kind==="shape");
  const shape={...original,at:{x:0,y:0},label:"节点文字"};
  const scene=buildScene({...demo,order:[shape.id],objects:{[shape.id]:shape}});
  const overview=recorded(scene,undefined,"light",false,.05);
  assert(overview.fills.has(shape.fill));assert.equal(overview.texts.size,0);
  assert.equal(hitTest(scene,{x:shape.width/2,y:shape.height/2},0),shape.id);
  assert(recorded(scene,undefined,"light",false,1).texts.has(shape.label));
});
test("dark flow outlines honor preset and custom paints without rewriting the light appearance",()=>{
  const center={x:100,y:100},process=shapePreset("process",center),decision=shapePreset("decision",center);
  const triangle={...shapePreset("triangle",center),label:"节点"};
  const legacyProcess=demo.objects["flow-source"],legacyDecision=demo.objects["flow-decision"];
  assert(legacyProcess.kind==="shape"&&legacyDecision.kind==="shape");
  const sceneFor=(shape:ShapeObject)=>buildScene({...demo,order:[shape.id],objects:{[shape.id]:shape}});
  const outlines=[[process,"#7e9acb"],[decision,"#b29261"],[triangle,"#73a799"],
    [legacyProcess,"#7e9acb"],[legacyDecision,"#b29261"]] as const;
  for(const [shape,stroke] of outlines){
    const scene=sceneFor(shape),light=recorded(scene),dark=recorded(scene,undefined,"dark");
    assert(light.fills.has(shape.fill)&&light.strokes.some(path=>path.color===shape.stroke));
    assert(dark.fills.has(canvasThemes.dark.bg)&&!dark.fills.has(shape.fill));
    assert(dark.strokes.some(path=>path.color===stroke));
    assert.equal(dark.textColors.get(shape.label),canvasThemes.dark.ink);
    assert(contrastRatio(stroke,canvasThemes.dark.bg)!>=3);
    assert.equal(hitTest(scene,{x:shape.at.x+shape.width/2,y:shape.at.y+shape.height/2},0),shape.id);
  }
  const custom=[{...process,fill:"#ffe0ba",stroke:"#bf86cb",strokeWidth:3},
    {...decision,fill:"#dbeafe",stroke:"#2e282f"},
    {...triangle,fill:"#bfb5ef",stroke:"transparent",strokeWidth:5},
    {...process,fill:"#eebf69",strokeWidth:0},
    {...process,fill:decision.fill,stroke:decision.stroke}];
  for(const shape of custom){
    const saved=structuredClone(shape);
    const scene=sceneFor(shape),dark=recorded(scene,undefined,"dark"),light=recorded(scene);
    assert(dark.fills.has(canvasThemes.dark.bg)&&!dark.fills.has(shape.fill));
    assert.equal(dark.textColors.get(shape.label),canvasThemes.dark.ink);
    const outline=dark.strokes[0],needsOutline=shape.strokeWidth===0||shape.stroke==="transparent";
    assert.equal(outline.width,needsOutline?DEFAULT_SHAPE_STROKE:shape.strokeWidth??DEFAULT_SHAPE_STROKE);
    assert(contrastRatio(outline.color,canvasThemes.dark.bg)!>=4.5);
    if((contrastRatio(shape.stroke,canvasThemes.dark.bg)??0)>=4.5&&!needsOutline)assert.equal(outline.color,shape.stroke);
    assert(light.fills.has(shape.fill));
    assert.equal(light.strokes[0]?.color,shape.strokeWidth===0?undefined:shape.stroke);
    assert.deepEqual(shape,saved);
  }
  const card={...newCard("sticky",center,"便签"),fill:process.fill,stroke:process.stroke};
  const paper=recorded(sceneFor(card),undefined,"dark");
  assert(paper.fills.has(card.fill)&&paper.strokes.some(path=>path.color===card.stroke));
  const clear=recorded(sceneFor({...process,fill:"transparent"}),undefined,"dark");
  assert(!clear.fills.has(canvasThemes.dark.bg)&&clear.strokes.some(path=>path.color===process.stroke));
});
test("overview ink reuses a reduced centerline and leaves full-resolution paths and hits intact",()=>{
  const ink={kind:"ink",id:"overview-ink",at:{x:0,y:0},baseWidth:4,color:"#263655",brushVersion:1,
    samples:Array.from({length:300},(_,i)=>[i,Math.round(5*Math.sin(i/17)),.5+.25*Math.sin(i/13)] as const)} as const;
  const scene=buildScene({...demo,schemaVersion:2,order:[ink.id],objects:{[ink.id]:ink}});
  const tiny=recorded(scene,undefined,"light",false,.05);
  assert(!tiny.arcs.has(ink.color));assert.equal(tiny.strokes.length,1);
  assert(tiny.strokes[0].points.length<ink.samples.length/4);
  const last=ink.samples.at(-1)!;
  assert.deepEqual(tiny.strokes[0].points.at(-1),{x:last[0],y:last[1]});
  assert.equal(hitTest(scene,{x:last[0],y:last[1]},0),ink.id);
  const quarter=recorded(scene,undefined,"light",false,.25);
  assert(!quarter.arcs.has(ink.color));assert.equal(quarter.strokes.length,1);
  const enlarged=recorded(scene,undefined,"light",false,.6);
  assert((enlarged.arcs.get(ink.color)??0)>0,"visible pressure differences retain the variable-width outline");
  assert.equal(recorded(scene,undefined,"light",false,1).arcs.get(ink.color),ink.samples.length);
  assert.equal(recorded(scene).arcs.get(ink.color),ink.samples.length);
});
test("committed subpixel ink keeps its exact centerline and small pressure changes at overview zoom",()=>{
  for(const fixed of [false,true]){
    const samples=Array.from({length:73},(_,i)=>[i*.75,Math.sin(i/4)*1.3,fixed?.5:.47+.1*Math.sin(i/9)] as const);
    const ink={kind:"ink",id:"live-ink",at:{x:0,y:0},baseWidth:6,color:"#116677",brushVersion:1,subpixel:true,samples} as const;
    const scene=buildScene({...demo,schemaVersion:2,order:[ink.id],objects:{[ink.id]:ink}});
    const overview=recorded(scene,undefined,"light",false,.05);
    if(fixed)assert.equal(overview.strokes.find(s=>s.color===ink.color)?.points.length,samples.length);
    else assert.equal(overview.arcs.get(ink.color),samples.length);
  }
});
test("default frames use whole base cells regardless of snapping, pattern, pan or zoom",()=>{
  const at={x:17,y:31},camera={zoom:1,offset:{x:0,y:0}};
  const sizes={
    process:shapePreset("process",at),decision:shapePreset("decision",at),triangle:shapePreset("triangle",at),
    sticky:newCard("sticky",at),text:newCard("sticky",at,"","transparent"),markdown:newCard("markdown",at),
    calendar:createCalendar(at),table:createTable(at),section:placementBox("section",at,camera),mind:placementBox("mind",at,camera),
  };
  for(const item of [...Object.values(sizes),initialTextBox]){
    assert.equal(item.width%22,0);assert.equal(item.height%22,0);
  }
  assert.deepEqual([sizes.table.width/2,sizes.table.height/2],[154,44]);
  for(const tool of Object.keys(sizes) as (keyof typeof sizes)[]){
    const expected=sizes[tool];
    for(const zoom of [.05,.64,1,2.5])for(const pattern of ["none","dots","grid","lines","cross","isometric"] as const){
      const {width,height}=placementBox(tool,at,{zoom,offset:{x:-9.8,y:7.5}},undefined,canvasGrid(pattern,zoom));
      assert.deepEqual([width,height],[expected.width,expected.height],tool);
    }
  }
  assert.deepEqual(placementBox("process",{x:117,y:82},camera,at),{at,width:100,height:51});
  const button=newComponent("button","action",at);
  assert.deepEqual([button.width,button.height],[164,48]);
});
test("Gantt placement has a chart-sized default, supports reverse drags and keeps the task header usable",()=>{
  const camera={zoom:2,offset:{x:31,y:-17}},start={x:51,y:23},end={x:951,y:523};
  const at={x:10,y:20};
  for(const tool of ["gantt","task-gantt"] as const){
    assert.deepEqual(placementBox(tool,start,camera),{at,width:1040,height:304});
    assert.deepEqual(placementBox(tool,end,camera,start),{at,width:460,height:250});
    assert.deepEqual(placementBox(tool,start,camera,end),{at:{x:0,y:20},width:460,height:250});
    assert.deepEqual(placementBox(tool,{x:81,y:45},camera,start),{at,width:460,height:108});
  }
});
test("dragged colored and plain stickies use the same box in either direction and at any zoom",()=>{
  const camera={zoom:2,offset:{x:31,y:-17}},start={x:51,y:23},end={x:651,y:263};
  const box={at:{x:10,y:20},width:300,height:120};
  for(const tool of ["sticky","text"] as const){
    assert.deepEqual(placementBox(tool,end,camera,start),box);
    assert.deepEqual(placementBox(tool,start,camera,end),box);
    assert.deepEqual(placementBox(tool,{x:49,y:43},camera,start),{at:{x:-74,y:20},width:84,height:63});
    assert.deepEqual(placementBox(tool,{x:5,y:10},{zoom:.5,offset:{x:0,y:0}},{x:155,y:70}),box);
  }
  assert.deepEqual(placementBox("sticky",start,camera),{at:box.at,width:220,height:198});
  assert.deepEqual(placementBox("text",start,camera),{at:box.at,width:352,height:66});
  for(const tool of ["table","markdown"] as const)
    assert.deepEqual(placementBox(tool,end,camera,start),placementBox(tool,end,camera));
});

for(const kind of ["sticky","markdown"] as const)test(kind+" editing reveals the rotated paper at each edge without chasing oversized cards",()=>{
  const area={left:8,top:67,right:530,bottom:400},camera={zoom:.74,offset:{x:12.5,y:20.75}};
  const note=newCard(kind,{x:150,y:180},"边缘");
  assert.equal(cardEditPan(note,camera,area),undefined);
  for(const rotation of [0,.5])for(const at of [{x:-195,y:160},{x:672,y:160},{x:220,y:-70},{x:220,y:490}]){
    const item={...note,at,rotation},delta=cardEditPan(item,camera,area);
    assert(delta);
    const view=panBy(camera,delta),box=boxBounds(item);
    const a=worldToScreen(box.min,view),b=worldToScreen(box.max,view);
    assert(a.x>=area.left&&a.y>=area.top&&b.x<=area.right&&b.y<=area.bottom);
    assert.equal(cardEditPan(item,view,area),undefined);
  }
  const tall={...note,label:"继续写\n".repeat(60)};
  const delta=cardEditPan(tall,camera,area)!;
  assert.equal(delta.x,0);
  assert.equal(worldToScreen(tall.at,panBy(camera,delta)).y,area.top);
  assert.equal(cardEditPan(tall,panBy(camera,delta),area),undefined);
  assert.equal(cardOffsetAt(note,{x:1,y:note.height-1}),note.label.length);
});

test("sticky padding places the caret on the closest row or after the text, including soft wraps and empty rows",()=>{
  const note=newCard("sticky",{x:0,y:0},"一二三四五六\n\n末行",undefined,100);
  const line=note.content.fontSize*1.5;
  assert.deepEqual([0,3,7,8,10].map(i=>Math.round(stickyRowTop(note,i)/line)),[0,1,2,3,3]);
  const {glyphs}=cardLayout(note),y=glyphs[1].baseline-4;
  assert.equal(cardOffsetAt(note,{x:1,y}),3);
  assert.equal(cardOffsetAt(note,{x:99,y}),6);
  const bottom={x:1,y:note.height-2};
  assert.equal(cardOffsetAt(note,bottom),note.label.length);
  assert.equal(cardOffsetAt(note,bottom,true),undefined);
});

test("empty cards show editable hints on the canvas only, with their real authoring dimensions and contrast",()=>{
  for(const tool of ["markdown","sticky","text"] as const){
    const kind=tool==="text"?"sticky":tool;
    const preview=placementBox(tool,{x:285,y:122},{zoom:.65,offset:{x:-85,y:185}});
    const card=newCard(kind,preview.at,"",tool==="sticky"?undefined:"transparent");
    assert.deepEqual([card.width,card.height],[preview.width,preview.height]);
    assert.equal(cardLayout(card).glyphs.length,0);
    const glyphs=cardDisplayLayout(card).glyphs;
    assert.equal(glyphs.map(g=>g.text).join(""),cardPlaceholders[kind]);
    const end=glyphs.at(-1)!;
    assert.equal(cardOffsetAt(card,{x:end.x+end.width-1,y:end.baseline-end.size*.2},true),0);
    const scene=buildScene({...demo,order:[card.id],objects:{[card.id]:card}});
    for(const theme of ["light","dark"] as const){
      const {texts,textColors}=recorded(scene,undefined,theme,true);
      for(const g of glyphs){assert(texts.has(g.text));assert(contrastRatio(textColors.get(g.text)!,card.fill==="transparent"?canvasThemes[theme].bg:card.fill)!>=4.5);}
      if(tool==="text"){
        const paint=recorded(scene,undefined,theme,true);
        assert(!paint.fills.has(card.fill));assert(!paint.strokes.some(stroke=>stroke.color===card.stroke));
      }
      assert.equal(recorded(scene,undefined,theme).texts.size,0);
      assert.equal(recorded(scene,{objectId:card.id},theme,true).texts.size,0);
    }
    assert.equal(card.label,"");
  }
});
test("inline edit suppresses exactly one label while its shape, siblings and unrelated equal IDs keep painting",()=>{
  const shape=demo.objects["flow-source"],map=demo.objects["mind-room"];
  assert(shape.kind==="shape"&&map.kind==="mindmap");
  const collision={...shape,id:"child-a",fill:"#daaf63",label:"保留节点"};
  const doc={...demo,order:[...demo.order,collision.id],objects:{...demo.objects,[collision.id]:collision}};
  const scene=buildScene(doc);
  const editShape=recorded(scene,{objectId:collision.id});
  assert(editShape.fills.has(collision.fill));assert(!editShape.texts.has(collision.label));
  assert(editShape.texts.has("预约管理"));
  const editTopic=recorded(scene,{objectId:map.id,topicId:"child-a"});
  assert(!editTopic.texts.has("预约管理"));assert(editTopic.texts.has("门禁控制"));
  assert(editTopic.texts.has(collision.label));assert(editTopic.fills.has(collision.fill));
  const restored=recorded(scene);assert(restored.texts.has("预约管理")&&restored.texts.has(collision.label));
});
test("third-level topics keep their underline, explicit fill and hit area in both themes",()=>{
  const original=demo.objects["mind-room"];assert(original.kind==="mindmap");
  const map={...original,topics:{...original.topics,"child-a":{...original.topics["child-a"],childIds:["secondary"]},
    secondary:{id:"secondary",text:"第二级",childIds:["leaf"],collapsed:false},leaf:{id:"leaf",text:"第三级",childIds:[],collapsed:false,
      appearance:{fill:"#010203",stroke:"#c74450",strokeWidth:2}}}};
  const scene=buildScene({...demo,order:[map.id],objects:{[map.id]:map}});
  const ids=[map.rootId,"child-a","secondary","leaf"],rows=ids.map(id=>topicBox(map,id)!);
  for(let i=1;i<rows.length;i++){
    assert(rows[i].fontSize<rows[i-1].fontSize);assert(topicTier(i).weight<topicTier(i-1).weight);
    assert.equal(rows[i].box.height,44);
    assert(rows[i].box.height<=rows[i-1].box.height);
    assert(topicTier(i).padX<topicTier(i-1).padX&&topicTier(i).padY<topicTier(i-1).padY);
  }
  assert(rows[1].fontSize>=rows[2].fontSize*1.25);
  assert(topicTier(1).weight>=600&&topicTier(2).weight<=500);
  assert(topicTier(4).fontSize<topicTier(3).fontSize&&topicTier(40).fontSize>=12);
  assert(topicTier(3).gap<topicTier(2).gap&&topicTier(2).gap<topicTier(1).gap);
  const leaf=rows[3].box,cap=scene[0].items.find(p=>p.kind==="box"&&p.underline);assert(cap?.kind==="box");
  assert.deepEqual(cap.box,leaf);
  const link=scene[0].items.find(p=>p.kind==="path"&&p.points.at(-1)?.x===leaf.at.x);assert(link?.kind==="path");
  assert.equal(link.points.at(-1)?.y,leaf.at.y+leaf.height);
  const p={x:leaf.at.x+leaf.width/2,y:leaf.at.y+2};assert.equal(hitTest(scene,p,0),map.id);
  for(const theme of ["light","dark"] as const){
    const drawn=recorded(scene,undefined,theme);
    assert(!drawn.fills.has("transparent")&&drawn.fills.has("#010203"));
    assert.equal(drawn.textColors.get("预约管理"),canvasThemes[theme].ink);
    assert.equal(drawn.textColors.get("第二级"),mindPalette(map.theme,theme).branches[0].detailInk);
    assert.equal(drawn.textColors.get("第三级"),canvasThemes.dark.ink);
    assert(drawn.strokes.some(s=>s.color===(theme==="dark"?link.darkColor:link.color)));
    const cam=fitScene(scene,800,550);
    const snapped=(x:number)=>(Math.round(x*cam.zoom+cam.offset.x)-cam.offset.x)/cam.zoom;
    assert(drawn.strokes.some(s=>s.color===cap.stroke&&s.cap==="butt"&&s.points.length===2&&s.points[0].x===snapped(leaf.at.x)&&
      s.points[1].x===snapped(leaf.at.x+leaf.width)&&s.points.every(p=>p.y===leaf.at.y+leaf.height)));
  }
});

test("all four ports on orthogonal links point outwards and both painted arrowheads terminate on the ports",()=>{
  const a=demo.objects["flow-source"],b=demo.objects["flow-decision"],line=demo.objects["flow-arrow"];
  assert(a.kind==="shape"&&b.kind==="shape"&&line.kind==="connector");
  const angles={east:0,south:Math.PI/2,west:Math.PI,north:-Math.PI/2};
  for(const rotation of [0,Math.PI/2,-Math.PI/6])for(const start of PORT_IDS)for(const end of PORT_IDS){
    const edge:Connector={...line,label:"",arrow:"both",waypoints:[],
      from:{kind:"anchor",objectId:a.id,portId:start},to:{kind:"anchor",objectId:b.id,portId:end}};
    const doc:BoardDocument={...demo,objects:{...demo.objects,[a.id]:{...a,rotation},[b.id]:{...b,rotation:-rotation},[edge.id]:edge}};
    const scene=buildScene(doc,undefined,[edge.id]),route=scene[0].items.find(p=>p.kind==="path");assert(route);
    const {triangles}=recorded(scene);assert.equal(triangles.length,2);
    const ends=[[edge.from,angles[start]+rotation,route.points[1]],[edge.to,angles[end]-rotation,route.points.at(-2)!]] as const;
    for(const [i,[binding,angle,neighbor]] of ends.entries()){
      const point=resolveEndpoint(doc,binding)!;
      const outward=(p:Point)=>(p.x-point.x)*Math.cos(angle)+(p.y-point.y)*Math.sin(angle);
      assert(outward(neighbor)>0);assert.deepEqual(triangles[i][0],point);
      const [,left,right]=triangles[i];assert(outward({x:(left.x+right.x)/2,y:(left.y+right.y)/2})>0);
    }
  }
});

test("a connector paints one contrasting shaft behind both tips, with pickable wings inside its bounds",()=>{
  const sample=demo.objects["flow-arrow"];assert(sample.kind==="connector");
  for(const width of [1.65,8,64]){
    const line:Connector={...sample,from:{kind:"free",point:{x:0,y:0}},to:{kind:"free",point:{x:400,y:0}},
      routing:"straight",arrow:"both",stroke:"#475a75",strokeWidth:width,label:"",waypoints:[]};
    const scene=buildScene({...demo,objects:{...demo.objects,[line.id]:line}},undefined,[line.id]);
    for(const theme of ["light","dark"] as const){
      const {strokes,triangles,fills}=recorded(scene,undefined,theme),color=canvasStroke(line.stroke,theme).connector;
      assert.equal(strokes.length,1);assert.equal(strokes[0].cap,"butt");
      assert.equal(strokes[0].color,color);assert(fills.has(color));assert.equal(triangles.length,2);
      assert((contrastRatio(color,canvasThemes[theme].bg)??0)>=3);
      const [start,end]=triangles,[a,b]=strokes[0].points;
      assert(0<a.x&&a.x<start[1].x&&end[1].x<b.x&&b.x<400);
      assert.deepEqual(start[0],{x:0,y:0});assert.deepEqual(end[0],{x:400,y:0});
      const wing={x:end[1].x+.1,y:end[1].y*.9};
      assert(Math.abs(wing.y)>width/2);
      assert.equal(hitTest(scene,wing,0),line.id);assert.deepEqual(marqueeHit(scene,{min:wing,max:wing}),[line.id]);
    }
  }
});

test("each arrowhead keeps both tips pickable and follows the reveal, and dashes stay on the shaft",()=>{
  const before=demo.objects["flow-arrow"];assert(before.kind==="connector");
  const a={x:0,y:0},b={x:360,y:0};
  for(const [arrowhead,count] of [["triangle",3],["open",6],["stealth",4],["diamond",4]] as const){
    const line:Connector={...before,arrowhead,arrow:"both",routing:"straight",strokeWidth:4,linePattern:"dashDot",
      from:{kind:"free",point:a},to:{kind:"free",point:b},waypoints:[],label:""};
    const scene=buildScene({...demo,objects:{...demo.objects,[line.id]:line}},undefined,[line.id]);
    const path=scene[0].items[0];assert(path.kind==="path"&&path.arrows);
    const {shaft,heads}=path.arrows;
    assert.deepEqual(heads.map(head=>head[0]),[a,b]);
    assert.deepEqual(heads.map(head=>head.length),[count,count]);
    for(const point of heads.flat()){
      assert.equal(hitTest(scene,point,.01),line.id);
      assert(point.y>=scene[0].bounds.min.y&&point.y<=scene[0].bounds.max.y);
    }
    const part=revealPrimitive(path,.5);assert(part.kind==="path"&&part.arrows);
    assert.equal(part.arrows.heads[1].length,count);assert.deepEqual(part.arrows.heads[1][0],{x:180,y:0});
    for(const pattern of ["dashed","dotted","dashDot"] as const){
      const dashes:number[][]=[];
      const c=new Proxy({setLineDash:(dash:number[])=>dashes.push(dash)},{get:(obj,key)=>Reflect.get(obj,key)??(()=>{})});
      paintConnector(c as unknown as CanvasRenderingContext2D,path.points,path.width,path.arrows,pattern);
      const [dash,reset]=dashes;assert.deepEqual(reset,[]);
      assert.equal(dash.length,pattern==="dashDot"?4:2);
      const repeats=(shaft.at(-1)!.x-shaft[0].x-dash[0])/dash.reduce((a,b)=>a+b,0);
      assert(Math.abs(repeats-Math.round(repeats))<1e-6);
    }
  }
});

test("short double arrows share the available length; sampled curves span samples and orthogonal tips stop at the bend",()=>{
  const p=(x:number,y=0)=>({x,y});
  const short=connectorArrows([p(0),p(0),p(4),p(4)],2,"both")!;
  assert(short.heads[0][1].x<short.heads[1][1].x);
  assert(short.shaft[0].x<short.shaft.at(-1)!.x);
  const curve=connectorArrows([p(0,1),p(12,.2),p(18),p(19),p(20),p(20)],2,"end")!;
  assert(curve.heads[0][1].x<18);assert.deepEqual(curve.heads[0][0],p(20));
  const elbow=connectorArrows([p(0),p(12),p(12,2)],2,"end")!;
  assert.deepEqual(elbow.shaft.slice(0,2),[p(0),p(12)]);
  assert.equal(elbow.heads[0][1].y,0);assert.equal(elbow.heads[0][2].y,0);
  assert.equal(connectorArrows([p(0),p(20)],2,"none"),undefined);
});

test("overview outlines reuse local geometry without changing overlap or rotated shapes",t=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,"Path2D");
  class RecordingOutline {
    roundRect(){}
    moveTo(){}
    arc(){}
    lineTo(){}
    closePath(){}
  }
  Object.defineProperty(globalThis,"Path2D",{configurable:true,value:RecordingOutline});
  t.after(()=>{if(previous)Object.defineProperty(globalThis,"Path2D",previous);else Reflect.deleteProperty(globalThis,"Path2D");});
  const first=demo.objects["flow-source"];assert(first.kind==="shape");
  const upper={...first,id:"paint-upper",fill:"#654daa"},rotated={...first,id:"paint-rotated",fill:"#ac4466",rotation:.5};
  const scene=buildScene({...demo,order:[first.id,upper.id,rotated.id],objects:{[first.id]:first,[upper.id]:upper,[rotated.id]:rotated}});
  const overview=recorded(scene,undefined,"light",false,.05);
  const colors=[first.fill,upper.fill,rotated.fill];
  const layers=overview.paints.filter(paint=>colors.includes(paint.color));
  assert.deepEqual(layers.map(paint=>paint.color),colors);
  assert(layers[0].path);
  assert.strictEqual(layers[0].path,layers[1].path);
  assert.equal(layers[2].path,undefined);
  assert.equal(hitTest(scene,{x:first.at.x+first.width/2,y:first.at.y+first.height/2},0),rotated.id);
});
