import type {Primitive} from "../../scene/board.ts";
import {estimatedTextWidth,FLOW_LABEL_LINE_HEIGHT,flowLabelCapacity,textRows,verticalTextRows} from "../../features/text-layout.ts";
import {inkWidth,nodeFont} from "../../platform/text-metrics.ts";
import type {InkMetrics} from "../../platform/text-metrics.ts";

type NodeLabel=Extract<Primitive,{kind:"nodeLabel"}>;
type Metric=InkMetrics;
type Measure=(text:string)=>Metric;
type Run=Readonly<{text:string;x:number;baseline:number;fit?:number}>;
function paintRun(c:CanvasRenderingContext2D|OffscreenCanvasRenderingContext2D,run:Run,x=0,y=0){
  if(run.fit)c.fillText(run.text,x+run.x,y+run.baseline,run.fit);
  else c.fillText(run.text,x+run.x,y+run.baseline);
}
type Tile={canvas:OffscreenCanvas;color:string;scale:number;frame:number};
const TILE_PIXELS=4_000_000,MAX_TILES=256;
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
  private cache=new Map<string,readonly Run[]>();
  private prepared=new WeakSet<NodeLabel>();
  private tiles=new Map<readonly Run[],Tile>();
  private pixels=0;
  private until=0;
  private frame=0;
  // A continuously changing font transform would rasterize the same glyphs
  // at a new size on every tick. Limit creation work, even on a cold board.
  beginZoomFrame(){this.frame++;this.until=performance.now()+3.5;}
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
    const canvas=new OffscreenCanvas(w,h),ctx=canvas.getContext("2d");
    if(!ctx)return;
    ctx.setTransform(scale,0,0,scale,w/2,h/2);
    ctx.font=c.font;ctx.fillStyle=color;ctx.textAlign="center";ctx.textBaseline="alphabetic";
    for(const run of runs)paintRun(ctx,run);
    const tile={canvas,scale,color,frame:this.frame};
    this.tiles.set(runs,tile);this.pixels+=w*h;
    return tile;
  }
  private evict(runs:readonly Run[],tile:Tile){
    this.tiles.delete(runs);this.pixels-=tile.canvas.width*tile.canvas.height;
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
    const font=stack?weight+" "+fontSize+"px "+stack:nodeFont(fontSize,weight,item.fontFamily);
    c.font=font;c.textBaseline="alphabetic";c.textAlign="center";
    const key=JSON.stringify([font,item.rows??text,b.width,b.height,maxLines,vertical,item.align,item.verticalAlign]);
    let runs=this.cache.get(key);
    if(!runs){
      // Preserve authored row breaks, alignment and line capacity. Only the
      // ink changes. Keep tile and run caches separate for each typeface.
      if(stack)c.font=nodeFont(fontSize,weight,item.fontFamily);
      const measure=(s:string)=>c.measureText(s)??{width:estimatedTextWidth(s,fontSize),actualBoundingBoxAscent:0,actualBoundingBoxDescent:0,actualBoundingBoxLeft:0,actualBoundingBoxRight:0};
      if(item.rows){
        runs=nodeTextRuns(item.rows,fontSize,fontSize*1.35,measure,item);
      }else{
        const lineHeight=fontSize*FLOW_LABEL_LINE_HEIGHT;
        const capacity=flowLabelCapacity(b.height,fontSize);
        let cap=vertical?capacity:Math.min(maxLines,capacity);
        do{
          const rows=vertical?verticalTextRows(text,cap,glyph=>inkWidth(measure(glyph))<=b.width):nodeTextRows(text,b.width,cap,measure);
          runs=nodeTextRuns(rows,fontSize,lineHeight,measure,item);
          if(runs.every(({text,baseline})=>{const m=bounds(measure(text),fontSize);return baseline-m.ascent>=-b.height/2-1e-6&&baseline+m.descent<=b.height/2+1e-6;}))break;
          if(--cap<1)runs=[];
        }while(cap>0);
      }
      if(stack){
        c.font=font;
        runs=runs.map(run=>{
          const fit=Math.max(1,b.width-2*Math.abs(run.x));
          return measure(run.text).width>fit?{...run,fit}:run;
        });
      }
      if(this.cache.size>=1024)this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key,runs);
    }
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
