import type {RescueIssue} from "../core/document-rescue.ts";
import type {Camera,Point} from "../core/geometry.ts";
import {worldToScreen} from "../core/geometry.ts";
import type {Scene} from "../scene/board.ts";
import {showRescueNotice} from "./rescue-notice.ts";

// Keep diagnostics out of document history, exports and pointer hit testing.
export function markRescuedBoard(viewport:HTMLElement,issues:readonly RescueIssue[],locate:(id:string)=>boolean){
  const dispose=showRescueNotice(viewport,issues,locate);
  const ids=new Set(issues.flatMap(issue=>issue.objectId?[issue.objectId]:[]));
  const layer=document.createElement("div");
  layer.className="rescue-markers";
  layer.setAttribute("aria-hidden","true");
  const markers=new Map<string,HTMLElement>();
  if(ids.size)viewport.append(layer);
  let focused:string|undefined;
  function update(visible:Scene,camera:Camera,offset:(id:string)=>Point|undefined){
    const keep=new Set<string>();
    for(const {id,bounds} of visible){
      if(!ids.has(id)||keep.size>=256&&id!==focused)continue;
      keep.add(id);
      let marker=markers.get(id);
      if(!marker){
        marker=document.createElement("div");
        marker.dataset.rescueId=id;
        markers.set(id,marker);layer.append(marker);
      }
      const a=worldToScreen(bounds.min,camera),b=worldToScreen(bounds.max,camera),shift=offset(id);
      const x=a.x+(shift?.x??0)*camera.zoom,y=a.y+(shift?.y??0)*camera.zoom;
      marker.style.transform="translate("+Math.round(x-5)+"px,"+Math.round(y-5)+"px)";
      marker.style.width=Math.max(12,Math.round(b.x-a.x)+10)+"px";
      marker.style.height=Math.max(12,Math.round(b.y-a.y)+10)+"px";
    }
    for(const [id,marker] of markers)if(!keep.has(id)){marker.remove();markers.delete(id);}
  }
  return {update:ids.size?update:undefined,focus(id:string){focused=id;},dispose(){layer.remove();dispose();}};
}
