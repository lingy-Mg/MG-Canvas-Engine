import {DEFAULT_SHAPE_STROKE,isCard,isGantt,type BoardDocument,type BoardObject,type Id} from "../core/document.ts";
import {gridPoint,type Point} from "../core/geometry.ts";
import {similarity} from "../core/similarity.ts";
import {pathFrame} from "../core/path-transform.ts";
import {fittedCard,minimumCardWidth} from "../features/card-content.ts";
import {resolveFlowEndpoint} from "../features/flow-ports.ts";
import {textFrame} from "../features/plain-text.ts";
import {planTextStyle} from "../features/standalone.ts";
import {projectGeometry,groupBounds} from "../scene/board.ts";
import {stepGridAxis,type CanvasGrid} from "../scene/canvas-grid.ts";
import {planBoardMove} from "../scene/section-move.ts";
import {GroupGeometry} from "./group-transform.ts";
import {planImageTransform} from "./image-properties.ts";
import {resizable,resizeObject} from "./resize.ts";
import {planShapeTransform} from "./shape-properties.ts";
import {moveObjects,objectOrigin} from "./transform.ts";

export type GeometryAxis="x"|"y"|"width"|"height"|"rotation";
export type InspectorGeometry=Point&Readonly<{
  width?:number;height?:number;rotation?:number;uniform?:boolean;reference?:string;bound?:boolean;
}>;
const degrees=(angle:number)=>Number((angle*180/Math.PI).toFixed(4));

/** Numeric nudges follow the visible grid. Explicit typed values stay exact. */
export function stepInspectorGeometry(frame:InspectorGeometry,axis:GeometryAxis,steps:number,grid?:CanvasGrid){
  const current=frame[axis];
  if(current===undefined)return;
  if(axis==="rotation")return Number((current+steps).toFixed(4));
  if(axis==="x"||axis==="y")return stepGridAxis(frame,axis,steps,grid);
  const direction=axis==="width"?"x":"y";
  // Like dragging a side, snap the moving edge, leaving the origin alone.
  // Rotated boxes have local dimensions instead of axis-aligned edges.
  const fixed=frame.rotation?0:frame[direction];
  const edge={...frame,[direction]:fixed+current};
  return stepGridAxis(edge,direction,steps,grid,{min:fixed+1,max:fixed+1_000_000})-fixed;
}

/** Boxes use their stored top left, paths and strokes their editing origin.
 * A mixed selection has one world frame, independent of layer order. */
export function inspectorGeometry(doc:BoardDocument,ids:readonly Id[]):InspectorGeometry|undefined{
  if(!ids.length)return;
  const item=doc.objects[ids[0]];
  if(ids.length>1||item.kind==="ink"){
    // A bound connector follows its owner. Its remote end cannot define the movable frame.
    const moving=ids.filter(id=>{
      const o=doc.objects[id];
      return o.kind!=="connector"||o.from.kind==="free"&&o.to.kind==="free";
    });
    if(!moving.length)return;
    const frame=groupBounds(projectGeometry(doc,undefined,moving));
    if(!frame)return;
    const origin=ids.length===1&&item.kind==="ink"?item.at:gridPoint(frame.min);
    const width=Math.round(frame.max.x-frame.min.x),height=Math.round(frame.max.y-frame.min.y);
    if(!width||!height||moving.some(id=>doc.objects[id].kind==="section"))return origin;
    return {...origin,width,height,uniform:true};
  }
  if(item.kind==="connector"){
    if(item.from.kind==="free")return {...item.from.point,reference:"起点"};
    if(item.to.kind==="free")return {...item.to.point,reference:"终点"};
    const start=resolveFlowEndpoint(doc,item.from);
    return start&&{...gridPoint(start),reference:"起点 · 跟随绑定",bound:true};
  }
  if(item.kind==="mindmap")return {...item.origin,reference:"中心主题"};
  if(item.kind==="path"){
    const frame=pathFrame(item);
    return {...item.at,width:Math.round(frame.width),height:Math.round(frame.height),
      rotation:degrees(frame.rotation),uniform:true};
  }
  if(item.kind!=="text"&&!resizable(item))return objectOrigin(item);
  const box=item.kind==="text"?textFrame(item):item;
  return {...box.at,width:box.width,height:box.height,
    rotation:item.kind==="shape"&&!isGantt(item)||item.kind==="image"||item.kind==="text"?degrees(item.rotation):undefined};
}

const putGeometry=(o?:BoardObject)=>o&&new Map([[o.id,o]]);
function resizeSelection(doc:BoardDocument,item:Extract<BoardObject,{width:number}>,axis:"width"|"height",value:number,frame:InspectorGeometry,lockRatio:boolean,hidden?:ReadonlySet<Id>){
  const other=axis==="width"?"height":"width";
  const size={width:frame.width!,height:frame.height!,[axis]:value};
  if(lockRatio)size[other]=Math.max(1,Math.round(value*frame[other]!/frame[axis]!));
  if(size[other]>1_000_000)return;
  if(item.kind==="text")return putGeometry(planTextStyle(item,{...item,...size,
    heightMode:axis==="height"||lockRatio?"fixed":item.heightMode}));
  if(item.kind==="shape"){
    if(isCard(item)){
      if(size.width<minimumCardWidth(item.content.kind)||size.height<48)return;
      const fitted=fittedCard({...item,...size});
      if((axis==="height"||lockRatio)&&fitted.height>size.height)return;
      size.height=fitted.height;
    }
    return planShapeTransform(doc,item,{...item.at,...size},hidden);
  }
  if(!resizable(item))return;
  const x=size.width-item.width,y=size.height-item.height,c=Math.cos(item.rotation),s=Math.sin(item.rotation);
  const next=resizeObject(item,"se",{x:x*c-y*s,y:x*s+y*c},false);
  if(!next||!("width" in next)||next.width!==size.width||next.height!==size.height)return;
  return putGeometry({...next,at:item.at});
}

function moveSelection(doc:BoardDocument,ids:readonly Id[],axis:"x"|"y",value:number,frame:InspectorGeometry,item?:BoardObject,hidden?:ReadonlySet<Id>){
  if(item?.kind==="connector"&&(item.from.kind==="anchor"||item.to.kind==="anchor")){
    const side=item.from.kind==="free"?"from":"to",end=item[side];
    if(end.kind!=="free")return;
    return putGeometry({...item,[side]:{...end,point:{...end.point,[axis]:value}}});
  }
  const delta={x:0,y:0,[axis]:value-frame[axis]};
  return moveObjects(planBoardMove(doc,ids,hidden),delta);
}

/** Resolve edits from the start of the field gesture, as for a drag. Never move
 * an anchored endpoint off its owner or resize a section's contents. */
export function planInspectorGeometry(doc:BoardDocument,ids:readonly Id[],axis:GeometryAxis,value:number,
    hidden?:ReadonlySet<Id>,lockRatio=false,frame=inspectorGeometry(doc,ids)):ReadonlyMap<Id,BoardObject>|undefined{
  if(!frame||frame.bound||frame[axis]===undefined||!Number.isFinite(value)||axis!=="rotation"&&!Number.isSafeInteger(value))return;
  if(frame[axis]===value)return new Map();
  const item=ids.length===1?doc.objects[ids[0]]:undefined;
  if(axis==="x"||axis==="y")return moveSelection(doc,ids,axis,value,frame,item,hidden);
  if(axis!=="rotation"&&(value<1||value>1_000_000))return;
  if(frame.uniform){
    const rotation=axis==="rotation"?(value-frame.rotation!)*Math.PI/180:0;
    const scale=axis==="rotation"?1:value/frame[axis]!;
    const pivot=item?.kind==="path"?pathFrame(item).center:{x:frame.x,y:frame.y};
    const group=new GroupGeometry(doc,ids);
    if(scale<group.min||scale>group.max)return;
    return group.apply(similarity(pivot,rotation,scale,pivot));
  }
  if(!item||!("width" in item))return;
  const rotation=value*Math.PI/180;
  if(item.kind==="image")return planImageTransform(doc,item,axis==="rotation"?
    {...item.at,imageRotation:rotation}:{...item.at,[axis]:value,ratioDriver:axis});
  if(axis==="rotation"){
    if(item.kind==="shape")return planShapeTransform(doc,item,{...item.at,
      shapeStyle:{rotation,strokeWidth:item.strokeWidth??DEFAULT_SHAPE_STROKE}},hidden);
    if(item.kind==="text")return putGeometry(planTextStyle(item,{...item,rotation}));
    return;
  }
  return resizeSelection(doc,item,axis,value,frame,lockRatio,hidden);
}
