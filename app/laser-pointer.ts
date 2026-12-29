import type {Camera,Rect} from "../core/geometry.ts";
import {LaserTail,type LaserSample} from "../features/laser-trail.ts";
import {printInkPath} from "../renderers/print-ink.ts";
import {motionAllowed} from "./motion-preference.ts";

const svg="http://www.w3.org/2000/svg";
type Stroke={tail:LaserTail;path:SVGPathElement;released?:number};

/** A single temporary SVG, independent of canvas repaints and document history. */
export class LaserPointer {
  private readonly layer=document.createElementNS(svg,"svg");
  private readonly viewport:HTMLElement;
  private readonly strokes=new Set<Stroke>();
  private active?:Stroke;
  private frame?:number;
  private camera?:Camera;
  private bounds:Rect={min:{x:0,y:0},max:{x:0,y:0}};

  constructor(viewport:HTMLElement){
    this.viewport=viewport;
    this.layer.id="ink-laser-trail";
    this.layer.setAttribute("aria-hidden","true");
  }

  clear(){
    if(this.frame!==undefined)cancelAnimationFrame(this.frame);
    this.frame=undefined;
    this.active=undefined;
    this.strokes.clear();
    this.layer.replaceChildren();
    this.layer.remove();
  }

  sync(camera:Camera,width:number,height:number){
    if(this.camera===camera&&this.bounds.max.x===width&&this.bounds.max.y===height)return;
    this.camera=camera;
    this.bounds={min:{x:0,y:0},max:{x:width,y:height}};
    if(this.strokes.size)this.paint();
  }

  move(samples:readonly LaserSample[]){
    if(!this.active){
      const path=document.createElementNS(svg,"path");
      this.active={path,tail:new LaserTail()};
      this.strokes.add(this.active);
      this.layer.append(path);
      if(!this.layer.parentNode)this.viewport.append(this.layer);
    }
    this.active.tail.append(samples,performance.now());
    this.schedule();
  }

  end(){
    if(!this.active)return;
    if(!motionAllowed())return this.cancel();
    this.active.released=performance.now();
    this.active=undefined;
    this.schedule();
  }

  clearReleased(){
    if(!this.active){this.clear();return;}
    for(const stroke of this.strokes)if(stroke!==this.active){
      stroke.path.remove();
      this.strokes.delete(stroke);
    }
  }

  cancel(){
    if(!this.active)return;
    this.active.path.remove();
    this.strokes.delete(this.active);
    this.active=undefined;
    if(!this.strokes.size)this.clear();
  }

  private schedule(){
    if(this.frame===undefined)this.frame=requestAnimationFrame(()=>{
      this.frame=undefined;
      this.paint();
    });
  }

  private paint(){
    if(!this.camera)return;
    const now=performance.now();
    for(const stroke of this.strokes){
      const {tail,path,released}=stroke,elapsed=released===undefined?0:now-released;
      const points=tail.frame(this.camera,elapsed);
      if(!points.length){
        path.remove();
        this.strokes.delete(stroke);
        continue;
      }
      const {d,width}=printInkPath(points,this.bounds);
      path.setAttribute("d",d);
      path.setAttribute("fill",width?"none":"currentColor");
      path.setAttribute("stroke",width?"currentColor":"none");
      if(width)path.setAttribute("stroke-width",String(width));
      if(released!==undefined)this.schedule();
    }
    if(!this.strokes.size)this.layer.remove();
  }
}
