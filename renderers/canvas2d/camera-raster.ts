import {screenToWorld,ZOOM} from "../../core/geometry.ts";
import type {Camera,Rect} from "../../core/geometry.ts";
import type {CanvasBackground,WorkspaceTheme} from "../../platform/theme.ts";
import type {Scene} from "../../scene/board.ts";
import {compactSection} from "../../scene/section-layout.ts";
import {CanvasView,CardTiles} from "./canvas.ts";
import type {FileFrameLookup} from "./file-frame.ts";

type Capture={canvas:OffscreenCanvas;view:CanvasView;camera:Camera;width:number;height:number;ratio:number;theme:WorkspaceTheme;sections:Scene;viewportOnly?:boolean;
  dirty?:Map<string,Rect>};
type CleanFrame={canvas:HTMLCanvasElement;camera:Camera;ratio:number};
type Paint=(context:CanvasRenderingContext2D)=>Scene;
type Bitmap=(assetId:string,owner:string)=>CanvasImageSource|undefined;
type Build={capture:Capture;scene:Scene;next:number};

// A batch may start a fresh CanvasView pass only if it doesn't depend on the
// backdrop bounds tracked by earlier groups. Section titles are painted last.
function independentBatches(scene:Scene,theme:WorkspaceTheme){
  return scene.every(group=>group.table||group.gantt||!group.section&&!group.topicCount&&group.items.every(item=>
    item.kind!=="box"||(theme==="dark"?item.darkFill??item.fill:item.fill)!=="transparent"));
}

function advance(build:Build,bitmap:Bitmap,deadline:number){
  const {scene,capture:{camera,view}}=build;
  do{
    const start=build.next;
    build.next=Math.min(start+64,scene.length);
    view.draw(scene.slice(start,build.next),camera,[],undefined,bitmap,undefined,undefined,undefined,
      undefined,undefined,undefined,undefined,undefined,{append:start>0});
  }while(build.next<scene.length&&performance.now()<deadline);
  return build.next===scene.length;
}

/** Full-resolution object pixels, without grid or selection decorations. The
 * caller can interrupt a settled pass between frames without publishing it. */
export function sharpObjects(scene:Scene,camera:Camera,width:number,height:number,ratio:number,theme:WorkspaceTheme,bitmap:Bitmap,drawingTheme="paper"){
  const canvas=new OffscreenCanvas(1,1);
  const view=new CanvasView(canvas,{interactive:true,overviewDetail:true,cardPlaceholders:true,transparentBackground:true});
  view.size(width,height,ratio);view.setTheme(theme);view.setDrawingTheme(drawingTheme);
  const build:Build={capture:{canvas,view,camera,width,height,ratio,theme,sections:[]},scene,next:0};
  return {canvas,step:(deadline:number)=>advance(build,bitmap,deadline)};
}

const minScale=.74;
function crop(source:Camera,camera:Camera,w:number,h:number,width:number,height:number,maxScale:number){
  const scale=camera.zoom/source.zoom;
  if(scale<minScale||scale>maxScale)return;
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
  readonly cards?:CardTiles;
  private captures:Capture[]=[];
  private pending?:Build;
  private background:CanvasBackground="dots";
  private drawingTheme="paper";
  work:"none"|"reuse"|"extend"|"rebuild"="none";
  queriedGroups=0;
  private readonly mode:"camera"|"stationary"|"translation"|"foreground";
  private readonly fileFrame?:FileFrameLookup;
  constructor(mode:CameraRaster["mode"]="camera",fileFrame?:FileFrameLookup){
    this.mode=mode;this.fileFrame=fileFrame;
    if(mode==="camera")this.cards=new CardTiles();
  }

  setBackground(pattern:CanvasBackground){
    if(this.background===pattern)return;
    this.background=pattern;
    this.clear();
  }

  setDrawingTheme(token:string){
    if(this.drawingTheme===token)return;
    this.drawingTheme=token;
    this.clear();
  }

  clear(){
    this.cards?.clear();
    this.clearPositions();
  }

  // Moving an object invalidates its placement but not immutable text layouts.
  clearPositions(keepCurrent=false){
    const keep=keepCurrent&&this.captures.length?1:0;
    if(this.pending){this.captures.push(this.pending.capture);this.pending=undefined;}
    while(this.captures.length>keep){
      const {canvas}=this.captures.pop()!;
      canvas.width=0;canvas.height=0;
    }
  }

  // Content-only changes keep the same footprint. Coalesce repeated ticks by
  // object and repair each zoom level only if its pixels are actually reused.
  invalidateContent(id:string,bounds:Rect){
    for(const capture of this.captures)this.mark(capture,id,bounds);
    if(this.pending)this.mark(this.pending.capture,id,bounds);
  }

  private mark(capture:Capture,id:string,{min,max}:Rect){
    const {camera:{offset,zoom},ratio,canvas}=capture;
    const left=Math.max(0,Math.floor((min.x*zoom+offset.x-2)*ratio));
    const top=Math.max(0,Math.floor((min.y*zoom+offset.y-2)*ratio));
    const right=Math.min(canvas.width,Math.ceil((max.x*zoom+offset.x+2)*ratio));
    const bottom=Math.min(canvas.height,Math.ceil((max.y*zoom+offset.y+2)*ratio));
    if(left<right&&top<bottom)(capture.dirty??=new Map()).set(id,{
      min:{x:left/ratio,y:top/ratio},max:{x:right/ratio,y:bottom/ratio}});
  }

  private repair(capture:Capture,query:(region:Rect)=>Scene,bitmap:Bitmap){
    if(!capture.dirty)return;
    const {view,camera}=capture;
    for(const [id,damage] of capture.dirty){
      const scene=this.groups(query,camera,damage);
      // A drag has separate stationary, moving and foreground layers. Redraw
      // only the owning layer, including everything overlapping the object.
      if(scene.some(group=>group.id===id))
        view.draw(scene,camera,[],undefined,bitmap,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,{damage});
    }
    capture.dirty=undefined;
  }

  paint(camera:Camera,w:number,h:number,ratio:number,theme:WorkspaceTheme,query:(region:Rect)=>Scene,
    bitmap:Bitmap,animatingZoom=false,clean?:CleanFrame,prepareUntil?:number):Paint|undefined{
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
    const current=this.captures[0]??this.pending?.capture;
    if(current&&(current.width!==width||current.height!==height||current.ratio!==ratio||current.theme!==theme)){
      this.clear();
    }
    // On a reversal an earlier surface may already cover the requested area.
    // Denser captures allow a wider reuse interval during motion.
    const maxScale=animatingZoom||this.mode==="camera"&&this.captures.length===capacity?
      3.25:Math.max(1.6,Math.min(2.25,ratio*1.5));
    let match:Capture|undefined,region:ReturnType<typeof crop>;
    for(const content of this.captures){
      if(match&&match.camera.zoom>=content.camera.zoom)continue;
      const area=crop(content.camera,camera,w,h,content.viewportOnly?w:width,content.viewportOnly?h:height,maxScale);
      if(!area)continue;
      if(area.scale!==1&&content.sections.some(group=>compactSection(group,camera.zoom)!==compactSection(group,content.camera.zoom)))continue;
      match=content;region=area;
      // On reversal prefer a ready, more legible level to magnifying a
      // distant overview that may have omitted small text entirely.
      if(area.scale<=1.5)break;
    }
    if(match&&region){
      const content=match,{x,y,scale}=region;
      if(content!==current){
        this.captures.splice(this.captures.indexOf(content),1);
        this.captures.unshift(content);
      }
      this.work="reuse";
      this.repair(content,query,bitmap);
      return this.transfer(content,x,y,w,h,scale);
    }
    const previous=this.captures[0];
    // While the previous image still covers every pixel, refine the next zoom
    // level in paint order over several frames. Never publish a partial surface.
    let fallback:Paint|undefined;
    if(this.mode==="camera")for(const content of this.captures){
      if(content.sections.length||camera.zoom<=content.camera.zoom)continue;
      const region=crop(content.camera,camera,w,h,content.viewportOnly?w:width,content.viewportOnly?h:height,this.pending?9:5);
      if(!region)continue;
      this.repair(content,query,bitmap);
      fallback=this.transfer(content,region.x,region.y,w,h,region.scale);
      // On the way back down the next broader level will become sharp again
      // in a few ticks. Don't evict that level just to fill the gap.
      if(camera.zoom<previous.camera.zoom){this.work="reuse";return fallback;}
      if(content!==previous){
        this.captures.splice(this.captures.indexOf(content),1);
        this.captures.unshift(content);
      }
      break;
    }
    const deadline=prepareUntil??(fallback?performance.now()+4:Infinity);
    const pending=this.pending;
    this.pending=undefined;
    if(pending&&(fallback||this.mode==="translation")){
      const {capture}=pending,region=crop(capture.camera,camera,w,h,width,height,6);
      if(region){
        if(advance(pending,bitmap,deadline)){
          this.repair(capture,query,bitmap);
          this.captures.unshift(capture);this.work="rebuild";
          return this.transfer(capture,region.x,region.y,w,h,region.scale);
        }
        this.pending=pending;this.work="reuse";
        return fallback;
      }
    }
    const zoomOut=previous&&camera.zoom<previous.camera.zoom&&camera.zoom>ZOOM.min;
    const nextZoom=zoomOut?Math.max(ZOOM.min,camera.zoom*(animatingZoom ? .5 : .68)):camera.zoom;
    let spare=pending?.capture;
    if(!spare&&this.captures.length===capacity){
      // Near the zoom floor the new capture covers the previous overview
      // and can reach the next level on reversal. Keep the detailed end of
      // the sweep instead of evicting and rebuilding both ends in turn.
      const reach=nextZoom*maxScale;
      const replaceOverview=this.mode==="camera"&&camera.zoom<previous.camera.zoom&&previous.camera.zoom<=reach&&
        this.captures.some(c=>!c.viewportOnly&&c.camera.zoom>previous.camera.zoom&&c.camera.zoom*minScale<=reach);
      spare=replaceOverview?this.captures.shift():this.captures.pop();
    }
    const canvas=spare?.canvas??new OffscreenCanvas(1,1);
    const transparent=this.mode==="translation"||this.mode==="foreground";
    const view=spare?.view??new CanvasView(canvas,{interactive:true,overviewDetail:true,motionPreview:true,cardPlaceholders:true,deferSectionTitles:true,
      background:this.background,transparentBackground:transparent,fileFrame:this.fileFrame,cardTiles:this.cards});
    if(!spare)view.setDrawingTheme(this.drawingTheme);
    // An inward zoom can start from the last sharp, undecorated viewport.
    // Snapshot it once, then crop the original on every tick to avoid cumulative blur.
    const initial=clean&&crop(clean.camera,camera,w,h,w,h,maxScale);
    if(clean&&initial){
      view.size(w,h,ratio);view.setTheme(theme);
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
      this.repair(previous,query,bitmap);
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
      if(zoomOut){
        const k=nextZoom/camera.zoom;
        pose={zoom:nextZoom,offset:{x:width/2+(camera.offset.x-w/2)*k,y:height/2+(camera.offset.y-h/2)*k}};
      }
      let scene=this.groups(query,pose,full);
      sections=scene.filter(group=>group.section);
      if(pose.zoom!==camera.zoom&&sections.some(group=>compactSection(group,camera.zoom)!==compactSection(group,pose.zoom))){
        pose={zoom:camera.zoom,offset:{x:baseX,y:baseY}};
        scene=this.groups(query,pose,full);
        sections=scene.filter(group=>group.section);
      }
      if((fallback||prepareUntil!==undefined)&&scene.length>=120&&independentBatches(scene,theme)){
        const capture={canvas,view,camera:pose,width,height,ratio,theme,sections};
        const job={capture,scene,next:0};
        if(!advance(job,bitmap,deadline)){
          this.pending=job;
          return fallback;
        }
      }else view.draw(scene,pose,[],undefined,bitmap);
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
