import {screenToWorld,ZOOM} from "../../core/geometry.ts";
import type {Camera,Rect} from "../../core/geometry.ts";
import type {WorkspaceTheme} from "../../platform/theme.ts";
import type {Scene} from "../../scene/board.ts";
import {compactSection} from "../../scene/section-layout.ts";
import {CanvasView} from "./canvas.ts";
import type {FileFrameLookup} from "./file-frame.ts";

type Capture={canvas:OffscreenCanvas;view:CanvasView;camera:Camera;width:number;height:number;ratio:number;theme:WorkspaceTheme;sections:Scene;viewportOnly?:boolean};
type CleanFrame={canvas:HTMLCanvasElement;camera:Camera;ratio:number};
type Paint=(context:CanvasRenderingContext2D)=>Scene;

function crop(source:Camera,camera:Camera,w:number,h:number,width:number,height:number,maxScale:number){
  const scale=camera.zoom/source.zoom;
  if(scale<.74||scale>maxScale)return;
  const x=source.offset.x-camera.offset.x/scale,y=source.offset.y-camera.offset.y/scale;
  // Reversing a wheel burst can return a few ulps beyond the original edge.
  const epsilon=1e-7;
  if(x< -epsilon||y< -epsilon||x+w/scale>width+epsilon||y+h/scale>height+epsilon)return;
  return {x,y,scale};
}

/** Limit temporary surfaces only. A high-DPI viewport must not disable caching altogether. */
export function rasterRatio(width:number,height:number,ratio:number,limit=6_000_000){
  return Math.min(ratio,Math.sqrt(limit/(width*height)),8192/width,8192/height);
}

/** Reproject a bounded, overscanned content bitmap while live overlays use current geometry. */
export class CameraRaster{
  private captures:Capture[]=[];
  private backgroundGrid=true;
  work:"none"|"reuse"|"extend"|"rebuild"="none";
  queriedGroups=0;
  private readonly mode:"camera"|"stationary"|"translation"|"foreground";
  private readonly fileFrame?:FileFrameLookup;
  constructor(mode:CameraRaster["mode"]="camera",fileFrame?:FileFrameLookup){this.mode=mode;this.fileFrame=fileFrame;}

  setBackgroundGrid(visible:boolean){
    if(this.backgroundGrid===visible)return;
    this.backgroundGrid=visible;
    this.clear();
  }

  clear(){
    for(const {canvas} of this.captures){canvas.width=0;canvas.height=0;}
    this.captures.length=0;
  }

  paint(camera:Camera,w:number,h:number,ratio:number,theme:WorkspaceTheme,query:(region:Rect)=>Scene,
    bitmap:(assetId:string,owner:string)=>CanvasImageSource|undefined,animatingZoom=false,clean?:CleanFrame):Paint|undefined{
    this.work="none";
    this.queriedGroups=0;
    if(typeof OffscreenCanvas==="undefined"||w<1||h<1)return;
    const margin=this.mode==="stationary"||this.mode==="foreground"?0:.18;
    const marginX=Math.ceil(w*margin),marginY=Math.ceil(h*margin),width=w+2*marginX,height=h+2*marginY;
    // Share ~12 megapixels between zoom levels. Smaller surfaces can retain
    // more levels on reversal without stretching low-DPI pixels any further.
    ratio=rasterRatio(width,height,ratio,this.mode==="camera"?4_000_000:6_000_000);
    const pixels=Math.ceil(width*ratio)*Math.ceil(height*ratio);
    const capacity=this.mode==="camera"?Math.max(3,Math.min(5,Math.floor(12_000_000/pixels))):2;
    const current=this.captures[0];
    if(current&&(current.width!==width||current.height!==height||current.ratio!==ratio||current.theme!==theme)){
      this.clear();
    }
    // On a reversal an earlier surface may already cover the requested area.
    // Denser captures allow a wider reuse interval during motion.
    const maxScale=animatingZoom?3.25:Math.max(1.6,Math.min(2.25,ratio*1.5));
    for(const content of this.captures){
      const region=crop(content.camera,camera,w,h,content.viewportOnly?w:width,content.viewportOnly?h:height,maxScale);
      if(!region)continue;
      const {x,y,scale}=region;
      if(scale!==1&&content.sections.some(group=>compactSection(group,camera.zoom)!==compactSection(group,content.camera.zoom)))continue;
      if(content!==current){
        this.captures.splice(this.captures.indexOf(content),1);
        this.captures.unshift(content);
      }
      this.work="reuse";
      return this.transfer(content,x,y,w,h,scale);
    }
    const previous=this.captures[0];
    const spare=this.captures.length===capacity?this.captures.pop():undefined;
    const canvas=spare?.canvas??new OffscreenCanvas(1,1);
    const transparent=this.mode==="translation"||this.mode==="foreground";
    const view=spare?.view??new CanvasView(canvas,{overviewDetail:true,motionPreview:true,cardPlaceholders:true,deferSectionTitles:true,
      backgroundGrid:!transparent&&this.backgroundGrid,transparentBackground:transparent,fileFrame:this.fileFrame});
    // An inward zoom can start from the last sharp, undecorated viewport.
    // Snapshot it once, then crop the original on every tick to avoid cumulative blur.
    const initial=clean&&crop(clean.camera,camera,w,h,w,h,maxScale);
    if(clean&&initial){
      view.size(w,h,ratio);
      const ctx=canvas.getContext("2d")!;
      ctx.setTransform(1,0,0,1,0,0);
      ctx.drawImage(clean.canvas,0,0,w*clean.ratio,h*clean.ratio,0,0,w*ratio,h*ratio);
      const capture={canvas,view,camera:clean.camera,width,height,ratio,theme,sections:[],viewportOnly:true};
      this.captures.unshift(capture);
      this.work="reuse";
      return this.transfer(capture,initial.x,initial.y,w,h,initial.scale);
    }
    const baseX=camera.offset.x+marginX,baseY=camera.offset.y+marginY;
    const shiftPixelsX=previous?Math.round((baseX-previous.camera.offset.x)*ratio):0;
    const shiftPixelsY=previous?Math.round((baseY-previous.camera.offset.y)*ratio):0;
    const reuse=previous&&!previous.viewportOnly&&camera.zoom===previous.camera.zoom&&
      Math.abs(shiftPixelsX)<width*ratio*.65&&Math.abs(shiftPixelsY)<height*ratio*.65;
    const shiftX=shiftPixelsX/ratio,shiftY=shiftPixelsY/ratio;
    let pose:Camera={zoom:camera.zoom,offset:reuse?
      {x:previous.camera.offset.x+shiftX,y:previous.camera.offset.y+shiftY}:{x:baseX,y:baseY}};
    let sections:Scene=[];
    view.size(width,height,ratio);view.setTheme(theme);
    const ctx=canvas.getContext("2d")!;
    // Align the cache to device pixels; the final crop retains the fractional camera position.
    if(reuse){
      this.work="extend";
      ctx.setTransform(1,0,0,1,0,0);
      if(transparent)ctx.clearRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(previous.canvas,shiftPixelsX,shiftPixelsY);
      let hasSections=previous.sections.length>0;
      const left=Math.max(0,shiftX),right=Math.min(width,width+shiftX);
      const top=Math.max(0,shiftY),bottom=Math.min(height,height+shiftY);
      for(const [x0,y0,x1,y1] of [[0,0,left,height],[right,0,width,height],[left,0,right,top],[left,bottom,right,height]]){
        if(x1<=x0||y1<=y0)continue;
        const damage={min:{x:x0,y:y0},max:{x:x1,y:y1}};
        const strip=this.groups(query,pose,damage);
        hasSections||=strip.some(group=>group.section);
        view.draw(strip,pose,[],undefined,bitmap,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,{damage});
      }
      // Only section titles need a separate pass in the original paint order.
      if(hasSections)sections=this.groups(query,pose,{min:{x:0,y:0},max:{x:width,y:height}}).filter(group=>group.section);
    }else{
      this.work="rebuild";
      // When zooming out, reserve more world space for subsequent ticks instead
      // of rebuilding at every edge. Keep the current CSS viewport centered.
      const full={min:{x:0,y:0},max:{x:width,y:height}};
      if(previous&&camera.zoom<previous.camera.zoom&&camera.zoom>ZOOM.min){
        const zoom=Math.max(ZOOM.min,camera.zoom*(animatingZoom ? .5 : .68)),k=zoom/camera.zoom;
        pose={zoom,offset:{x:width/2+(camera.offset.x-w/2)*k,y:height/2+(camera.offset.y-h/2)*k}};
      }
      let scene=this.groups(query,pose,full);
      sections=scene.filter(group=>group.section);
      if(pose.zoom!==camera.zoom&&sections.some(group=>compactSection(group,camera.zoom)!==compactSection(group,pose.zoom))){
        pose={zoom:camera.zoom,offset:{x:baseX,y:baseY}};
        scene=this.groups(query,pose,full);
        sections=scene.filter(group=>group.section);
      }
      view.draw(scene,pose,[],undefined,bitmap);
    }
    const capture={canvas,view,camera:pose,width,height,ratio,theme,sections};
    this.captures.unshift(capture);
    const scale=camera.zoom/pose.zoom;
    return this.transfer(capture,pose.offset.x-camera.offset.x/scale,pose.offset.y-camera.offset.y/scale,w,h,scale);
  }

  private groups(query:(region:Rect)=>Scene,camera:Camera,area:Rect){
    const scene=query({min:screenToWorld({x:area.min.x-32,y:area.min.y-32},camera),
      max:screenToWorld({x:area.max.x+32,y:area.max.y+32},camera)});
    this.queriedGroups+=scene.length;
    return scene;
  }

  private transfer(content:Capture,x:number,y:number,w:number,h:number,scale:number):Paint{
    const ratio=content.ratio;
    return context=>{
      context.drawImage(content.canvas,x*ratio,y*ratio,w*ratio/scale,h*ratio/scale,0,0,w,h);
      return content.sections;
    };
  }
}
