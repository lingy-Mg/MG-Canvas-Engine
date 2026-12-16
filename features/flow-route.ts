import type {Connector,Endpoint,PortAnchor} from "../core/document.ts";
import type {Point} from "../core/geometry.ts";
import {facingPortGap,portCurvePath} from "./flow-curve.ts";
import type {PortSurface} from "./flow-ports.ts";

const add=(a:Point,b:Point):Point=>({x:a.x+b.x,y:a.y+b.y});
const midpoint=(a:Point,b:Point):Point=>({x:(a.x+b.x)/2,y:(a.y+b.y)/2});
const same=(a:Point,b:Point):boolean=>a.x===b.x&&a.y===b.y;
const distance=(a:Point,b:Point)=>Math.hypot(a.x-b.x,a.y-b.y);

/** Sample display curves so drawing and hit testing share the same points. */
export function flowPath(from:Point,to:Point,routing:Connector["routing"],manual:readonly Point[]):readonly Point[]{
  if(routing==="straight")return [from,to];
  if(routing==="orthogonal"){
    const points=[from,...manual,to],out:Point[]=[from];
    for(let i=1;i<points.length;i++){
      const a=out[out.length-1],b=points[i];
      if(a.x!==b.x&&a.y!==b.y)out.push({x:b.x,y:a.y});
      if(!same(out[out.length-1],b))out.push(b);
    }
    return out;
  }
  const pins=manual.length ? [from,...manual,to] : [from,add(midpoint(from,to),{x:0,y:42}),to];
  const out:Point[]=[pins[0]];
  for(let i=0;i<pins.length-1;i++){
    const a=pins[Math.max(0,i-1)],b=pins[i],c=pins[i+1],d=pins[Math.min(pins.length-1,i+2)];
    const blend=(v:"x"|"y",t:number)=>{
      return .5*((2*b[v])+(-a[v]+c[v])*t+(2*a[v]-5*b[v]+4*c[v]-d[v])*t*t+(-a[v]+3*b[v]-3*c[v]+d[v])*t*t*t);
    };
    for(let n=1;n<=12;n++)out.push({x:blend("x",n/12),y:blend("y",n/12)});
  }
  return out;
}

// Use world units so zoom, preview and reopening all produce the same route.
const MAX_PORT_OFFSET=4;
const MAX_PORT_SLOPE=1/16;
function canStraightenPortRoute(points:readonly Point[],start?:Point,end?:Point):boolean{
  if(!start||!end||start.x!==-end.x||start.y!==-end.y)return false;
  const along=start.x?"x":"y",across=start.x?"y":"x";
  const from=points[0],to=points[points.length-1];
  const run=(to[along]-from[along])*start[along],rise=to[across]-from[across];
  if(run<=0||Math.abs(rise)>Math.min(MAX_PORT_OFFSET,run*MAX_PORT_SLOPE))return false;
  // A route that doubles back or leaves the strip between the ports needs its detour.
  const acrossSign=rise<0?-1:1;
  return points.every((p,i)=>i===0||((p[along]-points[i-1][along])*start[along]>=0&&
    (p[across]-points[i-1][across])*acrossSign>=0));
}

/** Preview, drawing and hit testing use the same route through the bound ports and pins. */
export function routedFlowPath(from:Point,to:Point,routing:Connector["routing"],manual:readonly Point[],
  fromEnd:Endpoint|undefined,toEnd:Endpoint|undefined,surface:(end:PortAnchor)=>PortSurface|undefined,
  settings:Readonly<{portCurve?:boolean;straightenSmallOffsets?:boolean}>):readonly Point[]{
  if(routing==="curve"&&settings.portCurve&&(fromEnd?.kind==="anchor"&&fromEnd.portId||toEnd?.kind==="anchor"&&toEnd.portId))
    return portCurvePath(from,to,manual,fromEnd,toEnd,surface);
  if(routing==="curve"&&settings.portCurve&&!manual.length){
    // Bend free curves perpendicular to the drag, including short vertical arrows.
    const scale=Math.min(.2,42/(distance(from,to)||1));
    const via=add(midpoint(from,to),{x:(from.y-to.y)*scale,y:(to.x-from.x)*scale});
    return flowPath(from,to,routing,[via]);
  }
  if(routing!=="orthogonal")return flowPath(from,to,routing,manual);
  const normal=(end:Endpoint|undefined):Point|undefined=>{
    if(end?.kind!=="anchor"||!end.portId)return;
    const dock=surface(end);
    if(!dock)return;
    const offset={east:0,south:1,west:2,north:3}[end.portId];
    const axis=((Math.round(dock.box.rotation/(Math.PI/2))+offset)%4+4)%4;
    return [{x:1,y:0},{x:0,y:1},{x:-1,y:0},{x:0,y:-1}][axis];
  };
  const start=normal(fromEnd),end=normal(toEnd);
  if(!start&&!end)return flowPath(from,to,routing,manual);
  const d=Math.min(18,Math.max(1,distance(from,to)*.2),manual.length?Infinity:facingPortGap(from,to,start,end)/2);
  const outside=(p:Point,n:Point|undefined)=>n?{x:p.x+n.x*d,y:p.y+n.y*d}:p;
  const a=outside(from,start),b=outside(to,end);
  const unique=(points:readonly Point[])=>points.filter((p,i)=>i===0||!same(points[i-1],p));
  const via=(pins:readonly Point[])=>unique([from,...flowPath(a,b,routing,pins),to]);
  if(manual.length)return via(manual);
  const mx=(a.x+b.x)/2,my=(a.y+b.y)/2;
  const span=Math.max(22,d*2);
  const candidates:readonly (readonly Point[])[]=[[],[{x:a.x,y:b.y}],[{x:mx,y:a.y},{x:mx,y:b.y}],
    [{x:a.x,y:my},{x:b.x,y:my}],...[-1,1].flatMap(sign=>{
      const y=(sign<0?Math.min(a.y,b.y):Math.max(a.y,b.y))+sign*span;
      const x=(sign<0?Math.min(a.x,b.x):Math.max(a.x,b.x))+sign*span;
      return [[{x:a.x,y},{x:b.x,y}],[{x,y:a.y},{x,y:b.y}]];
    })];
  let best:readonly Point[]|undefined,cost=Infinity;
  for(const pins of candidates){
    const points=via(pins);let length=0,bends=0,reversals=0;
    for(let i=1;i<points.length;i++){
      const p=points[i-1],q=points[i];length+=distance(p,q);
      if(i<2)continue;
      const r=points[i-2],u={x:p.x-r.x,y:p.y-r.y},v={x:q.x-p.x,y:q.y-p.y};
      if(u.x*v.x+u.y*v.y<0)reversals++;
      if(u.x*v.y-u.y*v.x!==0)bends++;
    }
    const score=length+4*bends+reversals*1e6;
    if(score<cost){cost=score;best=points;}
  }
  const route=best??via([]);
  return settings.straightenSmallOffsets!==false&&canStraightenPortRoute(route,start,end)?[from,to]:route;
}
