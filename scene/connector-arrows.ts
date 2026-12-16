import type {Connector} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";

type Head=readonly Point[];
export type ConnectorArrows=Readonly<{shaft:readonly Point[];heads:readonly Head[]}>;

function arrowAt(points:readonly Point[],start:number,step:1|-1,length:number,width:number,shape:Connector["arrowhead"]){
  const tip=points[start];
  let base=tip,next=start+step,remaining=length;
  let direction:Point|undefined;
  // Curves are sampled polylines. Walk their end samples but stop at a sharp bend.
  while(next>=0&&next<points.length&&remaining>0){
    const a=points[next-step],b=points[next],dx=b.x-a.x,dy=b.y-a.y;
    const distance=Math.hypot(dx,dy);
    if(distance===0){next+=step;continue;}
    if(direction&&dx*direction.x+dy*direction.y<distance*Math.SQRT1_2){
      // Keep the corner in the shaft so a short last leg stays perpendicular.
      next-=step;
      break;
    }
    direction??={x:dx/distance,y:dy/distance};
    if(remaining<=distance){
      base={x:a.x+dx*remaining/distance,y:a.y+dy*remaining/distance};
      break;
    }
    base=b;remaining-=distance;next+=step;
  }
  const depth=Math.hypot(tip.x-base.x,tip.y-base.y);
  if(!depth)return;
  const ux=(tip.x-base.x)/depth,uy=(tip.y-base.y)/depth;
  const halfWidth=Math.max(depth*.44,width*.8);
  // All end shapes have their tip at the actual port. The shaft ends just inside
  // the fill, including the notch of a concave head, at any zoom level.
  const at=(back:number,side=0)=>({x:tip.x-ux*back-uy*side,y:tip.y-uy*back+ux*side});
  const left=at(depth,halfWidth),right=at(depth,-halfWidth);
  let head:Head,join=depth;
  if(shape==="diamond"){
    head=[tip,at(depth/2,halfWidth*.8),base,at(depth/2,-halfWidth*.8)];
    join-=Math.min(depth*.4,width*depth/(3.2*halfWidth));
  }else if(shape==="open"){
    const arm=Math.min(halfWidth*.65,Math.max(width,depth*.14));
    join=depth*arm/halfWidth;
    head=[tip,left,at(depth,halfWidth-arm),at(join),at(depth,arm-halfWidth),right];
  }else if(shape==="stealth"){
    join=depth*.69;
    head=[tip,left,at(join),right];
  }else head=[tip,left,right];
  return {head,join:at(join-Math.min(width*.25,join*.1)),next};
}

/** Keep the route and its bound ports intact while deriving the painted shaft and heads. */
export function connectorArrows(points:readonly Point[],width:number,arrow:Connector["arrow"],shape?:Connector["arrowhead"]):ConnectorArrows|undefined{
  if(arrow==="none"||points.length<2)return;
  let total=0;
  for(let i=1;i<points.length;i++)total+=Math.hypot(points[i].x-points[i-1].x,points[i].y-points[i-1].y);
  const available=total*(arrow==="both" ? .45 : .9);
  const length=Math.min(Math.max(9,5+2.5*width)*(shape==="diamond"?1.18:1),available);
  const start=arrow!=="end"?arrowAt(points,0,1,length,width,shape):undefined;
  const end=arrow!=="start"?arrowAt(points,points.length-1,-1,length,width,shape):undefined;
  if(!start&&!end)return;
  const shaft=points.slice(start?.next??0,end?end.next+1:points.length);
  const heads:Head[]=[];
  if(start){shaft.unshift(start.join);heads.push(start.head);}
  if(end){shaft.push(end.join);heads.push(end.head);}
  return {shaft,heads};
}
