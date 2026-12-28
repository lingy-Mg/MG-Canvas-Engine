import { test,type TestContext } from "node:test";
import assert from "node:assert/strict";
import { demo } from "../app/demo.ts";
import { buildScene,flowLabelBox,hitTest } from "../scene/board.ts";
import {SceneProjection} from "../scene/projector.ts";
import {defaultFont,setDefaultFont} from "../platform/text-metrics.ts";
import {localToWorld} from "../core/geometry.ts";
import { nodeTextRuns,nodeTextRows,NodeLabelPainter } from "../renderers/canvas2d/node-text.ts";
import { renderMindMapSvg } from "../renderers/mindmap-svg.ts";
import { layoutMap } from "../features/mindmap-layout.ts";
import { auditDocument } from "../features/canvas-audit.ts";

const fake=(text:string)=>{
  const cjk=/\p{Script=Han}/u.test(text);
  const width=Array.from(new Intl.Segmenter("zh",{granularity:"grapheme"}).segment(text)).length*10;
  return {width,
    actualBoundingBoxAscent:cjk?12:7,actualBoundingBoxDescent:cjk?1:4,actualBoundingBoxLeft:width/2+(width?1:0),actualBoundingBoxRight:width/2-(width?1:0)};
};

test("Chinese & mixed Latin ink is centered, not its em box",()=>{
  const runs=nodeTextRuns(["审批","Desk 2g"],13,17,fake);
  const top=Math.min(...runs.map(r=>r.baseline-fake(r.text).actualBoundingBoxAscent));
  const bottom=Math.max(...runs.map(r=>r.baseline+fake(r.text).actualBoundingBoxDescent));
  assert.equal(top,-bottom);
  for(const {x,text} of runs)assert.equal(x-fake(text).actualBoundingBoxLeft,-(x+fake(text).actualBoundingBoxRight));
  const [single]=nodeTextRuns(["需要审批?"],13,17,fake);
  assert.equal(single.baseline,5.5); // A fixed middle baseline would retain the 11-unit ascent/descent asymmetry.
});

test("node alignment places two lines by their actual ink and invalidates the painter cache",()=>{
  const calls:{x:number;y:number;text:string}[]=[];
  const context={measureText:fake,fillText:(text:string,x:number,y:number)=>calls.push({text,x,y})};
  const painter=new NodeLabelPainter(),box={at:{x:0,y:0},width:120,height:80,rotation:0};
  for(const verticalAlign of ["top","middle","bottom","top"] as const){
    for(const align of ["left","center","right"] as const){
      calls.length=0;
      painter.draw(context as unknown as CanvasRenderingContext2D,{kind:"nodeLabel",box,text:"审批\nDesk",align,verticalAlign,
        color:"#111111",fontSize:13,weight:700,maxLines:3});
      assert.equal(calls.length,2);
      const top=calls[0].y-fake(calls[0].text).actualBoundingBoxAscent;
      const bottom=calls[1].y+fake(calls[1].text).actualBoundingBoxDescent;
      assert.equal(verticalAlign==="top"?top:verticalAlign==="bottom"?bottom-80:(top+bottom)/2-40,0);
      for(const {x,text} of calls){
        const left=x-fake(text).actualBoundingBoxLeft,right=x+fake(text).actualBoundingBoxRight;
        assert.equal(align==="left"?left:align==="right"?right-120:(left+right)/2-60,0);
      }
    }
  }
});

test("canvas and SVG align different length rows to the same ink edge and keep their baselines",t=>{
  const calls:{text:string;x:number;y:number}[]=[];
  const context={measureText:fake,fillText:(text:string,x:number,y:number)=>calls.push({text,x,y})};
  const original=Object.getOwnPropertyDescriptor(globalThis,"document");
  Object.defineProperty(globalThis,"document",{configurable:true,value:{createElement:()=>({getContext:()=>context})}});
  t.after(()=>{if(original)Object.defineProperty(globalThis,"document",original);else Reflect.deleteProperty(globalThis,"document");});
  const box={at:{x:20,y:10},width:140,height:60,rotation:0},rows=["管理员密码","A2"];
  const painter=new NodeLabelPainter();
  let baselines:number[]|undefined;
  for(const align of ["left","center","right","left"] as const){
    const label={kind:"nodeLabel",box,rows,align,color:"#123456",text:rows.join("\n"),fontSize:13,weight:600,maxLines:2} as const;
    calls.length=0;
    painter.draw(context as unknown as CanvasRenderingContext2D,label);
    assert.deepEqual(calls.map(c=>c.text),rows);
    baselines??=calls.map(c=>c.y);
    assert.deepEqual(calls.map(c=>c.y),baselines);
    const svg=renderMindMapSvg({id:"map",items:[label],picks:[],bounds:{min:box.at,max:{x:160,y:70}}},"地图",0,0,200,100);
    for(const {text,x,y} of calls){
      const m=fake(text),left=x-m.actualBoundingBoxLeft,right=x+m.actualBoundingBoxRight;
      if(align==="left")assert.equal(left,20);
      else if(align==="right")assert.equal(right,160);
      else assert.equal((left+right)/2,90);
      assert(svg.includes(`<tspan x="${x}" y="${Number(y.toFixed(4))}">${text}</tspan>`));
    }
  }
});

test("node wrapping has strict measured width, line cap, ellipsis, and intact graphemes",()=>{
  assert.deepEqual(nodeTextRows("审批确认\nEnglish",30,2,fake),["审批确","认…"]);
  assert.deepEqual(nodeTextRows("审🔐批",10,3,fake),["审","🔐","批"]);
  assert.deepEqual(nodeTextRows("é中文",10,3,fake),["é","中","文"]);
  assert.deepEqual(nodeTextRows("任务A\n完成",35,2,fake),["任务A","完成"]);
  assert.deepEqual(nodeTextRows("审批",1,1,fake),[]);
});

test("4000 distinct projected labels measure once, then pan and settle without rescanning text",()=>{
  const source=demo.objects["flow-source"];assert(source.kind==="shape");
  const nodes=Array.from({length:4000},(_,i)=>({...source,id:"shape"+i,label:"标题 "+i,
    at:{x:i%80*200,y:Math.floor(i/80)*100},width:180,height:80}));
  const projection=new SceneProjection({...demo,order:nodes.map(n=>n.id),objects:Object.fromEntries(nodes.map(n=>[n.id,n]))});
  const painter=new NodeLabelPainter();
  let measured=0,painted=0;
  const ctx={measureText(text:string){
    measured++;
    const width=text.length*9;
    return {width,actualBoundingBoxAscent:10,actualBoundingBoxDescent:3,actualBoundingBoxLeft:width/2,actualBoundingBoxRight:width/2};
  },fillText(){painted++;}} as unknown as CanvasRenderingContext2D;
  const draw=(x:number,width:number,ink:string)=>{
    const scene=projection.query({min:{x,y:0},max:{x:x+width,y:5000}});
    for(const group of scene)for(const item of group.items)if(item.kind==="nodeLabel")painter.draw(ctx,item,ink);
  };
  draw(0,16000,"#000");
  assert.equal(measured,4000);assert.equal(painted,4000);
  draw(12000,4000,"#000");draw(0,16000,"#fff");
  assert.equal(painted,9000);assert.equal(measured,4000);
});

test("label measurements follow the resolved typeface, hand fit and font invalidation across contexts",t=>{
  const previous=defaultFont();t.after(()=>{setDefaultFont(previous);});
  setDefaultFont("system-sans");
  const painter=new NodeLabelPainter(),box={at:{x:0,y:0},width:100,height:40,rotation:0};
  const item={kind:"nodeLabel",text:"文字",box,fontSize:16,weight:500,maxLines:1,color:"#111"} as const;
  let measured=0;
  const context=()=>({font:"",measureText(this:CanvasRenderingContext2D,text:string){
    measured++;
    return {...fake(text),width:this.font.includes("Hand")?180:20};
  }} as unknown as CanvasRenderingContext2D);
  const main=context(),layer=context(),plain=painter.runs(main,item);
  assert.equal(plain[0].fit,undefined);
  const hand=painter.runs(main,item,"Custom Hand");
  assert.equal(hand[0].fit,box.width-2*Math.abs(plain[0].x));assert.equal(measured,3);
  assert.equal(painter.runs(layer,item,"Custom Hand"),hand);
  assert.match(layer.font,/Custom Hand/);assert.equal(layer.textAlign,"center");
  assert.equal(measured,3);
  setDefaultFont("kaiti");
  assert.notEqual(painter.runs(layer,item),plain);assert.match(layer.font,/KaiTi/);
  const after=measured;
  painter.clear();
  painter.runs(main,item);
  assert.equal(measured,after+1);
  const fixed={...item,fontFamily:"simhei" as const},fixedRuns=painter.runs(main,fixed);
  setDefaultFont("arial");
  assert.equal(painter.runs(layer,fixed),fixedRuns);
  assert.match(layer.font,/SimHei/);
});

test("flow labels keep blank lines after editing and only truncate when the node is too short",()=>{
  const base=demo.objects["flow-source"];assert(base.kind==="shape");
  const label="123321\n1231231\n\n\n\n1231231\n\n\n123123";
  const painter=new NodeLabelPainter(),context={measureText:fake} as unknown as CanvasRenderingContext2D;
  function render(height:number){
    const shape={...base,width:440,height,label};
    const doc={...demo,order:[shape.id],objects:{[shape.id]:shape}};
    const item=buildScene(doc)[0].items.find(p=>p.kind==="nodeLabel");assert(item);
    const runs=painter.runs(context,item);
    const overflow=auditDocument(doc,{}).counts.TEXT_OVERFLOW??0;
    return {runs,overflow};
  }
  const full=render(374);
  assert.deepEqual(full.runs.map(r=>r.text),["123321","1231231","1231231","123123"]);
  const [a,b,c,d]=full.runs.map(r=>r.baseline);
  assert(Math.abs(c-b-4*(b-a))<1e-6&&Math.abs(d-c-3*(b-a))<1e-6);
  assert.equal(full.overflow,0);
  const small=render(66);
  assert.deepEqual(small.runs.map(r=>r.text),["123321","1231231","…"]);
  assert.equal(small.overflow,1);
  assert.deepEqual(render(374),full);
});

test("wrapped flow labels use the available width, height and font size",()=>{
  const base=demo.objects["flow-source"];assert(base.kind==="shape");
  const painter=new NodeLabelPainter(),context={measureText:fake} as unknown as CanvasRenderingContext2D;
  const rows=(labelFontSize:number)=>{
    const shape={...base,width:36,height:88,label:"甲乙丙丁戊己庚辛",labelFontSize};
    const item=buildScene({...demo,order:[shape.id],objects:{[shape.id]:shape}})[0].items.find(p=>p.kind==="nodeLabel");
    assert(item);
    return painter.runs(context,item).map(r=>r.text);
  };
  assert.deepEqual(rows(13),["甲乙","丙丁","戊己","庚辛"]);
  assert.deepEqual(rows(20),["甲乙","丙丁","戊…"]);
});

test("multiline captions below a flow image keep their blank rows and leave room for the image",()=>{
  const base=demo.objects["flow-source"];assert(base.kind==="shape");
  const image={id:"photo",mime:"image/png",pixelWidth:100,pixelHeight:200} as const;
  const shape={...base,width:220,height:220,assetId:image.id,label:"交换机\r\nA 区\r\n\r\n端口 26\r\n在线"};
  const [group]=buildScene({...demo,order:[shape.id],objects:{[shape.id]:shape},assets:{[image.id]:image}});
  const photo=group.items.find(p=>p.kind==="image"),label=group.items.find(p=>p.kind==="nodeLabel");
  assert(photo&&label);
  assert(photo.box.at.y+photo.box.height<label.box.at.y);
  const runs=new NodeLabelPainter().runs({measureText:fake} as unknown as CanvasRenderingContext2D,label);
  assert.deepEqual(runs.map(r=>r.text),["交换机","A 区","端口 26","在线"]);
});

test("smooth zoom warms text once, keeps its ink centered and restores native glyphs when stopped",t=>{
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const native:string[]=[],images:{canvas:Surface;cx:number;cy:number}[]=[],ink:string[]=[];
  class Surface{
    width:number;height:number;
    constructor(w:number,h:number){this.width=w;this.height=h;}
    getContext(){
      return {fillStyle:"",setTransform(){},fillText(){ink.push(this.fillStyle);}};
    }
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Surface});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  let now=0;
  t.mock.method(performance,"now",()=>now);
  const context={measureText:fake,fillText:(text:string)=>native.push(text),save(){},translate(){},rotate(){},restore(){},
    drawImage:(canvas:Surface,x:number,y:number,w:number,h:number)=>images.push({canvas,cx:x+w/2,cy:y+h/2})} as unknown as CanvasRenderingContext2D;
  const painter=new NodeLabelPainter(),box={at:{x:2,y:5},width:90,height:60,rotation:0};
  const item={kind:"nodeLabel",box,text:"缩放",rows:["缩放"],fontSize:14,weight:500,color:"#222222",maxLines:2} as const;
  painter.beginZoomFrame();
  painter.warm(context,item,item.color);
  assert.deepEqual(ink,[item.color]);assert.equal(images.length,0);
  now=20;
  painter.draw(context,item,item.color,true);
  painter.draw(context,{...item,box:{...box,at:{x:12,y:6}}},item.color,true);
  assert.equal(images[0].canvas,images[1].canvas);
  assert.deepEqual(images.map(p=>[p.cx,p.cy]),[[47,35],[57,36]]);
  assert.deepEqual(native,[]);
  // Cold labels outside the frame budget, rotation and the settled draw must
  // all be readable. Changing the ink must never replay the old theme.
  painter.draw(context,{...item,text:"新",rows:["新"]},item.color,true);
  painter.draw(context,{...item,box:{...box,rotation:.5}},item.color,true);
  painter.draw(context,item);
  painter.beginZoomFrame();
  painter.draw(context,item,"#ffffff",true);
  assert.deepEqual(ink,[item.color,"#ffffff"]);
  painter.draw(context,item,"#abcdef",true);
  const long="很长".repeat(100);
  painter.draw(context,{...item,text:long,rows:[long]},item.color,true);
  assert.deepEqual(native,["新","缩放","缩放","缩放",long]);
  assert.equal(images.length,3);
  assert.equal(images[0].canvas.width,0);
});

function overviewFixture(t:TestContext){
  const prior=Object.getOwnPropertyDescriptor(globalThis,"OffscreenCanvas");
  const surfaces:Surface[]=[],ink:{text:string;font:string;color:string}[]=[],native:string[]=[];
  const copies:number[][]=[],rotations:number[]=[],moves:number[][]=[];
  let now=0,measured=0;
  class Surface{
    width:number;height:number;
    constructor(w:number,h:number){this.width=w;this.height=h;surfaces.push(this);}
    getContext(){
      return {font:"",fillStyle:"",save(){},beginPath(){},rect(){},clip(){},setTransform(){},restore(){},
        fillText(text:string){ink.push({text,font:this.font,color:this.fillStyle});}};
    }
  }
  Object.defineProperty(globalThis,"OffscreenCanvas",{configurable:true,value:Surface});
  t.after(()=>{
    if(prior)Object.defineProperty(globalThis,"OffscreenCanvas",prior);
    else Reflect.deleteProperty(globalThis,"OffscreenCanvas");
  });
  t.mock.method(performance,"now",()=>now);
  const c={measureText:(text:string)=>{measured++;return fake(text);},fillText:(text:string)=>native.push(text),
    drawImage:(_:Surface,...args:number[])=>copies.push(args),save(){},restore(){},
    translate:(x:number,y:number)=>moves.push([x,y]),rotate:(angle:number)=>rotations.push(angle)} as unknown as CanvasRenderingContext2D;
  const box={at:{x:5,y:10},width:120,height:60,rotation:0};
  const item={kind:"nodeLabel",box,text:"审批\nDesk",rows:["审批","Desk"],fontSize:14,weight:500,color:"#222",maxLines:2} as const;
  const painter=new NodeLabelPainter();
  painter.beginZoomFrame();
  return {painter,c,item,surfaces,ink,native,copies,moves,rotations,measures:()=>measured,expire:()=>{now+=10;}};
}

test("overview stamps reuse real label rows when moved or rotated and distinguish ink and typeface",t=>{
  const {painter,c,item,surfaces,ink,native,copies,moves,rotations,measures}=overviewFixture(t);
  painter.overview(c,item);
  const first=measures();
  assert.deepEqual(ink.map(g=>g.text),item.rows);
  painter.overview(c,{...item,box:{...item.box,at:{x:17,y:24},rotation:.5}});
  assert.deepEqual(copies[0].slice(0,4),copies[1].slice(0,4));
  assert.deepEqual(moves,[[77,54]]);assert.deepEqual(rotations,[.5]);
  assert.equal(copies[1][4]+copies[1][6]/2,0);assert.equal(copies[1][5]+copies[1][7]/2,0);
  assert.equal(measures(),first);
  painter.overview(c,item,"#fff");
  painter.overview(c,{...item,fontFamily:"kaiti"});
  painter.overview(c,item,item.color,"Custom Hand");
  assert.equal(ink[2].color,"#fff");assert.match(ink[4].font,/KaiTi/);assert.match(ink[6].font,/Custom Hand/);
  painter.overview(c,{...item,rows:undefined,text:"流程\n复核"});
  assert.deepEqual(ink.slice(-2).map(g=>g.text),["流程","复核"]);
  assert.equal(surfaces.length,1);assert.equal(copies.length,6);assert.equal(native.length,0);
  painter.draw(c,item);
  assert.deepEqual(native,item.rows);
});

test("a cold overview bounds measurements and pages while keeping every title visible",t=>{
  const {painter,c,item,surfaces,ink,native,copies,measures,expire}=overviewFixture(t);
  const box={...item.box,width:420,height:217};
  for(let i=0;i<2000;i++){
    const text="节点 "+i;
    painter.overview(c,{...item,box,text,rows:[text]});
  }
  assert.equal(copies.length,12);assert.equal(measures(),12);
  assert.equal(surfaces.length,2);assert(surfaces.reduce((sum,s)=>sum+s.width*s.height,0)<=524288);
  assert.deepEqual([...ink.map(g=>g.text),...native],Array.from({length:2000},(_,i)=>"节点 "+i));
  painter.beginZoomFrame();expire();
  painter.overview(c,{...item,box,text:"节点 1",rows:["节点 1"]});
  assert.equal(copies.length,13);
  painter.overview(c,{...item,rows:undefined,text:"初审\n完成"});
  painter.overview(c,{...item,rows:undefined,text:"运👩‍💻维",vertical:true});
  assert.deepEqual(native.slice(-5),["初审","完成","运","👩‍💻","维"]);
  assert.equal(measures(),12);
  painter.beginZoomFrame();painter.beginZoomFrame();
  painter.overview(c,{...item,box});
  assert.equal(surfaces.filter(s=>s.width>0).length,2);
  assert.equal(copies.length,14);
});

test("vertical flow labels paint a centered column of intact graphemes beyond the horizontal line cap",()=>{
  const base=demo.objects["flow-source"];assert(base.kind==="shape");
  const source={...base,width:54,height:180,label:"运维\r\n👩‍💻保障体系",labelDirection:"vertical" as const};
  const scene=buildScene({...demo,objects:{...demo.objects,[source.id]:source}});
  const item=scene.find(group=>group.id===source.id)?.items.find(item=>item.kind==="nodeLabel");
  assert(item?.kind==="nodeLabel"&&item.vertical);
  const glyphs:{text:string;x:number;y:number}[]=[];
  const context={measureText:fake,fillText:(text:string,x:number,y:number)=>glyphs.push({text,x,y})} as unknown as CanvasRenderingContext2D;
  const painter=new NodeLabelPainter();
  painter.draw(context,item);
  assert.deepEqual(glyphs.map(glyph=>glyph.text),["运","维","👩‍💻","保","障","体","系"]);
  assert.equal(new Set(glyphs.map(glyph=>glyph.x)).size,1);
  assert(glyphs.every((glyph,index)=>index===0||glyph.y>glyphs[index-1].y));
  glyphs.length=0;
  painter.draw(context,{...item,box:{...item.box,height:35}});
  assert.deepEqual(glyphs.map(glyph=>glyph.text),["运","…"]);
});

test("node projection uses the actual shape center and one-line diamond safe band, keeps pick boxes",()=>{
  const scene=buildScene(demo);
  const decision=scene.find(group=>group.id==="flow-decision")!;
  const box=decision.items.find(item=>item.kind==="box")!;
  const label=decision.items.find(item=>item.kind==="nodeLabel")!;
  assert(box.kind==="box"&&label.kind==="nodeLabel");
  const mid=(b:typeof box.box)=>({x:b.at.x+b.width/2,y:b.at.y+b.height/2});
  assert(Math.abs(mid(box.box).x-mid(label.box).x)<1e-9);
  assert(Math.abs(mid(box.box).y-mid(label.box).y)<1e-9);
  assert.equal(label.maxLines,1);
  assert(label.box.width<box.box.width&&label.box.height<box.box.height);
  assert.equal(hitTest([decision],mid(box.box),0),"flow-decision");
  const group=scene.find(item=>item.id==="mind-room")!;
  const labels=group.items.filter(item=>item.kind==="nodeLabel");
  assert(labels.length>1);
  assert(labels[0].fontSize>labels[1].fontSize&&labels[0].weight>labels[1].weight);
  const docMap=demo.objects["mind-room"];assert(docMap.kind==="mindmap");
  assert.equal(layoutMap(docMap)[0].topic.text,labels[0].text);
  assert.equal(hitTest([group],mid(labels[1].box),0),"mind-room");
});

test("flow label safe areas rotate around the owning shape center at right and oblique angles",()=>{
  const seed=demo.objects["flow-source"];assert(seed.kind==="shape");
  for(const shape of ["rect","diamond","triangle"] as const){
    const source={...seed,shape,rotation:0},flat=flowLabelBox(source);
    for(const rotation of [Math.PI/2,-.57]){
      const owner={...source,rotation},label=flowLabelBox(owner);
      assert.equal(label.rotation,rotation);assert.equal(label.width,flat.width);assert.equal(label.height,flat.height);
      for(const p of [{x:0,y:0},{x:label.width,y:label.height}]){
        const expected=localToWorld({x:flat.at.x-source.at.x+p.x,y:flat.at.y-source.at.y+p.y},owner),actual=localToWorld(p,label);
        assert(Math.hypot(actual.x-expected.x,actual.y-expected.y)<1e-9);
      }
    }
  }
});
