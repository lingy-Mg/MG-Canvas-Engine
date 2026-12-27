import {similarity} from "../core/similarity.ts";
import type {Similarity} from "../core/similarity.ts";
import type {Point,Rect} from "../core/geometry.ts";
import {mapSegment} from "../core/path-geometry.ts";
import type {DrawGroup,Primitive} from "./board.ts";

const shift=(p:Point,o:Point):Point=>({x:p.x+o.x,y:p.y+o.y});
type Origin=Point&{transform?:ReturnType<typeof similarity>};
export const localPoint=(p:Point,o:Origin):Point=>o.transform?o.transform.local(p):{x:p.x-o.x,y:p.y-o.y};
export const localRect=(r:Rect,o:Origin):Rect=>o.transform?o.transform.bounds(r,true):{min:localPoint(r.min,o),max:localPoint(r.max,o)};
type Placement={local:DrawGroup;origin:Origin;worldItem:(item:Primitive)=>Primitive};
const placements=new WeakMap<DrawGroup,Placement>();
export const topicPlacement=(group:DrawGroup)=>placements.get(group);

/** A map's layout and paint index live in local coordinates. Only requested primitives need world coordinates. */
export function placeTopics(local:DrawGroup,offset:Point,pose?:Similarity,pivot?:Point):DrawGroup{
  if(!offset.x&&!offset.y&&!pose)return local;
  const transform=pose?similarity(offset,pose.rotation,pose.scale,pivot):undefined;
  const origin:Origin=transform?{...offset,transform}:offset;
  const move=(point:Point)=>transform?transform.point(point):shift(point,origin);
  const box=(b:import("../core/geometry.ts").Box)=>transform?transform.box(b):{...b,at:shift(b.at,origin)};
  const scale=pose?.scale??1;
  const translated=new WeakMap<Primitive,Primitive>();
  function worldItem(item:Primitive):Primitive{
    const prior=translated.get(item);if(prior)return prior;
    let next:Primitive;
    switch(item.kind){
      case "box":next={...item,box:box(item.box),radius:item.radius*scale,
        ...(item.strokeWidth!==undefined?{strokeWidth:item.strokeWidth*scale}:{})};break;
      case "nodeLabel":case "textBlock":next={...item,box:box(item.box),fontSize:item.fontSize*scale};break;
      case "image":case "tableGrid":next={...item,box:box(item.box)};break;
      case "text":next={...item,at:move(item.at),size:item.size*scale};break;
      case "path":{
        next={...item,width:item.width*scale,points:item.points.map(move),
          ...(item.segments?{segments:item.segments.map(segment=>mapSegment(segment,move))}:{})};
        break;
      }
      default:throw new Error("Unexpected mind map primitive");
    }
    translated.set(item,next);return next;
  }
  let items:DrawGroup["items"]|undefined,picks:DrawGroup["picks"]|undefined;
  const group:DrawGroup={id:local.id,drawing:local.drawing,topicCount:local.topicCount,
    ...(local.calendar?{calendar:local.calendar}:{}),
    ...(local.gantt?{gantt:local.gantt}:{}),
    ...(local.table?{table:local.table}:{}),
    bounds:transform?transform.bounds(local.bounds):{min:shift(local.bounds.min,origin),max:shift(local.bounds.max,origin)},
    ...(local.filePreview?{filePreview:box(local.filePreview)}:{}),
    get items(){return items??=local.items.map(worldItem);},
    get picks(){return picks??=local.picks.map(p=>{
      if(!("box" in p))throw new Error("Unexpected mind map pick");
      return {...p,box:box(p.box)};
    });}
  };
  placements.set(group,{local,origin,worldItem});return group;
}
