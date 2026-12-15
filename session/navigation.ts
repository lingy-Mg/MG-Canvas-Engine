import type {Point} from "../core/geometry.ts";

// The stationary contact and the moving contact are local CSS positions.
// Rebase every sample so reversing at a zoom limit responds immediately.
export function pinchDelta(from:Point,to:Point,other:Point){
  const mid=(p:Point)=>({x:(p.x+other.x)/2,y:(p.y+other.y)/2});
  const distance=(p:Point)=>Math.hypot(p.x-other.x,p.y-other.y);
  const before=distance(from),after=distance(to);
  return {previous:mid(from),next:mid(to),scale:before>2&&after>2?after/before:1};
}

export function wheelZoomFactor(deltaY:number){
  return Math.exp(Math.max(-1,Math.min(1,-deltaY*.003)));
}
