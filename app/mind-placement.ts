import type {MindMap} from "../core/document.ts";
import {buildScene} from "../scene/board.ts";
import {CanvasView} from "../renderers/canvas2d/canvas.ts";
import type {WorkspaceTheme} from "../platform/theme.ts";

/** Paint the native branches once and move their transparent bitmap with the
 * pointer. Limit backing-store size even at the maximum canvas zoom. */
export function previewExample(canvas:HTMLCanvasElement,map:MindMap,theme:WorkspaceTheme){
  const scene=buildScene({schemaVersion:1,id:"preview",objects:{[map.id]:map},order:[map.id],assets:{},theme});
  const {min,max}=scene[0].bounds,pad=6;
  const width=max.x-min.x+2*pad,height=max.y-min.y+2*pad;
  const view=new CanvasView(canvas,{transparentBackground:true,interactive:false});
  view.setTheme(theme);
  view.size(width,height,Math.min(2,3072/Math.max(width,height),Math.sqrt(4_000_000/(width*height))));
  view.draw(scene,{zoom:1,offset:{x:pad-min.x,y:pad-min.y}});
  return {at:{x:min.x-pad-map.origin.x,y:min.y-pad-map.origin.y},width,height};
}
