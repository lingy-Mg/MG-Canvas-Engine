import {gridPoint,screenToWorld} from "../core/geometry.ts";
import type {Camera,Point} from "../core/geometry.ts";
import {initialDocumentBox,initialStickyBox} from "./card-content.ts";
import {flowPresets,isFlowPreset} from "./flow.ts";
import {initialTextBox} from "./standalone.ts";
import {initialTableBox} from "./table.ts";
import {initialSectionBox} from "./sections.ts";
import {SECTION_MAX_SIZE,SECTION_MIN} from "../core/section.ts";

const initialBoxes={sticky:initialStickyBox,markdown:initialDocumentBox,text:initialTextBox,table:initialTableBox,section:initialSectionBox,...flowPresets};
export type PlacementTool=keyof typeof initialBoxes;
/** A placement becomes a drag in screen pixels, independently of zoom or display density. */
export const placementDragged=(start:Point,end:Point)=>Math.hypot(end.x-start.x,end.y-start.y)>=12;

/** Content frames start at the pointer. Shapes and sections can be stretched between two corners. */
export function placementBox(tool:PlacementTool,screen:Point,camera:Camera,dragStart?:Point){
  const world=screenToWorld(screen,camera),{width,height}=initialBoxes[tool];
  const flow=isFlowPreset(tool);
  if(!dragStart||!flow&&tool!=="section"){
    const at=flow?{x:world.x-width/2,y:world.y-height/2}:world;
    return {at:gridPoint(at),width,height};
  }
  const start=gridPoint(screenToWorld(dragStart,camera)),end=gridPoint(world);
  const min=tool==="section"?SECTION_MIN:{width:8,height:8};
  const span=(n:number,minimum:number)=>Math.min(SECTION_MAX_SIZE,Math.max(minimum,Math.abs(n)));
  const w=span(end.x-start.x,min.width),h=span(end.y-start.y,min.height);
  return {at:{x:end.x<start.x?start.x-w:start.x,y:end.y<start.y?start.y-h:start.y},width:w,height:h};
}
