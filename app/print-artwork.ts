import type {Rect} from "../core/geometry.ts";
import {groupBounds,type DrawGroup,type Primitive,type Scene} from "../scene/board.ts";
import {localRect,topicPlacement} from "../scene/topic-placement.ts";
import {tablePrimitives} from "../scene/table-layout.ts";
import {TopicViewport} from "../renderers/canvas2d/topic-viewport.ts";
import {renderSceneSvg} from "../renderers/mindmap-svg.ts";
import {preparePaper} from "./print-paper.ts";
import {PrintImages,type ReadPrintAsset} from "./print-images.ts";
import {tr} from "./i18n.ts";

export type PrintSource={
  title:string;theme:string;all:Scene;selection:Scene;query:(area:Rect)=>Scene;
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

export class PrintArtwork{
  private topics=new TopicViewport(document.createElement("canvas").getContext("2d")!);
  private images:PrintImages;
  private source:PrintSource;
  private remaining=80000;
  constructor(source:PrintSource){this.source=source;this.images=new PrintImages(source.asset);}
  release(){this.images.release();}
  private items(group:DrawGroup,clip:Rect){
    const origin=topicPlacement(group),local=origin?.origin.transform?origin:undefined;
    const g=local?.local??group,area=local?localRect(clip,local.origin):clip;
    if(g.table)return tablePrimitives(g.table,area);
    if(g.gantt)return g.gantt(area);
    if(g.topicCount)return this.topics.items(g,area);
    return g.items;
  }
  async render(groups:Scene,clip:Rect,prefix:string,mmPerUnit:number,mono:boolean,signal:AbortSignal){
    const byGroup=new Map<DrawGroup,readonly Primitive[]>(),urls=new Map<string,string>();
    let ppi=Infinity,files=false;
    const excess=()=>Error(tr("此范围内容过多，请按比例拼页、减少每批页数或框选局部。"));
    if(groups.length>this.remaining)throw excess();
    for(const group of groups){
      signal.throwIfAborted();
      const items=this.items(group,clip);
      if(group.filePreview)files=true;
      this.remaining-=items.length;
      if(this.remaining<0)throw excess();
      byGroup.set(group,items);
      for(const item of items){
        if(item.kind==="cardText")this.remaining-=item.layout.glyphs.length;
        if(item.kind==="ink")this.remaining-=Math.ceil(item.points.length/10);
        if(item.kind==="image"){
          const {url,meta}=await this.images.get(item.assetId,mono,signal);
          urls.set(item.assetId,url);
          if(meta.mime!=="image/svg+xml"||mono)
            ppi=Math.min(ppi,Math.min(meta.pixelWidth/item.box.width,meta.pixelHeight/item.box.height)*25.4/mmPerUnit);
        }
      }
      if(this.remaining<0)throw excess();
    }
    signal.throwIfAborted();
    const {min,max}=clip;
    const markup=renderSceneSvg(groups,this.source.title,min.x,min.y,max.x-min.x,max.y-min.y,
      id=>urls.get(id)!,this.source.theme,{prefix,items:g=>byGroup.get(g)!});
    const xml=new DOMParser().parseFromString(markup,"image/svg+xml");
    if(xml.querySelector("parsererror"))throw Error(tr("无法生成打印预览。"));
    const svg=document.importNode(xml.querySelector("svg")!,true);
    // Reapply just the font shorthand via CSSOM under the desktop style policy.
    for(const node of svg.querySelectorAll<SVGElement>("[style]")){
      const font=node.style.font;
      node.removeAttribute("style");node.style.font=font;
    }
    preparePaper(svg,mmPerUnit);
    try{await Promise.all([...svg.querySelectorAll("image")].map(node=>node.decode()));}
    catch{throw Error(tr("无法准备打印图片。"));}
    signal.throwIfAborted();
    return {svg,ppi,files};
  }
}
