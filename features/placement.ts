import {screenToWorld} from "../core/geometry.ts";
import {gridTarget,type CanvasGrid} from "../scene/canvas-grid.ts";
import type {Camera,Point} from "../core/geometry.ts";
import {initialDocumentBox,initialPlainStickyBox,initialStickyBox,minimumCardWidth,minimumStickyHeight} from "./card-content.ts";
import {flowPresets,isFlowPreset} from "./flow.ts";
import {initialMindMap} from "./mindmap.ts";
import {layoutMap,topicCornerRadius,topicTier} from "./mindmap-layout.ts";
import {initialCalendarBox,minimumCalendarBox} from "./calendar.ts";
import {ganttMinimum,initialGanttBox} from "./gantt-chart.ts";
import {initialTableBox} from "./table.ts";
import {initialGanttBox as initialOverviewBox,minimumGanttBox} from "./gantt-overview.ts";
import {initialSectionBox} from "./sections.ts";
import {SECTION_MAX_SIZE,SECTION_MIN} from "../core/section.ts";

const initialBoxes={sticky:initialStickyBox,markdown:initialDocumentBox,text:initialPlainStickyBox,table:initialTableBox,gantt:initialGanttBox,"task-gantt":initialOverviewBox,calendar:initialCalendarBox,section:initialSectionBox,...flowPresets};
export type PlacementTool=keyof typeof initialBoxes|"mind";

// Measure the same single root as a new draft, without allocating a document ID on hover.
function measureMindRoot(){
  const sample=initialMindMap({x:0,y:0},"preview-map","preview-root");
  const [root]=layoutMap(sample);
  return {box:root.box,label:root.topic.text,theme:sample.theme,radius:topicCornerRadius(sample,root),
    fontSize:root.fontSize,weight:topicTier(root.depth).weight} as const;
}
let mindRoot:ReturnType<typeof measureMindRoot>|undefined;
export const mindPlacement=()=>mindRoot??=measureMindRoot();

/** A placement becomes a drag in screen pixels, independently of zoom or display density. */
export const placementDragged=(start:Point,end:Point)=>Math.hypot(end.x-start.x,end.y-start.y)>=12;

/** A mind map snaps its origin (root center). Content frames snap their upper left corner. */
export function placementBox(tool:PlacementTool,screen:Point,camera:Camera,dragStart?:Point,grid?:CanvasGrid,viewportWidth=Infinity){
  const world=screenToWorld(screen,camera);
  if(tool==="mind"){
    const origin=gridTarget(world,grid),{at,width,height}=mindPlacement().box;
    return {at:{x:origin.x+at.x,y:origin.y+at.y},width,height};
  }
  const {width,height}=initialBoxes[tool];
  const flow=isFlowPreset(tool),sticky=tool==="sticky"||tool==="text";
  if(!dragStart||!flow&&!sticky&&tool!=="section"&&tool!=="calendar"&&tool!=="gantt"&&tool!=="task-gantt"){
    const at=flow?{x:world.x-width/2,y:world.y-height/2}:world;
    // Keep the task action reachable on a phone. Explicit drag sizes still win.
    if(tool==="task-gantt"&&viewportWidth<width+48){
      const fit=Math.min(width,Math.max(240,Math.floor((viewportWidth-48)/camera.zoom)));
      return {at:gridTarget(at,grid),width:fit,height};
    }
    return {at:gridTarget(at,grid),width,height};
  }
  const start=gridTarget(screenToWorld(dragStart,camera),grid);
  const min=tool==="calendar"?minimumCalendarBox:tool==="gantt"?ganttMinimum:tool==="task-gantt"?minimumGanttBox:
    tool==="section"?SECTION_MIN:sticky?{width:minimumCardWidth("sticky"),height:minimumStickyHeight}:{width:8,height:8};
  const direction={x:screen.x<dragStart.x?-1:1,y:screen.y<dragStart.y?-1:1};
  const end=gridTarget(world,grid,{fixed:start,direction,minimum:min});
  const span=(n:number,minimum:number)=>Math.min(SECTION_MAX_SIZE,Math.max(minimum,Math.abs(n)));
  const w=span(end.x-start.x,min.width),h=span(end.y-start.y,min.height);
  return {at:{x:end.x<start.x?start.x-w:start.x,y:end.y<start.y?start.y-h:start.y},width:w,height:h};
}
