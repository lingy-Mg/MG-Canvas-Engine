import {boxBounds,panBy,worldToScreen,zoomAt,type Box,type Camera} from "../core/geometry.ts";
import type {ScreenArea} from "./text-format-bar.ts";

/** Judge the rendered text in CSS pixels, including the map's own scale. */
export function nodeEditCamera(camera:Camera,box:Box,fontSize:number,area:ScreenArea):Camera{
  const {zoom}=camera;
  if(fontSize*zoom>=12&&box.width*zoom>=60&&box.height*zoom>=30)return camera;
  const width=area.right-area.left,height=area.bottom-area.top;
  if(width<=0||height<=0||fontSize<=0)return camera;
  const bounds=boxBounds(box);
  const fit=Math.min((width-32)/Math.max(1,bounds.max.x-bounds.min.x),
    (height-32)/Math.max(1,bounds.max.y-bounds.min.y));
  // Give small targets some breathing room. A very wide node must not force
  // its text back into overview scale just to fit both ends on screen.
  const target=Math.max(16/fontSize,96/Math.max(1,box.width),46/Math.max(1,box.height));
  const requested=Math.max(12/fontSize,Math.min(fit,24/fontSize,target));
  if(requested<=zoom)return camera;
  const center=worldToScreen({x:box.at.x+box.width/2,y:box.at.y+box.height/2},camera);
  const next=zoomAt(camera,center,requested);
  if(next===camera)return camera;
  const shift=(p:number,span:number,start:number,end:number)=>{
    const margin=Math.min(span*next.zoom/2+12,(end-start)/2);
    return Math.max(start+margin,Math.min(end-margin,p))-p;
  };
  return panBy(next,{x:shift(center.x,bounds.max.x-bounds.min.x,area.left,area.right),
    y:shift(center.y,bounds.max.y-bounds.min.y,area.top,area.bottom)});
}
