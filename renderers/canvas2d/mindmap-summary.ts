import type {MindMap,MindSummary} from "../../core/document.ts";
import type {Box} from "../../core/geometry.ts";
import {layoutMap,layoutIndex,topicCornerRadius} from "../../features/mindmap-layout.ts";
import type {SummaryLayout} from "../../scene/mindmap-summary.ts";
import {summaryPrimitives} from "../../scene/mindmap-summary-paint.ts";
import type {Primitive} from "../../scene/board.ts";
import {canvasThemes,type WorkspaceTheme} from "../../platform/theme.ts";

export type SummaryDecor=Readonly<{
  map:MindMap;summary:MindSummary;layout?:SummaryLayout;
  mode:"hover"|"selected"|"sources"|"text"|"drag"|"preview";
}>;

/** Editor-only overlay. Local geometry follows both the board similarity and the current camera. */
export function paintSummaryDecor(c:CanvasRenderingContext2D,decor:SummaryDecor,theme:WorkspaceTheme,
  zoom:number,draw:(item:Primitive)=>void){
  const {map,summary,mode,layout}=decor,{origin,boardTransform}=map;
  const scale=map.scale??1,unit=1/(zoom*(boardTransform?.scale??1));
  const {accent,bg}=canvasThemes[theme];
  const preview=mode==="sources"||mode==="preview";
  c.save();c.translate(origin.x,origin.y);
  if(boardTransform){c.rotate(boardTransform.rotation);c.scale(boardTransform.scale,boardTransform.scale);}
  c.lineCap="round";c.lineJoin="round";
  function outline({at,width,height}:Box,radius:number){
    const gap=3*unit;
    c.beginPath();c.roundRect(at.x-gap,at.y-gap,width+2*gap,height+2*gap,radius+gap);
    c.strokeStyle=bg;c.lineWidth=4*unit;c.stroke();
    c.strokeStyle=accent;c.lineWidth=2*unit;c.stroke();
  }
  if(layout){
    for(const item of summaryPrimitives(layout,scale)){
      if(mode==="text"&&item.kind==="nodeLabel"&&item.box===layout.box)continue;
      if(preview&&item.kind==="path"){
        c.setLineDash([5*unit,4*unit]);draw(item);c.setLineDash([]);
      }else if(item.kind==="path"){
        draw({...item,color:accent,darkColor:accent});
      }else draw(item);
    }
    if(!preview)outline(layout.box,8*scale);
  }
  const visible=layoutIndex(layoutMap(map));
  for(const id of summary.topicIds){
    const topic=visible.get(id);
    if(!topic)continue;
    const {box}=topic;
    outline(box,topicCornerRadius(map,topic));
    if(mode!=="sources")continue;
    const x=box.at.x+(topic.side==="left"?box.width:0),y=box.at.y;
    c.fillStyle=accent;c.beginPath();c.arc(x,y,8*unit,0,Math.PI*2);c.fill();
    c.strokeStyle=bg;c.lineWidth=2*unit;
    c.beginPath();c.moveTo(x-4*unit,y);c.lineTo(x-unit,y+3*unit);c.lineTo(x+4*unit,y-3*unit);c.stroke();
  }
  c.restore();
}
