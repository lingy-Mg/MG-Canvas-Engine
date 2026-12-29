import type {Id} from "../core/document.ts";
import type {Point,Rect} from "../core/geometry.ts";

export const objectGap=12;
export type Footprint=Rect&{outline?:readonly Point[];stroke?:number};
export type Obstacle={id:Id;parts:readonly Footprint[];fixed:boolean};
export type Neighbors=(area:Rect)=>Iterable<Obstacle>|undefined;
export const shiftedBounds=(r:Rect,d:Point,pad=0):Rect=>({
  min:{x:r.min.x+d.x-pad,y:r.min.y+d.y-pad},max:{x:r.max.x+d.x+pad,y:r.max.y+d.y+pad}
});
const zero={x:0,y:0};
const axes=["x","y"] as const;
type Axis=typeof axes[number];
type Direction={axis:Axis;sign:number};
type Body=Obstacle&{offset:Point;direction?:Direction};

function separated(points:readonly Point[],a:Footprint,b:Footprint,d:Point,gap:number){
  for(let i=0;i<points.length;i++){
    const p=points[i],q=points[(i+1)%points.length],x=q.y-p.y,y=p.x-q.x;
    if(!x||!y)continue; // World axes were checked by the broad phase.
    const interval=(box:Footprint)=>{
      if(!box.outline){
        return [x*(x>0?box.min:box.max).x+y*(y>0?box.min:box.max).y,
          x*(x>0?box.max:box.min).x+y*(y>0?box.max:box.min).y];
      }
      let lo=Infinity,hi=-Infinity;
      for(const v of box.outline){const n=v.x*x+v.y*y;lo=Math.min(lo,n);hi=Math.max(hi,n);}
      return [lo,hi];
    };
    const [l,r]=interval(a),[u,v]=interval(b),t=x*d.x+y*d.y;
    const margin=(gap+(a.stroke??0)+(b.stroke??0))*Math.hypot(x,y);
    if(l+t>=v+margin||u>=r+t+margin)return true;
  }
  return false;
}
export function touches(a:Footprint,da:Point,b:Footprint,db:Point,gap=objectGap){
  for(const k of axes){
    const d=da[k]-db[k];
    if(a.min[k]+d>=b.max[k]+gap||b.min[k]>=a.max[k]+d+gap)return false;
  }
  if(!a.outline&&!b.outline)return true;
  const d={x:da.x-db.x,y:da.y-db.y};
  return !(a.outline&&separated(a.outline,a,b,d,gap)||b.outline&&separated(b.outline,a,b,d,gap));
}

function sweptDirection(box:Footprint,part:Footprint,offset:Point,across:Axis,travel:Point):Direction|undefined{
  const otherAxis=across==="x"?"y":"x",sign=Math.sign(travel[across]);
  if(part.min[otherAxis]+offset[otherAxis]>=box.max[otherAxis]+objectGap||
    part.max[otherAxis]+offset[otherAxis]<=box.min[otherAxis]-objectGap)return;
  const lo=part.min[across]+offset[across],hi=part.max[across]+offset[across];
  if(sign>0?lo<box.max[across]-travel[across]||hi>box.min[across]:
    hi>box.min[across]-travel[across]||lo<box.max[across])return;
  return {axis:across,sign};
}

function contactDirection(box:Footprint,part:Footprint,offset:Point,travel:Point):Direction{
  const amount=(k:Axis)=>Math.min(box.max[k]-part.min[k]-offset[k],part.max[k]+offset[k]-box.min[k]);
  const axis=Math.abs(travel.x)>Math.abs(travel.y)&&amount("y")>objectGap?"x":
    Math.abs(travel.y)>Math.abs(travel.x)&&amount("x")>objectGap?"y":amount("x")<=amount("y")?"x":"y";
  const before=box.min[axis]+box.max[axis]-2*travel[axis];
  const sign=Math.sign(part.min[axis]+part.max[axis]-before)||Math.sign(travel[axis])||1;
  return {axis,sign};
}

/** Propagate only unmet separation along a contact chain. Bodies in the
 * initial batch share the user's transform and never push each other. */
export function pushApart(roots:readonly Obstacle[],near:Neighbors,travel:Point,relocate:(body:Obstacle,offset:Point)=>void,
  sweep=false,maxWork=8192):Map<Id,Point>|"blocked"|"dense"{
  const fixed=new Set(roots.map(r=>r.id));
  const moved=new Map<Id,Body>(),pending=new Set<Body>();
  const queue:Body[]=roots.map(r=>({...r,offset:zero}));
  let work=0;
  for(let i=0;i<queue.length;i++){
    const a=queue[i];
    pending.delete(a);
    for(const box of a.parts){
      // A fast axis-aligned drag can cross a whole row between events. Keep
      // the crossed bodies on the leading side until the user leaves the row.
      const axis=sweep&&i<roots.length?(!travel.y?"x":!travel.x?"y":undefined):undefined;
      let path=shiftedBounds(box,a.offset,objectGap);
      const across=axis&&Math.abs(travel[axis])>box.max[axis]-box.min[axis]?axis:undefined;
      if(across){
        const edge=travel[across]>0?"min":"max";
        path={...path,[edge]:{...path[edge],[across]:path[edge][across]-travel[across]}};
      }
      const around=near(path);
      if(!around)return "dense";
      for(const other of around){
        if(other.id===a.id||i<roots.length&&fixed.has(other.id))continue;
        const b=moved.get(other.id)??{...other,offset:zero};
        for(const part of b.parts){
          if(++work>maxWork)return "dense";
          let direction=a.direction;
          if(!touches(box,a.offset,part,b.offset)){
            if(!across)continue;
            direction=sweptDirection(box,part,b.offset,across,travel);
            if(!direction)continue;
          }
          if(other.fixed||fixed.has(other.id))return "blocked";
          direction??=contactDirection(box,part,b.offset,travel);
          const {axis,sign}=direction;
          const distance=sign>0?Math.ceil(box.max[axis]+a.offset[axis]+objectGap-part.min[axis]):
            Math.floor(box.min[axis]+a.offset[axis]-objectGap-part.max[axis]);
          if(!Number.isSafeInteger(distance))return "blocked";
          if(b.direction?.axis===axis&&b.direction.sign!==sign)return "blocked";
          b.direction=direction;
          b.offset={...b.offset,[axis]:distance};
          moved.set(b.id,b);
          relocate(b,b.offset);
          if(!pending.has(b)){queue.push(b);pending.add(b);}
        }
      }
    }
  }
  return new Map(Array.from(moved,([id,b])=>[id,b.offset]));
}
