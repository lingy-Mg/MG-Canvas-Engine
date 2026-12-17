import type {Box,Point,Rect} from "./geometry.ts";
import {boxBounds} from "./geometry.ts";

export type Similarity=Readonly<{scale:number;rotation:number}>;
export function center(box:Box):Point{
  return {x:box.at.x+box.width/2,y:box.at.y+box.height/2};
}
/** A single uniform transform for layout geometry, handles and hit testing.
 * Keep the matrix continuous until a document field needs grid rounding. */
export function similarity(origin:Point,rotation=0,scale=1,pivot:Point={x:0,y:0}){
  const quarter=Math.round(rotation/(Math.PI/2)),index=(quarter%4+4)%4;
  const exact=Math.abs(rotation-quarter*Math.PI/2)<1e-12;
  const c=(exact?[1,0,-1,0][index]:Math.cos(rotation))*scale;
  const s=(exact?[0,1,0,-1][index]:Math.sin(rotation))*scale;
  const inverse=1/(scale*scale);
  const vector=(v:Point):Point=>({x:c*v.x-s*v.y,y:s*v.x+c*v.y});
  const point=(p:Point):Point=>{
    const x=p.x-pivot.x,y=p.y-pivot.y;
    return {x:origin.x+x*c-y*s,y:origin.y+x*s+y*c};
  };
  const local=(p:Point):Point=>{
    const x=p.x-origin.x,y=p.y-origin.y;
    return {x:pivot.x+(x*c+y*s)*inverse,y:pivot.y+(y*c-x*s)*inverse};
  };
  const box=(b:Box):Box=>{
    const p=point(center(b)),width=b.width*scale,height=b.height*scale;
    return {at:{x:p.x-width/2,y:p.y-height/2},width,height,rotation:b.rotation+rotation};
  };
  const bounds=(r:Rect,back=false):Rect=>{
    const p=(back?local:point)({x:(r.min.x+r.max.x)/2,y:(r.min.y+r.max.y)/2});
    const width=(r.max.x-r.min.x)*(back?1/scale:scale),height=(r.max.y-r.min.y)*(back?1/scale:scale);
    return boxBounds({at:{x:p.x-width/2,y:p.y-height/2},width,height,rotation:back?-rotation:rotation});
  };
  const translation=point({x:0,y:0});
  return {point,vector,box,local,bounds,scale,rotation,
    matrix:[c,s,-s,c,translation.x,translation.y] as const};

}

/** Rotate a child drawn in the unrotated coordinates of a parent box. */
export function orientChild(parent:Box,child:Box):Box{
  if(!parent.rotation)return child;
  const p=center(parent);
  return similarity(p,parent.rotation,1,p).box(child);
}
