import {worldToScreen,type Camera,type Point} from "../core/geometry.ts";
import {LaserTail,type LaserSegment} from "../features/laser-trail.ts";

const svg="http://www.w3.org/2000/svg";
const lifetime=1600;

/** This transient SVG never enters the scene or the history. The last path
 * stays still after release, without a running timer or canvas redraw. */
export class LaserPointer {
  private readonly layer=document.createElementNS(svg,"svg");
  private readonly group=document.createElementNS(svg,"g");
  private readonly held=document.createElementNS(svg,"path");
  private readonly viewport:HTMLElement;
  private tail=new LaserTail();
  private origin?:Point;
  private batch?:{path:SVGPathElement;time:number};
  private camera?:Camera;
  constructor(viewport:HTMLElement){
    this.viewport=viewport;
    this.layer.id="ink-laser-trail";this.layer.setAttribute("aria-hidden","true");
    this.held.setAttribute("data-held","");
    this.layer.append(this.group);this.group.append(this.held);
  }
  clear(){
    if(!this.origin)return;
    this.layer.remove();
    this.group.replaceChildren(this.held);this.held.removeAttribute("d");
    this.origin=this.camera=this.batch=undefined;
    this.tail=new LaserTail();
  }
  sync(camera:Camera){
    if(!this.origin||this.camera===camera)return;
    const at=worldToScreen(this.origin,camera);
    this.group.setAttribute("transform",`translate(${at.x} ${at.y}) scale(${camera.zoom})`);
    this.camera=camera;
  }
  private trace(segments:readonly LaserSegment[]){
    const origin=this.origin!;
    const xy=(p:Point)=>(p.x-origin.x)+" "+(p.y-origin.y);
    let d="",last:Point|undefined;
    for(const {from,to} of segments){
      if(last?.x!==from.x||last.y!==from.y)d+="M"+xy(from);
      d+="L"+xy(to);last=to;
    }
    return d;
  }
  move(points:readonly Point[],camera:Camera){
    if(!this.origin){
      this.origin=points[0];
      this.viewport.append(this.layer);
    }
    this.sync(camera);
    const fading=this.tail.append(points,camera.zoom);
    this.held.setAttribute("d",this.trace(this.tail.held));
    if(!fading.length)return;
    const time=performance.now();
    // Group adjacent updates so a 240 Hz pen never creates hundreds of
    // independently animated nodes. Idle time can't consume the held part.
    if(!this.batch||time-this.batch.time>=36){
      const path=document.createElementNS(svg,"path");
      this.group.insertBefore(path,this.held);
      const fade=path.animate([{opacity:1},{opacity:0}],{duration:lifetime,easing:"ease-out",fill:"forwards"});
      fade.onfinish=()=>path.remove();
      this.batch={path,time};
    }
    const {path}=this.batch;
    path.setAttribute("d",(path.getAttribute("d")??"")+this.trace(fading));
  }
}
