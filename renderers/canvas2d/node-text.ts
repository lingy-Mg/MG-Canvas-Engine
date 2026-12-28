import type {Primitive} from "../../scene/board.ts";
import {estimatedTextWidth,FLOW_LABEL_LINE_HEIGHT,flowLabelCapacity,textRows,verticalTextRows} from "../../features/text-layout.ts";
import {inkWidth,nodeFont,resolvedFont} from "../../platform/text-metrics.ts";
import type {InkMetrics} from "../../platform/text-metrics.ts";
import {PreviewBudget} from "./preview-budget.ts";

type NodeLabel=Extract<Primitive,{kind:"nodeLabel"}>;
type Metric=InkMetrics;
type Measure=(text:string)=>Metric;
type Run=Readonly<{text:string;x:number;baseline:number;fit?:number}>;
type Measured={family:ReturnType<typeof resolvedFont>;stack?:string;font:string;runs:readonly Run[]};
function paintRun(c:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,run:Run,x=0,y=0){
  if(run.fit)c.fillText(run.text,x+run.x,y+run.baseline,run.fit);
  else c.fillText(run.text,x+run.x,y+run.baseline);
}
type Tile={canvas:OffscreenCanvas;color:string;scale:number;frame:number};
const TILE_PIXELS=4_000_000,MAX_TILES=256;
const SHEET_SIDE=512;
type Stamp={canvas:OffscreenCanvas;x:number;y:number;w:number;h:number;scale:number};
type Sheet={canvas:OffscreenCanvas;ctx:OffscreenCanvasRenderingContext2D;labels:Map<string,Stamp>;
  texts:Set<string>;x:number;y:number;bottom:number;frame:number};
function stampKey(item:NodeLabel,color:string,stack?:string){
  const {box,fontSize,weight,fontFamily,rows,text,maxLines,vertical,align,verticalAlign}=item;
  return JSON.stringify([text,rows,box.width,box.height,fontSize,weight,resolvedFont(fontFamily),
    stack,color,maxLines,vertical,align,verticalAlign]);
}
/** Flow labels retain measured advances, overhang, safe bounds and their line cap. */
export function nodeTextRows(input:string,width:number,maxLines:number,measure:Measure):string[]{
  return textRows(input,width,1,{measure:text=>inkWidth(measure(text)),maxLines,flowLabel:true});
}
function fallbackBounds(size:number){return {ascent:size*.79,descent:size*.21};}
function bounds(m:Metric,size:number){
  if(Number.isFinite(m.actualBoundingBoxAscent)&&Number.isFinite(m.actualBoundingBoxDescent)&&
    m.actualBoundingBoxAscent+m.actualBoundingBoxDescent>0)
    return {ascent:m.actualBoundingBoxAscent,descent:m.actualBoundingBoxDescent};
  return fallbackBounds(size);
}
/** Positions are relative to the box center. Keep the same optical baseline for all alignments. */
export function nodeTextRuns(rows:readonly string[],fontSize:number,lineHeight:number,measure:Measure,label?:NodeLabel):Run[]{
  const measured=rows.map((text,i)=>({text,metrics:measure(text),y:i*lineHeight}));
  const visible=measured.filter(({text})=>text.length>0);
  if(!visible.length)return [];
  const top=Math.min(...measured.map(({metrics,y})=>y-bounds(metrics,fontSize).ascent));
  const bottom=Math.max(...measured.map(({metrics,y})=>y+bounds(metrics,fontSize).descent));
  const origin=label?.verticalAlign==="top"?-label.box.height/2-top:
    label?.verticalAlign==="bottom"?label.box.height/2-bottom:-(top+bottom)/2;
  return visible.map(({text,metrics,y})=>{
    const {actualBoundingBoxLeft:left,actualBoundingBoxRight:right}=metrics;
    const ink=Number.isFinite(left)&&Number.isFinite(right)&&left+right>0;
    const x=label?.align==="left"?(ink?left:metrics.width/2)-label.box.width/2:
      label?.align==="right"?label.box.width/2-(ink?right:metrics.width/2):ink?(left-right)/2:0;
    return {text,x,baseline:y+origin};
  });
}
export class NodeLabelPainter{
  // The projection keeps immutable labels across camera queries. Keep one
  // measurement per live label even when a scan exceeds the value cache.
  private measured=new WeakMap<NodeLabel,Measured>();
  private cache=new Map<string,readonly Run[]>();
  private prepared=new WeakSet<NodeLabel>();
  private tiles=new Map<readonly Run[],Tile>();
  private pixels=0;
  private until=0;
  private frame=0;
  private sheets:Sheet[]=[];
  private remaining=0;
  private overviewRows=new WeakMap<NodeLabel,readonly string[]>();
  private readonly budget:PreviewBudget;
  constructor(budget=new PreviewBudget()){this.budget=budget;}
  clear(){
    for(const tile of this.tiles.values())tile.canvas.width=0;
    for(const sheet of this.sheets)sheet.canvas.width=0;
    this.budget.release(this.pixels+this.sheets.length*SHEET_SIDE*SHEET_SIDE);
    this.pixels=0;this.sheets=[];this.tiles.clear();this.cache.clear();
    this.measured=new WeakMap();this.prepared=new WeakSet();this.overviewRows=new WeakMap();
  }
  // A continuously changing font transform would rasterize the same glyphs
  // at a new size on every tick. Limit creation work, even on a cold board.
  beginZoomFrame(){this.frame++;this.until=performance.now()+3.5;this.remaining=12;}
  // Pack small labels into two shared surfaces. Position and rotation belong
  // to the destination, so moving or rotating a node reuses its pixels.
  private stamp(c:CanvasRenderingContext2D,item:NodeLabel,color:string,stack?:string):Stamp|undefined{
    if(typeof OffscreenCanvas==="undefined"||item.text.length>256)return;
    const {box:b,fontSize}=item,scale=8/fontSize;
    const w=Math.ceil(b.width*scale)+6,h=Math.ceil(b.height*scale)+6;
    if(w>SHEET_SIDE||h>SHEET_SIDE||w*h>32_768)return;
    let key:string|undefined;
    for(const sheet of this.sheets){
      // Most titles on a large cold board have no cached styles at all.
      if(!sheet.texts.has(item.text))continue;
      const old=sheet.labels.get(key??=stampKey(item,color,stack));
      if(old){sheet.frame=this.frame;return old;}
    }
    if(!this.remaining)return;
    if(performance.now()>=this.until){this.remaining=0;return;}
    let sheet=this.sheets.find(s=>s.labels.size<512&&(s.x+w<=SHEET_SIDE?s.y:s.bottom)+h<=SHEET_SIDE);
    if(!sheet){
      if(this.sheets.length===2){
        // A dense board should not evict and rebuild its visible labels on every pass.
        const stale=this.sheets.findIndex(s=>s.frame<this.frame-1);
        if(stale<0)return;
        this.sheets.splice(stale,1)[0].canvas.width=0;
        this.budget.release(SHEET_SIDE*SHEET_SIDE);
      }
      if(!this.budget.fits(SHEET_SIDE*SHEET_SIDE)){this.remaining=0;return;}
      const canvas=new OffscreenCanvas(SHEET_SIDE,SHEET_SIDE),ctx=canvas.getContext("2d");
      if(!ctx||!this.budget.reserve(SHEET_SIDE*SHEET_SIDE)){canvas.width=0;this.remaining=0;return;}
      sheet={canvas,ctx,labels:new Map(),texts:new Set(),x:0,y:0,bottom:0,frame:this.frame};
      this.sheets.push(sheet);
    }
    this.remaining--;
    const runs=this.runs(c,item,stack);
    if(sheet.x+w>SHEET_SIDE){sheet.x=0;sheet.y=sheet.bottom;}
    const {canvas,ctx,x,y}=sheet;
    // Leave a transparent gutter so filtering never picks up a neighbour.
    ctx.save();ctx.beginPath();ctx.rect(x+1,y+1,w-2,h-2);ctx.clip();
    ctx.setTransform(scale,0,0,scale,x+w/2,y+h/2);
    ctx.font=c.font;ctx.fillStyle=color;ctx.textAlign="center";ctx.textBaseline="alphabetic";
    for(const run of runs)paintRun(ctx,run);
    ctx.restore();
    const stamp={canvas,x,y,w,h,scale};
    sheet.labels.set(key??stampKey(item,color,stack),stamp);sheet.texts.add(item.text);
    sheet.x+=w;sheet.bottom=Math.max(sheet.bottom,y+h);sheet.frame=this.frame;
    return stamp;
  }
  overview(c:CanvasRenderingContext2D,item:NodeLabel,color=item.color,stack?:string,preview=true){
    const {box:b,fontSize,text}=item;
    if(b.width<=0||b.height<fontSize*.8)return;
    // The atlas fills progressively. Native pan strips must match settled
    // pixels regardless of how many stamps were ready when they were drawn.
    const stamp=preview?this.stamp(c,item,color,stack):undefined;
    let cx=b.at.x+b.width/2,cy=b.at.y+b.height/2;
    if(b.rotation){c.save();c.translate(cx,cy);c.rotate(b.rotation);cx=cy=0;}
    if(stamp){
      const {canvas,x,y,w,h,scale}=stamp;
      c.drawImage(canvas,x,y,w,h,cx-w/(2*scale),cy-h/(2*scale),w/scale,h/scale);
    }else{
      // Cold or oversized labels still show real glyphs. Use the map's own
      // rows or estimate flow wraps without probing the native font engine.
      let rows=item.rows??this.overviewRows.get(item);
      if(!rows){
        const capacity=flowLabelCapacity(b.height,fontSize);
        rows=item.vertical?verticalTextRows(text,capacity,()=>true):
          !/[\r\n]/.test(text)&&estimatedTextWidth(text,fontSize)<=b.width?[text]:
          textRows(text,b.width,fontSize,{maxLines:Math.min(item.maxLines,capacity),flowLabel:true});
        this.overviewRows.set(item,rows);
      }
      const step=fontSize*(item.rows?1.35:FLOW_LABEL_LINE_HEIGHT),span=(rows.length-1)*step;
      const top=item.verticalAlign==="top"?cy-(b.height-fontSize)/2:
        item.verticalAlign==="bottom"?cy+(b.height-fontSize)/2-span:cy-span/2;
      const x=item.align==="left"?cx-b.width/2:item.align==="right"?cx+b.width/2:cx;
      c.font=stack?item.weight+" "+fontSize+"px "+stack:nodeFont(fontSize,item.weight,item.fontFamily);
      c.fillStyle=color;c.textBaseline="middle";c.textAlign=item.align??"center";
      for(let i=0;i<rows.length;i++)if(rows[i])c.fillText(rows[i],x,top+i*step,b.width);
    }
    if(b.rotation)c.restore();
  }
  private tile(c:CanvasRenderingContext2D,item:NodeLabel,runs:readonly Run[],color:string){
    const old=this.tiles.get(runs);
    if(old?.color===color){
      old.frame=this.frame;
      this.tiles.delete(runs);this.tiles.set(runs,old);
      return old;
    }
    if(!runs.length||typeof OffscreenCanvas==="undefined"||performance.now()>=this.until)return;
    // Two labels can share their measured layout but use different ink.
    if(old?.frame===this.frame)return;
    if(!old&&this.tiles.size>=MAX_TILES&&this.tiles.values().next().value!.frame>=this.frame-1)return;
    const scale=24/item.fontSize;
    // Include overhangs from measured rows, including narrow vertical labels.
    let halfWidth=0,halfHeight=0;
    for(const run of runs){
      const m=c.measureText(run.text);
      halfWidth=Math.max(halfWidth,m.actualBoundingBoxLeft-run.x,m.actualBoundingBoxRight+run.x);
      halfHeight=Math.max(halfHeight,m.actualBoundingBoxAscent-run.baseline,m.actualBoundingBoxDescent+run.baseline);
    }
    const w=2*Math.ceil(halfWidth*scale)+8,h=2*Math.ceil(halfHeight*scale)+8;
    if(!Number.isFinite(w*h)||w*h>160_000||w>2048||h>2048)return;
    if(old)this.evict(runs,old);
    while(this.tiles.size>=MAX_TILES||this.pixels+w*h>TILE_PIXELS){
      const first=this.tiles.keys().next().value!,tile=this.tiles.get(first)!;
      // Don't churn through the entire cache when a visible map exceeds it.
      if(tile.frame>=this.frame-1)return;
      this.evict(first,tile);
    }
    if(!this.budget.fits(w*h))return;
    const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext("2d");
    if(!ctx){canvas.width=0;return;}
    ctx.setTransform(scale,0,0,scale,w/2,h/2);
    ctx.font=c.font;ctx.fillStyle=color;ctx.textAlign="center";ctx.textBaseline="alphabetic";
    for(const run of runs)paintRun(ctx,run);
    if(!this.budget.reserve(w*h)){canvas.width=0;return;}
    const tile={canvas,scale,color,frame:this.frame};
    this.tiles.set(runs,tile);this.pixels+=w*h;
    return tile;
  }
  private evict(runs:readonly Run[],tile:Tile){
    const size=tile.canvas.width*tile.canvas.height;
    this.tiles.delete(runs);this.pixels-=size;this.budget.release(size);
    tile.canvas.width=0;
  }
  // Use spare time before the label crosses the readability threshold.
  warm(c:CanvasRenderingContext2D,item:NodeLabel,color:string,stack?:string){
    if(typeof OffscreenCanvas!=="undefined"&&!item.box.rotation&&!this.prepared.has(item)&&performance.now()<this.until){
      this.prepared.add(item);
      this.tile(c,item,this.runs(c,item,stack),color);
    }
  }
  runs(c:CanvasRenderingContext2D,item:NodeLabel,stack?:string):readonly Run[]{
    const {box:b,fontSize,weight,text,maxLines,vertical}=item;
    if(b.width<=0||b.height<fontSize*.8)return [];
    const family=resolvedFont(item.fontFamily),prior=this.measured.get(item);
    const reuse=prior&&prior.family===family&&prior.stack===stack;
    const font=reuse?prior.font:stack?weight+" "+fontSize+"px "+stack:nodeFont(fontSize,weight,family);
    c.font=font;c.textBaseline="alphabetic";c.textAlign="center";
    if(reuse)return prior.runs;
    const key=JSON.stringify([font,family,item.rows??text,b.width,b.height,maxLines,vertical,item.align,item.verticalAlign]);
    let runs=this.cache.get(key);
    if(!runs){
      // Preserve authored row breaks, alignment and line capacity. Only the
      // ink changes. Keep tile and run caches separate for each typeface.
      if(stack)c.font=nodeFont(fontSize,weight,item.fontFamily);
      // Wrapping, optical placement and the height check usually ask for
      // the same single line. Reuse its ink only within this font pass.
      let last:string|undefined,metrics:Metric|undefined;
      const measure=(s:string)=>{
        if(last!==s||!metrics){
          metrics=c.measureText(s)??{width:estimatedTextWidth(s,fontSize),actualBoundingBoxAscent:0,actualBoundingBoxDescent:0,actualBoundingBoxLeft:0,actualBoundingBoxRight:0};
          last=s;
        }
        return metrics;
      };
      if(item.rows){
        runs=nodeTextRuns(item.rows,fontSize,fontSize*1.35,measure,item);
      }else{
        const lineHeight=fontSize*FLOW_LABEL_LINE_HEIGHT;
        const capacity=flowLabelCapacity(b.height,fontSize);
        let cap=vertical?capacity:Math.min(maxLines,capacity);
        const single=!vertical&&cap>0&&text.length<=128&&!/[\r\n]/.test(text)&&inkWidth(measure(text))<=b.width;
        do{
          const rows=single?[text]:vertical?verticalTextRows(text,cap,glyph=>inkWidth(measure(glyph))<=b.width):nodeTextRows(text,b.width,cap,measure);
          runs=nodeTextRuns(rows,fontSize,lineHeight,measure,item);
          if(runs.every(({text,baseline})=>{const m=bounds(measure(text),fontSize);return baseline-m.ascent>=-b.height/2-1e-6&&baseline+m.descent<=b.height/2+1e-6;}))break;
          if(--cap<1)runs=[];
        }while(cap>0);
      }
      if(stack){
        c.font=font;last=undefined;
        runs=runs.map(run=>{
          const fit=Math.max(1,b.width-2*Math.abs(run.x));
          return measure(run.text).width>fit?{...run,fit}:run;
        });
      }
      if(this.cache.size>=1024)this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key,runs);
    }
    this.measured.set(item,{family,stack,font,runs});
    return runs;
  }
  draw(c:CanvasRenderingContext2D,item:NodeLabel,color=item.color,zooming=false,stack?:string){
    const runs=this.runs(c,item,stack),b=item.box;
    c.fillStyle=color;
    const cx=b.at.x+b.width/2,cy=b.at.y+b.height/2;
    if(zooming&&!b.rotation){
      const tile=this.tile(c,item,runs,color);
      if(tile){
        const w=tile.canvas.width/tile.scale,h=tile.canvas.height/tile.scale;
        c.drawImage(tile.canvas,cx-w/2,cy-h/2,w,h);return;
      }
    }
    if(b.rotation){
      c.save();c.translate(cx,cy);c.rotate(b.rotation);
      for(const run of runs)paintRun(c,run);
      c.restore();
    }else for(const run of runs)paintRun(c,run,cx,cy);
  }
}
