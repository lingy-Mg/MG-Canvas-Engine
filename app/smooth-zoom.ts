import {zoomAt,type Camera,type Point} from "../core/geometry.ts";

/** Queue input against the destination. Only the editor's display frame advances the camera. */
export class SmoothZoom {
  private flight?:{target:Camera;start:number;last:number;displayed:Camera};

  get active(){return !!this.flight;}
  cancel(){this.flight=undefined;}
  finish(current:Camera){
    const target=this.flight?.displayed===current?this.flight.target:current;
    this.cancel();
    return target;
  }

  push(current:Camera,point:Point,factor:number,now:number,reset=false){
    const previous=this.flight?.displayed===current?this.flight:undefined;
    const base=previous?.target??current;
    const target=zoomAt(base,point,reset?1:base.zoom*factor);
    if(target===base){this.flight=previous;return;}
    if(target.zoom===current.zoom&&target.offset.x===current.offset.x&&target.offset.y===current.offset.y){
      this.cancel();return;
    }
    // Start from the last displayed sample even when input always arrives just before rAF.
    const start=previous?.last??now;
    this.flight={target,start,last:start,displayed:current};
  }

  step(current:Camera,now:number):Camera{
    const flight=this.flight;
    // A fit, another view command or collaborative navigation has taken over.
    if(!flight||flight.displayed!==current){this.cancel();return current;}
    const {displayed:from,target,start,last}=flight;
    const t=Math.max(0,(now-last)/(start+140-last));
    if(t>=1){this.cancel();return target;}
    if(!t)return current;
    const eased=1-(1-t)**3;
    const zoom=from.zoom*(target.zoom/from.zoom)**eased;
    // Interpolating offsets in proportion to scale keeps a fixed pointer over the same world point.
    const u=Math.abs(target.zoom-from.zoom)<1e-10?eased:(zoom-from.zoom)/(target.zoom-from.zoom);
    flight.last=now;
    flight.displayed={zoom,offset:{x:from.offset.x+(target.offset.x-from.offset.x)*u,
      y:from.offset.y+(target.offset.y-from.offset.y)*u}};
    return flight.displayed;
  }
}
