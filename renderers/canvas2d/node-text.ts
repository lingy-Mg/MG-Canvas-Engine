import type {Primitive} from "../../scene/board.ts";
import {estimatedTextWidth,textRows,verticalTextRows} from "../../features/text-layout.ts";
import {inkWidth,nodeFont} from "../../platform/text-metrics.ts";
import type {InkMetrics} from "../../platform/text-metrics.ts";

type NodeLabel=Extract<Primitive,{kind:"nodeLabel"}>;
type Metric=InkMetrics;
type Measure=(text:string)=>Metric;
type Run=Readonly<{text:string;x:number;baseline:number}>;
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
  runs(c:CanvasRenderingContext2D,item:NodeLabel):readonly Run[]{
    const {box:b,fontSize,weight,text,maxLines,vertical}=item;
    if(b.width<=0||b.height<fontSize*.8)return [];
    const font=nodeFont(fontSize,weight);
    c.font=font;c.textBaseline="alphabetic";c.textAlign="center";
    const key=JSON.stringify([font,item.rows??text,b.width,b.height,maxLines,vertical,item.align,item.verticalAlign]);
    let runs=this.cache.get(key);
    if(!runs){
      const measure=(s:string)=>c.measureText(s)??{width:estimatedTextWidth(s,fontSize),actualBoundingBoxAscent:0,actualBoundingBoxDescent:0,actualBoundingBoxLeft:0,actualBoundingBoxRight:0};
      if(item.rows){
        runs=nodeTextRuns(item.rows,fontSize,fontSize*1.35,measure,item);
      }else{
        const lineHeight=fontSize*1.28;
        const capacity=Math.max(1,Math.floor((b.height-fontSize)/lineHeight)+1);
        let cap=vertical?capacity:Math.min(maxLines,capacity);
        do{
          const rows=vertical?verticalTextRows(text,cap,glyph=>inkWidth(measure(glyph))<=b.width):nodeTextRows(text,b.width,cap,measure);
          runs=nodeTextRuns(rows,fontSize,lineHeight,measure,item);
          if(runs.every(({text,baseline})=>{const m=bounds(measure(text),fontSize);return baseline-m.ascent>=-b.height/2-1e-6&&baseline+m.descent<=b.height/2+1e-6;}))break;
          if(--cap<1)runs=[];
        }while(cap>0);
      }
      if(this.cache.size>=1024)this.cache.delete(this.cache.keys().next().value!);
      this.cache.set(key,runs);
    }
    return runs;
  }
  draw(c:CanvasRenderingContext2D,item:NodeLabel,color=item.color){
    const runs=this.runs(c,item),b=item.box;
    c.fillStyle=color;
    const cx=b.at.x+b.width/2,cy=b.at.y+b.height/2;
    if(b.rotation){
      c.save();c.translate(cx,cy);c.rotate(b.rotation);
      for(const run of runs)c.fillText(run.text,run.x,run.baseline);
      c.restore();
    }else for(const run of runs)c.fillText(run.text,cx+run.x,cy+run.baseline);
  }
}
