import type {MindMap} from "../core/document.ts";
import type {LocalTopic} from "../features/mindmap-layout.ts";
import {structureAxes} from "../features/mindmap-structures.ts";
import {siblingOrder} from "../features/mindmap-navigation.ts";
import type {ScreenArea} from "./text-format-bar.ts";

const size=30, gap=3, step=size+gap;
type Edge="left"|"right"|"top"|"bottom";
type QuickAddAreas=Partial<Record<"child"|"child-left"|"sibling"|"sibling-before",ScreenArea>>&
  {directed?:boolean;beforeEdge?:Edge;afterEdge?:Edge;orderLabel?:"outline"|"undated"};
const opposite:Record<Edge,Edge>={left:"right",right:"left",top:"bottom",bottom:"top"};
const edges:readonly Edge[]=["top","right","bottom","left"];
function screenEdge(edge:Edge,rotation:number){
  return edges[(edges.indexOf(edge)+Math.round(rotation*2/Math.PI))&3];
}

export function overlapsArea(a:ScreenArea,b:ScreenArea):boolean{
  return a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top;
}

function branchEdge(scope:MindMap,row:LocalTopic):Edge{
  const axes=structureAxes(scope);
  if(scope.layout==="org")return axes==="reverse-y"?"top":"bottom";
  if(scope.layout==="timeline"&&axes!=="vertical")return row.timelineSide===-1?"top":"bottom";
  if(scope.layout==="grid")return "bottom";
  if(row.topic.id===scope.rootId)return axes==="reverse-x"||scope.layout==="left"||
    scope.layout==="fishbone"&&scope.fishboneDirection!=="right"?"left":"right";
  return row.side;
}

/** Anchor the controls in CSS pixels and keep their full hit areas clear. */
export function topicQuickAddAreas(scope:MindMap,row:LocalTopic,node:ScreenArea,view:ScreenArea,hasParent:boolean,
  blocked:(area:ScreenArea)=>boolean,parentScope=scope):QuickAddAreas{
  if(!overlapsArea(node,view))return {};
  const edge=(side:Edge)=>screenEdge(side,row.box.rotation);
  const branch=edge(branchEdge(scope,row));
  const {left,top,right,bottom}=node, middleX=(left+right-size)/2,middleY=(top+bottom-size)/2;
  function at(edge:Edge):ScreenArea{
    const x=Math.round(edge==="left"?left-step:edge==="right"?right+gap:middleX);
    const y=Math.round(edge==="top"?top-step:edge==="bottom"?bottom+gap:middleY);
    return {left:x,top:y,right:x+size,bottom:y+size};
  }
  function available(area:ScreenArea){
    return area.left>=view.left+gap&&area.right<=view.right-gap&&
      area.top>=view.top+gap&&area.bottom<=view.bottom-gap&&!blocked(area);
  }
  const depth=row.outerDepth??row.depth;
  const {axis,reverse}=siblingOrder(parentScope,depth,row.outerBranch??row.branch);
  const beforeEdge=edge(axis==="x"?"left":reverse?"bottom":"top"),afterEdge=opposite[beforeEdge];
  const previous=at(beforeEdge),following=at(afterEdge);
  const before=hasParent&&available(previous)?previous:undefined;
  const after=hasParent&&available(following)?following:undefined;
  const clear=(area:ScreenArea)=>(!before||!overlapsArea(area,before))&&(!after||!overlapsArea(area,after))&&available(area);
  // Reflow, alternating ribs and chronological sorting can move an inserted
  // sibling across the current row. Name its logical position in these cases.
  const orderLabel=parentScope.layout==="timeline"&&depth===1?"undated":
    parentScope.layout==="timeline"||parentScope.layout==="grid"||parentScope.layout==="fishbone"&&depth===1?"outline":undefined;
  const peers={"sibling-before":before,sibling:after,beforeEdge,afterEdge,orderLabel} as const;
  if(scope.layout==="balanced"&&row.topic.id===scope.rootId){
    const left=at(edge("left")),right=at(edge("right"));
    const addLeft=clear(left),addRight=clear(right);
    if(addLeft||addRight)return {...peers,directed:true,child:addRight?right:undefined,"child-left":addLeft?left:undefined};
  }
  const cross:readonly Edge[]=branch==="left"||branch==="right"?["top","bottom"]:["left","right"];
  const child=[branch,opposite[branch],...cross].map(at).find(clear);
  return {...peers,child,directed:false,"child-left":undefined};
}

export function placeTopicQuickAdd(button:HTMLButtonElement,area?:ScreenArea){
  if(area){
    button.style.left=area.left+"px";button.style.top=area.top+"px";
    button.style.width=button.style.height=size+"px";
  }
  button.hidden=!area;
}
