import { canvasStroke,canvasThemes,contrastInk,contrastRatio,diagramInk,labelSurface,standaloneInk } from "../../platform/theme.ts";
import {darkJsonInk} from "../../features/json-layout.ts";
import type { CanvasBackground,WorkspaceTheme } from "../../platform/theme.ts";
import { DEFAULT_SHAPE_STROKE,type ShapeObject } from "../../core/document.ts";
import { inkPoints,inkSegmentHull,inkVersions,isHighlighter } from "../../features/ink.ts";
import type { InkGeometry,InkNib,InkPoint } from "../../features/ink.ts";
import {graphite,inkRibbons,pigment} from "../ink-material.ts";
import { boxBounds,worldToScreen } from "../../core/geometry.ts";
import type { Box,Camera, Point, Rect } from "../../core/geometry.ts";
import {nodeFont,standaloneFont} from "../../platform/text-metrics.ts";
import {plainTextWidth} from "../../features/plain-text.ts";
import {foldPill} from "../../features/mindmap-fold.ts";
import { NodeLabelPainter } from "./node-text.ts";
import {MIN_INDEXED_TOPICS,TopicViewport} from "./topic-viewport.ts";
import { BackgroundPainter } from "./background.ts";
import {PhotoPass} from "./photo-preview.ts";
import {PreviewBudget} from "./preview-budget.ts";
import {TextThumbnails} from "./text-thumbnails.ts";
import {CardPages} from "./card-pages.ts";
import {drawFileFrame,type FileFrameLookup} from "./file-frame.ts";
import {topicPlacement} from "../../scene/topic-placement.ts";
import {tablePrimitives} from "../../scene/table-layout.ts";
import {topicBranchProfile,traceBranchTaper} from "../topic-branch.ts";
import {outlineDash,paintConnector} from "./connector.ts";
import {canvasPen,paintMark,type CanvasPen} from "./drawing-pen.ts";
import {drawingTheme,letteredFont,lettering} from "../drawing-theme.ts";
import {paintedItem,type DrawingPalette,type PaintedItem} from "../drawing-palette.ts";
import {paintFlowDraft,paintFlowMarkers} from "./flow-decor.ts";
import {traceShape} from "./shape-outline.ts";
import {paintNodeOutline} from "./node-selection.ts";
import {paintSummaryDecor,type SummaryDecor} from "./mindmap-summary.ts";
import {isNodeBox} from "../../session/node-handles.ts";
import {revealPrimitive} from "./reveal.ts";
import type {MotionPaint} from "../../scene/motion.ts";
import { mergeBounds } from "../../scene/board.ts";
import type {PathSegment} from "../../core/path-geometry.ts";
import {drawSnapGuides,type SnapGuide,type MeasurementSpace} from "./snap-guides.ts";
import type {PathDecor} from "../../features/path-input.ts";
import { TEXT_EDGES,textWidthGrip } from "../../session/text-width.ts";
import { cornerPoint,rotationHandle,sideGrips } from "../../session/resize.ts";
import type { MindDecor } from "../../features/mindmap-input.ts";
import type { FlowDecor } from "../../features/flow-input.ts";
import type { DrawGroup, MarqueeRule, Primitive, Scene } from "../../scene/board.ts";
import {compactSection} from "../../scene/section-layout.ts";
import {type CardHints,type CardLayout,cardDisplayLayout,cardInk,cardPlaceholderInk} from "../../features/card-content.ts";
import {cardWindow,formulaVisible,minimumCardSize} from "./card-window.ts";
declare const __PAINT_ONLY__:boolean;
import type {Formula,MathShape} from "../../platform/formulas.ts";
import type {CellAddress} from "../../features/table.ts";

const readableText=5;
const smallImage=24;
const sharpCardScale=new WeakMap<CardLayout,number>();
type CardTile={canvas:OffscreenCanvas|ImageBitmap;ink:string;stack?:string;scale:number;width:number;height:number};
/** Share immutable document pixels between the editor and motion surfaces.
 * At reading size the settled view always paints native glyphs. */
export class CardTiles{
  readonly budget:PreviewBudget;
  readonly thumbnails:TextThumbnails;
  readonly pages:CardPages;
  readonly labels:NodeLabelPainter;
  private tiles=new Map<CardLayout,CardTile>();
  private pixels=0;
  constructor(budget=new PreviewBudget()){
    this.budget=budget;
    this.thumbnails=new TextThumbnails(budget);
    this.pages=new CardPages(budget);
    this.labels=new NodeLabelPainter(budget);
  }
  has(layout:CardLayout){return this.tiles.has(layout);}
  clear(keepThumbnails=false){
    this.pages.clear();
    if(!keepThumbnails){this.thumbnails.clear();this.labels.clear();}
    for(const {canvas} of this.tiles.values()){
      if("close" in canvas)canvas.close();else canvas.width=0;
    }
    this.budget.release(this.pixels);
    this.tiles.clear();this.pixels=0;
  }
  find(layout:CardLayout,ink:string,w:number,h:number,stack?:string){
    const tile=this.tiles.get(layout);
    return tile?.ink===ink&&tile.width===w&&tile.height===h&&tile.stack===stack?tile:undefined;
  }
  get(layout:CardLayout,ink:string,w:number,h:number,draw:(c:CanvasRenderingContext2D)=>void,warming=false,stack?:string){
    const old=this.tiles.get(layout);
    if(old)return this.find(layout,ink,w,h,stack);
    // During input stick to the font scale already used in the editor.
    // While idle, pack more neighbouring cards into the same pixel budget.
    const scale=Math.min(warming ? .75 : 1,sharpCardScale.get(layout)??.75);
    const width=Math.ceil(w*scale),height=Math.ceil(h*scale);
    const size=width*height;
    if(width>2048||height>2048||this.tiles.size>=16||this.pixels+size>2_000_000||!this.budget.fits(size))return;
    const canvas=new OffscreenCanvas(width,height),ctx=canvas.getContext("2d") as unknown as CanvasRenderingContext2D|null;
    if(!ctx){canvas.width=0;return;}
    ctx.scale(scale,scale);ctx.fillStyle=ink;
    draw(ctx);
    // OffscreenCanvas may defer rasterizing all the text until drawImage.
    // Finalize the tile while idle so the first wheel tick can just sample it.
    const pixels=warming&&canvas.transferToImageBitmap?canvas.transferToImageBitmap():canvas;
    if(pixels!==canvas)canvas.width=0;
    if(!this.budget.reserve(size)){
      if("close" in pixels)pixels.close();else pixels.width=0;
      return;
    }
    this.pixels+=size;
    const tile={canvas:pixels,ink,stack,scale,width:w,height:h};
    this.tiles.set(layout,tile);
    return tile;
  }
}
const formulaPaths=new WeakMap<MathShape,Path2D>();
function drawFormula(c:CanvasRenderingContext2D,f:Formula,x:number,baseline:number,width:number){
  c.save();c.translate(x,baseline);c.scale(width/f.width,width/f.width);
  for(const shape of f.shapes){
    c.save();
    if(shape.clip){c.beginPath();c.rect(...shape.clip);c.clip();}
    c.translate(shape.x,shape.y);c.scale(shape.sx,shape.sy);
    if(shape.rotation){
      const [degrees,x,y]=shape.rotation;
      c.translate(x,y);c.rotate(degrees*Math.PI/180);c.translate(-x,-y);
    }
    if(shape.color)c.fillStyle=shape.color;
    if("d" in shape){
      let path=formulaPaths.get(shape);
      if(!path){path=new Path2D(shape.d);formulaPaths.set(shape,path);}
      if(shape.stroke){c.strokeStyle=c.fillStyle;c.lineWidth=shape.stroke;c.stroke(path);}
      else c.fill(path);
    }else{
      c.font=shape.size+"px serif";c.fillText(shape.text,0,0);
    }
    c.restore();
  }
  c.restore();
}
type BoxPrimitive=Extract<Primitive,{kind:"box"}>;
type BitmapLookup=(assetId:string,owner:string,box:Box)=>CanvasImageSource|undefined;
type OverviewInk=Readonly<{step:number;points:readonly InkPoint[];minRadius:number;maxRadius:number}>;
// Immutable world samples at a given tolerance are identical across backing surfaces.
const overviewInk=new WeakMap<readonly InkPoint[],readonly OverviewInk[]>();
type InkPath={ox:number;oy:number;width?:number;body:Path2D;halo?:Path2D};
// The sharp viewport and a transparent object layer trace the same immutable
// samples. Each path also checks the viewport-local origin before reuse.
const inkPaths=new WeakMap<readonly InkPoint[],InkPath>();
const ribbonPaths=new WeakMap<readonly InkPoint[],{ox:number;oy:number;path:Path2D;opacity:number}>();

export function traceInk(path:CanvasPath,points:readonly InkPoint[],ox:number,oy:number,width:number|undefined,pad=0){
  if(width!==undefined){
    path.moveTo(points[0].x-ox,points[0].y-oy);
    for(let i=1;i<points.length;i++)path.lineTo(points[i].x-ox,points[i].y-oy);
    return;
  }
  for(let i=0;i<points.length;i++){
    const p=points[i],x=p.x-ox,y=p.y-oy,r=p.radius+pad;
    // Each disk and hull starts its own contour. Fill closes them implicitly.
    path.moveTo(x+r,y);path.arc(x,y,r,0,2*Math.PI);
    const next=points[i+1],quad=next&&inkSegmentHull(pad?{...p,radius:r}:p,pad?{...next,radius:next.radius+pad}:next);
    if(quad){
      path.moveTo(quad[0].x-ox,quad[0].y-oy);
      for(let j=1;j<quad.length;j++)path.lineTo(quad[j].x-ox,quad[j].y-oy);
    }
  }
}

function traceSegment(c:CanvasRenderingContext2D,s:PathSegment,map:(p:Point)=>Point=p=>p){
  const end=map(s.to);
  if(s.controls){const a=map(s.controls.c1),b=map(s.controls.c2);c.bezierCurveTo(a.x,a.y,b.x,b.y,end.x,end.y);}
  else c.lineTo(end.x,end.y);
}

function drawTextWidthGrips(c:CanvasRenderingContext2D,box:Box,camera:Camera,view:{width:number;height:number},accent:string,fill:string){
  const dy=4*Math.cos(box.rotation),dx=-4*Math.sin(box.rotation);
  c.save();c.lineCap="round";
  for(const edge of TEXT_EDGES){
    const {base,center,extension}=textWidthGrip(box,camera,edge,view);
    if(extension){
      c.strokeStyle=accent;c.lineWidth=1.45;c.beginPath();
      c.moveTo(base.x,base.y);c.lineTo(center.x,center.y);c.stroke();
    }
    c.beginPath();c.moveTo(center.x-dx,center.y-dy);c.lineTo(center.x+dx,center.y+dy);
    c.strokeStyle=accent;c.lineWidth=7;c.stroke();
    c.strokeStyle=fill;c.lineWidth=4;c.stroke();
  }
  c.restore();
}

export class CanvasView {
  private canvas:HTMLCanvasElement|OffscreenCanvas;
  private ctx:CanvasRenderingContext2D;
  private readonly localLabels?:NodeLabelPainter;
  private get labels(){return this.cardTiles?.labels??this.localLabels!;}
  private zooming=false;
  private readonly cardPlaceholders:boolean|CardHints;
  private readonly interactive:boolean;
  private readonly overviewDetail:boolean;
  private readonly dragOutlines=new WeakMap<Scene,{zoom:number;path:Path2D;bounds:Rect;origin:Point}>();
  private dragOutline(scene:Scene,zoom:number){
    const old=this.dragOutlines.get(scene);
    if(old?.zoom===zoom)return old;
    // The array of committed groups is immutable for a rigid drag. Build one
    // path in CSS units and move it with the content on subsequent frames.
    const path=new Path2D(),origin=scene[0].bounds.min;
    let bounds=scene[0].bounds;
    for(const group of scene){
      const {min,max}=group.bounds;
      path.rect((min.x-origin.x)*zoom-4,(min.y-origin.y)*zoom-4,(max.x-min.x)*zoom+8,(max.y-min.y)*zoom+8);
      bounds=mergeBounds(bounds,group.bounds);
    }
    const value={zoom,path,bounds,origin};
    this.dragOutlines.set(scene,value);
    return value;
  }
  private readonly deferSectionTitles:boolean;
  private background:CanvasBackground;
  private detailScale=Infinity;
  private inkStep=0;
  private readonly motionPreview:boolean;
  private readonly photoPass?:PhotoPass;
  private readonly cardTiles?:CardTiles;
  private readonly cacheOverviewPaths=typeof Path2D!=="undefined"&&typeof Path2D.prototype.roundRect==="function";
  private overviewBoxPaths=new Map<string,Path2D>();
  private overviewBoxPath({shape,box,radius}:BoxPrimitive):Path2D|undefined{
    const {width,height}=box,key=shape+"/"+width+"/"+height+"/"+(shape==="rect"?radius:0);
    let path=this.overviewBoxPaths.get(key);
    if(path||this.overviewBoxPaths.size>=192)return path;
    path=new Path2D();
    traceShape(path,shape,width,height,radius);
    this.overviewBoxPaths.set(key,path);
    return path;
  }
  private textBaselines=new Map<string,number>();
  private cardCharacters=0;
  /** Approximate text workload of the last pass, excluding culled rows. */
  get paintedCardCharacters(){return this.cardCharacters;}
  private editingSurface?:{id:string;color:string};
  private editingInk?:string;
  get editorColors(){return this.paper&&{palette:this.paper,ink:this.editingInk};}
  get backgroundColor(){return this.solidBackground??this.paper?.paper??canvasThemes[this.theme].bg;}
  labelBackdrop(id:string){return this.editingSurface?.id===id?this.editingSurface.color:undefined;}
  private topics:TopicViewport;
  private backdrop=new BackgroundPainter();
  private theme:WorkspaceTheme="light";
  private pen?:CanvasPen;
  private paper?:DrawingPalette;
  private nodeFrame?:{item:ShapeObject;paper:DrawingPalette;box:ShapeObject};
  /** Mirror the active drawing style without changing the document radius. */
  selectionNode(item:ShapeObject):ShapeObject{
    if(item.imageSettings?.only)return {...item,shape:"rect",cornerRadius:0};
    const paper=this.paper;
    if(!paper||item.shape!=="rect")return item;
    if(this.nodeFrame?.item===item&&this.nodeFrame.paper===paper)return this.nodeFrame.box;
    const painted=paintedItem(paper,"shape",{kind:"box",box:item,shape:item.shape,radius:item.cornerRadius,fill:item.fill,stroke:item.stroke});
    const box=painted.kind==="box"&&painted.radius!==item.cornerRadius?{...item,cornerRadius:painted.radius}:item;
    this.nodeFrame={item,paper,box};
    return box;
  }
  private inks=new Map<string,ReturnType<typeof canvasStroke>>();
  private ratio=1;
  private pixelsPerUnit=1;
  private pixelOriginX=0;
  private pixelOriginY=0;
  private width=1;
  private height=1;
  private readonly transparentBackground:boolean;
  private readonly contentClip?:Rect;
  private readonly solidBackground?:string;
  private readonly fileFrame?:FileFrameLookup;
  constructor(canvas:HTMLCanvasElement|OffscreenCanvas,options:{interactive?:boolean;cardPlaceholders?:boolean|CardHints;overviewDetail?:boolean;motionPreview?:boolean;cardTiles?:CardTiles;deferSectionTitles?:boolean;background?:CanvasBackground;transparentBackground?:boolean;solidBackground?:string;contentClip?:Rect;fileFrame?:FileFrameLookup}={}) {
    this.motionPreview=Boolean(options.motionPreview);
    if(this.motionPreview)this.photoPass=new PhotoPass(options.cardTiles?.budget);
    this.cardTiles=options.cardTiles;
    if(!this.cardTiles)this.localLabels=new NodeLabelPainter();
    this.fileFrame=options.fileFrame;
    const ctx=canvas.getContext("2d") as CanvasRenderingContext2D|null;
    if (!ctx) throw new Error("Canvas 2D unavailable");
    this.canvas=canvas;this.ctx=ctx;this.topics=new TopicViewport(ctx);this.cardPlaceholders=options.cardPlaceholders??false;
    this.interactive=!!options.interactive;
    this.overviewDetail=Boolean(options.overviewDetail);this.background=options.background??"dots";
    this.deferSectionTitles=Boolean(options.deferSectionTitles);
    this.transparentBackground=Boolean(options.transparentBackground);
    this.contentClip=options.contentClip;
    this.solidBackground=options.solidBackground;
  }
  setBackground(pattern:CanvasBackground){this.background=pattern;}
  setDrawingTheme(token:string){
    this.pen=canvasPen(token);
    this.paper=drawingTheme(token).palette;
  }
  setTheme(theme:WorkspaceTheme){
    if(this.theme!==theme){this.theme=theme;this.inks.clear();}
  }
  private ink(ink:string){
    const existing=this.inks.get(ink);
    if(existing!==undefined)return existing;
    const paint=canvasStroke(ink,this.theme);
    if(this.inks.size>=192)this.inks.clear();
    this.inks.set(ink,paint);
    return paint;
  }
  size(width:number,height:number,ratio:number) {
    this.width=Math.max(1,width);
    this.height=Math.max(1,height);
    this.ratio=ratio;
    this.resizeSurface(Math.ceil(this.width*ratio),Math.ceil(this.height*ratio));
  }
  // An export has exact pixel dimensions. A fractional scale must not round
  // a tile up by a pixel, or force a one-pixel strip to a full CSS unit.
  sizePixels(width:number,height:number,ratio:number){
    this.width=width/ratio;this.height=height/ratio;this.ratio=ratio;
    this.resizeSurface(width,height);
  }
  private resizeSurface(w:number,h:number){
    if (this.canvas.width!==w) this.canvas.width=w;
    if (this.canvas.height!==h) this.canvas.height=h;
  }
  draw(scene:Scene,camera:Camera,selected:readonly string[]=[],marquee?:Rect & {directional?:boolean;rule?:MarqueeRule},bitmap?:BitmapLookup,editing?:{objectId:string;topicId?:string;cell?:CellAddress;card?:boolean;nodeEditing?:boolean},flow?:FlowDecor,mind?:MindDecor,resize?:Box & {kind?:string;outline?:Box},draft?:InkGeometry|readonly InkGeometry[],vector?:PathDecor,guides?:readonly SnapGuide[],motion?:ReadonlyMap<string,MotionPaint>,reuse?:{summary?:SummaryDecor;measurements?:MeasurementSpace;isolation?:{bounds?:Rect;opacity:(id:string)=>number};calendarCell?:Box;damage?:Rect;append?:boolean;objects?:OffscreenCanvas;zooming?:boolean;selectionCamera?:Camera;outlineGroup?:(id:string)=>string|undefined;content?:(context:CanvasRenderingContext2D)=>Scene}) {
    const summary=typeof __PAINT_ONLY__!=="undefined"&&__PAINT_ONLY__?undefined:reuse?.summary;
    const c=this.ctx,r=this.ratio,w=this.width,h=this.height,z=camera.zoom,o=camera.offset,palette=canvasThemes[this.theme];
    const paper=this.paper,bg=this.backgroundColor;
    this.cardCharacters=0;
    this.pixelsPerUnit=z*r;this.pixelOriginX=o.x*r;this.pixelOriginY=o.y*r;
    this.zooming=Boolean(reuse?.zooming);
    // Appending another batch to one surface must not grant it a new
    // allocation allowance or evict labels from earlier batches.
    if(!reuse?.append){
      this.photoPass?.begin();
      if(this.zooming||this.motionPreview)this.labels.beginZoomFrame();
      this.cardTiles?.thumbnails.begin();
    }
    const detailScale=this.overviewDetail?z:Infinity;
    // Quantize the tolerance so pan and nearby wheel positions reuse the same samples.
    const inkScale=this.motionPreview?z:this.pixelsPerUnit;
    this.inkStep=this.overviewDetail&&inkScale<1?2**Math.floor(Math.log2(.8/inkScale)):0;
    c.setTransform(r,0,0,r,0,0);
    const damage=reuse?.damage;
    if(damage){
      c.save();c.beginPath();c.rect(damage.min.x,damage.min.y,damage.max.x-damage.min.x,damage.max.y-damage.min.y);c.clip();
    }
    const cachedSections=reuse?.content?.(c);
    if(!reuse?.content&&!reuse?.append){
      const area=damage??{min:{x:0,y:0},max:{x:w,y:h}};
      const width=area.max.x-area.min.x,height=area.max.y-area.min.y;
      if(this.transparentBackground)c.clearRect(area.min.x,area.min.y,width,height);
      else{
        c.fillStyle=bg;c.fillRect(area.min.x,area.min.y,width,height);
        const pattern=this.background==="dots"?paper?.dots??this.background:this.background;
        this.backdrop.draw(c,w,h,r,z,o,pattern,paper?.grid??palette.grid,damage,this.motionPreview);
      }
      if(reuse?.objects){
        c.setTransform(1,0,0,1,0,0);
        c.drawImage(reuse.objects,0,0);
      }
    }
    c.setTransform(z*r,0,0,z*r,o.x*r,o.y*r);
    // Keep the original paths and arrowheads. Clip only the artwork so the
    // paper extends into export padding without exposing nearby objects.
    if(this.contentClip){
      const {min,max}=this.contentClip;
      c.save();c.beginPath();c.rect(min.x,min.y,max.x-min.x,max.y-min.y);c.clip();
    }
    let textOutline:Box|undefined,topicWindow:Rect|undefined;
    const trackPainted=detailScale>=.25||Boolean(editing)||resize?.kind==="text";
    let paintedLeft=Infinity,paintedTop=Infinity,paintedRight=-Infinity,paintedBottom=-Infinity;
    // The bounding rectangle of separate groups can span bare paper. Avoid
    // synchronizing the entire canvas to read a pixel in one of those gaps.
    // Allow for shadows and strokes, and bound the extra work per draw pass.
    let backdropProbes=0;
    const mayCover=(point:Point,current:DrawGroup)=>{
      const pad=Math.max(30/z,4);
      for(const prior of scene){
        if(prior===current)return false;
        if(++backdropProbes>8192)return true;
        const {min,max}=prior.bounds;
        if(point.x>=min.x-pad&&point.x<=max.x+pad&&point.y>=min.y-pad&&point.y<=max.y+pad)return true;
      }
      return true;
    };
    this.editingSurface=undefined;
    this.editingInk=undefined;
    const compactGroups:DrawGroup[]=[];
    for (const group of reuse?.content||reuse?.objects?[]:scene) {
      const resizingText=resize?.kind==="text"&&selected.length===1&&group.id===selected[0];
      // A selected text box keeps its real glyph layout during width previews.
      this.detailScale=resizingText?Infinity:detailScale;
      if(resizingText){
        const pick=group.picks[0];if(pick&&"box" in pick)textOutline=pick.box;
      }
      const {min,max}=group.bounds;
      const left=min.x*z+o.x,top=min.y*z+o.y,right=max.x*z+o.x,bottom=max.y*z+o.y;
      if(left>w+30||top>h+30||right< -30||bottom< -30)continue;
      // Establish the clip in world coordinates, before any object-local pose.
      if(group.clip){
        const {at,width,height,rotation}=group.clip;
        c.save();c.beginPath();
        if(rotation){
          c.save();c.translate(at.x+width/2,at.y+height/2);c.rotate(rotation);
          c.rect(-width/2,-height/2,width,height);c.restore();
        }else c.rect(at.x,at.y,width,height);
        c.clip();
      }
      let items:readonly Primitive[],place:ReturnType<typeof topicPlacement>;
      const compact=compactSection(group,detailScale);
      const placement=topicPlacement(group),transform=placement?.origin.transform;
      if(transform&&placement){
        c.save();c.transform(...transform.matrix);
        this.detailScale*=transform.scale;
      }
      if(group.calendar){
        items=group.calendar(this.detailScale);
      }else if(group.gantt){
        const pad=4/r;
        topicWindow??={min:{x:(-o.x-pad)/z,y:(-o.y-pad)/z},max:{x:(w-o.x+pad)/z,y:(h-o.y+pad)/z}};
        items=group.gantt(transform?transform.bounds(topicWindow,true):topicWindow,this.detailScale);
      }else if(group.table){
        const local=placement?.local??group;
        if(left>=0&&top>=0&&right<=w&&bottom<=h&&6*this.detailScale>=readableText)items=local.items;
        else{
          const pad=4/r;
          topicWindow??={min:{x:(-o.x-pad)/z,y:(-o.y-pad)/z},max:{x:(w-o.x+pad)/z,y:(h-o.y+pad)/z}};
          items=tablePrimitives(group.table,transform?transform.bounds(topicWindow,true):topicWindow,readableText/this.detailScale);
        }
      }else if(transform&&placement){
        const local=placement.local;
        if((local.topicCount??0)>=MIN_INDEXED_TOPICS&&(left<0||top<0||right>w||bottom>h)){
          const pad=4/r;
          topicWindow??={min:{x:(-o.x-pad)/z,y:(-o.y-pad)/z},max:{x:(w-o.x+pad)/z,y:(h-o.y+pad)/z}};
          items=this.topics.items(local,transform.bounds(topicWindow,true));
        }else items=local.items;
      }else if(compact){
        items=compact.frame;
        if(!this.deferSectionTitles)compactGroups.push(group);
      }else if((group.topicCount??0)>=MIN_INDEXED_TOPICS&&(left<0||top<0||right>w||bottom>h)){
        const pad=4/r;
        topicWindow??={min:{x:(-o.x-pad)/z,y:(-o.y-pad)/z},max:{x:(w-o.x+pad)/z,y:(h-o.y+pad)/z}};
        items=this.topics.items(group,topicWindow);
        // The map's branch pass sets these before any topic boxes, even if all visible branches are culled.
        if(items.length!==(topicPlacement(group)?.local??group).items.length){c.lineJoin="round";c.lineCap="round";}
      }else{
        // Small maps can skip projecting local text which is below the display threshold.
        place=this.detailScale<.25?topicPlacement(group):undefined;
        items=place?.local.items??group.items;
      }
      let backdrop:string|undefined;
      const editingCard=editing?.objectId===group.id&&editing.card;
      const effect=motion?.get(group.id);
      const alpha=(effect?.alpha??1)*(reuse?.isolation?.opacity(group.id)??1);
      if(alpha!==1){c.save();c.globalAlpha*=alpha;}
      // Low zoom simplifies strokes, never the typeface used for the text.
      const pen=group.drawing?this.pen:undefined;
      const colors=group.drawing?paper:undefined;
      // Transformed maps paint in local coordinates. The bitmap cache tests visibility in world space.
      const readBitmap:BitmapLookup|undefined=transform&&bitmap?(asset,owner,box)=>bitmap(asset,owner,transform.box(box)):bitmap;
      const replaced=summary?.map.id===group.id?summary.summary.id:undefined;
      for(const source of items){
        if(replaced!==undefined&&source.summaryId===replaced)continue;
        if(source.editorOnly&&!this.interactive)continue;
        if(!this.interactive&&place&&source.kind==="nodeLabel"&&source.fontSize*this.detailScale<readableText){
          if(this.zooming)this.drawItem(source,group.id,bitmap,undefined,pen);
          continue;
        }
        const original=place?.worldItem(source)??source;
        const item=colors?paintedItem(colors,group.drawing!,original):original;
        // An empty shape has no label primitive until the first keystroke.
        if(colors&&editing?.objectId===group.id&&group.drawing==="shape"&&item.kind==="box"){
          this.editingInk=item.fill===colors.root?colors.onRoot:colors.ink;
        }
        if(item.kind==="box"&&!item.underline&&!group.topicCount&&(!colors||editing?.objectId===group.id)&&
          (editingCard||(this.theme==="dark"?item.darkFill??item.fill:item.fill)==="transparent")){
          const point={x:item.box.at.x+item.box.width/2,y:item.box.at.y+item.box.height/2};
          const center=worldToScreen(point,camera);
          backdrop=bg;
          if((this.detailScale>=.25||editing?.objectId===group.id)&&center.x>=paintedLeft&&center.x<=paintedRight&&
            center.y>=paintedTop&&center.y<=paintedBottom&&center.x>=0&&center.x<w&&center.y>=0&&center.y<h&&
            (!this.overviewDetail||transform||source!==items[0]||mayCover(point,group))){
            const data=c.getImageData?.(Math.floor(center.x*r),Math.floor(center.y*r),1,1)?.data;
            if(data?.length===4)backdrop="#"+[data[0],data[1],data[2]].map(v=>v.toString(16).padStart(2,"0")).join("");
          }
          if(editing?.objectId===group.id)this.editingSurface={id:group.id,color:backdrop};
          if(editingCard)continue; // The native card owns its editable paper, including transparent paper.
        }
        if(editingCard&&item.kind==="image")continue;
        if(editing?.objectId===group.id&&(item.kind==="cardText"||item.kind==="textBlock"&&(!item.cell||item.cell.row===editing.cell?.row&&item.cell.col===editing.cell.col)||
          (item.kind==="nodeLabel"&&item.topicId===editing.topicId))){
          if(colors&&item.kind!=="cardText")this.editingInk=item.color;
          continue;
        }
        const faded=item.topicAlpha!==undefined&&item.topicAlpha<1;
        if(faded){c.save();c.globalAlpha*=item.topicAlpha!;}
        this.drawItem(effect&&effect.reveal<1?revealPrimitive(item,effect.reveal):item,group.id,readBitmap,backdrop,pen,group.drawing,colors,transform?undefined:damage);
        if(editing?.nodeEditing&&group.id===editing.objectId&&item.kind==="box"&&item.topicId===editing.topicId){
          // Follow the real silhouette, including rotated shapes and moving mind-map topics.
          const b=item.box,scale=z*(transform?.scale??1);
          c.save();
          c.translate(b.at.x+b.width/2,b.at.y+b.height/2);c.rotate(b.rotation);c.translate(-b.width/2,-b.height/2);
          c.beginPath();traceShape(c,item.shape,b.width,b.height,item.radius);
          c.lineJoin="round";c.strokeStyle=this.theme==="dark"?"#8fb8ff":"#4478cc";
          const opacity=c.globalAlpha;
          c.globalAlpha=opacity*.14;c.lineWidth=6/scale;c.stroke();
          c.globalAlpha=opacity;c.lineWidth=1.5/scale;c.stroke();
          c.restore();
        }
        if(faded)c.restore();
      }
      if(group.filePreview&&this.fileFrame){
        const frame=this.fileFrame(group.id);
        if(frame)drawFileFrame(c,placement?.local.filePreview??group.filePreview,frame,this.theme==="dark");
      }
      if(alpha!==1)c.restore();
      if(transform)c.restore();
      if(group.clip)c.restore();
      if(trackPainted){
        paintedLeft=Math.min(left,paintedLeft);paintedTop=Math.min(top,paintedTop);
        paintedRight=Math.max(right,paintedRight);paintedBottom=Math.max(bottom,paintedBottom);
      }
    }
    // Keep overview names legible above the section's contents, including cached drag layers.
    const sections=cachedSections??compactGroups;
    if(sections.length){
      c.save();c.setTransform(r,0,0,r,0,0);
      c.textAlign="center";c.textBaseline="middle";c.lineJoin="round";c.strokeStyle=bg;
      for(const group of sections){
        const label=compactSection(group,detailScale);
        if(!label)continue;
        const center=worldToScreen(label.center,camera),size=label.size*z;
        c.font=letteredFont(nodeFont(size,700,label.fontFamily),lettering(this.pen?.style,label.fontFamily));c.lineWidth=size*.12;
        c.fillStyle=paper?.ink??(this.theme==="dark"?label.darkColor:label.color);
        c.globalAlpha=(motion?.get(group.id)?.alpha??1)*(reuse?.isolation?.opacity(group.id)??1);
        label.rows.forEach((row,i)=>{
          const y=center.y+(i-(label.rows.length-1)/2)*size*1.15;
          c.strokeText(row,center.x,y,label.width*z);
          c.fillText(row,center.x,y,label.width*z);
        });
      }
      c.restore();
    }
    if(summary){
      this.detailScale=detailScale*(summary.map.boardTransform?.scale??1);
      paintSummaryDecor(c,summary,this.theme,z,item=>this.drawItem(item,summary.map.id));
      this.detailScale=detailScale;
    }
    if(reuse?.isolation?.bounds){
      const {min,max}=reuse.isolation.bounds,a=worldToScreen(min,camera),b=worldToScreen(max,camera);
      c.save();c.setTransform(r,0,0,r,0,0);c.strokeStyle=palette.accent;c.globalAlpha=.8;
      c.lineWidth=1.5;c.setLineDash([7,5]);c.strokeRect(a.x-14,a.y-14,b.x-a.x+28,b.y-a.y+28);c.restore();
    }
    if(reuse?.content&&resize?.kind==="text"&&selected.length===1){
      const pick=scene.find(group=>group.id===selected[0])?.picks[0];
      if(pick&&"box" in pick)textOutline=pick.box;
    }
    if(draft)for(const piece of "samples" in draft?[draft]:draft)
      this.drawInk(inkPoints(piece),piece.color,isHighlighter(piece.brushVersion),piece.subpixel,piece);
    if(flow)paintFlowDraft(c,flow,camera,r,palette);
    let selectionFrame:Rect|undefined;
    const multiple=selected.length+(mind?.range?.length??0)>1;
    if(selected.length||marquee||multiple){
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);c.lineWidth=1.25;
      const selectionCamera=reuse?.selectionCamera??camera;
      if(reuse?.calendarCell){
        const cell=reuse.calendarCell,origin=worldToScreen(cell.at,selectionCamera);
        c.save();c.translate(origin.x,origin.y);c.rotate(cell.rotation);
        c.strokeStyle=palette.accent;c.lineWidth=2;
        c.strokeRect(1,1,Math.max(0,cell.width*z-2),Math.max(0,cell.height*z-2));
        c.restore();
      }
      const batch=(reuse?.selectionCamera||reuse?.objects)&&!resize&&!marquee&&!reuse.outlineGroup&&selected.length>1&&
        selected.length===scene.length&&typeof Path2D!=="undefined"?this.dragOutline(scene,z):undefined;
      const ids=resize||batch?undefined:new Set(selected);
      let bounds=batch?.bounds;
      if(batch){
        const origin=worldToScreen(batch.origin,selectionCamera);
        c.save();c.translate(origin.x,origin.y);
        c.strokeStyle=palette.accentMuted;c.stroke(batch.path);c.restore();
      }
      const units=reuse?.outlineGroup&&ids?.size?new Map<string,Rect>():undefined;
      const outline=(rect:Rect)=>{
        const a=worldToScreen(rect.min,selectionCamera),b=worldToScreen(rect.max,selectionCamera);
        c.strokeStyle=multiple?palette.accentMuted:palette.accent;
        c.strokeRect(a.x-4,a.y-4,b.x-a.x+8,b.y-a.y+8);
      };
      let grouped=0;
      if(ids?.size)for(const group of scene){
        if(!ids.has(group.id))continue;
        if(multiple&&!marquee)bounds=mergeBounds(bounds,group.bounds);
        const owner=reuse?.outlineGroup?.(group.id);
        if(owner&&units){
          grouped++;
          units.set(owner,mergeBounds(units.get(owner),group.bounds));
        }else outline(group.bounds);
      }
      // One frame for a group, even while dragging or locked. In a mixed
      // selection give each group one outline alongside ungrouped objects.
      if(units&&(marquee||units.size>1||grouped!==selected.length||mind?.range?.length)){
        for(const rect of units.values())outline(rect);
      }
      if(multiple&&!marquee){
        for(const topic of mind?.range??[])bounds=mergeBounds(bounds,boxBounds(topic));
      }
      if(bounds){
        const a=worldToScreen(bounds.min,selectionCamera),b=worldToScreen(bounds.max,selectionCamera);
        selectionFrame={min:{x:a.x-7,y:a.y-7},max:{x:b.x+7,y:b.y+7}};
        c.strokeStyle=palette.accent;c.setLineDash([4,3]);
        c.strokeRect(selectionFrame.min.x,selectionFrame.min.y,b.x-a.x+14,b.y-a.y+14);c.setLineDash([]);
      }
      if(marquee){
        const a=marquee.min,b=marquee.max;
        c.fillStyle=palette.accentFill;c.strokeStyle=palette.accent;
        if(marquee.directional){
          const crossing=marquee.rule==="intersect",dark=this.theme==="dark";
          c.strokeStyle=crossing?(dark?"#4ade80":"#15803d"):(dark?"#60a5fa":"#2563eb");
          c.fillStyle=crossing?"rgba(34,197,94,.13)":"rgba(59,130,246,.13)";
          if(crossing)c.setLineDash([6,4]);
        }
        c.fillRect(a.x,a.y,b.x-a.x,b.y-a.y);c.strokeRect(a.x,a.y,b.x-a.x,b.y-a.y);
        c.setLineDash([]);
      }
    }
    if(mind?.selected||mind?.drop||mind?.range?.length){
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);c.lineWidth=1.6;
      const outline=(box:MindDecor["selected"],color:string)=>{if(!box)return;const a=worldToScreen(box.at,camera);
        c.strokeStyle=color;
        if(!box.rotation){c.strokeRect(a.x-3,a.y-3,box.width*z+6,box.height*z+6);return;}
        c.save();c.translate(a.x+box.width*z/2,a.y+box.height*z/2);c.rotate(box.rotation);
        c.strokeRect(-box.width*z/2-3,-box.height*z/2-3,box.width*z+6,box.height*z+6);c.restore();};
      outline(mind.selected,palette.accent);
      if(mind.range?.length){
        c.lineWidth=4.5;
        for(const box of mind.range)outline(box,palette.bg);
        c.lineWidth=2.25;
        for(const box of mind.range)outline(box,palette.accent);
        c.lineWidth=1.6;
      }
      if(mind.drop){
        const {box,drop,axis,valid}=mind.drop;
        const color=valid?palette.valid:palette.invalid;
        if(drop.place==="child")outline(box,color);
        else{
          const a=worldToScreen(box.at,camera),before=(drop.place==="before")!==!!mind.drop.reverse;
          c.save();
          if(box.rotation){
            const cx=a.x+box.width*z/2,cy=a.y+box.height*z/2;
            c.translate(cx,cy);c.rotate(box.rotation);c.translate(-cx,-cy);
          }
          c.strokeStyle=color;c.lineWidth=2.3;c.beginPath();
          if(axis==="x"){
            const x=a.x+(before?-5:box.width*z+5);
            c.moveTo(x,a.y-4);c.lineTo(x,a.y+box.height*z+4);
          }else{
            const y=a.y+(before?-5:box.height*z+5);
            c.moveTo(a.x-4,y);c.lineTo(a.x+box.width*z+4,y);
          }
          c.stroke();c.restore();
        }
      }
    }
    if(resize&&isNodeBox(resize)){
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);
      paintNodeOutline(c,resize,camera,palette);
    }else if(resize){
      if(resize.kind==="group"){
        const bounds=boxBounds(resize);
        selectionFrame={min:worldToScreen(bounds.min,camera),max:worldToScreen(bounds.max,camera)};
      }
      c.setTransform(r,0,0,r,0,0);c.setLineDash([]);c.lineWidth=1.45;c.strokeStyle=palette.accent;
      // Fitted legacy text may paint beyond its stored wrap box. Its width grips still edit the stored width.
      const corners=["nw","ne","se","sw"] as const;
      const outline=textOutline??resize.outline??resize;
      const contour=corners.map(corner=>worldToScreen(cornerPoint(outline,corner),camera));
      c.beginPath();c.moveTo(contour[0].x,contour[0].y);
      for(const p of contour.slice(1))c.lineTo(p.x,p.y);
      c.closePath();c.stroke();
      if(resize.kind==="text")drawTextWidthGrips(c,resize,camera,{width:w,height:h},palette.accent,palette.handle);
      else{
        c.fillStyle=palette.handle;
        for(const corner of corners){const p=worldToScreen(cornerPoint(resize,corner),camera);c.fillRect(p.x-4.5,p.y-4.5,9,9);c.strokeRect(p.x-4.5,p.y-4.5,9,9);}
        if(resize.kind!=="table"&&resize.kind!=="calendar"&&resize.kind!=="timer"&&resize.kind!=="gantt"&&resize.kind!=="section"&&resize.kind!=="attachment"){
          const {base,knob}=rotationHandle(resize,camera);
          c.beginPath();c.moveTo(base.x,base.y);c.lineTo(knob.x,knob.y);c.stroke();
          c.beginPath();c.arc(knob.x,knob.y,5.5,0,2*Math.PI);c.fill();c.stroke();
        }
      }
      c.save();c.lineCap="round";
      for(const {center,horizontal} of sideGrips(resize,camera)){
        const angle=resize.rotation+(horizontal?Math.PI/2:0),dx=5*Math.cos(angle),dy=5*Math.sin(angle);
        c.beginPath();c.moveTo(center.x-dx,center.y-dy);c.lineTo(center.x+dx,center.y+dy);
        c.strokeStyle=palette.accent;c.lineWidth=7;c.stroke();
        c.strokeStyle=palette.handle;c.lineWidth=4;c.stroke();
      }
      c.restore();
    }
    if(vector?.points.length){
      const points=vector.points.map(p=>worldToScreen(p,camera)),first=points[0],last=points[points.length-1];
      c.setTransform(r,0,0,r,0,0);c.strokeStyle=palette.accent;c.lineWidth=1.6;c.setLineDash([]);
      if(vector.drawing){
        c.beginPath();c.moveTo(first.x,first.y);for(const p of points.slice(1))c.lineTo(p.x,p.y);c.stroke();
        if(vector.hover||vector.polygon&&points.length>=3){
          c.setLineDash([4,3]);c.beginPath();c.moveTo(last.x,last.y);
          if(vector.hover){const end=worldToScreen(vector.hover,camera);c.lineTo(end.x,end.y);}
          if(vector.polygon&&points.length>=(vector.hover?2:3))c.lineTo(first.x,first.y);
          c.stroke();c.setLineDash([]);
        }
      }
      if(vector.selected){
        const s=vector.selected,map=(p:Point)=>worldToScreen(p,camera),start=map(s.from),end=map(s.to);
        c.beginPath();c.moveTo(start.x,start.y);traceSegment(c,s,map);c.stroke();
        if(s.controls){
          const out=map(s.controls.c1),incoming=map(s.controls.c2);
          c.lineWidth=1;c.setLineDash([3,3]);c.beginPath();c.moveTo(start.x,start.y);c.lineTo(out.x,out.y);
          c.moveTo(end.x,end.y);c.lineTo(incoming.x,incoming.y);c.stroke();c.setLineDash([]);
          c.fillStyle=palette.accent;
          for(const h of [out,incoming]){c.beginPath();c.arc(h.x,h.y,4.5,0,2*Math.PI);c.fill();c.stroke();}
        }
      }
      c.fillStyle=palette.handle;
      for(const p of points){c.fillRect(p.x-3.5,p.y-3.5,7,7);c.strokeRect(p.x-3.5,p.y-3.5,7,7);}
      if(vector.vertex!==undefined){
        const p=points[vector.vertex];
        c.fillStyle=palette.accent;c.fillRect(p.x-4,p.y-4,8,8);
        c.beginPath();c.arc(p.x,p.y,8,0,2*Math.PI);c.stroke();
      }
      if(vector.insertAt){
        const p=worldToScreen(vector.insertAt,camera);
        c.fillStyle=palette.handle;c.strokeStyle=palette.accent;c.lineWidth=1.5;
        c.beginPath();c.arc(p.x,p.y,6,0,2*Math.PI);c.fill();c.stroke();
        c.beginPath();c.moveTo(p.x-3,p.y);c.lineTo(p.x+3,p.y);c.moveTo(p.x,p.y-3);c.lineTo(p.x,p.y+3);c.stroke();
      }
      if(vector.drawing&&points.length>=3){c.beginPath();c.arc(first.x,first.y,7,0,2*Math.PI);c.stroke();}
    }
    if(flow)paintFlowMarkers(c,flow,camera,r,palette,w,h);
    if(guides?.length){
      c.setTransform(r,0,0,r,0,0);drawSnapGuides(c,guides,camera,this.theme,w,h,reuse?.measurements,resize,scene);
    }
    if(this.contentClip)c.restore();
    if(damage)c.restore();
    return marquee??selectionFrame;
  }
  // Both adjoining strokes end at the same device-pixel boundary. Two abutting
  // antialiased caps at a fractional column would leave a translucent seam.
  private joinX=(x:number)=>(Math.round(x*this.pixelsPerUnit+this.pixelOriginX)-this.pixelOriginX)/this.pixelsPerUnit;
  private drawTopicBranch(item:Extract<Primitive,{kind:"path"}>,color:string,path?:Path2D){
    const c=this.ctx,[a,,,b]=item.points,{start,end}=item.junction!,width=item.width;
    const {x1,xStart,mid,xEnd,x2}=topicBranchProfile(item,path?undefined:this.joinX);
    c.save();c.fillStyle=c.strokeStyle=color;c.lineWidth=width;c.lineCap="butt";
    if(path){c.lineCap="round";c.stroke(path);}
    else{c.beginPath();c.moveTo(xStart,a.y);c.bezierCurveTo(mid,a.y,mid,b.y,xEnd,b.y);c.stroke();}
    if(start!==undefined&&x1!==xStart){c.beginPath();traceBranchTaper(c,x1,xStart,a.y,start,width);c.fill();}
    if(xEnd!==x2){c.beginPath();traceBranchTaper(c,xEnd,x2,b.y,width,end);c.fill();}
    c.restore();
  }
  /** Reuse the immutable layout, without sampling the display or changing the
   * last frame's counters. A different ink or size still misses at paint time. */
  warmCard(group:DrawGroup,tiles:CardTiles,resolution?:number){
    if(this.paper&&group.drawing||group.table||group.gantt||group.topicCount)return false;
    const item=group.items.find(item=>item.kind==="cardText");
    if(!item||item.box.content.kind!=="markdown"||item.box.label.length<512)return false;
    const {box,layout}=item,ink=cardInk(box,this.theme,this.backgroundColor);
    const stack=lettering(group.drawing?this.pen?.style:undefined,box.content.fontFamily);
    if(resolution&&(box.height*.75>2048||tiles.pages.detailed&&box.width*box.height<=2_000_000)){
      const warm=tiles.pages.warm(layout,ink,box.width,box.height,stack,resolution,
        (ctx,top,bottom)=>this.paintCard(ctx,item,layout,ink,top,bottom,stack,undefined,true));
      if(box.height*.75>2048)return warm;
      // Reserve a separate idle slice for the small overview. Sampling a
      // large reading page at tiny scales can stall a zoom-out on the GPU.
      if(warm)return "continue" as const;
    }
    if(tiles.has(item.layout))return false;
    return !!tiles.get(layout,ink,box.width,box.height,
      ctx=>this.paintCard(ctx,item,layout,ink,-Infinity,Infinity,stack,undefined,true),true,stack);
  }
  private paintCard(c:CanvasRenderingContext2D,item:Extract<PaintedItem,{kind:"cardText"}>,layout:CardLayout,ink:string,top:number,bottom:number,stack?:string,colors?:DrawingPalette,warming=false,left=-Infinity,right=Infinity){
    const b=item.box;
    for(const band of layout.bands){
      if(band.y+band.height+1<top||band.y-1>bottom)continue;
      c.save();
      if(band.kind==="icon"){
        c.translate(band.x,band.y);c.strokeStyle=ink;c.lineWidth=1.7;c.lineCap="round";
        c.stroke(new Path2D(band.path));
      }else if(band.kind==="leader"){
        c.globalAlpha*=.25;c.setLineDash([1,5]);c.strokeStyle=ink;c.lineWidth=1;
        c.beginPath();c.moveTo(band.x,band.y);c.lineTo(band.x+band.width,band.y);c.stroke();
      }else if(band.kind==="code"){
        c.globalAlpha*=.08;c.beginPath();
        c.roundRect(band.x,band.y,band.width,band.height,Math.min(8,band.width/2,band.height/2));c.fill();
      }else{
        c.globalAlpha*=.42;c.fillRect(band.x,band.y,band.width,band.height);
      }
      c.restore();
    }
    c.textAlign="left";c.textBaseline="alphabetic";
    if(item.mark){paintMark(c,item.mark);c.fillStyle=ink;}
    const syntaxInk=layout.hasJson&&!b.content.color&&!colors;
    const darkPaper=syntaxInk&&contrastInk(ink)==="#000";
    let previousFont:string|undefined;
    const range=cardWindow(layout,top,bottom),end=range?.end??layout.glyphs.length;
    for(let i=range?.start??0;i<end;i++){
      const run=layout.glyphs[i];
      if(!warming&&run.size*this.detailScale<readableText)continue;
      if(run.formula){
        if(formulaVisible(run,top,bottom))drawFormula(c,run.formula,run.x,run.baseline,run.width);
        continue;
      }
      const baseline=this.overviewDetail?Math.round(run.baseline):run.baseline;
      // The layout owns advances, including whitespace. Skip only invisible
      // ink, retaining a generous margin for ascenders and overhangs.
      if(baseline+run.size*2<top||baseline-run.size*2>bottom)continue;
      if(run.x+run.width+run.size*2<left||run.x-run.size*2>right)continue;
      if(this.overviewDetail&&b.label&&!run.link&&!run.underline&&!run.strike&&/^[ \t]+$/.test(run.text))continue;
      if(!warming)this.cardCharacters+=run.text.length;
      const font=letteredFont(run.font,stack);
      if(font!==previousFont){c.font=font;previousFont=font;}
      if(b.content.kind==="calculator")c.fillStyle=colors?.ink??run.color??ink;
      else if(syntaxInk)c.fillStyle=run.color?(darkPaper?darkJsonInk[run.color]:run.color):ink;
      else if(item.bullet)c.fillStyle=run.marker&&run.text==="●"?item.bullet:ink;
      if(font!==run.font)c.fillText(run.text,run.x,baseline,run.width);
      else c.fillText(run.text,run.x,baseline);
      const thickness=Math.max(1,run.size/16);
      if(run.link||run.underline)c.fillRect(run.x,baseline+thickness,run.width,thickness);
      if(run.strike)c.fillRect(run.x,baseline-run.size*.32,run.width,thickness);
    }
  }
  private paintLines(c:CanvasRenderingContext2D,item:Extract<PaintedItem,{kind:"textBlock"}>,pen?:CanvasPen){
    const {width:w,height:h}=item.box;
    const {fontSize,textAlign}=item, x=textAlign==="right"?w:textAlign==="center"?w/2:0;
    if(item.mark)paintMark(c,item.mark);
    const font=letteredFont(standaloneFont(fontSize*(item.letterScale??1),item),lettering(pen?.style,item.fontFamily,item.face));
    c.font=font;c.fillStyle=standaloneInk(item,this.theme);c.textAlign=textAlign;c.textBaseline="alphabetic";
    const lineHeight=fontSize*1.4;
    let baseline=this.textBaselines.get(font);
    if(baseline===undefined){
      const metrics=c.measureText("国Mg"),ascent=metrics?.fontBoundingBoxAscent??fontSize*.8;
      const descent=metrics?.fontBoundingBoxDescent??fontSize*.2;
      baseline=(lineHeight-ascent-descent)/2+ascent;
      if(this.textBaselines.size>=128)this.textBaselines.clear();
      this.textBaselines.set(font,baseline);
    }
    for(let i=0;i<item.lines.length;i++){
      if(item.clip&&i*lineHeight>=h)break;
      const y=i*lineHeight+baseline;
      const row=item.lines[i];
      // Soft-wrapped textarea lines can have hanging spaces outside the
      // frame. Passing that advance as a constrained run compresses its ink.
      const line=row.endsWith(" ")&&(c.measureText(row)?.width??0)>w?row.replace(/ +$/u,""):row;
      if(w<fontSize&&plainTextWidth(line,fontSize,item)>w)c.fillText(line,x,y);
      else c.fillText(line,x,y,w);
      if(item.strike||item.underline){
        const length=Math.min(w,c.measureText(line).width);
        const left=textAlign==="left"?0:textAlign==="center"?(w-length)/2:w-length;
        const thick=Math.max(1,fontSize/16);
        if(item.strike)c.fillRect(left,y-fontSize*.32,length,thick);
        if(item.underline)c.fillRect(left,y+thick,length,thick);
      }
    }
  }
  private drawItem(item:PaintedItem,owner:string,bitmap?:BitmapLookup,backdrop?:string,pen?:CanvasPen,role?:DrawGroup["drawing"],colors?:DrawingPalette,damage?:Rect) {
    const c=this.ctx,palette=canvasThemes[this.theme];
    if(this.detailScale<.25&&(item.kind==="box"||item.kind==="path"))pen=undefined;
    if(item.kind==="cardText"){
      const b=item.box,w=b.width,h=b.height;
      if(!b.label&&!this.cardPlaceholders&&b.content.kind!=="calculator")return;
      const miniature=this.interactive&&b.label.length>0&&b.content.fontSize*this.detailScale<6;
      if(!miniature&&b.content.fontSize*2*this.detailScale<readableText)return;
      // Exported HTML carries pre-laid-out runs. It never needs the source
      // parser or an empty editor placeholder in its embedded viewer.
      const layout=b.label||typeof __PAINT_ONLY__!=="undefined"&&__PAINT_ONLY__?item.layout:
        cardDisplayLayout(b,typeof this.cardPlaceholders==="object"?this.cardPlaceholders:undefined);
      const ink=b.label?colors?.ink??cardInk(b,this.theme,backdrop):colors?.muted??cardPlaceholderInk(b,this.theme,backdrop);
      const stack=lettering(pen?.style,b.content.fontFamily);
      c.save();
      let top=-Infinity,bottom=Infinity,x0=-Infinity,x1=Infinity;
      // The native editor snaps its origin in screen CSS pixels and each line before the zoom transform.
      if(this.overviewDetail){
        const zoom=this.pixelsPerUnit/this.ratio;
        const x=b.at.x*zoom+this.pixelOriginX/this.ratio,y=b.at.y*zoom+this.pixelOriginY/this.ratio;
        const r=this.interactive?this.ratio:1;
        // Tile-local and viewport coordinates can land a few ulps on
        // opposite sides of a half pixel, notably at 150% display scaling.
        const left=Math.round(x*r+1e-7)/r,up=Math.round(y*r+1e-7)/r;
        c.translate((left-x)/zoom,(up-y)/zoom);
        if(!b.rotation){
          x0=((damage?.min.x??0)-left)/zoom;
          x1=((damage?.max.x??this.width)-left)/zoom;
          top=((damage?.min.y??0)-up)/zoom;
          bottom=((damage?.max.y??this.height)-up)/zoom;
        }
      }
      c.translate(b.at.x+w/2,b.at.y+h/2);c.rotate(b.rotation);c.translate(-w/2,-h/2);
      c.beginPath();c.rect(0,0,w,h);c.clip();c.fillStyle=ink;
      if(this.motionPreview&&this.cardTiles&&(h*.75>2048||!miniature&&this.cardTiles.pages.detailed)&&!colors&&!item.mark&&!item.bullet&&
        b.content.kind==="markdown"&&(miniature||minimumCardSize(layout)*this.detailScale>=readableText)){
        const page=this.cardTiles.pages.find(layout,ink,w,h,stack,this.pixelsPerUnit);
        if(page){
          if(this.pixelsPerUnit*2<page.scale)c.imageSmoothingQuality="medium";
          c.drawImage(page.canvas,0,0,page.canvas.width/page.scale,page.canvas.height/page.scale);
          c.restore();return;
        }
      }
      if(miniature){
        this.cardCharacters+=b.label.length;
        c.imageSmoothingQuality="medium";
        const ready=this.motionPreview&&!colors&&!item.mark&&!item.bullet&&this.cardTiles?.find(layout,ink,w,h,stack);
        if(ready)c.drawImage(ready.canvas,0,0,ready.canvas.width/ready.scale,ready.canvas.height/ready.scale);
        else{
          const paint=(ctx:CanvasRenderingContext2D)=>{
            ctx.fillStyle=ink;
            this.paintCard(ctx,item,layout,ink,-Infinity,Infinity,stack,colors,true);
          };
          const style=[ink,item.bullet,item.mark?.fill,stack].join("|");
          if(!this.cardTiles?.thumbnails.draw(c,layout,style,w,h,b.content.fontSize,paint))
            this.paintCard(c,item,layout,ink,top,bottom,stack,colors,true,x0,x1);
        }
        c.restore();return;
      }
      if(this.overviewDetail&&b.label.length>=512&&b.content.kind==="markdown"&&!colors&&!item.mark&&!item.bullet){
        if(!this.motionPreview&&this.pixelsPerUnit>=.5)sharpCardScale.set(layout,this.pixelsPerUnit);
        if(this.motionPreview&&this.cardTiles&&this.pixelsPerUnit<.75&&minimumCardSize(layout)*this.detailScale>=readableText){
          const tile=this.cardTiles.get(layout,ink,w,h,ctx=>this.paintCard(ctx,item,layout,ink,-Infinity,Infinity,stack),false,stack);
          if(tile){
            c.drawImage(tile.canvas,0,0,tile.canvas.width/tile.scale,tile.canvas.height/tile.scale);
            c.restore();return;
          }
        }
      }
      this.paintCard(c,item,layout,ink,top,bottom,stack,colors,false,x0,x1);
      c.restore();
    }else if(item.kind==="nodeLabel"){
      const hidden=item.fontSize*this.detailScale<readableText;
      if(hidden&&!this.interactive&&!this.zooming)return;
      const darkInk=this.theme==="dark"?item.darkColor:undefined;
      const ink=darkInk??(item.labelFill!==undefined?diagramInk(backdrop??labelSurface(item.labelFill,this.theme),this.theme):item.color);
      const stack=lettering(pen?.style,item.fontFamily);
      if(hidden&&this.interactive)this.labels.overview(c,item,ink,stack,this.motionPreview||this.zooming);
      else if(hidden)this.labels.warm(c,item,ink,stack);
      else this.labels.draw(c,item,ink,this.zooming&&item.fontSize*this.detailScale*this.ratio<=42,stack);
    } else if (item.kind==="text") {
      if(item.size*this.detailScale<readableText)return;
      if(item.mark)paintMark(c,item.mark);
      const ink=this.theme==="dark"?item.darkColor??item.color:item.color;
      c.font=letteredFont(nodeFont(item.size,item.weight,item.fontFamily),lettering(pen?.style,item.fontFamily));
      c.fillStyle=ink; c.textAlign=item.align; c.textBaseline="middle";
      if(item.foldWidth){
        const {x,y,width,height}=foldPill(item.at,item.size,item.foldWidth);
        c.save();c.globalAlpha*=.14;
        c.beginPath();c.roundRect(x,y,width,height,height/2);c.fill();c.restore();
      }
      if (item.maxWidth && item.maxWidth>0) c.fillText(item.text,item.at.x,item.at.y,item.maxWidth);
      else c.fillText(item.text,item.at.x,item.at.y);
    } else if(item.kind==="tableGrid"){
      const {at,width,height}=item.box;
      c.save();c.fillStyle=palette.table;c.fillRect(at.x,at.y,width,height);
      for(const {box,color} of item.backgrounds){c.fillStyle=color;c.fillRect(box.at.x,box.at.y,box.width,box.height);}
      c.strokeStyle=palette.tableGrid;c.lineWidth=1;c.lineCap="butt";c.beginPath();c.rect(at.x,at.y,width,height);
      let last=0;
      for(let i=1;i<item.rowEdges.length-1;i++){
        const edge=item.rowEdges[i];if(Math.min(edge-last,height-edge)*this.detailScale<2)continue;
        const y=at.y+edge;c.moveTo(at.x,y);c.lineTo(at.x+width,y);last=edge;
      }
      last=0;
      for(let i=1;i<item.columnEdges.length-1;i++){
        const edge=item.columnEdges[i];if(Math.min(edge-last,width-edge)*this.detailScale<2)continue;
        const x=at.x+edge;c.moveTo(x,at.y);c.lineTo(x,at.y+height);last=edge;
      }
      c.stroke();c.restore();
    } else if(item.kind==="ink"){
      // Only temporary interaction layers simplify pen input in CSS pixels.
      // The live stroke and final paint retain every subpixel and pressure sample.
      const overview=item.subpixel&&!this.motionPreview?undefined:this.inkOverview(item.points);
      const scale=this.motionPreview?this.detailScale:this.pixelsPerUnit;
      const width=overview&&(overview.maxRadius-overview.minRadius)*scale<=(this.motionPreview ? .8 : .6)?
        overview.minRadius+overview.maxRadius:undefined;
      this.drawInk(overview?.points??item.points,item.color,item.highlighter,item.subpixel,item.nib,width,!this.motionPreview);
    } else if(item.kind==="image"||item.kind==="textBlock"){
      const b=item.box,w=b.width,h=b.height;
      // Small moving photos don't need per-image shadow masks or a local transform.
      // Keep their actual bitmap and original stacking order, including alpha.
      let img=item.kind==="image"?bitmap?.(item.assetId,owner,b):undefined;
      if(img&&this.photoPass){
        const scale=this.overviewDetail?this.detailScale*this.ratio:this.pixelsPerUnit;
        img=this.photoPass.get(img,w*scale,h*scale);
      }
      if(img&&item.kind==="image"&&this.motionPreview&&!b.rotation&&
        (item.shadow===false||Math.min(w,h)*this.detailScale<72)){
        c.drawImage(img,b.at.x,b.at.y,w,h);return;
      }
      const detail=item.kind==="textBlock"&&item.fontSize*this.detailScale>=readableText;
      if(item.kind==="textBlock"&&!detail&&item.cell)return;
      c.save();c.translate(b.at.x+w/2,b.at.y+h/2);c.rotate(b.rotation);c.translate(-w/2,-h/2);
      if(item.kind==="image"){
        // Cast from the whole frame, clipping the caster out of the image interior.
        // Canvas shadow blur and offsets use backing pixels, independently of the world transform.
        if(item.shadow!==false&&Math.min(w,h)*this.detailScale>=smallImage){
          const pad=14*this.ratio/this.pixelsPerUnit;
          c.save();c.beginPath();c.rect(-pad,-pad,w+2*pad,h+2*pad);c.rect(0,0,w,h);c.clip("evenodd");
          c.shadowColor=palette.imageShadow;c.shadowBlur=6*this.ratio;c.shadowOffsetY=1.25*this.ratio;
          c.fillStyle=palette.bg;c.fillRect(0,0,w,h);c.restore();
        }
        if(img)c.drawImage(img,0,0,w,h);
        else {
          c.fillStyle=palette.placeholder;c.fillRect(0,0,w,h);c.strokeStyle=palette.placeholderBorder;c.lineWidth=1;c.strokeRect(0,0,w,h);
          if(w>34&&h>20&&12*this.detailScale>=readableText){c.font=standaloneFont(12);c.fillStyle=palette.placeholderInk;c.textAlign="center";c.textBaseline="middle";c.fillText("图片",w/2,h/2,w-10);}
        }
      }else{
        if(item.clip){c.beginPath();c.rect(0,0,w,h);c.clip();}
        // A cell's full background is already under the grid. Keep its color for ink contrast.
        if(item.background&&!item.cell){c.fillStyle=item.background;c.fillRect(0,0,w,h);}
        if(!detail&&this.interactive&&this.cardTiles){
          const style=[standaloneInk(item,this.theme),item.mark?.fill,item.letterScale,lettering(pen?.style,item.fontFamily,item.face)].join("|");
          const cached=this.cardTiles.thumbnails.draw(c,item,style,w,h,item.fontSize,ctx=>this.paintLines(ctx,item,pen));
          if(!cached)this.paintLines(c,item,pen);
          c.restore();return;
        }
        if(!detail){
          if(!item.cell){
            c.fillStyle=standaloneInk(item,this.theme);c.globalAlpha*=.45;
            for(let i=0;i<Math.min(3,item.lines.length);i++){
              const line=item.lines[i];if(!line.trim())continue;
              const span=Math.min(w,line.length*item.fontSize*.62);
              const x=item.textAlign==="right"?w-span:item.textAlign==="center"?(w-span)/2:0;
              c.fillRect(x,(i*1.4+.5)*item.fontSize,span,item.fontSize*.42);
            }
          }
          c.restore();return;
        }
        this.paintLines(c,item,pen);
      }
      c.restore();
    } else if (item.kind==="box") {
      const { box:b, shape:s }=item,w=b.width,h=b.height;
      const strokeWidth=this.theme==="dark"?item.darkStrokeWidth??item.strokeWidth:item.strokeWidth;
      const outline=strokeWidth??DEFAULT_SHAPE_STROKE;
      const fill=this.theme==="dark"?item.darkFill??item.fill:item.fill;
      const sourceStroke=this.theme==="dark"?item.darkStroke??item.stroke:item.stroke;
      const stroke=pen?pen.outline(fill,sourceStroke):sourceStroke;
      if(pen&&item.rule){
        c.save();c.translate(b.at.x,b.at.y);c.lineWidth=Math.min(w,h);c.strokeStyle=fill;
        c.stroke(pen.frame(item,owner));c.restore();return;
      }
      // Most overview attachment controls have subpixel corners. Avoid a path,
      // save/restore and a transparent outline for each of their rectangles.
      if(!pen&&!item.mark&&!item.dashed&&this.motionPreview&&s==="rect"&&!b.rotation&&!item.underline&&!backdrop&&item.radius*this.detailScale<=1.25){
        if(fill!=="transparent"){c.fillStyle=fill;c.fillRect(b.at.x,b.at.y,w,h);}
        if(outline>0&&stroke!=="transparent"){
          c.lineWidth=outline;c.strokeStyle=stroke;c.strokeRect(b.at.x,b.at.y,w,h);
        }
        return;
      }
      if(item.underline){
        if(fill!=="transparent"){
          c.save();c.translate(b.at.x,b.at.y);c.fillStyle=fill;
          c.beginPath();traceShape(c,s,w,h,item.radius);c.fill();c.restore();
        }
        if(outline===0)return;
        if(pen){
          c.save();c.translate(b.at.x,b.at.y);c.strokeStyle=stroke;c.lineWidth=outline;c.lineCap="round";
          c.stroke(pen.frame(item,owner));c.restore();return;
        }
        const x1=this.joinX(b.at.x),x2=this.joinX(b.at.x+w),y=b.at.y+h;
        c.save();c.strokeStyle=c.fillStyle=stroke;c.lineWidth=outline;c.lineCap="butt";
        c.beginPath();c.moveTo(x1,y);c.lineTo(x2,y);c.stroke();
        if(item.underline!=="joined"){
          const right=item.underline==="right",angle=right?-Math.PI/2:Math.PI/2;
          c.beginPath();c.arc(right?x2:x1,y,outline/2,angle,angle+Math.PI);c.closePath();c.fill();
        }
        c.restore();return;
      }
      c.save(); c.translate(b.at.x+w/2,b.at.y+h/2); c.rotate(b.rotation);c.translate(-w/2,-h/2);
      c.fillStyle=fill;c.strokeStyle=stroke;
      // Rounded stroke joins keep the visual bounds within a half-stroke of the shape path.
      if(outline>0){c.lineWidth=outline;c.lineJoin="round";}
      const path=pen?pen.frame(item,owner):this.detailScale<.25&&b.rotation===0&&this.cacheOverviewPaths?
        this.overviewBoxPath(item):undefined;
      if(!path){c.beginPath();traceShape(c,s,w,h,item.radius);}
      if(fill!=="transparent"){if(path)c.fill(path);else c.fill();}
      if(item.mark)paintMark(c,item.mark);
      if(pen&&path&&this.detailScale>=.45)pen.shade(c,path,item,role!,fill,stroke);
      if(outline>0){
        if(item.dashed)c.setLineDash(outlineDash(outline));
        if(backdrop&&(contrastRatio(stroke,backdrop)??Infinity)<3){
          c.save();c.strokeStyle=contrastInk(backdrop);c.globalAlpha*=.3;
          c.lineWidth=outline+1.5*this.ratio/this.pixelsPerUnit;
          if(path)c.stroke(path);else c.stroke();
          c.restore();
        }
        if(path)c.stroke(path);else c.stroke();
      }
      c.restore();
    } else {
      const color=this.theme==="dark"?item.darkColor??item.color:item.color;
      const p=item.points;
      if(p.length<2)return;
      const path=pen?.line(item,owner);
      if(item.junction){this.drawTopicBranch(item,color,path);return;}
      c.strokeStyle=color;
      if(item.arrow!==undefined){
        if(!colors&&this.theme==="dark")c.strokeStyle=this.ink(c.strokeStyle).connector;
        return paintConnector(c,p,item.width,item.arrows,item.linePattern,path,pen?.heads(item,owner));
      }
      c.fillStyle=c.strokeStyle;c.lineWidth=item.width;c.lineCap="round";c.lineJoin="round";
      if(!path){
        c.beginPath();c.moveTo(p[0].x,p[0].y);
        if(item.segments)for(const segment of item.segments)traceSegment(c,segment);
        else if(item.curved && p.length===4) c.bezierCurveTo(p[1].x,p[1].y,p[2].x,p[2].y,p[3].x,p[3].y);
        else for(let i=1;i<p.length;i++)c.lineTo(p[i].x,p[i].y);
        if(item.closed)c.closePath();
      }
      if(item.closed&&item.fill){c.fillStyle=item.fill;if(path)c.fill(path,"evenodd");else c.fill("evenodd");}
      if(item.linePattern==="dashed")c.setLineDash(outlineDash(item.width));
      // Solid vector artwork often uses adjoining paths of the same fill and stroke.
      // Adding a contrast halo between them turns dark gradients into bright stripes.
      if(!(item.closed&&item.fill===color)&&item.darkColor===undefined&&this.theme==="dark"&&this.ink(color).contrast<2.4){
        c.strokeStyle=palette.halo;c.lineWidth=item.width+2;if(path)c.stroke(path);else c.stroke();
        c.strokeStyle=color;c.lineWidth=item.width;
      }
      if(path)c.stroke(path);else c.stroke();
      if(item.linePattern==="dashed")c.setLineDash([]);
    }
  }
  private inkOverview(points:readonly InkPoint[]):OverviewInk|undefined{
    const step=this.inkStep;
    if(!step||points.length<3)return;
    const cached=overviewInk.get(points);
    const match=cached?.find(entry=>entry.step===step);if(match)return match;
    let last=points[0];
    let min=last.radius,max=min;
    const reduced=[last],stepSquared=step*step;
    for(let i=1;i<points.length;i++){
      const p=points[i],dx=p.x-last.x,dy=p.y-last.y;
      min=Math.min(min,p.radius);max=Math.max(max,p.radius);
      if(i===points.length-1||dx*dx+dy*dy>=stepSquared||Math.abs(p.radius-last.radius)>=step/2){
        reduced.push(p);last=p;
      }
    }
    const result={step,points:reduced,minRadius:min,maxRadius:max};
    overviewInk.set(points,cached?[result,cached[0]]:[result]);
    return result;
  }
  private drawInk(points:readonly InkPoint[],color:string,highlighter=false,subpixel=false,nib?:InkNib,centerlineWidth?:number,committed=false){
    const c=this.ctx;
    if(!points.length)return;
    // Pass viewport-local coordinates to the rasterizer. At large world
    // offsets a float32 path can otherwise lose several pixels at high zoom.
    const scale=this.pixelsPerUnit;
    const ox=subpixel?Math.round(-this.pixelOriginX/scale):0,oy=subpixel?Math.round(-this.pixelOriginY/scale):0;
    if(subpixel){
      c.save();c.setTransform(scale,0,0,scale,ox*scale+this.pixelOriginX,oy*scale+this.pixelOriginY);
    }
    const paint=(line:readonly InkPoint[],fill:string|CanvasPattern,pad=0)=>
      this.paintInkPath(line,fill,ox,oy,subpixel,committed,centerlineWidth,pad);
    if(!highlighter&&this.theme==="dark"&&this.ink(color).contrast<2.4)paint(points,canvasThemes[this.theme].halo,1);
    if(nib&&!highlighter&&nib.brushVersion>=inkVersions.pencil&&nib.brushVersion!==inkVersions.fountain&&!this.motionPreview){
      const alpha=c.globalAlpha;
      const tile=nib.brushVersion===inkVersions.pencil&&graphite(color);
      const grain=tile?c.createPattern(tile,"repeat"):undefined;
      if(grain&&tile)grain.setTransform({e:-ox%tile.width,f:-oy%tile.height});
      for(const layer of pigment(points,nib)){
        c.globalAlpha=alpha*layer.opacity;
        paint(layer.points,layer.grain&&grain?grain:color);
      }
      if(nib.brushVersion!==inkVersions.pencil&&points.length>1){
        let cached=committed?ribbonPaths.get(points):undefined;
        if(committed&&typeof Path2D!=="undefined"&&(!cached||cached.ox!==ox||cached.oy!==oy)){
          const path=new Path2D(),opacity=inkRibbons(points,nib,path,ox,oy)!;
          cached={ox,oy,path,opacity};ribbonPaths.set(points,cached);
        }
        c.fillStyle=color;
        if(cached){c.globalAlpha=alpha*cached.opacity;c.fill(cached.path);}
        else{c.beginPath();c.globalAlpha=alpha*inkRibbons(points,nib,c,ox,oy)!;c.fill();}
      }
      c.globalAlpha=alpha;
    }else paint(points,highlighter?color+"66":color);
    if(subpixel)c.restore();
  }
  private paintInkPath(points:readonly InkPoint[],drawColor:string|CanvasPattern,ox:number,oy:number,subpixel:boolean,committed:boolean,centerlineWidth:number|undefined,pad:number){
    const c=this.ctx,first=points[0];
    const retain=committed&&subpixel&&this.inkStep>0&&typeof Path2D!=="undefined";
    let cached=retain?inkPaths.get(points):undefined;
    if(cached&&(cached.ox!==ox||cached.oy!==oy))cached=undefined;
    let width=cached?.width;
    if(!cached&&(centerlineWidth!==undefined||subpixel&&points.length>1&&points.every(p=>p.radius===first.radius))&&
      points.some(p=>p.x!==first.x||p.y!==first.y))width=centerlineWidth??first.radius*2;
    if(retain&&!cached){
      const body=new Path2D();traceInk(body,points,ox,oy,width);
      cached={ox,oy,width,body};inkPaths.set(points,cached);
    }
    if(width!==undefined){c.lineJoin="round";c.lineCap="round";c.setLineDash([]);}
    if(width!==undefined){c.strokeStyle=drawColor;c.lineWidth=width+pad*2;}
    else c.fillStyle=drawColor;
    let path=cached?.body;
    if(cached&&pad&&width===undefined){
      if(!cached.halo){cached.halo=new Path2D();traceInk(cached.halo,points,ox,oy,width,pad);}
      path=cached.halo;
    }
    if(!path){c.beginPath();traceInk(c,points,ox,oy,width,pad);}
    if(width!==undefined){
      if(path)c.stroke(path);else c.stroke();
    }else{
      if(path)c.fill(path);else c.fill();
    }
  }
}
