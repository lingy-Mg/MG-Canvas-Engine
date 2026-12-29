import {incidentConnectorIds} from "../core/connection-index.ts";
import type {BoardDocument,BoardObject,Id,Connector,Endpoint} from "../core/document.ts";
import {DEFAULT_CONNECTOR_STROKE,DEFAULT_SHAPE_STROKE,flowLabelDefaults,MAX_CONNECTOR_STROKE,MAX_SHAPE_STROKE,MAX_PATH_STROKE,
  MIN_FLOW_LABEL_SIZE,MAX_FLOW_LABEL_SIZE,validPathGeometry} from "../core/document.ts";
import type {Box,Camera,Point} from "../core/geometry.ts";
import {gridPoint,gridSize,worldToScreen} from "../core/geometry.ts";
import {gridPath} from "../core/document-grid.ts";
import {center,similarity} from "../core/similarity.ts";
import {transformCompletedInk,MIN_INK_WIDTH,MAX_INK_WIDTH} from "../features/ink.ts";
import {resizeWireframe,type WireframeInfo} from "../features/wireframes.ts";
import {constrainRotation,cornerPoint,dragRotation,resizeAroundOpposite} from "./resize.ts";
import type {ResizeHandle} from "./resize.ts";
import type {TableObject} from "../core/table.ts";
import type {MovePreview} from "./transform.ts";

const clamp=(x:number,min:number,max:number)=>Math.max(min,Math.min(max,x));
const textSize=(size:number,scale:number)=>clamp(size*scale,6,160);
const labelSize=(size:number,scale:number)=>clamp(Math.round(size*scale),MIN_FLOW_LABEL_SIZE,MAX_FLOW_LABEL_SIZE);
const angle=(r:number)=>Math.atan2(Math.sin(r),Math.cos(r));
type Matrix=ReturnType<typeof similarity>;

// Most large tables inherit a single font. Only revisit explicitly styled
// cells during a drag, sharing the remaining rows with the original.
const overrides=new WeakMap<TableObject["cells"],Map<number,number[]>>();
function scaleCells(cells:TableObject["cells"],scale:number){
  let rows=overrides.get(cells);
  if(!rows){
    rows=new Map();
    for(let r=0;r<cells.length;r++){
      const cols:number[]=[];
      cells[r].forEach((cell,c)=>{if(cell.style?.fontSize)cols.push(c);});
      if(cols.length)rows.set(r,cols);
    }
    overrides.set(cells,rows);
  }
  if(!rows.size)return cells;
  const next=cells.slice();
  for(const [r,cols] of rows){
    const row=cells[r].slice();
    for(const c of cols){
      const cell=row[c],style=cell.style!;
      row[c]={...cell,style:{...style,fontSize:textSize(style.fontSize!,scale)}};
    }
    next[r]=row;
  }
  return next;
}
function transformLine(item:Extract<BoardObject,{kind:"connector"}>,{point,scale}:Matrix){
  const pin=(p:Point)=>gridPoint(point(p));
  const from=item.from.kind==="free"?{...item.from,point:pin(item.from.point)}:item.from;
  const to=item.to.kind==="free"?{...item.to,point:pin(item.to.point)}:item.to;
  if(scale===1&&from===item.from&&to===item.to&&!item.waypoints.length)return item;
  return {...item,from,to,waypoints:item.waypoints.map(pin),...(scale===1?{}:{
    strokeWidth:clamp((item.strokeWidth??DEFAULT_CONNECTOR_STROKE)*scale,.25,MAX_CONNECTOR_STROKE),
    ...(item.label||item.labelFontSize?{labelFontSize:labelSize(item.labelFontSize??flowLabelDefaults.connector.size,scale)}:{})
  })};
}
function transform(item:BoardObject,m:Matrix):BoardObject|undefined{
  const {point,vector,rotation,scale}=m;
  if(item.kind==="section")return;
  if(item.kind==="mindmap"){
    const old=item.boardTransform;
    const next={rotation:angle((old?.rotation??0)+rotation),scale:clamp((old?.scale??1)*scale,.01,100)};
    const {boardTransform,...rest}=item;
    return {...rest,origin:gridPoint(point(item.origin)),
      ...(Math.abs(next.rotation)<1e-12&&Math.abs(next.scale-1)<1e-12?{}:{boardTransform:next})};
  }
  if(item.kind==="connector")return transformLine(item,m);
  if(item.kind==="ink"){
    const [x,y]=item.samples[0],first=point({x:item.at.x+x,y:item.at.y+y});
    return transformCompletedInk(item,item,rotation*180/Math.PI,scale,{x:first.x-x,y:first.y-y});
  }
  if(item.kind==="path"){
    const curves=item.curves&&Object.fromEntries(Object.entries(item.curves).map(([key,pair])=>
      [key,{in:vector(pair.in),out:vector(pair.out)}]));
    const path=gridPath({...item,at:point(item.at),vertices:item.vertices.map(vector),
      ...(curves?{curves}:{}),strokeWidth:clamp(item.strokeWidth*scale,.25,MAX_PATH_STROKE)},true);
    return validPathGeometry(path)?path:undefined;
  }
  const mid=point(center(item)),width=gridSize(item.width*scale),height=gridSize(item.height*scale);
  const box={width,height,at:gridPoint({x:mid.x-width/2,y:mid.y-height/2}),rotation:rotation?angle(item.rotation+rotation):item.rotation};
  if(scale===1)return {...item,...box};
  if(item.kind==="shape"){
    const strokeWidth=Math.min(MAX_SHAPE_STROKE,(item.strokeWidth??DEFAULT_SHAPE_STROKE)*scale);
    return {...item,...box,cornerRadius:item.cornerRadius*scale,strokeWidth,...(item.content?
      {content:{...item.content,fontSize:textSize(item.content.fontSize,scale)}}:
      item.label||item.labelFontSize?{labelFontSize:labelSize(item.labelFontSize??flowLabelDefaults.shape.size,scale)}:{})};
  }
  if(item.kind==="text")return {...item,...box,fontSize:Math.min(1e6,item.fontSize*scale)};
  if(item.kind==="table"){
    const style={...item.style,fontSize:textSize(item.style?.fontSize??16,scale)};
    return {...item,...box,style,cells:scaleCells(item.cells,scale)};
  }
  return {...item,...box};
}

/** The canvas gesture and revision-checked edits use the same scale limits and anchor math. */
export class GroupGeometry{
  private readonly items:BoardObject[];
  readonly related:Id[];
  private readonly doc:BoardDocument;
  min=.01;
  max=100;
  constructor(doc:BoardDocument,ids:readonly Id[]){
    this.doc=doc;
    this.items=ids.map(key=>doc.objects[key]);
    // Ink/path anchors store local offsets, unlike proportional box anchors.
    // Their offsets must turn even on crossing lines. Remote pins stay put.
    const affected=new Set<Id>();
    for(const item of this.items){
      if(item.kind==="ink"||item.kind==="path")for(const edge of incidentConnectorIds(doc,item.id)){
        const line=doc.objects[edge] as Connector;
        if([line.from,line.to].some(end=>end.kind==="anchor"&&end.objectId===item.id&&end.relative))affected.add(edge);
      }
      if(item.kind==="ink"){
        this.min=Math.max(this.min,MIN_INK_WIDTH/item.baseWidth);this.max=Math.min(this.max,MAX_INK_WIDTH/item.baseWidth);
      }else if(item.kind==="mindmap"){
        const k=item.boardTransform?.scale??1;
        this.min=Math.max(this.min,.01/k);this.max=Math.min(this.max,100/k);
      }else if("width" in item){
        this.min=Math.max(this.min,1/item.width,1/item.height);
        this.max=Math.min(this.max,1e6/item.width,1e6/item.height);
      }
    }
    this.related=[...affected];
    this.min=Math.min(1,this.min);this.max=Math.max(1,this.max);
  }
  apply(matrix:Matrix){
    const {rotation,scale}=matrix;
    const objects=new Map<Id,BoardObject>();
    if(rotation||scale!==1)for(const item of this.items){
      const next=transform(item,matrix);
      if(!next)return;
      if(next!==item)objects.set(item.id,next);
    }
    if(objects.size&&this.related.length){
      const anchor=(end:Endpoint):Endpoint=>{
        if(end.kind!=="anchor"||!end.relative)return end;
        const before=this.doc.objects[end.objectId],after=objects.get(end.objectId);
        if(!after||!("at" in before)||!("at" in after)||before.kind!=="ink"&&before.kind!=="path")return end;
        const next=matrix.point({x:before.at.x+end.relative.x,y:before.at.y+end.relative.y});
        return {...end,relative:{x:next.x-after.at.x,y:next.y-after.at.y}};
      };
      for(const id of this.related){
        const line=(objects.get(id)??this.doc.objects[id]) as Connector;
        objects.set(id,{...line,from:anchor(line.from),to:anchor(line.to)});
      }
    }
    return objects;
  }
}

/** Freeze the selection and the opposite corner at pointer-down. Every preview
 * starts from the originals, even after a snap modifier change or a reversal. */
export class GroupTransform{
  readonly kind="groupTransform";
  readonly id:number;
  readonly group:Id;
  readonly start:Point;
  readonly frame:Box;
  readonly scaling:boolean;
  readonly resize?:{info:WireframeInfo;corner:ResizeHandle;zoom:number};
  readonly ids:readonly Id[];
  private readonly geometry:GroupGeometry;
  readonly related:Id[];
  private readonly pivot:Point;
  private readonly screenPivot:Point;
  private readonly axis?:Point;
  private raw:number;
  moved=false;
  angle=0;
  scale=1;
  box:Box;
  preview?:MovePreview;
  constructor(id:number,group:Id,doc:BoardDocument,ids:readonly Id[],frame:Box,camera:Camera,start:Point,corner?:ResizeHandle,info?:WireframeInfo){
    this.id=id;this.group=group;this.ids=ids;this.frame=this.box=frame;this.start=start;this.raw=frame.rotation;
    this.scaling=!!corner;
    this.pivot=corner?cornerPoint(frame,corner,true):center(frame);
    this.screenPivot=worldToScreen(this.pivot,camera);
    if(corner&&info)this.resize={info,corner,zoom:camera.zoom};
    else if(corner){
      const grab=worldToScreen(cornerPoint(frame,corner),camera);
      this.axis={x:grab.x-this.screenPivot.x,y:grab.y-this.screenPivot.y};
    }
    this.geometry=new GroupGeometry(doc,ids);
    this.related=this.geometry.related;
  }
  update(screen:Point,snap:boolean):boolean{
    if(this.resize){
      const {corner,info,zoom}=this.resize;
      const delta={x:(screen.x-this.start.x)/zoom,y:(screen.y-this.start.y)/zoom};
      const box=resizeAroundOpposite(this.frame,corner,delta,snap,{width:info.minWidth,height:info.minHeight},true);
      if(box.width===this.box.width&&box.height===this.box.height)return false;
      const objects=resizeWireframe(info,box.width,box.height,box.at);
      if(!objects)return false;
      this.box=box;
      this.preview=objects.size?{ids:this.ids,objects}:undefined;
      return true;
    }
    let rotation=0,scale=1;
    if(this.axis){
      const {x,y}=this.axis,d=x*x+y*y;
      if(!d)return false;
      const delta=((screen.x-this.start.x)*x+(screen.y-this.start.y)*y)/d;
      scale=clamp(1+delta,this.geometry.min,this.geometry.max);
    }else{
      this.raw=dragRotation(this.frame.rotation,this.screenPivot,this.start,screen,this.raw)??this.raw;
      rotation=constrainRotation(this.raw,this.frame.rotation,snap)-this.frame.rotation;
    }
    if(!Number.isFinite(rotation+scale)||rotation===this.angle&&scale===this.scale)return false;
    const matrix=similarity(this.pivot,rotation,scale,this.pivot);
    const objects=this.geometry.apply(matrix);
    if(!objects)return false;
    this.preview=objects.size?{ids:this.ids,objects}:undefined;
    this.box=this.preview?matrix.box(this.frame):this.frame;
    this.angle=rotation;this.scale=scale;
    return true;
  }
}
