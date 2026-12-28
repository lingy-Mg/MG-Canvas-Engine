import {localToWorld,worldToLocal,type Box,type Point} from "../core/geometry.ts";
import {wireframeClips} from "../features/wireframe-content.ts";
import type {EditorSession} from "../session/editor.ts";

export function widgetClips(editor:EditorSession){
  const base=wireframeClips(editor.doc);
  return base.size&&editor.preview?wireframeClips(editor.doc,editor.preview.objects):base;
}

/** DOM faces use a transformed top-left origin. Clip in their own CSS pixels
 * so the visible and clickable regions match the canvas at every zoom. */
export function widgetClip(clip:Box,at:Point,rotation=0){
  const {width,height}=clip,origin={at,rotation,width:0,height:0};
  const points=[[0,0],[width,0],[width,height],[0,height]].map(([x,y])=>{
    const point=worldToLocal(localToWorld({x,y},clip),origin);
    return point.x+"px "+point.y+"px";
  });
  return "polygon("+points.join(",")+")";
}
