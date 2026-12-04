import type {MindMap} from "../core/document.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import {structureAxes} from "../features/mindmap-structures.ts";
import type {ScreenArea} from "./text-format-bar.ts";

const size=30, gap=3, step=size+gap;
type Edge="left"|"right"|"top"|"bottom";
const opposite:Record<Edge,Edge>={left:"right",right:"left",top:"bottom",bottom:"top"};

export function overlapsArea(a:ScreenArea,b:ScreenArea):boolean{
  return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
}

function branchEdge(scope:MindMap,row:LocalTopic):Edge{
  const axes=structureAxes(scope);
  if(scope.layout==="org")return axes==="reverse-y"?"top":"bottom";
  if(scope.layout==="grid"||scope.layout==="timeline"&&axes!=="vertical")return "bottom";
  if(!row.depth&&(axes==="reverse-x"||scope.layout==="left"||
    scope.layout==="fishbone"&&scope.fishboneDirection!=="right"))return "left";
  return row.side;
}

/** Anchor the controls in CSS pixels and keep their full hit areas clear. */
export function topicQuickAddAreas(scope:MindMap,row:LocalTopic,node:ScreenArea,view:ScreenArea,hasParent:boolean,
  blocked:(area:ScreenArea)=>boolean){
  if(!overlapsArea(node,view))return {};
  const branch=branchEdge(scope,row), peer=branch==="left"||branch==="right"?"bottom":"right";
  const {left,top,right,bottom}=node, middleX=(left+right-size)/2,middleY=(top+bottom-size)/2;
  function at(edge:Edge,shift=0):ScreenArea{
    const x=Math.round(edge==="left"?left-step:edge==="right"?right+gap:middleX+shift);
    const y=Math.round(edge==="top"?top-step:edge==="bottom"?bottom+gap:middleY+shift);
    return {left:x,top:y,right:x+size,bottom:y+size};
  }
  function available(area:ScreenArea){
    return area.left>=view.left+gap&&area.right<=view.right-gap&&
      area.top>=view.top+gap&&area.bottom<=view.bottom-gap&&!blocked(area);
  }
  // The next topic may leave too little space below. Move its control just around the corner.
  const child=[at(branch),at(opposite[branch]),at(opposite[peer]),at(peer)].find(available);
  const sibling=hasParent?[at(peer),at(branch,step),at(opposite[peer]),at(branch,-step),
    at(opposite[branch],step),at(opposite[branch])].find(area=>(!child||!overlapsArea(area,child))&&available(area)):undefined;
  return {child,sibling};
}

export function placeTopicQuickAdd(button:HTMLButtonElement,area?:ScreenArea){
  if(area){
    button.style.left=area.left+"px";button.style.top=area.top+"px";
    button.style.width=button.style.height=size+"px";
  }
  button.hidden=!area;
}
