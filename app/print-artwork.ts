import {boxIntersectsRect,type Rect} from "../core/geometry.ts";
import {groupBounds,pathBounds,type DrawGroup,type Primitive,type Scene} from "../scene/board.ts";
import {connectorLabelBounds} from "../scene/connector-labels.ts";
import {connectorArrows} from "../scene/connector-arrows.ts";
import {minimumLineMm,paperStroke} from "../features/print-detail.ts";
import {printRows,type PrintExtent} from "../features/print-layout.ts";
import {drawingTheme} from "../renderers/drawing-theme.ts";
import {localRect,topicPlacement} from "../scene/topic-placement.ts";
import {tablePrimitives} from "../scene/table-layout.ts";
import {TopicViewport} from "../renderers/canvas2d/topic-viewport.ts";
import {renderSceneSvg} from "../renderers/mindmap-svg.ts";
import {preparePaper} from "./print-paper.ts";
import {PrintImages,type PrintSnapshots,type ReadPrintAsset} from "./print-images.ts";
import {tr} from "./i18n.ts";

export type PrintSource={
  title:string;theme:string;all:Scene;selection:Scene;view:Rect;query:(area:Rect)=>Scene;
  control?:(id:string)=>SVGForeignObjectElement|undefined;
  print?:(widthMm:number,heightMm:number)=>Promise<void>;
  asset:ReadPrintAsset;current:()=>boolean;finish:()=>void;
};

export function paddedBounds(scene:Scene):Rect|undefined{
  const bounds=groupBounds(scene);
  if(!bounds)return;
  const {min,max}=bounds;
  return {min:{x:min.x-8,y:min.y-8},max:{x:max.x+8,y:max.y+8}};
}
export function inRegion(groups:Scene,area:Rect){
  return groups.filter(({bounds:b})=>b.max.x>=area.min.x&&b.min.x<=area.max.x&&b.max.y>=area.min.y&&b.min.y<=area.max.y);
}

type Line=Extract<Primitive,{kind:"path"}>;
// Recompute the dashes and head/shaft join from the same reinforced width.
// The route and the tips of the arrows remain at their original coordinates.
export function paperPath(line:Line,mm:number):Line{
  const width=paperStroke(line.width,mm,line.chartRole==="grid"||line.chartRole==="guide"?minimumLineMm:.25);
  if(width===line.width)return line;
  const arrows=line.arrow&&line.arrows?connectorArrows(line.points,width,line.arrow,line.arrowhead):line.arrows;
  return {...line,width,arrows};
}

export function paperPrimitive(item:Primitive,mm:number):Primitive{
  if(item.kind==="path")return paperPath(item,mm);
  // Compensate the contact radii once, before generating the stroke or filled outline.
  if(item.kind==="ink")return {...item,points:item.points.map(p=>({...p,radius:paperStroke(2*p.radius,mm)/2}))};
  return item;
}

// Layout belongs to the complete document. Keep the full row and its
// neighbours for type fitting, including inline formulas sharing a baseline.
function paperCard(item:Extract<Primitive,{kind:"cardText"}>,view:Rect){
  const {layout,box}=item,{glyphs}=layout;
  if(glyphs.length<8)return item;
  const {top,bottom}=printRows(box,view);
  if(top<=0&&bottom>=box.height)return item;
  let first=glyphs.length,last=-1;
  for(const [i,g] of glyphs.entries()){
    const pad=g.size*2+(g.formula?g.formula.height*g.width/g.formula.width:0);
    if(g.baseline+pad>=top&&g.baseline-pad<=bottom){
      first=Math.min(first,i);last=i;
    }
  }
  if(last>=0)for(let i=0;i<2;i++){
    const a=glyphs[first].baseline,b=glyphs[last].baseline;
    while(first>0&&glyphs[first-1].baseline===a)first--;
    while(last+1<glyphs.length&&glyphs[last+1].baseline===b)last++;
    if(i===0){first=Math.max(0,first-1);last=Math.min(glyphs.length-1,last+1);}
  }
  const bands=layout.bands.filter(b=>b.y+b.height+2>=top&&b.y-2<=bottom);
  return {...item,layout:{...layout,glyphs:glyphs.slice(first,last+1),bands}};
}

// Long diagonal and elbow connectors can cover millions of empty tiles with
// their bounding box. Use the actual shaft, heads and the already placed label.
function* connectorExtents(group:DrawGroup,mmPerUnit:number,enhance:boolean):Generator<PrintExtent>{
  const source=group.items[0];
  if(source?.kind!=="path"){yield group;return;}
  const line=enhance?paperPath(source,mmPerUnit):source;
  const caption=connectorLabelBounds(group);
  if(!caption&&group.items.length>1){yield group;return;}
  if(caption)yield {bounds:caption};
  for(const head of line.arrows?.heads??[])yield {bounds:pathBounds(head)};
  const shaft=line.arrows?.shaft??line.points,pad=Math.max(line.width/2,.125/mmPerUnit);
  for(let i=1;i<shaft.length;i++)yield {from:shaft[i-1],to:shaft[i],pad};
}

export function* printExtents(groups:Scene,theme:string,mmPerUnit:number,enhance=false):Generator<PrintExtent>{
  const pen=drawingTheme(theme).pen;
  for(const group of groups){
    // A rotated table keeps its cells in local coordinates. The first pick
    // is the world-space paper frame and doesn't materialize the cell text.
    if(group.table||group.gantt||group.calendar||group.filePreview){
      const frame=group.picks[0];
      if(frame&&"box" in frame&&frame.box.rotation){
        const b=frame.box,pad=Math.max(.5,.125/mmPerUnit);
        yield {box:{...b,at:{x:b.at.x-pad,y:b.at.y-pad},width:b.width+pad*2,height:b.height+pad*2}};
      }else yield group;
      continue;
    }
    if(!group.drawing&&!group.section){
      const first=group.items[0];
      if(first?.kind==="image"){yield {box:first.box};continue;}
      if(first?.kind==="ink"){
        let last=first.points[0];
        for(const point of first.points){
          const radius=Math.max(last.radius,point.radius);
          const pad=enhance?paperStroke(2*radius,mmPerUnit)/2:radius;
          yield {from:last,to:point,pad};
          last=point;
        }
        continue;
      }
    }
    if(!pen&&group.drawing==="path"){
      const line=group.items[0];
      if(line?.kind==="path"&&!line.closed&&line.segments?.length&&line.segments.every(s=>!s.controls)){
        const width=enhance?paperPath(line,mmPerUnit).width:line.width;
        for(const {from,to} of line.segments)yield {from,to,pad:Math.max(width/2,.125/mmPerUnit)};
        continue;
      }
    }
    if(pen||group.drawing!=="connector"){yield group;continue;}
    yield* connectorExtents(group,mmPerUnit,enhance);
  }
}

export class PrintArtwork{
  private topics=new TopicViewport(document.createElement("canvas").getContext("2d")!);
  private images:PrintImages;
  private source:PrintSource;
  private remaining=80000;
  constructor(source:PrintSource,snapshots?:PrintSnapshots){this.source=source;this.images=new PrintImages(source.asset,snapshots);}
  release(){this.images.release();}
  private items(group:DrawGroup,clip:Rect){
    const origin=topicPlacement(group),local=origin?.origin.transform?origin:undefined;
    const g=local?.local??group,area=local?localRect(clip,local.origin):clip;
    if(g.table)return tablePrimitives(g.table,area,0,"cells");
    if(g.gantt)return g.gantt(area);
    if(g.topicCount)return this.topics.items(g,area);
    // A nearby caption or other object can make this a printable sheet even
    // when the image itself misses the clip. Don't decode it or count its PPI.
    if(!g.items.some(item=>item.kind==="image"||item.kind==="cardText"))return g.items;
    return g.items.filter(item=>item.kind!=="image"||boxIntersectsRect(item.box,area))
      .map(item=>item.kind==="cardText"?paperCard(item,area):item);
  }
  async render(groups:Scene,clip:Rect,prefix:string,mmPerUnit:number,mono:boolean,signal:AbortSignal,enhance=false){
    const byGroup=new Map<DrawGroup,readonly Primitive[]>(),urls=new Map<string,string>();
    const controls:SVGForeignObjectElement[]=[];
    const placements=new Map<string,{width:number;height:number}>();
    let ppi=Infinity,files=false;
    const excess=()=>Error(tr("此范围内容过多，请按比例拼页、减少每批页数或框选局部。"));
    if(groups.length>this.remaining)throw excess();
    for(const group of groups){
      signal.throwIfAborted();
      const control=this.source.control?.(group.id);
      if(control){
        this.remaining-=1+control.querySelectorAll("*").length;
        if(this.remaining<0)throw excess();
        controls.push(control);
        byGroup.set(group,[]);
        continue;
      }
      const items=this.items(group,clip);
      if(group.filePreview)files=true;
      this.remaining-=items.length;
      if(this.remaining<0)throw excess();
      const mm=mmPerUnit*(topicPlacement(group)?.origin.transform?.scale??1);
      for(const item of items){
        if(item.kind==="tableGrid")this.remaining-=item.backgrounds.length;
        if(item.kind==="cardText")this.remaining-=item.layout.glyphs.length;
        if(item.kind==="ink")this.remaining-=Math.ceil(item.points.length/10);
        if(item.kind==="image"){
          const previous=placements.get(item.assetId);
          placements.set(item.assetId,{width:Math.max(previous?.width??0,mm*item.box.width),
            height:Math.max(previous?.height??0,mm*item.box.height)});
        }
      }
      if(this.remaining<0)throw excess();
      byGroup.set(group,enhance?items.map(item=>paperPrimitive(item,mm)):items);
    }
    for(const [id,{width,height}] of placements){
      signal.throwIfAborted();
      const {url,meta}=await this.images.get(id,mono,signal,width,height);
      urls.set(id,url);
      if(meta.mime!=="image/svg+xml")ppi=Math.min(ppi,25.4*Math.min(meta.pixelWidth/width,meta.pixelHeight/height));
    }
    signal.throwIfAborted();
    const {min,max}=clip;
    const markup=renderSceneSvg(groups,this.source.title,min.x,min.y,max.x-min.x,max.y-min.y,
      id=>urls.get(id)!,this.source.theme,{prefix,mmPerUnit,items:g=>byGroup.get(g)!});
    const xml=new DOMParser().parseFromString(markup,"image/svg+xml");
    if(xml.querySelector("parsererror"))throw Error(tr("无法生成打印预览。"));
    const svg=document.importNode(xml.querySelector("svg")!,true);
    // Reapply just the font shorthand via CSSOM under the desktop style policy.
    for(const node of svg.querySelectorAll<SVGElement>("[style]")){
      const font=node.style.font;
      node.removeAttribute("style");node.style.font=font;
    }
    preparePaper(svg,mmPerUnit,enhance);
    // The workbench paints native controls above the drawing layer. Keep
    // their own theme, corners and fills out of the generic paper restyling.
    for(const control of controls)svg.append(control);
    try{await Promise.all([...svg.querySelectorAll<SVGImageElement & {decode():Promise<void>}>("image")].map(node=>node.decode()));}
    catch{throw Error(tr("无法准备打印图片。"));}
    signal.throwIfAborted();
    return {svg,ppi,files};
  }
}
