import {screenToWorld,ZOOM} from "../../core/geometry.ts";
import type {Camera,Rect} from "../../core/geometry.ts";
import type {CanvasBackground,WorkspaceTheme} from "../../platform/theme.ts";
import type {CanvasSurface} from "./texture.ts";
import type {DrawGroup,Scene} from "../../scene/board.ts";
import {compactSection} from "../../scene/section-layout.ts";
import {CanvasView,CardTiles} from "./canvas.ts";
import {cardPreviewBudget} from "./card-pages.ts";
import type {FileFrameLookup} from "./file-frame.ts";

type Capture={canvas:OffscreenCanvas;view:CanvasView;camera:Camera;width:number;height:number;ratio:number;theme:WorkspaceTheme;sections:Scene;viewportOnly?:boolean;
  dirty?:Map<string,Rect>;wrap?:{x:number;y:number}};
type CleanFrame={canvas:HTMLCanvasElement;camera:Camera;ratio:number};
type Paint=(context:CanvasRenderingContext2D)=>Scene;
type Bitmap=(assetId:string,owner:string)=>CanvasImageSource|undefined;
type Build={capture:Capture;scene:Scene;next:number};
type EdgeTile={canvas:OffscreenCanvas;view:CanvasView};
const edgeSize=1024;
const cameraMargin=.18,basePixels=4_000_000,largePixels=9_000_000;
// Size tiers use physical viewport pixels. Android keeps the smaller cache.
export function zoomLayerPixels(pixels:number,android=false){
  if(android||pixels<3_500_000)return basePixels;
  // At 5K the 9 MP surface stays below 4096 px wide. The next larger
  // surfaces repeatedly missed a refresh when first drawn in the zoom test.
  return pixels<6_000_000?6_000_000:pixels<10_000_000?8_000_000:largePixels;
}

function drawRegion(view:CanvasView,scene:Scene,pose:Camera,bitmap:Bitmap,damage:Rect){
  view.draw(scene,pose,[],undefined,bitmap,undefined,undefined,undefined,undefined,undefined,undefined,undefined,undefined,{damage});
}

// Keep path rasterization off the large display-sized surface. Render the
// gutter too, so text and antialiasing crossing a tile seam are not clipped.
function drawEdge(tile:EdgeTile,frame:Capture,scene:Scene,bitmap:Bitmap,pose:Camera,sx:number,sy:number,w:number,h:number){
  const ctx=frame.canvas.getContext("2d")!,r=frame.ratio;
  ctx.setTransform(1,0,0,1,0,0);
  const pad=Math.ceil(8*r),side=edgeSize-2*pad;
  for(let j=0;j<h;j+=side)for(let i=0;i<w;i+=side){
    const width=Math.min(side,w-i),height=Math.min(side,h-j);
    const local={zoom:pose.zoom,offset:{x:pose.offset.x+(pad-sx-i)/r,y:pose.offset.y+(pad-sy-j)/r}};
    drawRegion(tile.view,scene,local,bitmap,{min:{x:0,y:0},max:{x:(width+2*pad)/r,y:(height+2*pad)/r}});
    ctx.drawImage(tile.canvas,pad,pad,width,height,sx+i,sy+j,width,height);
  }
}

// The pan surface is a rolling buffer. Its logical top left can be anywhere
// in the texture. Split at the two wrap points, never resampling a pixel.
function blocks(frame:Capture,x:number,y:number,w:number,h:number,
  visit:(sx:number,sy:number,width:number,height:number,dx:number,dy:number)=>void){
  const {canvas,wrap}=frame;
  if(!wrap){visit(x,y,w,h,0,0);return;}
  for(let dy=0;dy<h;){
    const sy=(y+dy+wrap.y)%canvas.height,rows=Math.min(h-dy,canvas.height-sy);
    for(let dx=0;dx<w;){
      const sx=(x+dx+wrap.x)%canvas.width,cols=Math.min(w-dx,canvas.width-sx);
      visit(sx,sy,cols,rows,dx,dy);
      dx+=cols;
    }
    dy+=rows;
  }
}

// Tables and charts never sample the backdrop. Reading their lazy items
// would lay out all rows, even when only a thin strip is visible.
const transparentBoxes={light:new WeakMap<DrawGroup["items"],boolean>(),dark:new WeakMap<DrawGroup["items"],boolean>()};
function samplesBackdrop(group:DrawGroup,theme:WorkspaceTheme){
  if(group.table||group.gantt)return false;
  const items=group.items;
  // Only retain results for long immutable lists. A calendar, for example,
  // can replace its list without replacing the group when the date changes.
  const cache=items.length>=16?transparentBoxes[theme]:undefined;
  const known=cache?.get(items);
  if(known!==undefined)return known;
  const result=items.some(i=>i.kind==="box"&&(theme==="dark"?i.darkFill??i.fill:i.fill)==="transparent");
  cache?.set(items,result);
  return result;
}

// A batch may start a fresh CanvasView pass only if it doesn't depend on the
// backdrop bounds tracked by earlier groups. Section titles are painted last.
function independentBatches(scene:Scene,theme:WorkspaceTheme){
  return scene.every(group=>!group.section&&!group.topicCount&&!samplesBackdrop(group,theme));
}

// Idle preparation must not force a lazy document layout or a costly file
// preview. Limit each batch to simple, independently painted primitives.
function simpleZoomGroup(group:DrawGroup){
  if(group.section||group.topicCount||group.filePreview||group.calendar||group.table||group.gantt)return false;
  return group.items.length<=4&&group.items.every(item=>item.kind==="box"||item.kind==="image"||
    (item.kind==="text"||item.kind==="nodeLabel")&&item.text.length<=256||
    item.kind==="path"&&item.points.length<=64);
}

function advance(build:Build,bitmap:Bitmap,deadline:number,shouldYield?:()=>boolean){
  const {scene,capture:{camera,view}}=build;
  do{
    const start=build.next;
    build.next=Math.min(start+(shouldYield?32:64),scene.length);
    view.draw(scene.slice(start,build.next),camera,[],undefined,bitmap,undefined,undefined,undefined,
      undefined,undefined,undefined,undefined,undefined,{append:start>0});
  }while(build.next<scene.length&&performance.now()<deadline&&!shouldYield?.());
  return build.next===scene.length;
}

/** Full-resolution object pixels, without grid or selection decorations. The
 * caller can interrupt a settled pass between frames without publishing it. */
export function sharpObjects(scene:Scene,camera:Camera,width:number,height:number,ratio:number,theme:WorkspaceTheme,bitmap:Bitmap,drawingTheme="paper",cardTiles?:CardTiles){
  const canvas=new OffscreenCanvas(1,1);
  const view=new CanvasView(canvas,{interactive:true,overviewDetail:true,cardPlaceholders:true,transparentBackground:true,cardTiles});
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
  private layerPixels=basePixels;
  private captures:Capture[]=[];
  private panFrame?:Capture;
  private edgeTile?:EdgeTile;
  private pending?:Build;
  private preparing?:Camera;
  private background:CanvasBackground="dots";
  private surface?:CanvasSurface;
  private drawingTheme="paper";
  work:"none"|"reuse"|"extend"|"rebuild"="none";
  queriedGroups=0;
  private readonly mode:"camera"|"stationary"|"translation"|"foreground";
  private readonly fileFrame?:FileFrameLookup;
  constructor(mode:CameraRaster["mode"]="camera",fileFrame?:FileFrameLookup){
    this.mode=mode;this.fileFrame=fileFrame;
    if(mode==="camera")this.cards=new CardTiles();
  }

  setViewportPixels(pixels:number,android=false){
    const limit=zoomLayerPixels(pixels,android);
    if(!this.cards||this.layerPixels===limit)return;
    this.clear();
    this.layerPixels=limit;
    this.cards.pages.setCameraPixels(limit);
    this.cards.budget.resize(cardPreviewBudget(limit));
  }
  previewRatio(w:number,h:number,ratio:number,zoom=1){
    // A distant overview mostly contains thumbnails. Keep its first raster
    // small even if reading layers use a larger budget on the same screen.
    const limit=zoom<.4?basePixels:this.layerPixels;
    return rasterRatio(w+2*Math.ceil(w*cameraMargin),h+2*Math.ceil(h*cameraMargin),ratio,limit);
  }

  setBackground(pattern:CanvasBackground,surface?:CanvasSurface){
    if(this.background===pattern&&this.surface===surface)return;
    this.background=pattern;
    this.surface=surface;
    this.clear();
  }

  setDrawingTheme(token:string){
    if(this.drawingTheme===token)return;
    this.drawingTheme=token;
    this.clear();
  }

  clear(keepThumbnails=false){
    this.cards?.clear(keepThumbnails);
    this.clearPositions();
  }

  // Moving an object invalidates its placement but not immutable text layouts.
  clearPositions(keepCurrent=false){
    this.preparing=undefined;
    if(this.edgeTile){
      this.edgeTile.canvas.width=this.edgeTile.canvas.height=0;
      this.edgeTile=undefined;
    }
    if(this.panFrame){
      this.panFrame.canvas.width=this.panFrame.canvas.height=0;
      this.panFrame=undefined;
    }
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
    if(this.panFrame)this.mark(this.panFrame,id,bounds);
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
    const {camera}=capture;
    for(const [id,damage] of capture.dirty){
      const scene=this.groups(query,camera,damage);
      // A drag has separate stationary, moving and foreground layers. Redraw
      // only the owning layer, including everything overlapping the object.
      if(scene.some(group=>group.id===id))this.paintRegion(capture,scene,damage,bitmap);
    }
    capture.dirty=undefined;
  }

  // A pan preserves every glyph, photo and grid line from the settled view.
  // Keep one native surface, separate from the lower-resolution zoom levels.
  pan(camera:Camera,w:number,h:number,ratio:number,theme:WorkspaceTheme,query:(region:Rect)=>Scene,
    bitmap:Bitmap,clean?:CleanFrame):Paint|undefined{
    this.preparing=undefined;
    this.work="none";this.queriedGroups=0;
    if(typeof OffscreenCanvas==="undefined"||w<1||h<1)return;
    const pw=Math.ceil(w*ratio),ph=Math.ceil(h*ratio);
    const mx=Math.min(256,Math.ceil(pw*.12)),my=Math.min(256,Math.ceil(ph*.12));
    const width=pw+2*mx,height=ph+2*my;
    // Oversized displays can still use the regular native renderer.
    if(width*height>20_000_000||width>8192||height>8192)return;
    const old=this.panFrame;
    const matchingFrame=(old:Capture|undefined)=>{
      const same=old&&old.ratio===ratio&&old.theme===theme&&old.canvas.width===width&&old.canvas.height===height;
      return same&&old.camera.zoom===camera.zoom?old:undefined;
    };
    const previous=matchingFrame(old);
    const reusePan=(previous:Capture)=>{
      this.repair(previous,query,bitmap);
      const x=Math.round((previous.camera.offset.x-camera.offset.x)*ratio);
      const y=Math.round((previous.camera.offset.y-camera.offset.y)*ratio);
      if(x>=0&&y>=0&&x+pw<=width&&y+ph<=height){
        this.work="reuse";
        return this.panCrop(previous,x,y,pw,ph);
      }
    };
    if(previous){
      const existing=reusePan(previous);
      if(existing)return existing;
    }
    const canvas=old?.canvas??new OffscreenCanvas(width,height);
    const view=old?.view??new CanvasView(canvas,{interactive:true,overviewDetail:true,cardPlaceholders:true,
      deferSectionTitles:true,fileFrame:this.fileFrame,cardTiles:this.cards});
    view.setBackground(this.background,this.surface);
    view.sizePixels(width,height,ratio);view.setTheme(theme);view.setDrawingTheme(this.drawingTheme);
    const source=previous??(clean?.ratio===ratio&&clean.camera.zoom===camera.zoom?clean:undefined);
    const sx=source?mx+Math.round((camera.offset.x-source.camera.offset.x)*ratio):0;
    const sy=source?my+Math.round((camera.offset.y-source.camera.offset.y)*ratio):0;
    const extend=source&&Math.abs(sx)<width*.7&&Math.abs(sy)<height*.7;
    const pose={zoom:camera.zoom,offset:extend?
      {x:source.camera.offset.x+sx/ratio,y:source.camera.offset.y+sy/ratio}:
      {x:camera.offset.x+mx/ratio,y:camera.offset.y+my/ratio}};
    const frame:Capture={canvas,view,camera:pose,width:width/ratio,height:height/ratio,ratio,theme,sections:[],wrap:{x:0,y:0}};
    if(extend){
      this.work="extend";
      if(previous){
        // No full-size texture copy when we run out of margin. The newly
        // exposed bands replace just the pixels that scrolled out.
        frame.wrap={x:((previous.wrap?.x??0)-sx+width)%width,y:((previous.wrap?.y??0)-sy+height)%height};
      }else{
        const ctx=canvas.getContext("2d")!;
        ctx.setTransform(1,0,0,1,0,0);
        ctx.drawImage(source.canvas,sx,sy);
      }
      // A fractional last row/column on the on-screen canvas may only be
      // partly opaque. Repaint it once before it enters the rolling buffer.
      const covered=previous?canvas:{width:Math.floor(w*ratio),height:Math.floor(h*ratio)};
      this.paintEdges(frame,query,bitmap,sx,sy,covered,!!previous?.sections.length);
    }else{
      this.work="rebuild";
      const scene=this.groups(query,pose,{min:{x:0,y:0},max:{x:frame.width,y:frame.height}});
      frame.sections=scene.filter(g=>g.section);
      view.draw(scene,pose,[],undefined,bitmap);
    }
    this.panFrame=frame;
    return this.panCrop(frame,mx,my,pw,ph);
  }

  private panCrop(frame:Capture,x:number,y:number,w:number,h:number):Paint{
    return context=>{
      context.save();
      context.setTransform(1,0,0,1,0,0);
      blocks(frame,x,y,w,h,(sx,sy,width,height,dx,dy)=>{
        context.drawImage(frame.canvas,sx,sy,width,height,dx,dy,width,height);
      });
      context.restore();
      return frame.sections;
    };
  }

  private paintRegion(frame:Capture,scene:Scene,area:Rect,bitmap:Bitmap){
    const {view,camera,ratio:r}=frame;
    const x=Math.round(area.min.x*r),y=Math.round(area.min.y*r);
    const tile=this.edgeSurface(frame,scene);
    blocks(frame,x,y,Math.round(area.max.x*r)-x,Math.round(area.max.y*r)-y,(sx,sy,w,h,dx,dy)=>{
      const pose=frame.wrap?{zoom:camera.zoom,offset:{
        x:camera.offset.x+(sx-x-dx)/r,y:camera.offset.y+(sy-y-dy)/r}}:camera;
      if(tile)return drawEdge(tile,frame,scene,bitmap,pose,sx,sy,w,h);
      const damage={min:{x:sx/r,y:sy/r},max:{x:(sx+w)/r,y:(sy+h)/r}};
      drawRegion(view,scene,pose,bitmap,damage);
    });
  }

  // Only native pan buffers wrap. On smaller surfaces the extra transfer
  // costs more. Transparent cards can sample a backdrop outside the tile.
  private edgeSurface(frame:Capture,scene:Scene){
    if(!frame.wrap||frame.canvas.width*frame.canvas.height<8_000_000||frame.ratio>8)return;
    // CanvasView never samples behind a topic. Keep its viewport index lazy.
    if(scene.some(g=>!g.topicCount&&samplesBackdrop(g,frame.theme)))return;
    if(!this.edgeTile){
      const canvas=new OffscreenCanvas(edgeSize,edgeSize);
      if(!canvas.getContext("2d"))return;
      const view=new CanvasView(canvas,{interactive:true,overviewDetail:true,cardPlaceholders:true,
        deferSectionTitles:true,fileFrame:this.fileFrame,cardTiles:this.cards});
      view.setBackground(this.background,this.surface);
      this.edgeTile={canvas,view};
    }
    const {view,canvas}=this.edgeTile;
    view.sizePixels(canvas.width,canvas.height,frame.ratio);
    view.setTheme(frame.theme);view.setDrawingTheme(this.drawingTheme);
    return this.edgeTile;
  }

  // Use backing pixels throughout. CSS widths rounded up at allocation can
  // otherwise leave a translucent last column that travels across later pans.
  private paintEdges(frame:Capture,query:(region:Rect)=>Scene,bitmap:Bitmap,sx:number,sy:number,
    source:{width:number;height:number},hasSections:boolean){
    const {canvas:{width,height},camera,ratio}=frame;
    const left=Math.max(0,sx),right=Math.min(width,sx+source.width);
    const top=Math.max(0,sy),bottom=Math.min(height,sy+source.height);
    for(const [x0,y0,x1,y1] of [[0,0,left,height],[right,0,width,height],[left,0,right,top],[left,bottom,right,height]]){
      if(x1<=x0||y1<=y0)continue;
      const damage={min:{x:x0/ratio,y:y0/ratio},max:{x:x1/ratio,y:y1/ratio}};
      const strip=this.groups(query,camera,damage);
      hasSections||=strip.some(group=>group.section);
      this.paintRegion(frame,strip,damage,bitmap);
    }
    if(hasSections)frame.sections=this.groups(query,camera,{min:{x:0,y:0},max:{x:width/ratio,y:height/ratio}}).filter(g=>g.section);
  }

  private motionView(canvas:OffscreenCanvas,transparent=false){
    const view=new CanvasView(canvas,{interactive:true,overviewDetail:true,motionPreview:true,cardPlaceholders:true,deferSectionTitles:true,
      transparentBackground:transparent,fileFrame:this.fileFrame,cardTiles:this.cards});
    view.setBackground(this.background,this.surface);
    view.setDrawingTheme(this.drawingTheme);
    return view;
  }

  // Start with an empty cache. Dense labels can fill the other two vacant
  // levels at half and quarter scale around the exact same centre. Stop on
  // any gesture. Never evict a real capture or sample unfinished pixels.
  prepareZoom(camera:Camera,w:number,h:number,ratio:number,theme:WorkspaceTheme,query:(region:Rect)=>Scene,
    bitmap:Bitmap,shouldYield:()=>boolean):boolean{
    const level=this.captures.length;
    if(this.mode!=="camera"||level>=3||level&&this.preparing!==camera||
      typeof OffscreenCanvas==="undefined"||w<1||h<1)return false;
    const mx=Math.ceil(w*cameraMargin),my=Math.ceil(h*cameraMargin),width=w+2*mx,height=h+2*my;
    const zoom=Math.max(ZOOM.min,camera.zoom/(2**level)),k=zoom/camera.zoom;
    ratio=this.previewRatio(w,h,ratio,zoom);
    const pose={zoom,offset:{x:width/2+(camera.offset.x-w/2)*k,y:height/2+(camera.offset.y-h/2)*k}};
    const old=this.pending?.capture;
    if(old&&(old.width!==width||old.height!==height||old.ratio!==ratio||old.theme!==theme||
      old.camera.zoom!==pose.zoom||old.camera.offset.x!==pose.offset.x||old.camera.offset.y!==pose.offset.y)){
      old.canvas.width=old.canvas.height=0;
      this.pending=undefined;
    }
    if(shouldYield())return true;
    if(!this.pending){
      const scene=this.groups(query,pose,{min:{x:0,y:0},max:{x:width,y:height}});
      if(scene.length<120||!scene.every(simpleZoomGroup)||!independentBatches(scene,theme))return false;
      const canvas=new OffscreenCanvas(1,1),view=this.motionView(canvas);
      view.sizePixels(Math.ceil(width*ratio),Math.ceil(height*ratio),ratio);view.setTheme(theme);
      this.pending={capture:{canvas,view,camera:pose,width,height,ratio,theme,sections:[]},scene,next:0};
    }
    const job=this.pending;
    if(shouldYield()||!advance(job,bitmap,Infinity,shouldYield))return true;
    if(this.pending!==job)return false;
    this.pending=undefined;this.captures.push(job.capture);
    if(level===0&&job.scene.length>=1200&&job.scene.some(g=>g.items.some(item=>item.kind==="nodeLabel")))
      this.preparing=camera;
    if(zoom<=ZOOM.min||this.captures.length===3)this.preparing=undefined;
    return this.preparing===camera;
  }

  paint(camera:Camera,w:number,h:number,ratio:number,theme:WorkspaceTheme,query:(region:Rect)=>Scene,
    bitmap:Bitmap,animatingZoom=false,clean?:CleanFrame,prepareUntil?:number):Paint|undefined{
    this.preparing=undefined;
    this.work="none";
    this.queriedGroups=0;
    if(typeof OffscreenCanvas==="undefined"||w<1||h<1)return;
    const dimensions=()=>{
      const margin=this.mode==="stationary"||this.mode==="foreground"?0:cameraMargin;
      const marginX=Math.ceil(w*margin),marginY=Math.ceil(h*margin),width=w+2*marginX,height=h+2*marginY;
      // A settled viewport has no overscan. Keep its native pixels for an
      // inward gesture when possible, bounded separately from the three levels.
      const detailed=this.layerPixels>basePixels;
      const displayRatio=ratio;
      const snapshotPixels=this.layerPixels===largePixels?15_000_000:this.layerPixels*1.5;
      const snapshotRatio=detailed?rasterRatio(w,h,ratio,snapshotPixels):undefined;
      ratio=this.mode==="camera"?this.previewRatio(w,h,ratio):rasterRatio(width,height,ratio,6_000_000);
      const pixels=Math.ceil(width*ratio)*Math.ceil(height*ratio);
      const capacity=this.mode==="camera"?Math.max(3,Math.min(5,Math.floor(12_000_000/pixels))):2;
      const current=this.captures[0]??this.pending?.capture;
      const expected=current?.viewportOnly?snapshotRatio??ratio:current&&detailed?this.previewRatio(w,h,displayRatio,current.camera.zoom):ratio;
      if(current&&(current.width!==width||current.height!==height||current.ratio!==expected||current.theme!==theme)){
        this.clear();
      }
      // On a reversal an earlier surface may already cover the requested area.
      // Denser captures allow a wider reuse interval during motion.
      const maxScale=detailed&&camera.zoom>=.75?2:animatingZoom||this.mode==="camera"&&this.captures.length===capacity?
        3.25:Math.max(1.6,Math.min(2.25,ratio*1.5));
      const snapshotScale=snapshotRatio?Math.min(3.25,maxScale*snapshotRatio/ratio):maxScale;
      const initial=clean&&crop(clean.camera,camera,w,h,w,h,snapshotScale);
      return {width,height,marginX,marginY,detailed,displayRatio,snapshotRatio,capacity,current,maxScale,snapshotScale,initial};
    };
    const {width,height,marginX,marginY,detailed,displayRatio,snapshotRatio,capacity,current,maxScale,snapshotScale,initial}=dimensions();
    const bestCapture=()=>{
      let match:Capture|undefined,region:ReturnType<typeof crop>,best=Infinity;
      for(const content of this.captures){
        // Prefer 1:1 on reversal. Penalize enlargement a little more than
        // reduction because the coarser level may have omitted small text.
        // A native snapshot can contain more pixels than a nominally closer
        // overscanned layer. Compare their actual sampling densities.
        const scale=camera.zoom/content.camera.zoom*(detailed?displayRatio/content.ratio:1);
        const cost=scale>1?(scale-1)*1.25:1/scale-1;
        if(cost>=best)continue;
        const area=crop(content.camera,camera,w,h,content.viewportOnly?w:width,content.viewportOnly?h:height,content.viewportOnly?snapshotScale:maxScale);
        if(!area)continue;
        if(area.scale!==1&&content.sections.some(group=>compactSection(group,camera.zoom)!==compactSection(group,content.camera.zoom)))continue;
        match=content;region=area;best=cost;
        if(cost===0)break;
      }
      return {match,region};
    };
    const {match,region}=bestCapture();
    const preferSnapshot=snapshotRatio&&clean&&initial&&match&&
      clean.camera.zoom*snapshotRatio>match.camera.zoom*match.ratio*1.25;
    if(match&&region&&!preferSnapshot){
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
    const zoomFallback=()=>{
      // While the previous image still covers every pixel, refine the next zoom
      // level in paint order over several frames. Never publish a partial surface.
      let fallback:Paint|undefined;
      if(!preferSnapshot&&this.mode==="camera")for(const content of this.captures){
        if(content.sections.length||camera.zoom<=content.camera.zoom)continue;
        const region=crop(content.camera,camera,w,h,content.viewportOnly?w:width,content.viewportOnly?h:height,this.pending?9:5);
        if(!region)continue;
        this.repair(content,query,bitmap);
        fallback=this.transfer(content,region.x,region.y,w,h,region.scale);
        // On the way back down the next broader level will become sharp again
        // in a few ticks. Don't evict that level just to fill the gap.
        if(camera.zoom<previous.camera.zoom){this.work="reuse";return {ready:true,fallback};}
        if(content!==previous){
          this.captures.splice(this.captures.indexOf(content),1);
          this.captures.unshift(content);
        }
        break;
      }
      return {ready:false,fallback};
    };
    const {ready,fallback}=zoomFallback();
    if(ready)return fallback;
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
    const nextSurface=()=>{
      const zoomOut=previous&&camera.zoom<previous.camera.zoom&&camera.zoom>ZOOM.min;
      const nextZoom=zoomOut?Math.max(ZOOM.min,camera.zoom*(animatingZoom ? .5 : .68)):camera.zoom;
      let spare=pending?.capture;
      if(detailed&&initial){
        // Replace an older settled viewport instead of retaining two full-size copies.
        const index=this.captures.findIndex(c=>c.viewportOnly);
        if(index>=0){
          if(spare)spare.canvas.width=spare.canvas.height=0;
          spare=this.captures.splice(index,1)[0];
        }
      }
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
      const view=spare?.view??this.motionView(canvas,transparent);
      return {zoomOut,nextZoom,canvas,transparent,view};
    };
    const {zoomOut,nextZoom,canvas,transparent,view}=nextSurface();
    // An inward zoom can start from the last sharp, undecorated viewport.
    // Snapshot it once, then crop the original on every tick to avoid cumulative blur.
    if(clean&&initial){
      ratio=snapshotRatio??ratio;
      view.size(w,h,ratio);view.setTheme(theme);
      const ctx=canvas.getContext("2d")!;
      ctx.setTransform(1,0,0,1,0,0);
      ctx.drawImage(clean.canvas,0,0,w*clean.ratio,h*clean.ratio,0,0,w*ratio,h*ratio);
      const capture={canvas,view,camera:clean.camera,width,height,ratio,theme,sections:[],viewportOnly:true};
      this.captures.unshift(capture);
      this.work="reuse";
      return this.transfer(capture,initial.x,initial.y,w,h,initial.scale);
    }
    const paintSurface=()=>{
      if(detailed)ratio=this.previewRatio(w,h,displayRatio,camera.zoom);
      const baseX=camera.offset.x+marginX,baseY=camera.offset.y+marginY;
      const shiftPixelsX=previous?Math.round((baseX-previous.camera.offset.x)*ratio):0;
      const shiftPixelsY=previous?Math.round((baseY-previous.camera.offset.y)*ratio):0;
      const reuse=previous&&!previous.viewportOnly&&camera.zoom===previous.camera.zoom&&
        Math.abs(shiftPixelsX)<width*ratio*.65&&Math.abs(shiftPixelsY)<height*ratio*.65;
      const shiftX=shiftPixelsX/ratio,shiftY=shiftPixelsY/ratio;
      let pose:Camera={zoom:camera.zoom,offset:reuse?
        {x:previous.camera.offset.x+shiftX,y:previous.camera.offset.y+shiftY}:{x:baseX,y:baseY}};
      let sections:Scene=[];
      const resize=()=>{
        view.sizePixels(Math.ceil(width*ratio),Math.ceil(height*ratio),ratio);view.setTheme(theme);
      };
      // Align the cache to device pixels; the final crop retains the fractional camera position.
      if(reuse){
        this.work="extend";
        this.repair(previous,query,bitmap);
        resize();
        const ctx=canvas.getContext("2d")!;
        ctx.setTransform(1,0,0,1,0,0);
        if(transparent)ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(previous.canvas,shiftPixelsX,shiftPixelsY);
        const frame={canvas,view,camera:pose,width,height,ratio,theme,sections};
        this.paintEdges(frame,query,bitmap,shiftPixelsX,shiftPixelsY,previous.canvas,previous.sections.length>0);
        sections=frame.sections;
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
        if(detailed)ratio=this.previewRatio(w,h,displayRatio,pose.zoom);
        resize();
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
    };
    return paintSurface();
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
